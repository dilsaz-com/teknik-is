if (window.rainixLocalMetrics) {
  window.rainixCount = event => {
    fetch('/api/olcum/'+event+location.pathname,{
      method:'POST', mode:'same-origin', credentials:'omit', referrerPolicy:'origin', keepalive:true,
      headers:{'X-Rainix-Event':'1'}
    }).catch(()=>{});
  };
  if (document.body.dataset.pageType !== 'form_result') {
    const countView = () => window.rainixCount('page_view');
    if (document.prerendering) document.addEventListener('prerenderingchange',countView,{once:true});
    else countView();
  }
}
const incoming = new URLSearchParams(location.search);
const source = document.body.dataset.channel || incoming.get('kaynak');
const channel = ['google','instagram','facebook','landingpage'].includes(source) ? source : undefined;
window.rnxSource=()=>{
  const utm=incoming.get('utm_source')?.toLowerCase();
  return channel||({ig:'instagram',fb:'facebook',google:'google',instagram:'instagram',facebook:'facebook'})[utm]||'direct';
};
const attributionKeys = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','gclid','gbraid','wbraid','dclid','gad_campaignid','gad_source','fbclid'];
const referral=incoming.get("davet");
const hasReferral=/^D[A-F0-9]{10}$/.test(referral);
// Only carry campaign parameters to our own public services. Consent is handled separately.
function serviceDestination(href) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin && !(url.protocol === 'https:' &&
      /(^|\.)rnxyardim\.com$/.test(location.hostname) &&
      /^[a-z0-9-]+\.rnxyardim\.com$/.test(url.hostname))) return url;
  if (hasReferral) url.searchParams.set('davet',referral);
  if (channel) url.searchParams.set('kaynak',channel);
  for (const key of attributionKeys) {
    const value = incoming.get(key);
    if (value && value.length <= 180) url.searchParams.set(key,value);
  }
  return url;
}
if (hasReferral || channel || attributionKeys.some(key=>incoming.has(key))) {
  for (const link of document.querySelectorAll('a[href^="/"], a[data-destination], a[data-item], a[data-partner], a.partner-link, .service-directory a, .coverage a')) {
    link.href = serviceDestination(link.href).href;
  }
}

function measure(event,details,receipt) {
  const {publication,service,region,pageType} = document.body.dataset;
  const params = {publication_id:publication,service_id:service,region_id:region,
    page_type:pageType,campaign_channel:channel,...details};
  if (event === 'phone_click' || event === 'whatsapp_click') window.rainixCount?.(event);
  window.rainixGoogleEvent?.(event,params,receipt);
}
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]');
  if (!link) return;
  const name = link.protocol === 'tel:' ? 'phone_click' : link.dataset.contact;
  if (!['phone_click','whatsapp_click'].includes(name)) return;
  const section = link.closest('.dock,header,footer,main');
  const placement = section?.classList.contains('dock') ? 'bottom_bar' : section?.tagName.toLowerCase();
  measure(name,{contact_placement:placement});
});
if (document.body.dataset.receipt)
  measure('generate_lead',{form_type:location.pathname},document.body.dataset.receipt);

