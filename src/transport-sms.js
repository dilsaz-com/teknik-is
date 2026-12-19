import {deviceProof,registerDevice} from './devices.js';
import {flexible} from './service-options.js';
const encoder=new TextEncoder();
const purposes=new Set(['teklif','talep','odeme','basvuru','giris']);
// Applications share the request category and its rate limits. The server-only
// ID prefix keeps the two challenges distinct even with the same phone and site.
const category=purpose=>['basvuru','giris'].includes(purpose)?'talep':purpose;
const challengeId=(purpose,id)=>purpose==='giris'?'login:'+id:purpose==='basvuru'?'partner:'+id:id;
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

async function signingKey(env){
  const secret=env.TRANSPORT_SMS_SECRET;
  if(!secret||secret.length<32)throw Error('SMS verification unavailable');
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}

export async function sign(env,...values){
  const key=await signingKey(env);
  const bytes=await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(values)));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

const cookieName='__Host-rainix-mobile';
const lifetime=365*24*60*60;
export const receiptRecipient=(env,phone)=>sign(env,'receipt-phone',phone);
export const walletLifetime=8*60*60;
const browserProof=(site,number,expiry,nonce,version='browser-v2')=>[version,site.domain,number,expiry,nonce];

// No number or SMS code is stored in the browser. The host and normalized number
// are authenticated on every request and only the server can issue a new proof.
async function mobileProof(request,site,env,number,maxAge){
  if(!request||!number||request.headers.get('Origin')!==new URL(request.url).origin)return null;
  const cookie=request.headers.get('Cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='));
  if(cookie?.startsWith(cookieName+'=v3.')&&flexible(env))return deviceProof(request,env,site.domain,number,maxAge);
  const match=cookie?.slice(cookieName.length+1).match(/^(\d{10})\.([a-f0-9-]{36})\.([A-Za-z0-9+/]{43}=)$/);
  if(!match)return null;
  const [,expiry,nonce,token]=match;
  const remaining=Number(expiry)-Math.floor(Date.now()/1000);
  if(remaining<=0||remaining>lifetime||lifetime-remaining>=maxAge)return null;
  const signature=Uint8Array.from(atob(token),c=>c.charCodeAt(0));
  const key=await signingKey(env);
  const valid=version=>crypto.subtle.verify('HMAC',key,signature,
    encoder.encode(JSON.stringify(browserProof(site,number,expiry,nonce,version))));
  // Older proofs were refreshed even without an SMS. They retain their
  // convenience for booking, but never unlock a card.
  if(!await valid('browser-v2')&&!(maxAge===Infinity&&await valid('browser-v1')))return null;
  return cookie+'; Max-Age='+remaining+'; Path=/; Secure; HttpOnly; SameSite=Strict';
}

export async function remembered(request,site,env,number,maxAge=Infinity){
  return !!await mobileProof(request,site,env,number,maxAge);
}

