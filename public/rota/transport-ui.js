(() => {
  const calculator=document.querySelector('#tasima');
  const quotePicker=document.querySelector('[data-quote-location]');
  if(!calculator&&!quotePicker)return;
  // The fragment in older shared links is visible only to the browser.
  if(!calculator&&location.pathname==='/teklif-iste/'){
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
  const stops={from:null,to:null},revisions={from:0,to:0},markers={},jobs=new Map();
  let map,library,active='from',mapOwner=root,searchWorker,sequence=0,version=0,offer,key,submitting=false,locked=false;
  const amount=n=>n.toLocaleString('tr-TR')+' TL',panel=document.querySelector('[data-map-panel]'),status=el('[data-route-status]');
  const field=which=>calculator?.querySelector('[data-stop="'+which+'"]');
  const quoteKey=which=>which==='from'?'pickup':'dropoff';
  const quoteField=which=>quotePicker?.querySelector('[data-quote-stop="'+quoteKey(which)+'"]');
  const where=which=>partner?'Hizmet noktası':which==='from'?'Alış':'Bırakış';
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
  function setStatus(which,owner,text){
    const node=owner===quotePicker?quoteField(which)?.querySelector('[data-quote-status]'):field(which)?.querySelector('[data-picked]');
    if(node)node.textContent=text;
  }
  function invalidate(){
    if(!calc)return;
    version++;offer=null;key=null;showStep(1);
    toggleCancel(false);
    result.textContent='';form.hidden=false;status.textContent='';calc.disabled=false;calc.removeAttribute('aria-busy');el('[data-payment-options]').hidden=true;
  }
  function marker(which){
    markers[which]?.remove();markers[which]=null;
    if(map&&stops[which])markers[which]=L.marker(stops[which].coords,{title:where(which),icon:L.divIcon({
      className:'route-pin '+which,html:which==='from'?'A':'B',iconSize:[28,28],iconAnchor:[14,14]})}).addTo(map);
  }
  function sync(which){
    const stop=stops[which],pending=Boolean(stops.from?.resolving||stops.to?.resolving);
    let address=stop?.label||'';
    if(stop?.resolving)address='Adres belirleniyor…';
    if(stop?.unavailable)address='Konum seçildi. Adres bulunamadı, noktayı haritadan kontrol edebilirsiniz.';
    if(calculator){
      const point=field(which);
      if(stop)point.querySelector('input').value=stop.unavailable?'':stop.label;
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
    part.querySelector('[data-quote-status]').textContent='';
    const clear=part.querySelector('[data-quote-clear]');if(clear)clear.hidden=!stop;
  }
  function clearStop(which,keepSearch=false){
    if(submitting||locked)return;
    ++revisions[which];stops[which]=null;marker(which);invalidate();sync(which);
    const part=field(which);
    if(part){
      if(!keepSearch)part.querySelector('input').value='';
      part.querySelector('[data-matches]').replaceChildren();setStatus(which,calculator,'');
    }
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
    marker(which);sync(which);
    if(label)return;
    lookup({near:coords},data=>{
      if(stops[which]!==stop)return;
      stop.resolving=false;
      stop.unavailable=!data.nearby;
      stop.label=data.nearby?.slice(0,240)||'Harita noktası';
      sync(which);
    });
  }
  function select(which,coords,label){
    if(submitting||locked)return false;
    const [lat,lon]=coords;
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<35.7||lat>42.2||lon<25.6||lon>45)return false;
    ++revisions[which];invalidate();
    const part=field(which);
    if(part){
      part.querySelector('[data-matches]').replaceChildren();
      const searchPanel=part.querySelector('[data-address-search]');
      if(searchPanel){searchPanel.hidden=true;part.querySelector('[data-search-toggle]').setAttribute('aria-expanded','false');}
    }
    setStop(which,coords.map(n=>Number(n.toFixed(6))),label);
    return true;
  }
  const mapText=text=>{panel.querySelector('[data-map-prompt]').textContent=text;};
  function onMap(coords){
    if(submitting||locked)return;
    if(!select(active,coords)){mapText('Türkiye içinde bir nokta seçin.');return;}
    if(mapOwner===calculator&&active==='from'&&!stops.to){active='to';mapText('Şimdi aracın bırakılacağı noktaya dokunun.');}
    else{panel.hidden=true;if(mapOwner===calculator)status.textContent='Seçiminiz kaydedildi. İki nokta hazır olduğunda fiyatı hesaplayın.';
      else quoteField(active).querySelector('[data-quote-map]').focus({preventScroll:true});}
  }
  function loadMap(){
    if(!library)library=new Promise((resolve,reject)=>{
      const css=document.createElement('link');css.rel='stylesheet';css.href='/rota/vendor/leaflet.css';document.head.append(css);
      const script=document.createElement('script');script.src='/rota/vendor/leaflet.js';script.onload=resolve;
      script.onerror=()=>{library=null;reject(Error());};document.head.append(script);
    });
    return library;
  }
  async function showMap(which,owner){
    if(submitting||locked)return;
    active=which;mapOwner=owner;revisions[which]++;
    const slot=owner.querySelector('[data-map-slot]');if(slot&&slot!==panel.parentElement)slot.append(panel);
    panel.hidden=false;mapText(where(which)+' için haritaya dokunun veya haritanın ortasını seçin.');
    try{
      await loadMap();if(panel.hidden||owner!==mapOwner||which!==active)return;
      if(!map){
        map=L.map(panel.querySelector('#route-map'),{scrollWheelZoom:false,attributionControl:true}).setView(center,12);
        map.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
        map.on('click',e=>onMap([e.latlng.lat,e.latlng.lng]));marker('from');marker('to');
      }
      map.invalidateSize();
      const target=stops[which]?.coords||stops[which==='to'?'from':'to']?.coords||center;
      map.setView(target,stops[which]?16:Math.max(map.getZoom(),12));
      panel.scrollIntoView({block:'nearest'});
    }catch{mapText('Harita yüklenemedi. Yeniden deneyebilir veya çağrı merkezine ulaşabilirsiniz.');}
  }
  function gps(owner){
    if(submitting||locked)return;
    if(!navigator.geolocation){setStatus('from',owner,'Bu cihazda konum alınamadı. Haritadan seçebilirsiniz.');return;}
    const rev=++revisions.from;setStatus('from',owner,'Cihaz konumu bekleniyor…');
    navigator.geolocation.getCurrentPosition(p=>{
      if(rev!==revisions.from)return;
      if(!select('from',[p.coords.latitude,p.coords.longitude])){
        setStatus('from',owner,'Türkiye içinde bir hizmet konumunu haritadan seçin.');return;
      }
      if(map&&!panel.hidden)map.setView(stops.from.coords,16);
    },()=>{if(rev===revisions.from)setStatus('from',owner,'Konum alınamadı. Haritadan seçebilirsiniz.');},
      {enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  }
  function search(which){
    const part=field(which),input=part.querySelector('input'),query=input.value.trim(),list=part.querySelector('[data-matches]');
    list.replaceChildren();
    if(query.length<2){setStatus(which,calculator,'Adres veya yer adından en az iki karakter yazın.');return;}
    const rev=++revisions[which];
    setStatus(which,calculator,'Adresler aranıyor…');
    lookup({query,center:stops.from?.coords||center},data=>{
      if(rev!==revisions[which])return;
      setStatus(which,calculator,data.error?'Adres araması açılamadı. Haritadan seçebilirsiniz.':
        data.results?.length?'Uygun sonucu seçin.':'Adres bulunamadı. Cadde veya mahalle adıyla arayın ya da haritadan seçin.');
      for(const row of data.results||[]){
        const li=document.createElement('li'),btn=document.createElement('button');btn.type='button';btn.textContent=row.label;
        btn.onclick=()=>{select(which,row.coords,row.label.slice(0,240));if(map&&!panel.hidden)map.setView(row.coords,16);};li.append(btn);list.append(li);
      }
    });
  }
  panel.querySelector('[data-hide-map]').onclick=()=>{panel.hidden=true;};
  panel.querySelector('[data-center]').onclick=()=>{if(map){const c=map.getCenter();onMap([c.lat,c.lng]);}};
  if(quotePicker){
    for(const which of ['from','to']){
      const part=quoteField(which);
      if(!part)continue;
      part.querySelector('[data-quote-map]').onclick=()=>showMap(which,quotePicker);
    }
    quotePicker.querySelector('[data-quote-gps]').onclick=()=>gps(quotePicker);
    const clear=quotePicker.querySelector('[data-quote-clear]');
    if(clear)clear.onclick=()=>clearStop('to');
    for(const link of document.querySelectorAll('[data-prep-map]'))link.onclick=event=>{
      if(quotePicker.closest('fieldset')?.disabled)return;
      event.preventDefault();showMap(link.dataset.prepMap==='pickup'?'from':'to',quotePicker);
    };
    quotePicker.closest('form').addEventListener('reset',()=>{clearStop('from');clearStop('to');panel.hidden=true;});
  }
  if(!calculator)return;
  for(const which of ['from','to']){
    const part=field(which),input=part.querySelector('input');
    input.addEventListener('input',()=>clearStop(which,true));
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search(which);}});
    const toggle=part.querySelector('[data-search-toggle]');
    if(toggle)toggle.onclick=()=>{
      const box=part.querySelector('[data-address-search]');box.hidden=!box.hidden;
      toggle.setAttribute('aria-expanded',String(!box.hidden));if(!box.hidden)input.focus();
    };
    part.querySelector('[data-search]').onclick=()=>search(which);part.querySelector('[data-pick]').onclick=()=>showMap(which,calculator);
  }
  el('[data-gps]').onclick=()=>gps(calculator);
  async function call(endpoint,payload){
    const r=await fetch('/api/tasima/'+endpoint,payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{});
    const data=await r.json();if(!r.ok)throw Object.assign(Error(data.message||'İşlem tamamlanamadı.'),{quote:data.quote,status:r.status});return data;
  }
  const phone=el('#route-phone'), options=el('[data-payment-options]'),card=el('[data-card]'),later=el('[data-later]');
  const frame=el('[data-card-panel] iframe'), check=el('[data-check]'), storageName='rainix-tasima-siparis';
  const edit=el('[data-edit-trip]'),cancel=el('[data-cancel-trip]'),confirmCancel=el('[data-confirm-cancel]');
  const controls=el('[data-trip-controls]'),lockNote=el('[data-payment-lock]'),receipt=el('[data-trip-complete]');
  const defaultPhoneHint=phone.placeholder;
  let timer,finished=false,busy=false,replacementKey=null;
  function remember(value){try {if(value)sessionStorage.setItem(storageName,value);else sessionStorage.removeItem(storageName);}catch{}}
  function currentKey(){try{return sessionStorage.getItem(storageName);}catch{return null;}}
  function lockRoute(value){
    locked=value;
    phone.placeholder=value&&!phone.value?'Telefon doğrulandı':defaultPhoneHint;
    for(const n of calculator.querySelectorAll('.route-stops button,.route-stops input,.route-contact input,[data-calculate]'))n.disabled=value;
    if(value)panel.hidden=true;
  }
  function toggleCancel(open){
    el('#trip-cancel').hidden=!open;
    cancel.setAttribute('aria-expanded',String(open));
    if(open){
      el('[data-cancel-message]').textContent=locked
        ?'Ödeme adımı kapatılacak ve güzergâh silinecek. İşlemi iptal etmek istiyor musunuz?'
        :'Güzergâh, telefon ve fiyat bilgileri temizlensin mi?';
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
      'Ödeme sonucu bekleniyor. Çift tahsilatı önlemek için işlem sonuçlanana kadar düzenleme ve iptal kapalı.';
  }
  function resetTrip(keepStops=false){
    clearTimeout(timer);remember(null);replacementKey=null;submitting=false;
    setFrame();lockRoute(false);invalidate();check.hidden=true;panel.hidden=true;
    controls.hidden=true;lockNote.hidden=true;
    for(const which of ['from','to']){
      ++revisions[which];
      const point=field(which);
      point.querySelector('[data-address-search]').hidden=true;
      point.querySelector('[data-search-toggle]').setAttribute('aria-expanded','false');
      point.querySelector('[data-matches]').replaceChildren();
      if(keepStops)sync(which);else clearStop(which);
    }
    if(!keepStops)phone.value='';
    for(const name of ['offer-title','offer-note','card-total','later-total','sms-note'])el('[data-'+name+']').textContent='';
    form.reset();
  }
  function focusTrip(title){
    title.focus({preventScroll:true});
    calculator.scrollIntoView({block:'start'});
  }
  function backToTrip(editing,nextKey){
    resetTrip(editing);replacementKey=nextKey||null;
    status.textContent=editing?'Güzergâhı veya telefonunuzu değiştirip fiyatı yeniden hesaplayabilirsiniz.':'İşlem iptal edildi. Yeni bir güzergâh seçebilirsiniz.';
    focusTrip(el('#tasima-title'));
  }
  function complete(r){
    finished=true;
    resetTrip();
    const callback=r.state==='callback',title=el('#trip-complete-title');
    title.textContent=callback?'Geri arama talebiniz alındı':'Siparişiniz alındı';
    el('[data-trip-reference]').textContent=(callback?'Talep no: ':'Sipariş no: ')+r.reference;
    el('[data-total-label]').textContent=callback?'Fiyat için müşteri temsilcimiz sizinle iletişime geçecek.':
      r.state==='paid'?'Kartla ödenen tutar:':'Hizmet sonunda ödenecek tutar:';
    el('[data-total-value]').textContent=callback?'':amount(r.finalMinor/100);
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
    offer=q;showStep(2,q.kind!=='fixed');form.hidden=false;
    if(!locked)tripActions('offer');
    el('[data-sms-note]').textContent='Bu tarayıcıda daha önce doğruladığınız numarayla tekrar SMS kodu girmeden devam edebilirsiniz.';
    el('[data-buy]').textContent=q.kind==='fixed'?'Hizmeti satın al':'Geri arama talebi oluştur';
    el('[data-offer-title]').textContent=q.kind==='fixed'?'Taşıma fiyatınız · '+amount(q.price):'Temsilciden fiyat alın';
    const km=q.metres===null?'':'Karayoluyla yaklaşık '+(q.metres/1000).toLocaleString('tr-TR',{maximumFractionDigits:2})+' km. ';
    el('[data-offer-note]').textContent=km+(q.kind==='fixed'?'Seçtiğiniz güzergâha uygulanan Rainix taşıma tarifesi.':q.kind==='long'?
      'Bu güzergâh için fiyatı müşteri temsilcimiz belirler. Talebinizi bırakın, sizi arayalım.':
      'Yol mesafesi doğrulanamadı. Talebinizi bırakın, fiyat için sizi arayalım.');
    if(q.kind==='fixed'){el('[data-card-total]').textContent=amount(q.price*95/100);el('[data-later-total]').textContent=amount(q.price);}
  }
  phone.addEventListener('input',()=>{if(!locked&&!submitting)invalidate();});
  calc.onclick=async()=>{
    if(!stops.from||!stops.to){status.textContent='Alış ve bırakış noktalarının ikisini de seçin.';return;}
    if(!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(phone.value.replace(/[ ().-]/g,''))){
      status.textContent='Cep telefonu numaranızı 05xx xxx xx xx biçiminde yazın.';phone.focus();return;}
    const v=++version;calc.disabled=true;calc.setAttribute('aria-busy','true');status.textContent='Güzergâh ve taşıma fiyatı hesaplanıyor…';
    el('[data-offer]').hidden=true;options.hidden=true;result.textContent='';
    try{const q=await call('fiyat',{from:stops.from.coords,to:stops.to.coords});if(v!==version)return;
      status.textContent='';key=(q.kind==='fixed'&&replacementKey)||crypto.randomUUID();showOffer(q);focusTrip(el('[data-offer-title]'));}
    catch(e){if(v===version)status.textContent=e.message;}
    finally{if(v===version){calc.disabled=false;calc.removeAttribute('aria-busy');}}
  };
  const payload=()=>({from:stops.from.coords,to:stops.to.coords,pickup:stops.from.label,dropoff:stops.to.label,phone:phone.value.trim(),key,
    revision:offer.revision,price:offer.price,kind:offer.kind});
  form.onsubmit=async e=>{
    e.preventDefault();if(!offer||submitting||locked||finished)return;
    const action=offer.kind==='fixed'?'odeme':'talep';
    const order=payload();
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
        replacementKey=null;remember(key);renderOrder(r);
        if(!options.hidden&&!card.hidden)card.focus();
      }else complete({...r,state:'callback'});
    }catch(e){
      if(e.quote){key=crypto.randomUUID();showOffer(e.quote);}
      result.textContent=e instanceof TypeError?'Telefon doğrulanamadı. Sayfayı yenileyip tekrar deneyin.':e.message;
    }finally{submitting=false;el('[data-buy]').disabled=false;if(!form.hidden)lockRoute(false);}
  };
  function setFrame(url){
    const panel=el('[data-card-panel]');panel.hidden=!url;
    if(!url){frame.removeAttribute('src');el('[data-bank-link]').removeAttribute('href');return;}
    if(!/^https:\/\/payment\.rainix\.top\/pay\/[a-f0-9]{32}$/.test(url))throw Error('Ödeme sayfası doğrulanamadı.');
    if(frame.getAttribute('src')!==url)frame.src=url;
    el('[data-bank-link]').href=url;
  }
  function renderOrder(r,action){
    const {state,summary}=r;
    if(state==='cancelled'){backToTrip(action==='duzenle',r.replacementKey);return;}
    if(state==='later'||state==='paid'){complete(r);return;}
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
    const messages={failed:'Kart ödemesi başarısız oldu. Tekrar deneyebilir veya hizmet sonunda ödeyebilirsiniz.',
      unavailable:'Kartla ödeme şu anda açılamadı. Tekrar deneyebilir veya hizmet sonunda ödeyebilirsiniz.',
      review:'Ödeme tutarı kontrol ediliyor. Çağrı merkezi siparişinizi inceleyecek.',
      open:'Kartla ödemek için güvenli formu tamamlayın.',starting:'Ödeme oturumu açılıyor…',
      pending:'Bankadan ödeme sonucu bekleniyor.',selecting:'Ödeme yönteminizi seçin.'};
    result.textContent=messages[state]||'Ödeme durumu kontrol ediliyor.';
    setFrame(r.url);card.hidden=Boolean(r.url)||controls.hidden;later.hidden=controls.hidden;
    options.querySelector('h4').hidden=card.hidden&&later.hidden;
    if(r.url||controls.hidden){check.hidden=false;timer=setTimeout(()=>change('durum'),6000);}
  }
  async function change(action){
    if(busy||finished||!key)return;
    clearTimeout(timer);busy=true;card.disabled=later.disabled=check.disabled=edit.disabled=cancel.disabled=confirmCancel.disabled=true;lockRoute(true);
    remember(key);
    try{
      const r=await call(action,{key});renderOrder(r,action);
      if(action==='kart'&&r.url)el('[data-card-panel]').scrollIntoView({block:'start'});
    }catch(e){
      if(e.status===404){
        resetTrip();status.textContent='Bu işlem bulunamadı. Yeni bir fiyat hesaplayabilirsiniz.';return;
      }
      check.hidden=false;
      result.textContent=e.message||'Sipariş durumu alınamadı. Yeniden kontrol edin.';
    }finally{busy=false;card.disabled=later.disabled=check.disabled=edit.disabled=cancel.disabled=confirmCancel.disabled=false;}
  }
  card.onclick=()=>change('kart');later.onclick=()=>change('sonra');check.onclick=()=>change('durum');
  key=currentKey();if(key){showStep(3);form.hidden=true;result.textContent='Siparişiniz kontrol ediliyor…';change('durum');}
})();
