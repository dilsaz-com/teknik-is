import {bad,hash,one,query,quoteRate,rows,run,uuid,serviceFeeMinor} from './ops-data.js';
import {storeFile} from './ops-files.js';
import {mobileNumber,remembered,verifyMobile,withMobileCookie,codeError,walletLifetime} from './transport-sms.js';
import {flexible,linkPayment,servicePrices,paymentTicket} from './service-options.js';

export {serviceFeeMinor};
const tokenPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const paymentPattern=/^[a-f0-9]{32}$/;
const unavailable='Ödeme durumu doğrulanamadı. Yeni bir talep açmadan durumu tekrar kontrol edin.';
const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
const resultError=e=>respond({ok:false,message:e.publicStatus?e.message:unavailable},e.publicStatus||503);
const rowByToken=(db,site,path,digest)=>one(db,`SELECT i.*,j.phone FROM service_inquiries i
  LEFT JOIN ops_jobs j ON i.job=j.id WHERE i.site=? AND i.path=? AND i.token_hash=?`,site.domain,path,digest);

function checkRequest(request,site,env,token){
  const origin='https://'+site.domain;
  if(request.headers.get('Origin')!==origin||new URL(request.url).origin!==origin||!tokenPattern.test(token))
    bad('Talep ekranını yenileyip yeniden deneyin.',403);
  if(!env.METRICS_DB||!site.serviceId)bad(unavailable,503);
}
const selection=row=>row.payload&&JSON.parse(row.payload).choice;
function status(row,state,extra={}){
  const mode=selection(row)?.serviceMode;
  return {ok:false,state,serviceMode:mode||'guaranteed',totalMinor:row.total_minor,feeMinor:mode?0:serviceFeeMinor,...extra};
}
function terminal(row){
  if(row.state==='done')return JSON.parse(row.result);
  if(row.state==='cancelled')return status(row,'cancelled');
  if(row.state==='processing'&&row.next_check>Date.now()/1000)return status(row,'processing');
}

// Store only validated form fields. No OTP, device cookie, card or grant is persisted.
export async function stageInquiry(request,site,env,token,data,cookie,mode,confirmation,publish){
  try{
    checkRequest(request,site,env,token);
    const unpaid=mode==='free'||mode==='deferred';
    if(unpaid?!flexible(env):mode!=='guaranteed'||!env.PAYMENTS?.service)bad(unavailable,503);
    const db=env.METRICS_DB,path=new URL(request.url).pathname;
    const {domain,serviceId,serviceName,regionName}=site;
    const snapshot={site:{domain,serviceId,serviceName,regionName},data};
    // Legacy card-only drafts keep their exact fingerprint. A single token can
    // never be switched to a free quote or another amount, even during a retry.
    const digest=await hash(token),fingerprint=await hash(JSON.stringify(unpaid?[snapshot,mode,confirmation]:snapshot));
    let row=await rowByToken(db,site,path,digest);
    if(!row){
      const rate=data.inquiry.quantity===null?null:await quoteRate(db,site.domain,data.inquiry.quantity);
      const {onlineMinor,deferredMinor}=servicePrices(rate?.amount);
      if(mode==='deferred'&&(deferredMinor===null||confirmation!==String(deferredMinor))){
        const stale=respond({ok:false,rateChanged:true,message:'Fiyat değişti veya artık geçerli değil. Güncel tutarı kontrol edip yeniden seçin.'},409);
        if(cookie)stale.headers.set('Set-Cookie',cookie);
        return stale;
      }
      const amount=mode==='free'?null:mode==='deferred'?deferredMinor:onlineMinor;
      if(unpaid)snapshot.choice={serviceMode:mode,baseMinor:onlineMinor};
      const file=!!data.inquiry.upload;
      await run(db,`INSERT INTO service_inquiries(service_key,token_hash,site,path,fingerprint,total_minor,payload,attachment,state)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(token_hash) DO NOTHING`,
        crypto.randomUUID(),digest,site.domain,path,fingerprint,amount,JSON.stringify(snapshot),+file,file?'file':unpaid?'checking':'ready');
      row=await rowByToken(db,site,path,digest);
    }
    if(!row||row.fingerprint!==fingerprint)bad('Aynı taleple ilgili bir işlem zaten var. Önce durumunu kontrol edin.',409);
    const result=unpaid?await gateway(env,row,'status',publish):terminal(row)||status(row,row.state);
    return withMobileCookie(respond(result),cookie);
  }catch(e){return resultError(e);}
}

