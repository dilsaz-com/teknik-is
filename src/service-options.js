import {optionalEmail} from './request-email.js';

// Amounts are integer kuruş. The timing of payment determines the rate.
// The free option requests a quote and never commits the customer to a price.
export const flexible=env=>env?.RNX_SERVICE_FEE==='1'&&env?.RNX_FLEX_SERVICE==='1';
export function deferredTotal(baseMinor){
  if(baseMinor==null)return null;
  if(!Number.isSafeInteger(baseMinor)||baseMinor<0||!Number.isSafeInteger(baseMinor*6))
    throw new RangeError('Geçersiz hizmet fiyatı.');
  return Math.round(baseMinor*6/5);
}
export function servicePrices(baseMinor){
  if(baseMinor!=null&&(!Number.isSafeInteger(baseMinor)||baseMinor<0))throw new RangeError('Geçersiz tarife.');
  const onlineMinor=baseMinor==null?null:Math.max(100000,baseMinor);
  return {onlineMinor,deferredMinor:deferredTotal(onlineMinor)};
}

// Only the verified number on the validated request may be linked. The
// customer's editable billing phone is deliberately outside this interface.
export async function linkPayment(env,phone,paymentId,origin){
  if(!flexible(env)||!env.PAYMENTS?.customer||!/^905\d{9}$/.test(phone))return;
  try{
    await env.PAYMENTS.customer({action:'attach',tenant:'rnxyardim',phone,paymentId,origin});
  }catch{
    // Profile enrichment cannot change checkout or dispatch a job.
    console.warn('RNX customer link unavailable');
  }
}

// Only authenticated, non-archived RNX jobs belong to the profile. A specific
// conversation must never silently substitute somebody else's request.
export async function jobContact(db,phone,ref=''){
  return db.prepare(
    "SELECT j.name,j.address,e.email FROM ops_jobs j "+
    "LEFT JOIN transport_requests t ON t.id=CAST(substr(j.source_key,5) AS INTEGER) AND 'tow:'||t.id=j.source_key "+
    "LEFT JOIN request_emails e ON e.request_key=CASE WHEN t.id IS NULL THEN j.source_key ELSE 'tow:'||t.request_key END "+
    "WHERE j.phone=? AND j.verified=1 AND j.stage NOT IN ('arsiv','iptal') AND (?='' OR j.ref=?) "+
    "ORDER BY j.id DESC LIMIT 1"
  ).bind(phone,ref,ref).first();
}

// Contact information travels only through the private service binding.
// Browsers get a short-lived, single-use ticket scoped by RNX Payment.
export async function paymentTicket(env,origin,paymentId,phone,contact){
  if(!env.PAYMENTS?.prefill||!/^905\d{9}$/.test(phone)||!/^[a-f0-9]{32}$/.test(paymentId)||
     !/^https:\/\/(?:[a-z0-9-]+\.)?rnxyardim\.com$/.test(origin))return;
  try{
    const profile=await contact()||{};
    const clean=(value,length)=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f\s]+/g,' ').trim().slice(0,length):'';
    const name=clean(profile.name,60);
    const email=optionalEmail(profile.email);
    const address=clean(profile.address,400);
    const locationOnly=/^(?:Harita noktası|Cihaz konumu)(?:$|\s)/i.test(address)||
      /[+-]?\d{1,3}\.\d+\s*[,;]\s*[+-]?\d{1,3}\.\d+/.test(address);
    const result=await env.PAYMENTS.prefill({tenant:'rnxyardim',paymentId,origin,phone,
      name:name==='Taşıma müşterisi'?'':name,email:email&&email.length<=100?email:'',address:locationOnly?'':address});
    if(typeof result?.ticket==='string'&&/^[a-f0-9]{64}$/.test(result.ticket))return result.ticket;
  }catch{ /* A temporary handoff outage must not prevent ordinary checkout. */ }
}
