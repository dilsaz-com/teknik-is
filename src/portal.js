import {digits,regionName} from './catalog.js';
import {contactBar,escape,icon,mainHost,portalLogo} from './ui.js';
import {googleTagHead, measurementScripts,preferenceButton,preferencePanel} from './measurement.js';

const categories={road:'Araç ve yol',home:'Ev ve iş yeri',industry:'Sanayi ve yapı'};
const entries=[
  ['cekici','road','Çekici ve araç taşıma','Aracın alınacağı ve bırakılacağı yerleri haritada seçin. Mesafeye göre taşıma ücretini öğrenin.'],
  ['sihhi-tesisat','home','Sıhhi tesisat','Su kaçağı, tıkalı gider, musluk ve rezervuar arızaları için tesisat desteği alın.'],
  ['elektrik-ustasi','home','Elektrik ustası','Atan sigorta, çalışmayan priz veya aydınlatma sorunları için elektrikçi talebi oluşturun.'],
  ['yol-yardim','road','Otomobil yol yardımı','Akü, lastik veya çalışmayan araç için bulunduğunuz yerde hangi desteğin uygun olduğunu öğrenin.'],
  ['guvenlik-kamerasi','home','Güvenlik kamerası','Ev, apartman ve iş yerleri için kamera montajı, kayıt cihazı bakımı ve arıza onarımı planlayın.'],
  ['motosiklet-yol-yardim','road','Motosiklet yol yardımı','Yolda kalan motosikletinizin konumunu paylaşın. Yerinde yardım veya servise taşıma talep edin.'],
  ['motosiklet-tamircisi','road','Motosiklet servisi','Periyodik bakım, fren, zincir ve motor arızaları için motosikletinize uygun servis desteği alın.'],
  ['motosiklet-yardim','road','Motosiklet teknik desteği','Motosikletiniz marş almıyor veya bir uyarı ışığı mı yandı? Belirtileri paylaşın, sonraki adımı görüşelim.'],
  ['celik-konstruksiyon','industry','Çelik konstrüksiyon ve çatı','Çelik taşıyıcı sistem, fabrika çatısı ve sundurma projeleri için keşif ve montaj talep edin.'],
  ['profil-dograma','industry','Demir doğrama','Ölçüye göre metal kapı, korkuluk ve profil çerçeve imalatı veya onarımı için teklif alın.'],
  ['endustriyel-borulama','industry','Boru montajı ve onarımı','Tesisinizdeki boru hatlarının montajı, hasarlı bölümlerin değişimi ve kaçak onarımını planlayın.'],
  ['kazan-dairesi','industry','Kazan dairesi','Yeni kazan dairesi kurulumu, ekipman yerleşimi ve boru bağlantıları için teknik keşif isteyin.'],
  ['endustriyel-bakim','industry','Endüstriyel bakım','Fabrika, atölye ve şantiyelerde metal aksamın bakım ve onarımını çalışma takviminize göre planlayın.']
];
export const portalRoute={domain:mainHost,hubDomain:mainHost,id:'rnx-yardim',paths:['/']};
export const portalHosts=[mainHost,'www.'+mainHost];

