import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import {buildSites, digits, readCatalog, regionName, validateCatalog} from '../src/catalog.js';
import {makeServer} from '../src/http.js';
import {transportServices} from '../src/locations.js';

async function client(t, catalog, previewId) {
  const sites = buildSites(catalog, previewId);
  const server = makeServer(sites, previewId ? [...sites.keys()][0] : undefined);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return (host, path='/', extra={}) => new Promise((resolve, reject) => {
    request({hostname:'127.0.0.1', port:server.address().port, path, headers:{host, ...extra}}, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({status:res.statusCode, headers:res.headers, body}));
    }).on('error', reject).end();
  });
}

function sampleCatalog() {
  const service = {
    id:'cekici', name:'Çekici ve araç taşıma', headline:'Çekici ve araç taşıma',
    description:'Aracınızın konumunu paylaşın.', image:'/images/cekici.webp', imageAlt:'Çekici',
    color:'#9c451e', guideTitle:'Aracınız nerede?', guide:[{title:'Konum',text:'Alınacak yeri belirtin.'}],
    faq:[{question:'Ne paylaşmalıyım?',answer:'Konumu paylaşabilirsiniz.'}], whatsapp:'{region} için {service} talebim var.'
  };
  return {
    business:{name:'Test işletmesi',phone:'+90 542 531 88 56'},
    services:[service],
    regions:[{id:'adana-merkez',city:'Adana',area:'merkez'}],
    publications:[
      {id:'cekici-adana',domain:'cekici.dilsaz.com',service:'cekici',region:'adana-merkez',status:'active'},
      {id:'ornek-alternatif',domain:'motosiklet-yol-yardim.dilsaz.com',aliases:['motorsiklet-yol-yardim.dilsaz.com'],service:'cekici',region:'adana-merkez',status:'active'}
    ]
  };
}

const secondCity = {id:'mersin-merkez',city:'Mersin',area:'merkez'};
const secondSite = {id:'cekici-mersin',service:'cekici',region:secondCity.id,domain:'tasima.example.net',status:'active'};

test('Aynı çekici hizmeti iki şehirde ve iki ana alan adında doğru içeriği sunar', async t => {
  const c = sampleCatalog();
  c.regions.push(secondCity);
  c.publications.push(secondSite);
  const get = await client(t, c);
  for (const [host, place, other] of [['cekici.dilsaz.com','Adana merkez','Mersin merkez'],[secondSite.domain,'Mersin merkez','Adana merkez']]) {
    const {body,status} = await get(host, '/?utm_source=instagram&gclid=a%2Bb&fbclid=abc');
    assert.equal(status,200);
    assert.ok(body.includes('<title>Çekici ve araç taşıma | ' + place));
    const h1 = body.match(/<h1>([\s\S]*?)<\/h1>/)[1];
    assert.ok(h1.includes(place) && h1.includes('Çekici ve araç taşıma'));
    assert.ok(body.includes('<link rel="canonical" href="https://' + host + '/">'));
    assert.ok(body.includes('href="tel:+905425318856"'));
    const wa = new URL(body.match(/href="(https:\/\/wa.me\/[^"]+)"/)[1]);
    assert.equal(wa.pathname,'/905425318856');
    assert.ok(wa.searchParams.get('text').includes(place));
    assert.ok(wa.searchParams.get('text').includes('Çekici ve araç taşıma'));
    assert.ok(!body.includes(other));
  }
});

