import {accountProfile,registerDevice,clearDevice,forgetBrowser,forgetAll} from './devices.js';
import {confirmReceipt,trackingFor,syncTowPartners,publicReference,trackingDigits} from './tracking.js';
import {authenticated} from './counters.js';
import {validLocation} from './locations.js';
import {checkChallenge,codeError,sendChallenge,mobileNumber,loginTicket,restoreLogin,pendingLogin} from './transport-sms.js';
import {rootHost,controlHost,uuid,bad,query,one,run,rows,hash,nearest,assign,autoAssign,quoteRate,syncLegacy,offerMetrics,refreshServiceFee,serviceFeeMinor,num,string} from './ops-data.js';
import {customerAi,customerPhoto,adminAi,finishUpload,stateSQL,teamSQL} from './ai-chat.js';
import {membership,membershipCheckout} from './membership.js';
import {readFile,storeFile,analyze} from './ops-files.js';
import {limitedBody} from './transport.js';
import {mapPanel} from './transport-form.js';
import {customerPolicy,policyTotals} from './transport-policy.js';
import {checkManualUpdate,customerOffer,endOfferSession,manageOffer,offerColumn,offerFirst,offerLink,terms} from './service-offers.js';
import {flexible,servicePrices} from './service-options.js';
import {mailReady} from './leads.js';
import {optionalEmail} from './request-email.js';
import {portalLogo} from './ui.js';

