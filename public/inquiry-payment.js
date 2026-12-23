(() => {
  const form=document.querySelector('[data-inquiry]');
  if(!form?.querySelector('[data-service-fee]'))return;
  const endpoint=new URL(form.action);
  const storageKey='rnx-service-pending:'+endpoint.pathname;
  const details=form.querySelector('fieldset');
  const result=form.querySelector('.form-result');
  const paymentOrigin='https://payment.rnxyardim.com';
  const panel=document.createElement('section');
  panel.hidden=true;
  panel.className='service-checkout';
  panel.setAttribute('aria-label','Talep durumu');
  panel.innerHTML=`<div class="service-price" hidden>
      <div><strong>Servis ücreti</strong><b>1.000 TL</b></div>
      <p data-remaining></p>
    </div>
    <p role="status" data-state tabindex="-1"></p>
    <div class="service-actions">
      <button type="button" class="button primary" data-resume hidden>Ödemeye devam et</button>
      <button type="button" class="text-link" data-wallet hidden>Kayıtlı kartlar için SMS ile doğrula</button>
      <button type="button" class="text-link" data-check>Durumu kontrol et</button>
      <button type="button" class="text-link" data-cancel>İptal et ve düzenle</button>
    </div>
    <div data-bank></div>`;
  form.append(panel);
  const el=selector=>panel.querySelector(selector);
  const state=el('[data-state]'),remaining=el('[data-remaining]');
  const resume=el('[data-resume]'),cancel=el('[data-cancel]'),check=el('[data-check]'),wallet=el('[data-wallet]');
  const bank=el('[data-bank]');
  let key,frame,activeId,busy=false,timer,lastPhone,attempt=0,skipId,unpaid=false;
  const money=n=>(n/100).toLocaleString('tr-TR')+' TL';
  function remember(value){
    key=value;
    try{if(value)sessionStorage.setItem(storageKey,value);else sessionStorage.removeItem(storageKey);}catch{}
  }
  function clearFrame(){
    bank.replaceChildren();activeId=null;frame=null;
    document.documentElement.classList.remove('service-frame-open');
  }
  function restore(){
    clearTimeout(timer);
    remember(null);clearFrame();
    delete form.dataset.inquiryKey;
    lastPhone='';attempt=0;skipId=null;unpaid=false;
    details.disabled=details.hidden=false;
    panel.hidden=true;
    form.querySelector('h2').hidden=false;
    result.setAttribute('tabindex','-1');
  }
  function show(data){
    form.querySelector('h2').hidden=details.disabled=details.hidden=true;
    panel.hidden=false;
    result.textContent='';
    unpaid=data?.serviceMode==='free'||data?.serviceMode==='deferred';
    resume.hidden=wallet.hidden=cancel.hidden=el('.service-price').hidden=true;
    state.textContent='Talebiniz kontrol ediliyor…';
  }
  function finish(data){
    restore();
    form.reset();
    details.hidden=true;
    form.querySelector('h2').hidden=true;
    const strong=document.createElement('strong');
    strong.className='tracking-number';
    strong.textContent='Takip no · '+data.reference;
    const link=document.createElement('a');
    link.href='https://rnxyardim.com/taleplerim/'+(data.assistant?'#'+data.reference:'');
    link.textContent=data.assistant&&data.aiQueued?'RNX-Yardım-Agent ile konuş →':'Taleplerim →';
    const again=document.createElement('button');
    again.type='button';again.className='text-link';again.textContent='Yeni talep oluştur';
    again.onclick=()=>{
      result.replaceChildren();details.hidden=false;form.querySelector('h2').hidden=false;
      form.elements.namedItem('name').focus();
    };
    // Previously saved receipts only contain the mode and amount.
    const summary=data.summary||(data.serviceMode==='free'?'Ücretsiz teklif talebiniz alındı. Ön ödeme yapılmadı.':
      data.serviceMode==='deferred'?'Talebiniz alındı. İş sonunda ödenecek toplam '+money(data.totalMinor)+'.':
      '1.000 TL servis ücretiniz ödendi. Talebiniz alındı.');
    result.replaceChildren(summary,strong);
    if(data.attached)result.append(' Dosyanız eklendi.');
    if(data.assistant)result.append(data.aiQueued?' Yanıt hazır olduğunda SMS alacaksınız.':' Ön değerlendirme için Taleplerim ekranındaki kullanım haklarınızı kontrol edin.');
    result.append(document.createElement('br'),link,document.createElement('br'),again);
    result.focus();
    if(data.receipt)measure('generate_lead',{form_type:endpoint.pathname},data.receipt);
  }
  function openFrame(data){
    if(!/^https:\/\/payment\.rnxyardim\.com\/pay\/[a-f0-9]{32}$/.test(data.url))throw Error('Ödeme adresi doğrulanamadı.');
    clearFrame();
    activeId=data.url.slice(-32);
    frame=document.createElement('iframe');
    frame.title='RNX Payment · Kredi kartıyla ödeme';frame.name='rnx-service-'+crypto.randomUUID();
    frame.referrerPolicy='origin';frame.allow='payment';
    frame.height='1000';
    bank.append(frame);
    document.documentElement.classList.add('service-frame-open');
    if(data.state==='open'&&data.phone){
      lastPhone=data.phone;
      const post=document.createElement('form');
      post.action=data.url+'/prefill';post.method='post';post.target=frame.name;post.hidden=true;
      const prefill=data.ticket?{ticket:data.ticket}:{phone:data.phone,address:data.address};
      for(const [name,value] of Object.entries({...prefill,wallet_grant:data.grant})){
        if(!value)continue;
        const field=document.createElement('input');
        field.type='hidden';field.name=name;field.value=value;post.append(field);
      }
      document.body.append(post);post.submit();post.remove();
    }else frame.src=data.url;
  }
  function poll(){
    clearTimeout(timer);
    if(!key||document.hidden||attempt>=65)return;
    timer=setTimeout(()=>change('status'),attempt++<10?5500:15000);
  }
  function display(data,action){
    if(data.ok&&['paid','submitted'].includes(data.state))return finish(data);
    if(data.state==='cancelled'){
      restore();result.textContent='İşlem iptal edildi. Formdaki bilgilerinizi değiştirebilirsiniz.';result.focus();return;
    }
    unpaid=data.serviceMode==='free'||data.serviceMode==='deferred';
    if(unpaid){
      clearFrame();
      resume.hidden=wallet.hidden=el('.service-price').hidden=true;
      cancel.hidden=data.state!=='file';
      state.textContent=data.state==='file'?'Dosya yüklenemedi. İptal edip dosyanızı tekrar seçin.':'Talebiniz işleniyor. Lütfen tekrar göndermeyin.';
      if(data.state!=='file')poll();
      return;
    }
    el('.service-price').hidden=false;
    remaining.textContent=data.totalMinor===null
      ?'Ödemeniz toplamdan düşülür. Hizmet bedeli en az 1.000 TL’dir. Kalan tutar teklif kesinleşince belirlenir.'
      :'Tahmini toplam '+money(data.totalMinor)+' · Servis ücreti sonrası kalan '+money(data.totalMinor-data.feeMinor)+'.';
    if(!['pending','open'].includes(data.state))clearFrame();
    const label={
      ready:'Talebiniz hazır. Ödeme onaylandığında ekibe iletilecek.',
      file:'Dosya eklenemedi. İptal edip dosyanızı tekrar seçin.',
      open:'Kart ödemeniz onaylandığında talebiniz otomatik iletilecek.',
      pending:data.needsReview?'Ödeme süresi doldu. Banka sonucu henüz doğrulanamadı. Yeniden ödeme yapmadan 0 (850) 532 12 42’yi arayın.':'Banka onayı bekleniyor. Yeni bir ödeme başlatmayın.',
      processing:'Ödeme onayı işleniyor. Talebiniz hazırlanıyor.',
      review:'Ödemeniz inceleniyor. Yeniden ödeme yapmadan çağrı merkezine ulaşın.',
      unavailable:'Ödeme şu anda başlatılamıyor. Biraz sonra tekrar deneyin.',
      failed:'Ödeme başarısız oldu. Talebiniz henüz gönderilmedi.'
    };
    state.textContent=label[data.state]||'Ödeme durumu kontrol ediliyor.';
    const returned=data.url&&data.url.slice(-32)===skipId;
    if((action==='card'||action==='wallet')&&data.url&&!returned){
      openFrame(data);
      wallet.hidden=!data.refresh;
    }else if(!frame||data.state!=='open')wallet.hidden=true;
    cancel.hidden=['review','pending','processing'].includes(data.state);
    resume.hidden=!!frame||returned||!(['ready','unavailable','failed','open'].includes(data.state)||data.state==='pending'&&data.url);
    resume.textContent=data.state==='failed'?'Kartla tekrar dene':'Ödemeye devam et';
    if(['open','pending','processing','checking'].includes(data.state))poll();
  }
  async function send(action,file,proof){
    const headers={Accept:'application/json','X-RNX-Inquiry':key,'X-RNX-Action':action};
    if(proof){
      headers['X-RNX-Challenge']=proof.smsChallenge;
      headers['X-RNX-Code']=proof.smsCode;
    }
    const response=await fetch(endpoint,{method:'POST',headers,body:file});
    const data=await response.json();
    if(!response.ok)throw Object.assign(Error(data.message),{status:response.status});
    return data;
  }
  async function change(action,file){
    if(busy||!key)return;
    busy=true;clearTimeout(timer);
    for(const button of panel.querySelectorAll('button'))button.disabled=true;
    try{
      if(file){
        state.textContent='Dosyanız yükleniyor…';
        const uploaded=await send('upload',await preparePhoto(file));
        if(uploaded.state!=='ready')return display(uploaded,'upload');
      }
      const data=action==='wallet'
        ?await window.rainixVerifyPhone(lastPhone,'teklif',proof=>send('wallet',null,proof),true)
        :await send(action);
      if(data)display(data,action);else poll();
    }catch(e){
      if(e.status===404){restore();result.textContent=e.message;return;}
      state.textContent=e.status?e.message:unpaid?'Gönderim doğrulanamadı. Talebinizin durumunu kontrol edin.':'Ödeme durumu doğrulanamadı. Yeniden ödeme yapmadan durumu kontrol edin.';
      if(file)cancel.hidden=false;
      if(e.status===403){
        const link=document.createElement('a');
        link.href='https://rnxyardim.com/taleplerim/';
        link.textContent='Taleplerimi kontrol et';
        state.append(document.createElement('br'),link);
      }else poll();
    }finally{
      busy=false;
      for(const button of panel.querySelectorAll('button'))button.disabled=false;
    }
  }
  window.rnxInquiryPayment=async(token,data,file)=>{
    remember(token);show(data);
    panel.scrollIntoView({block:'start'});
    if(data.state==='ready'||data.state==='file')await change(unpaid?'status':'card',data.state==='file'?file:null);
    else display(data,'status');
  };
  check.onclick=()=>{attempt=0;change('status');};
  cancel.onclick=()=>change('cancel');
  resume.onclick=()=>{attempt=0;change('card');};
  wallet.onclick=()=>change('wallet');
  window.addEventListener('message',event=>{
    if(!frame||event.origin!==paymentOrigin||event.source!==frame.contentWindow||event.data?.id!==activeId)return;
    if(event.data.type==='rnx.tow.size'&&Number.isInteger(event.data.height))
      frame.height=String(Math.min(4096,Math.max(250,event.data.height)));
    if(event.data.type==='rnx.tow.return'){
      skipId=activeId;clearFrame();state.textContent='Ödeme sonucu kontrol ediliyor…';state.focus();change('status');
    }
  });
  const refresh=()=>{if(key&&!document.hidden)change('status');};
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  try{key=sessionStorage.getItem(storageKey);}catch{}
  if(key){show();refresh();}
})();