const inquiry = document.querySelector('[data-inquiry]');
if (inquiry) inquiry.addEventListener('submit', async event => {
  event.preventDefault();
  const button = inquiry.querySelector('button[type=submit]');
  if (button.disabled) return;
  const result = inquiry.querySelector('.form-result');
  const fee=!!inquiry.querySelector('[data-service-fee]');
  if(fee&&!window.rnxInquiryPayment){result.textContent='Ödeme ekranı yüklenmedi. Sayfayı yenileyin.';return;}
  const pickup = inquiry.elements.namedItem('pickupCoords');
  if (inquiry.querySelector(':is([data-quote-location],[data-service-location])[aria-busy="true"]')) {
    result.textContent='Seçtiğiniz konumun adresi belirleniyor. Adres göründüğünde tekrar gönderin.';
    return;
  }
  if (pickup && !pickup.value) {
    result.textContent='Aracın bulunduğu yeri konumunuzla veya haritadan seçin.';
    inquiry.querySelector('[data-quote-gps]').focus();
    return;
  }
  const body = new URLSearchParams(new FormData(inquiry));
  const attachment=inquiry.querySelector('[type=file]')?.files[0];
  if(attachment&&attachment.size>4194304){result.textContent='4 MB veya daha küçük bir dosya seçin.';return;}
  if(!body.has('kaynak'))body.set('kaynak',window.rnxSource());
  const assistant=body.get('ai')==='2';
  const phoneField=inquiry.elements.namedItem('phone')||inquiry.elements.namedItem('contact');
  const phone=phoneField.value.trim(),digits=phone.replace(/\D/g,'');
  if(!/^\+?[\d() .-]+$/.test(phone)||digits.length<7||digits.length>15||!/[1-9]/.test(digits)){
    result.textContent='Geçerli bir telefon numarası girin.';
    phoneField.focus();return;
  }
  if((assistant||pickup||fee)&&!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(phone.replace(/[ ().-]/g,''))){
    result.textContent=assistant?'RNX-Yardım-Agent yanıtı için cep telefonunuzu girin veya ön değerlendirme seçimini kaldırın.':'SMS doğrulaması için cep telefonunuzu girin.';
    phoneField.focus();return;
  }
  const email=inquiry.elements.namedItem('email');
  if(email?.value&&(!email.validity.valid||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email.value))){
    result.textContent='Geçerli bir e-posta adresi girin veya bu alanı boş bırakın.';
    email.focus();return;
  }
  if(attachment){
    if(assistant&&attachment.type.startsWith('image/'))body.set('aiPhoto','1');
    inquiry.dataset.upload ||= crypto.randomUUID().replaceAll('-','');
    body.set('upload',inquiry.dataset.upload);
  }
  button.disabled = true;
  result.textContent = pickup||fee ? 'Telefon kontrol ediliyor…' : '';
  if(fee){
    inquiry.dataset.inquiryKey ||= crypto.randomUUID();
    body.set('inquiryKey',inquiry.dataset.inquiryKey);
  }
  async function send(proof) {
    if (proof) {
      body.set('smsChallenge',proof.smsChallenge);
      body.set('smsCode',proof.smsCode);
    }
    result.textContent = 'Gönderiliyor…';
    const response = await fetch(inquiry.action, {method:'POST',headers:{Accept:'application/json'},body});
    const data = await response.json();
    if (!response.ok) {
      result.textContent = '';
      if(data.rateChanged)inquiry.dispatchEvent(new Event('rnx-rate-change'));
      throw Object.assign(Error(data.message),{status:response.status});
    }
    return data;
  }
  try {
    const data = pickup||fee ? await window.rainixVerifyPhone(phone,'teklif',send) : await send();
    if (!data) {result.textContent='';return;}
    if(fee){
      await window.rnxInquiryPayment(inquiry.dataset.inquiryKey,data,attachment);
      return;
    }
    result.textContent = data.message;
    if (data.ok) {
      if(/^RNX-[1-9]\d{5}$/.test(data.reference)&&data.message.includes('Takip no: '+data.reference)){
        const [start,end]=data.message.split('Takip no: '+data.reference);
        const number=document.createElement('strong');
        number.className='tracking-number';number.textContent='Takip no: '+data.reference;
        result.replaceChildren(start,number,end.replace(/^\. ?/,''));
      }
      if(attachment){
        try{
          if(!data.reference)throw Error();
          const file=await preparePhoto(attachment);
          const response=await fetch('/api/merkez/upload',{method:'POST',headers:{'X-RNX-Upload':body.get('upload')},body:file});
          if(!response.ok)throw Error();
          result.append(' Dosyanız eklendi.');
        }catch{result.append(' Dosya eklenemedi. Dosyayı WhatsApp’tan takip numaranızla paylaşabilirsiniz.');}
      }
      if(data.reference){
        if(assistant)result.append(data.aiQueued===false
          ?' Ön değerlendirme başlamadı. Taleplerim ekranında kullanım haklarınızı kontrol edebilirsiniz.'
          :' Yanıt hazır olduğunda SMS ile bilgilendirileceksiniz.');
        const a=document.createElement('a');a.href='https://rnxyardim.com/taleplerim/'+(assistant?'#'+data.reference:'');a.textContent=assistant?'RNX-Yardım-Agent ile konuş →':'Taleplerim →';
        result.append(document.createElement('br'),a);
      }
      delete inquiry.dataset.upload;
      inquiry.reset();
      measure('generate_lead',{form_type:new URL(inquiry.action).pathname},data.receipt);
    }
  } catch (error) {
    result.textContent = error instanceof TypeError ? 'Gönderim onayı alınamadı. Mesajınız formda duruyor; tekrar deneyebilirsiniz.' : error.message;
  } finally { button.disabled = false; }
});

