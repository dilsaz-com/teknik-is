import {mobileNumber,sign} from './transport-sms.js';
import {limitedBody} from './transport.js';
import {flexible} from './service-options.js';

const root='rnxyardim.com', lifetime=365*86400, fresh=8*3600;
const now=()=>Math.floor(Date.now()/1000);
const random=()=>crypto.randomUUID().replaceAll('-','');
const stmt=(db,q,...args)=>db.prepare(q).bind(...args);
const tag=(env,phone)=>sign(env,'member-v1',phone);
const cookieName='__Host-rainix-mobile';
const attr='; Path=/; Secure; HttpOnly; SameSite=Strict';
export const clearDevice=cookieName+'=; Max-Age=0'+attr;

// An RNX member ID is stable across browsers and merchant changes. A phone is
// only used after verification. Never use a browser-supplied profile ID.
export async function identity(env,phone){
  const phoneTag=await tag(env,phone), db=env.METRICS_DB;
  const find=()=>stmt(db,'SELECT * FROM rnx_identities WHERE phone_tag=?',phoneTag).first();
  let row=await find();
  if(!row){
    await stmt(db,'INSERT INTO rnx_identities(member_id,phone_tag) VALUES(?,?) ON CONFLICT(phone_tag) DO NOTHING',
      random(),phoneTag).run();
    row=await find();
  }
  if(!row.payment_customer&&env.PAYMENTS?.customer){
    try{
      const result=await env.PAYMENTS.customer({tenant:'rnxyardim',action:'identify',phone});
      if(/^[a-f0-9]{32}$/.test(result?.customerId)){
        await stmt(db,'UPDATE rnx_identities SET payment_customer=? WHERE member_id=? AND payment_customer IS NULL',
          result.customerId,row.member_id).run();
        row=await find();
      }
    }catch{console.warn('RNX profile sync unavailable');}
  }
  return row;
}
async function localCookie(env,host,device){
  const sig=await sign(env,'device-v3',host,device.id);
  return cookieName+'=v3.'+device.id+'.'+sig+'; Max-Age='+Math.max(0,device.expires-now())+attr;
}
async function current(req,env,host){
  const cookie=req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='));
  const m=cookie?.match(/^__Host-rainix-mobile=v3\.([a-f0-9]{32})\.([a-zA-Z0-9+/]{43}=)$/);
  if(!m||!await validSignature(env,host,m[1],m[2]))return null;
  return stmt(env.METRICS_DB,`SELECT d.*,i.phone_tag FROM rnx_devices d JOIN rnx_identities i USING(member_id)
    WHERE d.id=? AND d.expires>? AND d.verified<=?`,m[1],now(),now()).first();
}
async function validSignature(env,host,id,sig){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.TRANSPORT_SMS_SECRET),
    {name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(sig),c=>c.charCodeAt(0)),
    new TextEncoder().encode(JSON.stringify(['device-v3',host,id])));
}
export async function deviceProof(req,env,host,phone,maxAge){
  if(!req||new URL(req.url).hostname!==host||req.headers.get('Origin')!=='https://'+host)return null;
  const device=await current(req,env,host);
  if(!device||now()-device.verified>=maxAge||device.phone_tag!==await tag(env,phone))return null;
  return localCookie(env,host,device);
}
export async function forgetBrowser(req,env,host){
  const device=await current(req,env,host);
  if(device)await stmt(env.METRICS_DB,'DELETE FROM rnx_devices WHERE id=?',device.id).run();
}
export async function registerDevice(req,env,host,phone){
  const profile=await identity(env,phone),n=now();
  const prior=await current(req,env,host);
  if(prior?.member_id===profile.member_id&&n-prior.verified<fresh)return localCookie(env,host,prior);
  const device={id:random(),expires:n+lifetime};
  if(prior)await forgetBrowser(req,env,host);
  await stmt(env.METRICS_DB,'INSERT INTO rnx_devices(id,member_id,verified,expires) VALUES (?,?,?,?)',
    device.id,profile.member_id,n,device.expires).run();
  return localCookie(env,host,device);
}
export async function cleanupDevices(db){
  await db.batch([stmt(db,'DELETE FROM rnx_device_tickets WHERE expires<=?',now()),
    stmt(db,'DELETE FROM rnx_devices WHERE expires<=?',now())]);
}