export async function verifyMobile(request,env,site,purpose,phone,proof,fields,fresh=false){
  const number=mobileNumber(phone);
  if(!number||!purposes.has(purpose))return null;
  const existing=await mobileProof(request,site,env,number,fresh?walletLifetime:Infinity);
  if(existing)return existing;
  if(!await checkChallenge(env,site,purpose,phone,proof,fields))return null;
  if(flexible(env)&&request&&purpose!=='basvuru'&&site.domain.endsWith('.rnxyardim.com'))
    return registerDevice(request,env,site.domain,number);
  const expiry=String(Math.floor(Date.now()/1000)+lifetime),nonce=crypto.randomUUID();
  const token=await sign(env,...browserProof(site,number,expiry,nonce));
  return `${cookieName}=${expiry}.${nonce}.${token}; Max-Age=${lifetime}; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

export function withMobileCookie(response,cookie){
  if(cookie&&response.ok)response.headers.set('Set-Cookie',cookie);
  return response;
}

export async function sendChallenge(data,site,ip,env,request){
  const phone=mobileNumber(data?.phone);
  const purpose=data?.purpose;
  if(!phone||!purposes.has(purpose))return {status:422,message:mobileHint};
  if(purpose!=='giris'&&await remembered(request,site,env,phone,data.fresh===true?walletLifetime:Infinity))return {status:200,verified:true};
  if(data.checkOnly===true)return {status:200,verified:false,...(flexible(env)&&!['basvuru','giris'].includes(purpose)?{shared:true}:{})};
  const db=env.METRICS_DB;
  const challenge=crypto.randomUUID(),code=randomCode();
  const [phoneHash,ipHash,codeHash]=await Promise.all([
    sign(env,'phone',phone),sign(env,'ip',ip),sign(env,'code',challenge,code)
  ]);
  // A checkout and a subsequent account login need different codes. Keep the
  // global anti-abuse quotas, but scope cooldown and replacement to the flow.
  const login=Number(purpose==='giris');
  const [,reserved]=await db.batch([
    db.prepare('DELETE FROM transport_sms WHERE created<=unixepoch()-3600'),
    db.prepare(`INSERT INTO transport_sms(id,site,purpose,phone_hash,ip_hash,code_hash)
      SELECT ?,?,?,?,?,?
      WHERE NOT EXISTS(SELECT 1 FROM transport_sms WHERE phone_hash=? AND (id LIKE 'login:%')=? AND created>unixepoch()-60)
        AND (SELECT count(*) FROM transport_sms WHERE phone_hash=?)<5
        AND (SELECT count(*) FROM transport_sms WHERE ip_hash=?)<15
        AND (SELECT count(*) FROM transport_sms WHERE created>unixepoch()-60)<40`)
      .bind(challengeId(purpose,challenge),site.domain,category(purpose),phoneHash,ipHash,codeHash,phoneHash,login,phoneHash,ipHash)
  ]);
  if(!reserved.meta.changes){
    const last=await db.prepare(`SELECT max(created)+60-unixepoch() AS wait FROM transport_sms
      WHERE phone_hash=? AND (id LIKE 'login:%')=?`).bind(phoneHash,login).first();
    if(last?.wait>0){
      // A repeated tap or a lost response can recover the existing login.
      // Never reset attempts, extend the validity time or return the SMS code.
      if(login){
        const pending=await pendingLogin(env,site,phone,ipHash);
        if(pending)return {status:200,...pending,resumed:true};
      }
      return {status:429,retryAfter:last.wait,message:'Yeni kod için '+last.wait+' saniye bekleyin.'};
    }
    const limits=await db.prepare(`SELECT max(
      coalesce((SELECT min(created)+3600 FROM transport_sms WHERE phone_hash=? HAVING count(*)>=5),0),
      coalesce((SELECT min(created)+3600 FROM transport_sms WHERE ip_hash=? HAVING count(*)>=15),0),
      coalesce((SELECT min(created)+60 FROM transport_sms WHERE created>unixepoch()-60 HAVING count(*)>=40),0)
      )-unixepoch() AS wait`).bind(phoneHash,ipHash).first();
    return {status:429,retryAfter:Math.max(1,limits?.wait||60),message:'SMS gönderim sınırına ulaşıldı. Daha sonra tekrar deneyin veya çağrı merkezini arayın.'};
  }
  let sent=false;
  try{sent=await env.PAYMENTS.sendCode({phone,code,purpose});}catch{ /* Never log the phone or code. */ }
  if(!sent)return {status:503,retryAfter:60,message:'SMS gönderimi onaylanamadı. Tekrar deneyin veya çağrı merkezini arayın.'};
  const sentRow=await db.prepare('UPDATE transport_sms SET sent=1 WHERE id=? RETURNING created+300-unixepoch() AS expiresIn').bind(challengeId(purpose,challenge)).first();
  if(login)return {status:200,challenge,retryAfter:Math.max(0,sentRow.expiresIn-240),expiresIn:sentRow.expiresIn};
  return {status:200,challenge,retryAfter:60};
}

export async function checkChallenge(env,site,purpose,phone,{smsChallenge:id,smsCode:code},request){
  const number=mobileNumber(phone);
  if(!number||!purposes.has(purpose)||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||typeof code!=='string'||!/^\d{6}$/.test(code))return false;
  const [phoneHash,codeHash,requestHash]=await Promise.all([
    sign(env,'phone',number),sign(env,'code',id,code),sign(env,'request',request)
  ]);
  // An identical form or checkout may retry. Login codes are single-use,
  // including after logout. Only newer codes from the same flow supersede one.
  const row=await env.METRICS_DB.prepare(`UPDATE transport_sms
    SET attempts=attempts+1, used_for=CASE WHEN code_hash=? THEN ? ELSE used_for END
    WHERE id=? AND site=? AND purpose=? AND phone_hash=? AND sent=1 AND created>unixepoch()-300
      AND ((used_for IS NULL AND attempts<5) OR (id NOT LIKE 'login:%' AND used_for=? AND code_hash=?))
      AND NOT EXISTS(SELECT 1 FROM transport_sms newer
        WHERE newer.phone_hash=transport_sms.phone_hash AND newer.sent=1 AND newer.created>transport_sms.created
          AND (newer.id LIKE 'login:%')=(transport_sms.id LIKE 'login:%'))
    RETURNING used_for`).bind(codeHash,requestHash,challengeId(purpose,id),site.domain,category(purpose),phoneHash,requestHash,codeHash).first();
  return row?.used_for===requestHash;
}

export const codeError='Kod hatalı, süresi dolmuş veya deneme hakkınız bitmiş olabilir. Kodu kontrol edin ya da yeni kod isteyin.';

// Only the most recent successfully sent login can be resumed.
export async function pendingLogin(env,site,phone,ipHash){
  const row=await env.METRICS_DB.prepare(`SELECT id,ip_hash,attempts,used_for,created+300-unixepoch() expiresIn
    FROM transport_sms WHERE site=? AND phone_hash=? AND id LIKE 'login:%' AND sent=1
    AND created>unixepoch()-300 ORDER BY created DESC LIMIT 1`)
    .bind(site.domain,await sign(env,'phone',phone)).first();
  if(!row||row.attempts>=5||row.used_for||(ipHash&&row.ip_hash!==ipHash))return null;
  return {challenge:row.id.slice('login:'.length),expiresIn:row.expiresIn,retryAfter:Math.max(0,row.expiresIn-240)};
}

// Keep the mobile number and OTP out of web storage. This short-lived ticket
// only restores the code entry screen. It is never accepted as login proof.
async function resumeKey(env){
  const material=await crypto.subtle.digest('SHA-256',encoder.encode('RNX login resume v1:'+env.TRANSPORT_SMS_SECRET));
  return crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt']);
}
export async function loginTicket(env,site,phone,challenge){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(site.domain)},await resumeKey(env),
    encoder.encode(JSON.stringify([phone,challenge,Date.now()+300000])));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(bytes)));
}
export async function restoreLogin(env,site,ticket){
  if(typeof ticket!=='string'||!ticket||ticket.length>200)return null;
  try{
    const bytes=Uint8Array.from(atob(ticket),c=>c.charCodeAt(0));
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(site.domain)},
      await resumeKey(env),bytes.slice(12));
    const [phone,challenge,until]=JSON.parse(new TextDecoder().decode(raw));
    if(until<=Date.now())return null;
    const pending=await pendingLogin(env,site,phone);
    return pending?.challenge===challenge?{...pending,phone:'0'+phone.slice(-10),resumed:true}:null;
  }catch{return null;}
}
