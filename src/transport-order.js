import {verifyMobile,withMobileCookie,codeError,mobileNumber,remembered,walletLifetime} from './transport-sms.js';
import {insuranceOffer,reserveInsurance,validOwnerId} from './transport-insurance.js';
import {policyTotals,reservePolicy} from './transport-policy.js';
import {appointment,bad,hash,serviceFeeMinor as feeMinor} from './ops-data.js';
import {deferredTotal,flexible,linkPayment,paymentTicket} from './service-options.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
export function withServiceFee(q,env){
  if(env.RNX_SERVICE_FEE!=='1')return q;
  const price=q.price===null?null:Math.max(q.price,feeMinor/100);
  const quote={...q,price,serviceFeeMinor:feeMinor,remainingMinor:price===null?null:price*100-feeMinor};
  if(flexible(env)){
    quote.serviceModes=['guaranteed','free'];
    if(price!==null){
      quote.serviceModes.push('deferred');
      quote.deferredMinor=deferredTotal(price*100);
    }
  }
  return quote;
}

export function transportChoice(data,q,premium=0){
  if(!q.serviceModes)return null;
  const mode=data.serviceMode;
  if(!q.serviceModes.includes(mode))bad('Bu güzergâh için geçerli bir talep türü seçin.',409);
  if(data.appointment!==undefined&&typeof data.appointment!=='string')bad('Randevu saati geçersiz.');
  const slot=appointment(data.appointment);
  const baseMinor=mode==='free'||q.price===null?null:q.price*100;
  const totalMinor=mode==='deferred'?q.deferredMinor:baseMinor===null?null:baseMinor+premium;
  if(mode==='deferred'&&data.confirmedTotalMinor!==totalMinor)
    bad('Hizmet sonunda ödeyeceğiniz toplam tutarı onaylayın.',409);
  return {mode,slot,baseMinor,totalMinor};
}

function paymentTerms(order,insuranceMinor=0){
  if(!order.fee_minor)return {cardMinor:cardTotal(order.price,insuranceMinor)};
  const totalMinor=order.fee_price===null?null:order.fee_price*100+insuranceMinor;
  return {serviceFee:true,cardMinor:feeMinor,totalMinor};
}

// Transport gets the card discount. The optional premium is already in kuruş.
export const cardTotal=(price,premiumMinor=0)=>price*95+premiumMinor;

// Reserve the optional contact in the same transaction as the first insert.
// A replay, including one racing a request without email, cannot add or replace it.
export async function insertTransport(db,insert,data,email,extra,terms,choice){
  if(!email&&!extra&&!terms&&!choice)return insert.run();
  const statements=[];
  if(email)statements.push(db.prepare(`INSERT INTO request_emails(request_key,email)
    SELECT ?,? FROM transport_tariff WHERE id=1 AND revision=?
      AND NOT EXISTS(SELECT 1 FROM transport_orders WHERE request_key=?)
      AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?)`)
    .bind('tow:'+data.key,email,data.revision,data.key,data.key));
  if(extra)statements.push(extra);
  if(choice)statements.push(db.prepare(`INSERT INTO transport_request_choices(request_key,mode,appointment,base_minor,total_minor)
    SELECT ?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=?
    AND NOT EXISTS(SELECT 1 FROM transport_orders WHERE request_key=?)
    AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?)`)
    .bind(data.key,choice.mode,choice.slot,choice.baseMinor,choice.totalMinor,data.revision,data.key,data.key));
  if(terms)statements.push(db.prepare(`INSERT INTO transport_fee_orders(request_key,kind,price,metres,fee_minor)
    SELECT ?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=?
    AND NOT EXISTS(SELECT 1 FROM transport_orders WHERE request_key=?)
    AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?)`)
    .bind(data.key,terms.kind,terms.price,terms.metres,feeMinor,terms.revision,data.key,data.key));
  statements.push(insert);
  return (await db.batch(statements)).at(-1);
}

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
  await db.batch([db.prepare(`INSERT INTO transport_closed(request_key,replacement_key,valid_until)
    SELECT o.request_key,?,COALESCE(prior.valid_until,unixepoch(o.created)+600)
    FROM transport_orders o LEFT JOIN transport_closed prior ON prior.replacement_key=o.request_key
    WHERE o.request_key=? AND o.method IS NULL ON CONFLICT(request_key) DO NOTHING`)
    .bind(edit?crypto.randomUUID():null,order.request_key),
    db.prepare(`UPDATE transport_insurance SET owner_cipher=NULL,checkout_resolved=1 WHERE request_key=?
      AND EXISTS(SELECT 1 FROM transport_closed WHERE request_key=?)`).bind(order.request_key,order.request_key),
    db.prepare(`UPDATE transport_policy_orders SET cancelled_at=COALESCE(cancelled_at,unixepoch()),owner_cipher=NULL WHERE request_key=?
      AND EXISTS(SELECT 1 FROM transport_closed WHERE request_key=?)`).bind(order.request_key,order.request_key),
    db.prepare(`DELETE FROM request_emails WHERE request_key=?
      AND EXISTS(SELECT 1 FROM transport_closed WHERE request_key=?)`).bind('tow:'+order.request_key,order.request_key)
  ]);
  if(edit){
    const row=await db.prepare(`SELECT replacement_key FROM transport_closed
      WHERE request_key=? AND valid_until>unixepoch()`).bind(order.request_key).first();
    if(row?.replacement_key)return json({state:'cancelled',replacementKey:row.replacement_key});
  }
  return json({state:'cancelled'});
}

