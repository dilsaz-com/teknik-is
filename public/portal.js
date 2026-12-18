(() => {
  const selector=document.querySelector('.location-choice select');
  const filters=document.querySelector('.service-filters');
  const cards=[...document.querySelectorAll('[data-item]')];
  const regions=new Map([...document.querySelectorAll('[data-area]')].map(el=>[el.dataset.area,
    new Map([...el.querySelectorAll('[data-destination]')].map(link=>[link.dataset.destination,link.href]))]));
  function refresh(){
    const links=regions.get(selector.value);
    const group=filters.querySelector('[aria-pressed=true]').dataset.group;
    for(const card of cards){
      const href=links?.get(card.dataset.item);
      card.hidden=!href||(group!=='all'&&group!==card.dataset.kind);
      if(href)card.href=href;
    }
  }
  selector.onchange=refresh;
  filters.onclick=event=>{
    const selected=event.target.closest('[data-group]');
    if(!selected)return;
    for(const button of filters.querySelectorAll('button'))button.setAttribute('aria-pressed',String(selected===button));
    refresh();
  };
  selector.parentNode.hidden=false;filters.hidden=false;
  window.addEventListener('pageshow',refresh);
  refresh();
})();
(()=>{
  const $=s=>document.querySelector(s),select=$('.location-choice select'),guide=$('#guide');
  const centers={'adana-merkez':[36.991,35.324],mersin:[36.812,34.641],tarsus:[36.918,34.896],ceyhan:[37.026,35.814],
    yenice:[36.976,35.047],mezitli:[36.741,34.513],seyhan:[36.986,35.321],cukurova:[37.051,35.283],yuregir:[36.986,35.355]};
  const norm=t=>t.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ı','i');
  function setArea(id){
    select.value=id;select.dispatchEvent(new Event('change'));
    $('#region-status').textContent=select.selectedOptions[0].textContent+' seçildi. Listeden değiştirebilirsiniz.';
  }
  const locate=$('.locate-region');locate.hidden=false;
  locate.querySelector('button').onclick=()=>{
    const msg=$('#region-status');
    const fail=()=>msg.textContent='Konum alınamadı. Listeden bölge seçebilirsiniz.';
    if(!navigator.geolocation)return fail();
    msg.textContent='Yakın bölge aranıyor…';
    navigator.geolocation.getCurrentPosition(({coords:c})=>{
      const [id,km]=Object.entries(centers).map(([id,[y,x]])=>[id,Math.hypot(111*(y-c.latitude),89*(x-c.longitude))]).sort((a,b)=>a[1]-b[1])[0];
      if(km>45){msg.textContent='Hizmet bölgenizi listeden seçin.';return;}
      setArea(id);
    },fail,{timeout:10000});
  };
  const words=[
    ['motosiklet-yol-yardim',/(motor|scooter).*(yol|lastik|cek|tasima)|cekici.*(motor|scooter)/],
    ['cekici',/cekici|kurtar|tasima|kaza yapt/],
    ['motosiklet-tamircisi',/(motor|scooter).*(tamir|servis|bakim)/],
    ['motosiklet-yardim',/motosiklet|scooter/],
    ['yol-yardim',/araba|arac|mars|aku|yolda|yol\s*yardim|lastik|otomobil/],
    ['guvenlik-kamerasi',/kamera|dvr|nvr/],['kazan-dairesi',/kazan|kalorifer/],
    ['endustriyel-borulama',/borulama|sanayi.*boru|buhar/],['endustriyel-bakim',/fabrika|makine|santiye/],
    ['profil-dograma',/kapi|korkuluk|demir|dograma/],['celik-konstruksiyon',/celik|cati|sundurma/],
    ['elektrik-ustasi',/elektrik|priz|sigorta|lamba|aydinlatma|sartel|salter/],
    ['sihhi-tesisat',/\bsu(?:yu|yum|cu)?\b|tesisat|musluk|gider|lavabo|boru|kacak|klozet|tikani|tikanik/]
  ];
  guide.hidden=false;
  guide.onsubmit=async e=>{
    e.preventDefault();
    const issue=$('#issue').value.trim(),t=norm(issue),result=$('#suggestion');
    let id=words.find(([,pattern])=>pattern.test(t))?.[0],prefix='';
    // Prefer the more specific area in searches such as “Mersin Tarsus Yenice”.
    const region=['yenice','mezitli','ceyhan','cukurova','seyhan','yuregir','tarsus','mersin'].find(k=>t.includes(k))
      ||(t.includes('adana')?'adana-merkez':null);
    if(region)setArea(region);
    if($('#use-ai').checked){
      result.textContent='Hizmetler inceleniyor…';
      try{
        const r=await fetch('/api/merkez/suggest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({issue,consent:true})});
        const name=(await r.json()).service;
        if(words.some(([s])=>s===name))id=name;else prefix='Yerel eşleştirme · ';
      }catch{prefix='Yerel eşleştirme · ';}
    }
    const card=id&&document.querySelector('[data-item="'+id+'"]');
    if(!card){result.textContent='Sorunu biraz daha anlatın veya aşağıdan hizmet seçin.';return;}
    const link=document.createElement('a');
    const dest=new URL(card.href);dest.pathname='/teklif-iste/';
    link.href=dest;link.textContent=card.querySelector('h3').textContent+' · '+select.selectedOptions[0].textContent+' →';
    result.textContent=prefix+'Konumu ve ayrıntıları kontrol ederek talep oluşturun. ';
    result.append(link);
  };
  select.addEventListener('change',()=>{$('#suggestion').textContent='';$('#region-status').textContent='';});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();const b=$('#install');b.hidden=false;b.onclick=async()=>{await e.prompt();b.hidden=true;};
  });
})();
