import {bad,one,rows,run,query,rootHost} from './ops-data.js';

const plan=(plan,name,amountMinor,messages,photos,videos)=>({plan,name,amountMinor,limits:{messages,photos,videos}});
const free=plan('free','Ücretsiz',0,10,3,1);
export const plans=[plan('plus','Plus',7900,60,15,4),plan('plus_max','Plus+',14900,150,40,10),plan('gold','Altın',29900,400,100,25)];
const current="SELECT * FROM ops_memberships WHERE phone=? AND state NOT IN ('failed','cancelled','replaced')";
const now=()=>Math.floor(Date.now()/1000);
const getPlan=id=>plans.find(p=>p.plan===id);
const paid=row=>row?.state==='paid'&&row.period_start<=now()&&row.period_end>now();
const unavailable=()=>bad('Üyelik ödemesi şu an doğrulanamıyor. Ödeme durumunu tekrar kontrol edin.',503);
const safeUrl=url=>typeof url==='string'&&/^https:\/\/payment\.rnxyardim\.com\/pay\/[a-f0-9]{32}$/.test(url)?url:null;

async function capabilities(env){
  try{
    const r=await env.PAYMENTS?.membership?.({action:'capabilities'});
    return {enabled:r?.enabled===true,recurringAvailable:r?.enabled===true&&r?.recurring===true};
  }catch{return {enabled:false,recurringAvailable:false};}
}

function details(row,action){
  return {action,key:row.order_key,plan:row.plan,amountMinor:row.amount_minor,
    origin:'https://'+rootHost,recurring:!!row.auto_requested,consentAt:row.consent_at};
}

// Only accept information from the private service binding. Stale concurrent polls cannot
// overwrite a newer cancellation, enable automatic renewal or unlock a duplicate checkout.
async function reconcile(env,row,action){
  const db=env.METRICS_DB;
  const r=await env.PAYMENTS.membership(details(row,action));
  if(!r||!['open','pending','paid','review','failed','cancelled'].includes(r.state))return unavailable();
  const nowSec=now();
  const validPaid=r.state==='paid'&&r.plan===row.plan&&r.amountMinor===row.amount_minor&&
    Number.isSafeInteger(r.periodStart)&&Number.isSafeInteger(r.periodEnd)&&r.periodStart<=nowSec+60&&
    r.periodEnd>nowSec&&r.periodEnd-r.periodStart<=32*86400&&r.periodStart>=row.consent_at-60&&r.periodEnd>r.periodStart&&
    r.periodStart>=(row.period_start||0)&&r.periodEnd>=(row.period_end||0)&&
    typeof r.renewing==='boolean'&&(!r.renewing||(row.auto_requested===1&&!row.renewal_stopped));
  if(r.state==='paid'&&!validPaid)return unavailable();
  if(paid(row)&&!validPaid)return unavailable();
  const url=['open','pending'].includes(r.state)?safeUrl(r.url):null;
  if(r.state==='open'&&!url)return unavailable();
  const writes=[query(db,`UPDATE ops_memberships SET state=?,period_start=COALESCE(?,period_start),period_end=COALESCE(?,period_end),
    renewing=?,checkout=?,checked_at=?,renewal_stopped=max(renewal_stopped,?),revision=revision+1 WHERE order_key=? AND revision=?`,
    r.state,validPaid?r.periodStart:null,validPaid?r.periodEnd:null,+(validPaid&&r.renewing),url,nowSec,
    +(action==='cancel'&&validPaid&&!r.renewing),row.order_key,row.revision)];
  if(row.previous_key&&['failed','cancelled'].includes(r.state)&&!row.period_start)
    writes.push(query(db,`UPDATE ops_memberships SET state='paid',revision=revision+1
      WHERE order_key=? AND state='replaced' AND period_end>unixepoch() AND changes()=1`,row.previous_key));
  await db.batch(writes);
  return one(db,current,row.phone);
}
async function sync(env,row,force=false){
  if(!row)return null;
  if(!force&&(paid(row)||row.checked_at>now()-12))return row;
  try{return await reconcile(env,row,row.state==='starting'?'start':'status');}
  catch{
    // Keep an ambiguous order locked; never issue a second checkout on network failure.
    await run(env.METRICS_DB,'UPDATE ops_memberships SET checked_at=? WHERE order_key=? AND revision=?',now(),row.order_key,row.revision);
    return row;
  }
}
export async function syncMemberships(env){
  const pending=await rows(env.METRICS_DB,`SELECT * FROM ops_memberships
    WHERE (state IN ('starting','open','pending','review') OR (state='paid' AND period_end<=unixepoch()))
    ORDER BY checked_at LIMIT 8`);
  for(const row of pending)await sync(env,row);
}

function entitlement(row){
  const item=paid(row)&&getPlan(row.plan);
  return item?{...item,bucket:row.order_key+':'+row.period_start,until:row.period_end}:
    {...free,bucket:'free',until:0};
}

