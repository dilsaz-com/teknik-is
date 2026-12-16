(() => {
  const calculator=document.querySelector('#tasima');
  const quotePicker=document.querySelector('[data-quote-location]');
  if(!calculator&&!quotePicker)return;
  const root=calculator||quotePicker,el=s=>root.querySelector(s);
  const centers={'adana-merkez':[36.991,35.324],mersin:[36.812,34.641],tarsus:[36.918,34.896],ceyhan:[37.026,35.814],
    yenice:[36.976,35.047],mezitli:[36.741,34.513],seyhan:[36.986,35.321],cukurova:[37.051,35.283],yuregir:[36.986,35.355]};
  const center=centers[document.body.dataset.region]||centers['adana-merkez'];
  const stops={from:null,to:null},revisions={from:0,to:0},markers={},jobs=new Map();
  let map,library,active='from',mapOwner=root,searchWorker,sequence=0,version=0,offer,key,submitting=false,locked=false;
  const amount=n=>n.toLocaleString('tr-TR')+' TL',panel=document.querySelector('[data-map-panel]'),status=el('[data-route-status]');
  const field=which=>calculator?.querySelector('[data-stop="'+which+'"]');
  const quoteKey=which=>which==='from'?'pickup':'dropoff';
  const quoteField=which=>quotePicker?.querySelector('[data-quote-stop="'+quoteKey(which)+'"]');
  const where=which=>which==='from'?'Alış':'Bırakış';
  const calc=el('[data-calculate]'),form=el('[data-transport-request]'),result=el('[data-request-status]');
  function setStatus(which,owner,text){
    const node=owner===quotePicker?quoteField(which)?.querySelector('[data-quote-status]'):field(which)?.querySelector('[data-picked]');
    if(node)node.textContent=text;
  }
  function invalidate(){
    if(!calc)return;
    version++;offer=null;key=null;el('[data-offer]').hidden=true;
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
      part.querySelector('[data-quote-map]').onclick=()=>showMap(which,quotePicker);
    }
    quotePicker.querySelector('[data-quote-gps]').onclick=()=>gps(quotePicker);
    quotePicker.querySelector('[data-quote-clear]').onclick=()=>clearStop('to');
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
  let timer,finished=false,busy=false;
  function remember(value){try {if(value)sessionStorage.setItem(storageName,value);else sessionStorage.removeItem(storageName);}catch{}}
  function currentKey(){try{return sessionStorage.getItem(storageName);}catch{return null;}}
  function lockRoute(value){
    locked=value;
    for(const n of calculator.querySelectorAll('.route-stops button,.route-stops input,.route-contact input,[data-calculate]'))n.disabled=value;
    if(value)panel.hidden=true;
  }
  function showOffer(q){
    offer=q;el('[data-offer]').hidden=false;form.hidden=false;
    el('[data-sms-note]').textContent=q.kind==='fixed'?'Ödeme seçeneklerinden önce cep telefonunuzu SMS koduyla doğrulayın.':'Talebinizi göndermeden önce cep telefonunuzu SMS koduyla doğrulayın.';
    el('[data-buy]').textContent=q.kind==='fixed'?'Hizmeti satın al':'Geri arama talebi oluştur';
    el('[data-offer-title]').textContent=q.kind==='fixed'?'Taşıma fiyatınız · '+amount(q.price):'Temsilciden fiyat alın';
    const km=q.metres===null?'':'Karayoluyla yaklaşık '+(q.metres/1000).toLocaleString('tr-TR',{maximumFractionDigits:2})+' km. ';
    el('[data-offer-note]').textContent=km+(q.kind==='fixed'?'Seçtiğiniz güzergâha uygulanan Rainix taşıma tarifesi.':q.kind==='long'?
      'Bu güzergâh için fiyatı müşteri temsilcimiz belirler. Talebinizi bırakın, sizi arayalım.':
      'Yol mesafesi doğrulanamadı. Talebinizi bırakın, fiyat için sizi arayalım.');
    if(q.kind==='fixed'){el('[data-card-total]').textContent=amount(q.price*95/100);el('[data-later-total]').textContent=amount(q.price);}
  }
  phone.addEventListener('input',invalidate);
  calc.onclick=async()=>{
    if(!stops.from||!stops.to){status.textContent='Alış ve bırakış noktalarının ikisini de seçin.';return;}
    if(!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(phone.value.replace(/[ ().-]/g,''))){
      status.textContent='Cep telefonu numaranızı 05xx xxx xx xx biçiminde yazın.';phone.focus();return;}
    const v=++version;calc.disabled=true;calc.setAttribute('aria-busy','true');status.textContent='Güzergâh ve taşıma fiyatı hesaplanıyor…';
    el('[data-offer]').hidden=true;options.hidden=true;result.textContent='';
    try{const q=await call('fiyat',{from:stops.from.coords,to:stops.to.coords});if(v!==version)return;
      status.textContent='';key=crypto.randomUUID();showOffer(q);el('[data-offer-title]').focus();}
    catch(e){if(v===version)status.textContent=e.message;}
    finally{if(v===version){calc.disabled=false;calc.removeAttribute('aria-busy');}}
  };
  const payload=()=>({from:stops.from.coords,to:stops.to.coords,pickup:stops.from.label,dropoff:stops.to.label,phone:phone.value.trim(),key,
    revision:offer.revision,price:offer.price,kind:offer.kind});
  form.onsubmit=async e=>{
    e.preventDefault();if(!offer||submitting)return;
    const action=offer.kind==='fixed'?'odeme':'talep';
    const order=payload();
    submitting=true;el('[data-buy]').disabled=true;result.textContent='';
    try{
      const r=await window.rainixVerifyPhone(order.phone,action,proof=>call(action,{...order,...proof}));
      if(!r)return;
      form.hidden=true;
      if(action==='odeme'){
        remember(key);lockRoute(true);renderOrder(r);
        if(!card.hidden)card.focus();
      }else result.textContent=r.message+' Talep no: '+r.reference;
    }catch(e){
      if(e.quote){key=crypto.randomUUID();showOffer(e.quote);}
      result.textContent=e instanceof TypeError?'Telefon doğrulanamadı. Sayfayı yenileyip tekrar deneyin.':e.message;
    }finally{submitting=false;el('[data-buy]').disabled=false;}
  };
  el('[data-edit-trip]').onclick=()=>{
    remember(null);lockRoute(false);invalidate();phone.focus();
  };
  function setFrame(url){
    const panel=el('[data-card-panel]');panel.hidden=!url;
    if(!url){frame.removeAttribute('src');return;}
    if(!/^https:\/\/payment\.rainix\.top\/pay\/[a-f0-9]{32}$/.test(url))throw Error('Ödeme sayfası doğrulanamadı.');
    if(frame.getAttribute('src')!==url)frame.src=url;
    el('[data-bank-link]').href=url;
  }
  function renderOrder(r){
    const {state,summary}=r;
    if(summary){
      for(const which of ['from','to']){
        const coords=summary[which],label=summary[quoteKey(which)];
        if(stops[which]?.coords.every((value,i)=>value===coords[i]))continue;
        const legacy=label==='Cihaz konumu'||label==='Harita noktası'||label.endsWith(' yakınında');
        setStop(which,coords,legacy?null:label);
      }
      showOffer(summary);form.hidden=true;options.hidden=false;
    }
    el('[data-edit-trip]').hidden=state!=='selecting';
    check.hidden=true;later.hidden=false;card.hidden=false;card.firstChild.textContent=state==='failed'?'Kartla tekrar dene ':'Kartla şimdi öde ';
    if(state==='later'||state==='paid'){
      finished=true;setFrame();options.hidden=true;
      result.textContent='Siparişiniz alındı. Sipariş no: '+r.reference+'. '+(state==='paid'?'Kartla ödenen tutar: ':'Hizmet sonunda ödenecek tutar: ')+amount(r.finalMinor/100)+'.';
      remember(null);return;
    }
    const messages={failed:'Kart ödemesi başarısız oldu. Tekrar deneyebilir veya hizmet sonunda ödeyebilirsiniz.',
      unavailable:'Kartla ödeme şu anda açılamadı. Tekrar deneyebilir veya hizmet sonunda ödeyebilirsiniz.',
      review:'Ödeme tutarı kontrol ediliyor. Çağrı merkezi siparişinizi inceleyecek.',
      open:'Kartla ödemek için güvenli formu tamamlayın.',starting:'Ödeme oturumu açılıyor…',
      pending:'Bankadan ödeme sonucu bekleniyor.',selecting:'Ödeme yönteminizi seçin.'};
    result.textContent=messages[state]||'Ödeme durumu kontrol ediliyor.';
    setFrame(r.url);card.hidden=Boolean(r.url)||state==='review';later.hidden=['pending','starting','review'].includes(state);
    if(r.url||state==='review'){check.hidden=false;timer=setTimeout(()=>change('durum'),6000);}
  }
  async function change(action){
    if(busy||finished)return;
    clearTimeout(timer);busy=true;card.disabled=later.disabled=check.disabled=true;lockRoute(true);
    remember(key);
    try{
      const r=await call(action,{key});renderOrder(r);
    }catch(e){
      if(e.quote||e.status===404){
        remember(null);lockRoute(false);options.hidden=true;check.hidden=true;
        if(e.quote){key=crypto.randomUUID();showOffer(e.quote);}
      }else{check.hidden=false;}
      result.textContent=e.message||'Sipariş durumu alınamadı. Yeniden kontrol edin.';
    }finally{busy=false;card.disabled=later.disabled=check.disabled=false;}
  }
  card.onclick=()=>change('kart');later.onclick=()=>change('sonra');check.onclick=()=>change('durum');
  key=currentKey();if(key){el('[data-offer]').hidden=false;form.hidden=true;change('durum');}
})();
