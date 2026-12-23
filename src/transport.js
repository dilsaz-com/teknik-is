import {transportServices,validLocation,partnerHost} from './locations.js';
import {applyPartner} from './partners.js';
import {beyondBand,roadNetwork} from './road-network.js';
import {insuranceOffer,premiumMinor} from './transport-insurance.js';
import {policyOffer,policyTotals} from './transport-policy.js';
import {insertTransport,transportChoice,transportOrder,withServiceFee} from './transport-order.js';
import {optionalEmail} from './request-email.js';
import {trackingFor,confirmReceipt,publicReference} from './tracking.js';
import {startAssistant} from './ai-chat.js';
import {channelOf,importTransport,one,run} from './ops-data.js';
import {mailReady,sendTransportReceipt} from './leads.js';
import {verifyMobile,withMobileCookie,codeError,sendChallenge} from './transport-sms.js';

export {transportServices};
export const transportPath='/api/tasima/';
export const defaultTariff={first_km:20,first_price:1800,second_km:40,second_price:3900,revision:1};
export const tariffSql='SELECT first_km,first_price,second_km,second_price,revision FROM transport_tariff WHERE id=1';
export function priceFor(metres,t) {
  if(!Number.isFinite(metres) || metres<0)return null;
  if(metres<=t.first_km*1000)return t.first_price;
  if(metres<=t.second_km*1000)return t.second_price;
  return null;
}
export function validTariff(t) {
  return Number.isInteger(t.first_km)&&t.first_km>=1&&Number.isInteger(t.second_km)&&t.second_km>t.first_km&&t.second_km<=5000&&
    [t.first_price,t.second_price].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=10000000);
}
export async function limitedBody(request,max=5000) {
  if(!request.body || Number(request.headers.get('content-length'))>max)return null;
  const reader=request.body.getReader(), decoder=new TextDecoder();let size=0,text='';
  try{for(;;){const {done,value}=await reader.read();if(done)return text+decoder.decode();
    size+=value.byteLength;if(size>max){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}}
  finally{reader.releaseLock();}
}

const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'};
const json=(data,status=200)=>Response.json(data,{status,headers});
const error=(message,status)=>json({message},status);
const money=n=>n.toLocaleString('tr-TR')+' TL';
export async function estimate(from,to,t,env,origin) {
  const beyond=beyondBand(from,to,t.second_km);
  let metres=null;
  if(!beyond || !beyondBand(from,to,105)){
    try {metres=(await roadNetwork(env,origin)).route(from,to);}
    catch { /* Unavailable road data can still be referred to the call centre. */ }
  }
  const price=priceFor(metres,t);
  const kind=price!==null?'fixed':beyond||metres!==null?'long':'manual';
  return {metres,price,kind,revision:t.revision,limit:t.second_km};
}
function validKey(key){return typeof key==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key);}
function label(text){return typeof text==='string'&&text.trim().length>=1&&text.length<=240&&!/[\u0000-\u001f]/.test(text);}
const receiptText=row=>row.price===null?'Talebiniz alındı. Fiyat için müşteri temsilcimiz sizinle iletişime geçecek.':'Taşıma talebiniz alındı. Planlama için sizinle iletişime geçilecek.';
async function deliver(row,site,env,origin) {
  if(row.notified||!mailReady(env))return;
  const contact=await one(env.METRICS_DB,'SELECT email FROM request_emails WHERE request_key=?','tow:'+row.request_key);
  const created=new Date(row.created.replace(' ','T')+'Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'});
  const lines=['Taşıma talebi '+publicReference(row.reference),'Talep zamanı: '+created+' (Türkiye)'];
  if(row.serviceMode==='free')lines.push('Ücretsiz teklif talebi. İş emri oluşturmayın. Önce müşteriye fiyat iletin.');
  if(row.serviceMode==='deferred')lines.push('Hizmet sonunda ödeme. Online fiyat '+money(row.baseMinor/100)+', fark %20. Ön ödeme alınmadı.');
  if(row.serviceMode==='guaranteed')lines.push('Garantili hizmet talebi.');
  if(row.appointment)lines.push('Müşterinin istediği randevu: '+row.appointment.replace('T',' ')+' (Türkiye, teyit bekliyor)');
  if(row.metres===null)lines.push('Mesafe temsilci tarafından teyit edilecek.');
  else lines.push('Karayolu: '+(row.metres/1000).toLocaleString('tr-TR',{maximumFractionDigits:2})+' km');
  if(row.paymentMethod){
    const payment=row.paymentMethod==='paid'?'Kartla tahsil edildi: ':'Hizmet sonunda tahsil edilecek: ';
    if(row.insuranceMinor){
      lines.push('Taşıma ücreti: '+money((row.finalMinor-row.insuranceMinor)/100),
        'Taşıma sigortası talebi: '+money(row.insuranceMinor/100)+' (toplama dahil)',
        'Poliçe durumunu taşıma panelinden kontrol edin. https://cekici.rnxyardim.com/admin/tasima/');
    }
    if(row.serviceFeeMinor){
      lines.push('Kartla alınan servis ücreti: '+money(row.serviceFeeMinor/100)+' (toplamdan düşülür)');
      if(row.finalMinor===null)lines.push('Fiyat için geri arayın. Müşteriyle belirlenen toplamdan servis ücretini düşün.');
      else if(row.policyOrderMinor){
        const remaining=row.finalMinor-row.serviceFeeMinor;
        const totals=policyTotals(row.finalMinor,remaining,row.policyOrderMinor);
        lines.push('Taşıma bedeli: '+money(row.finalMinor/100),
          'Sigorta dahil toplam: '+money(totals.grandTotalMinor/100),
          'Toplam kalan: '+money(totals.grandRemainingMinor/100),
          'Taşıma için hizmet sonunda kalan: '+money(remaining/100));
      }else lines.push('Hizmet toplamı: '+money(row.finalMinor/100),
        'Hizmet sonunda kalan: '+money((row.finalMinor-row.serviceFeeMinor)/100));
    }else lines.push(payment+money(row.finalMinor/100));
    if(row.policyOrderMinor)lines.push('Ayrı taşıma sigortası siparişi: '+money(row.policyOrderMinor/100)+
      ' (taşıma tutarına dahil değil, poliçe tesliminde RNX tahsil eder).',
      'Taşımadan önce koşulları müşteriye sunun. https://cekici.rnxyardim.com/admin/tasima/');
  }else lines.push(row.price===null?'Fiyat için müşteri geri aranacak.':'Taşıma fiyatı: '+money(row.price));
  const req=new Request(origin+'/teklif-iste/',{method:'POST',headers:{Accept:'application/json'},
    body:new URLSearchParams({
      name:'Taşıma müşterisi',contact:row.phone,email:contact?.email||'',message:lines.join('\n'),
      pickupLabel:row.pickup,pickupCoords:JSON.stringify([row.pickup_lat,row.pickup_lng]),
      dropoffLabel:row.dropoff,dropoffCoords:JSON.stringify([row.dropoff_lat,row.dropoff_lng])
    })});
  const res=await sendTransportReceipt(req,site,env);
  if(res.ok){
    await run(env.METRICS_DB,'UPDATE transport_requests SET notified=1 WHERE id=?',row.id);
    await run(env.METRICS_DB,'UPDATE ops_jobs SET notified=1 WHERE source_key=?','tow:'+row.id);
  }
}

