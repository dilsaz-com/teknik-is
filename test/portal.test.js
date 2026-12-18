import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readCatalog,buildSites,leadContext} from '../src/catalog.js';
import {renderPortal,portalRoute,portalHosts} from '../src/portal.js';
import {publicationPages} from '../src/pages.js';
import {createWorker} from '../src/edge.js';

const sites=buildSites(readCatalog());
const portal=renderPortal(sites);
const routes=new Map(portalHosts.map(host=>[host,portalRoute]));
for(const [host,s] of sites)routes.set(host,{...leadContext(s),hubDomain:s.hubDomain,paths:publicationPages(s).map(p=>p.path)});
const worker=createWorker(routes,new Set());
const env={ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname)}};

test('RNX Yardım portalı 13 fotoğraflı hizmet ve 117 bölgesel hedef içerir',async()=>{
  const cards=[...portal.matchAll(/class="service-tile"[^>]+href="([^"]+)"/g)];
  assert.equal(cards.length,13);
  assert.equal((portal.match(/class="tile-photo"/g)||[]).length,13);
  const publications=new Set([...sites.values()].map(s=>'https://'+s.publication.domain+'/'));
  assert.equal(publications.size,117);
  const links=new Set([...portal.matchAll(/data-destination="[^"]+" href="([^"]+)"/g)].map(m=>m[1]));
  assert.deepEqual(links,publications);
  assert.match(portal,/rel="canonical" href="https:\/\/rnxyardim.com\/"/);
  assert.match(portal,/tel:\+908505321242/);assert.match(portal,/wa.me\/905425318856/);
  assert.doesNotMatch(portal,/rainix\.top|dilsaz\.com/);
  assert.equal(await (await worker.fetch(new Request('https://rnxyardim.com/'),env)).text(),'/_sites/rnx-yardim/index.html');
  const www=await worker.fetch(new Request('https://www.rnxyardim.com/?gclid=abc'),env);
  assert.equal(www.status,301);assert.equal(www.headers.get('location'),'https://rnxyardim.com/?gclid=abc');
  for(const host of ['rainix.top','payment.rainix.top','dilsaz.com','unknown.rnxyardim.com'])
    assert.equal((await worker.fetch(new Request('https://'+host+'/'),env)).status,404);
});

test('126 eski alan adının sayfaları tek 301 ile kendi kalıcı adresine ulaşır',async()=>{
  const query='?utm_source=meta&gclid=A%2BB&ref=x&ref=y';
  let n=0;
  for(const [host,s] of sites){
    if(host===s.publication.domain)continue;
    n++;
    for(const p of publicationPages(s)){
      const target=p.type==='article'?s.hubDomain:s.publication.domain;
      const path=p.path==='/'?'/':p.path.slice(0,-1);
      const r=await worker.fetch(new Request('https://'+host+path+query),env);
      assert.equal(r.status,301);
      assert.equal(r.headers.get('location'),'https://'+target+p.path+query);
    }
  }
  assert.equal(n,126);
});

test('Önceki ödeme durumuna gelen bildirimler yönlendirilmez, yeni işlemler yeni alan adına geçer',async()=>{
  const send=path=>worker.fetch(new Request('https://cekici.rainix.top/api/tasima/'+path,{method:'POST',
    headers:{Origin:'https://cekici.rainix.top','Content-Type':'application/json'},body:JSON.stringify({key:crypto.randomUUID()})}),
    {METRICS_DB:{prepare(){return {bind(){return {first:()=>null}}}}}});
  assert.equal((await send('durum')).status,404);
  assert.equal((await send('odeme')).status,308);
});

test('Ana menüde başvuru formu ve ortak girişi ayrıdır, hizmet bulma ilk bölümde kalır',()=>{
  const menu=portal.match(/<nav[^>]*>(.*?)<\/nav>/s)[1];
  assert.match(menu,/href="https:\/\/cekici\.rnxyardim\.com\/cekici-basvuru\/">İş ortağı olun/);
  assert.match(menu,/href="\/is-ortagi\/">Ortak girişi/);
  assert.match(portal,/<section class="welcome">(?:(?!<\/section>)[\s\S])*id="guide"/);
  assert.equal(portal.split('id="hizmetler"').length,2);
});
