import {checkChallenge,codeError} from './transport-sms.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
export const cardTotal=price=>price*95;

export async function transportOrder(action,data,site,env,{quote,notify}) {
  const db=env.METRICS_DB;
  const get=()=>db.prepare('SELECT * FROM transport_orders WHERE request_key=? AND site=?').bind(data.key,site.domain).first();
  let order=await get();
  let created=false;
  if(action!=='durum'&&quote){
    if(!order){
      if(action!=='odeme')return json({message:'Satın almadan önce cep telefonunuzu doğrulayın.'},401);
      const q=await quote();
      if(q.kind!=='fixed'||q.price!==data.price||q.revision!==data.revision)
        return json({message:'Güncel güzergâh fiyatını kontrol edip yeniden onaylayın.',quote:q},409);
      if(!await checkChallenge(env,site,'odeme',data.phone,data,[data.key,data.from,data.to,data.pickup,data.dropoff,q.revision]))
        return json({message:codeError},401);
      const inserted=await db.prepare(`INSERT INTO transport_orders(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,revision)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=?
        AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?) ON CONFLICT(request_key) DO NOTHING`)
        .bind(data.key,site.domain,data.phone.trim(),data.pickup.trim(),data.dropoff.trim(),...data.from,...data.to,q.metres,q.price,q.revision,q.revision,data.key).run();
      created=inserted.meta.changes===1;
      order=await get();
    }
    if(!order||order.phone!==data.phone.trim()||order.price!==data.price||order.revision!==data.revision||
      order.pickup_lat!==data.from[0]||order.pickup_lng!==data.from[1]||order.dropoff_lat!==data.to[0]||order.dropoff_lng!==data.to[1])
      return json({message:'Seçiminiz değişti. Güzergâhı yeniden hesaplayın.'},409);
  }
  if(!order)return json({message:'Sipariş bulunamadı.'},404);
  const cardMinor=cardTotal(order.price);
  const state=created?{state:'selecting'}:order.method?{state:order.method}:await env.PAYMENTS.order({
    key:data.key,origin:'https://'+site.domain,cardMinor,action:{odeme:'status',kart:'card',sonra:'later',durum:'status'}[action]
  });
  const summary={pickup:order.pickup,dropoff:order.dropoff,from:[order.pickup_lat,order.pickup_lng],to:[order.dropoff_lat,order.dropoff_lng],
    metres:order.metres,price:order.price,kind:'fixed',revision:order.revision};
  if(!['paid','later'].includes(state.state))return json({...state,summary});
  const later=state.state==='later',finalMinor=later?order.price*100:cardMinor;
  if(!order.method)await db.batch([
    db.prepare(`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,kind,revision)
      SELECT request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,'fixed',revision
      FROM transport_orders WHERE request_key=? ON CONFLICT(request_key) DO NOTHING`).bind(data.key),
    db.prepare('UPDATE transport_orders SET method=?,final_minor=? WHERE request_key=? AND method IS NULL').bind(state.state,finalMinor,data.key)
  ]);
  const receipt=await db.prepare('SELECT * FROM transport_requests WHERE request_key=?').bind(data.key).first();
  await notify({...receipt,paymentMethod:state.state,finalMinor});
  return json({state:state.state,reference:receipt.id,finalMinor,summary});
}