export async function transportApi(request,site,env) {
  const url=new URL(request.url),action=url.pathname.slice(transportPath.length);
  const leadSms=!transportServices.has(site.serviceId);
  if(leadSms&&!(action==='sms'&&site.serviceId&&env.RNX_SERVICE_FEE==='1'))return error('Sayfa bulunamadı.',404);
  if(!['fiyat','sms','talep','odeme','kart','sonra','durum','iptal','duzenle','basvuru'].includes(action))return error('Sayfa bulunamadı.',404);
  if(request.method!=='POST')return error('İstek yöntemi geçersiz.',405);
  if(!env.METRICS_DB)return error('Taşıma hizmetine şu anda telefonla ulaşabilirsiniz.',503);
  try{
    if(request.headers.get('Origin')!==url.origin)return error('Hizmetin kendi sayfasını kullanın.',403);
    if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return error('İstek biçimi geçersiz.',415);
    const limiter=['talep','basvuru'].includes(action)?env.LEAD_LIMIT:env.EVENT_LIMIT;
    if(limiter && !(await limiter.limit({key:request.headers.get('CF-Connecting-IP')||'local'})).success)
      return error('Çok sayıda istek geldi. Bir dakika sonra tekrar deneyin.',429);
    const raw=await limitedBody(request);
    if(raw===null)return error('İstek çok uzun.',413);
    let data;try{data=JSON.parse(raw);}catch{return error('Konumlar okunamadı.',400);}
    if(data?.insurance!==undefined&&(action!=='odeme'||url.protocol!=='https:'))
      return error('Sigortayı güvenli teklif ekranında seçin.',422);
    if(data?.policyOrder!==undefined&&(action!=='odeme'||url.protocol!=='https:'||data.insurance!==undefined||
      !data.policyOrder||typeof data.policyOrder.version!=='string'||Object.keys(data.policyOrder).length!==1))
      return error('Sigorta seçimini teklif ekranından yapın. Bu adımda kimlik bilgisi girmeyin.',422);
    if((action==='basvuru'||(action==='sms'&&data?.purpose==='basvuru'))&&site.domain!==partnerHost)
      return error('Başvuru sayfasını kullanın.',404);
    if(action==='basvuru')return await applyPartner(request,site,env,data);
    let email='';
    if(data?.email!==undefined){
      if(action!=='odeme'&&action!=='talep')return error('E-posta adresini talebinizi onaylarken girin.',422);
      email=optionalEmail(data.email);
      if(email===null)return error('Geçerli bir e-posta adresi yazın veya alanı boş bırakın.',422);
      delete data.email;
    }
    if(action==='sms'){
      if(leadSms&&data?.purpose!=='teklif')return error('Sayfa bulunamadı.',404);
      if(data?.purpose==='giris')return error('Giriş ekranını kullanın.',404);
      const ip=request.headers.get('CF-Connecting-IP')||'local';
      const {status,...response}=await sendChallenge(data,site,ip,env,request);
      return json(response,status);
    }
    const notify=async row=>{
      const reference=await trackingFor(env.METRICS_DB,'tow:'+row.id);
      row={...row,reference};
      await confirmReceipt(env,reference,row.phone,row.paymentMethod&&row.price!==null?'order':'callback');
      try{
        const attr=await one(env.METRICS_DB,'SELECT channel FROM ops_order_source WHERE request_key=?',row.request_key);
        await importTransport(env.METRICS_DB,site,row,attr?.channel||data.channel);
        const opt=await one(env.METRICS_DB,'SELECT question FROM ops_ai_transport WHERE request_key=?',row.request_key);
        if(opt){
          const job=await one(env.METRICS_DB,'SELECT * FROM ops_jobs WHERE source_key=?','tow:'+row.id);
          await startAssistant(env,job,opt.question);
          await run(env.METRICS_DB,'DELETE FROM ops_ai_transport WHERE request_key=?',row.request_key);
        }
      }catch{console.error('Order sync pending');}
      try{await deliver(row,site,env,url.origin);}catch{console.error('Rainix transport notification unavailable');}
      return publicReference(reference);
    };
    if(['durum','iptal','duzenle'].includes(action)||(['kart','sonra'].includes(action)&&data?.key&&Object.keys(data).length===1)){
      if(!validKey(data?.key))return error('Sipariş numarası geçersiz.',422);
      return await transportOrder(action,data,site,env,{notify,request});
    }
    if(!validLocation(data?.from)||!validLocation(data?.to)||Math.hypot(data.from[0]-data.to[0],data.from[1]-data.to[1])<.00005)
      return error('Türkiye içinde birbirinden farklı iki nokta seçin.',422);
    const db=env.METRICS_DB;
    const t=await db.prepare(tariffSql).first();
    const quote=async()=>{
      const q=await estimate(data.from,data.to,t,env,url.origin);
      if(q.kind==='fixed'&&url.protocol==='https:'){
        const plan=await policyOffer(env,site),insurance=plan?null:await insuranceOffer(env,site);
        if(plan)q.policyOrder=plan;
        else if(insurance)q.insurance=insurance;
        else if(!env.TRANSPORT_INSURANCE_CONFIG)q.insurancePreviewMinor=premiumMinor;
      }
      return withServiceFee(q,env);
    };
    if(action==='fiyat')return json(await quote());
    if(!validKey(data.key)||!label(data.pickup)||!label(data.dropoff)||typeof data.phone!=='string'||!/^\+?[\d\s().-]{7,24}$/.test(data.phone)||
      !/^\d{10,15}$/.test(data.phone.replace(/\D/g,'')))return error('Alış ve bırakış noktalarını ve ulaşılabilir telefon numaranızı kontrol edin.',422);
    const rememberQuestion=async()=>{
      if(data.assistant!==true)return;
      const question=typeof data.question==='string'&&data.question.trim()?data.question.trim().slice(0,500):
        'Araç için yol yardımı beklerken ekibe hangi bilgileri hazırlamalıyım?';
      await run(db,'DELETE FROM ops_ai_transport WHERE created<unixepoch()-86400');
      await run(db,'INSERT OR IGNORE INTO ops_ai_transport(request_key,question) VALUES(?,?)',data.key,question);
    };
    if(['odeme','kart','sonra'].includes(action)){
      const response=await transportOrder(action,data,site,env,{notify,request,rememberQuestion,quote,email});
      if(action==='odeme'&&response.ok&&data.channel)try{
        await run(db,'INSERT OR IGNORE INTO ops_order_source VALUES(?,?)',data.key,channelOf(data.channel));
      }catch{}
      return response;
    }
    if(await db.prepare('SELECT 1 FROM transport_orders WHERE request_key=?').bind(data.key).first())return error('Bu siparişin ödeme adımını kullanın.',409);
    const get=()=>db.prepare(`SELECT r.*,c.mode serviceMode,c.appointment,c.base_minor baseMinor,c.total_minor finalMinor
      FROM transport_requests r LEFT JOIN transport_request_choices c ON c.request_key=r.request_key
      WHERE r.request_key=?`).bind(data.key).first();
    let row=await get(),cookie;
    let created=false;
    if(!row){
      const q=await quote();
      if(q.serviceFeeMinor&&(!q.serviceModes?.includes(data.serviceMode)||data.serviceMode==='guaranteed'))
        return json({message:'Güncel teklif seçeneklerini kontrol edip talebinizi onaylayın.',quote:q},409);
      if(!q.serviceModes&&(data.serviceMode!==undefined||data.appointment!==undefined))
        return json({message:'Talep seçenekleri değişti. Fiyatı yeniden hesaplayın.',quote:q},409);
      if(data.revision!==q.revision||data.price!==q.price||data.kind!==q.kind)
        return json({message:'Güncel değerlendirmeyi kontrol edip talebinizi tekrar onaylayın.',quote:q},409);
      const choice=transportChoice(data,q);
      const fields=[data.key,data.from,data.to,data.pickup,data.dropoff,q.revision];
      if(choice)fields.push(choice.mode,choice.slot,choice.totalMinor);
      cookie=await verifyMobile(request,env,site,'talep',data.phone,data,fields);
      if(!cookie)return error(codeError,401);
      const price=choice?choice.totalMinor===null?null:choice.totalMinor/100:q.price;
      const insert=db.prepare('INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,kind,revision) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? FROM transport_tariff WHERE id=1 AND revision=? AND NOT EXISTS(SELECT 1 FROM transport_orders WHERE request_key=?) ON CONFLICT(request_key) DO NOTHING')
        .bind(data.key,site.domain,data.phone.trim(),data.pickup.trim(),data.dropoff.trim(),...data.from,...data.to,q.metres,price,q.kind,q.revision,q.revision,data.key);
      created=(await insertTransport(db,insert,data,email,null,null,choice)).meta.changes===1;
      row=await get();
      if(!row)return error('Tarife güncellendi. Fiyatı yeniden hesaplayın.',409);
    }
    if(row.site!==site.domain||row.phone!==data.phone.trim()||row.pickup_lat!==data.from[0]||row.pickup_lng!==data.from[1]||row.dropoff_lat!==data.to[0]||row.dropoff_lng!==data.to[1]||
       row.serviceMode==='guaranteed'||(row.serviceMode??undefined)!==data.serviceMode||
       (row.serviceMode&&(row.appointment!==(data.appointment??'')||row.revision!==data.revision||row.kind!==data.kind||
          row.pickup!==data.pickup.trim()||row.dropoff!==data.dropoff.trim()||
          (row.serviceMode==='deferred'&&(row.baseMinor/100!==data.price||row.finalMinor!==data.confirmedTotalMinor)))))
      return error('Bu numara başka bir talebe ait. Yeni talep başlatın.',409);
    if(created)await rememberQuestion().catch(()=>{});
    if(row.serviceMode==='deferred')row.paymentMethod='later';
    const reference=await notify(row);
    if(row.serviceMode)return withMobileCookie(json({
      reference,state:row.serviceMode==='deferred'?'later':'callback',finalMinor:row.finalMinor,paidMinor:0,
      summary:{serviceMode:row.serviceMode,appointment:row.appointment,baseMinor:row.baseMinor}
    }),cookie);
    return withMobileCookie(json({reference,message:receiptText(row)}),cookie);
  }catch(e){
    if(e.publicStatus)return error(e.message,e.publicStatus);
    return error('Sisteme şu anda ulaşılamıyor. Tekrar deneyin veya çağrı merkezini arayın.',503);
  }
}
