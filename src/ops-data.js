import {trackingFor,syncTowPartners} from './tracking.js';
import {mobileNumber} from './transport-sms.js';
import {flexible,deferredTotal} from './service-options.js';

export const rootHost='rnxyardim.com', controlHost='admin.'+rootHost;
export const channelOf=s=>['google','instagram','facebook','landingpage'].includes(s)?s:'direct';
export const uuid=()=>crypto.randomUUID().replaceAll('-','');
export function bad(message='Bilgileri kontrol edin.',status=422){throw Object.assign(Error(message),{publicStatus:status});}
export async function hash(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export const query=(db,sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
export const one=(db,sql,...args)=>query(db,sql,...args).first();
export const rows=async(db,sql,...args)=>(await query(db,sql,...args).all()).results;
export const run=(db,sql,...args)=>query(db,sql,...args).run();
export const num=(v,max=10000000,min=0)=>{
  if(!Number.isSafeInteger(v)||v<min||v>max)bad('Tutarı veya sayıyı kontrol edin.');
  return v;
};
export function string(v,max,min=0){
  if(typeof v!=='string'||v.trim().length<min||v.length>max||/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(v))bad();
  return v.trim();
}
export function appointment(value){
  if(!value)return '';
  const stamp=Date.parse(value+':00+03:00');
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)||!Number.isFinite(stamp)||new Date(stamp+10800000).toISOString().slice(0,16)!==value||stamp<Date.now()-60000||stamp>Date.now()+90*86400000)
    bad('Randevu için önümüzdeki 90 gün içinde bir saat seçin.');
  return value;
}
export async function nearest(db,j){
  const available=await rows(db,`SELECT p.id,p.name,p.address,p.lat,p.lon FROM ops_partners p
    WHERE p.status='onay' AND p.service=? AND p.available=1 AND p.active_until>unixepoch()
    AND NOT EXISTS(SELECT 1 FROM ops_declined WHERE job=? AND partner=p.id)
    AND NOT EXISTS(SELECT 1 FROM ops_jobs x WHERE x.partner=p.id AND x.stage IN ('teklif','kabul','yolda','sahada'))`,j.service,j.id);
  const rad=Math.PI/180;
  return available.map(p=>({...p,km:j.lat===null?null:Math.round(127420*Math.asin(Math.min(1,Math.sqrt(
    Math.sin((p.lat-j.lat)*rad/2)**2+Math.cos(j.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lon-j.lon)*rad/2)**2))))/10}))
    .sort((a,b)=>a.km-b.km);
}
export async function assign(db,j,id){
  const update=await run(db,`UPDATE ops_jobs SET stage='teklif',partner=?,assigned=unixepoch(),updated=unixepoch(),revision=revision+1
    WHERE id=? AND revision=? AND stage IN ('yeni','arandi','plan') AND partner IS NULL
    AND (coalesce(method,'')<>'quote' OR amount>0)
    AND NOT EXISTS(SELECT 1 FROM ops_offers WHERE job=ops_jobs.id AND status IN ('offered','checkout'))
    AND (coalesce(method,'')<>'service' OR EXISTS(SELECT 1 FROM ops_service_fees WHERE source_key=ops_jobs.source_key))
    AND EXISTS(SELECT 1 FROM ops_partners p WHERE p.id=? AND p.service=ops_jobs.service AND status='onay' AND available=1 AND active_until>unixepoch())
    AND NOT EXISTS(SELECT 1 FROM ops_jobs WHERE partner=? AND stage IN ('teklif','kabul','yolda','sahada'))
    AND NOT EXISTS(SELECT 1 FROM ops_service_fees WHERE source_key=ops_jobs.source_key AND (refunded_minor>0 OR pending_minor>0))
    AND NOT EXISTS(SELECT 1 FROM ops_declined WHERE job=? AND partner=?)`,id,j.id,j.revision,id,id,j.id,id);
  if(!update.meta.changes)bad('Ekip veya talep durumu değişti. Listeyi yenileyin.',409);
}
export async function autoAssign(db,j){
  if(!j||j.appointment||j.method==='quote'||j.stage!=='yeni'||j.lat===null||!(await one(db,'SELECT auto FROM ops_rates WHERE site=?',j.site))?.auto)return;
  const p=(await nearest(db,j))[0];
  if(p&&p.km<=40)await assign(db,j,p.id).catch(()=>{});
}
export async function quoteRate(db,site,quantity){
  const rate=await one(db,'SELECT * FROM ops_rates WHERE site=?',site);
  if(!rate?.base&&!rate?.unit)return null;
  return {...rate,amount:rate.base+rate.unit*num(quantity,1000,1)};
}
export const serviceFeeMinor=100000;
const validJobKey=key=>typeof key==='string'&&/^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(key);