// Public forms may request a first assessment. They never spend paid entitlements
// assigned to somebody else's number. Claiming a job does not reset its usage.
export async function accessFor(env,job){
  if(!job.verified)return entitlement(null);
  return currentAccess(env.METRICS_DB,await sync(env,await one(env.METRICS_DB,current,job.phone)));
}
async function currentAccess(db,row){
  // While an upgrade is in checkout the previous (exhausted) allowance still applies.
  if(row?.previous_key&&!row.period_start){
    const prior=await one(db,"SELECT * FROM ops_memberships WHERE order_key=? AND phone=? AND state='replaced'",row.previous_key,row.phone);
    if(prior)return entitlement({...prior,state:'paid'});
  }
  return entitlement(row);
}
function upgradeable(row,exhausted){
  return paid(row)&&exhausted&&row.plan!=='gold'&&!row.renewing&&(!row.auto_requested||row.renewal_stopped===1);
}
async function upgrade(env,row,item,key){
  const db=env.METRICS_DB;
  if(!row||row.order_key!==key||item.amountMinor<=row.amount_minor||
      !upgradeable(row,(await usage(db,row.phone,entitlement(row))).exhausted))
    bad('Paket yükseltme için önce kullanım durumunuzu kontrol edin.',409);
  await db.batch([
    query(db,`UPDATE ops_memberships SET state='replaced',revision=revision+1
      WHERE order_key=? AND revision=? AND state='paid' AND renewing=0 AND period_end>unixepoch()`,key,row.revision),
    query(db,`INSERT INTO ops_memberships(order_key,phone,plan,amount_minor,consent_at,auto_requested,state,previous_key)
      SELECT ?,?,?,?,unixepoch(),0,'starting',? WHERE changes()=1`,crypto.randomUUID(),row.phone,item.plan,item.amountMinor,key)
  ]);
  return one(db,current,row.phone);
}

// A pending request reserves one message. Failed responses/timeouts are released.
// Limits are tested inside the same D1 statement as the write, across all service sites.
const metered=` FROM ops_jobs j JOIN ops_ai_turns t ON t.job=j.id JOIN ops_ai_meter m ON m.turn=t.id
  WHERE j.phone=? AND m.bucket=? AND (t.state='ready' OR (t.state IN ('pending','upload') AND t.started>unixepoch()-60))`;
const usageSQL=`SELECT count(*) messages,count(CASE WHEN t.photo IN ('chat','original') THEN 1 END) photos,
  count(CASE WHEN t.photo='video' THEN 1 END) videos`+metered;
export function admission(phone,access){
  const {messages,photos,videos}=access.limits;
  return {sql:`EXISTS(SELECT 1 FROM (${usageSQL}) WHERE messages<? AND photos<? AND videos<?) AND (?=0 OR unixepoch()<?)`,
    args:[phone,access.bucket,messages,photos,videos,access.until,access.until]};
}
export async function usage(db,phone,access){
  const used=await one(db,usageSQL,phone,access.bucket);
  return {used,exhausted:Object.keys(access.limits).some(k=>used[k]>=access.limits[k])};
}

export async function membership(env,phone,action='read',data={}){
  const db=env.METRICS_DB;
  let row=await one(db,current,phone);
  const caps=await capabilities(env);
  if(action==='membership-start'){
    const item=getPlan(data.plan);
    if(data.consent!==true||typeof data.recurring!=='boolean'||!item||data.amountMinor!==item.amountMinor||
       Object.keys(data).some(k=>!['plan','amountMinor','consent','recurring','replaceKey'].includes(k)))
      bad('Paketi, aylık ücreti ve ödeme tercihinizi kontrol edin.');
    if(!caps.enabled||(data.recurring&&!caps.recurringAvailable))bad('Bu ödeme seçeneği şu an kullanılamıyor.',503);
    row=await sync(env,row);
    if(data.replaceKey!==undefined){
      if(data.recurring||typeof data.replaceKey!=='string')bad('Paket yükseltme tek seferliktir.');
      if(!row||row.previous_key!==data.replaceKey)row=await upgrade(env,row,item,data.replaceKey);
    }else if(!row){
      await run(db,`INSERT OR IGNORE INTO ops_memberships(order_key,phone,plan,amount_minor,consent_at,auto_requested,state)
        VALUES(?,?,?,?,unixepoch(),?,'starting')`,crypto.randomUUID(),phone,item.plan,item.amountMinor,+data.recurring);
      row=await one(db,current,phone);
    }
    if(!row||row.plan!==item.plan||row.amount_minor!==item.amountMinor||!!row.auto_requested!==data.recurring||paid(row))
      bad('Devam eden üyeliğiniz veya ödemeniz var. Önce durumunu kontrol edin.',409);
    row=await sync(env,row,true);
  }else if(action==='membership-cancel'){
    if(!row||row.order_key!==data.key||data.confirm!==true)bad('Üyelik bilgisi değişti. Yeniden kontrol edin.',409);
    try{row=await reconcile(env,row,'cancel');}catch{return unavailable();}
    if(row&&(!paid(row)||row.renewing))bad('İptal henüz doğrulanmadı. Ödeme durumunu kontrol edin.',409);
  }else row=await sync(env,row,action==='membership');
  const access=await currentAccess(db,row);
  const counts=await usage(db,phone,access);
  const order=row?{key:row.order_key,plan:row.plan,name:getPlan(row.plan).name,amountMinor:row.amount_minor,
    recurring:!!row.auto_requested,state:paid(row)?'paid':row.state==='paid'?'pending':row.state,url:safeUrl(row.checkout)}:null;
  return {plan:access.plan,name:access.name,limits:access.limits,...counts,plans,...caps,canUpgrade:upgradeable(row,counts.exhausted),
    periodEnd:access.until||null,renewing:!!row?.renewing,order};
}
