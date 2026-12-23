import {selectedPlace,transportServices} from './locations.js';
import {startAssistant,finishUpload} from './ai-chat.js';
import {confirmReceipt,publicReference} from './tracking.js';
import {saveInquiry,appointment,run,one} from './ops-data.js';
import {verifyMobile,withMobileCookie,codeError,mobileNumber,mobileHint} from './transport-sms.js';
import {locationMail} from './transport-mail.js';
import {optionalEmail} from './request-email.js';
import {countDelivery} from './counters.js';
import {googleTagHead, measurementScripts, preferenceButton, preferencePanel} from './measurement.js';
import {contactBar, escape} from './ui.js';

import {smsDialog} from './transport-form.js';
import {serviceFeeMinor,stageInquiry,inquiryPayment,syncInquiries,finalizeInquiry} from './service-inquiries.js';
import {flexible} from './service-options.js';

const formPaths = new Set(['/iletisim/', '/teklif-iste/']);
const unavailable = 'E-posta formu şu anda kullanılamıyor. Talebinizi telefon veya WhatsApp ile iletebilirsiniz.';
const emailPattern = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const maxBytes = 16384;

export const isLeadPage = path => formPaths.has(path);
export const mailReady = env => Boolean(env.RESEND_API_KEY?.trim() && emailPattern.test(env.LEAD_TO_EMAIL || '') && emailPattern.test(env.RESEND_FROM_EMAIL || env.LEAD_TO_EMAIL || ''));

const campaignSources = new Set(['google','instagram','facebook','landingpage']);

export function campaignSource(path) {
  const channel = path.slice(1, -1);
  return path.endsWith('/') && campaignSources.has(channel) ? channel : undefined;
}

const serviceChoices=`<fieldset class="service-options" data-service-fee>
  <legend>Nasıl ilerlemek istersiniz?</legend>
  <label>
    <input type="radio" name="serviceMode" value="guaranteed" required checked>
    <span><strong>Garantili hizmet</strong> <small class="service-recommend">Önerilen</small>
      <b data-online>Şimdi 1.000 TL</b>
      <span data-saving hidden></span>
      <span>Kartla yapacağınız 1.000 TL ön ödeme toplam hizmet bedelinden düşülür. Ekip ve varış saati ayrıca teyit edilir.</span>
      <span data-minimum>Hizmet bedeli en az 1.000 TL’dir. Kalan tutar teklif kesinleşince belli olur.</span>
    </span>
  </label>
  <label>
    <input type="radio" name="serviceMode" value="free">
    <span><strong>Ücretsiz teklif iste</strong>
      <b>Ön ödeme yok</b>
      <span>İhtiyacınıza en uygun uzmanı belirlemek ve fiyatı görüşmek için sizi arayacağız. Onayınız olmadan ekip gönderilmez.</span>
    </span>
  </label>
  <label>
    <input type="radio" name="serviceMode" value="deferred" disabled>
    <span><strong>İş sonunda öde</strong>
      <b data-deferred></b>
      <span>Ön ödeme yok. Online fiyata %20 eklenir.</span>
      <span data-unpriced>Bu seçenek yalnızca fiyat belli olduğunda kullanılabilir.</span>
    </span>
  </label>
  <label class="service-confirm" hidden><input type="checkbox" name="confirmedMinor" disabled><span></span></label>
  <input type="hidden" name="serviceFee" value="100000">
  <p class="use-note">Her seçenekte cep telefonu doğrulaması gerekir. Bu tarayıcıda daha önce doğruladığınız numarayı kullanabilirsiniz.</p>
  <noscript>Talep gönderebilmek için JavaScript’i etkinleştirin.</noscript>
</fieldset>`;

