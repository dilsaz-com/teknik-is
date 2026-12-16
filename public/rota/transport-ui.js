(() => {
  const root=document.querySelector('#tasima');if(!root)return;
  const el=s=>root.querySelector(s);
  const centers={'adana-merkez':[36.991,35.324],mersin:[36.812,34.641],tarsus:[36.918,34.896],ceyhan:[37.026,35.814],
    yenice:[36.976,35.047],mezitli:[36.741,34.513],seyhan:[36.986,35.321],cukurova:[37.051,35.283],yuregir:[36.986,35.355]};
  const center=centers[document.body.dataset.region]||centers['adana-merkez'];
  const stops={from:null,to:null},revisions={from:0,to:0},markers={},jobs=new Map();
  let map,library,active='from',searchWorker,sequence=0,version=0,offer,key,submitting=false;
  const amount=n=>n.toLocaleString('tr-TR')+' TL',panel=el('[data-map-panel]'),status=el('[data-route-status]');
  const field=which=>el('[data-stop="'+which+'"]');
  const state=which=>field(which).querySelector('[data-picked]');
  const locationName=which=>which==='from'?'Alış':'Bırakış';
  const coordsLabel=p=>p.map(n=>n.toFixed(5)).join(', ');
  const calc=el('[data-calculate]'),form=el('[data-transport-request]'),result=el('[data-request-status]');
  function invalidate(){
    version++;offer=null;key=null;el('[data-offer]').hidden=true;
    result.textContent='';form.hidden=false;status.textContent='';calc.disabled=false;
  }
  function marker(which){
    markers[which]?.remove();markers[which]=null;
    if(map&&stops[which])markers[which]=L.marker(stops[which].coords,{title:locationName(which),icon:L.divIcon({
      className:'route-pin '+which,html:which==='from'?'A':'B',iconSize:[28,28],iconAnchor:[14,14]})}).addTo(map);
  }
  function select(which,coords,label){
    if(submitting)return;
    revisions[which]++;invalidate();
    const p=coords.map(n=>Number(n.toFixed(6)));
    stops[which]={coords:p,label:label||locationName(which)+' noktası '+coordsLabel(p)};
    const part=field(which);part.querySelector('input').value=stops[which].label;
    part.querySelector('[data-matches]').replaceChildren();
    state(which).textContent=locationName(which)+' noktası seçildi · '+coordsLabel(p);
    marker(which);
  }
  function onMap(coords){
    if(submitting)return;
    select(active,coords);
    if(active==='from'&&!stops.to){active='to';el('[data-map-prompt]').textContent='Şimdi aracın bırakılacağı noktaya dokunun.';}
    else{panel.hidden=true;status.textContent='Seçiminiz kaydedildi. İki nokta hazır olduğunda fiyatı hesaplayın.';}
  }
  function loadMap(){
    if(!library)library=new Promise((resolve,reject)=>{
      const css=document.createElement('link');css.rel='stylesheet';css.href='/rota/vendor/leaflet.css';document.head.append(css);
      const script=document.createElement('script');script.src='/rota/vendor/leaflet.js';script.onload=resolve;
      script.onerror=()=>{library=null;reject(Error());};document.head.append(script);
    });
    return library;
  }
  async function showMap(which){
    active=which;panel.hidden=false;
    el('[data-map-prompt]').textContent=locationName(which)+' için haritaya dokunun veya haritanın ortasını seçin.';
    try{
      await loadMap();
      if(!map){
        map=L.map('route-map',{scrollWheelZoom:false,attributionControl:true}).setView(center,12);
        map.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
        map.on('click',e=>onMap([e.latlng.lat,e.latlng.lng]));marker('from');marker('to');
      }
      map.invalidateSize();
      const target=stops[which]?.coords||stops[which==='to'?'from':'to']?.coords||center;
      map.setView(target,stops[which]?16:Math.max(map.getZoom(),12));
      panel.scrollIntoView({block:'nearest'});
    }catch{el('[data-map-prompt]').textContent='Harita yüklenemedi. Adres aramasını kullanabilir veya tekrar deneyebilirsiniz.';}
  }
  function search(which){
    const part=field(which),input=part.querySelector('input'),query=input.value.trim(),list=part.querySelector('[data-matches]');
    list.replaceChildren();
    if(query.length<2){state(which).textContent='Adres veya yer adından en az iki karakter yazın.';return;}
    if(!searchWorker){
      searchWorker=new Worker('/rota/address-search.js');
      searchWorker.onmessage=({data})=>{
        const job=jobs.get(data.id);if(!job)return;jobs.delete(data.id);
        if(job.rev!==revisions[job.which])return;
        const {which,list}=job;
        state(which).textContent=data.error?'Adres araması açılamadı. Haritadan seçebilirsiniz.':
          data.results.length?'Uygun sonucu seçin.':'Adres bulunamadı. Cadde veya mahalle adıyla arayın ya da haritadan seçin.';
        for(const row of data.results||[]){
          const li=document.createElement('li'),btn=document.createElement('button');btn.type='button';btn.textContent=row.label;
          btn.onclick=()=>{select(which,row.coords,row.label);if(map&&!panel.hidden)map.setView(row.coords,16);};li.append(btn);list.append(li);
        }
      };
      searchWorker.onerror=()=>{for(const job of jobs.values())state(job.which).textContent='Adres araması açılamadı. Haritadan seçebilirsiniz.';jobs.clear();searchWorker.terminate();searchWorker=null;};
    }
    const id=++sequence;jobs.set(id,{which,list,rev:++revisions[which]});
    state(which).textContent='Adresler aranıyor…';
    searchWorker.postMessage({id,query,center:stops.from?.coords||center});
  }
  for(const which of ['from','to']){
    const part=field(which),input=part.querySelector('input');
    input.addEventListener('input',()=>{revisions[which]++;stops[which]=null;marker(which);invalidate();state(which).textContent='';part.querySelector('[data-matches]').replaceChildren();});
    input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search(which);}});
    part.querySelector('[data-search]').onclick=()=>search(which);part.querySelector('[data-pick]').onclick=()=>showMap(which);
  }
  el('[data-hide-map]').onclick=()=>{panel.hidden=true;};
  el('[data-center]').onclick=()=>{if(map){const c=map.getCenter();onMap([c.lat,c.lng]);}};
  el('[data-gps]').onclick=()=>{
    if(!navigator.geolocation){state('from').textContent='Bu cihazda konum alınamadı. Adres arayın veya haritadan seçin.';return;}
    const v=++revisions.from;state('from').textContent='Cihaz konumu bekleniyor…';
    navigator.geolocation.getCurrentPosition(p=>{
      if(v!==revisions.from)return;select('from',[p.coords.latitude,p.coords.longitude],'Cihaz konumu');
      if(map&&!panel.hidden)map.setView(stops.from.coords,16);
    },()=>{if(v===revisions.from)state('from').textContent='Konum alınamadı. Adres arayın veya haritadan seçin.';},
      {enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  };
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