function jobOption(db,source,mode,base,total,paid){
  if(mode==null)return null;
  // Validate the private checkout snapshot, never a new tariff. A free quote
  // has no agreed price, even when an online estimate was available.
  const priced=Number.isSafeInteger(base)&&base>=serviceFeeMinor&&Number.isSafeInteger(base*6);
  const valid=mode==='guaranteed'?paid&&(base===null||priced)&&base===total:
    mode==='deferred'?!paid&&priced&&total===deferredTotal(base):
    mode==='free'&&!paid&&total===null&&(base==null||priced);
  if(!valid)bad('Hizmet seçimi ve tutarı eşleşmiyor.',409);
  return query(db,`INSERT INTO ops_job_options(source_key,mode,base_minor)
    VALUES(?,?,?) ON CONFLICT(source_key) DO NOTHING`,source,mode,mode==='free'?null:base);
}
function feeReceipt(db,source,fee,total,paymentId){
  if(fee!==serviceFeeMinor||total!==null&&(!Number.isSafeInteger(total)||total<fee)||
      paymentId!=null&&!/^[a-f0-9]{32}$/.test(paymentId))bad('Servis ücreti doğrulanamadı.',409);
  return query(db,`INSERT INTO ops_service_fees(source_key,fee_minor,payment_id)
    VALUES(?,?,?) ON CONFLICT(source_key) DO NOTHING`,source,fee,paymentId??null);
}