async function discard(db,row){
  // An upload can turn a file draft into a payable checkout while cancellation
  // is in progress. Never treat that checkout as locally cancelled.
  const [saved]=await db.batch([
    query(db,`UPDATE service_inquiries SET payload=NULL,state='cancelled'
      WHERE service_key=? AND state=? AND state IN ('file','ready','checking')`,row.service_key,row.state),
    query(db,`DELETE FROM ops_files WHERE owner=? AND EXISTS(
      SELECT 1 FROM service_inquiries WHERE service_key=? AND state='cancelled')`,'s'+row.service_key,row.service_key)
  ]);
  if(!saved.meta.changes){
    const fresh=await one(db,'SELECT * FROM service_inquiries WHERE service_key=?',row.service_key);
    return terminal(fresh)||status(fresh,'processing');
  }
  return status(row,'cancelled');
}

async function complete(env,row,state,publish){
  const db=env.METRICS_DB,lease=uuid();
  const choice=selection(row);
  if(!choice&&(state?.paidMinor!==serviceFeeMinor||!paymentPattern.test(state.paymentId)))return status(row,'review');
  // A crash can only repeat the same private sale, job, receipt and email.
  const claimed=await one(db,`UPDATE service_inquiries SET state='processing',lease=?,next_check=unixepoch()+180
    WHERE service_key=? AND (state='checking' OR (state='processing' AND next_check<=unixepoch())) RETURNING payload`,
    lease,row.service_key);
  if(!claimed){
    const fresh=await one(db,'SELECT * FROM service_inquiries WHERE service_key=?',row.service_key);
    return terminal(fresh)||status(fresh,'processing');
  }
  const {site,data}=JSON.parse(claimed.payload);
  const order=choice?{...choice,choiceKey:row.service_key,totalMinor:row.total_minor}:
    {serviceKey:row.service_key,serviceFeeMinor,totalMinor:row.total_minor,paymentId:state.paymentId,
      ...(flexible(env)?{serviceMode:'guaranteed',baseMinor:row.total_minor}:{})};
  const {job,response}=await publish(site,row.path,data,order);
  const result={...response,state:choice?'submitted':'paid',serviceMode:choice?.serviceMode||'guaranteed',
    totalMinor:row.total_minor,feeMinor:choice?0:serviceFeeMinor,assistant:data.assistant,attached:!!row.attachment};
  await run(db,`UPDATE service_inquiries SET state='done',job=?,result=?,payload=NULL,lease=NULL
    WHERE service_key=? AND lease=?`,job.id,JSON.stringify(result),row.service_key,lease);
  return result;
}

async function gateway(env,row,action,publish,access){
  const done=terminal(row);
  if(done)return done;
  if(row.state==='file')return action==='cancel'?discard(env.METRICS_DB,row):status(row,'file');
  if(selection(row)){
    // Only a verified form (plus the promised file when present) reaches this
    // branch. The original choice is immutable and never initiates a payment.
    if(!flexible(env))bad('Hizmet seçimi şu an kullanılamıyor.',409);
    try{return await complete(env,row,null,publish);}
    catch{console.error('RNX inquiry processing pending');return status(row,'processing');}
  }
  if(row.state==='ready'&&action==='status')return status(row,'ready');
  // "checking" must be durable before a checkout URL can exist.
  if(row.state==='ready'){
    const changed=await one(env.METRICS_DB,`UPDATE service_inquiries SET state='checking'
      WHERE service_key=? AND state='ready' RETURNING *`,row.service_key);
    if(!changed)return status(row,'processing');
    row=changed;
  }
  const {site}=JSON.parse(row.payload);
  const origin='https://'+row.site;
  const service=await env.PAYMENTS.service({key:row.service_key,origin,action,
    totalMinor:row.total_minor,service:site.serviceId});
  if(service.state==='paid')return complete(env,row,service,publish);
  if(service.state==='cancelled')return discard(env.METRICS_DB,row);
  if(!['pending','open','starting','failed','review','selecting','unavailable'].includes(service.state))bad(unavailable,503);
  const result=status(row,service.state==='selecting'?'ready':service.state==='starting'?'pending':service.state);
  if(service.state==='pending'&&service.needsReview)result.needsReview=true;
  if(access&&service.url&&['pending','open'].includes(service.state)){
    if(!paymentPattern.test(service.paymentId)||service.url!=='https://payment.rnxyardim.com/pay/'+service.paymentId)
      bad('Ödeme bağlantısı doğrulanamadı.',503);
    result.url=service.url;
    if(service.state==='open'&&action==='card'){
      await linkPayment(env,access.phone,service.paymentId,origin);
      result.phone='0'+access.phone.slice(-10);
      const {location,area,name,email}=JSON.parse(row.payload).data.inquiry;
      result.address=[location?.label,area].filter(Boolean).join(' · ').slice(0,400);
      result.ticket=await paymentTicket(env,origin,service.paymentId,access.phone,()=>({name,email,address:result.address}));
      if(access.fresh&&env.PAYMENTS.wallet){
        try{
          const wallet=await env.PAYMENTS.wallet({action:'grant',tenant:'rnxyardim',phone:access.phone,
            paymentId:service.paymentId,origin});
          if(wallet?.enabled&&wallet.grant)result.grant=wallet.grant;
        }catch{/* Card checkout remains available even during a wallet outage. */}
      }else if(!access.fresh&&env.PAYMENTS.wallet)result.refresh=true;
    }
  }
  return result;
}

