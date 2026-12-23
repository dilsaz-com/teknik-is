import {autoAssign,bad,hash,num,one,rootHost,rows,run,serviceFeeMinor,string} from './ops-data.js';
import {flexible,linkPayment,jobContact,paymentTicket} from './service-options.js';

const changed=()=>bad('Teklif değişti. Güncel teklifi görmek için talebi yenileyin.',409);
const gatewayError=()=>bad('Ödeme durumu doğrulanamadı. Lütfen tekrar kontrol edin.',503);
const validPayment=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const busy="status IN ('offered','checkout')";
const forJob=`SELECT o.*,j.phone,j.site,j.service,j.address,j.ref,j.region FROM ops_offers o JOIN ops_jobs j ON j.id=o.job`;
const resendCount=offer=>`coalesce((SELECT max(seq) FROM ops_offer_resends WHERE offer=${offer}),0)`;
const projection=admin=>`json_object('id',o.id,'status',o.status,'totalMinor',o.total_minor,'note',o.note,'created',o.created
  ${admin?`,'commissionBps',o.commission_bps,'accepted',o.accepted,'smsState',s.state,'smsAttempted',s.attempted,
    'firstViewed',v.first_viewed,'lastViewed',v.last_viewed,'resendCount',${resendCount('o.id')}`:''})`;

// Public terms never include read receipts, keys, payment IDs or SMS identity.
export const offerColumn=(job,admin=false)=>`(SELECT ${projection(admin)} FROM ops_offers o
  ${admin?'LEFT JOIN ops_offer_sms s ON s.offer=o.id LEFT JOIN ops_offer_views v ON v.offer=o.id':''}
  WHERE o.job=${job} ORDER BY o.id DESC LIMIT 1) offerJSON`;
export const offerFirst=job=>`EXISTS(SELECT 1 FROM ops_offers WHERE job=${job} AND ${busy}) DESC`;
export function terms(offer){
  return offer&&{...offer,feeMinor:serviceFeeMinor,remainingMinor:offer.totalMinor-serviceFeeMinor};
}
const view=o=>terms({id:o.id,status:o.status,totalMinor:o.total_minor,note:o.note,created:o.created});
const result=(o,state=o.status)=>({state,offer:view(o)});
const randomHex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>v.toString(16).padStart(2,'0')).join('');
const offerCookie='__Host-rnx-offer';
const sessionLifetime=1800;
const sessionToken=req=>req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-rnx-offer=([a-f0-9]{64})(?:;|$)/)?.[1];
const offerCookieFor=(token,seconds)=>offerCookie+'='+token+'; Path=/; Max-Age='+seconds+'; HttpOnly; Secure; SameSite=Strict';
const invalidLink=()=>bad('Bağlantı geçersiz, kullanılmış veya süresi dolmuş. Güncel teklifi Taleplerim’den kontrol edebilirsiniz.',410);

export async function endOfferSession(req,db){
  const token=sessionToken(req);
  if(token)await run(db,'DELETE FROM ops_offer_links WHERE session_hash=?',await hash(token));
  return offerCookieFor('',0);
}

// A visible price row, not the fetch of a page or a list, acknowledges the
// current version. Re-check ownership at write time, including ticket rotation.
async function markSeen(db,o,session=null){
  const saved=await one(db,`INSERT INTO ops_offer_views(offer)
    SELECT o.id FROM ops_offers o JOIN ops_jobs j ON o.job=j.id
    WHERE o.id=? AND j.id=? AND j.verified=1 AND j.phone=? AND j.stage IN ('yeni','arandi')
      AND o.status IN ('offered','checkout')
      AND (? IS NULL OR EXISTS(SELECT 1 FROM ops_offer_links l
        WHERE l.offer=o.id AND l.session_hash=? AND l.session_expires>unixepoch()))
    ON CONFLICT(offer) DO UPDATE SET last_viewed=max(last_viewed,excluded.last_viewed)
    RETURNING offer`,o.id,o.job,o.phone,session,session);
  if(!saved)changed();
  return {ok:true};
}