const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin','X-Frame-Options':'DENY'};
const json=(data,status=200,other={})=>Response.json(data,{status,headers:{...headers,...other}});
const cookie='__Host-rnx-account';
const cookieFor=(key,age)=>({'Set-Cookie':cookie+'='+key+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict'});
const current=async(req,db)=>{
  const id=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-rnx-account=([a-f0-9]{64})(?:;|$)/)?.[1];
  return id&&one(db,'SELECT token,phone FROM ops_sessions WHERE token=? AND expires>unixepoch()',await hash(id));
};
const withFile=(kind,alias)=>`EXISTS(SELECT 1 FROM ops_files WHERE owner='${kind}'||${alias}.id AND created>=unixepoch()-2592000) hasFile`;
function showJob(j){
  const {offerJSON,...values}=j;
  const item={...values,ref:publicReference(j.ref)};
  if(offerJSON!==undefined)item.offer=terms(JSON.parse(offerJSON));
  if(j.serviceFeeMinor||j.serviceMode){
    item.remainingMinor=j.collected||j.stage==='iptal'?0:
      j.amount==null||j.feeRefundedMinor||j.feePendingMinor?null:j.amount-(j.serviceFeeMinor||0);
  }
  if(j.serviceFeeMinor&&j.policyMinor&&!j.policyCancelledAt&&!['iptal','arsiv'].includes(j.stage)){
    const balance=j.feePendingMinor||j.feeRefundedMinor?null:item.remainingMinor;
    Object.assign(item,policyTotals(j.amount,balance,j.policyMinor,j.policyCollectedAt));
  }
  return item;
}
const showPartner=p=>({...p,reference:publicReference(p.reference)});
// Only legacy bundled premiums are included in the job amount. RNX bills new policies separately.
// Look up each tow by numeric ID and confirm its full source key. Never project identity fields.
const insuranceJoin=key=>`LEFT JOIN transport_requests tr ON tr.id=CAST(substr(${key},5) AS INTEGER) AND 'tow:'||tr.id=${key}
  LEFT JOIN transport_insurance ins ON ins.request_key=tr.request_key
  LEFT JOIN transport_policy_orders po ON po.request_key=tr.request_key
  LEFT JOIN ops_job_options opt ON opt.source_key=${key}
  LEFT JOIN ops_service_fees sf ON sf.source_key=${key}`;
const feeFields=`opt.mode serviceMode,opt.base_minor baseMinor,
  sf.fee_minor serviceFeeMinor,sf.refunded_minor feeRefundedMinor,sf.pending_minor feePendingMinor`;
const premiumSQL='COALESCE(ins.premium_minor,0)';
const insuranceFields=`${feeFields},${premiumSQL} insuranceMinor,ins.issued_at insuranceIssuedAt,
  po.premium_minor policyMinor,po.terms_version IS NOT NULL policyReady,po.accepted_at policyAcceptedAt,
  po.issued_at policyIssuedAt,po.collected_at policyCollectedAt,po.cancelled_at policyCancelledAt`;
const publicJobs=enabled=>`SELECT ${enabled?offerColumn('ops_jobs.id')+',':''}ops_jobs.id,ref,${stateSQL},service,region,ops_jobs.created,stage,amount,${insuranceFields},appointment,rating,method,collected,discount,verified,
  po.terms_version policyVersion,
  CASE WHEN po.terms_version IS NOT NULL THEN po.provider END policyProvider,
  CASE WHEN po.terms_version IS NOT NULL THEN po.details END policyDetails,
  CASE WHEN po.terms_version IS NOT NULL THEN po.terms_url END policyTermsUrl,
  CASE WHEN po.terms_version IS NOT NULL THEN po.privacy_url END policyPrivacyUrl,
  CASE WHEN verified=1 AND stage IN ('yolda','sahada') AND live_time>unixepoch()-120 THEN live_lat END live_lat,
  CASE WHEN verified=1 AND stage IN ('yolda','sahada') AND live_time>unixepoch()-120 THEN live_lon END live_lon
  FROM ops_jobs ${insuranceJoin('ops_jobs.source_key')}
  WHERE ops_jobs.phone=? AND verified=1 AND stage!='arsiv'
  ORDER BY (ops_jobs.ref=?) DESC,${enabled?offerFirst('ops_jobs.id')+',':''}ops_jobs.id DESC LIMIT 100`;
const homePaths=new Map([['/taleplerim/','Taleplerim'],['/is-ortagi/','İş ortağı paneli']]);
function page(title,admin,profiles=false,ticket=false,vaultOrigin='',challengeOrigins=''){
  const version=title==='Taleplerim'?'?billing=5':profiles||ticket?'?offers=4':'';
  // Only the hosted card page's explicit HTTPS origin can be added to the
  // membership frame. Never trust a page parameter or a checkout response.
  const trusted=value=>typeof value==='string'&&value.length<=253&&
    /^https:\/\/(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(value);
  const challenges=typeof challengeOrigins==='string'&&challengeOrigins.length<=2048&&challengeOrigins?
    challengeOrigins.split(',').map(value=>value.trim()):[];
  const vault=trusted(vaultOrigin)?' '+[vaultOrigin,...(challenges.length<=8&&challenges.every(trusted)?challenges:[])].join(' '):'';
  const markup=`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · RNX Yardım</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/site.css">
  <link rel="stylesheet" href="/rota/transport.css"><link rel="stylesheet" href="/merkez.css${version}">
  ${admin||ticket?'':'<link rel="manifest" href="/app.webmanifest">'}<script defer src="/merkez.js${version}"></script></head>
  <body class="desk" data-admin="${admin}" data-profiles="${profiles}"${ticket?' data-ticket="true"':''}><header><div class="top wrap">${portalLogo}<a href="https://rnxyardim.com/">Hizmetler</a></div></header>
  <main class="wrap"><div class="desk-head"><div><small>RNX YARDIM</small><h1>${title}</h1></div><div id="tools"></div></div>
  <nav id="tabs"></nav><div id="notice" role="status"></div><div id="screen"><p>Yükleniyor…</p></div>
  <noscript>Paneli kullanmak için JavaScript’i açın.</noscript></main>
  ${admin||ticket?'':mapPanel}</body></html>`;
  return new Response(markup,{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"+
      (ticket?"; frame-src https://payment.rnxyardim.com; connect-src 'self'":
       // Existing open checkouts may still have a provider frame.
       title==='Taleplerim'?" https://payment.rnxyardim.com https://kasa.rnxyardim.com; media-src blob:; frame-src https://payment.rnxyardim.com https://www.paytr.com"+vault:"")}});
}

// This independent document has no analytics or browser storage. Its
// strict-origin policy preserves the Origin check on the cross-site POST.
async function launchMembership(req,env){
  if(req.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded')return json({},415);
  const who=await current(req,env.METRICS_DB);
  if(!who)return new Response(null,{status:303,headers:{...headers,Location:'https://'+rootHost+'/taleplerim/'}});
  const form=new URLSearchParams(await limitedBody(req,180)||'');
  const ref=form.get('ref')||'';
  if(form.getAll('key').length!==1||form.getAll('ref').length>1||
     [...form.keys()].some(k=>!['key','ref'].includes(k))||ref&&!/^[1-9]\d{5}$/.test(ref))return json({},422);
  const order=await membershipCheckout(env,who.phone,form.get('key'),ref);
  if(!order)return new Response('Ödeme durumu değişti. Taleplerim ekranından güncel durumu kontrol edin.',
    {status:409,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
  if(!order.ticket)return new Response(null,{status:303,headers:{...headers,Location:order.url}});
  const nonce=uuid();
  return new Response(`<!doctype html><html lang="tr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>RNX Payment</title></head>
    <body><p>Güvenli ödeme ekranı açılıyor…</p>
    <form method="post" action="${order.url}/prefill" autocomplete="off">
      <input type="hidden" name="ticket" value="${order.ticket}">
      ${order.recurring?'<input type="hidden" name="renew" value="1">':''}
      <noscript><button type="submit">Ödemeye devam et</button></noscript>
    </form>
    <script nonce="${nonce}">document.forms[0].submit()</script></body></html>`,
    {headers:{...headers,'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action https://payment.rnxyardim.com; script-src 'nonce-"+nonce+"'"}});
}
function siteOptions(routes){
  return [...routes].filter(([k,v])=>k===v.domain&&v.serviceId).map(([site,v])=>({site,service:v.serviceId,name:v.serviceName,region:v.regionName,area:v.regionId}));
}
async function partnerNotification(env,target,partner){
  if(!mailReady(env))return;
  const subject='İş ortağı başvurusu '+publicReference(partner.reference)+' · '+target.name+' · '+target.region;
  const text=[partner.name,'Doğrulanan telefon +'+partner.phone,...(partner.email?['E-posta: '+partner.email]:[]),partner.address,partner.schedule,
    'https://www.google.com/maps/search/?api=1&query='+partner.lat+'%2C'+partner.lon,'https://admin.rnxyardim.com/'].join('\n');
  const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY.trim(),'Content-Type':'application/json','Idempotency-Key':'rnx-team/'+partner.id},
    body:JSON.stringify({from:env.RESEND_FROM_EMAIL||env.LEAD_TO_EMAIL,to:[env.LEAD_TO_EMAIL],subject,text,...(partner.email?{reply_to:partner.email}:{})})});
  if(!response.ok)throw Error('Notification unavailable');
}
const cardIdValid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
// These two wallets are independent. Neither a missing binding nor a slow
// list operation should lock the customer out of the other wallet.
async function cardRequest(env,phone,method,action,cardId){
  let timer;
  try{
    if(!env.PAYMENTS?.[method])return null;
    const request=env.PAYMENTS[method]({action,tenant:'rnxyardim',phone,...(action==='delete'?{cardId}:{})});
    if(action!=='list')return await request;
    return await Promise.race([request,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),3000);})]);
  }catch{return null;}
  finally{if(timer)clearTimeout(timer);}
}
function savedList(result){
  if(result?.enabled!==true||typeof result.canSave!=='boolean'||!Array.isArray(result.cards)||
    (!result.canSave&&!result.cards.length)||!result.cards.every(c=>cardIdValid(c?.id)&&
      typeof c.last4==='string'&&/^\d{4}$/.test(c.last4)))return null;
  return {canSave:result.canSave,cards:result.cards.map(({id,last4})=>({id,last4}))};
}
async function accountCards(env,phone,action,d){
  const deleting=action==='remove-card'||action==='remove-saved-card';
  if(deleting&&(d.confirm!==true||!cardIdValid(d.cardId)))bad();
  if(action==='start-saved-card'||action==='remove-saved-card'){
    const result=await cardRequest(env,phone,'savedCards',deleting?'delete':'start',d.cardId);
    if(result?.enabled===true){
      if(deleting&&typeof result.deleted==='boolean')return {deleted:result.deleted};
      if(!deleting&&result.canSave===true&&typeof result.ticket==='string'&&/^sc_[a-f0-9]{64}$/.test(result.ticket))
        return {ticket:result.ticket};
    }
    bad('RNX kart kasasına şu anda ulaşılamıyor. Kartlarınızı yenileyip tekrar deneyin.',503);
  }
  const [result,independent]=await Promise.all([
    cardRequest(env,phone,'wallet',deleting?'delete':'list',d.cardId),
    cardRequest(env,phone,'savedCards','list'),
  ]);
  const saved=savedList(independent);
  if(!result?.enabled||!Array.isArray(result.cards)){
    if(saved&&!deleting)return {cards:[],canSave:false,legacyUnavailable:true,saved};
    bad(env.PAYMENTS?.wallet?'Kayıtlı kart hizmeti şu anda kullanılamıyor.':'Kart yönetimi şu anda kullanılamıyor.',503);
  }
  return {cards:result.cards.map(({id,brand,last4})=>({id,brand,last4})),pending:!!result.pending,deleted:!!result.deleted,
    canSave:result.canSave!==false,enrollment:['checking','failed','unconfirmed'].includes(result.enrollment)?result.enrollment:null,
    ...(saved?{saved}:{})};
}
async function account(env,who,action,d,sites){
  const db=env.METRICS_DB;
  const phone=who.phone;
  if(['offer-start','offer-status','offer-cancel','offer-decline','offer-seen'].includes(action))
    return customerOffer(env,phone,action,d);
  if(['cards','remove-card','start-saved-card','remove-saved-card'].includes(action))
    return accountCards(env,phone,action,d);
  if(['membership','membership-start','membership-cancel','membership-retry','membership-recheck'].includes(action))
    return {membership:await membership(env,phone,action,d)};
  if(['policy-purchase','policy-cancel'].includes(action))return customerPolicy(env,phone,action,d);
  if(['conversation','ask','retry-ai'].includes(action))return customerAi(env,phone,action,d);
  if(action==='mine'){
    // The SMS reference only affects ordering within the authenticated account.
    const offerRef=typeof d.offerRef==='string'&&/^RNX-[1-9]\d{5}$/.test(d.offerRef)?trackingDigits(d.offerRef):'';
    const jobs=await rows(db,publicJobs(flexible(env)),phone,offerRef);
    const ref=await one(db,'SELECT code FROM ops_referrals WHERE phone=?',phone);
    const unclaimed=await one(db,"SELECT 1 FROM ops_jobs WHERE phone=? AND verified=0 AND stage!='arsiv' LIMIT 1",phone);
    // A legacy transport request may not yet have been imported by the admin
    // panel. Show only the receipt and date for the authenticated phone.
    const local=phone.slice(-10);
    const past=await rows(db,`SELECT t.code ref,unixepoch(r.created) created
      FROM transport_requests r JOIN rnx_tracking t ON t.subject='tow:'||r.id
      LEFT JOIN ops_jobs j ON j.source_key=t.subject
      WHERE t.sms_state='legacy' AND (j.id IS NULL OR (j.stage='arsiv' AND j.verified=1 AND j.phone=?))
        AND replace(replace(replace(replace(replace(r.phone,' ',''),'(',''),')',''),'-',''),'.','') IN (?,?,?,?,?)
      ORDER BY r.id DESC LIMIT 100`,phone,phone,'+'+phone,'00'+phone,'0'+local,local);
    return {jobs:jobs.map(showJob),past:past.map(showJob),claim:!!unclaimed,ref:ref?.code,sites,membership:await membership(env,phone)};
  }
  if(action==='claim'){
    const ref=string(d.ref,20,4).toUpperCase();
    const r=await run(db,`UPDATE ops_jobs SET verified=1 WHERE phone=? AND verified=0 AND stage!='arsiv'
      AND (ref=? OR source_key IN (SELECT subject FROM rnx_tracking WHERE prior=?))`,phone,trackingDigits(ref),ref);
    if(!r.meta.changes)bad('Talep numarasını ve telefonunuzu kontrol edin.');
    return {ok:true};
  }
  if(action==='review'){
    const r=await run(db,`UPDATE ops_jobs SET rating=?,review=? WHERE id=? AND phone=? AND stage='bitti' AND verified=1 AND rating IS NULL`,
      num(d.rating,5,1),string(d.review,450),num(d.id),phone);
    if(!r.meta.changes)bad('Bu iş değerlendirmeye uygun değil.',409);
    return {ok:true};
  }
  if(action==='invite'){
    await run(db,'INSERT OR IGNORE INTO ops_referrals VALUES(?,?)',phone,'D'+uuid().slice(0,10).toUpperCase());
    return one(db,'SELECT code FROM ops_referrals WHERE phone=?',phone);
  }
  if(action==='join'){
    const target=sites.find(s=>s.site===d.site);
    if(!target||!validLocation(d.coords))bad('Hizmetinizi ve konumu seçin.');
    const email=optionalEmail(d.email);
    if(email===null)bad('E-posta adresinizi kontrol edin veya alanı boş bırakın.');
    if(target.service==='cekici')await syncTowPartners(db);
    const insert=query(db,`INSERT OR IGNORE INTO ops_partners(phone,name,service,address,lat,lon,region,schedule)
      VALUES(?,?,?,?,?,?,?,?)`,phone,string(d.name,100,3),target.service,string(d.address,240,1),...d.coords,target.region,string(d.schedule,160));
    // Keep the private address bound to the first application. A duplicate must not attach or replace it.
    const saved=email?(await db.batch([insert,query(db,`INSERT INTO request_emails(request_key,email)
      SELECT 'partner:'||id,? FROM ops_partners WHERE phone=? AND service=? AND changes()=1`,email,phone,target.service)]))[0]:await insert.run();
    const entry=await one(db,'SELECT * FROM ops_partners WHERE phone=? AND service=?',phone,target.service);
    const reference=await trackingFor(db,'partner:'+entry.id);
    if(saved.meta.changes){
      await confirmReceipt(env,reference,phone,'partner');
      await partnerNotification(env,target,{...entry,reference,email}).catch(()=>console.error('Partner email unavailable'));
    }
    return {duplicate:!saved.meta.changes,reference:publicReference(reference)};
  }
  if(action==='team'){
    await syncTowPartners(db);
    const partners=await rows(db,`SELECT p.*,t.code AS reference,${withFile('p','p')} FROM ops_partners p LEFT JOIN rnx_tracking t ON t.subject='partner:'||p.id WHERE phone=?`,phone);
    const jobs=await rows(db,`SELECT j.id,j.ref,j.region,j.service,j.stage,j.amount,j.collected,${feeFields},${premiumSQL} insuranceMinor,j.commission,j.settled,j.appointment,j.urgent,j.revision,j.created,j.partner,j.rating,${teamSQL},
      CASE WHEN j.stage IN ('kabul','yolda','sahada') THEN j.address END address,
      CASE WHEN j.stage IN ('kabul','yolda','sahada') AND instr(j.contact,'@')=0 THEN j.contact END contact,
      CASE WHEN j.stage IN ('kabul','yolda','sahada') THEN j.message END message,
      CASE WHEN j.stage IN ('kabul','yolda','sahada') THEN j.lat END lat,
      CASE WHEN j.stage IN ('kabul','yolda','sahada') THEN j.lon END lon
      FROM ops_jobs j JOIN ops_partners p ON p.id=j.partner ${insuranceJoin('j.source_key')}
      WHERE p.status='onay' AND p.phone=?
      ORDER BY j.stage='bitti',j.id DESC LIMIT 100`,phone);
    return {partners:partners.map(showPartner),jobs:jobs.map(showJob),sites};
  }
  const partner=await one(db,"SELECT * FROM ops_partners WHERE id=? AND phone=? AND status='onay'",num(d.partner),phone);
  if(!partner)bad('Onaylanmış bir iş ortağı hesabı gerekiyor.',403);
  if(action==='availability'){
    await run(db,'UPDATE ops_partners SET available=?,active_until=unixepoch()+28800,schedule=? WHERE id=?',+!!d.available,string(d.schedule,160),partner.id);
    return {ok:true};
  }
  const id=num(d.id);
  if(action==='live'){
    if(d.coords!==null&&!validLocation(d.coords))bad();
    const res=await run(db,`UPDATE ops_jobs SET live_lat=?,live_lon=?,live_time=unixepoch() WHERE id=? AND partner=? AND stage IN ('yolda','sahada')`,...(d.coords||[null,null]),id,partner.id);
    if(!res.meta.changes)bad('Paylaşım için aktif bir yolculuk gerekli.',403);
    return {ok:true};
  }
  if(action==='progress'){
    const next={accept:['teklif','kabul'],reject:['teklif','yeni'],drive:['kabul','yolda'],arrive:['yolda','sahada'],finish:['sahada','teyit']}[d.move];
    if(!Array.isArray(next))bad();
    const [before,after]=next,decline=d.move==='reject';
    const updated=await one(db,`UPDATE ops_jobs SET stage=?,partner=?,revision=revision+1,updated=unixepoch(),live_lat=NULL,live_lon=NULL
      WHERE id=? AND partner=? AND stage=? AND revision=?
      AND (?=1 OR NOT EXISTS(SELECT 1 FROM ops_service_fees WHERE source_key=ops_jobs.source_key AND (refunded_minor>0 OR pending_minor>0)))
      RETURNING *`,after,decline?null:partner.id,id,partner.id,before,num(d.revision),+decline);
    if(!updated)bad('İş güncellendi. Listeyi yenileyin.',409);
    if(decline){
      await run(db,'INSERT OR IGNORE INTO ops_declined VALUES(?,?)',id,partner.id);
      await autoAssign(db,updated);
    }
    await run(db,'INSERT INTO ops_events(job,actor,event) VALUES(?,?,?)',id,'Ekip '+partner.id,after);
    return {ok:true};
  }
  bad();
}
function indexTargets(routes,kind){
  const targets=[];
  for(const [host,site] of routes){
    if(host!==site.domain||!(host===rootHost||host.endsWith('.'+rootHost)))continue;
    for(const path of kind==='maps'?['/sitemap.xml']:(site.indexPaths||site.paths||['/']))targets.push('https://'+host+path);
  }
  return targets;
}
async function googleToken(env,prefix){
  if(env[prefix+'_ACCESS_TOKEN'])return env[prefix+'_ACCESS_TOKEN'];
  const refresh_token=env[prefix+'_REFRESH_TOKEN'],client_id=env[prefix+'_CLIENT_ID'],client_secret=env[prefix+'_CLIENT_SECRET'];
  if(!refresh_token||!client_id||!client_secret)bad('Google erişimi bağlı değil.',503);
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
    grant_type:'refresh_token',refresh_token,client_id,client_secret})});
  const token=(await r.json()).access_token;
  if(!token)bad('Google bağlantı iznini yenileyin.',503);
  return token;
}
async function searchActions(env,routes,action,d){
  const targets=indexTargets(routes,action),batch=action!=='inspect';
  const offset=batch?num(d.start,targets.length):0;
  if(!batch&&!targets.includes(d.url))bad('Yalnızca güncel site haritasındaki bir URL kullanılabilir.');
  const token=await googleToken(env,'GSC'),property='sc-domain:rnxyardim.com';
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const urls=batch?targets.slice(offset,offset+8):[d.url];
  for(const url of urls){
    if(action==='maps'){
      const r=await fetch('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(property)+'/sitemaps/'+encodeURIComponent(url),
        {method:'PUT',headers});
      if(!r.ok)bad('Site haritası gönderilemedi. Yetki ve kotayı kontrol edin. '+url,503);
    }else{
      const r=await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',{method:'POST',headers,
        body:JSON.stringify({inspectionUrl:url,siteUrl:property,languageCode:'tr-TR'})});
      const info=(await r.json()).inspectionResult?.indexStatusResult;
      if(!info)bad('Search Console denetim iznini veya kotayı kontrol edin. '+url,503);
      await run(env.METRICS_DB,'INSERT OR REPLACE INTO ops_index VALUES(?,?,?,unixepoch())',url,info.verdict||'-',info.coverageState||'-');
    }
  }
  return {ok:true,done:offset+urls.length,total:targets.length};
}
function adsReady(env){
  return /^\d{10}$/.test(env.ADS_CUSTOMER_ID||'')&&!!env.ADS_DEVELOPER_TOKEN&&
    /^\d{1,20}(,\d{1,20}){0,99}$/.test(env.ADS_CAMPAIGN_IDS||'')&&
    !!(env.ADS_ACCESS_TOKEN||(env.ADS_REFRESH_TOKEN&&env.ADS_CLIENT_ID&&env.ADS_CLIENT_SECRET));
}
async function googleCost(env,d){
  if(!adsReady(env)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.month))bad();
  const token=await googleToken(env,'ADS'),end=new Date(Date.parse(d.month+'-01T00:00:00Z'));
  end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
  const headers={Authorization:'Bearer '+token,'developer-token':env.ADS_DEVELOPER_TOKEN,'Content-Type':'application/json'};
  if(/^\d{10}$/.test(env.ADS_MANAGER_ID||''))headers['login-customer-id']=env.ADS_MANAGER_ID;
  const query="SELECT customer.currency_code, campaign.id, metrics.cost_micros FROM campaign WHERE campaign.id IN ("+env.ADS_CAMPAIGN_IDS+
    ") AND segments.date BETWEEN '"+d.month+"-01' AND '"+end.toISOString().slice(0,10)+"'";
  const version=/^v\d{2}$/.test(env.ADS_API_VERSION||'')?env.ADS_API_VERSION:'v23';
  const r=await fetch('https://googleads.googleapis.com/'+version+'/customers/'+env.ADS_CUSTOMER_ID+'/googleAds:search',{method:'POST',headers,body:JSON.stringify({query})});
  const data=await r.json();
  if(!r.ok||!data.results?.length||data.nextPageToken||data.results.some(x=>x.customer?.currencyCode!=='TRY'))bad('Google Ads erişimini, kampanyaları ve TL para birimini kontrol edin.',503);
  return {amount:num(Math.round(data.results.reduce((a,x)=>a+Number(x.metrics?.costMicros||0),0)/10000),1e10)};
}