export function renderPortal(sites){
  const hubs=[...new Set(sites.values())].filter(s=>s.publication.serviceHub);
  const {business}=hubs[0];
  const {phone,whatsappPhone}=business;
  const tel='tel:+'+digits(phone),number=phone.replace(/^\+90 (\d+) /,'0 ($1) ');
  const whatsapp='https://wa.me/'+digits(whatsappPhone||phone)+'?text='+encodeURIComponent('Merhaba RNX Yardım, hizmetleriniz hakkında bilgi almak istiyorum.');
  const contact={tel,whatsapp},url='https://'+mainHost+'/';
  const portalImage='/images/rnx-yardim.webp';
  const partner='https://cekici.'+mainHost+'/cekici-basvuru/';
  const title='RNX Yardım | Adana ve Mersin’de yol yardımı ve teknik servis';
  const description='Adana ve Mersin’de çekici, yol yardımı, tesisat, elektrik, motosiklet servisi ve sanayi hizmetleri için bölgenizi seçin veya RNX Yardım hattına ulaşın.';
  const all=[...new Set(sites.values())];
  const regions=[...new Map(all.map(s=>[s.region.id,s.region])).values()];
  const choices=new Map(all.map(s=>[s.region.id+'/'+s.service.id,s.publication.domain]));
  const services=entries.map(([id,category,name,info])=>{
    const hub=hubs.find(s=>s.service.id===id);
    if(!hub)throw Error('Hizmet merkezi eksik '+id);
    return {id,category,name,info,link:'https://'+hub.publication.domain+'/',image:hub.service.image,alt:hub.service.imageAlt};
  });
  const schema={'@context':'https://schema.org','@graph':[
    {'@type':'Organization','@id':url+'#kurum',name:business.name,url,logo:url+'rnx-yardim.svg',telephone:'+'+digits(phone),areaServed:['Adana','Mersin']},
    {'@type':'WebSite',name:business.name,url,inLanguage:'tr',publisher:{'@id':url+'#kurum'}},
    {'@type':'ItemList',name:'RNX Yardım hizmetleri',itemListElement:services.map((s,i)=>({'@type':'ListItem',position:i+1,url:s.link,name:s.name}))}
  ]};
  const groups=Object.entries(categories).map(([id,label])=>`<button type="button" data-group="${id}" aria-pressed="false">${label}</button>`).join('');
  const cards=services.map((s,i)=>`<a class="service-tile" data-item="${s.id}" data-kind="${s.category}" href="${s.link}">
    <div class="tile-photo"><img src="${s.image}" alt="${escape(s.alt)}" width="640" height="384" loading="${i<4?'eager':'lazy'}" decoding="async"></div>
    <div class="tile-info"><h3>${s.name}${icon('arrow')}</h3><p>${s.info}</p></div></a>`).join('');
  const regionalList=regions.map(r=>`<details data-area="${r.id}"><summary>${escape(regionName(r))}${icon('plus')}</summary><div>
    ${services.map(s=>{
      const host=choices.get(r.id+'/'+s.id);
      return host?`<a data-destination="${s.id}" href="https://${host}/">${s.name}${icon('arrow')}</a>`:'';
    }).join('')}</div></details>`).join('');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8">${googleTagHead}<meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${url}">
  <meta property="og:locale" content="tr_TR"><meta property="og:type" content="website"><meta property="og:title" content="${title}">
  <meta property="og:site_name" content="RNX Yardım"><meta property="og:url" content="${url}"><meta property="og:description" content="${description}">
  <meta property="og:image" content="https://${mainHost}${portalImage}"><meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(schema).replaceAll('<','\\u003c')}</script>
  <link rel="manifest" href="/app.webmanifest"><meta name="theme-color" content="#11283c"><link rel="apple-touch-icon" href="/rnx-192.png">
  <link rel="icon" href="/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/portal.css">
  <link rel="preload" href="/fonts/DMSans.woff2" as="font" type="font/woff2" crossorigin>
  ${measurementScripts}<script src="/portal.js" defer></script></head>
  <body class="portal" data-page-type="home" data-publication="rnx-yardim" data-service="genel" data-region="adana-mersin">
  <a class="skip" href="#hizmetler">Hizmetlere geç</a>
  <header><div class="wrap portal-top">${portalLogo}
    <nav aria-label="Ana menü"><a href="#hizmetler">Hizmetler</a><a href="/taleplerim/">Taleplerim</a><a href="/is-ortagi/">İş ortağı olun ${icon('arrow')}</a></nav>
    <a class="portal-tel" href="${tel}">${icon('phone')}${number}</a>
  </div></header>
  <main>
    <section class="welcome">
      <img class="welcome-image" src="${portalImage}" width="1536" height="1024" fetchpriority="high" alt="Servis aracının yanında telefonuyla bekleyen teknisyen">
      <div class="wrap"><div class="welcome-content">
        <p class="service-area">${icon('pin')}Adana ve Mersin</p>
        <h1>Nasıl yardımcı<br><em>olabiliriz?</em></h1>
        <p class="summary">Yolda, evde veya iş yerinde ihtiyacınız olan hizmeti seçin. Dilerseniz bizi arayın ya da WhatsApp’tan yazın.</p>
        <div class="welcome-actions"><a class="portal-call" href="${tel}">${icon('phone')}Yardım hattını ara</a>
          <a class="portal-chat" href="${whatsapp}" data-contact="whatsapp_click">${icon('chat')}WhatsApp’tan yaz</a></div>
      </div></div>
    </section>
    <section class="wrap quick">
      <div class="account-links"><a href="/taleplerim/">Taleplerim ${icon('arrow')}</a><a href="/is-ortagi/">İş ortağı paneli ${icon('arrow')}</a><button hidden id="install">Telefona yükle</button></div>
      <form id="guide" hidden>
        <label for="issue">Hangi hizmeti seçmeliyim?</label>
        <div><input id="issue" placeholder="Örn. Arabam çalışmıyor, Seyhan’dayım" required maxlength="260"><button>Hizmet bul</button></div>
        <label class="opt-ai"><input type="checkbox" id="use-ai"> Sorumu Cloudflare yapay zekâ modeliyle incele. Kişisel bilgi yazmayın.</label>
        <p id="suggestion" role="status"></p>
      </form>
    </section>
    <section id="hizmetler" class="wrap portal-catalog">
      <div class="catalog-head"><h2>Hizmetlerimiz</h2>
        <label class="location-choice" hidden>${icon('pin')}<select aria-label="Hizmet bölgenizi seçin">${regions.map(r=>`<option value="${r.id}">${escape(regionName(r))}</option>`).join('')}</select>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg></label></div>
      <div class="locate-region" hidden><button type="button">${icon('locate')}Konumumdan bölgeyi bul</button><span role="status"></span></div>
      <div class="service-filters" hidden role="group" aria-label="Hizmet türü"><button type="button" aria-pressed="true" data-group="all">Tümü</button>${groups}</div>
      <div class="service-grid">${cards}</div>
      <p class="portal-help">Hangi hizmeti seçeceğinizden emin değil misiniz? <a href="${tel}">Bizi arayın, birlikte belirleyelim. ${icon('arrow')}</a></p>
    </section>
    <section id="bolgeler" class="portal-areas"><div class="wrap area-grid">
      <div><h2>Hizmet bölgeleri</h2><p>Bulunduğunuz bölgeyi açarak doğrudan o bölgenin hizmet sayfasına gidebilirsiniz.</p></div>
      <div>${regionalList}</div>
    </div></section>
    <section class="wrap feedback-list" hidden></section>
    <aside class="wrap partner-promo"><div>${icon('tow')}<div><h2>Çekiciniz veya firmanız mı var?</h2><p>Adana ve Mersin’de RNX Yardım ağına katılın.</p></div></div>
      <a href="${partner}">İş ortaklığına başvur ${icon('arrow')}</a></aside>
  </main>
  <footer><div class="wrap foot">${portalLogo}<span>Adana ve Mersin</span><a href="${tel}">${icon('phone')}${number}</a><a href="${whatsapp}" data-contact="whatsapp_click">${icon('chat')}WhatsApp</a>${preferenceButton}</div></footer>
  ${preferencePanel}${contactBar(contact)}</body></html>`;
}