export async function inquiryPayment(request,site,env,publish){
  try{
    const token=request.headers.get('X-RNX-Inquiry'),action=request.headers.get('X-RNX-Action');
    checkRequest(request,site,env,token);
    if(!['status','card','cancel','upload','wallet'].includes(action))bad();
    if(env.EVENT_LIMIT&&!(await env.EVENT_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'local'})).success)
      bad('Çok sayıda istek gönderildi. Bir dakika sonra yeniden deneyin.',429);
    const db=env.METRICS_DB;
    const row=await rowByToken(db,site,new URL(request.url).pathname,await hash(token));
    if(!row)bad('Ödeme taslağı bulunamadı.',404);
    if(row.state==='cancelled')return respond(status(row,'cancelled'));
    const phone=row.phone||mobileNumber(JSON.parse(row.payload).data.inquiry.contact);
    if(!await remembered(request,site,env,phone))bad('Bu talep için doğrulama yaptığınız tarayıcıyı kullanın.',403);
    const done=terminal(row);
    if(done)return respond(done);
    if(action==='upload'){
      if(row.state!=='file')return respond(status(row,row.state));
      const owner='s'+row.service_key;
      if(!await one(db,'SELECT 1 FROM ops_files WHERE owner=?',owner))
        await storeFile(request,db,null,row.service_key);
      const choice=selection(row);
      const ready=await one(db,`UPDATE service_inquiries SET state=?
        WHERE service_key=? AND state='file' RETURNING *`,choice?'checking':'ready',row.service_key);
      if(!ready){
        await run(db,`DELETE FROM ops_files WHERE owner=? AND EXISTS(
          SELECT 1 FROM service_inquiries WHERE service_key=? AND state='cancelled')`,owner,row.service_key);
        bad('Dosya yüklenirken talep değişti. Durumu kontrol edin.',409);
      }
      return respond(choice?await gateway(env,ready,'status',publish):status(row,'ready'));
    }
    let cookie;
    if(action==='wallet'){
      // A long-lived device proof can resume an order, never authorize a wallet.
      cookie=await verifyMobile(request,env,site,'teklif',phone,{
        smsChallenge:request.headers.get('X-RNX-Challenge'),smsCode:request.headers.get('X-RNX-Code')
      },['wallet',row.service_key],true);
      if(!cookie)bad(codeError,401);
    }
    const fresh=!!cookie||action==='card'&&await remembered(request,site,env,phone,walletLifetime);
    return withMobileCookie(respond(await gateway(env,row,action==='wallet'?'card':action,publish,{phone,fresh})),cookie);
  }catch(e){return resultError(e);}
}

// Retry independently of the customer's browser. Never expire a payment whose
// outcome is unknown, and never initiate a card charge from a scheduled task.
export async function syncInquiries(env,publish){
  const db=env.METRICS_DB;
  if(!db||!env.PAYMENTS?.service)return;
  const due=await rows(db,`SELECT * FROM service_inquiries WHERE state NOT IN ('done','cancelled')
    AND next_check<=unixepoch() ORDER BY next_check LIMIT 8`);
  for(const row of due){
    try{
      const expired=row.created<Date.now()/1000-86400;
      if(row.state!=='processing'){
        const claim=await one(db,`UPDATE service_inquiries SET next_check=unixepoch()+?
          WHERE service_key=? AND state=? AND next_check<=unixepoch() RETURNING service_key`,
          expired?3600:row.state==='checking'?120:1800,row.service_key,row.state);
        if(!claim)continue;
      }
      await gateway(env,row,expired&&row.state!=='processing'?'cancel':'status',publish);
    }catch{console.error('RNX service payment reconciliation unavailable');}
  }
}

export async function finalizeInquiry(env,site,key,publish){
  if(!tokenPattern.test(key)||!site?.domain)return false;
  const row=await one(env.METRICS_DB,'SELECT * FROM service_inquiries WHERE service_key=? AND site=?',key,site.domain);
  if(!row||selection(row)||!['checking','processing','done'].includes(row.state))return false;
  const result=await gateway(env,row,'status',publish);
  return result?.state==='paid'&&result.ok===true;
}