export function applyMailState(html, env, source) {
  if(env.RNX_SERVICE_FEE==='1'&&html.includes('data-inquiry>')){
    if(!html.includes('id="sms-code"')){
      html=html.replace('</head>','<script defer src="/rota/sms.js"></script></head>')
        .replace('</body>',smsDialog+'</body>');
    }
    html=html.replace('</head>','<script defer src="/inquiry-payment.js"></script></head>');
    if(flexible(env)){
      // A cached card-only script must never describe a free quote as paid.
      html=html.replace(/"\/(site\.js|rota\/sms\.js|inquiry-payment\.js|site\.css)"/g,'"/$1?choices=2"')
        .replace(/<details class="extras"><summary>Randevu veya indirim kodu<\/summary>([\s\S]*?id="appointment-hint".*?<\/p>)/,
          '$1<details class="extras"><summary>Kampanya veya davet kodu</summary>');
    }
    html=html.replace(/<button class="button primary" type="submit">(?:Teklif talebini gönder|Mesajı gönder)/,
      (flexible(env)?serviceChoices:`<div class="service-price" data-service-fee>
        <div><strong>Servis ücreti</strong><b>1.000 TL</b></div>
        <p>Talebinizi göndermeden önce cep telefonunuzu doğrulayın ve kredi kartıyla ödeyin. Bu ücret her iş için bir kez alınır ve toplamdan düşülür.</p>
        <p>Fiyat henüz belli olmasa da en düşük hizmet bedeli 1.000 TL’dir. Örneğin 1.800 TL’lik işte geriye 800 TL kalır.</p>
        <input type="hidden" name="serviceFee" value="100000">
        <noscript>Ödeme yapabilmek için JavaScript’i etkinleştirin.</noscript>
      </div>`)+
      '<button class="button primary" type="submit">1.000 TL ödemeye geç');
  }
  if (campaignSources.has(source)) {
    html = html.replace('<fieldset data-mail-fields>', '<fieldset data-mail-fields><input type="hidden" name="kaynak" value="'+source+'">');
  }
  if (mailReady(env)) return html.replace('<!--mail-availability-->','');
  return html.replace('<!--mail-availability-->', '<div class="notice" role="status">' + unavailable + '</div>')
    .replace('<fieldset data-mail-fields>', '<fieldset data-mail-fields disabled>');
}

function feedback(request, status, message, site, receipt,reference,aiQueued) {
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'};
  if (status === 429) headers['Retry-After'] = '60';
  if (request.headers.get('Accept')?.includes('application/json'))
    return Response.json({ok:status === 200, message, reference, aiQueued, ...(receipt ? {receipt} : {})},{status,headers});
  const path = new URL(request.url).pathname;
  const back = isLeadPage(path) ? path : '/iletisim/';
  headers['Content-Type'] = 'text/html; charset=utf-8';
  return new Response(`<!doctype html><html lang="tr"><head><meta charset="utf-8">${googleTagHead}<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Talep durumu</title><link rel="stylesheet" href="/site.css">${measurementScripts}</head><body data-page-type="form_result" data-publication="${escape(site.id ?? '')}" data-service="${escape(site.serviceId ?? '')}" data-region="${escape(site.regionId ?? '')}" data-receipt="${receipt ?? ''}"><main class="wrap inner-head"><h1>Talep durumu</h1><p>${message}</p><p><a class="text-link" href="${back}">Forma dön</a> · <a href="/">Ana sayfa</a></p>${preferenceButton}</main>${preferencePanel}${site.contact ? contactBar(site.contact) : ''}</body></html>`, {status,headers});
}

async function readFields(request) {
  if (Number(request.headers.get('content-length')) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();
  const decoder = new TextDecoder();
  let bytes = 0, body = '';
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes) { await reader.cancel(); return null; }
      body += decoder.decode(value,{stream:true});
    }
    return new URLSearchParams(body + decoder.decode());
  } finally { reader.releaseLock(); }
}

function deliveryError(data) {
  if (/domain is not verified/i.test(data?.message)) return 'unverified_domain';
  if (/api key is invalid/i.test(data?.message)) return 'invalid_api_key';
  const known = ['missing_api_key','restricted_api_key','suspended_api_key','invalid_permission',
    'rate_limit_exceeded','validation_error','invalid_idempotency_key','invalid_from_address'];
  return known.includes(data?.name) ? data.name : 'unexpected_response';
}

export function submitLead(request,site,env,send=fetch) {
  return processLead(request,site,env,send,false);
}

// Called only for a persisted transport request. The browser cannot opt out of verification.
export function sendTransportReceipt(request,site,env) {
  return processLead(request,site,env,fetch,true);
}

