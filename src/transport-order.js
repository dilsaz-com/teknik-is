import {verifyMobile,withMobileCookie,codeError,mobileNumber,remembered} from './transport-sms.js';
import {hash} from './ops-data.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
export const cardTotal=price=>price*95;

async function verifiedEdit(db,site,data){
  if(!data.resumeEdit||!mobileNumber(data.phone))return false;
  const previous=await db.prepare(`SELECT o.phone FROM transport_closed c
    JOIN transport_orders o ON o.request_key=c.request_key
    WHERE c.replacement_key=? AND c.valid_until>unixepoch() AND o.site=? AND o.method IS NULL`)
    .bind(data.key,site.domain).first();
  return previous && mobileNumber(previous.phone)===mobileNumber(data.phone);
}

async function closeOrder(db,order,edit){
  // Only the payment service can confirm that the old card link is no longer payable.
  // Repeated edits inherit the original deadline, even across multiple replacement orders.
  await db.prepare(`INSERT INTO transport_closed(request_key,replacement_key,valid_until)
    SELECT o.request_key,?,COALESCE(prior.valid_until,unixepoch(o.created)+600)
    FROM transport_orders o LEFT JOIN transport_closed prior ON prior.replacement_key=o.request_key
    WHERE o.request_key=? AND o.method IS NULL ON CONFLICT(request_key) DO NOTHING`)
    .bind(edit?crypto.randomUUID():null,order.request_key).run();
  if(edit){
    const row=await db.prepare(`SELECT replacement_key FROM transport_closed
      WHERE request_key=? AND valid_until>unixepoch()`).bind(order.request_key).first();
    if(row?.replacement_key)return json({state:'cancelled',replacementKey:row.replacement_key});
  }
  return json({state:'cancelled'});
}

export async function transportOrder(action,data,site,env,{quote,notify,request,rememberQuestion}) {
  const db=env.METRICS_DB;
  const get=()=>db.prepare('SELECT * FROM transport_orders WHERE request_key=? AND site=?').bind(data.key,site.domain).first();
  let order=await get();
  let created=false,cookie;
  if(action!=='durum'&&quote){
    if(!order){
      if(action!=='odeme')return json({message:'Satın almadan önce cep telefonunuzu doğrulayın.'},401);
      const q=await quote();
      if(q.kind!=='fixed'||q.price!==data.price||q.revision!==data.revision)
        return json({message:'Güncel güzergâh fiyatını kontrol edip yeniden onaylayın.',quote:q},409);
      cookie=await verifyMobile(request,env,site,'odeme',data.phone,data,[data.key,data.from,data.to,data.pickup,data.dropoff,q.revision]);
      if(!cookie&&!await verifiedEdit(db,site,data))return json({message:codeError},401);
      const inserted=await db.prepare(`INSERT INTO transport_orders(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,revision)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=?
        AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?) ON CONFLICT(request_key) DO NOTHING`)
        .bind(data.key,site.domain,data.phone.trim(),data.pickup.trim(),data.dropoff.trim(),...data.from,...data.to,q.metres,q.price,q.revision,q.revision,data.key).run();
      created=inserted.meta.changes===1;
      if(created&&rememberQuestion)await rememberQuestion().catch(()=>console.error('RNX transport assistant unavailable'));
      order=await get();
    }
    if(!order||order.phone!==data.phone.trim()||order.price!==data.price||order.revision!==data.revision||
      order.pickup_lat!==data.from[0]||order.pickup_lng!==data.from[1]||order.dropoff_lat!==data.to[0]||order.dropoff_lng!==data.to[1])
      return json({message:'Seçiminiz değişti. Güzergâhı yeniden hesaplayın.'},409);
  }
  if(!order)return json({message:'Sipariş bulunamadı.'},404);
  const cardMinor=cardTotal(order.price);
  const state=created?{state:'selecting'}:order.method?{state:order.method}:await env.PAYMENTS.order({
    key:data.key,origin:'https://'+site.domain,cardMinor,action:{odeme:'status',kart:'card',sonra:'later',durum:'status',iptal:'cancel',duzenle:'cancel'}[action]
  });
  if(state.state==='cancelled')return closeOrder(db,order,action==='duzenle');
  const summary={pickup:order.pickup,dropoff:order.dropoff,from:[order.pickup_lat,order.pickup_lng],to:[order.dropoff_lat,order.dropoff_lng],
    metres:order.metres,price:order.price,kind:'fixed',revision:order.revision};
  if(!['paid','later'].includes(state.state)){
    const response={...state,summary};
    // Recover the number after a reload only for the browser that verified
    // this site's number. The order key and public payment URL are insufficient.
    if(state.state==='open'&&state.url&&(action==='kart'||(action==='durum'&&data.restoreContact===true))){
      const number=mobileNumber(order.phone);
      if(await remembered(request,site,env,number))response.checkoutPhone='0'+number.slice(-10);
    }
    return withMobileCookie(json(response),cookie);
  }
  const later=state.state==='later',finalMinor=later?order.price*100:cardMinor;
  if(!order.method)await db.batch([
    db.prepare(`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,kind,revision)
      SELECT request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,'fixed',revision
      FROM transport_orders WHERE request_key=? ON CONFLICT(request_key) DO NOTHING`).bind(data.key),
    db.prepare('UPDATE transport_orders SET method=?,final_minor=? WHERE request_key=? AND method IS NULL').bind(state.state,finalMinor,data.key)
  ]);
  const receipt=await db.prepare('SELECT * FROM transport_requests WHERE request_key=?').bind(data.key).first();
  const reference=await notify({...receipt,paymentMethod:state.state,finalMinor});
  return json({state:state.state,reference,finalMinor,summary,conversion:await hash('conversion:'+data.key)});
}
