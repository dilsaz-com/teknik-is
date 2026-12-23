(() => {
  const calculator=document.querySelector('#tasima');
  const serviceLocation=document.querySelector('[data-service-location]');
  const quotePicker=serviceLocation||document.querySelector('[data-quote-location]');
  if(!calculator&&!quotePicker)return;
  // The fragment in older shared links is visible only to the browser.
  if(!calculator&&!serviceLocation&&location.pathname==='/teklif-iste/'){
    const openTransport=()=>{
      if(location.hash!=='#tasima')return false;
      location.replace('/tasima/'+location.search);
      return true;
    };
    if(openTransport())return;
    window.addEventListener('hashchange',openTransport);
  }
  const root=calculator||quotePicker,el=s=>root.querySelector(s);
  const centers={'adana-merkez':[36.991,35.324],mersin:[36.812,34.641],tarsus:[36.918,34.896],ceyhan:[37.026,35.814],
    yenice:[36.976,35.047],mezitli:[36.741,34.513],seyhan:[36.986,35.321],cukurova:[37.051,35.283],yuregir:[36.986,35.355]};
  const partner=document.querySelector('[data-partner-form]');
  const region=partner?new URLSearchParams(location.search).get('bolge'):document.body.dataset.region;
  const center=Object.hasOwn(centers,region)?centers[region]:centers['adana-merkez'];
  const stops={from:null,to:null},jobs=new Map();
  let map,library,active='from',searchWorker,sequence=0,version=0,offer,key,submitting=false,locked=false;
  const amount=n=>n.toLocaleString('tr-TR')+' TL',panel=document.querySelector('[data-map-panel]'),status=el('[data-route-status]');
  const field=which=>calculator?.querySelector('[data-stop="'+which+'"]');
  const quoteKey=which=>which==='from'?(serviceLocation?'service':'pickup'):'dropoff';
  const quoteField=which=>quotePicker?.querySelector('[data-quote-stop="'+quoteKey(which)+'"]');
  const where=which=>partner||serviceLocation?'Hizmet noktası':which==='from'?'Alış':'Bırakış';
  const area=serviceLocation?.querySelector('[name=area]');
  const manualRequired=area?.required,manualPlaceholder=area?.placeholder;
  const calc=el('[data-calculate]'),form=el('[data-transport-request]'),result=el('[data-request-status]');
  function showStep(number,callback=false){
    el('[data-trip-inputs]').hidden=number!==1;
    el('[data-offer]').hidden=number===1;
    el('[data-last-step]').textContent=callback?'Talep':'Ödeme';
    calculator.querySelectorAll('.trip-steps li').forEach((step,index)=>{
      if(index===number-1)step.setAttribute('aria-current','step');
      else step.removeAttribute('aria-current');
      step.classList.toggle('done',index<number-1);
    });
  }
  function invalidate(){
    if(!calc)return;
    clearInsurance();
    version++;offer=null;key=null;showStep(1);
    toggleCancel(false);
    result.textContent='';form.hidden=false;status.textContent='';calc.disabled=false;calc.removeAttribute('aria-busy');el('[data-payment-options]').hidden=true;
  }
  function sync(which){
    const stop=stops[which],pending=Boolean(stops.from?.resolving||stops.to?.resolving);
    let address=stop?.label||'';
    if(stop?.resolving)address='Adres belirleniyor…';
    if(stop?.unavailable)address='Konum seçildi. Adres bulunamadı, noktayı haritadan kontrol edebilirsiniz.';
    if(calculator){
      const point=field(which);
      point.querySelector('[data-picked]').textContent=address;
      el('[data-trip-'+which+']').textContent=address;
      el('[data-buy]').disabled=pending||submitting;
    }
    const part=quoteField(which);
    if(!part)return;
    quotePicker.setAttribute('aria-busy',String(pending));
    const prefix=quoteKey(which);
    part.querySelector('[name="'+prefix+'Coords"]').value=stop?JSON.stringify(stop.coords):'';
    part.querySelector('[name="'+prefix+'Label"]').value=stop?.label||'';
    part.querySelector('[data-selection]').textContent=address;
    part.querySelector('[data-selection]').setAttribute('aria-live','polite');
    if(area){
      // A confirmed pin replaces the required area. Preserve any directions the visitor typed.
      area.required=manualRequired&&!stop;
      area.placeholder=stop?'Örn. Marketin yanı, B blok':manualPlaceholder;
      part.querySelector('[data-area-title]').textContent=stop?'Adres tarifi (isteğe bağlı)':'Mahalle veya bölge';
    }else part.querySelector('[data-quote-status]').textContent='';
    const clear=part.querySelector('[data-quote-clear]');if(clear)clear.hidden=!stop;
  }
  function clearStop(which){
    if(submitting||locked)return;
    stops[which]=null;invalidate();sync(which);
  }
  function lookup(data,done){
    try{
      if(!searchWorker){
        searchWorker=new Worker('/rota/address-search.js',{type:'module'});
        searchWorker.onmessage=({data})=>{const job=jobs.get(data.id);jobs.delete(data.id);job?.(data);};
        searchWorker.onerror=()=>{for(const job of jobs.values())job({error:true});jobs.clear();searchWorker.terminate();searchWorker=null;};
      }
      const id=++sequence;
      const timeout=setTimeout(()=>{jobs.delete(id);done({error:true});},10000);
      jobs.set(id,response=>{clearTimeout(timeout);done(response);});
      searchWorker.postMessage({...data,id});
    }catch{done({error:true});}
  }
  function setStop(which,coords,label){
    const stop={coords,label:label||'',resolving:!label};
    stops[which]=stop;
    sync(which);
    if(label)return;
    lookup({near:coords},data=>{
      if(stops[which]!==stop)return;
      stop.resolving=false;
      stop.unavailable=!data.nearby;
      stop.label=data.nearby?.slice(0,240)||'Harita noktası';
      sync(which);
      if(calculator&&which==='from'&&activeFrame?.contactReady)sendContact();
    });
  }
  // The modal owns a draft. Only the confirmation button can replace a form value.
  const inside=selector=>panel.querySelector(selector);
  const input=inside('#map-query'),list=inside('[data-matches]'),suggestions=inside('.map-suggestions');
  const confirm=inside('[data-confirm-map]'),useCenter=inside('[data-center]');
  const title=inside('#map-title'),address=inside('[data-map-address]'),hint=inside('[data-map-prompt]');
  const instructions='Haritaya dokunun veya yukarıdan adres arayın.';
  let draft,pin,op=0,debounce;
  function loadMap(){
    if(!library)library=new Promise((resolve,reject)=>{
      const css=document.createElement('link');css.rel='stylesheet';css.href='/rota/vendor/leaflet.css';document.head.append(css);
      const script=document.createElement('script');script.src='/rota/vendor/leaflet.js';script.onload=resolve;
      script.onerror=()=>{library=null;reject(Error());};document.head.append(script);
    });
    return library;
  }
  function dismissResults(){
    clearTimeout(debounce);suggestions.hidden=true;list.replaceChildren();
    inside('[data-search-status]').textContent='';
  }
  function resetDraft(text){
    ++op;dismissResults();
    pin?.remove();pin=null;draft=null;
    address.textContent='';hint.textContent=text;confirm.disabled=true;
    return op;
  }
  function closePicker(){
    resetDraft('');input.value='';
    if(panel.open)panel.close();
  }
  function mark(coords,place='',zoom=false,stored=false){
    const [lat,lon]=coords;
    const id=resetDraft('Adres belirleniyor…');
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<35.7||lat>42.2||lon<25.6||lon>45){
      hint.textContent='Türkiye içinde bir nokta seçin.';return;
    }
    input.value='';input.blur();
    const point=coords.map(n=>Number(n.toFixed(6)));
    if(zoom)map.setView(point,17,{animate:false});
    else map.panInside(point,{paddingTopLeft:[48,90],paddingBottomRight:[48,45],animate:false});
    pin=L.marker(point,{draggable:true,autoPan:true,title:where(active)+' işareti',icon:L.divIcon({
      className:'route-pin '+active,html:'<span>'+(partner||serviceLocation?'✓':active==='from'?'A':'B')+'</span>',
      iconSize:[36,36],iconAnchor:[18,42]})}).addTo(map);
    pin.on('dragstart',()=>{++op;draft=null;confirm.disabled=true;address.textContent='';hint.textContent='İşareti tam konuma bırakın.';});
    pin.on('dragend',e=>{const pos=e.target.getLatLng();mark([pos.lat,pos.lng]);});
    function finish(label){
      if(id!==op||!panel.open)return;
      draft={coords:point,label:label?.slice(0,240)||'Harita noktası'};
      address.textContent=label?draft.label:'Adres bulunamadı';
      hint.textContent=label?'İşareti sürükleyebilir veya başka bir noktaya dokunabilirsiniz.':
        'Onaylarsanız yalnızca haritada işaretlediğiniz nokta kaydedilir.';
      confirm.disabled=false;
    }
    if(stored&&place&&place!=='Harita noktası'){finish(place);return;}
    address.textContent=place;
    lookup({near:point},data=>{
      const detail=data.nearby||'';
      const name=place.split(' · ')[0];
      finish(name&&detail&&!detail.includes(name)?name+' · '+detail:detail||place);
    });
  }
  function search(now){
    const query=input.value.trim();
    const id=resetDraft(query?'Önerilerden bir adres seçin veya haritaya dokunun.':instructions);
    if(!query&&!now)return;
    const message=inside('[data-search-status]');
    suggestions.hidden=false;
    if(query.length<2){message.textContent='En az iki karakter girin.';return;}
    message.textContent='Adresler aranıyor…';
    debounce=setTimeout(()=>{
      const pos=map.getCenter();
      lookup({query,center:[pos.lat,pos.lng]},data=>{
        if(id!==op||!panel.open)return;
        message.textContent=data.error?'Adresler yüklenemedi. Haritadan bir nokta seçin.':
          data.results?.length?'Adres önerileri':'Sonuç bulunamadı. Mahalle veya cadde adıyla tekrar deneyin.';
        for(const row of data.results||[]){
          const li=document.createElement('li'),btn=document.createElement('button');
          const [name,...rest]=row.label.split(' · ');
          const line=document.createElement('strong'),area=document.createElement('span');
          line.textContent=name;area.textContent=rest.join(' · ');
          btn.type='button';btn.append(line,area);
          btn.onclick=()=>{if(id===op)mark(row.coords,row.label,true);};
          li.append(btn);list.append(li);
        }
        suggestions.scrollTop=0;
      });
    },now?0:250);
  }
  function locate(id){
    const failed=error=>{
      if(id!==op)return;
      const reason=error?.code===1?'Konum izni verilmedi.':'Konum alınamadı.';
      hint.textContent=reason+' Adres arayın veya haritadan seçin.'+(serviceLocation?' Vazgeç ile forma dönüp adres yazabilirsiniz.':'');
    };
    if(!navigator.geolocation){failed();return;}
    hint.textContent='Cihaz konumu bekleniyor…';
    navigator.geolocation.getCurrentPosition(p=>{
      if(id===op&&panel.open)mark([p.coords.latitude,p.coords.longitude],'',true);
    },failed,{enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  }
  async function showMap(which,mode){
    if(locked||submitting||panel.open)return;
    // A previous price request must not replace the form behind an open picker.
    if(calc?.hasAttribute('aria-busy'))invalidate();
    active=which;
    const id=resetDraft('Harita yükleniyor…');
    title.textContent=serviceLocation?'Hizmet adresi':partner?'Hizmet noktanız':which==='from'?'Alış noktası':'Bırakış noktası';
    input.value='';input.disabled=true;useCenter.disabled=true;inside('[data-search]').disabled=true;
    panel.showModal();
    try{
      await loadMap();if(!panel.open||id!==op)return;
      if(!map){
        map=L.map(inside('#route-map'),{scrollWheelZoom:true,attributionControl:true}).setView(center,12);
        map.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
        map.on('click',e=>mark([e.latlng.lat,e.latlng.lng]));
        new ResizeObserver(()=>{if(panel.open)map.invalidateSize({animate:false});}).observe(inside('#route-map'));
      }
      map.invalidateSize();
      const stored=stops[which],target=stored?.coords||stops[which==='from'?'to':'from']?.coords||centers[document.body.dataset.region]||center;
      map.setView(target,stored?17:12,{animate:false});
      useCenter.disabled=false;input.disabled=false;inside('[data-search]').disabled=false;
      hint.textContent=instructions;
      if(mode==='gps')locate(id);
      else if(stored)mark(stored.coords,stored.label==='Harita noktası'?'':stored.label,false,true);
      if(mode==='search')input.focus();
    }catch{hint.textContent='Harita yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.';}
  }
  input.oninput=()=>search(false);
  input.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();search(true);}
    if(e.key==='ArrowDown'&&list.firstChild){e.preventDefault();list.querySelector('button').focus();}
  };
  list.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    const li=e.target.closest('li');
    if(e.key==='ArrowUp')(li.previousElementSibling?.firstChild||input).focus();
    else li.nextElementSibling?.firstChild.focus();
  };
  inside('[data-search]').onclick=()=>search(true);
  inside('[data-hide-map]').onclick=closePicker;
  panel.oncancel=e=>{e.preventDefault();closePicker();};
  useCenter.onclick=()=>{const pos=map.getCenter();mark([pos.lat,pos.lng]);};
  confirm.onclick=()=>{
    if(!draft||confirm.disabled||!panel.open||submitting||locked)return;
    invalidate();
    setStop(active,draft.coords,draft.label);
    closePicker();
  };
  if(quotePicker){
    for(const which of ['from','to']){
      const part=quoteField(which);
      if(!part)continue;
      part.querySelector('[data-quote-map]').onclick=()=>showMap(which);
      const gps=part.querySelector('[data-quote-gps]');
      if(gps)gps.onclick=()=>showMap(which,'gps');
      const clear=part.querySelector('[data-quote-clear]');
      if(clear)clear.onclick=()=>{clearStop(which);(area||part.querySelector('[data-quote-map]')).focus();};
    }
    if(serviceLocation&&panel.showModal)el('.route-actions').hidden=false;
    for(const link of document.querySelectorAll('[data-prep-map]'))link.onclick=event=>{
      if(quotePicker.closest('fieldset')?.disabled)return;
      event.preventDefault();showMap(link.dataset.prepMap==='pickup'?'from':'to');
    };
    quotePicker.closest('form').addEventListener('reset',()=>{closePicker();clearStop('from');clearStop('to');});
  }
  if(!calculator)return;
  for(const which of ['from','to']){
    const part=field(which);
    part.querySelector('[data-search-toggle]').onclick=()=>showMap(which,'search');
    part.querySelector('[data-pick]').onclick=()=>showMap(which);
    const gps=part.querySelector('[data-gps]');
    if(gps)gps.onclick=()=>showMap(which,'gps');
  }
  async function call(endpoint,payload){
    const r=await fetch('/api/tasima/'+endpoint,payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
      signal:endpoint==='durum'?AbortSignal.timeout?.(15000):undefined}:{});
    const data=await r.json();if(!r.ok)throw Object.assign(Error(data.message||'İşlem tamamlanamadı.'),{quote:data.quote,status:r.status});return data;
  }
  const phone=el('#route-phone'),email=el('#route-email'),options=el('[data-payment-options]'),card=el('[data-card]'),later=el('[data-later]');
  const frame=el('[data-card-panel] iframe'), check=el('[data-check]'), storageName='rainix-tasima-siparis';
  const hideBank=document.createElement('button'),resumeBank=document.createElement('button');
  for(const button of [hideBank,resumeBank]){
    button.type='button';button.className='bank-control';button.hidden=true;
  }
  hideBank.textContent='Ödeme ekranını kapat ve sonucu kontrol et';
  resumeBank.textContent='Mevcut ödeme ekranına dön';
  frame.before(hideBank);check.after(resumeBank);
  const edit=el('[data-edit-trip]'),cancel=el('[data-cancel-trip]'),confirmCancel=el('[data-confirm-cancel]');
  const controls=el('[data-trip-controls]'),lockNote=el('[data-payment-lock]'),receipt=el('[data-trip-complete]');
  const walletVerify=document.createElement('button');
  walletVerify.type='button';walletVerify.className='bank-control';walletVerify.hidden=true;
  walletVerify.textContent='Kayıtlı kartlarım için SMS ile doğrula';
  frame.before(walletVerify);
  const deposit=document.createElement('section');
  deposit.className='trip-deposit';deposit.hidden=true;
  deposit.setAttribute('aria-label','Servis ücreti ve kalan ödeme');
  lockNote.after(deposit);
  const choices=document.createElement('fieldset');
  choices.className='trip-choices';choices.hidden=true;
  deposit.before(choices);
  const schedule=document.createElement('div');
  schedule.hidden=true;schedule.className='trip-schedule';
  schedule.innerHTML=`<label>Randevu tercihiniz <small>(isteğe bağlı)</small>
    <input type="datetime-local" name="appointment" autocomplete="off" aria-describedby="trip-appointment-note"></label>
    <p class="use-note" id="trip-appointment-note">Türkiye saatiyle önümüzdeki 90 gün içinde bir saat seçebilirsiniz. Randevu ekip teyidiyle kesinleşir.</p>`;
  const slot=schedule.querySelector('input');
  form.prepend(schedule);
  const deferredConfirm=document.createElement('label');
  deferredConfirm.className='trip-consent';deferredConfirm.hidden=true;
  deferredConfirm.innerHTML='<input type="checkbox" data-confirm-deferred autocomplete="off" disabled required><span></span>';
  const confirmLater=deferredConfirm.querySelector('input');
  el('[data-buy]').before(deferredConfirm);
  const scheduleReceipt=document.createElement('p');
  scheduleReceipt.hidden=true;
  receipt.querySelector('.trip-total').before(scheduleReceipt);
  const insurance=document.createElement('div');
  insurance.className='trip-insurance';insurance.hidden=true;
  deposit.after(insurance);
  const policyReceipt=document.createElement('p');
  policyReceipt.className='insurance-receipt';policyReceipt.hidden=true;
  receipt.querySelector('.trip-total').after(policyReceipt);

  function paymentTotals(base,premium=0,delivery=0){
    if(offer.serviceFeeMinor){
      const fee=amount(offer.serviceFeeMinor/100);
      const total=base===null?null:base*100+premium+delivery;
      const remaining=total===null?null:total-offer.serviceFeeMinor;
      const insured=premium+delivery>0;
      const option=choices.querySelector('[data-guaranteed]');
      const split=delivery?' Hizmet sonunda taşıma için '+amount((remaining-delivery)/100)+
        ', poliçe tesliminde RNX Yardım’a '+amount(delivery/100)+' ödersiniz.':'';
      if(option){
        const savings=insured||base===null?'':'<em>İş sonuna göre '+amount((offer.deferredMinor-total)/100)+' daha az ödersiniz.</em>';
        const detail=total===null?'Şimdi kartla '+fee+' ödeyin. En düşük toplam '+fee+'.':
          'Şimdi kartla '+fee+' servis ücreti, '+(insured?'toplam kalan ':'hizmet sonunda kalan ')+amount(remaining/100)+'.'+split;
        option.innerHTML=`<b>Garantili hizmet${insured?' · Sigorta dahil':''}</b>
          <strong>${total===null?'Fiyat görüşmeyle':amount(total/100)}</strong>
          <small>${detail}${savings} Ön ödeme toplamdan düşülür. Varış saati ayrıca teyit edilir.</small>`;
      }else if(insured){
        el('[data-offer-title]').textContent='Sigorta dahil toplam · '+amount(total/100);
      }
      deposit.hidden=!!option;
      deposit.innerHTML=`
        ${insured?`<div><span>Taşıma bedeli</span><b>${amount(base)}</b></div>
          <div><span>Taşıma sigortası</span><b>${amount((premium+delivery)/100)}</b></div>`:''}
        <div><b>Şimdi kartla ödenecek servis ücreti</b><strong>${fee}</strong></div>
        <div><span>${delivery?'Toplam kalan':'Hizmet sonunda kalan'}</span><b>${remaining===null?'Fiyat belirlenince':amount(remaining/100)}</b></div>
        <p>${base===null?'Taşıma bedelini temsilcimiz belirler. En düşük toplam '+fee+'’dir. ':''}Servis ücreti toplamdan düşülür.${split} Talebiniz ödeme onaylanınca iletilir.</p>`;
      el('[data-card-total]').textContent=fee;
      card.querySelector('small').textContent=insured?
        'Sigorta dahil toplam '+amount(total/100)+'. Ödeme sonrası kalan '+amount(remaining/100)+'.':
        'Servis ücreti bu iş için bir kez alınır.';
      return;
    }
    el('[data-card-total]').textContent=amount((base*95+premium)/100);
    el('[data-later-total]').textContent=amount(base+premium/100);
    card.querySelector('small').textContent=premium?'Taşıma ücretinde %5 indirim':'%5 indirimli';
  }
  function clearInsurance(){
    deposit.hidden=true;deposit.replaceChildren();
    const id=insurance.querySelector('[data-owner-id]');
    if(id)id.value='';
    insurance.querySelector('dialog[open]')?.close();
    insurance.replaceChildren();insurance.hidden=true;
  }
  const choiceMode=()=>choices.querySelector('input:checked')?.value;
  const slotLabel=value=>'Randevu tercihiniz '+value.slice(0,10).split('-').reverse().join('.')+
    ' '+value.slice(11)+' (Türkiye saati). Randevu ekip teyidiyle kesinleşir.';
  function selectMode(){
    const mode=choiceMode(),deferred=mode==='deferred',free=mode==='free';
    confirmLater.checked=false;
    deferredConfirm.hidden=confirmLater.disabled=!deferred;
    if(deferred)deferredConfirm.querySelector('span').textContent=
      'Hizmet tamamlandığında %20 fark dahil '+amount(offer.deferredMinor/100)+' ödemeyi onaylıyorum.';
    el('[data-last-step]').textContent=free||deferred?'Talep':'Ödeme';
    el('[data-buy]').textContent=free?'Ücretsiz teklif iste':deferred?'Hizmet sonunda öde · '+amount(offer.deferredMinor/100):
      'Kartla ödemeye geç · '+amount(offer.serviceFeeMinor/100);
    if(free||deferred){
      paymentTotals(offer.price);
      clearInsurance();
    }else renderInsurance(offer);
  }
  choices.onchange=selectMode;
  function showChoices(q){
    choices.replaceChildren();
    choices.hidden=schedule.hidden=slot.disabled=!q.serviceModes;
    deferredConfirm.hidden=confirmLater.disabled=true;
    if(!q.serviceModes){
      renderInsurance(q);
      if(q.appointment){
        const text=document.createElement('p');text.textContent=slotLabel(q.appointment);deposit.append(text);
      }
      return;
    }
    const localTime=days=>new Date(Date.now()+10800000+days*86400000).toISOString().slice(0,16);
    slot.min=localTime(0);slot.max=localTime(90);
    const option=(mode,title,price,details)=>`<label><input type="radio" name="serviceMode" value="${mode}" autocomplete="off">
      <span><b>${title}</b><strong>${price}</strong><small>${details}</small></span></label>`;
    choices.innerHTML=`<legend>Nasıl devam etmek istersiniz?</legend><div>
      <label><input type="radio" name="serviceMode" value="guaranteed" autocomplete="off" checked>
        <span data-guaranteed aria-live="polite"></span></label>`+
      (q.serviceModes.includes('deferred')?option('deferred','Hizmet sonunda öde',amount(q.deferredMinor/100),
        'Ön ödeme yok. Online fiyata %20 fark eklenir. Toplam tutarı taşıma bitince ödersiniz.'):'')+
      option('free','Teklif iste','Ücretsiz',
        'Ön ödeme yok. Uygun aracı ve fiyatı görüşmek için sizi arayacağız. Onayınız olmadan ekip gönderilmez.')+'</div>';
    choices.disabled=false;
    selectMode();
  }
  function validOwnerId(value){
    if(!/^[1-9]\d{10}$/.test(value))return false;
    const n=Array.from(value,Number);
    const odd=n[0]+n[2]+n[4]+n[6]+n[8],even=n[1]+n[3]+n[5]+n[7];
    return (7*odd-even+100)%10===n[9]&&(odd+even+n[9])%10===n[10];
  }
  function policyLink(link){
    try{
      const u=new URL(link);
      return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;
    }catch{return null;}
  }
  function bindPolicyDialog(){
    const dialog=insurance.querySelector('dialog');
    insurance.querySelector('[data-show-policy]').onclick=()=>dialog.showModal();
    insurance.querySelector('[data-close-policy]').onclick=()=>dialog.close();
  }
  // Include the policy in the displayed price without charging it to the card.
  function renderPolicyOrder(q){
    const saved=Boolean(q.policyOrderMinor);
    const minor=saved?q.policyOrderMinor:q.policyOrder?.premiumMinor;
    if(!Number.isSafeInteger(minor)||minor<=0||!Number.isFinite(q.price)||q.price<=0||(!saved&&!q.policyOrder?.version))return;
    const fee=amount(minor/100);
    insurance.hidden=false;
    if(saved){
      paymentTotals(q.price,0,minor);
      insurance.innerHTML=`
        <p class="insurance-breakdown"><b>Taşıma sigortası talebi</b><strong>${q.serviceFeeMinor?'':'+'}${fee}</strong></p>
        <p class="policy-order-note">Bu ödeme yalnızca taşıma ücretini kapsar. Sigorta koşullarını siparişten sonra Taleplerim’de onaylar, sigorta bedelini poliçe tesliminde RNX Yardım’a ayrıca ödersiniz.</p>`;
      return;
    }
    insurance.innerHTML=`
      <label class="insurance-toggle">
        <input type="checkbox" data-add-insurance data-policy-order autocomplete="off" aria-controls="policy-costs" aria-describedby="insurance-note">
        <strong>Taşıma sigortası</strong><b data-premium>+${fee}</b>
      </label>
      <div class="insurance-note" id="insurance-note">
        İsteğe bağlı <button type="button" data-show-policy aria-haspopup="dialog" aria-controls="insurance-policy">Ayrıntılar</button>
      </div>
      <div id="policy-costs" hidden>
        <table aria-label="Ödeme şekline göre taşıma ücreti ve sigorta dahil toplam">
          <thead><tr><th scope="col">Ödeme</th><th scope="col">Taşıma</th><th scope="col">Sigorta dahil toplam</th></tr></thead>
          <tbody>
            <tr><th scope="row">${q.serviceFeeMinor?'Toplam':'Hizmet sonunda'}</th><td>${amount(q.price)}</td><td data-total>${amount(q.price+minor/100)}</td></tr>
            ${q.serviceFeeMinor?`<tr><th scope="row">Kartla şimdi</th><td>${amount(q.serviceFeeMinor/100)}</td><td>${amount(q.serviceFeeMinor/100)}</td></tr>
              <tr><th scope="row">Kalan</th><td>${amount(q.remainingMinor/100)}</td><td>${amount((q.remainingMinor+minor)/100)}</td></tr>`:`<tr><th scope="row">Kartla şimdi</th><td>${amount(q.price*95/100)}</td><td data-policy-card-total>${amount((q.price*95+minor)/100)}</td></tr>`}
          </tbody>
        </table>
        <p class="policy-order-note">Bu adımda sigorta için ödeme alınmaz. <b>${fee} sigorta bedelini poliçe tesliminde RNX Yardım’a ayrıca ödersiniz.</b></p>
        <p class="policy-order-note">RNX Yardım sigorta sürecini yürütür. Siparişten sonra <b>Taleplerim</b> ekranında koşulları onaylar ve araç sahibinin T.C. kimlik numarasını girersiniz. Sipariş tek başına teminat başlatmaz.</p>
      </div>
      <dialog id="insurance-policy" aria-labelledby="insurance-title">
        <h3 id="insurance-title" tabindex="-1" autofocus>Taşıma sigortası</h3>
        <p data-provider>İsteğe bağlı · ${fee}</p>
        <p>Aracınız çekiciyle taşınırken oluşabilecek hasarlar, poliçede belirtilen koşul ve limitlere göre karşılanabilir. Sipariş vermek veya taşıma ücretini ödemek tek başına teminat başlatmaz.</p>
        <p>RNX Yardım sigorta sürecini sizin için yürütür. Siparişten sonra Taleplerim ekranında poliçe koşullarını inceleyip onaylar, araç sahibinin T.C. kimlik numarasını orada girersiniz.</p>
        <p>${fee} sigorta bedelini poliçe tesliminde RNX Yardım’a ayrıca ödersiniz.</p>
        <button class="button primary" type="button" data-close-policy>Kapat</button>
      </dialog>`;
    const toggle=insurance.querySelector('[data-policy-order]');
    toggle.checked=false;
    toggle.onchange=()=>{
      insurance.querySelector('#policy-costs').hidden=!toggle.checked;
      paymentTotals(q.price,0,toggle.checked?minor:0);
    };
    bindPolicyDialog();
  }
  function renderInsurance(q){
    clearInsurance();
    if(q.kind!=='fixed'){if(q.serviceFeeMinor)paymentTotals(null);return;}
    const premium=q.insuranceMinor;
    paymentTotals(q.price,premium);
    if(premium){
      // A saved order has a locked premium. Never ask for the owner's ID on payment or retry.
      insurance.hidden=false;
      insurance.innerHTML='<p class="insurance-breakdown"><b>Taşıma sigortası</b><strong></strong></p>';
      insurance.querySelector('strong').textContent='+'+amount(premium/100);
      return;
    }
    const plan=q.insurance;
    if(q.policyOrderMinor||(!plan&&q.policyOrder))return renderPolicyOrder(q);
    if(!plan&&Number.isSafeInteger(q.insurancePreviewMinor)&&q.insurancePreviewMinor>0){
      insurance.hidden=false;
      insurance.innerHTML=`
        <div class="insurance-preview">
          <svg width="23" height="25" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
            <path d="M12 2 3.5 5v6c0 5.5 4.4 9.2 8.5 11 4.1-1.8 8.5-5.5 8.5-11V5Z"/>
          </svg>
          <strong>Taşıma sigortası</strong>
          <b data-premium></b>
          <span>Yakında</span>
          <button type="button" data-show-policy aria-haspopup="dialog" aria-controls="insurance-policy">Ayrıntılar</button>
        </div>
        <dialog id="insurance-policy" aria-labelledby="insurance-title">
          <h3 id="insurance-title" tabindex="-1" autofocus>Taşıma sigortası</h3>
          <p data-provider></p>
          <p>Aracınız çekiciyle taşınırken hasar görürse, taşıma sigortası poliçede belirtilen koşullar ve limitler içinde zararı karşılayabilir.</p>
          <p>Sigorta henüz satışa açık değil. Mevcut taşıma teklifinize sigorta bedeli eklenmez ve bu işlemle poliçe düzenlenmez.</p>
          <p>Satış başladığında sigorta acentesini, teminat kapsamını ve istisnaları seçim yapmadan önce inceleyebileceksiniz.</p>
          <button class="button primary" type="button" data-close-policy>Kapat</button>
        </dialog>`;
      const fee=amount(q.insurancePreviewMinor/100);
      insurance.querySelector('[data-premium]').textContent=fee;
      insurance.querySelector('[data-provider]').textContent='Yakında · '+fee;
      bindPolicyDialog();
      return;
    }
    if(!plan||!Number.isSafeInteger(plan.premiumMinor)||plan.premiumMinor<=0||
      !plan.provider||!plan.details||!plan.version||location.protocol!=='https:')return;
    const terms=policyLink(plan.termsUrl),privacy=policyLink(plan.privacyUrl);
    if(!terms||!privacy)return;
    insurance.hidden=false;
    // Only static markup is inserted here. All policy copy and amounts come from the current quote.
    insurance.innerHTML=`
      <label class="insurance-toggle">
        <input type="checkbox" data-add-insurance autocomplete="off" aria-controls="insurance-owner" aria-describedby="insurance-note">
        <strong>Taşıma sigortası</strong><b data-premium></b>
      </label>
      <div class="insurance-note" id="insurance-note">
        İsteğe bağlı <button type="button" data-show-policy aria-haspopup="dialog" aria-controls="insurance-policy">Ayrıntılar</button>
      </div>
      <div id="insurance-owner" hidden>
        <label for="trip-owner-id">Araç sahibinin T.C. kimlik numarası</label>
        <input type="text" id="trip-owner-id" data-owner-id inputmode="numeric" maxlength="11" autocomplete="off" spellcheck="false"
          aria-describedby="insurance-purpose" placeholder="11 haneli kimlik numarası" data-private data-hj-suppress data-clarity-mask="true">
        <p id="insurance-purpose">Poliçe işlemleri için gereklidir. <a data-privacy target="_blank" rel="noopener noreferrer">Aydınlatma metni</a></p>
        <p class="insurance-breakdown" aria-live="polite"><b>Sigorta dahil toplam</b><strong data-total></strong></p>
      </div>
      <dialog id="insurance-policy" aria-labelledby="insurance-title">
        <h3 id="insurance-title" tabindex="-1" autofocus>Taşıma sigortası</h3>
        <p data-provider></p>
        <p>Taşıma sigortası isteğe bağlıdır. Çekiciyle taşıma sırasında aracınızda oluşabilecek hasarlar, poliçede belirtilen koşul ve limitlere göre değerlendirilir.</p>
        <p data-terms></p>
        <p>Bu seçeneği işaretlemek veya ödeme yapmak tek başına teminat başlatmaz. Teminatın başlangıcı ve kapsamı düzenlenen poliçede belirtilir.</p>
        <p>Poliçe işlemleri için araç sahibinin T.C. kimlik numarası gerekir.</p>
        <a data-policy target="_blank" rel="noopener noreferrer">Sigorta koşulları</a>
        <a data-privacy target="_blank" rel="noopener noreferrer">Aydınlatma metni</a>
        <button class="button primary" type="button" data-close-policy>Kapat</button>
      </dialog>`;
    const get=s=>insurance.querySelector(s);
    const toggle=get('[data-add-insurance]'),id=get('[data-owner-id]');
    const fee=amount(plan.premiumMinor/100);
    get('[data-premium]').textContent='+'+fee;
    get('[data-provider]').textContent=plan.provider+' · '+fee;
    get('[data-terms]').textContent=plan.details;
    get('[data-policy]').href=terms;
    for(const link of insurance.querySelectorAll('[data-privacy]'))link.href=privacy;
    bindPolicyDialog();
    toggle.onchange=()=>{
      id.value='';id.setCustomValidity('');
      id.disabled=get('#insurance-owner').hidden=!toggle.checked;
      id.required=toggle.checked;
      get('[data-total]').textContent=toggle.checked?amount(q.price+plan.premiumMinor/100):'';
      paymentTotals(q.price,toggle.checked?plan.premiumMinor:0);
    };
    toggle.onchange();
    id.oninput=()=>id.setCustomValidity('');
    id.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();form.requestSubmit();}};
  }
  window.addEventListener('pagehide',()=>{
    const id=insurance.querySelector('[data-owner-id]');
    if(id)id.value='';
  });
  const towAi=el('[data-tow-ai]'),towQuestion=el('[data-tow-question]');
  if(towAi)towAi.onchange=()=>{towQuestion.hidden=!towAi.checked;};
  const defaultPhoneHint=phone.placeholder;
  let timer,finished=false,busy=false,replacementKey=null;
  let checkoutPhone='',activeFrame=null,returnedId='',pollCount=0,refreshQueued=false;
  const returnedStorage=storageName+'-donus';
  function rememberReturn(id){
    returnedId=id;
    try{if(id)sessionStorage.setItem(returnedStorage,id);else sessionStorage.removeItem(returnedStorage);}catch{}
  }
  function remember(value){try {if(value)sessionStorage.setItem(storageName,value);else sessionStorage.removeItem(storageName);}catch{}}
  function currentKey(){try{return sessionStorage.getItem(storageName);}catch{return null;}}
  function lockRoute(value){
    locked=value;
    choices.disabled=value;slot.disabled=value||schedule.hidden;confirmLater.disabled=value||deferredConfirm.hidden;
    phone.placeholder=value&&!phone.value?'Telefon doğrulandı':defaultPhoneHint;
    for(const n of calculator.querySelectorAll('.route-stops button,.route-stops input,.route-contact input,[data-calculate]'))n.disabled=value;
    if(value)closePicker();
  }
  function toggleCancel(open){
    el('#trip-cancel').hidden=!open;
    cancel.setAttribute('aria-expanded',String(open));
    if(open){
      el('[data-cancel-message]').textContent=locked
        ?'Ödeme adımı kapatılacak ve güzergâh silinecek. İşlemi iptal etmek istiyor musunuz?'
        :'Güzergâh, iletişim ve fiyat bilgileri temizlensin mi?';
      el('[data-keep-trip]').focus();
    }
  }
  function tripActions(state){
    const canEdit=['offer','selecting','failed','open','unavailable'].includes(state);
    controls.hidden=!canEdit;
    if(!canEdit)toggleCancel(false);
    lockNote.hidden=canEdit&&state!=='open';
    lockNote.textContent=state==='open'?'Düzenlerseniz açık ödeme bağlantısı kapanır.':
      state==='review'?'Ödeme inceleniyor. Değişiklik için çağrı merkezine ulaşın.':
      'Çift tahsilatı önlemek için ödeme sonuçlanana kadar düzenleme ve iptal kapalı.';
  }
  function resetTrip(keepStops=false){
    clearTimeout(timer);remember(null);replacementKey=null;submitting=false;
    checkoutPhone='';rememberReturn('');pollCount=0;refreshQueued=false;delete result.dataset.payment;
    hideBank.hidden=resumeBank.hidden=true;
    setFrame();lockRoute(false);invalidate();check.hidden=true;closePicker();
    controls.hidden=true;lockNote.hidden=true;
    for(const which of ['from','to']){
      if(keepStops)sync(which);else clearStop(which);
    }
    if(!keepStops){phone.value='';if(email)email.value='';}
    for(const name of ['offer-title','offer-note','card-total','later-total','sms-note'])el('[data-'+name+']').textContent='';
    form.reset();if(towQuestion)towQuestion.hidden=true;
  }
  function focusTrip(title){
    title.focus({preventScroll:true});
    calculator.scrollIntoView({block:'start'});
  }
  function backToTrip(editing,nextKey){
    resetTrip(editing);replacementKey=nextKey||null;
    status.textContent=editing?'Güzergâhı veya iletişim bilgilerinizi değiştirip fiyatı yeniden hesaplayabilirsiniz.':'İşlem iptal edildi. Yeni bir güzergâh seçebilirsiniz.';
    focusTrip(el('#tasima-title'));
  }
  function complete(r){
    finished=true;window.rnxOrder?.(r);
    resetTrip();
    const callback=r.state==='callback'||(r.summary?.serviceFeeMinor&&r.finalMinor===null),title=el('#trip-complete-title');
    const free=r.summary?.serviceMode==='free';
    title.textContent=free?'Ücretsiz teklif talebiniz alındı':callback?'Geri arama talebiniz alındı':'Siparişiniz alındı';
    el('[data-trip-reference]').textContent='Takip no: '+r.reference;
    const tracking=receipt.querySelector('a');
    tracking.href='https://rnxyardim.com/taleplerim/#'+r.reference;
    tracking.textContent='Taleplerim ve RNX-Yardım-Agent';
    el('[data-total-label]').textContent=callback?'Fiyat için müşteri temsilcimiz sizinle iletişime geçecek.':
      r.state==='paid'?'Kartla ödenen tutar:':'Hizmet sonunda ödenecek tutar:';
    el('[data-total-value]').textContent=callback?'':amount(r.finalMinor/100);
    if(free)el('[data-total-label]').textContent='Ödeme alınmadı. Taşıma için en uygun aracı ve fiyatı görüşmek üzere sizi arayacağız.';
    if(r.summary?.serviceMode==='deferred')el('[data-total-label]').textContent='Ön ödeme alınmadı. Hizmet sonunda %20 fark dahil ödenecek tutar';
    scheduleReceipt.hidden=!r.summary?.appointment;
    scheduleReceipt.textContent=scheduleReceipt.hidden?'':slotLabel(r.summary.appointment);
    if(r.summary?.serviceFeeMinor){
      const fee=amount(r.paidMinor/100);
      el('[data-total-label]').textContent=callback?
        'Servis ücreti kartla ödendi. Temsilcimiz sizi arayacak ve bu tutar toplamdan düşülecek.':
        'Kartla ödenen servis ücreti '+fee+'. Hizmet sonunda kalan tutar';
      el('[data-total-value]').textContent=callback?fee:amount(r.summary.remainingMinor/100);
    }
    const premium=r.summary?.insuranceMinor;
    policyReceipt.hidden=!premium;
    policyReceipt.textContent=premium?'Toplama '+amount(premium/100)+' taşıma sigortası primi dahildir. Teminat, düzenlenen poliçenin koşullarına bağlıdır.':'';
    const policyFee=r.summary?.policyOrderMinor;
    if(policyFee){
      tracking.textContent='Taleplerim üzerinden sigorta işlemlerine devam et';
      policyReceipt.hidden=false;
      const s=r.summary;
      if(s.grandTotalMinor!=null&&s.grandRemainingMinor!=null){
        el('[data-total-label]').textContent='Sigorta dahil toplam '+amount(s.grandTotalMinor/100)+
          '. Kartla ödenen servis ücreti '+amount(r.paidMinor/100)+'. Toplam kalan';
        el('[data-total-value]').textContent=amount(s.grandRemainingMinor/100);
      }
      const split=s.serviceFeeMinor?'Taşıma için kalan '+amount(s.remainingMinor/100)+'. ':'';
      policyReceipt.textContent=split+(s.policyCollected?'Sigorta bedeli '+amount(policyFee/100)+' tahsil edildi.':
        'Taşıma sigortası talebiniz alındı. Taleplerim ekranında koşulları onaylayıp araç sahibinin T.C. kimlik numarasını girin. '+
        amount(policyFee/100)+' sigorta bedelini poliçe tesliminde RNX Yardım’a ödersiniz. Sipariş tek başına teminat başlatmaz.');
    }
    el('[data-trip-editor]').hidden=true;
    calculator.classList.add('is-complete');calculator.setAttribute('aria-labelledby',title.id);
    receipt.hidden=false;focusTrip(title);
  }
  el('[data-new-trip]').onclick=()=>{
    finished=false;receipt.hidden=true;
    for(const n of receipt.querySelectorAll('h2,[data-trip-reference],[data-total-label],[data-total-value]'))n.textContent='';
    calculator.classList.remove('is-complete');calculator.setAttribute('aria-labelledby','tasima-title');
    el('[data-trip-editor]').hidden=false;focusTrip(el('#tasima-title'));
  };
  function leaveOffer(editing){
    if(busy||submitting||finished||controls.hidden)return;
    toggleCancel(false);
    if(locked)change(editing?'duzenle':'iptal');
    else backToTrip(editing,editing?replacementKey:null);
  }
  edit.onclick=()=>leaveOffer(true);
  cancel.onclick=()=>toggleCancel(el('#trip-cancel').hidden);
  el('[data-keep-trip]').onclick=()=>{toggleCancel(false);cancel.focus();};
  confirmCancel.onclick=()=>leaveOffer(false);
  function showOffer(q){
    offer=q;showStep(2,q.kind!=='fixed'&&!q.serviceFeeMinor);form.hidden=false;
    if(!locked)tripActions('offer');
    el('[data-sms-note]').textContent='Bu tarayıcıda daha önce doğruladığınız numarayla tekrar SMS kodu girmeden devam edebilirsiniz.';
    el('[data-buy]').textContent=q.serviceFeeMinor?'Ödemeye geç · '+amount(q.serviceFeeMinor/100):q.kind==='fixed'?'Hizmeti satın al':'Geri arama talebi oluştur';
    el('[data-offer-title]').textContent=q.serviceModes?'Taşıma seçenekleri':q.kind==='fixed'?'Taşıma fiyatınız · '+amount(q.price):'Temsilciden fiyat alın';
    const km=q.metres===null?'':'Karayoluyla yaklaşık '+(q.metres/1000).toLocaleString('tr-TR',{maximumFractionDigits:2})+' km. ';
    el('[data-offer-note]').textContent=km+(q.kind==='fixed'?'Seçtiğiniz güzergâha uygulanan RNX Yardım taşıma tarifesi.':q.kind==='long'?
      'Bu güzergâh için fiyatı müşteri temsilcimiz belirler. Talebinizi bırakın, sizi arayalım.':
      'Yol mesafesi doğrulanamadı. Talebinizi bırakın, fiyat için sizi arayalım.');
    showChoices(q);
  }
  for(const input of [phone,email])input?.addEventListener('input',()=>{if(!locked&&!submitting)invalidate();});
  calc.onclick=async()=>{
    if(!stops.from||!stops.to){status.textContent='Alış ve bırakış noktalarının ikisini de seçin.';return;}
    if(!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(phone.value.replace(/[ ().-]/g,''))){
      status.textContent='Cep telefonu numaranızı 05xx xxx xx xx biçiminde yazın.';phone.focus();return;}
    if(email&&!email.checkValidity()){
      status.textContent='Geçerli bir e-posta adresi yazın veya alanı boş bırakın.';email.focus();return;}
    const v=++version;calc.disabled=true;calc.setAttribute('aria-busy','true');status.textContent='Güzergâh ve taşıma fiyatı hesaplanıyor…';
    el('[data-offer]').hidden=true;options.hidden=true;result.textContent='';
    try{const q=await call('fiyat',{from:stops.from.coords,to:stops.to.coords});if(v!==version)return;
      status.textContent='';key=((q.kind==='fixed'||q.serviceFeeMinor)&&replacementKey)||crypto.randomUUID();showOffer(q);focusTrip(el('[data-offer-title]'));}
    catch(e){if(v===version)status.textContent=e.message;}
    finally{if(v===version){calc.disabled=false;calc.removeAttribute('aria-busy');}}
  };
  const payload=()=>({channel:window.rnxSource?.(),from:stops.from.coords,to:stops.to.coords,pickup:stops.from.label,dropoff:stops.to.label,phone:phone.value.trim(),key,
    revision:offer.revision,price:offer.price,kind:offer.kind,serviceFeeMinor:offer.serviceFeeMinor});
  form.onsubmit=async e=>{
    e.preventDefault();if(!offer||submitting||locked||finished)return;
    const mode=offer.serviceModes?choiceMode():null;
    const action=mode?mode==='guaranteed'?'odeme':'talep':offer.kind==='fixed'||offer.serviceFeeMinor?'odeme':'talep';
    const order=payload();
    if(mode){
      order.serviceMode=mode;order.appointment=slot.value;
      if(mode==='deferred'){
        if(!confirmLater.checked){confirmLater.reportValidity();return;}
        order.confirmedTotalMinor=offer.deferredMinor;
      }
    }
    if(email?.value.trim())order.email=email.value.trim();
    const toggle=insurance.querySelector('[data-add-insurance]'),id=insurance.querySelector('[data-owner-id]');
    if(action==='odeme'&&toggle?.checked&&toggle.hasAttribute('data-policy-order')){
      order.policyOrder={version:offer.policyOrder.version};
    }else if(action==='odeme'&&toggle?.checked){
      if(!validOwnerId(id.value)){
        id.setCustomValidity('Araç sahibinin 11 haneli T.C. kimlik numarasını kontrol edin.');
        id.reportValidity();return;
      }
      // Only the order submission may include the ID. Never add it to the shared payload or checkout contact.
      order.insurance={ownerId:id.value,version:offer.insurance.version};
      id.value='';id.disabled=true;
    }
    if(toggle)toggle.disabled=true;
    if(towAi?.checked){order.assistant=true;order.question=towQuestion.querySelector('textarea').value;}
    submitting=true;el('[data-buy]').disabled=true;result.textContent='';toggleCancel(false);
    lockRoute(true);
    try{
      let r;
      if(action==='odeme'&&key===replacementKey){
        try{r=await call(action,{...order,resumeEdit:true});}
        catch(error){if(error.status!==401)throw error;}
      }
      if(!r){
        result.textContent='Telefon kontrol ediliyor…';
        r=await window.rainixVerifyPhone(order.phone,action,proof=>call(action,{...order,...proof}));
      }
      if(!r){result.textContent='';return;}
      form.hidden=true;
      if(action==='odeme'){
        checkoutPhone='0'+order.phone.replace(/\D/g,'').slice(-10);
        replacementKey=null;remember(key);renderOrder(r);
        if(!options.hidden&&!card.hidden)card.focus();
      }else complete({state:'callback',...r});
    }catch(e){
      if(e.quote){key=crypto.randomUUID();showOffer(e.quote);}
      result.textContent=e instanceof TypeError?'Telefon doğrulanamadı. Sayfayı yenileyip tekrar deneyin.':e.message;
    }finally{
      delete order.insurance;
      if(toggle)toggle.disabled=false;
      if(id)id.disabled=!toggle.checked;
      submitting=false;el('[data-buy]').disabled=false;if(!form.hidden)lockRoute(false);
    }
  };
  function setFrame(url,walletGrant,ticket){
    const panel=el('[data-card-panel]');
    if(!url){
      hideBank.hidden=walletVerify.hidden=true;
      document.documentElement.classList.remove('tow-checkout-open');
      activeFrame=null;panel.hidden=true;
      frame.removeAttribute('src');frame.removeAttribute('height');el('[data-bank-link]').removeAttribute('href');return;
    }
    // Accept pre-migration links while the payment Worker switches domains.
    if(!/^https:\/\/payment\.(?:rnxyardim\.com|rainix\.top)\/pay\/[a-f0-9]{32}$/.test(url))throw Error('Ödeme sayfası doğrulanamadı.');
    const id=url.slice(-32);
    if(id===returnedId)return setFrame();
    panel.hidden=false;
    document.documentElement.classList.add('tow-checkout-open');
    if(activeFrame?.id!==id||walletGrant||ticket){
      rememberReturn('');pollCount=0;
      activeFrame={id,origin:new URL(url).origin};
      frame.removeAttribute('height');
      if((walletGrant||ticket)&&activeFrame.origin==='https://payment.rnxyardim.com'){
        // The grant is a short-lived, single-use bearer secret. Never place
        // it in the link, storage, analytics or a general postMessage event.
        // The browsing context must be created with its target name or
        // Chromium may open a new tab instead of posting into this frame.
        frame.remove();frame.removeAttribute('src');
        frame.name='rnx-tow-'+crypto.randomUUID();
        walletVerify.after(frame);
        activeFrame.ticketed=!!ticket;
        prefill(frame.name,walletGrant,ticket);
      }else frame.src=url;
    }
    el('[data-bank-link]').href=url;
  }
  function poll(delay){
    clearTimeout(timer);
    if(!document.hidden)timer=setTimeout(()=>change('durum'),delay);
  }
  function refresh(){
    if(!key||finished||submitting||check.hidden||document.hidden)return;
    if(busy){refreshQueued=true;return;}
    change('durum');
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
  window.addEventListener('online',refresh);
  hideBank.onclick=()=>{
    if(!activeFrame)return;
    setFrame();pollCount=0;
    result.textContent='Ödeme sonucu kontrol ediliyor…';
    result.scrollIntoView({block:'center'});
    refresh();
  };
  resumeBank.onclick=()=>change('durum',resumeBank.dataset.attempt);
  function checkoutDetails(){
    const details={};
    if(checkoutPhone)details.phone=checkoutPhone;
    const pickup=stops.from?.label?.trim();
    if(pickup&&!stops.from.resolving&&!stops.from.unavailable&&
       !['Harita noktası','Cihaz konumu'].includes(pickup)&&
       !/^[+-]?\d+(?:\.\d+)?\s*[,;]\s*[+-]?\d+(?:\.\d+)?$/.test(pickup)){
      details.address=pickup;
    }
    return details;
  }
  function sendContact(){
    if(activeFrame.ticketed)return;
    frame.contentWindow.postMessage({type:'rnx.tow.contact',id:activeFrame.id,...checkoutDetails()},activeFrame.origin);
  }
  // A separate tab has no opener. Hand it the same editable values via a
  // render-only POST so personal details never become part of the link.
  el('[data-bank-link]').addEventListener('click',event=>{
    if(!activeFrame?.open||activeFrame.origin!=='https://payment.rnxyardim.com')return;
    event.preventDefault();
    prefill('_blank');
  });
  function prefill(target,walletGrant,ticket){
    const tab=document.createElement('form');
    tab.action=activeFrame.origin+'/pay/'+activeFrame.id+'/prefill';
    tab.method='post';tab.target=target;
    if(target==='_blank')tab.rel='noopener';
    const fields=ticket?{ticket}:checkoutDetails();
    if(walletGrant)fields.wallet_grant=walletGrant;
    for(const [name,value] of Object.entries(fields)){
      const input=document.createElement('input');
      input.type='hidden';input.name=name;input.value=value;tab.append(input);
    }
    document.body.append(tab);tab.submit();tab.remove();
  }
  window.addEventListener('message',event=>{
    const data=event.data;
    if(!activeFrame||event.source!==frame.contentWindow||event.origin!==activeFrame.origin||data?.id!==activeFrame.id)return;
    if(data.type==='rnx.tow.ready'){
      activeFrame.contactReady=true;
      sendContact();
    }else if(data.type==='rnx.tow.size'&&Number.isInteger(data.height)&&data.height>0){
      // Allow the full bank form (up to 3000px) plus the RNX summary.
      frame.height=String(Math.min(4096,Math.max(240,data.height)));
    }else if(data.type==='rnx.tow.return'){
      // A browser return never confirms a charge. Keep this frame closed even
      // across a reload or a delayed response from an earlier status check.
      rememberReturn(activeFrame.id);setFrame();pollCount=0;
      tripActions('pending');options.hidden=true;check.hidden=false;
      result.dataset.payment='waiting';
      result.textContent='Ödeme sonucu kontrol ediliyor…';
      result.scrollIntoView({block:'center'});
      refresh();
    }
  });
  function renderOrder(r,action,resumeId){
    const {summary}=r;
    const returned=returnedId&&r.url?.endsWith('/'+returnedId);
    const state=returned?'pending':r.state;
    // Never reopen a potentially spent bank token on refresh. Only the
    // customer's explicit request may resume the very same active attempt.
    const paused=state==='pending'&&r.url&&!returned&&!activeFrame&&r.url.slice(-32)!==resumeId;
    if(state==='cancelled'){
      backToTrip(action==='duzenle'||r.expired,r.replacementKey);
      if(r.expired)status.textContent='Sigorta teklifi değişti veya süresi doldu. Lütfen yeniden fiyat alın.';
      return;
    }
    if(state==='later'||state==='paid'){complete(r);return;}
    if(r.checkoutPhone)checkoutPhone=r.checkoutPhone;
    if(summary){
      for(const which of ['from','to']){
        const coords=summary[which],label=summary[quoteKey(which)];
        if(stops[which]?.coords.every((value,i)=>value===coords[i]))continue;
        const legacy=label==='Cihaz konumu'||label==='Harita noktası'||label.endsWith(' yakınında');
        setStop(which,coords,legacy?null:label);
      }
      showOffer(summary);form.hidden=true;options.hidden=false;showStep(3);
    }
    tripActions(state);
    check.hidden=true;later.hidden=false;card.hidden=false;card.firstChild.textContent=state==='failed'?'Kartla tekrar dene ':'Kartla şimdi öde ';
    const messages={failed:'Yeni bir kart ödemesi başlatabilir veya hizmet sonunda ödeyebilirsiniz.',
      unavailable:'Kartla ödeme şu anda açılamadı. Tekrar deneyebilir veya hizmet sonunda ödeyebilirsiniz.',
      review:'Ödeme tutarı kontrol ediliyor. Çağrı merkezi siparişinizi inceleyecek.',
      open:'Kartla ödemek için güvenli formu tamamlayın.',starting:'Ödeme oturumu açılıyor…',
      pending:returned||paused||!r.url?'Banka sonucu bekleniyor. Bu sayfa otomatik güncellenecek. Lütfen yeni bir ödeme başlatmayın.':'Bankadan ödeme sonucu bekleniyor.',selecting:'Ödeme yönteminizi seçin.'};
    result.dataset.payment=state==='pending'&&(returned||paused||!r.url)?'waiting':state;
    const fee=!!summary?.serviceFeeMinor;
    if(fee){
      if(r.needsReview)messages.pending='Ödeme süresi doldu. Banka sonucu henüz doğrulanamadı. Yeniden ödeme yapmadan 0 (850) 532 12 42’yi arayın.';
      messages.failed='Kart ödemesi başarısız oldu. Talebinizi tamamlamak için tekrar deneyin.';
      messages.unavailable='Kart ödemesi şu anda açılamadı. Biraz sonra tekrar deneyin.';
      messages.selecting='Talebinizi onaylamak için servis ücretini kartla ödeyin.';
    }
    const message=messages[state]||'Ödeme durumu kontrol ediliyor.';
    if(result.textContent!==message)result.textContent=message;
    if(state!=='open'||!r.url||r.walletGrant)walletVerify.hidden=true;
    else if(r.walletVerify)walletVerify.hidden=false;
    setFrame(paused?null:r.url,r.walletGrant,r.ticket);
    card.hidden=Boolean(r.url)||controls.hidden;later.hidden=fee||controls.hidden;
    if(activeFrame)activeFrame.open=state==='open';
    hideBank.hidden=state!=='pending'||!activeFrame;
    resumeBank.hidden=!paused;
    resumeBank.dataset.attempt=paused?r.url.slice(-32):'';
    const heading=options.querySelector('h4');
    heading.hidden=card.hidden;
    heading.textContent=state==='failed'?'Kart ödemesi başarısız oldu':fee?'Servis ücretini ödeyin':'Nasıl ödemek istersiniz?';
    options.hidden=!activeFrame&&card.hidden&&later.hidden;
    if(r.url||controls.hidden){
      check.hidden=false;
      const delay=returned||paused||!r.url?[1500,2500,4000,6000,10000,15000][pollCount++]||30000:6000;
      poll(delay);
    }else{
      pollCount=0;
      if(state==='failed')options.scrollIntoView({block:'center'});
    }
  }
  async function change(action,resumeId){
    if(busy||finished||!key)return;
    clearTimeout(timer);busy=true;card.disabled=later.disabled=check.disabled=edit.disabled=cancel.disabled=confirmCancel.disabled=true;lockRoute(true);
    remember(key);
    try{
      const restore=action==='durum'&&!checkoutPhone&&!activeFrame&&!returnedId;
      const r=await call(action,restore?{key,restoreContact:true}:{key});renderOrder(r,action,resumeId);
      if((action==='kart'||resumeId)&&activeFrame)el('[data-card-panel]').scrollIntoView({block:'start'});
    }catch(e){
      if(e.status===404){
        resetTrip();status.textContent='Bu işlem bulunamadı. Yeni bir fiyat hesaplayabilirsiniz.';return;
      }
      if(e.status===409&&(offer?.insuranceMinor||offer?.policyOrderMinor)&&['kart','sonra'].includes(action)){
        setFrame();options.hidden=check.hidden=resumeBank.hidden=true;
        tripActions('offer');delete result.dataset.payment;
        result.textContent=e.message;result.scrollIntoView({block:'center'});return;
      }
      check.hidden=false;
      result.textContent='Ödeme durumu alınamadı. Otomatik olarak tekrar kontrol edilecek.';
      poll(e.status===429?60000:10000);
    }finally{
      busy=false;card.disabled=later.disabled=check.disabled=edit.disabled=cancel.disabled=confirmCancel.disabled=false;
      if(refreshQueued){refreshQueued=false;refresh();}
    }
  }
  walletVerify.onclick=async()=>{
    if(busy||!checkoutPhone||!activeFrame?.open)return;
    clearTimeout(timer);busy=true;walletVerify.disabled=true;
    const current=activeFrame;
    try{
      const r=await window.rainixVerifyPhone(checkoutPhone,'odeme',
        proof=>call('durum',{key,restoreContact:true,...proof}),true);
      if(r&&current===activeFrame){
        renderOrder(r);
        if(!r.walletGrant&&r.state==='open')result.textContent='Kayıtlı kartlar açılamadı. Yeni bir kartla ödeyebilirsiniz.';
      }
    }catch(e){result.textContent=e.message;}
    finally{
      walletVerify.disabled=false;busy=false;
      if(!finished&&key&&!check.hidden)poll(5000);
    }
  };
  card.onclick=()=>change('kart');later.onclick=()=>change('sonra');check.onclick=()=>change('durum');
  key=currentKey();if(key){
    try{returnedId=sessionStorage.getItem(returnedStorage)||'';}catch{}
    showStep(3);form.hidden=true;result.textContent='Siparişiniz kontrol ediliyor…';change('durum');
  }
})();
