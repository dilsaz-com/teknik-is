const encoder=new TextEncoder();
const purposes=new Set(['teklif','talep','odeme']);
export const mobileHint='Türkiye’deki cep telefonu numaranızı 05xx xxx xx xx biçiminde girin.';

export function mobileNumber(value){
  if(typeof value!=='string'||value.length>24)return null;
  const number=value.replace(/[ ().-]/g,'');
  return /^(?:0|(?:\+|00)?90)?5\d{9}$/.test(number)?'90'+number.slice(-10):null;
}

function randomCode(){
  // Rejection sampling keeps all six-digit values equally likely, including leading zeros.
  const sample=new Uint32Array(1);
  do{crypto.getRandomValues(sample);}while(sample[0]>=4294000000);
  return String(sample[0]%1000000).padStart(6,'0');
}

async function sign(env,...values){
  const secret=env.TRANSPORT_SMS_SECRET;
  if(!secret||secret.length<32)throw Error('SMS verification unavailable');
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(values)));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function sendChallenge(data,site,ip,env){
  const phone=mobileNumber(data?.phone);
  const purpose=data?.purpose;
  if(!phone||!purposes.has(purpose))return {status:422,message:mobileHint};
  const db=env.METRICS_DB;
  const challenge=crypto.randomUUID(),code=randomCode();
  const [phoneHash,ipHash,codeHash]=await Promise.all([
    sign(env,'phone',phone),sign(env,'ip',ip),sign(env,'code',challenge,code)
  ]);
  // Reserve the send before calling the provider. All 36 origins share the same limits.
  const [,reserved]=await db.batch([
    db.prepare('DELETE FROM transport_sms WHERE created<=unixepoch()-3600'),
    db.prepare(`INSERT INTO transport_sms(id,site,purpose,phone_hash,ip_hash,code_hash)
      SELECT ?,?,?,?,?,?
      WHERE NOT EXISTS(SELECT 1 FROM transport_sms WHERE phone_hash=? AND created>unixepoch()-60)
        AND (SELECT count(*) FROM transport_sms WHERE phone_hash=?)<5
        AND (SELECT count(*) FROM transport_sms WHERE ip_hash=?)<15
        AND (SELECT count(*) FROM transport_sms WHERE created>unixepoch()-60)<40`)
      .bind(challenge,site.domain,purpose,phoneHash,ipHash,codeHash,phoneHash,phoneHash,ipHash)
  ]);
  if(!reserved.meta.changes){
    const last=await db.prepare('SELECT max(created)+60-unixepoch() AS wait FROM transport_sms WHERE phone_hash=?').bind(phoneHash).first();
    if(last?.wait>0)return {status:429,retryAfter:last.wait,message:'Yeni kod için lütfen bekleyin.'};
    return {status:429,message:'SMS gönderim sınırına ulaşıldı. Daha sonra tekrar deneyin veya çağrı merkezini arayın.'};
  }
  let sent=false;
  try{sent=await env.PAYMENTS.sendCode({phone,code,purpose});}catch{ /* Never log the phone or code. */ }
  if(!sent)return {status:503,retryAfter:60,message:'SMS gönderimi onaylanamadı. Tekrar deneyin veya çağrı merkezini arayın.'};
  await db.prepare('UPDATE transport_sms SET sent=1 WHERE id=?').bind(challenge).run();
  return {status:200,challenge,retryAfter:60};
}

export async function checkChallenge(env,site,purpose,phone,{smsChallenge:id,smsCode:code},request){
  const number=mobileNumber(phone);
  if(!number||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||typeof code!=='string'||!/^\d{6}$/.test(code))return false;
  const [phoneHash,codeHash,requestHash]=await Promise.all([
    sign(env,'phone',number),sign(env,'code',id,code),sign(env,'request',request)
  ]);
  // Only an identical submission may retry after a lost response. A newer code supersedes the old one.
  const row=await env.METRICS_DB.prepare(`UPDATE transport_sms
    SET attempts=attempts+1, used_for=CASE WHEN code_hash=? THEN ? ELSE used_for END
    WHERE id=? AND site=? AND purpose=? AND phone_hash=? AND sent=1 AND created>unixepoch()-300
      AND ((used_for IS NULL AND attempts<5) OR (used_for=? AND code_hash=?))
      AND NOT EXISTS(SELECT 1 FROM transport_sms newer
        WHERE newer.phone_hash=transport_sms.phone_hash AND newer.sent=1 AND newer.created>transport_sms.created)
    RETURNING used_for`).bind(codeHash,requestHash,id,site.domain,purpose,phoneHash,requestHash,codeHash).first();
  return row?.used_for===requestHash;
}

export const codeError='Kod hatalı, süresi dolmuş veya deneme hakkınız bitmiş olabilir. Kodu kontrol edin ya da yeni kod isteyin.';
