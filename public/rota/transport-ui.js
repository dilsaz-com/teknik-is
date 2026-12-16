(() => {
  const calculator=document.querySelector('#tasima');
  const quotePicker=document.querySelector('[data-quote-location]');
  if(!calculator&&!quotePicker)return;
  const root=calculator||quotePicker,el=s=>root.querySelector(s);
  const centers={'adana-merkez':[36.991,35.324],mersin:[36.812,34.641],tarsus:[36.918,34.896],ceyhan:[37.026,35.814],
    yenice:[36.976,35.047],mezitli:[36.741,34.513],seyhan:[36.986,35.321],cukurova:[37.051,35.283],yuregir:[36.986,35.355]};
  const center=centers[document.body.dataset.region]||centers['adana-merkez'];
  const stops={from:null,to:null},revisions={from:0,to:0},markers={},jobs=new Map();
  let map,library,active='from',mapOwner=root,searchWorker,sequence=0,version=0,offer,key,submitting=false;
  const amount=n=>n.toLocaleString('tr-TR')+' TL',panel=document.querySelector('[data-map-panel]'),status=el('[data-route-status]');
  const field=which=>calculator?.querySelector('[data-stop="'+which+'"]');
  const quoteKey=which=>which==='from'?'pickup':'dropoff';
  const quoteField=which=>quotePicker?.querySelector('[data-quote-stop="'+quoteKey(which)+'"]');
  const where=which=>which==='from'?'Alış':'Bırakış';
  const coordsLabel=p=>p.map(n=>n.toFixed(5)).join(', ');
  const calc=el('[data-calculate]'),form=el('[data-transport-request]'),result=el('[data-request-status]');
  function setStatus(which,owner,text){
    const node=owner===quotePicker?quoteField(which)?.querySelector('[data-quote-status]'):field(which)?.querySelector('[data-picked]');
    if(node)node.textContent=text;
  }
  function invalidate(){
    if(!calc)return;
    version++;offer=null;key=null;el('[data-offer]').hidden=true;
    result.textContent='';form.hidden=false;status.textContent='';calc.disabled=false;
  }
  function marker(which){
    markers[which]?.remove();markers[which]=null;
    if(map&&stops[which])markers[which]=L.marker(stops[which].coords,{title:where(which),icon:L.divIcon({
      className:'route-pin '+which,html:which==='from'?'A':'B',iconSize:[28,28],iconAnchor:[14,14]})}).addTo(map);
  }
  function sync(which){
    const part=quoteField(which);
    if(!part)return;
    const stop=stops[which],prefix=quoteKey(which);
    part.querySelector('[name="'+prefix+'Coords"]').value=stop?JSON.stringify(stop.coords):'';
    part.querySelector('[name="'+prefix+'Label"]').value=stop?.label||'';
    part.querySelector('[data-selection]').textContent=stop?stop.label+' · '+coordsLabel(stop.coords):'';
    part.querySelector('[data-quote-status]').textContent='';
    const clear=part.querySelector('[data-quote-clear]');if(clear)clear.hidden=!stop;
  }
  function clearStop(which,keepSearch=false){
    if(submitting)return;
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
        searchWorker=new Worker('/rota/address-search.js');
        searchWorker.onmessage=({data})=>{const job=jobs.get(data.id);jobs.delete(data.id);job?.(data);};
        searchWorker.onerror=()=>{for(const job of jobs.values())job({error:true});jobs.clear();searchWorker.terminate();searchWorker=null;};
      }
      const id=++sequence;jobs.set(id,done);searchWorker.postMessage({...data,id});
    }catch{done({error:true});}
  }
  function select(which,coords,label,locateNearby=false){
    if(submitting)return false;
    const [lat,lon]=coords;
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<35.7||lat>42.2||lon<25.6||lon>45)return false;
    const rev=++revisions[which];invalidate();
    const p=coords.map(n=>Number(n.toFixed(6)));
    stops[which]={coords:p,label:label||'Harita noktası'};
    const part=field(which);
    if(part){
      part.querySelector('input').value=label||coordsLabel(p);
      part.querySelector('[data-matches]').replaceChildren();
      const searchPanel=part.querySelector('[data-address-search]');
      if(searchPanel){searchPanel.hidden=true;part.querySelector('[data-search-toggle]').setAttribute('aria-expanded','false');}
      setStatus(which,calculator,where(which)+' noktası seçildi · '+(label?label+' · ':'')+coordsLabel(p));
    }
    marker(which);sync(which);
    if(locateNearby)lookup({near:p},data=>{
      if(rev!==revisions[which]||!data.nearby)return;
      stops[which].label=(data.nearby.slice(0,225)+' yakınında');
      sync(which);
    });
    return true;
  }
  const mapText=text=>{panel.querySelector('[data-map-prompt]').textContent=text;};
  function onMap(coords){
    if(submitting)return;
    if(!select(active,coords,null,true)){mapText('Türkiye içinde bir nokta seçin.');return;}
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
    if(submitting)return;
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
    if(submitting)return;
    if(!navigator.geolocation){setStatus('from',owner,'Bu cihazda konum alınamadı. Haritadan seçebilirsiniz.');return;}
    const rev=++revisions.from;setStatus('from',owner,'Cihaz konumu bekleniyor…');
    navigator.geolocation.getCurrentPosition(p=>{
      if(rev!==revisions.from)return;
      if(!select('from',[p.coords.latitude,p.coords.longitude],'Cihaz konumu',true)){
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
    const data=await r.json();if(!r.ok)throw Object.assign(Error(data.message||'İşlem tamamlanamadı.'),{quote:data.quote});return data;
  }
  function tariffs(t){
    const box=el('[data-rates]');box.replaceChildren();
    for(const line of [t.first_km+' km dahil · '+amount(t.first_price),t.first_km+' km üzeri – '+t.second_km+' km dahil · '+amount(t.second_price),t.second_km+' km üzeri · Temsilci fiyatlandırır']){
      const span=document.createElement('span');span.textContent=line;box.append(span);
    }
  }
  call('tarife').then(tariffs).catch(()=>{el('[data-rates]').textContent='Güncel fiyatı iki noktayı seçerek kontrol edin.';});
  function showOffer(q){
    offer=q;el('[data-offer]').hidden=false;form.hidden=false;
    el('[data-offer-title]').textContent=q.price!==null?amount(q.price):'Temsilciden fiyat alın';
    const km=q.metres===null?'':'Karayoluyla yaklaşık '+(Math.ceil(q.metres/10)/100).toLocaleString('tr-TR',{maximumFractionDigits:2})+' km. ';
    el('[data-offer-note]').textContent=km+(q.kind==='fixed'?'Bu güzergâh için araç taşıma ücreti.':q.kind==='long'?
      'Güzergâh '+q.limit+' km sınırını aşıyor. Talebinizi gönderdiğinizde fiyat için müşteri temsilcimiz sizinle iletişime geçecek.':
      'Bu noktalar arasında yol mesafesi doğrulanamadı. Talebinizi gönderdiğinizde müşteri temsilcimiz fiyat için sizi arayacak.');
  }
  calc.onclick=async()=>{
    if(!stops.from||!stops.to){status.textContent='Alış ve bırakış noktalarının ikisini de seçin.';return;}
    const v=++version;calc.disabled=true;status.textContent='Karayolu mesafesi hesaplanıyor…';el('[data-offer]').hidden=true;
    try{
      const q=await call('fiyat',{from:stops.from.coords,to:stops.to.coords});if(v!==version)return;
      status.textContent='';key=crypto.randomUUID();showOffer(q);
    }catch(e){if(v===version)status.textContent=e.message||'Fiyat alınamadı. Tekrar deneyin.';}
    finally{if(v===version)calc.disabled=false;}
  };
  form.onsubmit=async e=>{
    e.preventDefault();if(!offer||submitting)return;
    const phone=el('#route-phone').value.trim();
    if(!/^\+?[\d\s()-]{7,24}$/.test(phone)||!/^\d{10,15}$/.test(phone.replace(/\D/g,''))){result.textContent='Alan koduyla birlikte geçerli bir telefon numarası yazın.';return;}
    submitting=true;root.querySelectorAll('button,input').forEach(n=>n.disabled=true);result.textContent='Talebiniz kaydediliyor…';
    try{
      const r=await call('talep',{from:stops.from.coords,to:stops.to.coords,pickup:stops.from.label,dropoff:stops.to.label,phone,key,
        revision:offer.revision,price:offer.price,kind:offer.kind});
      form.hidden=true;offer=null;result.textContent=r.message+' Talep no: '+r.reference;
    }catch(e){if(e.quote)showOffer(e.quote);result.textContent=e.message||'Gönderim onayı alınamadı. Tekrar deneyebilirsiniz.';}
    finally{submitting=false;root.querySelectorAll('button,input').forEach(n=>n.disabled=false);}
  };
})();