async function processLead(request,site,env,send,receipt) {
  const reply = (code, message) => feedback(request,code,message,site);
  const url = new URL(request.url);
  if (!isLeadPage(url.pathname)) return reply(404,'Sayfa bulunamadı.');
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return reply(403,'Formu hizmetin kendi sayfasından gönderin.');
  if(!receipt&&request.headers.has('X-RNX-Inquiry'))
    return inquiryPayment(request,site,env,publisher(env,send));
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded')
    return reply(415,'Form biçimi desteklenmiyor.');
  const form = await readFields(request);
  if (!form) return reply(413,'Mesaj çok uzun. Lütfen kısaltıp tekrar deneyin.');
  const get = name => (form.get(name) || '').trim();
  // Cached forms and transport receipts may still call the phone field "contact".
  const fee=!receipt&&env.RNX_SERVICE_FEE==='1';
  const mode=form.has('serviceMode')?get('serviceMode'):'guaranteed';
  if(!receipt&&(fee||form.has('serviceFee')||form.has('serviceMode'))&&(!fee||get('serviceFee')!==String(serviceFeeMinor)||
      form.getAll('serviceMode').length>1||form.getAll('inquiryKey').length!==1||form.getAll('serviceFee').length!==1||
      !['guaranteed','free','deferred'].includes(mode)||mode!=='guaranteed'&&!flexible(env)||
      !request.headers.get('Accept')?.includes('application/json')||!get('inquiryKey')))
    return reply(409,'Ödeme koşulları güncellendi. Sayfayı yenileyip tekrar deneyin.');
  if(fee&&mode==='deferred'&&(form.getAll('confirmedMinor').length!==1||!/^\d+$/.test(get('confirmedMinor'))))
    return reply(422,'İş sonunda ödenecek toplam tutarı onaylayın.');
  const name = get('name'), contact = get(form.has('phone')?'phone':'contact'), message = get('message'), area = get('area');
  const email=optionalEmail(form.get('email'));
  if(email===null||form.getAll('email').length>1)return reply(422,'Geçerli bir e-posta adresi girin veya bu alanı boş bırakın.');
  const digits=contact.replace(/\D/g,'');
  if(contact.length>24||!/^\+?[\d() .-]+$/.test(contact)||digits.length<7||digits.length>15||!/[1-9]/.test(digits))
    return reply(422,'Size ulaşabileceğimiz geçerli bir telefon numarası girin.');
  const quote = url.pathname === '/teklif-iste/';
  const mapped = quote && transportServices.has(site.serviceId);
  const servicePlace = !mapped && selectedPlace(form,'service');
  if (!mapped && (get('serviceCoords') || get('serviceLabel')) && !servicePlace)
    return reply(422,'Hizmet konumunu yeniden seçin veya konumu kaldırıp adresinizi yazın.');
  const pickup = mapped && selectedPlace(form,'pickup');
  const dropoff = mapped && selectedPlace(form,'dropoff');
  if (mapped && (!pickup || ((get('dropoffCoords') || get('dropoffLabel')) && !dropoff)))
    return reply(422,'Aracın konumunu telefondan veya haritadan seçin. Eklediğiniz bırakış noktasını kontrol edin.');
  const details = quote ? site.quoteFields.map((label,i)=>({label,value:get('detail'+i)})) : [];
  if (get('website') || !name || name.length > 90 || /[\r\n]/.test(name) || message.length < 10 || message.length > 2400 ||
      (!mapped && (area.length > 120 || /[\r\n\t]/.test(area) || (quote && !servicePlace && !area))) ||
      details.some(d=>d.value.length > 160))
    return reply(422,'Adınızı, mesajınızı ve istenen bölge bilgisini kontrol edin.');
  const assistant=get('ai')==='2';
  if(assistant&&!mobileNumber(contact))return reply(422,'RNX-Yardım-Agent yanıtı için cep telefonunuzu girin veya ön değerlendirme seçimini kaldırın.');
  if (!mailReady(env)) return reply(503,unavailable);
  let cookie;
  if ((mapped||fee) && !receipt) {
    if (!mobileNumber(contact)) return reply(422,mobileHint);
    const proof={smsChallenge:get('smsChallenge'),smsCode:get('smsCode')};
    const fields=[name,contact,message,pickup,dropoff,details,get('kaynak')];
    if(email)fields.push(email);
    if(fee)fields.push('service-fee',get('inquiryKey'));
    if(fee&&mode!=='guaranteed')fields.push(mode,get('confirmedMinor'));
    try {
      cookie=await verifyMobile(request,env,site,'teklif',contact,proof,fields);
      if (!cookie) return reply(401,codeError);
    } catch {
      return reply(503,'Telefon doğrulanamadı. Biraz sonra tekrar deneyin.');
    }
  }
  if (env.LEAD_LIMIT && !receipt) {
    const limit = await env.LEAD_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'local'});
    if (!limit.success) return reply(429,'Çok sayıda istek gönderildi. Bir dakika sonra tekrar deneyin.');
  }
  const kind = quote ? 'Teklif talebi' : 'İletişim mesajı';
  const context = ['Yayın: '+site.domain, 'Hizmet: '+site.serviceName, 'Bölge: '+site.regionName];
  if (campaignSources.has(get('kaynak'))) context.push('Açılış sayfası: '+get('kaynak'));
  const fields = details.filter(d=>d.value).map(d=>d.label+': '+d.value);
  let inquiry;
  if(!receipt){
    try{
      const slot=appointment(get('appointment')),urgent=get('urgent')==='1',callback=get('callback')==='1';
      const promo=get('promo').toUpperCase(),quantity=Number(get('quantity')||1);
      if(!/^[A-Z0-9_-]{0,24}$/.test(promo)||!Number.isInteger(quantity)||quantity<1||quantity>1000)return reply(422,'Kampanya kodunu veya miktarı kontrol edin.');
      if(dropoff)fields.push('Bırakış: '+dropoff.label+' · '+dropoff.lat+', '+dropoff.lon);
      if(urgent)fields.push('Öncelik: Acil');
      if(callback)fields.push('Telefonla aranmak istiyor.');
      if(slot)fields.push('Randevu tercihi: '+slot.replace('T',' '));
      if(promo)fields.push('Kampanya kodu: '+promo);
      if(quote&&get('quantity'))fields.push('Miktar: '+quantity);
      const upload=/^[a-f0-9]{32}$/.test(get('upload'))?get('upload'):'';
      inquiry={name,contact,...(email?{email}:{}),area:mapped?'':area,location:pickup||servicePlace,
        message:[...fields,message].join('\n'),verified:mapped||fee,slot,urgent,callback,promo,quantity:quote?quantity:null,upload,
        channel:get('kaynak'),consent:assistant?2:!!upload&&get('ai')==='1'};
    }catch(e){
      if(e.publicStatus)return reply(e.publicStatus,e.message);
      return reply(503,'Talep kaydedilemedi. Lütfen tekrar deneyin.');
    }
  }
  const data={inquiry,kind,context,name,contact,email,message,fields,area,servicePlace,pickup,dropoff,
    mapped,assistant,photo:!!inquiry?.upload&&get('aiPhoto')==='1'};
  if(fee)return stageInquiry(request,site,env,get('inquiryKey'),data,cookie,mode,get('confirmedMinor'),publisher(env,send));
  return publishLead(request,site,env,send,data,cookie);
}

