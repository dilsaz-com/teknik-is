import {mobileNumber,receiptRecipient} from './transport-sms.js';

// The database and private SMS binding keep the six digits. Only the
// public number has a prefix, including for requests made before the change.
export function publicReference(code){
  return typeof code==='string'&&/^[1-9]\d{5}$/.test(code)?'RNX-'+code:null;
}
export function trackingDigits(value){
  return value.replace(/^RNX-(?=[1-9]\d{5}$)/i,'');
}

const range=900000;
export function trackingNumber(){
  const bytes=new Uint32Array(1);
  const limit=Math.floor(2**32/range)*range;
  do{crypto.getRandomValues(bytes);}while(bytes[0]>=limit);
  return String(100000+bytes[0]%range);
}

// A conflict on the code needs another draw. A conflict on the subject is a retry
// of the same request and must reuse the first receipt, even on concurrent callbacks.
export async function trackingFor(db,subject,archive=false){
  for(let i=0;i<32;i++){
    const row=await db.prepare(`INSERT OR IGNORE INTO rnx_tracking(subject,code,sms_state)
      VALUES(?,?,?) RETURNING code`).bind(subject,trackingNumber(),archive?'legacy':'pending').first();
    if(row)return row.code;
    const existing=await db.prepare('SELECT code FROM rnx_tracking WHERE subject=?').bind(subject).first();
    if(existing)return existing.code;
  }
  throw Error('Tracking number unavailable');
}

export async function syncTowPartners(db){
  await db.prepare(`INSERT OR IGNORE INTO ops_partners(phone,name,service,address,lat,lon,created)
    SELECT phone,name,'cekici',address,lat,lon,unixepoch(created) FROM transport_partners t
    WHERE NOT EXISTS(SELECT 1 FROM ops_partners p WHERE p.phone=t.phone AND p.service='cekici')`).run();
}

export async function towPartnerReference(db,phone){
  await syncTowPartners(db);
  const partner=await db.prepare("SELECT id FROM ops_partners WHERE phone=? AND service='cekici'").bind(phone).first();
  if(!partner)throw Error('Missing partner');
  return trackingFor(db,'partner:'+partner.id);
}

async function sendReceipt(env,reference,recipient,kind){
  const db=env.METRICS_DB,phone=mobileNumber(recipient);
  if(!phone||!env.PAYMENTS?.sendReceipt||!env.TRANSPORT_SMS_SECRET){
    await db.prepare("UPDATE rnx_tracking SET sms_state=? WHERE code=? AND sms_state='pending'")
      .bind(phone?'unavailable':'no_mobile',reference).run();
    return;
  }
  const digest=await receiptRecipient(env,phone);
  // The provider has no idempotency key. Reserve before the RPC and never replay
  // an ambiguous result. Unverified form submissions must not flood one number.
  const claim=await db.prepare(`UPDATE rnx_tracking SET recipient_hash=?, sms_at=unixepoch(), sms_state=CASE
      WHEN (SELECT count(*) FROM rnx_tracking WHERE recipient_hash=? AND sms_at>unixepoch()-3600 AND sms_state!='limited')>=5
        OR (SELECT count(*) FROM rnx_tracking WHERE sms_at>unixepoch()-60 AND sms_state!='limited')>=40
      THEN 'limited' ELSE 'sending' END
    WHERE code=? AND sms_state='pending' RETURNING sms_state`).bind(digest,digest,reference).first();
  if(claim?.sms_state!=='sending')return;
  let state='unknown';
  try{
    const accepted=await env.PAYMENTS.sendReceipt({phone,kind,reference});
    if(accepted===true)state='accepted';
    else if(accepted===false)state='failed';
  }catch{ /* A timeout does not establish non-delivery. */ }
  await db.prepare("UPDATE rnx_tracking SET sms_state=? WHERE code=? AND sms_state='sending'").bind(state,reference).run();
}

export async function confirmReceipt(env,reference,recipient,kind){
  const sending=sendReceipt(env,reference,recipient,kind).catch(()=>console.error('RNX receipt status unavailable'));
  if(env.waitForReceipt)env.waitForReceipt(sending);
  else await sending;
}