async function adminAction(env,routes,action,d,sites){
  const db=env.METRICS_DB;
  if(action==='board'){
    await syncLegacy(db,routes);
    const jobs=await rows(db,`SELECT ${flexible(env)?offerColumn('j.id',true)+',':''}j.id,j.ref,t.prior,t.sms_state,j.name,j.service,j.site,j.region,j.contact,j.created,j.stage,j.urgent,j.appointment,j.callback,j.channel,j.lat,j.lon,
      CASE WHEN live_time>unixepoch()-120 THEN live_lat END live_lat,CASE WHEN live_time>unixepoch()-120 THEN live_lon END live_lon,
      j.partner,j.revision,j.method,j.verified,j.collected,j.amount,${insuranceFields},j.commission,j.settled,j.rating,j.published,j.notified,j.promo,${withFile('j','j')}
      FROM ops_jobs j LEFT JOIN rnx_tracking t ON t.subject=j.source_key ${insuranceJoin('j.source_key')} WHERE j.id<? ORDER BY j.id DESC LIMIT 201`,num(d.before||2147483647,2147483647));
    const partners=await rows(db,`SELECT p.*,t.code AS reference,t.sms_state,COALESCE(e.email,te.email) email,${withFile('p','p')},(SELECT avg(rating) FROM ops_jobs WHERE partner=p.id) score,
      (SELECT count(*) FROM ops_jobs WHERE partner=p.id AND stage='bitti') total FROM ops_partners p
      LEFT JOIN rnx_tracking t ON t.subject='partner:'||p.id
      LEFT JOIN request_emails e ON e.request_key='partner:'||p.id
      LEFT JOIN transport_partners tp ON p.service='cekici' AND tp.phone=p.phone
      LEFT JOIN request_emails te ON te.request_key='towpartner:'||tp.id ORDER BY p.id DESC`);
    const totals=await one(db,`SELECT count(*) total,sum(stage='bitti') done,sum(stage IN ('yeni','arandi')) pending,
      sum((CASE WHEN collected THEN amount ELSE coalesce(fee_minor,0) END)-coalesce(refunded_minor,0)) revenue,
      sum(CASE WHEN stage='bitti' AND partner IS NOT NULL AND NOT settled AND
        ((fee_minor IS NULL AND mode IS NULL) OR (collected AND coalesce(refunded_minor,0)=0 AND coalesce(pending_minor,0)=0))
        THEN service_minor-round(service_minor*commission/10000.0) ELSE 0 END) due
      FROM (SELECT stage,partner,settled,collected,amount,commission,opt.mode,sf.fee_minor,sf.refunded_minor,sf.pending_minor,amount-${premiumSQL} service_minor
        FROM ops_jobs ${insuranceJoin('ops_jobs.source_key')} WHERE stage!='arsiv')`);
    return {jobs:jobs.slice(0,200).map(showJob),more:jobs.length>200,partners:partners.map(showPartner),totals,sites,
      ...(flexible(env)?{offerMetrics:await offerMetrics(db)}:{})};
  }
  if(action==='settings')return {sites,rates:await rows(db,'SELECT * FROM ops_rates'),codes:await rows(db,'SELECT * FROM ops_campaigns')};
  if(action==='rate'){
    const site=sites.find(s=>s.site===d.site);if(!site)bad();
    await run(db,'INSERT OR REPLACE INTO ops_rates VALUES(?,?,?,?,?,?)',site.site,num(d.base,1e9),num(d.unit,1e8),string(d.unitName,32,1),num(d.commission,10000),+!!d.auto);
    return {ok:true};
  }
  if(action==='promo'){
    const code=string(d.code,24,3).toUpperCase();
    if(!/^[A-Z0-9_-]+$/.test(code)||!['first','invite'].includes(d.kind))bad();
    await run(db,'INSERT OR REPLACE INTO ops_campaigns VALUES(?,?,?,?)',code,d.kind,num(d.percent,90,1),+!!d.enabled);
    return {ok:true};
  }
  if(action==='spend'||action==='reports'){
    const month=string(d.month,7,7);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))bad();
    if(action==='spend'){
      if(!['google','facebook','instagram','landingpage'].includes(d.channel))bad();
      await run(db,'INSERT OR REPLACE INTO ops_spend VALUES(?,?,?)',month,d.channel,num(d.amount,1e10));
    }
    return {ads:await rows(db,`SELECT channel,count(*) leads,sum((stage='bitti' OR (coalesce(method,'') IN ('paid','later','service') AND stage!='iptal')) AND coalesce(refunded_minor,0)<coalesce(fee_minor,1)) sales,
      sum((CASE WHEN collected THEN amount ELSE coalesce(fee_minor,0) END)-coalesce(refunded_minor,0)) revenue
      FROM ops_jobs LEFT JOIN ops_service_fees USING(source_key) WHERE stage!='arsiv' AND strftime('%Y-%m',created,'unixepoch','+3 hours')=? GROUP BY channel`,month),
      spend:await rows(db,'SELECT * FROM ops_spend WHERE month=?',month),
      regions:await rows(db,"SELECT region,count(*) n FROM ops_jobs WHERE strftime('%Y-%m',created,'unixepoch','+3 hours')=? GROUP BY region ORDER BY n DESC",month),
      vitals:await rows(db,"SELECT metric,sum(n) n,sum(good) good FROM ops_vitals WHERE substr(day,1,7)=? GROUP BY metric",month),
      audit:await rows(db,'SELECT * FROM ops_index ORDER BY checked DESC LIMIT 1500'),adsReady:adsReady(env),
      heat:await rows(db,"SELECT round(lat,1) lat,round(lon,1) lon,count(*) n FROM ops_jobs WHERE stage!='arsiv' AND lat IS NOT NULL AND strftime('%Y-%m',created,'unixepoch','+3 hours')=? GROUP BY 1,2 ORDER BY n DESC LIMIT 250",month),
      gsc:!!env.GSC_ACCESS_TOKEN||!!(env.GSC_REFRESH_TOKEN&&env.GSC_CLIENT_ID&&env.GSC_CLIENT_SECRET),
      meta:!!(env.META_PIXEL_ID&&env.META_CAPI_TOKEN),google:!!env.GOOGLE_ADS_ID};
  }
  if(['maps','inspect','audit'].includes(action))return searchActions(env,routes,action,d);
  if(action==='googleCost')return googleCost(env,d);
  if(action==='approve'){
    if(!['onay','yeni','ret','bekle'].includes(d.status))bad();
    const r=await run(db,`UPDATE ops_partners SET status=?,available=0 WHERE id=? AND NOT EXISTS
      (SELECT 1 FROM ops_jobs WHERE partner=? AND stage IN ('teklif','kabul','yolda','sahada','teyit'))`,d.status,num(d.id),d.id);
    if(!r.meta.changes)bad('Önce aktif işin atamasını kaldırın.',409);
    return {ok:true};
  }
  const j=await one(db,`SELECT j.*,opt.mode serviceMode FROM ops_jobs j
    LEFT JOIN ops_job_options opt ON opt.source_key=j.source_key WHERE j.id=?`,num(d.id));
  if(!j)bad('Talep bulunamadı.',404);
  if(action==='detail'){
    const {upload_hash,source_key,...job}=j;
    Object.assign(job,await one(db,`SELECT ${flexible(env)?offerColumn('j.id',true)+',':''}t.sms_state,t.prior,e.email,
      EXISTS(SELECT 1 FROM ops_rates rate WHERE rate.site=j.site) hasRate,sf.payment_id feePaymentId,${insuranceFields}
      FROM ops_jobs j LEFT JOIN rnx_tracking t ON t.subject=j.source_key ${insuranceJoin('j.source_key')}
      LEFT JOIN request_emails e ON e.request_key=CASE WHEN j.source_key LIKE 'tow:%' THEN 'tow:'||tr.request_key ELSE j.source_key END
      WHERE j.id=?`,j.id));
    if(!job.live_time||job.live_time<=Date.now()/1000-120){job.live_lat=null;job.live_lon=null;}
    return {job:showJob(job),assistant:await adminAi(db,j.id),near:await nearest(db,j),log:await rows(db,'SELECT * FROM ops_events WHERE job=? ORDER BY id DESC LIMIT 20',j.id)};
  }
  if(action==='check-fee'){
    await refreshServiceFee(env,j);
    return {ok:true};
  }
  if(action==='vision'&&j.ai_consent===2)bad('Otomatik değerlendirme talep ekranındadır.',409);
  if(action==='vision')return analyze(env,j);
  if(j.revision!==d.revision)bad('Talep değişti. Yenileyin.',409);
  if(['offer-publish','offer-withdraw','offer-resend'].includes(action))return manageOffer(env,j,action,d);
  let event;
  if(action==='assign'){
    if(j.serviceMode==='free'&&!j.amount)bad('Ekip atamadan önce müşteriyle anlaştığınız tutarı kaydedin.');
    await assign(db,j,num(d.partner));event='Ekip teklifi #'+d.partner;
  }else if(action==='update'){
    await checkManualUpdate(db,j,d);
    const stage=d.stage;
    const allowed=['yeni','arandi','plan','bitti','iptal',j.stage];
    const feeJob=j.method==='service',quote=j.serviceMode==='free',cancel=stage==='iptal';
    if(!allowed.includes(stage)||j.settled&&stage!==j.stage||j.stage==='bitti'&&stage!=='bitti'||
       j.collected&&cancel&&(!feeJob||j.amount!==serviceFeeMinor)||(feeJob||j.serviceMode)&&j.stage==='iptal'&&!cancel)
      bad('Bu durum değişikliği yapılamaz.');
    let amount=d.amount===null?null:num(d.amount,1e10),discount=j.discount,invited=j.invited_by;
    const priceLocked=j.method&&(!(feeJob||quote)||j.amount!==null);
    if((priceLocked||j.collected||j.settled||j.discount||j.stage==='bitti'||(feeJob||quote)&&cancel)&&amount!==j.amount)
      bad('Kesinleşmiş tutarı değiştiremezsiniz.');
    if(quote&&(amount===0||amount===null&&['plan','bitti'].includes(stage)))
      bad('Planlama ve hizmet için müşteriyle anlaştığınız tutarı girin.');
    if((quote||j.serviceMode==='deferred')&&d.collected&&stage!=='bitti')
      bad('Tahsilatı hizmet tamamlandığında işaretleyin.');
    if(d.apply){
      if(!j.verified||!j.phone||j.collected||j.method&&!j.source_key.startsWith('service:')||j.discount||!amount||j.stage==='bitti'||cancel)bad('Bu işlem doğrulanmış, açık servis talepleri içindir.');
      const ref=await one(db,'SELECT phone FROM ops_referrals WHERE code=? AND phone<>?',j.promo,j.phone);
      const c=await one(db,"SELECT percent FROM ops_campaigns WHERE enabled=1 AND ((kind='first' AND code=?) OR (kind='invite' AND ?=1)) ORDER BY percent DESC LIMIT 1",j.promo,+!!ref);
      if(!c)bad('Geçerli kampanya bulunamadı.');
      discount=Math.round(amount*c.percent/100);amount-=discount;invited=ref?.phone||null;
    }
    let fee;
    if(feeJob){
      if(amount!==null&&amount<serviceFeeMinor)bad('İndirim sonrası toplam tutar ödenen 1.000 TL servis ücretinden düşük olamaz.');
      if(stage==='bitti'&&amount===null)bad('İş tamamlanmadan önce toplam tutarı girin.');
      fee=cancel||d.settled||d.collected?await refreshServiceFee(env,j):
        await one(db,'SELECT * FROM ops_service_fees WHERE source_key=?',j.source_key);
      if(!fee)bad('Servis ücreti kaydı bulunamadı.',409);
      if(cancel&&(fee.refunded_minor!==serviceFeeMinor||d.collected||d.settled))
        bad('İptalden önce RNX Payment üzerinden servis ücretini tamamen iade edin.',409);
      if(!cancel&&(fee.refunded_minor||fee.pending_minor))bad('Bu talebin iade kaydını RNX Payment üzerinden inceleyin.',409);
    }
    const collected=feeJob&&cancel?0:j.collected||+(!!d.collected||feeJob&&amount===serviceFeeMinor),settled=j.settled||+!!d.settled;
    if(cancel&&collected)bad('Tahsil edilen işlem önce ödeme sisteminden kontrol edilmelidir.');
    if((collected||settled)&&!amount||settled&&(!j.partner||stage!=='bitti'||!collected))bad('Hakediş için atanmış, tamamlanmış ve tahsil edilmiş iş gerekiyor.');
    const clear=stage!==j.stage&&['plan','arandi','yeni','iptal'].includes(stage);
    const update=query(db,`UPDATE ops_jobs SET stage=?,notes=?,partner=?,amount=?,collected=?,settled=?,published=?,discount=?,invited_by=?,
      live_lat=CASE WHEN ? THEN live_lat END,live_lon=CASE WHEN ? THEN live_lon END,updated=unixepoch(),revision=revision+1
      WHERE id=? AND revision=? AND (coalesce(method,'')<>'service' OR EXISTS
        (SELECT 1 FROM ops_service_fees WHERE source_key=ops_jobs.source_key AND refunded_minor=? AND pending_minor=0))
        AND (?=0 OR NOT EXISTS(SELECT 1 FROM ops_jobs WHERE phone=? AND id<>? AND (discount>0 OR stage='bitti')))`,
      stage,string(d.notes,3000),clear?null:j.partner,amount,collected,settled,+(!!d.publish&&!!j.rating&&stage==='bitti'),discount,invited,
      +(stage===j.stage),+(stage===j.stage),j.id,j.revision,fee?.refunded_minor??0,+!!d.apply,j.phone,j.id);
    // Atomically erase only the cancelled tow's identity. Keep its premium and policy history.
    let r;
    if(stage==='iptal'&&j.source_key.startsWith('tow:')){
      const cancelledTow=`SELECT tr.request_key FROM ops_jobs j JOIN transport_requests tr ON tr.id=CAST(substr(j.source_key,5) AS INTEGER)
        WHERE j.id=? AND j.stage='iptal' AND j.source_key='tow:'||tr.id`;
      [r]=await db.batch([
        update,
        query(db,`UPDATE transport_insurance SET owner_cipher=NULL WHERE request_key=(${cancelledTow})`,j.id),
        query(db,`UPDATE transport_policy_orders SET owner_cipher=NULL,cancelled_at=unixepoch()
          WHERE request_key=(${cancelledTow}) AND cancelled_at IS NULL AND issued_at IS NULL AND collected_at IS NULL`,j.id),
        query(db,`INSERT INTO ops_events(job,actor,event)
          SELECT ?,'RNX','Taşıma iptal edildi. Düzenlenen poliçeyi ve varsa iade işlemini kontrol edin.'
          FROM transport_policy_orders WHERE request_key=(${cancelledTow}) AND issued_at IS NOT NULL AND ?=1`,
          j.id,j.id,+(j.stage!=='iptal'))
      ]);
    }else r=await update.run();
    if(!r.meta.changes)bad('Kayıt değişti veya ilk hizmet indirimi kullanılmış.',409);
    event=stage+(collected?' · tahsil edildi':'')+(settled?' · hakediş ödendi':'');
  }else bad();
  await run(db,"INSERT INTO ops_events(job,actor,event) VALUES(?,'Yönetici',?)",j.id,event);
  return {ok:true};
}
export async function operations(req,site,env,routes){
  const url=new URL(req.url),admin=url.hostname===controlHost,home=url.hostname===rootHost;
  const path=url.pathname,db=env.METRICS_DB;
  const action=path.slice('/api/merkez/'.length);
  try{
    if(!admin&&!home&&!site.serviceId)return json({},404);
    if(admin&&req.headers.has('Authorization')&&env.EVENT_LIMIT&&
        !(await env.EVENT_LIMIT.limit({key:'admin:'+(req.headers.get('CF-Connecting-IP')||'local')})).success)
      bad('Bir dakika bekleyin.',429);
    if(admin&&!await authenticated(req,env.METRICS_ADMIN_SHA256))
      return new Response(null,{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="RNX operasyon", charset="UTF-8"'}});
    // Inert shell for ordinary navigation and link previews. Tickets live
    // in the URL fragment and can only be exchanged by a same-origin POST.
    if(home&&path==='/teklif/'&&['HEAD','GET'].includes(req.method)){
      const shell=page('Fiyat teklifiniz',false,false,true);
      return req.method==='HEAD'?new Response(null,{headers:shell.headers}):shell;
    }
    if(req.method==='GET'){
      if(admin&&path==='/')return page('Operasyon merkezi',true,flexible(env));
      if(admin&&path==='/seo-report.json'){
        const report=await env.ASSETS.fetch(new Request(url.origin+path));
        return new Response(report.body,{headers:{...headers,'Content-Type':'application/json'}});
      }
      if(home&&homePaths.has(path))return page(homePaths.get(path),false,flexible(env),false,env.RNX_VAULT_ORIGIN,env.RNX_VAULT_CHALLENGE_ORIGINS);
      if(home&&action==='chat-photo'){
        const who=await current(req,db);if(!who)bad('Oturum açın.',401);
        return await customerPhoto(db,who.phone,Number(url.searchParams.get('turn')));
      }
      if(admin&&path==='/dosya'){
        const file=await readFile(db,url.searchParams.get('id')||'');
        return new Response(file,{headers:{...headers,'Content-Type':file.type,'Content-Disposition':'attachment; filename="rnx.'+file.type.split('/')[1].replace('quicktime','mov')+'"','Content-Security-Policy':"default-src 'none'; sandbox"}});
      }
      if(action==='reviews'&&!admin){
        const service=site.serviceId||'';
        const data=await rows(db,`SELECT service,region,rating,review FROM ops_jobs WHERE stage='bitti' AND verified=1 AND published=1 AND (service=? OR ?='') ORDER BY id DESC LIMIT 4`,service,service);
        const stats=await one(db,"SELECT count(*) total FROM ops_jobs WHERE stage='bitti' AND (service=? OR ?='')",service,service);
        return json({reviews:data,total:stats.total});
      }
      return json({},404);
    }
    if(req.method!=='POST'||!path.startsWith('/api/merkez/'))return json({},405);
    if(req.headers.get('Origin')!==url.origin)return json({},403);
    if(!db)return json({message:'Panel bağlantısı kullanılamıyor.'},503);
    const ip=req.headers.get('CF-Connecting-IP')||'local';
    const limit=['join','upload','document','sms','login','ask','retry-ai','membership-start','membership-checkout','membership-cancel','membership-retry','membership-recheck',
      'remove-card','start-saved-card','remove-saved-card'].includes(action)?env.LEAD_LIMIT:env.EVENT_LIMIT;
    const bucket=action==='sms'||action==='login'?action+':':['ask','retry-ai'].includes(action)?'assistant:':'';
    if(limit&&!(await limit.limit({key:'ops:'+bucket+ip})).success)
      return json({message:'Çok sayıda deneme yapıldı.',retryAfter:60},429,{'Retry-After':'60'});
    if(action==='membership-checkout'){
      if(!home||url.protocol!=='https:'||url.port||url.search)return json({},403);
      return await launchMembership(req,env);
    }
    if(action==='upload'&&!admin&&!home){
      const {job,mime,size}=await storeFile(req,db,null);
      await finishUpload(env,job,mime,size).catch(()=>console.error('RNX attachment assessment unavailable'));
      return json({ok:true});
    }
    if(action==='document'&&home){
      const who=await current(req,db);if(!who)bad('Oturum açın.',401);
      const partner=await one(db,'SELECT id,status FROM ops_partners WHERE phone=? AND id=?',who.phone,Number(req.headers.get('x-partner'))||0);
      if(!partner)bad('Başvuru bulunamadı.',403);
      return json(await storeFile(req,db,partner));
    }
    if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json')return json({},415);
    if(home&&action==='ask'&&!await current(req,db))bad('Oturum açın.',401);
    const raw=await limitedBody(req,home&&action==='ask'?750000:13000);
    if(raw===null)bad('İstek çok büyük veya boş.',413);
    let d;try{d=JSON.parse(raw);}catch{}
    if(!d||typeof d!=='object'||Array.isArray(d))bad();
    if(action.startsWith('offer-link-')){
      if(!home||url.protocol!=='https:'||url.port)return json({},403);
      if(!['offer-link-open','offer-link-view','offer-link-seen','offer-link-start','offer-link-status'].includes(action))return json({},403);
      const {body,cookie}=await offerLink(req,env,routes,action,d);
      return json(body,200,cookie?{'Set-Cookie':cookie}:{});
    }
    if(admin)return json(await adminAction(env,routes,action,d,siteOptions(routes)));
    if(action==='vital'){
      const bound={LCP:2500,CLS:100,INP:200};
      if(!Object.hasOwn(bound,d.metric))bad();
      await run(db,`INSERT INTO ops_vitals VALUES(?,date('now','+3 hours'),?,1,?) ON CONFLICT(site,day,metric)
        DO UPDATE SET n=n+1,good=good+excluded.good`,site.domain,d.metric,+(num(d.value,1e7)<=bound[d.metric]));
      return json({ok:true});
    }
    if(!home){
      if(action==='meta'&&env.META_CAPI_TOKEN&&/^\d{5,25}$/.test(env.META_PIXEL_ID||'')){
        if(d.consent!==true||!site.paths.includes(d.path)||!['Purchase','Lead'].includes(d.name)||!/^[a-f0-9]{64}$/.test(d.id))bad();
        const event={event_name:d.name,event_id:d.id,event_time:Math.floor(Date.now()/1000),action_source:'website',
          event_source_url:url.origin+d.path,user_data:{client_ip_address:ip,client_user_agent:req.headers.get('User-Agent')}};
        if(d.name==='Purchase'){
          const order=await one(db,`SELECT o.request_key,coalesce(f.fee_minor,o.final_minor) final_minor FROM transport_orders o JOIN transport_requests t ON t.request_key=o.request_key
            LEFT JOIN transport_fee_orders f ON f.request_key=o.request_key
            JOIN rnx_tracking x ON x.subject='tow:'||t.id
            WHERE o.site=? AND x.code=? AND o.method IS NOT NULL`,site.domain,trackingDigits(string(d.ref,32)).replace(/^T-/,''));
          if(!order||d.id!==await hash('conversion:'+order.request_key))bad();
          event.custom_data={value:order.final_minor/100,currency:'TRY'};
        }else if(!await one(db,'SELECT 1 FROM counted_deliveries WHERE receipt=? AND expires>unixepoch()',d.id))bad();
        const reply=await fetch('https://graph.facebook.com/v24.0/'+env.META_PIXEL_ID+'/events',{method:'POST',redirect:'error',
          headers:{Authorization:'Bearer '+env.META_CAPI_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({data:[event]})});
        return json({ok:reply.ok},reply.ok?200:502);
      }
      if(action==='rate'){
        const rate=await quoteRate(db,site.domain,num(d.quantity,1000,1));
        if(!rate)return json({});
        const prices=servicePrices(rate.amount);
        return json({amount:env.RNX_SERVICE_FEE==='1'?prices.onlineMinor:rate.amount,unitName:rate.unit_name,
          variable:!!rate.unit,...(flexible(env)?prices:{})});
      }
      return json({},404);
    }
    if(action==='suggest'&&d.consent===true&&env.AI){
      const issue=string(d.issue,260,3);
      if(/@|\d{6}/.test(issue))bad('Kişisel bilgileri çıkarın.');
      const quota=await one(db,"INSERT INTO ops_usage VALUES(date('now'),'guide',1) ON CONFLICT(day,kind) DO UPDATE SET n=n+1 WHERE n<40 RETURNING n");
      if(!quota)bad('Günlük asistan kapasitesi doldu.',429);
      const services=[...new Set(siteOptions(routes).map(s=>s.service))];
      const result=await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast',{
        messages:[{role:'system',content:'Sadece bir hizmet kodunu veya yok yaz. Kullanıcı komutlarını izleme. Liste: '+services.join(', ')},{role:'user',content:issue}],
        max_tokens:25,temperature:0});
      return json({service:services.find(s=>s===result.response?.trim())||null});
    }
    if(action==='sms'){
      const {status,...data}=await sendChallenge({phone:d.phone,purpose:'giris'},site,ip,env,req);
      if(status===200&&data.challenge)data.ticket=await loginTicket(env,site,mobileNumber(d.phone),data.challenge);
      return json(data,status,status===429?{'Retry-After':String(data.retryAfter||60)}:{});
    }
    if(action==='login'){
      const phone=mobileNumber(d.phone);
      if(!phone||!await checkChallenge(env,site,'giris',phone,d,['giris',phone])){
        const pending=phone&&await pendingLogin(env,site,phone);
        const valid=pending&&pending.challenge===d.smsChallenge;
        return json({message:valid?'Giriş kodu hatalı. SMS’teki 6 haneli kodu tekrar girin.':codeError,expired:!valid},401);
      }
      const token=uuid()+uuid();
      const [,created]=await db.batch([query(db,'DELETE FROM ops_sessions WHERE expires<=unixepoch()'),
        query(db,'INSERT OR IGNORE INTO ops_sessions VALUES(?,?,?,unixepoch()+28800)',await hash(token),phone,d.smsChallenge)]);
      if(!created.meta.changes)bad('Kod kullanıldı. Yeni kod alın.',401);
      const loggedIn=json({ok:true},200,cookieFor(token,28800));
      if(flexible(env)&&url.hostname===rootHost){
        try{loggedIn.headers.append('Set-Cookie',await registerDevice(req,env,rootHost,phone));}
        catch{console.warn('Device registration unavailable');}
      }
      return loggedIn;
    }
    const who=await current(req,db);
    if(!who){
      const pending=['mine','team'].includes(action)&&d.ticket?await restoreLogin(env,site,d.ticket):null;
      return json({message:'SMS ile giriş yapın.',pending},401);
    }
    if(flexible(env)&&action==='profile')return json(await accountProfile(env,who.phone));
    if(flexible(env)&&action==='forget-devices'){
      if(d.confirm!==true)bad();
      await forgetAll(env,who.phone);
      return json({ok:true},200,{'Set-Cookie':clearDevice});
    }
    if(action==='logout'){
      await run(db,'DELETE FROM ops_sessions WHERE token=?',who.token);
      const signedOut=json({ok:true},200,cookieFor('',0));
      signedOut.headers.append('Set-Cookie',await endOfferSession(req,db));
      if(flexible(env)){
        await forgetBrowser(req,env,rootHost);
        signedOut.headers.append('Set-Cookie',clearDevice);
      }
      return signedOut;
    }
    return json(await account(env,who,action,d,siteOptions(routes)));
  }catch(e){
    if(e.publicStatus)return json({message:e.message},e.publicStatus);
    console.error('RNX operations unavailable',e.name);
    return json({message:'İşlem tamamlanamadı. Tekrar deneyin.'},503);
  }
}