// All three flows publish the original verified draft, including on retries.
function publisher(env,send){
  return (site,path,data,order)=>publishLead(new Request('https://'+site.domain+path),site,env,send,data,null,order);
}
export function syncServiceInquiries(env,_routes,send=fetch){
  return syncInquiries(env,publisher(env,send));
}
export function finalizePaidService(env,site,key,send=fetch){
  return finalizeInquiry(env,site,key,publisher(env,send));
}

const money=minor=>(minor/100).toLocaleString('tr-TR')+' TL';
async function publishLead(request,site,env,send,data,cookie,order){
  const {inquiry,kind,context,name,contact,email,message,fields,area,servicePlace,pickup,dropoff,mapped,assistant,photo}=data;
  const url=new URL(request.url);
  const keyOfOrder=order?.serviceKey||order?.choiceKey;
  const free=order?.serviceMode==='free',deferred=order?.serviceMode==='deferred';
  const summary=free?'Ücretsiz teklif talebiniz alındı. Ödeme alınmadı. İhtiyacınıza en uygun uzmanı belirlemek ve fiyatı görüşmek için sizi arayacağız.':
    deferred?'Talebiniz alındı. İş sonunda ödenecek toplam '+money(order.totalMinor)+'.':
    '1.000 TL servis ücretiniz ödendi. Talebiniz alındı.';
  let job,reference,aiQueued;
  const reply=(code,message,receipt,ref)=>{
    if(!order)return feedback(request,code,message,site,receipt,ref,aiQueued);
    if(code!==200||!job||!ref)throw Error('Verified inquiry not saved');
    return {job,response:{ok:true,summary,message:summary+' Takip no: '+ref,
      reference:ref,aiQueued,receipt}};
  };
  if(inquiry){
    try{
      job=await saveInquiry(env,site,order?{...inquiry,...order,upload:''}:inquiry);
      if(site.serviceId&&env.METRICS_DB&&!job)throw Error('Missing receipt');
      if(job){
        let file;
        if(order){
          if(inquiry.upload){
            const owner='j'+job.id;
            await run(env.METRICS_DB,'UPDATE ops_files SET owner=? WHERE owner=?',owner,'s'+keyOfOrder);
            file=await one(env.METRICS_DB,'SELECT mime,SUM(length(bytes)) size FROM ops_files WHERE owner=? GROUP BY mime',owner);
          }
          if(free)fields.push('Ücretsiz teklif talebi · Ön ödeme yok. Uygun uzmanı ve fiyatı görüşmek için müşteriyi arayın.');
          else if(deferred)fields.push('İş sonunda ödenecek toplam: '+money(order.totalMinor)+' (online fiyat '+money(order.baseMinor)+' + %20). Ön ödeme yok.');
          else{
            fields.push('Kredi kartıyla alınan servis ücreti: 1.000 TL');
            if(order.totalMinor!==null)fields.push('Tahmini kalan tutar: '+money(order.totalMinor-serviceFeeMinor));
          }
        }
        await confirmReceipt(env,job.ref,job.phone,inquiry.callback?'callback':'request');
        if(assistant){
          aiQueued=await startAssistant(env,job,message,photo&&(!order||!!file))
            .catch(()=>{console.error('RNX request assessment unavailable');return false;});
          if(file&&aiQueued&&photo)await finishUpload(env,job.id,file.mime,file.size)
            .catch(()=>console.error('RNX attachment assessment unavailable'));
        }
        reference=publicReference(job.ref);
        context.push('Takip no: '+reference);
        if(job.amount&&!deferred&&!free)fields.push('Tahmini ücret: '+money(job.amount));
      }
    }catch(e){
      if(order)throw e;
      if(e.publicStatus)return reply(e.publicStatus,e.message);
      console.error('Operations inbox unavailable');
      return reply(503,'Talep kaydedilemedi. Lütfen tekrar deneyin.');
    }
  }
  if (!mapped && area) fields.unshift((servicePlace ? 'Adres tarifi: ' : 'Talep bölgesi: ')+area);
  const content = mapped || servicePlace
    ? await locationMail({kind,context,name,contact,email,pickup,dropoff,servicePlace,details:fields,message},env,url.origin)
    : {text:[kind,...context,'','Ad: '+name,'Telefon: '+contact,...(email?['E-posta: '+email]:[]),...fields,'',message].join('\n')};
  const payload = {from:env.RESEND_FROM_EMAIL || env.LEAD_TO_EMAIL, to:[env.LEAD_TO_EMAIL],
    subject:kind+' · '+site.serviceName+' · '+site.regionName, ...content};
  if (email) payload.reply_to = email;
  const body = JSON.stringify(payload);
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(order?'service-fee:'+keyOfOrder:body));
  const key = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  try {
    // This Workers compatibility date supports manual redirects. Never forward the API key.
    const result = await send('https://api.resend.com/emails', {method:'POST',redirect:'manual',
      headers:{
        Authorization:'Bearer ' + env.RESEND_API_KEY.trim(),
        'User-Agent':'Rainix/1.0',
        'Content-Type':'application/json',
        'Idempotency-Key':'teknik-is/' + key
      },
      body,signal:AbortSignal.timeout(12000)});
    const data = await result.json().catch(() => null);
    if (result.ok && data?.id) {
      // The provider returns the same message ID for a retried delivery.
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('rainix-lead:' + data.id));
      const receipt = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      try { await countDelivery(env.METRICS_DB,site.domain,url.pathname,receipt); }
      catch { console.error('Rainix delivery counter unavailable'); }
      if(job)try{await run(env.METRICS_DB,'UPDATE ops_jobs SET notified=1 WHERE id=?',job.id);}catch{}
      return withMobileCookie(reply(200,'Talebiniz alındı. Paylaştığınız iletişim bilgisi üzerinden size dönüş yapılabilir.'+(reference?' Takip no: '+reference:''),receipt,reference),cookie);
    }
    // Keep the provider's raw response and visitor data out of the logs.
    console.error('Resend delivery failed', {status:result.status, reason:deliveryError(data)});
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'timeout' : 'request_failed';
    console.error('Resend delivery failed', {reason});
  }
  if(job)return withMobileCookie(reply(200,'Talebiniz kaydedildi. Takip no: '+reference,undefined,reference),cookie);
  return reply(502,'Gönderim onayı alınamadı. Tekrar deneyebilir veya telefon ve WhatsApp ile ulaşabilirsiniz.');
}
