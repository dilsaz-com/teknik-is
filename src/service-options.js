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
