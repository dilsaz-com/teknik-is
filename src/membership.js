import {bad,one,rows,run,query,rootHost} from './ops-data.js';
import {jobContact,paymentTicket} from './service-options.js';

const plan=(plan,name,amountMinor,messages,photos,videos)=>({plan,name,amountMinor,limits:{messages,photos,videos}});
const free=plan('free','Ücretsiz',0,10,3,1);
export const plans=[plan('plus','Plus',7900,60,15,4),plan('plus_max','Plus+',14900,150,40,10),plan('gold','Altın',29900,400,100,25)];
const current="SELECT * FROM ops_memberships WHERE phone=? AND state NOT IN ('failed','cancelled','replaced')";
const now=()=>Math.floor(Date.now()/1000);
const getPlan=id=>plans.find(p=>p.plan===id);
const paid=row=>row?.state==='paid'&&row.period_start<=now()&&row.period_end>now();
const unavailable=()=>bad('Üyelik ödemesi şu an doğrulanamıyor. Ödeme durumunu tekrar kontrol edin.',503);
const safeUrl=url=>typeof url==='string'&&/^https:\/\/payment\.rnxyardim\.com\/pay\/[a-f0-9]{32}$/.test(url)?url:null;
const knownProvider=value=>value==='paytr'||value==='rnx';

// A deliberate launch from the signed-in portal, never a poll, chat read,
// bearer link or renewal. Neither the URL nor any contact field is client input.
export async function membershipCheckout(env,phone,key,ref){
  const row=await one(env.METRICS_DB,current,phone);
  if(!initialCheckout(row)||row.order_key!==key||row.state!=='open'||!safeUrl(row.checkout))return null;
  const profile=()=>jobContact(env.METRICS_DB,phone,ref);
  const ticket=await paymentTicket(env,'https://'+rootHost,row.checkout.slice(-32),phone,profile);
  return {url:row.checkout,ticket,recurring:!!row.auto_requested&&knownProvider(row.renewal_provider)};
}

async function capabilities(env){
  const vaultOrigin=env.RNX_VAULT_ORIGIN==='https://kasa.payment.rnxyardim.com'?env.RNX_VAULT_ORIGIN:null;
  let r;
  try{
    r=await env.PAYMENTS?.membership?.({action:'capabilities',renewalProvider:'auto',vaultOrigin});
  }catch{ /* Status and cancellation remain accessible during an outage. */ }
  const oneTimeAvailable=r?.enabled===true;
  // Only the selected provider may enroll a card. RNX requires the pinned
  // production frame. A legacy response can still offer one-time payments.
  const provider=r?.renewalProvider;
  const allowed=knownProvider(provider)&&(provider!=='rnx'||vaultOrigin)&&
    typeof r.enabled==='boolean'&&r.recurring===true&&Array.isArray(r.recurringPlans)
    ?r.recurringPlans:[];
  const options=plans.map(item=>({...item,recurringAvailable:allowed.some(p=>
    p?.plan===item.plan&&p.amountMinor===item.amountMinor)}));
  const recurringAvailable=options.some(p=>p.recurringAvailable);
  return {enabled:oneTimeAvailable||recurringAvailable,oneTimeAvailable,recurringAvailable,
    ...(recurringAvailable?{renewalProvider:provider}:{}),plans:options};
}

function details(row,action){
  return {action:action==='recheck'?'status':action,...(action==='recheck'?{recheck:true}:{}),
    key:row.order_key,plan:row.plan,amountMinor:row.amount_minor,
    origin:'https://'+rootHost,recurring:!!row.auto_requested,consentAt:row.consent_at,
    ...(action==='start'&&row.auto_requested?{renewalProvider:row.renewal_provider,verifiedPhone:row.phone}:{})};
}

// Only an unpaid initial checkout can be retired by the customer. A request
// to retry asks the POS for a final decision, never for a second charge.
const initialCheckout=row=>!!row&&row.period_start==null&&row.period_end==null&&!row.renewing&&
  !row.renewal_stopped&&['starting','open','pending','review'].includes(row.state);

// The POS owns the retry schedule. The portal keeps the existing order locked
// through a missed renewal, including a possible late bank confirmation.
const inCollection=row=>row?.auto_requested===1&&!paid(row)&&
  ['paid','pending'].includes(row.state)&&!!(row.renewing||row.renewal_stopped);