// These endpoints never look up a full account or trust a caller-supplied
// phone, tracking number, job or price as authorization.
export async function offerLink(req,env,routes,action,d){
  const db=env.METRICS_DB,opening=action==='offer-link-open';
  const token=opening?randomHex(32):sessionToken(req);
  if(!token)invalidLink();
  const digest=await hash(token);
  if(opening){
    if(typeof d.ticket!=='string'||!/^[a-f0-9]{48}$/.test(d.ticket))invalidLink();
    const claimed=await one(db,`UPDATE ops_offer_links SET token_hash=NULL,session_hash=?,session_expires=unixepoch()+?
      WHERE token_hash=? AND expires>unixepoch() AND session_hash IS NULL
      AND EXISTS(SELECT 1 FROM ops_offers o JOIN ops_jobs j ON j.id=o.job
        WHERE o.id=ops_offer_links.offer AND o.status IN ('offered','checkout') AND j.verified=1
        AND j.method='quote' AND j.stage IN ('yeni','arandi'))
      RETURNING offer`,digest,sessionLifetime,await hash(d.ticket));
    if(!claimed)invalidLink();
  }
  const o=await one(db,forJob+` JOIN ops_offer_links l ON l.offer=o.id
    WHERE l.session_hash=? AND l.session_expires>unixepoch() AND j.verified=1
      AND j.stage NOT IN ('iptal','arsiv') AND o.status IN ('offered','checkout','paid')
      AND NOT EXISTS(SELECT 1 FROM ops_service_fees f WHERE f.source_key=j.source_key
        AND (f.refunded_minor>0 OR f.pending_minor>0))`,digest);
  if(!o)invalidLink();
  if(opening||action==='offer-link-view'){
    if(!opening&&((d.id!=null&&d.id!==o.job)||(d.offerId!=null&&d.offerId!==o.id)))changed();
    const job={id:o.job,ref:'RNX-'+o.ref,serviceName:routes.get(o.site)?.serviceName||'RNX Yardım',
      region:o.region,verified:1,offer:view(o)};
    return {body:{job},cookie:opening?offerCookieFor(token,sessionLifetime):null};
  }
  if(d.id!==o.job||d.offerId!==o.id)changed();
  if(action==='offer-link-seen')return {body:await markSeen(db,o,digest)};
  const op=action==='offer-link-start'?'offer-start':action==='offer-link-status'?'offer-status':null;
  if(!op)bad('Bu işlem için Taleplerim üzerinden giriş yapın.',403);
  return {body:await customerOffer(env,o.phone,op,d,true)};
}

// The SMS provider has no idempotency key. Claim once, even if the scheduled
// worker wakes up during publication. An ambiguous send is never replayed.
async function notifyOffer(env,id){
  const db=env.METRICS_DB;
  const claim=await one(db,`UPDATE ops_offer_sms SET attempted=unixepoch(),
    state=CASE WHEN NOT EXISTS(
      SELECT 1 FROM ops_offers o JOIN ops_jobs j ON j.id=o.job
      WHERE o.id=ops_offer_sms.offer AND o.status='offered' AND j.verified=1
        AND j.method='quote' AND j.stage IN ('yeni','arandi')
    ) THEN 'skipped' WHEN ?=0 THEN 'unavailable' ELSE 'sending' END
    WHERE offer=? AND state='pending' RETURNING state`,+!!env.PAYMENTS?.sendReceipt,id);
  if(!claim)return (await one(db,'SELECT state FROM ops_offer_sms WHERE offer=?',id))?.state;
  if(claim.state!=='sending')return claim.state;
  return deliverOffer(env,id,0);
}

