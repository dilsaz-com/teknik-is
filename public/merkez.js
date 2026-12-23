(()=>{
'use strict';
const ticketView=document.body.dataset.ticket==='true';
function takeOfferSecret(){
  if(!location.hash)return null;
  const secret=location.hash.slice(1);
  // Never fall through to a previous link's cookie if this fragment was
  // invalid, already used, or the tab refreshed before the exchange finished.
  try{history.replaceState({offerBlocked:true},'',location.pathname);}
  catch{return '';}
  return /^[a-f0-9]{48}$/.test(secret)?secret:'';
}
let offerSecret=ticketView?takeOfferSecret():null;
const $=s=>document.querySelector(s),screen=$('#screen'),note=$('#notice'),tabs=$('#tabs'),admin=document.body.dataset.admin==='true';
const profiles=document.body.dataset.profiles==='true';
const team=location.pathname==='/is-ortagi/',mine=!team&&!admin;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v==null?'Görüşülecek':(v/100).toLocaleString('tr-TR',{style:'currency',currency:'TRY'});
const insuranceLine=j=>j.insuranceMinor>0?`<p>Taşıma sigortası talebi · ${money(j.insuranceMinor)} (toplama dahil)
  ${j.insuranceIssuedAt?'<br>Poliçe düzenlendi · '+time(j.insuranceIssuedAt):''}</p>`:'';
function feeReview(j){return !!(j.feePendingMinor||j.feeRefundedMinor);}
const activeOffer=j=>['offered','checkout'].includes(j.offer?.status);
const offerLabel={offered:'Müşteri onayı bekleniyor',checkout:'Ödeme aşamasında',paid:'Servis ücreti ödendi',
  declined:'Müşteri reddetti',withdrawn:'Teklif geri çekildi',cancelled:'Ödeme iptal edildi'};
function offerSms(state){
  if(state===null)return 'Bu eski teklif için SMS kaydı yok. Otomatik gönderim yapılmayacak.';
  return ({
    accepted:'SMS sağlayıcısı mesajı kabul etti. Telefona teslimi doğrulanmadı.',
    sending:'SMS sağlayıcısına iletiliyor.',
    pending:'Teklif SMS’i gönderim kuyruğunda.',
    failed:'Teklif SMS’i gönderilemedi.',
    unknown:'Teklif SMS’inin gönderim sonucu doğrulanamadı.',
    unavailable:'SMS hizmeti kullanılamadığı için mesaj gönderilemedi.',
    skipped:'Bu teklif için SMS gönderimi atlandı.'
  })[state]||'Teklif SMS’inin durumu henüz bilinmiyor.';
}
function offerVisibility(o){
  return o.firstViewed?'<span class="offer-seen recorded">Görüntülendi</span>':
    '<span class="offer-seen">Görüntüleme kaydı yok</span>';
}
function offerActivity(j,allowed){
  const o=j.offer;
  const canResend=allowed&&activeOffer(j)&&/^905\d{9}$/.test(j.phone)&&!j.serviceFeeMinor&&
    !['pending','sending'].includes(o.smsState);
  return `<div class="offer-activity">
    <div class="row">${offerVisibility(o)}${btn('offer-refresh','Durumu yenile',j.id,'light')}</div>
    <dl>
      ${o.firstViewed?`<div><dt>İlk görüntüleme</dt><dd>${time(o.firstViewed)}</dd></div>
      <div><dt>Son görüntüleme</dt><dd>${time(o.lastViewed||o.firstViewed)}</dd></div>`:''}
      ${o.accepted?'<div><dt>Teklif onayı</dt><dd>'+time(o.accepted)+'</dd></div>':''}
      ${o.smsAttempted?'<div><dt>Son SMS denemesi</dt><dd>'+time(o.smsAttempted)+'</dd></div>':''}
      ${o.resendCount?'<div><dt>Yeniden gönderim</dt><dd>'+Number(o.resendCount)+'</dd></div>':''}
    </dl>
    <p role="status" tabindex="-1" data-offer-sms><strong>Teklif SMS’i</strong> · ${escape(offerSms(o.smsState))}</p>
    ${canResend?`<button type="button" data-act="offer-resend" data-id="${o.id}" data-count="${o.resendCount??0}">SMS bağlantısını yeniden gönder</button>`:''}
  </div>`;
}
function resendCountdown(attempted){
  const b=$('[data-act=offer-resend]');
  if(!b||!attempted)return;
  const label=b.textContent,until=Math.min(now(),attempted)+60;
  function tick(){
    if(!b.isConnected)return;
    const left=Math.ceil(until-now());
    b.disabled=left>0;
    b.textContent=b.disabled?label+' ('+left+' sn)':label;
    if(b.disabled)setTimeout(tick,1000);
  }
  tick();
}
function feeLine(j,controls=false){
  if(activeOffer(j))return admin&&!controls?
    `<div class="service-fee quote-only"><div class="row"><strong>Fiyat teklifi</strong>${offerVisibility(j.offer)}<span>${offerLabel[j.offer.status]}</span></div>
      <p>${escape(offerSms(j.offer.smsState))}</p></div>`:'';
  if(j.serviceMode==='free'||j.serviceMode==='deferred'){
    const free=j.serviceMode==='free';
    const status=j.stage==='iptal'?'Talep iptal edildi.':j.collected?'Tutarın tamamı ödendi.':
      j.amount!=null?'İş sonunda ödenecek tutar '+money(j.remainingMinor):
      'Ön ödeme yok. Hizmet bedeli ve randevu ayrıca görüşülür. Ekip ataması yapılmadı.';
    return `<div class="service-fee ${free?'quote-only':'deferred'}">
      <strong>${free?(j.amount==null?'Ücretsiz teklif talebi':'Teklif sonrası anlaşılan hizmet'):'İş sonunda ödeme'}</strong>
      ${free?'':`<div class="row"><span>Online fiyat</span><b>${money(j.baseMinor)}</b></div>
        <div class="row"><span>İş sonunda ödeme farkı (%20)</span><b>+${money(j.amount-j.baseMinor)}</b></div>`}
      <p>${status}</p></div>`;
  }
  if(!j.serviceFeeMinor)return '';
  const separate=j.grandTotalMinor!=null;
  const refunded=j.feeRefundedMinor===j.serviceFeeMinor;
  const remaining=feeReview(j)?(refunded?'Servis ücreti tamamen iade edildi.':
    j.feePendingMinor?'İade inceleniyor. Yeni ödeme yapmayın.':'Kısmi iade yapıldı. Kalan tutar için RNX Yardım ile görüşün.')
    :j.collected?(separate?'Taşıma bedeli ödendi.':'Tutarın tamamı ödendi.')
    :j.remainingMinor===null?'Hizmet bedeli kesinleşince servis ücreti toplamdan düşülür.':'';
  const refundUrl='https://payment.rnxyardim.com/admin/refunds'+(j.feePaymentId?'?source=pos&amp;id='+encodeURIComponent(j.feePaymentId):'');
  return `<div class="service-fee">
    ${j.serviceMode==='guaranteed'?'<strong>Garantili hizmet</strong>':''}
    ${separate?`<div class="row"><span>Taşıma bedeli</span><b>${money(j.amount)}</b></div>
      <div class="row"><span>Taşıma sigortası</span><b>${money(j.policyMinor)}</b></div>
      ${controls?'<div class="row"><strong>Sigorta dahil toplam</strong><strong>'+money(j.grandTotalMinor)+'</strong></div>':''}`:''}
    <div class="row"><span>Kartla ödenen servis ücreti</span><b>${money(j.serviceFeeMinor)}</b></div>
    ${j.feeRefundedMinor?'<div class="row"><span>İade edilen</span><b>'+money(j.feeRefundedMinor)+'</b></div>':''}
    ${j.feePendingMinor?'<div class="row"><span>İade bekliyor</span><b>'+money(j.feePendingMinor)+'</b></div>':''}
    ${remaining?'<p>'+remaining+'</p>':`<div class="row"><strong>${separate?'Taşıma için kalan':'Kalan tutar'}</strong><strong>${money(j.remainingMinor)}</strong></div>`}
    ${j.grandRemainingMinor!=null?`<div class="row"><span>Poliçe tesliminde RNX’e ödenecek</span><b>${money(j.policyCollectedAt?0:j.policyMinor)}</b></div>
      <div class="row"><strong>Toplam kalan</strong><strong>${money(j.grandRemainingMinor)}</strong></div>`:''}
    ${controls&&admin?`<div class="row"><a href="${refundUrl}" target="_blank" rel="noreferrer">RNX Payment · İade ↗</a>
      ${btn('check-fee','İade durumunu yenile',j.id,'light')}</div>`:''}
  </div>`;
}
function policyUrl(value){
  try{
    const url=new URL(value);
    if(url.protocol==='https:'&&!url.username&&!url.password)return escape(url.href);
  }catch{}
  return '';
}
function policyLine(j){
  if(!j.policyMinor||team||(!admin&&!j.verified))return '';
  const closed=['iptal','arsiv'].includes(j.stage),done=['bitti','teyit'].includes(j.stage);
  const ended=closed||j.policyCancelledAt;
  const status=closed&&j.policyIssuedAt
    ? (admin?'Taşıma iptal edildi. Poliçeyi ve olası iadeyi kontrol edin.':'Taşıma iptal edildi. Poliçeniz için RNX ile görüşün.')
    : ended?'Sigorta talebi iptal edildi.'
    : j.policyCollectedAt?'RNX primi tahsil etti · '+time(j.policyCollectedAt)
    : j.policyIssuedAt?'Poliçe teslim edildi · '+time(j.policyIssuedAt)
    : done?'Taşıma tamamlandı. Poliçe için RNX ile görüşün.'
    : j.policyAcceptedAt?'Koşullar kabul edildi. Poliçe bekleniyor.'
    : j.policyReady?'Poliçe koşulları müşteri onayını bekliyor.':'RNX sigorta siparişi alındı. Poliçe koşulları bekleniyor.';
  const price=(j.policyMinor/100).toLocaleString('tr-TR')+' TL';
  const separate=ended||j.policyCollectedAt?'Taşıma bedelinden ayrıdır.':'Poliçe tesliminde RNX’e ayrıca ödenir. Çekiciye sigorta ücreti ödemeyin.';
  let controls='';
  if(admin){
    controls='<a href="https://cekici.rnxyardim.com/admin/tasima/" target="_blank" rel="noopener noreferrer">Poliçe işlemlerini aç ↗</a>';
  }else if(!ended){
    const terms=policyUrl(j.policyTermsUrl),privacy=policyUrl(j.policyPrivacyUrl);
    const pending=!j.policyIssuedAt&&!j.policyCollectedAt;
    if(j.policyVersion&&j.policyProvider&&j.policyDetails&&terms&&privacy){
      controls=`<p><b>${escape(j.policyProvider)}</b></p><p class="copy">${escape(j.policyDetails)}</p>
        <p><a href="${terms}" target="_blank" rel="noopener noreferrer">Poliçe koşulları ↗</a> ·
        <a href="${privacy}" target="_blank" rel="noopener noreferrer">Aydınlatma metni ↗</a></p>`;
      if(pending&&!j.policyAcceptedAt&&!done){
        controls+=`<form data-form="policy-purchase" method="post" data-id="${j.id}" autocomplete="off">
          <label>Araç sahibinin T.C. kimlik numarası
            <input data-owner-id inputmode="numeric" maxlength="11" pattern="[1-9][0-9]{10}" required
              placeholder="11 haneli kimlik numarası" autocomplete="off" data-private data-hj-suppress data-clarity-mask="true"></label>
          <label class="tick"><input type="checkbox" name="confirmed" required>
            Poliçe koşullarını okudum, kabul ediyorum. Primi poliçe tesliminde RNX’e ödeyeceğim.</label>
          <button type="submit">Sigortayı satın al · ${price}</button>
        </form>`;
      }
    }
    if(pending)controls+=btn('policy-cancel','Sigorta talebini iptal et',j.id,'link');
  }
  return `<section class="policy"><div class="row"><b>Taşıma sigortası</b><b>${price}</b></div>
    <p>${status}</p><p>${separate}</p>${controls}</section>`;
}
function share(j){
  if(j.amount==null)return null;
  const service=j.amount-(j.insuranceMinor||0);
  return service-Math.round(service*j.commission/10000);
}
const time=v=>new Date(v*1000).toLocaleString('tr-TR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Istanbul'});
const now=()=>Date.now()/1000;
const state={yeni:'Yeni',arandi:'Arandı',plan:'Planlandı',teklif:'Ekibe iletildi',kabul:'Ekip kabul etti',yolda:'Yolda',sahada:'Hizmet yerinde',teyit:'Tamamlama onayı',bitti:'Tamamlandı',iptal:'İptal',arsiv:'Arşiv',onay:'Onaylı',bekle:'İncelemede',ret:'Reddedildi'};
const channels={direct:'Doğrudan',google:'Google',instagram:'Instagram',facebook:'Facebook',landingpage:'Tanıtım'};
const smsLabel=v=>({pending:'SMS bekliyor',sending:'SMS iletiliyor',accepted:'SMS sağlayıcı tarafından kabul edildi',
  failed:'SMS gönderilemedi',unknown:'SMS sonucu belirsiz',limited:'SMS gönderim sınırı doldu',no_mobile:'Cep telefonu yok',
  unavailable:'SMS bağlantısı kullanılamıyor',legacy:'Eski kayıt · SMS gönderilmedi'})[v]||'';
const stage=k=>`<span class="status ${k}">${state[k]||'—'}</span>`;
const btn=(key,label,id='',cls='')=>`<button type="button" class="${cls}" data-act="${key}" data-id="${escape(id)}">${escape(label)}</button>`;
const options=(data,id)=>Object.entries(data).map(([k,v])=>`<option value="${escape(k)}" ${k===String(id)?'selected':''}>${escape(v)}</option>`).join('');
const input=(label,key,val='',attrs='')=>`<label>${label}<input name="${key}" value="${escape(val)}" ${attrs}></label>`;
const check=(label,key,on=false)=>`<label class="tick"><input name="${key}" type="checkbox" ${on?'checked':''}>${label}</label>`;
const link=(lat,lon,title='Haritada aç')=>lat==null?'':`<a href="https://www.google.com/maps/search/?api=1&query=${Number(lat)}%2C${Number(lon)}" target="_blank" rel="noreferrer">${title} ↗</a>`;
const file=id=>`<a href="/dosya?id=${id}">Dosyayı indir ↓</a>`;
const empty=text=>`<div class="empty">${text}</div>`;
const strip=items=>`<div class="kpis">${Object.entries(items).map(([k,v])=>`<div><span>${k}</span><b>${escape(v)}</b></div>`).join('')}</div>`;
const customerTab=()=>location.hash==='#kartlarim'?'Kartlarım':'Taleplerim';
let data={},tab=admin?'Genel bakış':team?'İşlerim':customerTab(),watch=null,poll,busy=false,map,seen,month=new Date(Date.now()+10800000).toISOString().slice(0,7),before,filter='',search='';
const call=async(key,payload={},file,extra={})=>{
  const r=await fetch('/api/merkez/'+key,{method:'POST',body:file||JSON.stringify(payload),headers:file?extra:{'Content-Type':'application/json'},
    ...(ticketView||key==='start-saved-card'?{redirect:'error',cache:'no-store',referrerPolicy:'strict-origin'}:{})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(Error(d.message||'İşlem tamamlanamadı.'),{status:r.status,retryAfter:d.retryAfter,expired:d.expired,pending:d.pending});
  return d;
};
const service=id=>data.sites?.find(s=>s.service===id)?.name||id;
const title=j=>`<div class="row"><strong>${escape(j.ref)} · ${escape(service(j.service))}</strong>${stage(j.stage)}</div>
 <p>${escape(j.region)} · ${time(j.created)} ${j.urgent?'<b class="hot">Acil</b>':''} ${j.callback?'· Geri arama':''}</p>
 ${j.appointment?'<p>Randevu tercihi · '+escape(j.appointment.replace('T',' '))+'</p>':''}`;
function inform(msg){note.textContent=msg;if(msg)note.scrollIntoView({block:'nearest'});}
const loginKey='rnx.pending.v1';
let clock,forgetTimer;
function keepTicket(value,seconds){
  clearTimeout(forgetTimer);
  try{
    if(value){
      sessionStorage.setItem(loginKey,value);
      forgetTimer=setTimeout(()=>keepTicket(null),seconds*1000);
    }else sessionStorage.removeItem(loginKey);
  }catch{}
}
function readTicket(){try{return sessionStorage.getItem(loginKey)||undefined;}catch{return undefined;}}
function login(pending){
  mediaReader?.abort();
  $('#members')?.close();
  $('#offer-payment')?.close('login');
  clearInterval(clock);clearInterval(poll);tabs.innerHTML='';$('#tools').innerHTML='';inform('');
  const ref=selectedOfferRef();
  screen.innerHTML=`<section class="box login"><h2>${ref?'Fiyat teklifinizi görüntüleyin':'Telefonunuzla giriş yapın'}</h2>
   ${ref?'<p><strong>'+ref+'</strong> numaralı talebin güncel teklifini incelemek için giriş yapın.</p>':''}
   <p id="login-lead">${team?'İş ortağı hesabınız için cep telefonu numaranızı girin.':'Talep verirken kullandığınız cep telefonu numarasını girin.'}</p>
   <form id="login">${input('Cep telefonu','phone','','type="tel" autocomplete="tel" placeholder="05xx xxx xx xx" required maxlength="24"')}
   <div hidden id="otp">${input('SMS giriş kodu','code','','inputmode="numeric" autocomplete="one-time-code" placeholder="6 haneli kod" pattern="[0-9]{6}" maxlength="6" disabled')}
    <p id="otp-help">“Hesabınıza giriş” yazan SMS’teki kodu girin. ${ref?'Teklif bağlantınız giriş yaptıktan sonra açılır.':'Takip numarasını girişten sonra kullanabilirsiniz.'}</p>
    <p id="validity"></p></div>
   <p id="login-error" role="alert"></p><button type="submit" id="access">Giriş kodu gönder</button>
   <div class="login-actions" hidden>${btn('resend','Tekrar gönder','','link')}${btn('changePhone','Numarayı değiştir','','link')}</div>
   </form><p class="session-hint">Hesap oturumu 8 saat açıktır. ${profiles?'Hizmet talebi verirken bu tarayıcıdaki numaranızı bir yıl hatırlarız. ':''}Ortak cihazda işiniz bitince çıkış yapın.</p></section>`;
  const f=$('#login');
  if(pending){f.elements.phone.value=pending.phone;showCode(f,pending,false);}
  else keepTicket(null);
}
function tickLogin(f){
  if(!f.isConnected){clearInterval(clock);return;}
  const seconds=key=>Math.max(0,Math.ceil((Number(f.dataset[key]||0)-Date.now())/1000));
  const format=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  const retry=seconds('retry'),left=seconds('expires'),locked=seconds('locked');
  const active=!!f.dataset.challenge,submit=$('#access'),resend=$('[data-act=resend]');
  resend.disabled=retry>0;resend.textContent=retry?'Tekrar gönder ('+format(retry)+')':'Tekrar gönder';
  if(active){
    $('#validity').textContent=left?'Kodun kalan süresi · '+format(left):'Yeni bir giriş kodu isteyin.';
    f.elements.code.disabled=!left;
    submit.disabled=!left||locked>0;
    submit.textContent=locked?'Tekrar deneyin ('+format(locked)+')':'Giriş yap';
    if(!left){keepTicket(null);submit.hidden=true;}
  }else{
    submit.disabled=retry>0;
    submit.textContent=retry?'Yeni kod ('+format(retry)+')':'Giriş kodu gönder';
  }
  if(!retry&&!left&&!locked)clearInterval(clock);
}
function startClock(f){
  clearInterval(clock);clock=setInterval(()=>tickLogin(f),500);tickLogin(f);
}
function showCode(f,r,focus=true){
  f.dataset.challenge=r.challenge;
  f.dataset.expires=Date.now()+(r.expiresIn||300)*1000;
  f.dataset.retry=Date.now()+(r.retryAfter||0)*1000;
  delete f.dataset.locked;
  const ticket=r.ticket||readTicket();
  if(ticket)keepTicket(ticket,r.expiresIn||300);
  $('#login-lead').textContent=r.resumed?'Son gönderilen giriş kodunuz hâlâ geçerli.':'Telefonunuza bir giriş kodu gönderdik.';
  $('#login-error').textContent='';
  f.elements.phone.readOnly=true;$('#otp').hidden=false;$('.login-actions').hidden=false;
  $('#access').hidden=false;
  f.elements.code.value='';f.elements.code.required=true;
  startClock(f);
  if(focus)f.elements.code.focus();
}
async function submitLogin(f,resend=false){
  const sending=resend||!f.dataset.challenge;
  const phone=f.elements.phone.value;
  $('#login-error').textContent='';
  f.elements.phone.readOnly=true;
  try{
    if(sending){
      const button=resend?$('[data-act=resend]'):$('#access');
      button.disabled=true;button.textContent='Gönderiliyor…';
      const r=await call('sms',{phone});
      return showCode(f,r);
    }
    $('#access').disabled=true;$('#access').textContent='Kontrol ediliyor…';
    await call('login',{phone,smsChallenge:f.dataset.challenge,smsCode:f.elements.code.value});
  }catch(e){
    const code=f.elements.code;
    if(!f.dataset.challenge)f.elements.phone.readOnly=false;
    if(e.retryAfter)f.dataset[sending?'retry':'locked']=Date.now()+e.retryAfter*1000;
    if(e.expired)f.dataset.expires=0;
    $('#login-error').textContent=e instanceof TypeError?'Bağlantıyı kontrol edip tekrar deneyin.':e.message;
    startClock(f);
    if(!sending&&!code.disabled){code.focus();code.select();}
    return;
  }
  clearInterval(clock);keepTicket(null);
  if(selectedOfferRef())tab='Taleplerim';
  return load();
}
function menu(){
  const names=admin?['Genel bakış','Talepler','Harita','Ekipler','Finans','Tarifeler','Reklam ve SEO']:team?['İşlerim','Profilim','Yeni başvuru']:['Taleplerim',...(profiles?['Hesabım']:[]),'Kartlarım','Arkadaşını davet et'];
  tabs.classList.toggle('customer-tabs',mine&&profiles);
  tabs.innerHTML=names.map(n=>btn('tab',n,n,n===tab?'active':'')).join('');
  $('#tools').innerHTML=btn('reload','Yenile')+(team?btn('notify','Bildirimler'):'')+(admin?'<a href="https://cekici.rnxyardim.com/admin/">Sayaçlar ↗</a>':btn('logout','Çıkış'));
}
async function plot(points){
  if(!$('#map'))return;
  if(!window.L){
    const css=document.createElement('link');css.rel='stylesheet';css.href='/rota/vendor/leaflet.css';document.head.append(css);
    await new Promise((yes,no)=>{const s=document.createElement('script');s.src='/rota/vendor/leaflet.js';s.onload=yes;s.onerror=no;document.head.append(s);});
  }
  if(!$('#map'))return;
  map=L.map('map').setView([36.95,35.15],9);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
  for(const [lat,lon,name,color,radius=9] of points){
    const marker=L.circleMarker([lat,lon],{radius,color:'#fff',fillColor:color,fillOpacity:1,weight:2}).addTo(map);
    marker.bindPopup(escape(name));
  }
  if(points.length)map.fitBounds(points.map(v=>v.slice(0,2)),{padding:[36,36],maxZoom:16});
}
function table(jobs){
  return jobs.length?jobs.map(j=>`<article class="job">${title(j)}<div class="row"><span>${escape(j.name)} · ${escape(j.contact)}</span>
    <b>${j.grandTotalMinor!=null?'Sigorta dahil toplam · ':''}${money(activeOffer(j)?j.offer.totalMinor:j.grandTotalMinor??j.amount)}</b>${btn('detail','İncele →',j.id)}</div>
    ${j.offer&&!activeOffer(j)?`<div class="row offer-history"><span>${escape(offerLabel[j.offer.status])}</span>${offerVisibility(j.offer)}</div>`:''}
    ${feeLine(j)}${insuranceLine(j)}${policyLine(j)}</article>`).join(''):empty('Bu görünümde talep bulunmuyor.');
}
function offerMetrics(m){
  if(!m)return '';
  const rate=m.sent?(m.converted/m.sent).toLocaleString('tr-TR',{style:'percent',maximumFractionDigits:1}):'—';
  return `<section class="box offer-metrics"><h3>Fiyat teklifleri</h3>
    <dl><div><dt>Teklif iletilen talep</dt><dd>${Number(m.sent)}</dd></div>
    <div><dt>Ödeme alınan</dt><dd>${Number(m.converted)}</dd></div>
    <div><dt>Dönüşüm oranı</dt><dd>${rate}</dd></div>
    <div><dt>Net tahsilat</dt><dd>${money(m.netMinor||0)}</dd></div>
    ${m.commissionMinor!=null?'<div><dt>Tamamlanan işlerden brüt komisyon</dt><dd>'+money(m.commissionMinor)+'</dd></div>':''}</dl>
    <p>Her talep bir kez sayılır. Net tahsilat, iadeler düşüldükten sonra kalan servis ücretidir.
    Brüt komisyon, ekip atanan, tahsilatı tamamlanan ve iadesi olmayan işler için giderler düşülmeden hesaplanır.</p></section>`;
}
function offerContact(j){
  const ref=/^RNX-[1-9]\d{5}$/.test(j.ref)?j.ref:'';
  const url='https://rnxyardim.com/taleplerim/'+(ref?'#teklif-'+ref:'');
  const whatsapp=activeOffer(j)&&j.verified&&/^905\d{9}$/.test(j.phone)?
    '<a href="https://wa.me/'+j.phone+'?text='+encodeURIComponent('RNX Yardım · '+(ref?ref+' numaralı talebiniz için ':'')+'fiyat teklifiniz hazır. Teklifi incelemek için talepte kullandığınız telefonla giriş yapın.\n'+url)+'" target="_blank" rel="noreferrer noopener">WhatsApp taslağı ↗</a>':'';
  return `<div class="offer-copy"><input id="offer-url" aria-label="Taleplerim bağlantısı" value="${url}" readonly>
    ${btn('offer-copy','Kopyala','','light')}${whatsapp}</div><span role="status" id="copy-status"></span>`;
}
function offerSummary(o){
  return `<div class="offer-summary">
    <div class="row"><strong>Hizmet toplamı</strong><b>${money(o.totalMinor)}</b></div>
    <div class="row"><span>Şimdi kartla</span><strong>${money(o.feeMinor)}</strong></div>
    <div class="row"><span>Ödeme sonrası kalan</span><strong>${money(o.remainingMinor)}</strong></div>
  </div>`;
}
const offerNote=o=>o.note?`<p class="offer-note">${escape(o.note)}</p>`:'';
function offerSplit(amount,commission){
  const gross=Math.round(amount*commission/10000);
  return 'RNX brüt komisyonu '+money(gross)+' · Ekip payı '+money(amount-gross);
}
function previewOffer(f){
  const total=f.elements.total,commission=f.elements.commission;
  const amount=minor(total.value);
  f.querySelector('[data-offer-preview]').textContent=total.validity.valid?
    'Şimdi kartla 1.000 TL · Ödeme sonrası kalan '+money(amount-100000):
    '1.000 TL ile 1.000.000 TL arasında bir tutar girin.';
  f.querySelector('[data-offer-split]').textContent=total.validity.valid&&commission.validity.valid?
    offerSplit(amount,minor(commission.value)):'';
}
function offerEditor(j){
  if(j.offer===undefined)return '';
  const o=j.offer,edit=o?.status==='offered';
  const allowed=j.serviceMode==='free'&&j.method==='quote'&&j.verified&&!j.partner&&!j.collected&&!j.settled&&!j.discount&&
    j.amount==null&&['yeni','arandi'].includes(j.stage);
  const commission=o?.commissionBps??(j.hasRate||j.commission>0?j.commission:1500);
  if(!allowed&&!o)return '';
  return `<section class="offer-editor">
    <h3>Müşteriye fiyat teklifi</h3>
    ${o?`<div class="row"><b>${escape(offerLabel[o.status])}</b><span>${time(o.created)}</span></div>
      ${offerActivity(j,allowed)}
      ${activeOffer(j)?offerSummary(o):'<p>Teklif tutarı · '+money(o.totalMinor)+'</p>'}${offerNote(o)}
      ${o.commissionBps!=null?'<p>Komisyon %'+(o.commissionBps/100).toLocaleString('tr-TR')+' · '+offerSplit(o.totalMinor,o.commissionBps)+'</p>':''}`:''}
    ${allowed&&o?.status!=='checkout'?`
      ${edit?'<details><summary>Teklifi düzenle</summary>':''}
      <form data-form="offer-publish" data-id="${j.id}" data-revision="${j.revision}">
        ${input('Teklif toplamı (TL)','total',edit?o.totalMinor/100:'','type="number" inputmode="decimal" min="1000" max="1000000" step="0.01" required placeholder="Örn. 1800"')}
        <p data-offer-preview aria-live="polite">${edit?'Şimdi kartla 1.000 TL · Ödeme sonrası kalan '+money(o.remainingMinor):'Servis ücreti 1.000 TL’dir ve toplamdan düşülür.'}</p>
        ${input('RNX hizmet komisyonu (%)','commission',commission/100,'type="number" inputmode="decimal" min="0" max="100" step="0.01" required')}
        <div class="offer-split"><strong data-offer-split aria-live="polite">${edit?offerSplit(o.totalMinor,commission):''}</strong>
          ${!o&&!j.hasRate&&!j.commission?'Tarife bulunamadığı için %15 önerildi. ':''}Ekip atanırsa geçerli olacak tahmini dağılımdır. Giderler düşülmemiştir. Komisyon müşterinin ödeyeceği tutarı artırmaz.</div>
        <label>Müşteriye not (isteğe bağlı)<textarea name="note" maxlength="400" rows="3" placeholder="Örn. İşçilik ve malzeme dahildir.">${edit?escape(o.note):''}</textarea></label>
        <button type="submit">${edit?'Güncel teklifi yayınla':'Teklifi yayınla'}</button>
      </form>${edit?'</details>'+btn('offer-withdraw','Teklifi geri çek',o.id,'link'):''}`:''}
    ${allowed?`<p>Yeni veya güncellenmiş teklifi yayınladığınızda müşteriye SMS ile tek kullanımlık bir teklif bağlantısı gönderilir. Gerekirse aşağıdaki <b>Taleplerim</b> bağlantısını paylaşın. Bu bağlantı telefonla giriş gerektirir.</p>
    ${offerContact(j)}`:''}
  </section>`;
}
function filtered(){
  const q=search.trim().toLocaleLowerCase('tr');
  return data.jobs.filter(j=>(!filter||j.stage===filter)&&[j.ref,j.prior,j.name,j.contact,j.region,service(j.service)].join(' ').toLocaleLowerCase('tr').includes(q));
}
function board(){
  const {jobs,totals:t,partners}=data;
  const ready=p=>p.status==='onay'&&p.available&&p.active_until>now();
  if(tab==='Harita'){
    const active=jobs.filter(j=>!['bitti','iptal','arsiv'].includes(j.stage));
    screen.innerHTML='<div class="box"><h2>Aktif hizmetler</h2><p>Turuncu talep · Lacivert müsait ekip · Yeşil canlı konum</p><div id="map"></div></div>'+table(active);
    return plot([...active.filter(j=>j.lat!=null).map(j=>[j.lat,j.lon,j.ref,'#db6a11']),...partners.filter(ready).map(p=>[p.lat,p.lon,p.name,'#132b48']),
      ...active.filter(j=>j.live_lat!=null).map(j=>[j.live_lat,j.live_lon,j.ref+' · Yolda','#00885d'])]);
  }
  if(tab==='Ekipler'){
    screen.innerHTML=`<h2>İş ortakları</h2><p>Belge ve bilgileri inceleyip telefonla teyit ettikten sonra onaylayın.</p><div class="grid">${partners.map(p=>`<article class="box">
      <div class="row"><h3>${escape(p.name)}</h3>${stage(p.status)}</div><p>Takip no: <strong>${escape(p.reference)}</strong> · ${smsLabel(p.sms_state)}</p><p>${escape(service(p.service))} · +${escape(p.phone)}</p>
      ${p.email?'<p>E-posta · '+escape(p.email)+'</p>':''}
      <p>${escape(p.address)} ${link(p.lat,p.lon)}</p><p>${escape(p.schedule)} · ${ready(p)?'Müsait':'Çevrimdışı'}</p>
      <p>${p.total} tamamlanan iş · ${p.score?Number(p.score).toFixed(1)+' / 5':'Henüz puan yok'} ${p.hasFile?file('p'+p.id):''}</p>
      <form class="row" data-form="approve" data-id="${p.id}"><select name="status" aria-label="Onay">${options({yeni:'Yeni',bekle:'İncelemede',onay:'Onayla',ret:'Reddet'},p.status)}</select><button>Kaydet</button></form></article>`).join('')||empty('Başvuru bekleniyor.')}</div>`;return;
  }
  const finance=tab==='Finans',overview=tab==='Genel bakış';
  const cards=strip({'Toplam talep':t.total,'Geri dönüş bekleyen':t.pending||0,'Tamamlanan':t.done||0,'Tahsilat':money(t.revenue||0),'Ödenecek hakediş':money(t.due||0)});
  screen.innerHTML=(overview||finance?cards+offerMetrics(data.offerMetrics):'')+
    (overview?'<div class="row"><h2>Son talepler</h2>'+btn('tab','Tüm talepler →','Talepler')+'</div>'+table(jobs.slice(0,8)):
    (finance?'<h2>Tahsilat ve hakediş kayıtları</h2><p>Ödeme işaretleri muhasebe takibi içindir. Banka transferi yapılmaz.</p>':
    `<div class="row"><input aria-label="Talep ara" id="query" placeholder="İsim, telefon, bölge veya talep no" value="${escape(search)}"><select id="filter" aria-label="Durum">${options({'':'Tüm durumlar',...state},filter)}</select></div>`)+
    '<div id="list">'+table(finance?jobs.filter(j=>j.amount!=null||j.serviceFeeMinor):filtered())+'</div>'+
    (before?btn('newest','En yeni'):'')+(data.more?btn('older','Daha eski talepler',jobs.at(-1).id):''));
}
async function detail(id,focusOffer=false){
  const {job:j,near,log,assistant}=await call('detail',{id});
  clearInterval(poll);
  const p=data.partners.find(p=>p.id===j.partner);
  const quote=j.serviceMode==='free',awaitingPrice=quote&&j.amount==null&&j.stage!=='iptal';
  const endPayment=quote||j.serviceMode==='deferred';
  const offered=activeOffer(j);
  const locked=offered||j.collected||feeReview(j)||j.method&&(!j.serviceFeeMinor||j.amount!==null)&&!awaitingPrice;
  const next=offered?['yeni','arandi',j.stage]:['yeni','arandi','plan','bitti','iptal',j.stage];
  screen.innerHTML=btn('reload','← Geri')+`<div class="grid"><section class="box">${title(j)}
    <h3>${escape(j.name)}</h3><p>${/^[+ 0-9()-]+$/.test(j.contact)?'<a href="tel:'+j.contact.replace(/[^+0-9]/g,'')+'">'+escape(j.contact)+'</a>':escape(j.contact)} · ${channels[j.channel]||'Doğrudan'}</p>
    ${j.email?'<p>E-posta · '+escape(j.email)+'</p>':''}
    <p class="call-brief"><b>Görüşme özeti</b><br>${escape([j.urgent?'Acil':null,j.callback?'Geri arama':null,service(j.service),j.region,j.appointment?.replace('T',' '),j.message?.split('\n').at(-1)?.slice(0,160)].filter(Boolean).join(' · '))}</p>
    <p>${escape(j.address)} ${link(j.lat,j.lon)}</p><p class="copy">${escape(j.message)}</p>
    <p>Talep kaydı · ${smsLabel(j.sms_state)}</p>
    <p>${j.notified?'Posta iletildi':'Panel kaydı'} ${data.jobs.find(r=>r.id===id)?.hasFile?file('j'+id):''}</p>
    ${adminNotes(assistant)}
    ${j.ai_consent===1?btn('vision','Fotoğrafı değerlendir',id):''}<p id="summary">${escape(j.summary)}</p>
    ${offerEditor(j)}
    <h3>${p?'Ekip · '+escape(p.name):awaitingPrice?'Ücretsiz teklif talebi':'Müsait iş ortakları'}</h3>
    ${offered?'<p>Ödeme onaylanana kadar ekip atanamaz.</p>':awaitingPrice?'<p>Ekip atamadan önce müşteriyle anlaştığınız tutarı kaydedin.</p>':''}
    ${!p&&!offered&&!awaitingPrice&&!feeReview(j)&&['yeni','arandi','plan'].includes(j.stage)?near.map(n=>`<div class="row">${escape(n.name)} · ${n.km==null?'Konum yok':n.km+' km kuş uçuşu'}${btn('assign','Teklif ilet',n.id)}</div>`).join('')||'<p>Şu anda uygun ekip yok.</p>':''}
    ${link(j.live_lat,j.live_lon,'Canlı konum')}<h3>İşlem geçmişi</h3>
    ${log.map(e=>'<p>'+time(e.created)+' · '+escape(e.actor)+' · '+escape(state[e.event]||e.event)+'</p>').join('')}
    </section><form class="box" id="update" data-id="${id}" data-revision="${j.revision}">
    <h2>Takip ve tahsilat</h2><label>Durum<select name="stage">${options(Object.fromEntries(next.map(k=>[k,state[k]])),j.stage)}</select></label>
    <label>Görüşme notları<textarea name="notes" rows="4" maxlength="3000">${escape(j.notes)}</textarea></label>
    ${input(j.grandTotalMinor!=null?'Taşıma bedeli (TL)':quote?'Müşteriyle anlaşılan toplam (TL)':j.insuranceMinor||j.serviceFeeMinor||endPayment?'Toplam tutar (TL)':'Hizmet bedeli (TL)','amount',j.amount==null?'':j.amount/100,
      'type="number" min="'+(j.serviceFeeMinor?j.serviceFeeMinor/100:quote?0.01:0)+'" step="0.01" '+
      (locked?'readonly':awaitingPrice?'data-agreed placeholder="Anlaşana kadar boş bırakın"':''))}
    ${offered?'<p>Aktif teklif varken elle tutar girilemez. '+(j.offer.status==='checkout'?'Ödeme sonucu bekleniyor.':'Teklifi düzenleyebilir veya geri çekebilirsiniz.')+'</p>':
      awaitingPrice?'<p>Yalnızca teklif istemek ücretsizdir. Müşterinin kabul ettiği tutarı kaydettikten sonra değiştiremezsiniz.</p>':''}
    ${j.serviceFeeMinor&&j.amount===null&&!feeReview(j)?'<p>Servis ücreti dahil toplamı girin. Tutarı kaydettikten sonra değiştiremezsiniz.</p>':''}
    ${feeLine(j,true)}${insuranceLine(j)}${policyLine(j)}
    ${awaitingPrice?'':`<p>Komisyon %${j.commission/100} · Hakediş ${j.partner&&j.amount&&!feeReview(j)?money(share(j)):'—'}</p>`}
    ${j.discount?'Uygulanan indirim '+money(j.discount):j.promo&&!j.collected&&!feeReview(j)?'Kod · '+escape(j.promo)+(endPayment?'':check('İndirimi uygula','apply')):''}
    ${feeReview(j)||awaitingPrice||endPayment&&j.stage==='iptal'?'':j.collected?(j.grandTotalMinor!=null?'Taşıma bedeli tahsil edildi':'Tahsil edildi'):check(j.grandTotalMinor!=null?'Kalan taşıma bedelini tahsil ettim':j.serviceFeeMinor?'Kalan tutarı tahsil ettim':endPayment?'İş tamamlandı, toplam tutarı tahsil ettim':'Tahsil edildi','collected')}
    ${j.partner?(j.settled?'Hakediş ödendi':feeReview(j)?'':check('Hakediş ödendi','settled')):''}
    ${j.rating?'<p>'+j.rating+'/5 · '+escape(j.review)+'</p>'+check('Kişisel bilgi içermeyen yorumu yayımla','publish',j.published):''}
    <button>Değişiklikleri kaydet</button></form></div>`;
  resendCountdown(j.offer?.smsAttempted);
  if(focusOffer&&$('.offer-editor'))$('.offer-editor').scrollIntoView({block:'start'});
  else window.scrollTo(0,0);
}
const siteChoices=()=>options(Object.fromEntries([...data.sites].sort((a,b)=>a.name.localeCompare(b.name,'tr')).map(s=>[s.site,s.name+' · '+s.region])));
function settings(){
  screen.innerHTML=`<div class="grid"><form class="box" id="rate"><h2>Bölgesel tarife</h2><label>Hizmet ve bölge<select name="site" id="site-select">${siteChoices()}</select></label>
    <div id="rate-fields"></div><button>Tarifeyi kaydet</button><p>Taşıma siparişleri mevcut kilometre tarifesini kullanır. İki fiyatı da sıfır bırakırsanız yazılı teklifte tutar gösterilmez.</p>
    <a href="https://cekici.rnxyardim.com/admin/tasima/">Taşıma tarifesi ↗</a></form>
    <form class="box" id="promo"><h2>İndirimler</h2><p>İlk hizmette ve doğrulanmış müşteride uygulanır. Davet kampanyasında müşterinin arkadaş kodu kullanılır.</p>
    ${input('Kampanya kodu','code','','required pattern="[A-Za-z0-9_\\-]{3,24}"')}
    <select name="kind" aria-label="İndirim türü"><option value="first">İlk hizmet</option><option value="invite">Arkadaş daveti</option></select>
    ${input('İndirim (%)','percent','','type="number" required min="1" max="90"')}${check('Aktif','enabled')}<button>Kaydet</button>
    ${data.codes.map(c=>'<p>'+escape(c.code)+' · %'+c.percent+' · '+(c.enabled?'Açık':'Kapalı')+'</p>').join('')}</form></div>`;
  rateFields();
}
function rateFields(){
  const r=data.rates.find(r=>r.site===$('#site-select').value)||{};
  const n='required type="number" min="0" step="0.01"';
  $('#rate-fields').innerHTML=input('Başlangıç bedeli (TL)','base',(r.base||0)/100,n)+input('Birim bedeli (TL)','unit',(r.unit||0)/100,n)+input('Birim adı','unitName',r.unit_name||'Adet','required maxlength="32"')+input('Komisyon (%)','commission',(r.commission||0)/100,n+' max="100"')+check('40 km içinde en yakın müsait ekibe otomatik teklif ilet','auto',r.auto);
}
async function reports(){
  const r=await call('reports',{month});
  const audit=await (await fetch('/seo-report.json')).json();
  screen.innerHTML=`<div class="row"><h2>Kanal performansı</h2><input id="month" type="month" value="${month}" aria-label="Ay"></div>
    <p>Google Ads · ${r.google?'Kimlik tanımlı':'Kimlik gerekli'} &nbsp; Meta · ${r.meta?'Yapılandırıldı':'Bağlantı gerekli'}</p>
    ${r.adsReady?btn('googleCost','Google Ads harcamasını getir'):''}
    <div class="grid">${Object.entries(channels).map(([k,v])=>{
      const a=r.ads.find(x=>x.channel===k)||{},cost=r.spend.find(s=>s.channel===k)?.amount;
      return `<article class="box"><h3>${v}</h3><p>${a.leads||0} talep · ${a.sales||0} sipariş · ${money(a.revenue||0)} tahsilat</p><p>Sipariş başına maliyet · ${cost!=null&&a.sales?money(cost/a.sales):'—'}</p>
      ${k==='direct'?'':`<form class="row" data-form="spend" data-channel="${k}">${input('Aylık reklam harcaması (TL)','amount',cost==null?'':cost/100,'required type="number" min="0" step=".01"')}<button>Kaydet</button></form>`}</article>`;
    }).join('')}</div><div class="grid"><section class="box"><h2>Bölgesel talep</h2>${r.regions.map(a=>`<p>${escape(a.region)} · ${a.n}</p><progress max="${r.regions[0].n}" value="${a.n}"></progress>`).join('')||'Bu ay kayıt yok.'}</section>
    <section class="box"><h2>Sayfa deneyimi</h2>${r.vitals.map(v=>'<p>'+v.metric+' · '+v.n+' ölçüm, %'+Math.round(100*v.good/v.n)+' iyi</p>').join('')||'Ölçüm bekleniyor.'}
    <h3>İçerik kontrolü</h3><p>${audit.total} sayfa · ${audit.duplicates} aynı içerik · ${audit.similar} benzer çift</p>
    <a href="/seo-report.json">Karşılaştırmaları aç ↗</a></section></div>
    ${r.heat.length?'<div class="box"><h2>Talep yoğunluğu</h2><p>Konum seçilen talepler yaklaşık 10 km genişliğindeki alanlara göre gruplanır.</p><div id="map"></div></div>':''}
    <form class="box" id="inspect"><h2>Search Console</h2>${r.gsc?input('İncelenecek sayfa','url','https://rnxyardim.com/','type="url" required')+'<button>Dizini kontrol et</button>':'Google Search Console erişimi bağlı değil.'}
    ${r.gsc?'<div class="row">'+btn('maps','Site haritalarını gönder')+btn('audit','Tüm adresleri denetle')+'</div>':''}
    <p>${r.audit.length} adres kontrol edildi · ${r.audit.filter(x=>x.verdict==='PASS').length} olumlu sonuç</p>
    ${r.audit.map(x=>'<p>'+escape(x.url)+' · '+escape(x.coverage)+' · '+time(x.checked)+'</p>').join('')}</form>`;
  if(r.heat.length)await plot(r.heat.map(h=>[h.lat,h.lon,h.n+' talep','#d25615',Math.min(45,8+4*Math.sqrt(h.n))]));
}
// The URL fragment selects a request only after the account check.
function selectedOfferRef(){
  if(!mine)return;
  return location.hash.match(/^#teklif-(RNX-[1-9]\d{5})$/i)?.[1].toUpperCase();
}
function selectedRef(){
  const code=mine&&location.hash.match(/^#(?:asistan-)?(?:RNX-)?([1-9]\d{5})$/i)?.[1];
  return code?'RNX-'+code:'';
}
const pendingAi=s=>['pending','upload'].includes(s);
const aiLabel=s=>s==='ready'?'Yanıtı gör ve yaz':pendingAi(s)?'Yanıt hazırlanıyor…':s?'Sohbete dön':'Asistana sor';
const stamp=t=>new Date(t*1000).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'});
const spark='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><path d="M10 3Q11 12 20 13Q11 14 10 23Q9 14 0 13Q9 12 10 3M19 0Q19.5 4.5 24 5Q19.5 5.5 19 10Q18.5 5.5 14 5Q18.5 4.5 19 0"/></svg>';
const mediaNames={messages:'mesaj',photos:'fotoğraf',videos:'video'};
const allowances=m=>Object.entries(mediaNames).map(([k,n])=>escape(m.limits[k])+' '+n).join(' · ');
function usage(m){
  if(!m)return '';
  const fields=Object.entries(mediaNames);
  const left=fields.map(([k,n])=>`<span><b>${Math.max(0,m.limits[k]-m.used[k])}</b> ${n}</span>`).join('');
  const limit=fields.find(([k])=>m.used[k]>=m.limits[k])?.[1];
  const billing=m.order?.billingStatus;
  const action=billing||m.order?.canRequestRetry?'Üyelik ödemesi →':m.plan==='free'?'Paketleri gör →':m.canUpgrade&&oneTimeAvailable(m)?'Paketi yükselt →':'Üyeliğim →';
  return `<section class="allowance${m.exhausted?' exhausted':''}" aria-label="Yapay zekâ kullanım haklarınız">
    <div><b>${escape(m.name)} · ${m.exhausted?'Sınıra ulaştınız':'Kalan haklar'}</b>${btn('plans',action,'','link')}</div>
    <div class="counts">${left}</div>
    ${billing?'<p><b>'+escape(m.order.name)+'</b> · '+(billing==='failed'?'Yenileme ücreti alınamadı.':billing==='stopped'?'Yenileme kapalı. Son ödeme kontrol ediliyor.':'Yenileme ödemesi kontrol ediliyor.')+'</p>':''}
    ${m.exhausted?'<p>Bu paketin '+(limit||'kullanım')+' sınırı dolduğu için yeni mesaj gönderemezsiniz. Talepleriniz ve sohbet geçmişiniz açık kalır.</p>':''}
  </section>`;
}
function updateMediaHint(f,m){
  const kind=f.dataset.media==='video'?'videos':f.dataset.media==='photo'?'photos':null;
  const last=m&&(m.used.messages+1>=m.limits.messages||kind&&m.used[kind]+1>=m.limits[kind]);
  const hint=f.querySelector('#media-hint');
  hint.textContent='Tek fotoğraf veya 30 saniyeye kadar video ekleyin. Videodan yalnızca 3 kare gönderilir. Ses paylaşılmaz.';
  if(last)hint.textContent+=' Bu mesajla kullanım sınırına ulaşacaksınız. '+(m.plan==='free'?'Sohbete devam etmek için ücretli paket gerekir.':'Bu dönemde yeni mesaj gönderemezsiniz.');
  hint.classList.toggle('last-credit',!!last);
}
function setMembership(m){
  if(!m)return;
  data.membership=m;
  const bar=$('#chat-plan')||$('#account-plan');
  if(bar)bar.innerHTML=usage(m);
  const f=$('#compose');
  if(f){
    updateMediaHint(f,m);
    f.classList.toggle('quota-blocked',m.exhausted);
    f.hidden=f.dataset.waiting==='1'||(m.exhausted&&f.dataset.retry!=='1');
  }
}
let billingTimer;
const checkoutUrl=o=>/^https:\/\/payment\.rnxyardim\.com\/pay\/[a-f0-9]{32}$/.test(o?.url)?o.url:'';
function customerOffer(j){
  const o=j.offer;
  if(!o)return '';
  if(!activeOffer(j))return o.status==='paid'?offerNote(o):
    '<p class="offer-ended">'+(o.status==='declined'?'Teklifi reddettiniz.':o.status==='cancelled'?'Ödeme iptal edildi.':'Teklif geri çekildi.')+
    (j.amount==null&&!['iptal','bitti'].includes(j.stage)?' Yeni bir teklif için RNX Yardım ile görüşebilirsiniz.':'')+'</p>';
  return `<section class="customer-offer" data-job="${j.id}" data-offer="${o.id}">
    <div class="row"><h3>${ticketView?'Teklif ayrıntıları':'Fiyat teklifiniz'}</h3><span>${time(o.created)}</span></div>
    ${offerNote(o)}${offerSummary(o)}
    <p>Ödemeniz onaylanınca talebiniz <strong>garantili hizmete</strong> geçer. Bir kez alınan 1.000 TL toplamdan düşülür.</p>
    ${o.status==='offered'?`<form data-form="offer-start" data-id="${j.id}">
      <label class="tick"><input name="accept" type="checkbox" required> ${money(o.totalMinor)} tutarındaki teklifi kabul ediyorum.</label>
      <button type="submit">Kartla ödemeye geç · 1.000 TL</button>
      ${ticketView?'':btn('offer-decline','Teklifi reddet',j.id,'link')}
    </form>`:`<p>Teklifi kabul ettiniz. Ödeme sonucunu kontrol edin.</p>
      ${btn('offer-status','Ödemeye devam et veya durumu gör',j.id)}`}
  </section>`;
}
// Count the actual price in the viewport. Loading a list, an SMS preview
// or a background tab is not evidence that this particular offer was shown.
const viewedOffers=new Set();
let priceObserver;
function observeOfferPrices(){
  priceObserver?.disconnect();
  if(!('IntersectionObserver' in window)||document.visibilityState!=='visible'||document.prerendering)return;
  priceObserver=new IntersectionObserver(entries=>{
    if(document.visibilityState!=='visible'||document.prerendering||$('dialog[open]'))return;
    for(const {target,isIntersecting,intersectionRatio} of entries){
      if(!target.isConnected||!isIntersecting||intersectionRatio<.5)continue;
      const {job,offer}=target.closest('.customer-offer').dataset;
      priceObserver.unobserve(target);
      if(viewedOffers.has(offer))continue;
      viewedOffers.add(offer);
      call(ticketView?'offer-link-seen':'offer-seen',{id:+job,offerId:+offer})
        .catch(()=>viewedOffers.delete(offer));
    }
  },{threshold:.5});
  for(const row of screen.querySelectorAll('.customer-offer .offer-summary .row:first-child')){
    if(!viewedOffers.has(row.closest('.customer-offer').dataset.offer))priceObserver.observe(row);
  }
}
if(mine){
  document.addEventListener('visibilitychange',observeOfferPrices);
  document.addEventListener('close',observeOfferPrices,true);
}
function offerFallback(unavailable=false){
  screen.innerHTML=`<section class="box ticket-fallback" role="alert">
    <h2>${unavailable?'Teklif görüntülenemedi':'Bağlantı artık geçerli değil'}</h2>
    <p>${unavailable?'Bağlantı doğrulanamadı. Tekrar ödeme yapmadan önce talebinizin durumunu kontrol edin.':
      'Bu tek kullanımlık bağlantı daha önce açılmış, süresi dolmuş veya teklif güncellenmiş olabilir.'}</p>
    <p>Güncel teklif ve ödeme bilgileri için talep verirken kullandığınız telefonla giriş yapın.</p>
    <a href="/taleplerim/" rel="noreferrer">Taleplerim’e giriş yap →</a></section>`;
}
function ticketCard(j){
  const paid=j.offer.status==='paid';
  screen.innerHTML=`<article class="box ticket-card">
    <div class="row"><b>${escape(j.ref)}</b><span>${escape(j.region)}</span></div>
    <h2>${escape(j.serviceName)}</h2>
    ${paid?`<section class="ticket-paid" role="status" tabindex="-1">
      <h3>Ödemeniz onaylandı</h3><p>1.000 TL servis ücretiniz toplamdan düşüldü.</p>
      <div class="row"><span>Hizmet toplamı</span><b>${money(j.offer.totalMinor)}</b></div>
      <div class="row"><b>Kalan tutar</b><b>${money(j.offer.remainingMinor)}</b></div>
    </section>`:customerOffer(j)}
    <p class="ticket-hint">SMS bağlantınız tek kullanımlıktır. Başkalarıyla paylaşmayın.</p>
  </article>`;
  const form=screen.querySelector('form[data-form=offer-start]');
  if(form)form.onsubmit=event=>{
    event.preventDefault();
    if(form.elements.accept.checked&&form.reportValidity())offerCheckout(j,'offer-start');
  };
  const check=screen.querySelector('[data-act=offer-status]');
  if(check)check.onclick=()=>offerCheckout(j,'offer-status');
  if(paid)screen.querySelector('.ticket-paid').focus();
  observeOfferPrices();
}
function startTicketView(){
  let ready=true,version=0;
  async function display(){
    if(!ready||document.visibilityState!=='visible'||document.prerendering)return;
    ready=false;
    const generation=version,previous=history.state;
    if(offerSecret===''||!offerSecret&&previous?.offerBlocked)return offerFallback();
    const expected=!offerSecret&&previous?.offerId?{id:previous.id,offerId:previous.offerId}:null;
    try{
      const response=offerSecret?call('offer-link-open',{ticket:offerSecret}):call('offer-link-view',expected||{});
      offerSecret=null;
      const {job:j}=await response;
      if(generation!==version)return;
      const o=j?.offer;
      if(!j?.verified||!Number.isSafeInteger(j.id)||!Number.isSafeInteger(o?.id)||
         expected&&(expected.id!==j.id||expected.offerId!==o.id)||
         !Number.isSafeInteger(o.totalMinor)||o.feeMinor!==100000||o.totalMinor<o.feeMinor||
         o.remainingMinor!==o.totalMinor-o.feeMinor||!['offered','checkout','paid'].includes(o.status))return offerFallback();
      // A different SMS link can replace the cookie in another tab. Pin this
      // history entry to public IDs only, never to a token or payment URL.
      history.replaceState({id:j.id,offerId:o.id},'',location.pathname);
      ticketCard(j);
    }catch(e){if(generation===version)offerFallback(!e.status||e.status>=500);}
  }
  function renew(){
    ++version;ready=true;
    $('#offer-payment')?.close('switch');
    screen.innerHTML='<p role="status">Teklif kontrol ediliyor…</p>';
    display();
  }
  document.addEventListener('visibilitychange',display);
  document.addEventListener('prerenderingchange',display);
  window.addEventListener('hashchange',()=>{offerSecret=takeOfferSecret();renew();});
  window.addEventListener('pageshow',e=>{if(e.persisted)renew();});
  display();
}
function mountOfferFrame(target,payment){
  const url=checkoutUrl(payment);
  if(!url||payment.paymentId!==url.slice(-32))throw Error('Ödeme bağlantısı doğrulanamadı.');
  const frame=document.createElement('iframe');
  frame.name='rnx-offer-'+crypto.randomUUID();
  frame.title='RNX Payment · Servis ücreti';
  frame.referrerPolicy='origin';
  frame.allow='payment';
  frame.height='1000';
  frame.dataset.payment=payment.paymentId;
  const direct=ticketView||payment.state==='pending';
  if(direct)frame.src=url;
  target.replaceChildren(frame);
  if(direct)return;
  const form=document.createElement('form');
  form.method='post';form.action=url+'/prefill';form.target=frame.name;form.hidden=true;
  const prefill=payment.ticket?{ticket:payment.ticket}:{phone:payment.phone,address:payment.address};
  for(const [name,value] of Object.entries({...prefill,wallet_grant:payment.grant})){
    if(!value)continue;
    const field=document.createElement('input');
    field.type='hidden';field.name=name;field.value=value;form.append(field);
  }
  document.body.append(form);
  try{form.submit();}finally{form.remove();}
}
// Only the server can confirm this charge. Frame events trigger a check,
// and polling never reloads the hosted card form or a bank challenge.
async function offerCheckout(j,first){
  if($('#offer-payment')||!j?.verified||!activeOffer(j))return;
  const o=j.offer,dialog=document.createElement('dialog');
  dialog.id='offer-payment';dialog.setAttribute('aria-labelledby','offer-title');
  dialog.innerHTML=`<div class="member-head"><h2 id="offer-title">Servis ücreti</h2>
    <button type="button" class="light" data-close>Kapat</button></div>
    <div class="offer-info"><p>${escape(j.ref)} · ${escape(ticketView?j.serviceName:service(j.service))}</p>
    ${offerSummary(o)}
    <p role="status" tabindex="-1" data-result>Ödeme durumu kontrol ediliyor…</p>
    <div class="offer-actions">
      <button type="button" data-resume hidden>Ödemeye devam et</button>
      <button type="button" class="light" data-check>Durumu yenile</button>
      ${ticketView?'':'<button type="button" class="link" data-cancel hidden>Ödemeyi iptal et</button>'}
    </div></div><div data-frame></div>`;
  const el=name=>dialog.querySelector('[data-'+name+']');
  const result=el('result'),resume=el('resume'),cancel=el('cancel'),check=el('check'),box=el('frame');
  let timer,loading=false,attempt=0;
  const off=()=>{clearTimeout(timer);window.removeEventListener('message',message);document.removeEventListener('visibilitychange',refresh);};
  function later(){
    clearTimeout(timer);
    if(dialog.open&&!document.hidden&&attempt<70)
      timer=setTimeout(()=>request('offer-status'),attempt++<12?5000:15000);
  }
  function message(event){
    const frame=box.querySelector('iframe'),d=event.data;
    if(!frame||event.source!==frame.contentWindow||event.origin!=='https://payment.rnxyardim.com'||d?.id!==frame.dataset.payment)return;
    if(d.type==='rnx.tow.size'&&Number.isInteger(d.height))frame.height=String(Math.min(4096,Math.max(250,d.height)));
    if(d.type==='rnx.tow.return'){result.focus();request('offer-status');}
  }
  function refresh(){if(!document.hidden)request('offer-status');}
  async function request(action){
    if(!dialog.open||loading)return;
    clearTimeout(timer);loading=true;
    check.disabled=resume.disabled=true;
    if(cancel)cancel.disabled=true;
    if(action==='offer-start')result.textContent='Güvenli ödeme hazırlanıyor…';
    try{
      const starting=action==='offer-start';
      const endpoint=ticketView?(starting?'offer-link-start':'offer-link-status'):action;
      // If the dialog closes mid-request the next action checks this same
      // checkout rather than presenting a second acceptance form.
      if(ticketView&&starting)j.offer={...o,status:'checkout'};
      const reply=await call(endpoint,{id:j.id,offerId:o.id,...(starting?{totalMinor:o.totalMinor,accept:true}:{})});
      if(!dialog.open)return;
      const {offer,state}=reply;
      if(!offer||offer.id!==o.id||offer.totalMinor!==o.totalMinor||offer.feeMinor!==100000)
        throw Object.assign(Error('Teklif değişti. Güncel fiyatı Taleplerim ekranında kontrol edin.'),{status:409});
      if(ticketView){
        if(state==='paid'&&offer.status==='paid'){
          j.offer={...o,status:'paid'};
          dialog.close('paid');return;
        }
        if(state==='offered'&&offer.status==='offered'){
          j.offer={...o,status:'offered'};
          dialog.close('unstarted');return;
        }
        if(!['open','starting','pending','failed','review','selecting'].includes(state)||offer.status!=='checkout'){
          dialog.close('expired');return;
        }
      }
      const labels={
        selecting:'Ödeme başlatılmadı. Devam etmek için aşağıdaki düğmeye dokunun.',
        open:'Servis ücretini kartla ödeyebilirsiniz.',
        starting:'Ödeme işlemi başladı. Yeni bir ödeme başlatmayın.',
        pending:'Banka onayı bekleniyor. Yeni bir ödeme başlatmayın.',
        review:'Ödeme inceleniyor. Tekrar ödeme yapmadan RNX Yardım ile görüşün.',
        failed:ticketView?'Ödeme tamamlanmadı. Kartla tekrar deneyebilirsiniz.':'Ödeme tamamlanmadı. Tekrar deneyebilir veya ödemeyi iptal edebilirsiniz.',
        cancelled:'Ödeme iptal edildi. Yeni bir teklif için RNX Yardım ile görüşebilirsiniz.',
        declined:'Teklifi reddettiniz.',
        paid:'1.000 TL servis ücretiniz ödendi. '+(o.remainingMinor?'Kalan tutar '+money(o.remainingMinor)+'.':'Tutarın tamamı ödendi.')
      };
      const terminal=['paid','cancelled','declined'].includes(state);
      if(!['open','starting','pending'].includes(state))box.replaceChildren();
      if(!box.firstElementChild&&(action==='offer-start'&&state==='open'||
        action==='offer-status'&&state==='pending'&&reply.url&&reply.paymentId))mountOfferFrame(box,reply);
      result.textContent=labels[state]||'Ödeme sonucu henüz doğrulanamadı. Durumu tekrar kontrol edin.';
      result.classList.toggle('offer-success',state==='paid');
      const canRetry=['failed','selecting','open'].includes(state);
      resume.hidden=!canRetry||!!box.firstElementChild;
      resume.textContent=state==='failed'?'Kartla tekrar dene · 1.000 TL':'Ödemeye devam et · 1.000 TL';
      if(cancel)cancel.hidden=!canRetry;
      check.hidden=terminal;
      if(terminal){
        off();
        el('close').textContent='Taleplerime dön';
        result.focus();
      }else if(['open','starting','pending'].includes(state))later();
    }catch(e){
      if(!dialog.open)return;
      if(ticketView&&[400,401,403,404,409,410,422].includes(e.status))return dialog.close('expired');
      if(e.status===401)return handle(e);
      resume.hidden=true;
      if(cancel)cancel.hidden=true;
      if(e.status===409||e.status===404){
        box.replaceChildren();off();check.hidden=true;
        result.textContent=e.message+' Taleplerim ekranına dönerek kontrol edin.';
      }else{
        result.textContent='Ödeme durumu doğrulanamadı. Tekrar ödeme yapmadan durumu kontrol edin.';
        later();
      }
    }finally{loading=false;check.disabled=resume.disabled=false;if(cancel)cancel.disabled=false;}
  }
  el('close').onclick=()=>dialog.close();
  check.onclick=()=>{attempt=0;request('offer-status');};
  resume.onclick=()=>{attempt=0;request('offer-start');};
  if(cancel)cancel.onclick=()=>{
    if(confirm('Ödeme iptal edilirse devam etmek için yeni bir teklif gerekir. İptal edilsin mi?'))request('offer-cancel');
  };
  dialog.onclose=()=>{
    off();dialog.remove();
    if(ticketView){
      if(dialog.returnValue==='switch')return;
      if(dialog.returnValue==='expired')return offerFallback();
      if(dialog.returnValue==='unstarted')inform('Ödeme başlatılmadı. Teklifi yeniden kontrol edip onaylayabilirsiniz.');
      else inform('');
      return ticketCard(j);
    }
    if(dialog.returnValue!=='login'&&tab==='Taleplerim')load().catch(handle);
  };
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('message',message);
  $('main').append(dialog);dialog.showModal();
  await request(first);
}
function plansDialog(){
  const dialog=document.createElement('dialog');
  dialog.id='members';dialog.setAttribute('aria-labelledby','member-title');
  dialog.innerHTML=`<div class="member-head"><h2 id="member-title">RNX-Yardım-Agent</h2>
    <button type="button" class="light" aria-label="Kapat">×</button></div>
    <div id="member-body"></div><p id="member-error" role="alert"></p>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  const resume=()=>{
    if(!document.hidden&&dialog.open&&dialog.dataset.order)membershipRequest();
  };
  document.addEventListener('visibilitychange',resume);
  dialog.onclose=()=>{clearTimeout(billingTimer);document.removeEventListener('visibilitychange',resume);dialog.remove();};
  $('main').append(dialog);
  dialog.showModal();
  return dialog;
}
// Older responses expose only the global capabilities. A plan can explicitly
// disable renewal even when another plan on the same account supports it.
const oneTimeAvailable=m=>m.enabled===true&&(m.oneTimeAvailable??m.enabled)===true;
const cardStore=id=>id==='paytr'?'PayTR':id==='rnx'?'RNX Payment kart kasası':'';
const renewalAvailable=(m,p)=>m.enabled===true&&m.plan==='free'&&!!cardStore(m.renewalProvider)&&
  (p.recurringAvailable??m.recurringAvailable)===true;
const storageNotice=o=>o?.recurring&&cardStore(o.renewalProvider)?
  '<p>Kart saklama hizmeti · '+cardStore(o.renewalProvider)+'</p>':'';
function canSelect(m,p){
  if(!Number.isSafeInteger(p?.amountMinor)||p.amountMinor<=0)return false;
  if(m.plan==='free')return !m.order&&(oneTimeAvailable(m)||renewalAvailable(m,p));
  return oneTimeAvailable(m)&&m.canUpgrade&&m.exhausted&&!m.renewing&&m.order?.state==='paid'&&p.amountMinor>m.order.amountMinor;
}
function planChoice(m,p){
  if(m.plan===p.plan)return '<b>Mevcut paket</b>';
  if(!canSelect(m,p))return m.enabled&&m.plan==='free'&&!m.order?'<p>Şu anda satışa kapalı</p>':'';
  const method=!renewalAvailable(m,p)?'Tek seferlik ödeme':
    oneTimeAvailable(m)?'Tek seferlik veya otomatik yenilemeli':'Yalnızca otomatik yenilemeli';
  return '<p class="plan-method">'+method+'</p>'+btn('choose-plan','Seç',p.plan);
}
function showPlans(dialog,m,notice=''){
  clearTimeout(billingTimer);
  delete dialog.dataset.order;
  const current=m.plan!=='free',o=m.order;
  const retry=m.plans.find(p=>p.plan===m.retryPlan&&canSelect(m,p));
  const higher=current&&m.plans.some(p=>p.amountMinor>o?.amountMinor);
  const hint=!m.enabled?'Ücretli paketler henüz satışa açık değil.':
    current&&!oneTimeAvailable(m)?'Dönem içinde paket yükseltme şu anda kullanılamıyor.':
    higher&&m.exhausted&&m.renewing?'Üst pakete geçmek için önce otomatik yenilemeyi kapatın.':
    current&&!m.canUpgrade?'Yeni paket seçimi mevcut dönem sona erince açılır.':'';
  $('#member-body').innerHTML=`${retry?`<div class="member-result"><p role="status">${escape(retry.name)} için önceki ödeme tamamlanmadı.</p>
      ${btn('choose-plan','Yeni ödeme talebi oluştur',retry.plan)}</div>`:
    notice?'<p role="status" class="member-result">'+escape(notice)+'</p>':''}
    <div class="member-summary"><strong>${spark} ${escape(m.name)}</strong>
    <p>${allowances(m)}</p>
    ${m.periodEnd?'<p>'+(m.renewing?'Sonraki yenileme':'Dönem sonu')+' · '+time(m.periodEnd)+'</p>':''}
    ${m.renewing?storageNotice(o):''}
    ${m.renewing&&o?btn('cancel-renewal','Otomatik yenilemeyi kapat',o.key,'light'):''}</div>
    <p>${current?'':'Ücretsiz haklarınız tüm talepleriniz için bir kez tanımlanır. '}Her mesaj, varsa ekiyle birlikte ilgili haklarınızdan düşer. Bir sınır dolduğunda yeni mesaj gönderemezsiniz.</p>
    ${hint?'<p>'+hint+'</p>':''}<h3>Aylık paketler</h3>
    <div class="tiers">${m.plans.map(p=>`<article class="tier">
      <div><b>${escape(p.name)}</b>${p.amountMinor?'<strong>'+money(p.amountMinor)+' / ay</strong>':''}</div>
      <p>${allowances(p)}</p>
      ${planChoice(m,p)}</article>`).join('')}</div>`;
  dialog.scrollTop=0;
}
function selectPlan(plan,retry=false){
  const m=data.membership,p=m.plans.find(x=>x.plan===plan);
  if(!canSelect(m,p))return;
  const amount=money(p.amountMinor),upgrade=m.plan!=='free',manual=oneTimeAvailable(m);
  $('#member-body').innerHTML=`${btn('plans','← Paketlere dön','','light')}
    ${retry?'<p role="status" class="member-result">Önceki bağlantı kapatıldı. Yeni ödeme için aşağıdaki koşulları kontrol edip onaylayın.</p>':''}
    <form id="subscribe" autocomplete="off" data-plan="${escape(plan)}" data-amount="${p.amountMinor}" ${upgrade?'data-replace="'+escape(m.order.key)+'"':''}>
      <h3>${escape(p.name)} · ${amount} / ay</h3><p>${allowances(p)}</p>
      ${upgrade?'<p class="upgrade-terms">Yeni paketin tam ücreti alınır ve yeni bir aylık dönem hemen başlar. Önceki dönemden kalan haklar devretmez.</p>':'<p>Bugün '+amount+' ödersiniz. Paket bir ay geçerlidir.</p>'}
      ${manual?'':'<p class="upgrade-terms">Bu paket yalnızca otomatik yenilemeyle alınabilir.</p>'}
      ${renewalAvailable(m,p)?`<label class="tick"><input name="recurring" value="${escape(m.renewalProvider)}" type="checkbox" ${manual?'':'required'} aria-describedby="renewal-terms"> Kartımın bu abonelik için saklanmasına ve iptal edene kadar her ay ${amount} tahsil edilerek üyeliğimin yenilenmesine izin veriyorum.</label>
      <p id="renewal-terms">Kart saklama hizmeti · ${cardStore(m.renewalProvider)}. ${m.renewalProvider==='paytr'?'İlk ödeme 3D Secure ile yapılır. Sonraki ödemeler için banka tekrar onay istemeyebilir. ':''}Ödeme alınamazsa 15 gün boyunca 24 saatte en fazla bir kez yeniden denenir. Bu sırada ücretsiz haklarınız geçerlidir. Süre sonunda ödeme alınamazsa abonelik iptal edilir.</p>
      <p>${manual?'Tek seferlik ödeme için yenileme kutusunu boş bırakın. ':''}Otomatik yenilemeyi Taleplerim üzerinden kapatabilirsiniz.</p>`:'<p>Bu ödeme tek seferliktir. Otomatik yenileme yapılmaz.</p>'}
      <button type="submit" name="consent">${manual?'Tek seferlik öde':'Aylık ödemeye geç'} · ${amount}</button>
    </form>`;
  const form=$('#subscribe');
  if(manual&&form.elements.recurring)form.elements.recurring.onchange=()=>{
    form.querySelector('button').textContent=(form.elements.recurring.checked?'Aylık ödemeye geç':'Tek seferlik öde')+' · '+amount;
  };
  $('#members').scrollTop=0;
}
function showRenewal(dialog,o,renewing){
  const failed=o.billingStatus==='failed',stopped=o.billingStatus==='stopped';
  const heading=failed?'Yenileme ücreti alınamadı':stopped?'Otomatik yenileme kapalı':'Yenileme kontrol ediliyor';
  const message=failed?'Kartınızın limitini ve internet alışverişi iznini kontrol edebilirsiniz.':
    stopped?'Yeni bir çekim denenmeyecek. Başlatılmış işlemin sonucu bekleniyor. Ödeme onaylanırsa ilgili dönem hesabınıza tanımlanır.':
    'Ödeme sonucu kesinleşene kadar tekrar ödeme yapmayın. Şimdilik ücretsiz kullanım haklarınız geçerli.';
  const retry=o.retryAt&&o.retryAt>Date.now()/1000?'Bir sonraki deneme en erken '+time(o.retryAt)+' tarihinde yapılabilir.':
    failed&&o.retryAt===null?'Şu anda planlanmış yeni bir deneme yok.':'';
  dialog.dataset.order=o.key;
  $('#member-body').innerHTML=`<div class="member-summary"><strong>${escape(o.name)} · ${money(o.amountMinor)} / ay</strong>
    <p role="status">${heading}</p>${storageNotice(o)}</div>
    <p>${message}</p>${retry?'<p>'+retry+'</p>':''}
    ${renewing&&o.billingDeadline?'<p class="upgrade-terms">24 saatte en fazla bir kez tahsilat denenir. '+time(o.billingDeadline)+' tarihine kadar ödeme alınamazsa aboneliğiniz iptal edilir.</p>':''}
    <div class="payment-actions">${btn('refresh-plan','Durumu yenile','','light')}
      ${renewing?btn('cancel-renewal','Otomatik yenilemeyi kapat',o.key,'link'):''}</div>`;
  dialog.scrollTop=0;
}
// Browser autofill can be unavailable in a cross-origin payment frame. Launch
// from a deliberate user gesture, while retaining the original polling tab.
function checkoutButton(order){
  return `<form id="member-checkout" method="post" action="/api/merkez/membership-checkout" target="_blank" rel="noopener">
    <input type="hidden" name="key" value="${escape(order.key)}">
    <input type="hidden" name="ref" value="${escape(selectedRef().slice(4))}">
    <button type="submit">Güvenli ödemeyi aç ↗</button>
    <p>Telefonunuz ve varsa talebinizdeki iletişim ve adres bilgileri RNX Payment’a aktarılır.</p>
  </form>`;
}
// Never infer an entitlement from navigation, messages or local state.
async function membershipRequest(action='membership',payload={},attempt=0){
  const dialog=$('#members')||plansDialog();
  const body=$('#member-body'),error=$('#member-error');
  clearTimeout(billingTimer);
  if(dialog.hasAttribute('aria-busy'))return;
  dialog.setAttribute('aria-busy','true');error.textContent='';
  if(!body.childElementCount)body.textContent='Paketler yükleniyor…';
  try{
    const stopping=action==='membership-cancel'&&data.membership?.renewing;
    const renewal=data.membership?.order?.billingStatus;
    const {membership:m}=await call(action,payload);
    if(!dialog.open)return;
    setMembership(m);
    const o=m.order;
    if(o?.billingStatus){
      showRenewal(dialog,o,m.renewing);
      return m;
    }
    if(!o||o.state==='paid'||o.state==='failed'){
      const previous=dialog.dataset.order;
      const paid=o?.state==='paid'&&(previous?o.key===previous:o.plan===payload.plan);
      if(action==='membership-retry'&&m.plans.some(p=>p.plan===m.retryPlan&&canSelect(m,p))){
        delete dialog.dataset.order;
        selectPlan(m.retryPlan,true);
        return m;
      }
      let notice='';
      if(stopping)notice='Otomatik yenileme kapatıldı.'+(o?.state==='paid'?' Ödenmiş döneminiz devam ediyor.':'');
      else if(paid)notice='Ödeme onaylandı. Yeni paketiniz etkin.';
      else if(renewal&&!o)notice='Yenileme ödemesi tamamlanmadı. Aboneliğiniz sona erdi. Dilerseniz yeni bir paket seçebilirsiniz.';
      else if(action==='membership-cancel')notice=previous?'Ödeme bağlantısı iptal edildi.':'Otomatik yenileme kapatıldı.';
      else if(previous||action==='membership-start')notice='Ödeme tamamlanmadı. Paketi yeniden seçebilirsiniz.';
      showPlans(dialog,m,notice);
      return m;
    }
    const url=checkoutUrl(o);
    if(dialog.dataset.order!==o.key||!$('#payment-state')){
      dialog.dataset.order=o.key;
      body.innerHTML=`<div class="member-summary"><strong>${escape(o.name)} · ${money(o.amountMinor)}</strong>
        <p>${o.recurring?'Aylık otomatik yenileme talebi':'Tek seferlik ödeme'}</p>${storageNotice(o)}</div>
        <p id="payment-state" role="status"></p>
        <div class="payment-actions">${btn('refresh-plan','Ödeme durumunu kontrol et','','light')}</div>`;
      dialog.scrollTop=0;
    }
    const state=$('#payment-state');
    state.textContent=action==='membership-retry'&&['pending','review'].includes(o.state)?
      'Ödeme sonucu henüz kesinleşmedi. İkinci kez ücret alınmaması için yeni bağlantı oluşturulmadı. Son kontrolden en az 20 saniye sonra yeniden deneyebilirsiniz.':
      o.state==='review'?'Ödemenizin sonucu henüz doğrulanmadı. Önceki işlemden ücret alınmadığı doğrulanınca yeniden deneyebilirsiniz.':
      o.state==='starting'?'Güvenli ödeme ekranı hazırlanıyor. Açılmazsa durumu yenileyin.':
      o.state==='open'&&url?'Kart bilgilerinizi yeni sekmede girin. Ödeme sonucu burada otomatik güncellenir.':
      'Banka onayı bekleniyor. Ödeme alınmadığı doğrulanırsa yeni bağlantı isteyebilirsiniz.';
    const retry=body.querySelector('[data-act=retry-plan]');
    if(o.canRequestRetry&&!retry)body.querySelector('.payment-actions').insertAdjacentHTML('afterbegin',
      btn('retry-plan','Ödenmediyse yeniden dene',o.key));
    if(!o.canRequestRetry)retry?.remove();
    const cancel=body.querySelector('[data-act=cancel-payment]');
    if(o.state==='open'&&!cancel)body.querySelector('.payment-actions').insertAdjacentHTML('beforeend',btn('cancel-payment','Ödemeyi iptal et',o.key,'link'));
    if(o.state!=='open')cancel?.remove();
    const manual=body.querySelector('[data-act=manual-plan]');
    if(o.recurring&&o.state==='open'&&oneTimeAvailable(m)){
      if(!manual)state.insertAdjacentHTML('afterend',btn('manual-plan','Kart kaydetmeden tek seferlik ödemeye geç',o.key,'link'));
    }else manual?.remove();
    const checkout=body.querySelector('#member-checkout');
    if(url&&o.state==='open'){
      if(!checkout)state.insertAdjacentHTML('afterend',checkoutButton(o));
    }else checkout?.remove();
    const resume=body.querySelector('.member-resume');
    if(url&&o.state==='pending'){
      if(resume?.href!==url){
        resume?.remove();
        state.insertAdjacentHTML('afterend',`<a class="member-resume" href="${url}" target="_blank" rel="noopener">Aynı ödemeye devam et ↗</a>`);
      }
    }else resume?.remove();
    if(o.state!=='review'&&!document.hidden&&attempt<75){
      billingTimer=setTimeout(()=>{if(dialog.open)membershipRequest('membership',{},attempt+1);},attempt<12?4500:10000);
    }
  }catch(e){
    if(!dialog.open)return;
    if(e.status===401){dialog.close();return handle(e);}
    if(!body.childElementCount)body.innerHTML=btn('plans','Tekrar dene');
    error.textContent=e instanceof TypeError?'Bağlantınızı kontrol edip tekrar deneyin.':e.message;
  }finally{dialog.removeAttribute('aria-busy');}
}
let chatTimer,mediaReader;
function clearChat(){
  clearTimeout(chatTimer);
  mediaReader?.abort();
  if(selectedRef())history.replaceState(null,'',location.pathname);
}
function assistantButton(j){
  return `<button type="button" class="ask-rnx" data-act="assistant" data-id="${j.id}"><span>${spark} RNX-Yardım-Agent</span><span>${aiLabel(j.aiState)} →</span></button>`;
}
function adminNotes(turns){
  if(!turns?.length)return '';
  return `<section class="ai-notes"><b>RNX-Yardım-Agent</b>${turns.map(t=>t.answer?`<details ${t===turns[0]?'open':''}><summary>${stamp(t.answered)} · ${smsLabel(t.sms)}</summary>
    <p>${escape(t.answer)}</p>${t.technical?'<b>Teknik ön değerlendirme</b><p>'+escape(t.technical)+'</p>':''}
    ${t.operator?'<b>Görüşme için öneri</b><p>'+escape(t.operator)+'</p>':''}</details>`:
    '<p>'+(pendingAi(t.state)?'Yanıt hazırlanıyor.':'Yanıt alınamadı. Müşteri tekrar deneyebilir.')+'</p>').join('')}</section>`;
}
async function openChat(j){
  clearTimeout(chatTimer);clearInterval(poll);
  mediaReader?.abort();
  history.replaceState(null,'',location.pathname+'#'+j.ref);
  screen.innerHTML=`<section id="chat" class="box" aria-label="Talebe özel sohbet">
    <div class="chat-top">${btn('closeChat','← Taleplerim','','light')}<span>Takip no · ${escape(j.ref)}</span></div>
    ${j.insuranceMinor?'<strong>Toplam '+money(j.amount)+'</strong>'+insuranceLine(j):''}
    <div class="chat-heading"><span>${spark}</span><div><h2 tabindex="-1">RNX-Yardım-Agent</h2>${escape(service(j.service))}</div></div>
    <p class="chat-info">Yapay zekâ yanıtları hatalı olabilir. Acil tehlikede 112’yi arayın.</p>
    <div id="chat-plan"></div>
    <div id="dialogue" role="log" aria-live="polite"><p>Sohbet yükleniyor…</p></div>
    <form id="compose" data-id="${j.id}" hidden>
      <label class="write-message">Mesajınız<textarea name="message" rows="2" maxlength="1200" placeholder="Bir ayrıntı ekleyin veya soru sorun…"></textarea></label>
      <div class="attachment" hidden><img alt="Eklenecek görsel"><span></span>${btn('removeImage','Kaldır','','link')}</div>
      <p class="chat-info" id="media-hint" aria-live="polite"></p>
      <label class="tick"><input type="checkbox" name="consent" required> RNX-Yardım-Agent’ın mesajımı, son yazışmalarımı ve varsa görselleri incelemesini, yanıt hazır olunca SMS almayı kabul ediyorum.</label>
      <p role="alert" id="chat-error"></p>
      <div class="chat-controls"><label class="pick">＋ Fotoğraf / video<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" aria-describedby="media-hint"></label>
      <button type="submit">Gönder →</button></div>
      <p class="chat-info">Kişisel bilgi eklemeyin. RNX yanıtı, işi kabul eden ekip teknik özeti görür. Görsellere 30 gün erişebilirsiniz.</p>
    </form></section>`;
  $('#chat h2').focus({preventScroll:true});$('#chat').scrollIntoView({block:'start'});
  const f=$('#compose');
  f.elements.photo.onchange=async()=>{
    const pick=f.elements.photo,file=pick.files[0];
    resetPhoto(f,false);if(!file)return;
    const button=f.querySelector('[type=submit]');
    const video=file.type.startsWith('video/');
    const reader=mediaReader=new AbortController();
    button.disabled=true;f.elements.consent.checked=false;
    $('#chat-error').textContent=video?'Video kareleri hazırlanıyor…':'Fotoğraf hazırlanıyor…';
    try{
      const jpeg=video?await videoFrames(file,reader.signal):await scalePhoto(file);
      if(!f.isConnected||file!==pick.files[0])return;
      f.dataset.media=video?'video':'photo';
      updateMediaHint(f,data.membership);
      $('.attachment img').src=jpeg;
      $('.attachment span').textContent=video?'Videodan 3 kare · 1 video hakkı':'1 fotoğraf';
      $('.attachment').hidden=false;$('#chat-error').textContent='';
    }catch{
      if(f.isConnected&&file===pick.files[0]){
        resetPhoto(f);
        $('#chat-error').textContent=video?'Video okunamadı. En fazla 30 saniyelik, 25 MB veya daha küçük bir MP4, MOV ya da WebM seçin.':'Fotoğraf okunamadı. 10 MB veya daha küçük bir JPEG, PNG ya da WebP seçin.';
      }
    }finally{
      if(mediaReader===reader)mediaReader=null;
      if(!pick.files[0]||file===pick.files[0])button.disabled=false;
    }
  };
  await refreshChat(f);
}
function resetPhoto(f,clear=true){
  mediaReader?.abort();
  if(clear)f.elements.photo.value='';
  f.querySelector('.attachment').hidden=true;
  f.querySelector('.attachment img').removeAttribute('src');
  delete f.dataset.media;delete f.dataset.client;
  updateMediaHint(f,data.membership);
}
function encodeJpeg(c){
  for(const q of [.8,.62,.45,.3]){
    const jpeg=c.toDataURL('image/jpeg',q);
    if(jpeg.startsWith('data:image/jpeg;base64,')&&jpeg.length<733300)return jpeg;
  }
  throw Error();
}
async function scalePhoto(file){
  if(file.size>10485760||!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error();
  const image=await createImageBitmap(file);
  try{
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    const scale=Math.min(1,1080/Math.max(image.width,image.height));
    c.width=Math.max(1,Math.round(image.width*scale));c.height=Math.max(1,Math.round(image.height*scale));
    ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
    return encodeJpeg(c);
  }finally{image.close();}
}
// Decode only on the device. The API receives a single JPEG, never audio or the source video.
async function videoFrames(file,signal){
  if(file.size>25*1024*1024||!/^video\/(mp4|webm|quicktime)$/.test(file.type))throw Error();
  const video=document.createElement('video'),url=URL.createObjectURL(file);
  video.muted=true;video.playsInline=true;video.preload='auto';
  function until(event,prepare){
    return new Promise((resolve,reject)=>{
      const cleanup=()=>{
        clearTimeout(timer);
        video.removeEventListener(event,done);video.removeEventListener('error',fail);
        signal.removeEventListener('abort',fail);
      };
      const done=()=>{cleanup();resolve();};
      const fail=()=>{cleanup();reject(Error());};
      const timer=setTimeout(fail,8000);
      video.addEventListener(event,done);video.addEventListener('error',fail);
      signal.addEventListener('abort',fail);
      if(signal.aborted)return fail();
      try{prepare();}catch{fail();}
    });
  }
  try{
    await until('loadedmetadata',()=>{video.src=url;});
    const {duration,videoWidth:w,videoHeight:h}=video;
    if(!(duration>0&&duration<=30&&w&&h))throw Error();
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    const scale=Math.min(1,640/Math.max(w,h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    const landscape=w>=h;
    c.width=landscape?width:3*width;c.height=landscape?3*height:height;
    for(let i=0;i<3;i++){
      await until('seeked',()=>{video.currentTime=duration*(.1+.4*i);});
      if(video.readyState<2)throw Error();
      ctx.drawImage(video,landscape?0:i*width,landscape?i*height:0,width,height);
    }
    return encodeJpeg(c);
  }finally{
    video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
  }
}
async function refreshChat(f){
  if(!f.isConnected)return;
  try{renderChat(f,await call('conversation',{id:Number(f.dataset.id)}));}
  catch(e){
    if(!f.isConnected)return;
    if(e.status===401)return handle(e);
    $('#dialogue').innerHTML='<p>Sohbet yüklenemedi.</p>'+btn('refreshChat','Yeniden yükle');
  }
}
function renderChat(f,{turns,membership}){
  if(!f.isConnected)return;
  clearTimeout(chatTimer);
  const last=turns.at(-1),waiting=pendingAi(last?.state);
  const thread=$('#dialogue');
  thread.innerHTML=turns.map(t=>`<div class="chat-message from-user"><b>Siz</b><time>${stamp(t.started)}</time>
    ${t.hasPhoto?'<img loading="lazy" alt="'+(t.isVideo?'Videodan seçilen 3 kare':'Paylaştığınız fotoğraf')+'" src="/api/merkez/chat-photo?turn='+t.id+'">':''}
    <p>${escape(t.question)}</p></div>${t.answer?`<div class="chat-message from-ai"><b>RNX-Yardım-Agent</b><time>${stamp(t.answered)}</time><p>${escape(t.answer)}</p></div>`:''}`).join('')||
    '<p>Talebinizle ilgili ilk sorunuzu yazın. Dilerseniz fotoğraf veya kısa video ekleyin.</p>';
  if(waiting){
    thread.insertAdjacentHTML('beforeend','<p class="thinking">'+spark+(last.state==='upload'?'Fotoğraf bekleniyor…':'Yanıt hazırlanıyor…')+'</p>');
    chatTimer=setTimeout(()=>refreshChat(f),3500);
  }else if(last&&!last.answer){
    thread.insertAdjacentHTML('beforeend','<p>'+(last.state==='limited'?'Günlük kapasite doldu. Yarın tekrar deneyebilirsiniz.':'Bu mesaja yanıt alınamadı. Talebiniz kayıtlı.')+'</p>'+btn('retryAi','Yanıtı tekrar iste',last.id));
  }
  f.dataset.after=last?.id||0;
  f.hidden=waiting;
  f.dataset.waiting=waiting?'1':'0';
  f.dataset.retry=last&&['failed','limited'].includes(last.state)?'1':'0';
  setMembership(membership||data.membership);
  if(turns.length>1)thread.scrollTop=thread.scrollHeight;
}
async function sendChat(f,retry){
  if(!retry&&data.membership?.exhausted)return membershipRequest();
  const error=$('#chat-error'),button=f.querySelector('button[type=submit]'),image=f.querySelector('.attachment img');
  error.textContent='';
  if(!f.elements.consent.checked){f.elements.consent.reportValidity();return;}
  const message=f.elements.message.value.trim(),photo=image.getAttribute('src')?.split(',')[1];
  if(!retry&&f.elements.photo.files.length&&!photo){error.textContent='Görsel hazırlanıyor.';return;}
  if(!retry&&!message&&!photo){error.textContent='Mesaj yazın, fotoğraf veya video seçin.';return;}
  const id=Number(f.dataset.id);
  f.dataset.client ||= crypto.randomUUID().replaceAll('-','');
  const payload=retry?{id,turn:retry,consent:true}:{id,consent:true,after:Number(f.dataset.after),message,client:f.dataset.client};
  if(!retry&&photo)payload[f.dataset.media==='video'?'video':'photo']=photo;
  button.disabled=true;button.textContent='Gönderiliyor…';
  f.elements.message.readOnly=true;f.elements.photo.disabled=true;
  try{
    const response=await call(retry?'retry-ai':'ask',payload);
    if(!retry){resetPhoto(f);f.elements.message.value='';f.elements.consent.checked=false;}
    renderChat(f,response);
  }catch(e){
    if(e.status===401)throw e;
    if(e.status===402){
      await refreshChat(f);
      if(f.isConnected)return membershipRequest();
      return;
    }
    if(e.status===409)await refreshChat(f);
    error.textContent=e instanceof TypeError?'Bağlantınızı kontrol edip tekrar deneyin.':e.message;
  }finally{
    button.disabled=false;button.textContent='Gönder →';f.elements.message.readOnly=false;f.elements.photo.disabled=false;
  }
}

function customer(offerRef,quiet){
  if(tab==='Arkadaşını davet et'){
    screen.innerHTML=`<section class="box"><h2>Davet bağlantınız</h2><p>Arkadaşınız bağlantınızı açarak başvurduğunda davet kodunuz eklenir. İndirim aktif kampanya koşullarına bağlıdır.</p>${data.ref?'<a href="https://wa.me/?text='+encodeURIComponent('RNX Yardım · https://rnxyardim.com/?davet='+data.ref)+'">WhatsApp ile paylaş ↗</a> · '+escape(data.ref):btn('invite','Bağlantı oluştur')}</section>`;return;
  }
  const requested=selectedRef(),target=requested&&data.jobs.find(j=>j.ref===requested);
  if(target)return openChat(target);
  if(requested&&!data.claim)inform('Bu talep hesabınızda bulunamadı. Talepte kullandığınız numarayla giriş yapın.');
  const claim=data.claim?'<form class="box" data-form="claim"><h2>Talebinizi ekleyin</h2><p>Talebiniz alındığında ekranda veya bilgilendirme SMS’inde gördüğünüz takip numarasını girin.</p>'+input('Takip numarası','ref',requested||'','placeholder="RNX-123456" autocomplete="off" required maxlength="20"')+'<button>Talebi görüntüle</button></form>':'';
  const history=data.past?.length?`<details class="box past" ${data.jobs.length?'':'open'}><summary>Geçmiş taşıma talepleri (${data.past.length})</summary><p>Bu kayıtlara ait canlı durum bilgisi bulunmuyor.</p>${data.past.map(j=>`<div class="row"><strong>Takip no: ${escape(j.ref)}</strong><small>${time(j.created)}</small></div>`).join('')}</details>`:'';
  const pins=data.jobs.filter(j=>j.live_lat!=null);
  const wa='https://wa.me/905425318856?text=';
  const selected=offerRef&&data.jobs.find(j=>j.ref===offerRef&&j.verified&&j.offer);
  const priority=j=>j===selected?2:Number(activeOffer(j));
  const jobs=[...data.jobs].sort((a,b)=>priority(b)-priority(a));
  screen.innerHTML='<div id="account-plan">'+usage(data.membership)+'</div>'+claim+(pins.length?'<h2>Ekibin son konumu</h2><div id="map"></div>':'')+`<div class="grid">${jobs.map(j=>`<article class="box"${j===selected?' id="teklif-'+offerRef+'" tabindex="-1" aria-label="'+offerRef+' numaralı talebin güncel teklifi"':''}>${title(j)}
    ${customerOffer(j)}
    ${activeOffer(j)?'':`<h3>${j.grandTotalMinor!=null?'Sigorta dahil toplam · ':j.serviceFeeMinor||j.serviceMode?'Toplam · ':j.policyMinor?'Taşıma · ':''}${money(j.grandTotalMinor??j.amount)} ${j.collected&&!j.serviceFeeMinor&&!j.serviceMode?'· Tahsil edildi':''}</h3>`}
    ${feeLine(j)}${insuranceLine(j)}${policyLine(j)}
    <a href="${wa+encodeURIComponent('Merhaba, '+j.ref+' numaralı talebimin durumunu öğrenmek istiyorum.')}">WhatsApp ile sor ↗</a>
    ${assistantButton(j)}
    ${j.stage==='bitti'&&j.verified?(j.rating?'<p>Değerlendirmeniz · '+j.rating+'/5</p>':`<form data-form="review" data-id="${j.id}"><h3>Hizmetten memnun kaldınız mı?</h3>
    <label>Puanınız<select name="rating" required><option value="">Seçin</option>${[5,4,3,2,1].map(n=>'<option value="'+n+'">'+'★'.repeat(n)+'</option>').join('')}</select></label>
    <label>Yorumunuz<textarea name="review" maxlength="450"></textarea></label><p>Yorumunuz adınız olmadan yayımlanabilir. Kişisel bilgi yazmayın.</p><button>Değerlendir</button></form>`):''}
    </article>`).join('')||(claim||history?'':empty('Bu cep telefonu numarasına kayıtlı talep bulunamadı. Talep verirken kullandığınız numarayla giriş yaptığınızı kontrol edin.'))}</div>`+history;
  if(offerRef&&!quiet){
    if(!selected)inform('Bu teklif hesabınızda bulunamadı. Talepte kullandığınız numarayla giriş yapın.');
    else{
      const card=$('#teklif-'+offerRef);
      card.focus({preventScroll:true});
      // Wait for the login keyboard to close. Never jump back on a background refresh.
      requestAnimationFrame(()=>{
        if(document.activeElement===card)card.scrollIntoView({block:'start',behavior:'instant'});
      });
    }
  }
  observeOfferPrices();
  if(pins.length)return plot(pins.map(j=>[j.live_lat,j.live_lon,j.ref,'#00885d']));
}
function teamView(){
  if(tab==='Yeni başvuru'){
    screen.innerHTML=`<form id="join" class="box login"><h2>İş ortağı başvurusu</h2>
      ${input('Adınız ve soyadınız veya firma adı','name','','required minlength="3" maxlength="100"')}
      <p>Başvurunuzda SMS ile doğruladığınız cep telefonu kullanılır.</p>
      ${input('E-posta (isteğe bağlı)','email','','type="email" maxlength="254" autocomplete="email" placeholder="adiniz@ornek.com"')}
      <label>Hizmet ve bölge<select name="site" required>${siteChoices()}</select></label>
      ${input('Çalışma saatleri ve hizmet kapsamı (isteğe bağlı)','schedule','','maxlength="160" placeholder="Örn. Hafta içi 9–18, montaj"')}
      <div class="quote-locations" data-service-location><div class="quote-stop" data-quote-stop="service">
      <div class="route-actions"><button type="button" data-quote-gps>Konumumu kullan</button><button type="button" data-quote-map>Haritadan seç</button></div>
      <input type="hidden" name="serviceCoords"><input type="hidden" name="serviceLabel"><p data-selection></p><p data-quote-status></p></div></div>
      <p>İletişim, çalışma ve konum bilgileriniz başvurunun değerlendirilmesi ve iş eşleştirmesi için kullanılır.</p><button>Başvuruyu ilet</button></form>`;
    const s=document.createElement('script');s.src='/rota/transport-ui.js';document.body.append(s);
    $('#join select').onchange=()=>{document.body.dataset.region=data.sites.find(s=>s.site===$('#join select').value)?.area;};
    $('#join select').onchange();return;
  }
  const {partners,jobs}=data;
  if(tab==='Profilim'){
    screen.innerHTML='<div class="grid">'+partners.map(p=>`<article class="box"><div class="row"><h3>${escape(service(p.service))}</h3>${stage(p.status)}</div><p>Takip no: <strong>${escape(p.reference)}</strong></p><p>${escape(p.name)} · ${escape(p.address)}</p>
      ${p.status==='onay'?`<form data-form="availability" data-id="${p.id}">${input('Çalışma saatleri','schedule',p.schedule,'maxlength="160"')}${check('8 saat boyunca müsaitim','available',p.available&&p.active_until>now())}<button>Durumumu güncelle</button></form>`:
      p.hasFile?'Belge yüklendi.':p.status==='yeni'?`<form data-form="document" data-id="${p.id}"><label>Mesleki yeterlilik belgesi (isteğe bağlı)<input type="file" required accept=".pdf,image/jpeg,image/png" name="file"></label><p>En fazla 4 MB. Kimlik veya banka bilgisi eklemeyin. Belgeye 30 gün süreyle erişilebilir.</p><button>Belge yükle</button></form>`:''}</article>`).join('')+'</div>';return;
  }
  const done=jobs.filter(j=>j.stage==='bitti');
  screen.innerHTML=strip({'Son işlerde tamamlanan':done.length,'Bekleyen hakediş':money(done.filter(j=>!j.settled&&(!j.serviceFeeMinor&&!j.serviceMode||j.collected&&!feeReview(j))).reduce((a,j)=>a+(share(j)||0),0)),'Ödenen':money(done.filter(j=>j.settled).reduce((a,j)=>a+(share(j)||0),0))})+
    (watch?btn('stop','Konum paylaşımını durdur'):'')+`<div class="grid">${jobs.map(j=>`<article class="box">${title(j)}<p>${j.insuranceMinor||j.serviceFeeMinor?'Toplam':'Hizmet'} ${money(j.amount)} · Payınız ${feeReview(j)?'İnceleniyor':money(share(j))}</p>
    ${feeLine(j)}${insuranceLine(j)}${j.insuranceMinor?'<p>Payınız yalnızca taşıma bedelinden hesaplanır.</p>':''}
    <p class="call-brief"><b>Görüşme özeti</b><br>${escape([j.urgent?'Acil':null,j.callback?'Geri arama':null,service(j.service),j.region,j.appointment?.replace('T',' '),j.message?.split('\n').at(-1)?.slice(0,160)].filter(Boolean).join(' · '))}</p>
    <p>${escape(j.address)} ${link(j.lat,j.lon)}</p><p>${escape(j.contact)} ${escape(j.message)}</p>
    ${j.technical?'<div class="ai-notes"><b>RNX-Yardım-Agent · Teknik ön değerlendirme</b><p>'+escape(j.technical)+'</p></div>':''}
    ${feeReview(j)?'':j.stage==='teklif'?btn('accept','Kabul et',j.id)+btn('reject','Reddet',j.id,'light'):j.stage==='kabul'?btn('drive','Yola çıktım',j.id):j.stage==='yolda'?btn('arrive','Adrese ulaştım',j.id):j.stage==='sahada'?btn('finish','Tamamlama onayı iste',j.id):''}
    ${['sahada','yolda'].includes(j.stage)&&!watch?btn('live','Canlı konumumu paylaş',j.id,'light'):''}</article>`).join('')||empty('Bekleyen iş yok. Profilim bölümünden müsaitliğinizi güncelleyebilirsiniz.')}</div>`;
}
async function accountScreen(){
  const profile=await call('profile');
  if(!mine||tab!=='Hesabım')return;
  const states={open:'Ödeme bekliyor',starting:'Ödeme başlatıldı',pending:'Banka onayı bekleniyor',paid:'Ödendi',failed:'Tamamlanmadı'};
  const payments=profile.payments?.map(p=>`<article class="box">
    <div class="row"><strong>${escape(states[p.status]||'Kontrol ediliyor')}</strong><strong>${money(p.amountMinor)}</strong></div>
    <p>${escape(p.site)} · ${time(p.created)}</p>
    ${p.refundedMinor?`<p>İade edilen ${money(p.refundedMinor)} · Net tahsilat ${money(p.paidMinor-p.refundedMinor)}</p>`:''}</article>`).join('');
  screen.innerHTML=`<section class="box"><h2>Doğrulanmış telefonum</h2>
    <p><strong>${escape(profile.phoneHint)}</strong> · ${profile.devices} kayıtlı tarayıcı</p>
    <p>Bu numarayla RNX Yardım sitelerinde talep oluştururken doğrulamanızı bir yıl hatırlarız. Hesap ve kayıtlı kart erişimi için 8 saat sonra yeniden SMS gerekir.</p>
    <div class="row">${btn('tab','Kartlarım','Kartlarım','light')}
    ${profile.devices?btn('forget-devices','Tüm tarayıcıları unut','','light'):''}</div>
    </section><section class="box service-history"><h2>Servis ödemelerim</h2>
    <p>RNX Payment ile bu hesaba bağlanan son 20 servis ücreti işlemi.</p>
    ${payments||empty(profile.payments?'Henüz ödeme kaydı yok.':'Ödemeler şu anda görüntülenemiyor.')}</section>`;
}
function savedCardPanel({cards,canSave}){
  return `<section class="box"><h3>RNX kart kasası</h3>
    ${cards.map(c=>`<div class="row"><strong>•••• ${escape(c.last4)}</strong>
      ${btn('remove-saved-card','Kartı kaldır',c.id,'light')}</div>`).join('')||empty('Kasada kayıtlı kartınız yok.')}
    ${canSave?`<p>Kart bilgilerinizi ayrı bir ekranda girip kayda onay verebilirsiniz. Kart eklemek ödeme veya abonelik başlatmaz. Bu işlem kartın size ait olduğunu doğrulamaz.</p>
      ${btn('start-saved-card','Kart ekle')}`:'<p>Yeni kart kaydı şu anda kapalı.</p>'}
  </section>`;
}
async function startSavedCard(){
  const {ticket}=await call('start-saved-card');
  if(!mine||tab!=='Kartlarım')return;
  if(typeof ticket!=='string'||!/^sc_[a-f0-9]{64}$/.test(ticket))throw Error('Kart kayıt ekranı açılamadı.');
  // Keep the one-time handoff out of URLs and browser storage. The hosted
  // page alone collects card fields and asks for authorization to save.
  const form=document.createElement('form'),field=document.createElement('input');
  form.method='post';form.action='https://kasa.rnxyardim.com/cards/new';
  form.target='_top';form.hidden=true;form.autocomplete='off';
  field.type='hidden';field.name='ticket';field.value=ticket;
  form.append(field);document.body.append(form);
  try{form.submit();}finally{field.value='';form.remove();}
}
async function walletScreen(cardId){
  const result=cardId ? await call('remove-card',{cardId,confirm:true}) : await call('cards');
  if(!mine||tab!=='Kartlarım')return;
  const status={
    checking:'Kart kaydı için ödeme sonucu ve kart doğrulaması bekleniyor. Yeni bir ödeme başlatmayın.',
    failed:'Son ödeme tamamlanamadığı için yeni kart kaydedilmedi.',
    unconfirmed:'Ödemeniz alındı ancak kart kaydı doğrulanamadı. Kartı kaydetmek için aynı ödemeyi tekrarlamayın.'
  }[result.enrollment];
  const legacy=result.legacyUnavailable?'<p>Ödeme sırasında kaydedilen kartlar şu anda görüntülenemiyor.</p>':`
    <p>${result.canSave===false?'Yeni kart kaydı şu an kapalı. Kartınızı kaydetmeden ödeme yapabilirsiniz.':'Ödeme sırasında kaydetmeyi seçtiğiniz kartlar doğrulamadan sonra burada görünür. Her servis ücreti için yeniden onayınız gerekir.'}</p>
    ${status?'<p role="status">'+escape(status)+'</p>':''}
    ${result.enrollment==='checking'?btn('tab','Durumu yenile','Kartlarım','light'):''}
    ${result.cards.length ? result.cards.map(c=>`<div class="row"><strong>${escape(c.brand)} · •••• ${escape(c.last4)}</strong>
      ${btn('remove-card','Kartı kaldır',c.id,'light')}</div>`).join('') : empty('Kayıtlı kartınız yok.')}
    ${result.cards.length||result.canSave?'<p>RNX Payment kart referansını şifreleyerek saklar. Yalnızca marka ve son dört hane gösterilir. Kart kaldırmak üyeliklerin otomatik yenileme talimatlarını değiştirmez.</p>':''}`;
  const back=btn('tab','Taleplerime dön','Taleplerim','light');
  screen.innerHTML=result.saved?`<h2>Kayıtlı kartlarım</h2><div class="grid">${savedCardPanel(result.saved)}
    <section class="box"><h3>Ödeme sırasında kaydedilen kartlar</h3>${legacy}</section></div>${back}`:
    `<section class="box"><h2>Kayıtlı kartlarım</h2>${legacy}${back}</section>`;
  if(cardId)inform(result.pending?'Kart kullanıma kapatıldı. Sağlayıcıdan silinmesi bekleniyor.':
    result.deleted?'Kart kaldırıldı.':'Kart zaten kaldırılmış.');
}
async function load(quiet=false){
  if($('#offer-payment')||quiet&&$('#members'))return;
  mediaReader?.abort();
  clearInterval(poll);
  if(!quiet){menu();screen.innerHTML='<p>Yükleniyor…</p>';}
  if(map){map.remove();map=null;}
  if(mine&&tab==='Hesabım')return accountScreen();
  if(mine&&tab==='Kartlarım')return walletScreen();
  if(admin&&tab==='Reklam ve SEO')return reports();
  const offerRef=selectedOfferRef();
  const fresh=await call(admin?(tab==='Tarifeler'?'settings':'board'):team?'team':'mine',
    {before,ticket:!admin&&!quiet?readTicket():undefined,offerRef});
  if(mine&&offerRef!==selectedOfferRef())return quiet?undefined:load();
  if(!admin&&!quiet)keepTicket(null);
  if($('#offer-payment')||quiet&&(busy||$('#members')||screen.querySelector('form[data-editing],#chat')))return;
  if(quiet&&admin&&fresh.jobs.some(j=>j.stage==='yeni'&&!data.jobs.some(x=>x.id===j.id)))inform('Yeni bir talep alındı.');
  if(team){
    const offers=fresh.jobs.filter(j=>j.stage==='teklif').map(j=>j.id);
    if(seen&&offers.some(id=>!seen.includes(id))){
      inform('Yeni bir iş teklifi var.');
      if(window.Notification?.permission==='granted')try{new Notification('RNX Yardım',{body:'Yeni bir iş teklifiniz var.'})}catch{}
    }
    seen=offers;
    if(!fresh.partners.length&&tab==='İşlerim'){tab='Yeni başvuru';menu();}
  }
  data=fresh;
  if(map){map.remove();map=null;}
  if(admin){if(tab==='Tarifeler')settings();else await board();}
  else if(team)teamView();else await customer(offerRef,quiet);
  if($('#chat'))return;
  if(['İşlerim','Taleplerim','Harita','Genel bakış'].includes(tab))poll=setInterval(()=>{
    if(!busy&&!document.hidden&&!screen.querySelector('input:focus,select:focus,textarea:focus,form[data-editing]'))load(true).catch(handle);
  },20000);
}
function handle(e){if(e.status===401&&!admin)return login(e.pending);inform(e.message);}
async function stop(){
  if(!watch)return;
  const w=watch;watch=null;navigator.geolocation.clearWatch(w.num);
  await call('live',{...w.job,coords:null}).catch(()=>{});
}
function live(j){
  if(!navigator.geolocation||!confirm('Bu iş için konumunuz, panel açıkken müşteri ve operasyon ekibiyle paylaşılacak. Başlatılsın mı?'))return;
  let last=0;
  const w={job:{id:j.id,partner:j.partner}};
  watch=w;
  w.num=navigator.geolocation.watchPosition(async p=>{
    if(w!==watch||now()-last<12)return;
    last=now();
    try{await call('live',{...w.job,coords:[p.coords.latitude,p.coords.longitude]});}catch(e){await stop();handle(e);}
  },async()=>{await stop();inform('Konum paylaşımı durdu. Konum izninizi kontrol edin.');},{enableHighAccuracy:true,maximumAge:10000});
  inform('Konum paylaşımı açık.');
}
window.addEventListener('pagehide',()=>{
  for(const field of screen.querySelectorAll('[data-owner-id]'))field.value='';
  if(watch){navigator.geolocation.clearWatch(watch.num);watch=null;}
});
async function action(key,val){
  if(mine&&tab==='Hesabım'&&key==='forget-devices'){
    if(confirm('Tüm tarayıcılarda yeni hizmet talepleri için tekrar SMS doğrulaması gerekecek. Mevcut hesap oturumları açık kalacak. Devam edilsin mi?')){
      await call('forget-devices',{confirm:true});
      await accountScreen();
      inform('Kayıtlı tarayıcılar unutuldu.');
    }
    return;
  }
  if(mine&&tab==='Kartlarım'&&key==='remove-card'){
    if(confirm('Seçtiğiniz kart kayıtlı kartlarınızdan kaldırılsın mı?'))await walletScreen(val);
    return;
  }
  if(mine&&tab==='Kartlarım'&&key==='start-saved-card')return startSavedCard();
  if(mine&&tab==='Kartlarım'&&key==='remove-saved-card'){
    if(!confirm('Seçtiğiniz kart RNX kart kasasından silinsin mi?'))return;
    const result=await call(key,{cardId:val,confirm:true});
    await walletScreen();
    inform(result.deleted?'Kart RNX kart kasasından silindi.':'Kart silinemedi. Güncel listeyi kontrol edin.');
    return;
  }
  const id=Number(val);
  if(admin&&key==='offer-copy'){
    const field=$('#offer-url'),status=$('#copy-status');
    try{await navigator.clipboard.writeText(field.value);status.textContent='Bağlantı kopyalandı.';}
    catch{field.focus();field.select();status.textContent='Seçilen bağlantıyı kopyalayın.';}
    return;
  }
  if(admin&&(key==='offer-resend'||key==='offer-refresh')){
    const f=$('#update'),jobId=+f.dataset.id;
    if((f.dataset.editing||$('[data-form=offer-publish][data-editing]'))&&
      !confirm('Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))return;
    if(key==='offer-refresh')return detail(jobId,true);
    const b=$('[data-act=offer-resend]');
    if(!b||b.disabled||!confirm('Aynı teklif için müşteriye yeni bir tek kullanımlık SMS bağlantısı gönderilsin mi? Önceki bağlantı ve bu bağlantıyla açılan teklif oturumu geçersiz olacak.'))return;
    b.disabled=true;
    b.textContent='Gönderim kontrol ediliyor…';
    let reply,error;
    try{
      reply=await call(key,{id:jobId,revision:+f.dataset.revision,offerId:id,resendCount:+b.dataset.count});
    }catch(e){error=e;}
    // A rejected retry can mean that the payment was just confirmed.
    // Refresh from the server before ever re-enabling this command.
    try{await detail(jobId,true);}
    catch{
      b.textContent='Önce durumu yenileyin';
      return inform((error?.message||offerSms(reply?.offer?.smsState))+' Ekran güncellenemedi. Tekrar göndermeden önce durumu yenileyin.');
    }
    if(error)throw error;
    return $('[data-offer-sms]')?.focus({preventScroll:true});
  }
  if(admin&&key==='offer-withdraw'){
    const f=$('#update');
    if(!confirm('Teklif müşterinin onayına kapatılacak. Geri çekilsin mi?'))return;
    if(f.dataset.editing&&!confirm('Takip formunda kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))return;
    await call(key,{id:+f.dataset.id,revision:+f.dataset.revision,offerId:id});
    await detail(+f.dataset.id);
    return inform('Teklif geri çekildi.');
  }
  if(mine&&['offer-decline','offer-status'].includes(key)){
    const job=data.jobs.find(j=>j.id===id);
    if(!job||!activeOffer(job))return;
    if(key==='offer-status')return offerCheckout(job,key);
    if(job.offer.status!=='offered'||!confirm(money(job.offer.totalMinor)+' tutarındaki teklif reddedilsin mi?'))return;
    await call(key,{id,offerId:job.offer.id});
    await load();return inform('Teklifi reddettiniz. Ödeme başlatılmadı.');
  }
  if(mine&&key==='plans')return membershipRequest();
  if(mine&&key==='refresh-plan')return membershipRequest('membership-recheck');
  if(mine&&key==='retry-plan'){
    const order=data.membership?.order;
    if(!order?.canRequestRetry||order.billingStatus||order.key!==val)return;
    if(!confirm('Önceki işleminiz kontrol edilecek. Ödeme alınmadıysa eski bağlantı kapatılacak ve yeni ödeme için tekrar onayınız istenecek. Devam edilsin mi?'))return;
    return membershipRequest('membership-retry',{key:val,confirm:true});
  }
  if(mine&&key==='choose-plan')return selectPlan(val);
  if(mine&&key==='manual-plan'){
    const order=data.membership?.order;
    if(!order?.recurring||order.state!=='open'||order.key!==val||!oneTimeAvailable(data.membership))return;
    if(!confirm('Aylık yenilemeli ödeme bağlantısı iptal edilsin mi? Tek seferlik ödeme için paketi tekrar onaylamanız gerekir.'))return;
    // A pending payment may have won the race. Only the server can reopen
    // selection, and the new form requires the customer's explicit consent.
    const updated=await membershipRequest('membership-cancel',{key:val,confirm:true});
    if(updated&&!updated.order&&updated.plan==='free'&&oneTimeAvailable(updated))selectPlan(order.plan);
    return;
  }
  if(mine&&key==='cancel-payment'){
    if(confirm('Bu ödeme bağlantısını iptal etmek istiyor musunuz?'))return membershipRequest('membership-cancel',{key:val,confirm:true});
    return;
  }
  if(mine&&key==='cancel-renewal'){
    const note=data.membership?.order?.billingStatus?'Yeni bir tahsilat denenmez. Başlatılmış işlemler sonuçlanabilir.':'Dönem sonuna kadar üyeliğiniz devam eder.';
    if(confirm('Otomatik yenilemeyi kapatmak istiyor musunuz? '+note))return membershipRequest('membership-cancel',{key:val,confirm:true});
    return;
  }
  if(key==='policy-cancel'){
    if(!confirm('Yalnızca sigorta talebiniz iptal edilecek. Taşıma siparişiniz değişmeyecek. Devam edilsin mi?'))return;
    await call(key,{id});
    await load();return inform('Sigorta talebiniz iptal edildi.');
  }
  if(key==='assistant')return openChat(data.jobs.find(j=>j.id===id));
  if(key==='refreshChat')return refreshChat($('#compose'));
  if(key==='retryAi')return sendChat($('#compose'),id);
  if(key==='removeImage')return resetPhoto($('#compose'));
  if(key==='closeChat'||key==='tab'||key==='logout')clearChat();
  if(key==='tab'){
    if(mine&&location.hash==='#kartlarim'&&val!=='Kartlarım')history.replaceState(null,'',location.pathname+location.search);
    tab=val;before=undefined;filter='';search='';
  }
  if(key==='changePhone'){login();$('#login [name=phone]').focus();return;}
  if(key==='resend')return submitLogin($('#login'),true);
  if(key==='logout'){await stop();await call('logout');return location.reload();}
  if(key==='older')before=id;
  if(key==='newest')before=undefined;
  if(key==='detail')return detail(id);
  if(key==='check-fee'){
    if($('#update')?.dataset.editing&&!confirm('Kaydedilmemiş değişiklikler silinecek. İade durumu yenilensin mi?'))return;
    await call(key,{id});
    await detail(id);inform('RNX Payment iade durumu güncellendi.');return;
  }
  if(key==='invite')await call(key);
  if(key==='maps'||key==='audit'){
    if(!confirm(key==='maps'?'Güncel site haritaları Search Console’a gönderilsin mi?':'Listedeki her sayfa için Google denetim kotası kullanılacak. Devam edilsin mi?'))return;
    let start=0,total;
    do{
      const r=await call(key,{start});start=r.done;total=r.total;
      inform('İşlenen adres · '+start+' / '+total);
    }while(start<total);
    return load();
  }
  if(key==='googleCost'){
    const r=await call(key,{month});
    document.querySelector('[data-channel=google] input').value=(r.amount/100).toFixed(2);
    inform('Tutar getirildi. Kontrol edip Kaydet’e basın.');return;
  }
  if(key==='vision'){
    const r=await call(key,{id});$('#summary').textContent='Ön değerlendirme · '+r.summary;return;
  }
  if(key==='assign'){
    const f=$('#update');
    if(!confirm('Seçtiğiniz ekibe iş teklifi iletilsin mi?'))return;
    await call('assign',{id:+f.dataset.id,revision:+f.dataset.revision,partner:id});
  }
  if(key==='notify'){
    if(!window.Notification)return inform('Bu cihazda panel açıkken yeni işler ekranda görünür.');
    const ok=await Notification.requestPermission();return inform(ok==='granted'?'Panel açıkken bildirim alacaksınız.':'Bildirim izni verilmedi.');
  }
  if(key==='stop')await stop();
  if(['accept','reject','drive','arrive','finish','live'].includes(key)){
    const job=data.jobs.find(j=>j.id===id);
    if(key==='live')live(job);
    else{
      if(['accept','reject','finish'].includes(key)&&!confirm('İş durumunu güncellemek istiyor musunuz?'))return;
      if(key==='finish')await stop();
      await call('progress',{id,revision:job.revision,partner:job.partner,move:key});
    }
  }
  await load();
}
const minor=s=>s===''?null:Math.round(Number(s)*100);
async function save(f){
  const key=f.id||f.dataset.form,id=Number(f.dataset.id),v=Object.fromEntries(new FormData(f));
  if(admin&&key==='offer-publish'){
    if(!f.reportValidity())return;
    const totalMinor=minor(v.total),commissionBps=minor(v.commission);
    if(!Number.isSafeInteger(totalMinor)||totalMinor<100000||totalMinor>100000000)
      return inform('1.000 TL ile 1.000.000 TL arasında bir tutar girin.');
    if($('#update').dataset.editing&&!confirm('Takip formunda kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))return;
    if(!Number.isSafeInteger(commissionBps)||commissionBps<0||commissionBps>10000)
      return inform('Komisyon oranını %0 ile %100 arasında girin.');
    if(!confirm('Müşterinin ödeyeceği toplam '+money(totalMinor)+'\nRNX hizmet komisyonu %'+(commissionBps/100).toLocaleString('tr-TR')+
      '\n'+offerSplit(totalMinor,commissionBps)+'\n\nTeklif Taleplerim ekranında yayınlansın ve tek kullanımlık bağlantısı müşteriye SMS ile gönderilsin mi?'))return;
    const reply=await call(key,{id,revision:+f.dataset.revision,totalMinor,commissionBps,note:v.note.trim()});
    const published='Teklif yayınlandı. '+offerSms(reply.offer?.smsState);
    try{await detail(id);}
    catch{return inform(published+' Ekran güncellenemedi. Tekrar yayınlamadan önce talebi yenileyin.');}
    return inform(published);
  }
  if(mine&&key==='offer-start'){
    const job=data.jobs.find(j=>j.id===id);
    if(job?.offer?.status!=='offered'||!v.accept||!f.reportValidity())return;
    return offerCheckout(job,key);
  }
  if(mine&&key==='subscribe'){
    if(!f.reportValidity())return;
    const replaceKey=f.dataset.replace,recurring=!!v.recurring;
    const m=data.membership,p=m.plans.find(x=>x.plan===f.dataset.plan);
    if(!canSelect(m,p)||p.amountMinor!==Number(f.dataset.amount)||
        (recurring&&(!renewalAvailable(m,p)||v.recurring!==m.renewalProvider||replaceKey))||(!recurring&&!oneTimeAvailable(m)))
      return showPlans($('#members'),m,'Ödeme seçenekleri değişti. Lütfen paketinizi yeniden seçin.');
    return membershipRequest('membership-start',{plan:f.dataset.plan,amountMinor:Number(f.dataset.amount),consent:true,
      recurring,...(recurring?{renewalProvider:v.recurring}:{}),...(replaceKey?{replaceKey}:{})});
  }
  if(key==='policy-purchase'){
    const field=f.querySelector('[data-owner-id]'),job=data.jobs.find(j=>j.id===id);
    if(!job?.policyVersion||!v.confirmed||!f.reportValidity())return;
    const request=call(key,{id,version:job.policyVersion,ownerId:field.value,confirmed:true});
    field.value='';
    await request;await load();
    return inform('Sigorta siparişiniz onaylandı. Prim, poliçe tesliminde RNX’e ayrıca ödenir.');
  }
  if(key==='login')return submitLogin(f);
  if(key==='compose')return sendChat(f);
  if(key==='update'){
    if($('[data-form=offer-publish][data-editing]')&&!confirm('Teklif formundaki kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))return;
    if(f.elements.amount.hasAttribute('data-agreed')&&v.amount&&!confirm('Müşteriyle anlaşılan toplam '+money(minor(v.amount))+' olarak kaydedilsin mi? Bu tutar sonradan değiştirilemez.'))return;
    if((v.collected||v.settled||v.apply||v.stage==='iptal'||v.stage==='bitti')&&!confirm('Durum ve mali kayıtlar kaydedilsin mi?'))return;
    await call('update',{...v,id,amount:minor(v.amount),revision:+f.dataset.revision});
  }else if(key==='rate')await call(key,{...v,base:minor(v.base),unit:minor(v.unit),commission:minor(v.commission)});
  else if(key==='promo')await call(key,{...v,percent:+v.percent});
  else if(key==='spend')await call(key,{amount:minor(v.amount),month,channel:f.dataset.channel});
  else if(key==='availability')await call(key,{...v,partner:id});
  else if(key==='document')await call(key,{},v.file,{'X-Partner':String(id)});
  else if(key==='join'){
    const r=await call(key,{...v,coords:JSON.parse(v.serviceCoords||'null'),address:v.serviceLabel});
    tab='Profilim';await load();return inform((r.duplicate?'Bu hizmet için başvurunuz zaten kayıtlı.':'Başvurunuz alındı. İnceleme sonrasında sizi telefonla arayacağız.')+' Takip no: '+r.reference);
  }else if(key==='review')await call(key,{...v,id,rating:+v.rating});
  else if(['inspect','approve','claim'].includes(key))await call(key,{...v,id});
  else return;
  await load();if(!$('#chat'))inform('Kaydedildi.');
}
async function task(fn){
  if(busy)return;busy=true;inform('');document.body.setAttribute('aria-busy','true');
  try{await fn();}catch(e){handle(e);}finally{busy=false;document.body.removeAttribute('aria-busy');}
}
if(ticketView){startTicketView();return;}
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-act]');if(b)task(()=>action(b.dataset.act,b.dataset.id));
});
document.addEventListener('submit',e=>{
  if(mine&&e.target.id==='member-checkout')return;
  e.preventDefault();task(()=>save(e.target));
});
document.addEventListener('input',e=>{
  const f=e.target.form;
  if(f)f.dataset.editing='1';
  if(f?.dataset.form==='offer-publish'&&['total','commission'].includes(e.target.name))previewOffer(f);
  if(f?.id==='compose'&&e.target.name==='message')delete f.dataset.client;
  if(e.target.name==='phone'&&f?.id==='login'&&!f.dataset.challenge&&f.dataset.retry){
    delete f.dataset.retry;
    $('#login-error').textContent='';
    tickLogin(f);
  }
  if(['query','filter'].includes(e.target.id)){search=$('#query').value;filter=$('#filter').value;$('#list').innerHTML=table(filtered());}
});
document.addEventListener('change',e=>{
  if(e.target.id==='site-select')rateFields();
  if(e.target.id==='month'){month=e.target.value;task(()=>reports());}
});
if(!admin&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
if(mine)window.addEventListener('hashchange',()=>{clearTimeout(chatTimer);tab=customerTab();task(()=>load());});
if(mine)window.addEventListener('pageshow',e=>{if(e.persisted&&tab==='Kartlarım')task(()=>load());});
task(()=>load());
})();