function collection(row,r,at){
  if(r.state!=='pending'||r.renewing===undefined)return null;
  if(row.auto_requested!==1||r.url)return unavailable();
  if(r.renewing===false)return {billingStatus:'stopped'};
  const {billingStatus,billingDeadline,retryAt=null}=r;
  if(r.renewing!==true||row.renewal_stopped||!['pending','failed'].includes(billingStatus)||
     !Number.isSafeInteger(billingDeadline)||billingDeadline<=row.consent_at||billingDeadline>at+15*86400+60||
     (retryAt!==null&&(billingStatus!=='failed'||!Number.isSafeInteger(retryAt)||
       retryAt>=billingDeadline||retryAt<billingDeadline-15*86400)))return unavailable();
  return {billingStatus,billingDeadline,retryAt};
}

// Only accept information from the private service binding. Stale concurrent polls cannot
// overwrite a newer cancellation, enable automatic renewal or unlock a duplicate checkout.
async function reconcile(env,row,action){
  const db=env.METRICS_DB;
  const r=await env.PAYMENTS.membership(details(row,action));
  if(!r||!['open','pending','paid','review','failed','cancelled'].includes(r.state))return unavailable();
  if(['failed','cancelled'].includes(r.state)&&(r.url||r.renewing||r.periodStart||r.periodEnd))return unavailable();
  const nowSec=now();
  const validPaid=r.state==='paid'&&r.plan===row.plan&&r.amountMinor===row.amount_minor&&
    Number.isSafeInteger(r.periodStart)&&Number.isSafeInteger(r.periodEnd)&&r.periodStart<=nowSec+60&&
    r.periodEnd>nowSec&&r.periodEnd-r.periodStart<=32*86400&&r.periodStart>=row.consent_at-60&&r.periodEnd>r.periodStart&&
    r.periodStart>=(row.period_start||0)&&r.periodEnd>=(row.period_end||0)&&
    typeof r.renewing==='boolean'&&(!r.renewing||(row.auto_requested===1&&!row.renewal_stopped));
  if(r.state==='paid'&&!validPaid)return unavailable();
  if(paid(row)&&!validPaid)return unavailable();
  const billing=collection(row,r,nowSec);
  if(inCollection(row)&&(['open','review'].includes(r.state)||(r.state==='pending'&&!billing)))return unavailable();
  const url=['open','pending'].includes(r.state)?safeUrl(r.url):null;
  if(r.state==='open'&&!url)return unavailable();
  const writes=[query(db,`UPDATE ops_memberships SET state=?,period_start=COALESCE(?,period_start),period_end=COALESCE(?,period_end),
    renewing=?,checkout=?,checked_at=?,renewal_stopped=max(renewal_stopped,?),revision=revision+1 WHERE order_key=? AND revision=?`,
    r.state,validPaid?r.periodStart:null,validPaid?r.periodEnd:null,(validPaid||billing)&&r.renewing?1:0,url,nowSec,
    +(billing?.billingStatus==='stopped'||(action==='cancel'&&validPaid&&!r.renewing)),row.order_key,row.revision)];
  if(row.previous_key&&['failed','cancelled'].includes(r.state)&&!row.period_start)
    writes.push(query(db,`UPDATE ops_memberships SET state='paid',revision=revision+1
      WHERE order_key=? AND state='replaced' AND period_end>unixepoch() AND changes()=1`,row.previous_key));
  const [updated]=await db.batch(writes);
  const latest=await one(db,current,row.phone);
  // Never attach a stale poll's dates to a newer subscription or cancellation.
  if(billing&&updated.meta.changes===1&&latest?.order_key===row.order_key&&latest.revision===row.revision+1&&
     latest.state==='pending'&&!!latest.renewing===r.renewing)latest.billing=billing;
  return latest;
}
async function sync(env,row,force=false){
  if(!row)return null;
  if(!force&&(paid(row)||row.checked_at>now()-12))return row;
  // Old consent did not identify a provider. Reconcile an ambiguous payment by
  // its original key without starting a new enrollment against today's default.
  const start=row.state==='starting'&&(!row.auto_requested||knownProvider(row.renewal_provider));
  try{return await reconcile(env,row,start?'start':'status');}
  catch{
    // Keep an ambiguous order locked; never issue a second checkout on network failure.
    await run(env.METRICS_DB,'UPDATE ops_memberships SET checked_at=? WHERE order_key=? AND revision=?',now(),row.order_key,row.revision);
    return one(env.METRICS_DB,current,row.phone);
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
  let attempted=row;
  const caps=await capabilities(env);
  if(action==='membership-start'){
    const item=getPlan(data.plan);
    if(data.consent!==true||typeof data.recurring!=='boolean'||!item||data.amountMinor!==item.amountMinor||
       (data.recurring?!knownProvider(data.renewalProvider):Object.hasOwn(data,'renewalProvider'))||
       Object.keys(data).some(k=>!['plan','amountMinor','consent','recurring','renewalProvider','replaceKey'].includes(k)))
      bad('Paketi, aylık ücreti ve ödeme tercihinizi kontrol edin.');
    if(data.recurring?!caps.plans.some(p=>p.plan===item.plan&&p.recurringAvailable):!caps.oneTimeAvailable)
      bad('Bu ödeme seçeneği şu an kullanılamıyor.',503);
    if(data.recurring&&data.renewalProvider!==caps.renewalProvider)
      bad('Kart saklama hizmeti değişti. Paketlere dönüp yeni ödeme koşullarını kontrol edin.',409);
    if(data.recurring&&row?.auto_requested&&row.renewal_provider!==data.renewalProvider)
      bad('Devam eden üyeliğiniz veya ödemeniz var. Önce durumunu kontrol edin.',409);
    row=await sync(env,row);
    if(data.replaceKey!==undefined){
      if(data.recurring||typeof data.replaceKey!=='string')bad('Paket yükseltme tek seferliktir.');
      if(!row||row.previous_key!==data.replaceKey)row=await upgrade(env,row,item,data.replaceKey);
    }else if(!row){
      await run(db,`INSERT OR IGNORE INTO ops_memberships(order_key,phone,plan,amount_minor,consent_at,auto_requested,renewal_provider,state)
        VALUES(?,?,?,?,unixepoch(),?,?,'starting')`,crypto.randomUUID(),phone,item.plan,item.amountMinor,+data.recurring,data.renewalProvider??null);
      row=await one(db,current,phone);
    }
    if(!row||row.plan!==item.plan||row.amount_minor!==item.amountMinor||!!row.auto_requested!==data.recurring||
       (data.recurring&&row.renewal_provider!==data.renewalProvider)||paid(row)||inCollection(row))
      bad('Devam eden üyeliğiniz veya ödemeniz var. Önce durumunu kontrol edin.',409);
    attempted=row;
    row=await sync(env,row,true);
  }else if(action==='membership-retry'){
    if(!initialCheckout(row)||row.order_key!==data.key||data.confirm!==true||
        Object.keys(data).some(k=>k!=='key'&&k!=='confirm'))
      bad('Ödeme bilgisi değişti. Önce güncel durumu kontrol edin.',409);
    try{row=await reconcile(env,row,'retry');}catch{return unavailable();}
  }else if(action==='membership-recheck'){
    if(row)try{row=await reconcile(env,row,'recheck');}catch{return unavailable();}
  }else if(action==='membership-cancel'){
    if(!row||row.order_key!==data.key||data.confirm!==true)bad('Üyelik bilgisi değişti. Yeniden kontrol edin.',409);
    try{row=await reconcile(env,row,'cancel');}catch{return unavailable();}
    if(row&&(row.renewing||(!paid(row)&&!(row.state==='pending'&&row.renewal_stopped))))
      bad('İptal henüz doğrulanmadı. Ödeme durumunu kontrol edin.',409);
  }else row=await sync(env,row,action==='membership');
  const access=await currentAccess(db,row);
  const counts=await usage(db,phone,access);
  // A scheduler or another authenticated tab can have closed the order before
  // the dialog was opened. Only preselect the plan, never its previous consent.
  if(!row&&!attempted&&['membership','membership-recheck'].includes(action)){
    const last=await one(db,`SELECT plan,state,period_start FROM ops_memberships WHERE phone=?
      ORDER BY consent_at DESC,rowid DESC LIMIT 1`,phone);
    if(last?.state==='failed'&&last.period_start==null)attempted=last;
  }
  const retryPlan=action!=='membership-cancel'&&attempted&&attempted.period_start==null&&
    (!row||row.order_key===attempted.previous_key&&paid(row))?attempted.plan:null;
  const order=row?{key:row.order_key,plan:row.plan,name:getPlan(row.plan).name,amountMinor:row.amount_minor,
    ...(row.auto_requested&&knownProvider(row.renewal_provider)?{renewalProvider:row.renewal_provider}:{}),
    recurring:!!row.auto_requested,state:paid(row)?'paid':row.state==='paid'?'pending':row.state,url:safeUrl(row.checkout),
    ...(initialCheckout(row)?{canRequestRetry:true}:{}),
    ...(inCollection(row)?row.billing||{billingStatus:row.renewal_stopped?'stopped':'checking'}:{})}:null;
  return {plan:access.plan,name:access.name,limits:access.limits,...counts,...caps,...(retryPlan?{retryPlan}:{}),
    canUpgrade:caps.oneTimeAvailable&&upgradeable(row,counts.exhausted),
    periodEnd:access.until||null,renewing:!!row?.renewing,order};
}