async function deliverOffer(env,id,seq){
  const db=env.METRICS_DB;
  let state='skipped';
  try{
    const ticket=randomHex(24),digest=await hash(ticket);
    // A successful issuance replaces both an unused token and any existing
    // scoped session in the very same statement. Never accept a custom phone.
    const job=await one(db,`INSERT INTO ops_offer_links(offer,token_hash,expires)
      SELECT o.id,?,unixepoch()+86400 FROM ops_offers o JOIN ops_jobs j ON j.id=o.job
      JOIN ops_offer_sms s ON s.offer=o.id
      WHERE o.id=? AND o.status IN ('offered','checkout') AND j.verified=1
        AND j.method='quote' AND j.stage IN ('yeni','arandi') AND s.state='sending'
        AND ${resendCount('o.id')}=?
      ON CONFLICT(offer) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,
        session_hash=NULL,session_expires=NULL
      RETURNING (SELECT j.phone FROM ops_jobs j JOIN ops_offers o ON o.job=j.id WHERE o.id=ops_offer_links.offer) phone,
                (SELECT j.ref FROM ops_jobs j JOIN ops_offers o ON o.job=j.id WHERE o.id=ops_offer_links.offer) ref`,digest,id,seq);
    if(job){
      const valid=/^905\d{9}$/.test(job.phone)&&/^[1-9]\d{5}$/.test(job.ref);
      const sent=valid&&await env.PAYMENTS.sendReceipt({kind:'offer',phone:job.phone,reference:job.ref,ticket});
      state=sent===true?'accepted':sent===false?'failed':'unknown';
      if(sent===false)await run(db,'DELETE FROM ops_offer_links WHERE offer=? AND token_hash=?',id,digest);
    }
  }catch{/* The provider may have accepted the message before a timeout. */state='unknown';}
  // A late response from an older attempt cannot overwrite a newer result.
  await run(db,`UPDATE ops_offer_sms SET state=? WHERE offer=? AND state='sending'
    AND ${resendCount('ops_offer_sms.offer')}=?`,state,id,seq);
  return state;
}

async function resendOffer(env,j,d){
  const db=env.METRICS_DB,offerId=num(d.offerId),expected=num(d.resendCount);
  if(!env.PAYMENTS?.sendReceipt)bad('SMS hizmeti şu anda kullanılamıyor.',503);
  const o=await one(db,forJob+" WHERE o.id=? AND o.job=? AND o.status IN ('offered','checkout')",offerId,j.id);
  if(!o)changed();
  if(o.status==='checkout'){
    // A checkout may have been paid even if the callback hasn't arrived yet.
    if(!env.PAYMENTS.service)gatewayError();
    const {state}=await reconcile(env,o,'status',true);
    if(!['selecting','open','failed'].includes(state)){
      if(state==='paid')bad('Ödeme zaten alındı. Talebi yenileyin.',409);
      if(state==='cancelled')changed();
      bad('Ödeme sonucu bekleniyor. Sonuç kesinleşmeden yeni SMS gönderilemez.',409);
    }
  }
  // Compare both job revision and SMS sequence. A stale tab cannot rotate
  // the customer's link even after the cooldown has elapsed.
  const claim=await one(db,`INSERT INTO ops_offer_resends(offer,seq)
    SELECT o.id,?+1 FROM ops_offers o JOIN ops_jobs j ON j.id=o.job
    JOIN ops_job_options opt ON opt.source_key=j.source_key
    LEFT JOIN ops_offer_sms s ON s.offer=o.id
    WHERE o.id=? AND j.id=? AND j.revision=? AND o.status=? AND j.verified=1
      AND j.method='quote' AND j.stage IN ('yeni','arandi') AND opt.mode='free'
      AND j.amount IS NULL AND j.partner IS NULL AND j.phone=?
      AND NOT EXISTS(SELECT 1 FROM ops_service_fees WHERE source_key=j.source_key)
      AND (s.offer IS NULL OR (s.state NOT IN ('pending','sending') AND s.attempted<=unixepoch()-60))
      AND ${resendCount('o.id')}=?
    RETURNING seq`,expected,offerId,j.id,j.revision,o.status,j.phone,expected);
  if(!claim)bad('Gönderim başlamış veya teklif değişmiş olabilir. Talebi yenileyin. İki SMS arasında en az 60 saniye bekleyin.',409);
  const sending=deliverOffer(env,o.id,claim.seq).catch(()=> 'unknown');
  env.waitForReceipt?.(sending);
  const smsState=await sending;
  return {ok:true,offer:{...view(o),commissionBps:o.commission_bps,resendCount:claim.seq,smsState}};
}

export async function syncOfferSms(env){
  const db=env.METRICS_DB;
  await run(db,'DELETE FROM ops_offer_links WHERE coalesce(session_expires,expires)<=unixepoch()');
  const queue=await rows(db,`SELECT offer,state FROM ops_offer_sms WHERE state IN ('pending','sending')
    AND (attempted IS NULL OR attempted<unixepoch()-300) ORDER BY offer LIMIT 5`);
  for(const item of queue){
    if(item.state==='pending')await notifyOffer(env,item.offer);
    else await run(db,"UPDATE ops_offer_sms SET state='unknown' WHERE offer=? AND state='sending'",item.offer);
  }
}