export async function saveInquiry(env,site,data){
  const db=env.METRICS_DB;
  if(!db||!site.serviceId)return null;
  const {name,contact,location,message,area,channel,urgent,slot,callback,upload,consent,quantity,promo,verified}=data;
  const phone=mobileNumber(contact);
  // This is server-supplied data from the payment verifier, never browser fields.
  const paid=data.serviceKey!=null,choice=data.choiceKey!=null;
  if((paid||choice)&&(verified!==true||!phone))bad('Telefon doğrulaması gerekiyor.',409);
  if(paid&&(!validJobKey(data.serviceKey)||choice)||
    !paid&&(data.serviceFeeMinor!=null||data.paymentId!=null||!choice&&env.RNX_SERVICE_FEE==='1'))
    bad('Önce servis ücretini ödeyin.',409);
  if(choice&&(!flexible(env)||!validJobKey(data.choiceKey)||!['free','deferred'].includes(data.serviceMode))||
    data.serviceMode==='guaranteed'&&!data.paymentId||
    !paid&&!choice&&data.serviceMode!=null)bad('Hizmet seçimi doğrulanamadı.',409);
  const key=paid?'service:'+data.serviceKey:choice?'choice:'+data.choiceKey:'form:'+await hash(JSON.stringify([site.domain,data,Math.floor(Date.now()/86400000)]));
  const option=jobOption(db,key,data.serviceMode,data.baseMinor,data.totalMinor,paid);
  const method=paid?'service':choice?(data.serviceMode==='free'?'quote':'later'):null;
  const receipt=paid?feeReceipt(db,key,data.serviceFeeMinor,data.totalMinor,data.paymentId):null;
  const read=async()=>{
    const row=await one(db,'SELECT * FROM ops_jobs WHERE source_key=?',key);
    if(row&&(paid||choice)&&(row.phone!==phone||row.site!==site.domain||row.method!==method||
        method==='later'&&row.amount!==data.totalMinor))bad('Talep kaydı eşleşmiyor.',409);
    return row;
  };
  const existing=await read();
  if(existing)return existing;
  const rate=paid||choice||quantity===null?await one(db,'SELECT commission FROM ops_rates WHERE site=?',site.domain):await quoteRate(db,site.domain,quantity);
  const address=[location?.label||'',area].filter(Boolean).join(' · ');
  const insert=query(db,`INSERT OR IGNORE INTO ops_jobs
    (source_key,ref,site,service,region,name,contact,phone,verified,address,lat,lon,message,channel,urgent,appointment,callback,amount,commission,promo,upload_hash,ai_consent,collected,method)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    key,await trackingFor(db,key),site.domain,site.serviceId,site.regionName,name,contact,phone,+verified,address,location?.lat??null,location?.lon??null,
    message,channelOf(channel),+urgent,slot,+(data.serviceMode==='free'||callback),paid||choice?data.totalMinor:rate?.amount??null,rate?.commission??0,promo,
    upload?await hash(upload):null,+consent,+(paid&&data.totalMinor===serviceFeeMinor),method);
  // Keep the optional mailbox outside dispatch, AI and customer payloads.
  const batch=[insert];
  if(data.email)batch.push(query(db,`INSERT OR IGNORE INTO request_emails(request_key,email)
    SELECT source_key,? FROM ops_jobs WHERE source_key=? AND changes()=1`,data.email,key));
  if(receipt)batch.push(receipt);
  if(option)batch.push(option);
  const saved=batch.length>1?(await db.batch(batch))[0]:await insert.run();
  const row=await read();
  if(saved.meta.changes&&row)await autoAssign(db,row).catch(()=>{});
  return row;
}
export async function importTransport(db,site,row,channel,archive=false){
  const key='tow:'+row.id;
  const paid=row.serviceFeeMinor!=null;
  const free=row.serviceMode==='free',deferred=row.serviceMode==='deferred';
  if(paid&&row.paymentMethod!=='paid'||row.serviceMode==='guaranteed'&&!row.paymentId||free&&(row.paymentMethod||row.price!=null)||
      deferred&&row.paymentMethod!=='later'||(free||deferred)&&row.insuranceMinor)
    bad('Taşıma ödeme bilgisi doğrulanamadı.',409);
  const total=paid||row.serviceMode?row.finalMinor:row.finalMinor??(row.price===null?null:row.price*100);
  const option=jobOption(db,key,row.serviceMode,row.baseMinor,total===null?null:total-(row.insuranceMinor||0),paid);
  const reference=row.reference||await trackingFor(db,key,archive);
  const rate=await one(db,'SELECT commission FROM ops_rates WHERE site=?',site.domain);
  const insert=query(db,`INSERT OR IGNORE INTO ops_jobs
    (source_key,ref,created,site,service,region,name,contact,phone,verified,address,lat,lon,message,amount,collected,method,channel,stage,commission,notified,appointment,callback)
    VALUES(?,?,unixepoch(?),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    key,reference,row.created,site.domain,site.serviceId,site.regionName,'Taşıma müşterisi',row.phone,mobileNumber(row.phone),1,
    row.pickup,row.pickup_lat,row.pickup_lng,'Bırakış: '+row.dropoff+' · '+row.dropoff_lat+', '+row.dropoff_lng+(row.metres?' · '+(row.metres/1000).toFixed(2)+' km':''),
    total,+(paid?total===serviceFeeMinor:row.paymentMethod==='paid'),paid?'service':free?'quote':row.paymentMethod||'',
    channelOf(channel),archive?'arsiv':'yeni',rate?.commission||0,row.notified??0,row.appointment??null,+(free&&!archive));
  const batch=[insert];
  if(paid)batch.push(feeReceipt(db,key,row.serviceFeeMinor,total,row.paymentId));
  if(option)batch.push(option);
  const saved=batch.length>1?(await db.batch(batch))[0]:await insert.run();
  if(saved.meta.changes&&!archive)await autoAssign(db,await one(db,'SELECT * FROM ops_jobs WHERE source_key=?',key));
}
export async function syncLegacy(db,sites){
  const missing=await rows(db,`SELECT r.*,coalesce(o.final_minor,c.total_minor) finalMinor,
    CASE WHEN c.mode='deferred' THEN 'later' ELSE o.method END paymentMethod,s.channel,
    c.mode serviceMode,c.appointment,c.base_minor baseMinor,i.premium_minor insuranceMinor,
    f.fee_minor serviceFeeMinor,f.payment_id paymentId,coalesce(i.premium_minor,p.premium_minor) premium_minor FROM transport_requests r
    LEFT JOIN transport_orders o ON o.request_key=r.request_key LEFT JOIN ops_order_source s ON s.request_key=r.request_key
    LEFT JOIN transport_fee_orders f ON f.request_key=r.request_key
    LEFT JOIN transport_request_choices c ON c.request_key=r.request_key
    LEFT JOIN transport_insurance i ON i.request_key=r.request_key
    LEFT JOIN transport_policy_orders p ON p.request_key=r.request_key
    WHERE (f.request_key IS NULL OR o.method='paid')
      AND (c.mode IS NOT 'guaranteed' OR f.payment_id IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM ops_jobs j WHERE j.source_key='tow:'||r.id) ORDER BY r.id DESC LIMIT 10`);
  for(const r of missing){
    const site=sites.get(r.site);
    // Insurance was introduced after migration. An insured checkout racing
    // this sync must retain the live dispatch and notification workflow.
    if(site)await importTransport(db,site,r,r.channel,!r.premium_minor&&!r.serviceFeeMinor&&!r.serviceMode);
  }
  await syncTowPartners(db);
}

// Count each job once, even if several versions of its offer were sent.
// A completed refund reduces the net deposit, not the historical conversion count.
export async function offerMetrics(db){
  const metrics=await one(db,`SELECT count(*) sent,coalesce(sum(o.converted),0) converted,
    coalesce(sum(CASE WHEN o.converted THEN f.fee_minor-f.refunded_minor ELSE 0 END),0) netMinor,
    coalesce(sum(CASE WHEN o.converted AND j.partner IS NOT NULL AND j.stage='bitti' AND j.collected
      AND f.refunded_minor=0 AND f.pending_minor=0 THEN round(j.amount*j.commission/10000.0) ELSE 0 END),0) commissionMinor
    FROM (SELECT job,max(status='paid') converted FROM ops_offers GROUP BY job) o
    JOIN ops_jobs j ON j.id=o.job LEFT JOIN ops_service_fees f ON f.source_key=j.source_key`);
  return {...metrics};
}

// Query only the private binding. The UI cannot set either refund amount.
// Never re-open a refunded deposit or collect its value again from the customer.
export async function refreshServiceFee(env,j){
  if(j.method!=='service')bad('Bu talepte kartla ödenen bir servis ücreti yok.',409);
  const db=env.METRICS_DB;
  const fee=await one(db,`SELECT f.*,tr.request_key,o.service_key offer_key,o.payment_id offer_payment
    FROM ops_service_fees f JOIN ops_jobs job ON job.source_key=f.source_key
    LEFT JOIN ops_offers o ON o.job=job.id AND o.status='paid'
    LEFT JOIN transport_requests tr ON tr.id=CAST(substr(f.source_key,5) AS INTEGER) AND 'tow:'||tr.id=f.source_key
    WHERE f.source_key=?`,j.source_key);
  // Converted quotes keep the original job's source and site. Only their
  // accepted offer has a payment key, including requests imported from towing.
  const key=fee?.offer_key??(j.source_key.startsWith('service:')?j.source_key.slice(8):fee?.request_key);
  if(!key||!fee||fee.offer_key&&(!validJobKey(key)||fee.offer_payment!==fee.payment_id))
    bad('Servis ücreti kaydı eşleşmiyor.',409);
  let status;
  try{status=await env.PAYMENTS.feeStatus({key,origin:'https://'+j.site});}
  catch{bad('Servis ücretinin iade durumu doğrulanamadı. Lütfen tekrar deneyin.',503);}
  const {paidMinor,paymentId,refundedMinor,refundPendingMinor}=status||{};
  if(paidMinor!==fee.fee_minor||!Number.isInteger(refundedMinor)||!Number.isInteger(refundPendingMinor)||
    refundedMinor<fee.refunded_minor||refundPendingMinor<0||refundedMinor+refundPendingMinor>paidMinor||
    !/^[a-f0-9]{32}$/.test(paymentId)||fee.payment_id&&fee.payment_id!==paymentId)
    bad('Ödeme kaydı eşleşmiyor. RNX Payment üzerinden kontrol edin.',409);
  const result=await one(db,`UPDATE ops_service_fees SET payment_id=?,refunded_minor=?,pending_minor=?,checked=unixepoch()
    WHERE source_key=? AND refunded_minor=? AND pending_minor=? AND (payment_id IS NULL OR payment_id=?) RETURNING *`,
    paymentId,refundedMinor,refundPendingMinor,j.source_key,fee.refunded_minor,fee.pending_minor,paymentId);
  if(!result)bad('İade kaydı değişti. Tekrar deneyin.',409);
  return result;
}

// Bounded reconciliation of recent service jobs, including closed browser sessions.
export async function syncServiceRefunds(env){
  if(!env.PAYMENTS?.feeStatus||!env.METRICS_DB)return;
  const db=env.METRICS_DB;
  const queue=await rows(db,`SELECT j.site,j.method,j.source_key FROM ops_service_fees f JOIN ops_jobs j ON j.source_key=f.source_key
    WHERE f.refunded_minor<f.fee_minor AND (f.checked IS NULL OR f.checked<unixepoch()-86400)
    AND (f.recorded>unixepoch()-7776000 OR f.pending_minor>0) ORDER BY f.checked LIMIT 6`);
  for(const j of queue){
    try{await refreshServiceFee(env,j);}
    catch{
      // Back off on outages so a single unavailable record cannot starve later checks.
      await run(db,'UPDATE ops_service_fees SET checked=unixepoch() WHERE source_key=?',j.source_key);
    }
  }
}