const copyCard = document.querySelector('[data-copy-card]');
if (copyCard && navigator.clipboard?.writeText) {
  copyCard.hidden = false;
  copyCard.addEventListener('click',async () => {
    const status = document.querySelector('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(document.querySelector('[data-share-card]').textContent);
      status.textContent = 'Hizmet kartı kopyalandı.';
    } catch {
      status.textContent = 'Kartın metnini seçerek kopyalayabilirsiniz.';
    }
  });
}
const transfer = document.querySelector('[data-transfer-notes]');
if (transfer && inquiry) {
  const message = inquiry.elements.namedItem('message');
  if (!message.matches(':disabled')) {
    transfer.hidden = false;
    transfer.addEventListener('click',() => {
      const status = document.querySelector('[data-note-status]');
      const lines = [...document.querySelectorAll('[data-note-label]')]
        .filter(field => field.value.trim())
        .map(field => field.dataset.noteLabel + ' — ' + field.value.trim());
      const addition = lines.filter(line => !message.value.split('\n').includes(line)).join('\n');
      if (!lines.length) { status.textContent = 'Aktarmak için en az bir not yazın.'; return; }
      const draft = [message.value,addition].filter(Boolean).join('\n');
      if (draft.length > message.maxLength) { status.textContent = 'Formdaki metni kısaltıp yeniden deneyin.'; return; }
      message.value = draft;
      status.textContent = 'Notlarınız teklif formunda. Göndermeden önce düzenleyebilirsiniz.';
      message.focus();
    });
  }
}
async function preparePhoto(file){
  if(!file.type.startsWith('image/')||!window.createImageBitmap)return file;
  try{
    const pic=await createImageBitmap(file);
    const scale=Math.min(1,1152/Math.max(pic.width,pic.height));
    const c=document.createElement('canvas');
    c.width=Math.round(pic.width*scale);c.height=Math.round(pic.height*scale);
    c.getContext('2d').drawImage(pic,0,0,c.width,c.height);pic.close();
    for(const quality of [.78,.60,.42]){
      const jpeg=await new Promise(ok=>c.toBlob(ok,'image/jpeg',quality));
      if(jpeg&&jpeg.size<=550000)return jpeg;
    }
    return file;
  }catch{return file;}
}
if(inquiry){
  const key='rnx-draft:'+location.pathname,field=name=>inquiry.elements.namedItem(name);
  const fields=['name','phone','email','area','message','detail0','detail1'];
  const attachment=inquiry.querySelector('[type=file]');
  const removeFile=inquiry.querySelector('[data-remove-file]');
  const fileStatus=inquiry.querySelector('#media-status');
  const pickTitle=inquiry.querySelector('[data-pick-title]');
  const consentHint=document.createElement('span');
  consentHint.className='renew-ai';
  consentHint.textContent='Yapay zekâ desteği için tekrar onay verin.';
  field('ai').addEventListener('change',()=>consentHint.remove());
  attachment.parentElement.hidden=false;
  function showAttachment(file){
    delete inquiry.dataset.upload;
    const tooLarge=file?.size>4194304;
    const newConsent=file&&field('ai').checked;
    if(newConsent)field('ai').checked=false;
    attachment.setCustomValidity(tooLarge?'En fazla 4 MB yüklenebilir.':'');
    if(!removeFile)return;
    // Show the selection locally. The file is sent only after the request is accepted.
    removeFile.hidden=!file;
    pickTitle.textContent=file?'Dosyayı değiştir':'Fotoğraf veya video ekle';
    fileStatus.classList.toggle('file-error',tooLarge);
    fileStatus.textContent=tooLarge?'4 MB veya daha küçük bir dosya seçin.':file?.name||'';
    if(newConsent&&!tooLarge)fileStatus.append(consentHint);
  }
  attachment.onchange=()=>showAttachment(attachment.files[0]);
  removeFile?.addEventListener('click',()=>{
    attachment.value='';
    showAttachment();
    attachment.focus();
  });
  const notice=document.createElement('p');
  notice.className='use-note';
  const clear=document.createElement('button');
  clear.type='button';clear.className='draft-clear';clear.textContent='Taslağı sil';
  notice.append('Yazdıklarınız bu sekmede 30 dakika hatırlanır. ',clear);
  inquiry.querySelector('fieldset').append(notice);
  let expire;
  function remove(){
    clearTimeout(expire);
    try{sessionStorage.removeItem(key);}catch{}
  }
  try{
    const draft=JSON.parse(sessionStorage.getItem(key));
    if(draft?.until>Date.now()){
      if(typeof draft.contact==='string'&&!draft.phone&&!draft.email)
        draft[draft.contact.includes('@')?'email':'phone']=draft.contact;
      for(const name of fields)if(field(name)&&draft[name])field(name).value=draft[name];
      expire=setTimeout(remove,draft.until-Date.now());
    }else remove();
  }catch{}
  inquiry.addEventListener('input',e=>{
    if(!fields.includes(e.target.name))return;
    clearTimeout(expire);
    try{
      const draft={until:Date.now()+1800000};
      for(const name of fields)draft[name]=field(name)?.value;
      sessionStorage.setItem(key,JSON.stringify(draft));expire=setTimeout(remove,1800000);
    }catch{notice.hidden=true;}
  });
  inquiry.addEventListener('reset',()=>{remove();showAttachment();delete inquiry.dataset.inquiryKey;});
  clear.onclick=()=>{inquiry.reset();field('name').focus();};
  if(incoming.get('ara')==='1'){
    field('callback').checked=true;
    if(!field('message').value)field('message').value='Hizmet hakkında bilgi almak için beni aramanızı rica ederim.';
  }
  const code=incoming.get('davet');
  if(/^D[A-F0-9]{10}$/.test(code||'')){field('promo').value=code;inquiry.querySelector('.extras').open=true;}
  const options=inquiry.querySelector('.service-options');
  const money=n=>(n/100).toLocaleString('tr-TR')+' TL';
  const deferred=options?.querySelector('[value="deferred"]');
  const confirmation=field('confirmedMinor');
  const submit=inquiry.querySelector('button[type=submit]');
  function selectService(){
    const mode=field('serviceMode').value;
    const later=mode==='deferred'&&!deferred.disabled;
    confirmation.parentElement.hidden=confirmation.disabled=!later;
    confirmation.required=later;
    if(!later)confirmation.checked=false;
    submit.firstChild.nodeValue=mode==='free'?'Ücretsiz teklif iste ':later?'İş sonunda ödemeyi seç ve gönder ':
      mode==='guaranteed'?'1.000 TL ödemeye geç ':'Hizmet seçin ';
  }
  function showPrices(prices){
    if(!options)return;
    const online=prices?.onlineMinor,later=prices?.deferredMinor;
    const known=Number.isSafeInteger(online)&&online>=100000;
    const canDefer=known&&Number.isSafeInteger(later)&&later>online;
    options.querySelector('[data-online]').textContent=known?
      'Toplam '+money(online)+' · Şimdi 1.000 TL · Kalan '+money(online-100000):'Şimdi 1.000 TL';
    options.querySelector('[data-minimum]').hidden=known;
    const saving=options.querySelector('[data-saving]');
    saving.textContent=canDefer?'İş sonunda ödemeye göre '+money(later-online)+' daha az ödersiniz.':'';
    saving.hidden=!canDefer;
    if(!canDefer||confirmation.value!==String(later)){
      deferred.checked=false;
      confirmation.checked=false;
    }
    deferred.disabled=!canDefer;
    options.querySelector('[data-unpriced]').hidden=canDefer;
    options.querySelector('[data-deferred]').textContent=canDefer?'İş bitiminde toplam '+money(later):'';
    confirmation.value=canDefer?String(later):'';
    confirmation.nextElementSibling.textContent=canDefer?'İş sonunda '+money(later)+' ödemeyi kabul ediyorum.':'';
    selectService();
  }
  if(options){
    options.addEventListener('change',selectService);
    inquiry.addEventListener('reset',()=>setTimeout(selectService));
    showPrices();
  }
  const estimate=inquiry.querySelector('[data-estimate]');
  if(estimate){
    const quantity=field('quantity'),out=estimate.querySelector('output');
    let seq=0,timer;
    async function update(){
      const id=++seq;
      const n=Number(quantity.value);
      if(!Number.isInteger(n)||n<1||n>1000){showPrices();out.textContent='Miktarı kontrol edin.';return;}
      try{
        const r=await fetch('/api/merkez/rate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({quantity:n})});
        const rate=await r.json();
        if(seq!==id)return;
        if(!r.ok)throw Error();
        showPrices(rate);
        estimate.hidden=!rate.amount;
        if(!rate.amount)return;
        quantity.disabled=!rate.variable;quantity.parentElement.hidden=!rate.variable;
        estimate.querySelector('span').textContent=rate.unitName;
        out.textContent=options?'':'Tahmini ücret · '+money(rate.amount)+'. Kesin ücret işin kapsamı teyit edildiğinde belirlenir.';
        if(options)estimate.hidden=!rate.variable;
      }catch{if(seq===id){showPrices();estimate.hidden=quantity.disabled;out.textContent='Tarife şu anda görüntülenemiyor.';}}
    }
    quantity.oninput=()=>{
      ++seq;
      showPrices();
      clearTimeout(timer);
      timer=setTimeout(update,300);
    };
    inquiry.addEventListener('rnx-rate-change',()=>{showPrices();update();});
    inquiry.addEventListener('reset',()=>setTimeout(update));update();
  }
}
const reviewBox=document.querySelector('.feedback-list');
if(reviewBox)new IntersectionObserver(([entry],obs)=>{
  if(!entry.isIntersecting)return;
  obs.disconnect();
  fetch('/api/merkez/reviews').then(r=>r.json()).then(({total,reviews})=>{
    if(!total)return;
    const h=document.createElement('h2');h.textContent=total+' hizmet tamamlandı';reviewBox.append(h);
    for(const review of reviews){
      const p=document.createElement('p');
      p.textContent='★'.repeat(review.rating)+' · '+review.region+' · '+review.review;
      reviewBox.append(p);
    }
    reviewBox.hidden=false;
  }).catch(()=>{});
},{rootMargin:'300px'}).observe(reviewBox.parentElement);
window.rnxOrder=r=>{
  const paid=r.paidMinor??r.finalMinor;
  if(!r.conversion||!paid)return;
  window.rainixGoogleEvent?.('purchase',{transaction_id:String(r.reference).replace(/^RNX-/, ''),currency:'TRY',value:paid/100},r.conversion);
};
if(window.rainixLocalMetrics&&window.PerformanceObserver){
  const values={};let cls=0,start=0,last=0;
  function observe(type,handler){
    if(!PerformanceObserver.supportedEntryTypes?.includes(type))return;
    try{new PerformanceObserver(entries=>entries.getEntries().forEach(handler)).observe({type,buffered:true,durationThreshold:40});}catch{}
  }
  observe('largest-contentful-paint',e=>values.LCP=e.startTime);
  observe('event',e=>{if(e.interactionId)values.INP=Math.max(values.INP||0,e.duration);});
  if(PerformanceObserver.supportedEntryTypes?.includes('layout-shift'))values.CLS=0;
  observe('layout-shift',e=>{
    if(e.hadRecentInput)return;
    if(e.startTime-last>1000||e.startTime-start>5000){cls=0;start=e.startTime;}
    last=e.startTime;cls+=e.value;values.CLS=Math.max(values.CLS||0,cls*1000);
  });
  window.addEventListener('pagehide',()=>{
    for(const [metric,value] of Object.entries(values))fetch('/api/merkez/vital',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({metric,value:Math.round(value)}),keepalive:true,credentials:'omit',referrerPolicy:'origin'}).catch(()=>{});
  },{once:true});
}