// Explicitly allow only a service in the deployed catalog and the RNX portal.
// Host-only cookies stay at their issuer. A 60 second single-use ticket gives
// one peer a local proof for the exact same phone and original verification time.
// Account login, partner access and charge authorization never accept tickets.
export async function deviceApi(req,env,routes){
  const url=new URL(req.url),host=url.hostname;
  const origin=req.headers.get('Origin')||'';
  const peer=origin.match(/^https:\/\/([a-z0-9-]+\.rnxyardim\.com)$/)?.[1];
  const service=peer&&routes.get(peer);
  if(!flexible(env)||!service?.serviceId||service.domain!==peer||url.protocol!=='https:'||
    (host!==root&&host!==peer)||req.method!=='POST'||req.headers.get('Content-Type')?.split(';')[0]!=='text/plain'||
    !env.TRANSPORT_SMS_SECRET||env.TRANSPORT_SMS_SECRET.length<32)return new Response(null,{status:403});
  const reply=(data,cookie)=>Response.json(data,{headers:{'Cache-Control':'no-store','Vary':'Origin',
    'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true',
    ...(cookie?{'Set-Cookie':cookie}:{})}});
  try{
    const ip=req.headers.get('CF-Connecting-IP')||'local';
    if(env.EVENT_LIMIT&&!(await env.EVENT_LIMIT.limit({key:'browser:'+ip})).success)return reply({});
    const body=JSON.parse(await limitedBody(req,300));
    const phone=mobileNumber(body?.phone);
    if(!phone)return reply({});
    const db=env.METRICS_DB,other=host===root?peer:root;
    if(url.pathname==='/api/cihaz/aktar'){
      const device=await current(req,env,host);
      if(!device||device.phone_tag!==await tag(env,phone)||
        ((host!==root||body.fresh)&&now()-device.verified>=fresh))return reply({});
      const ticket=random()+random();
      await stmt(db,'INSERT INTO rnx_device_tickets(digest,device,audience,source,expires) VALUES(?,?,?,?,?)',
        await sign(env,'exchange',ticket),device.id,other,host,now()+60).run();
      return reply({ticket});
    }
    if(url.pathname==='/api/cihaz/kabul'&&typeof body.ticket==='string'&&/^[a-f0-9]{64}$/.test(body.ticket)){
      const grant=await stmt(db,`DELETE FROM rnx_device_tickets WHERE digest=? AND source=? AND audience=?
        AND expires>? RETURNING device`,await sign(env,'exchange',body.ticket),other,host,now()).first();
      if(!grant)return reply({});
      const device=await stmt(db,`SELECT d.* FROM rnx_devices d JOIN rnx_identities i USING(member_id)
        WHERE d.id=? AND i.phone_tag=? AND d.expires>?`,grant.device,await tag(env,phone),now()).first();
      if(!device||body.fresh&&now()-device.verified>=fresh)return reply({});
      const old=await current(req,env,host);
      if(old&&old.id!==device.id&&old.verified>device.verified&&old.member_id===device.member_id)return reply({});
      if(host===root&&old&&old.id!==device.id)await forgetBrowser(req,env,root);
      return reply({verified:true},await localCookie(env,host,device));
    }
  }catch{/* An unavailable handoff falls back to a normal local SMS challenge. */}
  return reply({});
}

// Account data is available only through the independent portal SMS session.
// The public UI never needs a payment ID, merchant reference or stable private ID.
export async function accountProfile(env,phone){
  const profile=await identity(env,phone);
  const {count}=await stmt(env.METRICS_DB,'SELECT count(*) count FROM rnx_devices WHERE member_id=? AND expires>?',
    profile.member_id,now()).first();
  let payments=null;
  if(profile.payment_customer&&env.PAYMENTS?.customer)try{
    const history=await env.PAYMENTS.customer({tenant:'rnxyardim',action:'history',phone});
    if(history.customerId===profile.payment_customer)payments=history.payments.slice(0,20).map(p=>({
      status:p.status,amountMinor:p.amountMinor,paidMinor:p.paidMinor,refundedMinor:p.refundedMinor,
      site:new URL(p.origin).hostname,created:Math.floor(Date.parse(p.createdAt)/1000)
    }));
  }catch{/* Other account features work independently of payment history. */}
  return {phoneHint:'0'+phone.slice(2,5)+' ••• •• '+phone.slice(-2),registered:profile.created,devices:count,payments};
}
export async function forgetAll(env,phone){
  await stmt(env.METRICS_DB,`DELETE FROM rnx_devices WHERE member_id IN
    (SELECT member_id FROM rnx_identities WHERE phone_tag=?)`,await tag(env,phone)).run();
}