// Expire abandoned links through the payment service, which atomically
// refuses cancellation when a transaction is already with the bank.
export async function closeExpiredCheckouts(env){
  const db=env.METRICS_DB;
  const {results}=await db.prepare(`SELECT o.request_key,o.site,o.price,i.premium_minor,f.fee_minor,f.price fee_price FROM transport_insurance i
    JOIN transport_orders o ON o.request_key=i.request_key
    LEFT JOIN transport_fee_orders f ON f.request_key=o.request_key
    WHERE i.checkout_resolved=0 AND i.expires_at<=unixepoch() AND o.method IS NULL
    ORDER BY i.expires_at LIMIT 15`).all();
  for(const order of results){
    const r=await env.PAYMENTS.order({key:order.request_key,origin:'https://'+order.site,
      action:'cancel',...paymentTerms(order,order.premium_minor)});
    if(r.state==='cancelled')await closeOrder(db,order,false);
    else if(['paid','later','review'].includes(r.state))
      await db.prepare('UPDATE transport_insurance SET checkout_resolved=1 WHERE request_key=?').bind(order.request_key).run();
  }
}

export async function transportOrder(action,data,site,env,{quote,notify,request,rememberQuestion,email}) {
  const db=env.METRICS_DB;
  const get=()=>db.prepare(`SELECT o.*,i.premium_minor,i.offer_version,
      f.fee_minor,f.kind fee_kind,f.price fee_price,f.metres fee_metres,f.payment_id,
      c.mode serviceMode,c.appointment,c.base_minor baseMinor,c.total_minor choice_total_minor,
      p.offer_version policy_version,CASE WHEN p.cancelled_at IS NULL THEN p.premium_minor END policy_order_minor,
      p.collected_at policy_collected,j.collected transport_collected,
      i.expires_at>unixepoch() AND i.owner_cipher IS NOT NULL AS identity_available
    FROM transport_orders o LEFT JOIN transport_insurance i ON i.request_key=o.request_key
    LEFT JOIN transport_fee_orders f ON f.request_key=o.request_key
    LEFT JOIN transport_request_choices c ON c.request_key=o.request_key
    LEFT JOIN transport_policy_orders p ON p.request_key=o.request_key
    LEFT JOIN transport_requests r ON r.request_key=o.request_key
    LEFT JOIN ops_jobs j ON j.source_key='tow:'||r.id
    WHERE o.request_key=? AND o.site=?`).bind(data.key,site.domain).first();
  let order=await get();
  let created=false,cookie;
  if(data.serviceMode!==undefined&&data.serviceMode!=='guaranteed')
    return json({message:'Bu ödeme yalnız garantili talep için kullanılabilir.'},409);
  if(action!=='durum'&&quote){
    // The preceding version explicitly confirmed the same 1,000 TL deposit
    // without a selector. Never infer consent from a pre-deposit checkout.
    if(action==='odeme'&&data.serviceMode===undefined&&data.serviceFeeMinor===feeMinor&&
        data.appointment===undefined&&data.confirmedTotalMinor===undefined&&
        (order?order.serviceMode==='guaranteed':flexible(env)))data={...data,serviceMode:'guaranteed'};
    if(!order){
      if(action!=='odeme')return json({message:'Satın almadan önce cep telefonunuzu doğrulayın.'},401);
      const q=await quote();
      if((q.serviceFeeMinor?q.kind!==data.kind:q.kind!=='fixed')||q.price!==data.price||
          (q.serviceModes?data.serviceMode!=='guaranteed':data.serviceMode!==undefined||data.appointment!==undefined)||
          q.revision!==data.revision||q.serviceFeeMinor!==data.serviceFeeMinor)
        return json({message:'Güncel güzergâh fiyatını kontrol edip yeniden onaylayın.',quote:q},409);
      const fields=[data.key,data.from,data.to,data.pickup,data.dropoff,q.revision];
      const insured=data.insurance!==undefined;
      if(data.policyOrder){
        if(!q.policyOrder||data.policyOrder.version!==q.policyOrder.version)
          return json({message:'Sigorta seçeneği güncellendi. Teklifi tekrar kontrol edin.',quote:q},409);
        fields.push(q.policyOrder.version);
      }
      if(insured){
        if(!q.insurance||data.insurance?.version!==q.insurance.version)
          return json({message:'Sigorta teklifi değişti. Güncel fiyatı kontrol edip yeniden seçin.',quote:q},409);
        if(!validOwnerId(data.insurance.ownerId))
          return json({message:'Araç sahibinin 11 haneli T.C. kimlik numarasını kontrol edin.'},422);
        // The SMS service stores a keyed digest of these fields, never the ID.
        fields.push(q.insurance.version,data.insurance.ownerId);
      }
      const choice=transportChoice(data,q,insured?q.insurance.premiumMinor:data.policyOrder?q.policyOrder.premiumMinor:0);
      if(choice)fields.push(choice.mode,choice.slot,choice.totalMinor);
      cookie=await verifyMobile(request,env,site,'odeme',data.phone,data,fields);
      if(!cookie&&!await verifiedEdit(db,site,data))return json({message:codeError},401);
      // Legacy orders require a numeric route and amount. For a callback their
      // authoritative nullable values live only in the accompanying fee snapshot.
      const insert=db.prepare(`INSERT INTO transport_orders(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,revision)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=?
        AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?) ON CONFLICT(request_key) DO NOTHING`)
        .bind(data.key,site.domain,data.phone.trim(),data.pickup.trim(),data.dropoff.trim(),...data.from,...data.to,q.metres??0,q.price??feeMinor/100,q.revision,q.revision,data.key);
      const extra=insured?await reserveInsurance(env,site,data,q.insurance):
        data.policyOrder?reservePolicy(db,data,q.policyOrder):null;
      const inserted=await insertTransport(db,insert,data,email,extra,q.serviceFeeMinor?q:null,choice);
      created=inserted.meta.changes===1;
      if(created&&rememberQuestion)await rememberQuestion().catch(()=>console.error('RNX transport assistant unavailable'));
      order=await get();
    }
    if(action==='odeme'&&order&&((order.offer_version??null)!==(data.insurance?.version??null)||
        (order.policy_version??null)!==(data.policyOrder?.version??null)||
        Boolean(order.premium_minor)!==(data.insurance!==undefined)))
      return json({message:'Sigorta seçimini değiştirmek için teklifi düzenleyin.'},409);
    if(!order||order.phone!==data.phone.trim()||(order.fee_minor?order.fee_price:order.price)!==data.price||order.revision!==data.revision||
      (order.serviceMode??undefined)!==data.serviceMode||(order.appointment??'')!==(data.appointment??'')||
      (order.fee_minor&&(order.fee_kind!==data.kind||order.fee_minor!==data.serviceFeeMinor))||
      order.pickup_lat!==data.from[0]||order.pickup_lng!==data.from[1]||order.dropoff_lat!==data.to[0]||order.dropoff_lng!==data.to[1])
      return json({message:'Seçiminiz değişti. Güzergâhı yeniden hesaplayın.'},409);
  }
  if(!order)return json({message:'Sipariş bulunamadı.'},404);
  const insuranceMinor=order.premium_minor??0;
  // The RNX delivery option has its own approval and collection. It changes
  // the displayed total, never the deposit or the partner's commission base.
  const policyOrderMinor=order.policy_order_minor??0;
  let expired=false;
  if(insuranceMinor&&!order.method&&!['iptal','duzenle'].includes(action)){
    const current=await insuranceOffer(env,site);
    expired=!order.identity_available||order.offer_version!==current?.version;
  }
  const terms=paymentTerms(order,insuranceMinor);
  const fee=terms.serviceFee;
  if(fee&&action==='sonra')return json({message:'Talebin onaylanması için servis ücretini kartla ödeyin.'},409);
  const origin='https://'+site.domain;
  // The gateway matches totalMinor on every retry. Reuse the immutable choice,
  // including the original transport-only amount for older open checkouts.
  const payment=action=>env.PAYMENTS.order({key:data.key,origin,...terms,
    ...(fee&&order.serviceMode==='guaranteed'?{totalMinor:order.choice_total_minor}:{}),action});
  let state=created?{state:'selecting'}:order.method?{state:order.method,paidMinor:order.fee_minor,paymentId:order.payment_id}:await payment(expired?'status':
    {odeme:'status',kart:'card',sonra:'later',durum:'status',iptal:'cancel',duzenle:'cancel'}[action]);
  if(expired&&['open','selecting','failed','unavailable'].includes(state.state))state=await payment('cancel');
  if(fee&&(state.state==='later'||(state.state==='paid'&&
    (state.paidMinor!==feeMinor||!/^[a-f0-9]{32}$/.test(state.paymentId)))))state={state:'review'};
  if(expired&&state.state==='cancelled'){
    await closeOrder(db,order,false);
    return json({state:'cancelled',expired:true});
  }
  if(expired&&state.url)state={state:state.state};
  if(state.state==='cancelled')return closeOrder(db,order,action==='duzenle');
  const remainingMinor=!fee||terms.totalMinor===null?null:order.transport_collected?0:terms.totalMinor-feeMinor;
  const summary={pickup:order.pickup,dropoff:order.dropoff,from:[order.pickup_lat,order.pickup_lng],to:[order.dropoff_lat,order.dropoff_lng],
    metres:fee?order.fee_metres:order.metres,price:fee?order.fee_price:order.price,kind:order.fee_kind||'fixed',
    ...(order.serviceMode?{serviceMode:order.serviceMode,appointment:order.appointment,baseMinor:order.baseMinor}:{}),
    ...(fee?{serviceFeeMinor:feeMinor,remainingMinor}:{}),
    ...(fee&&policyOrderMinor?{...policyTotals(terms.totalMinor,remainingMinor,policyOrderMinor,order.policy_collected),
      policyCollected:!!order.policy_collected}:{}),
    revision:order.revision,...(insuranceMinor?{insuranceMinor}:{}),
    ...(policyOrderMinor?{policyOrderMinor}:{})};
  if(!['paid','later'].includes(state.state)){
    const response={...state,summary};
    // Recover the number after a reload only for the browser that verified
    // this site's number. The order key and public payment URL are insufficient.
    if(state.state==='open'&&state.url&&(action==='kart'||(action==='durum'&&data.restoreContact===true))){
      const number=mobileNumber(order.phone);
      if(await remembered(request,site,env,number)){
        response.checkoutPhone='0'+number.slice(-10);
        if(fee&&state.paymentId)await linkPayment(env,number,state.paymentId,origin);
        const fresh=await remembered(request,site,env,number,walletLifetime);
        if(fee&&state.paymentId&&env.PAYMENTS.wallet){
          if(!fresh&&data.fresh===true){
            cookie=await verifyMobile(request,env,site,'odeme',order.phone,data,['wallet',order.request_key,state.paymentId],true);
            if(!cookie)return json({message:codeError},401);
          }
          if(fresh||cookie){
            try{
              const grant=await env.PAYMENTS.wallet({action:'grant',tenant:'rnxyardim',phone:number,paymentId:state.paymentId,origin});
              if(grant.enabled&&grant.grant)response.walletGrant=grant.grant;
            }catch{ /* A new card checkout remains available. */ }
          }else response.walletVerify=true;
        }
        if(state.url==='https://payment.rnxyardim.com/pay/'+state.paymentId){
          response.ticket=await paymentTicket(env,origin,state.paymentId,number,async()=>{
            const contact=await db.prepare('SELECT email FROM request_emails WHERE request_key=?')
              .bind('tow:'+order.request_key).first();
            // Transport has no name field. Only a recent authentication
            // may supplement it with the same customer's verified name.
            const profile=(fresh||cookie)&&await db.prepare(
              "SELECT name FROM ops_jobs WHERE phone=? AND verified=1 AND stage NOT IN ('arsiv','iptal') "+
              "AND name!='Taşıma müşterisi' AND trim(name)!='' ORDER BY id DESC LIMIT 1").bind(number).first();
            return {name:profile?.name,email:contact?.email,address:order.pickup};
          });
        }
      }
    }
    return withMobileCookie(json(response),cookie);
  }
  const finalMinor=fee?terms.totalMinor:order.final_minor??(state.state==='later'?order.price*100+insuranceMinor:terms.cardMinor);
  if(!order.method)await db.batch([
    db.prepare(`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,kind,revision)
      SELECT o.request_key,o.site,o.phone,o.pickup,o.dropoff,o.pickup_lat,o.pickup_lng,o.dropoff_lat,o.dropoff_lng,
        CASE WHEN f.fee_minor IS NULL THEN o.metres ELSE f.metres END,
        CASE WHEN f.fee_minor IS NULL THEN o.price ELSE f.price END,coalesce(f.kind,'fixed'),o.revision
      FROM transport_orders o LEFT JOIN transport_fee_orders f ON f.request_key=o.request_key
      WHERE o.request_key=? ON CONFLICT(request_key) DO NOTHING`).bind(data.key),
    ...(fee?[db.prepare('UPDATE transport_fee_orders SET payment_id=? WHERE request_key=? AND payment_id IS NULL')
      .bind(state.paymentId,data.key)]:[]),
    db.prepare('UPDATE transport_orders SET method=?,final_minor=? WHERE request_key=? AND method IS NULL').bind(state.state,finalMinor,data.key),
    ...(insuranceMinor?[db.prepare(`UPDATE transport_insurance SET checkout_resolved=1,
      expires_at=CASE WHEN expires_at>unixepoch() THEN unixepoch()+604800 ELSE expires_at END
      WHERE request_key=? AND checkout_resolved=0`).bind(data.key)]:[])
  ]);
  const receipt=await db.prepare('SELECT * FROM transport_requests WHERE request_key=?').bind(data.key).first();
  const reference=await notify({...receipt,paymentMethod:state.state,finalMinor,insuranceMinor,policyOrderMinor,
    ...(order.serviceMode?{serviceMode:order.serviceMode,appointment:order.appointment,baseMinor:order.baseMinor}:{}),
    ...(fee?{serviceFeeMinor:feeMinor,paymentId:state.paymentId}:{})});
  return json({state:state.state,reference,finalMinor,summary,...(fee?{paidMinor:feeMinor}:{}),conversion:await hash('conversion:'+data.key)});
}