test('Her aktif yayın sunucudan SEO, yapılandırılmış veri, görsel ve iletişim bağlantıları sunar', async t => {
  const c = readCatalog(), get = await client(t, c);
  for (const p of c.publications.filter(p => p.status === 'active')) {
    const {body,status} = await get(p.domain);
    const place = regionName(c.regions.find(r => r.id === p.region));
    const base = 'https://' + p.domain + '/';
    assert.equal(status,200);
    assert.ok(body.includes('name="description"'));
    assert.ok(body.includes('property="og:url" content="' + base + '"'));
    assert.ok(body.includes('name="twitter:card"'));
    const ld = JSON.parse(body.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    assert.equal(ld.url,base);
    assert.equal(ld.areaServed.name,place);
    assert.equal(ld.provider.name,c.business.name);
    assert.equal(ld.provider.telephone,'+' + digits(c.business.phone));
    const hero = body.match(/<section class="hero">([\s\S]*?)<div class="actions">/)?.[1] ?? '';
    if (transportServices.has(p.service)) {
      assert.match(hero, /class="route-entry" href="\/tasima\/".*Fiyat al ve çekici çağır/);
      assert.doesNotMatch(hero, /quote-entry/);
    } else {
      assert.match(hero, /class="quote-entry" href="\/teklif-iste\/"[^>]+>[\s\S]*Yardım teklifi iste[\s\S]*Yapay zekâ desteği[\s\S]*Online ödeme[\s\S]*<\/a>/);
      assert.equal((body.match(/class="quote-entry"/g) || []).length,1);
      assert.doesNotMatch(body, /Yazılı teklif iste/);
    }
    const actions=body.match(/<div class="actions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    assert.ok(body.includes('<div class="dock-inner">' + actions + '</div>'));
    assert.equal((actions.match(/<a /g) || []).length,2,p.domain);
    assert.match(actions,/data-contact="phone_click"[^>]*href="tel:[^"]+"[^>]*>.*Hemen ara<\/a>/);
    assert.match(actions,/data-contact="whatsapp_click"[^>]*href="https:\/\/wa\.me\/[^"]+"[^>]*>.*WhatsApp’tan yaz<\/a>/);
    assert.doesNotMatch(body,/Beni (hemen|acil) arayın|\?ara=1/);
    assert.ok(body.includes('href="tel:+' + digits(c.business.phone) + '"'));
    assert.ok(body.includes('https://wa.me/' + digits(c.business.whatsappPhone ?? c.business.phone) + '?text='));
    assert.equal((await get(p.domain, new URL(ld.image).pathname)).status,200);
    assert.ok((await get(p.domain,'/robots.txt')).body.includes(base+'sitemap.xml'));
    const map = await get(p.domain,'/sitemap.xml');
    assert.equal(map.status,200);
    for (const path of ['','iletisim/','teklif-iste/'])
      assert.ok(map.body.includes('<loc>'+base+path+'</loc>'));
    for (const path of ['google/','instagram/','facebook/','landingpage/'])
      assert.ok(!map.body.includes('<loc>'+base+path+'</loc>'));
    assert.equal(map.body.includes(base+'bolgeler/'),Boolean(p.serviceHub));
    assert.doesNotMatch(body,/noindex,follow/);

  }
});

test('Alternatif ad yol ve sorguyu bayt sırasıyla korur', async t => {
  const get = await client(t, sampleCatalog());
  const path = '/?utm_source=ig&utm_content=a%2Bb&gclid=1&fbclid=x%26y&utm_content=tekrar';
  const alias='motorsiklet-yol-yardim.dilsaz.com', dest='https://motosiklet-yol-yardim.dilsaz.com';
  for (const uri of [path, '/robots.txt?gclid=x', '/sitemap.xml']) {
    const result=await get(alias,uri);
    assert.equal(result.status,308);
    assert.equal(result.headers.location,dest+uri);
  }
});

test('Taslak, alternatif taslak ve tanımsız adlar tüm kaynaklarda 404 alır', async t => {
  const c=sampleCatalog();
  c.publications.push({...secondSite,region:'adana-merkez',aliases:['eski.example.net'],status:'draft'});
  const get = await client(t,c);
  for (const host of [secondSite.domain,'eski.example.net','belirsiz.example.net','localhost']) {
    for (const path of ['/','/robots.txt','/sitemap.xml','/site.js']) {
      assert.equal((await get(host,path,{'x-forwarded-host':'cekici.dilsaz.com'})).status,404);
    }
  }
  const preview = await client(t,c,secondSite.id);
  assert.equal((await preview('localhost')).status,200);
  assert.equal((await preview('127.0.0.1')).headers['x-robots-tag'],'noindex, nofollow');
});

test('Yayın özelleştirmeleri diğer yayına sızmaz ve ortak numara iki kanalı günceller', async t => {
  const c=sampleCatalog();
  c.business.phone='+90 555 000 00 01';
  c.regions.push(secondCity);
  c.publications.push({...secondSite,overrides:{title:'{region} araç transferi', description:'{region} için arayın.',image:'/images/yol-yardim.webp',imageAlt:'Örnek araç',whatsapp:'{region} için {service} talebim var.'}});
  const get=await client(t,c);
  const here=(await get(secondSite.domain)).body, there=(await get('cekici.dilsaz.com')).body;
  assert.ok(here.includes('<title>Mersin merkez araç transferi'));
  assert.ok(here.includes('Mersin merkez için arayın.'));
  assert.ok(here.includes('src="/images/yol-yardim.webp" alt="Örnek araç"'));
  assert.ok(!there.includes('araç transferi'));
  for (const html of [here,there]) {
    assert.ok(html.includes('href="tel:+905550000001"'));
    assert.ok(html.includes('https://wa.me/905550000001?text='));
  }
});

test('Katalog çakışma ve eksik referansları anlaşılır mesajlarla bildirir', () => {
  const mutations=[
    [p=>p.domain='cekici.dilsaz.com',/alan adı çakışması/],
    [p=>p.aliases=['cekici.dilsaz.com'],/alan adı çakışması/],
    [p=>p.domain='motorsiklet-yol-yardim.dilsaz.com',/alan adı çakışması/],
    [p=>p.service='eksik',/hizmet bulunamadı/],[p=>p.region='eksik',/bölge bulunamadı/],
    [p=>p.status='acik',/durum active veya draft/]
  ];
  for (const [change,expected] of mutations) {
    const c=sampleCatalog(), p={...secondSite,region:'adana-merkez',status:'draft'};
    change(p); c.publications.push(p);
    assert.throws(()=>validateCatalog(c),expected);
  }
});