export async function manageOffer(env,j,action,d){
  if(!flexible(env))bad('Teklif sistemi şu anda kapalı.',409);
  if(j.serviceMode!=='free'||j.method!=='quote'||j.amount!==null||j.partner!=null||
    !['yeni','arandi'].includes(j.stage)||!j.verified||!/^905\d{9}$/.test(j.phone)||j.settled||j.collected||j.discount)
    bad('Yalnızca fiyatı kesinleşmemiş, açık ve doğrulanmış ücretsiz taleplere teklif sunabilirsiniz.',409);
  const db=env.METRICS_DB;
  if(action==='offer-resend')return resendOffer(env,j,d);
  let row;
  if(action==='offer-publish'){
    if(!Number.isSafeInteger(d.totalMinor)||d.totalMinor<serviceFeeMinor||d.totalMinor>100000000)
      bad('Garantili hizmet için 1.000 TL ile 1.000.000 TL arasında toplam fiyat girin.');
    const note=string(d.note??'',400);
    const commission=num(d.commissionBps===undefined?j.commission:d.commissionBps,10000);
    // Insert and supersede together. Stale panel tabs and locked terms
    // cannot replace a version the customer has already accepted.
    row=await one(db,`INSERT INTO ops_offers(job,service_key,total_minor,note,commission_bps)
      SELECT id,?,?,?,? FROM ops_jobs j WHERE j.id=? AND j.revision=?
      AND NOT EXISTS(SELECT 1 FROM ops_offers WHERE job=j.id AND status IN ('checkout','paid'))
      AND NOT EXISTS(SELECT 1 FROM ops_service_fees WHERE source_key=j.source_key)
      RETURNING *`,crypto.randomUUID(),d.totalMinor,note,commission,j.id,j.revision);
  }else{
    row=await one(db,`UPDATE ops_offers SET status='withdrawn' WHERE id=? AND job=? AND status='offered'
      AND EXISTS(SELECT 1 FROM ops_jobs WHERE id=? AND revision=?) RETURNING *`,
      num(d.offerId),j.id,j.id,j.revision);
  }
  if(!row)changed();
  const offer={...view(row),commissionBps:row.commission_bps};
  if(action==='offer-publish'){
    // The offer is already committed. A messaging failure must not cause
    // the operator to publish the same price again.
    const sending=notifyOffer(env,row.id).catch(()=>{console.warn('Offer SMS status unavailable');return 'unknown';});
    env.waitForReceipt?.(sending);
    offer.smsState=await sending;
  }
  return {ok:true,offer};
}

export async function checkManualUpdate(db,j,d){
  if(j.method!=='quote'||j.amount!==null)return;
  if((d.amount!==null||d.collected||d.settled||d.apply||!['yeni','arandi'].includes(d.stage))&&
    await one(db,`SELECT 1 FROM ops_offers WHERE job=? AND ${busy}`,j.id))
    bad('Aktif teklifi önce geri çekin. Başlatılan ödeme sonuçlanmadan talebi değiştiremezsiniz.',409);
}

async function reconcile(env,o,action,linkOnly=false){
  const db=env.METRICS_DB;
  if(o.status!=='checkout')return result(o);
  const origin='https://'+o.site;
  const payment=await env.PAYMENTS.service({key:o.service_key,origin,service:o.service,
    totalMinor:o.total_minor,portal:true,action});
  const state=payment?.state;
  if(state==='paid'||state==='cancelled'){
    const paid=state==='paid';
    if(paid&&(payment.paidMinor!==serviceFeeMinor||!validPayment(payment.paymentId)||
       payment.refundedMinor!==0||payment.refundPendingMinor!==0))
      bad('Tahsilat eşleşmiyor. Ödeme kaydını kontrol edin.',409);
    // Only the current checkout can win. Concurrent webhook, poll and cron
    // calls re-read the same final state and cannot credit the deposit twice.
    const saved=await one(db,`UPDATE ops_offers SET status=?,payment_id=?,
      paid=CASE WHEN ? THEN unixepoch() END,next_check=NULL
      WHERE id=? AND status='checkout' RETURNING *`,state,paid?payment.paymentId:null,+paid,o.id);
    const current=saved||await one(db,'SELECT * FROM ops_offers WHERE id=?',o.id);
    if(current.status!==state||paid&&current.payment_id!==payment.paymentId)changed();
    if(paid&&saved){
      try{await autoAssign(db,await one(db,'SELECT * FROM ops_jobs WHERE id=?',o.job));}
      catch{console.warn('Paid offer awaiting dispatch');}
    }
    return result(current);
  }
  if(!['open','selecting','starting','pending','failed','review'].includes(state))gatewayError();
  const response=result(o,payment.needsReview?'review':state);
  if(action==='card'&&state==='open'||response.state==='pending'&&payment.url){
    const {paymentId,url}=payment;
    if(!validPayment(paymentId)||url!=='https://payment.rnxyardim.com/pay/'+paymentId)gatewayError();
    if(state==='pending')return linkOnly?response:{...response,paymentId,url};
    await linkPayment(env,o.phone,paymentId,origin);
    // A link can start a one-off card payment, but cannot read contact
    // details, access stored cards or obtain a wallet grant.
    if(linkOnly)return {...response,paymentId,url};
    Object.assign(response,{url,paymentId,phone:'0'+o.phone.slice(-10),address:(o.address||'').slice(0,400)});
    response.ticket=await paymentTicket(env,'https://'+rootHost,paymentId,o.phone,()=>jobContact(db,o.phone,o.ref));
    if(env.PAYMENTS.wallet){
      try{
        const wallet=await env.PAYMENTS.wallet({action:'grant',tenant:'rnxyardim',phone:o.phone,paymentId,origin:'https://'+rootHost});
        if(wallet?.enabled&&wallet.grant)response.grant=wallet.grant;
      }catch{/* Allow one-time card entry when the wallet is unavailable. */}
    }
  }
  return response;
}

export async function customerOffer(env,phone,action,d,linkOnly=false){
  const db=env.METRICS_DB,id=num(d.id),offerId=num(d.offerId);
  const latest=()=>one(db,forJob+` WHERE j.id=? AND j.verified=1 AND j.phone=? AND j.stage!='arsiv'
    ORDER BY o.id DESC LIMIT 1`,id,phone);
  let o=await latest();
  if(!o)bad('Teklif bulunamadı.',404);
  if(o.id!==offerId)changed();
  if(action==='offer-seen')return markSeen(db,o);
  if(action==='offer-decline'){
    const row=await one(db,"UPDATE ops_offers SET status='declined' WHERE id=? AND status='offered' RETURNING *",o.id);
    if(!row)changed();
    return result(row);
  }
  if(action==='offer-start'){
    if(d.accept!==true||d.totalMinor!==o.total_minor)bad('Güncel toplam fiyatı ve 1.000 TL ön ödemeyi onaylayın.');
    if(o.status==='paid')return result(o);
    if(!env.PAYMENTS?.service)gatewayError();
    if(o.status==='offered'){
      if(!flexible(env))bad('Yeni ödemeler şu anda kapalı.',409);
      await run(db,`UPDATE ops_offers SET status='checkout',accepted=unixepoch(),next_check=unixepoch()+120
        WHERE id=? AND status='offered'`,o.id);
      o=await latest();
    }
    if(!o||o.id!==offerId||!['checkout','paid'].includes(o.status))changed();
    return reconcile(env,o,'card',linkOnly);
  }
  if(action==='offer-cancel'&&!['checkout','paid','cancelled'].includes(o.status))changed();
  return reconcile(env,o,action==='offer-cancel'?'cancel':'status',linkOnly);
}

// Notification is a wake-up signal only. A redirect or client-provided
// success flag is never evidence of payment.
export async function confirmOffer(env,key){
  if(typeof key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key))return false;
  const o=await one(env.METRICS_DB,forJob+' WHERE o.service_key=?',key);
  return !!o&&(await reconcile(env,o,'status')).state==='paid';
}
export async function syncOffers(env){
  const db=env.METRICS_DB;
  const queue=await rows(db,forJob+" WHERE o.status='checkout' AND o.next_check<=unixepoch() ORDER BY o.next_check LIMIT 5");
  for(const o of queue){
    const claim=await run(db,`UPDATE ops_offers SET next_check=unixepoch()+CASE WHEN accepted<unixepoch()-86400 THEN 86400 ELSE 900 END
      WHERE id=? AND status='checkout' AND next_check=?`,o.id,o.next_check);
    if(claim.meta.changes){
      try{await reconcile(env,o,'status');}
      catch{console.warn('Offer verification pending');}
    }
  }
}
