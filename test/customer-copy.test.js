import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSites, readCatalog} from '../src/catalog.js';
import {publicationPages} from '../src/pages.js';
import {render, escape} from '../src/render.js';

test('Yerel müşteri soruları, yanıtları ve örnekler kendi hizmet sayfalarında yer alır', () => {
  const seen = new Set();
  for (const [host,site] of buildSites(readCatalog())) {
    if (host !== site.publication.domain) continue;
    const pages = publicationPages(site);
    const html = path => render(site,pages.find(page => page.path === path));
    const customer = site.publication.fieldGuide.customer;
    for (const part of Object.values(customer)) {
      assert.ok(!seen.has(part),host);
      seen.add(part);
    }
    const google = html('/google/');
    assert.ok(google.includes(escape(customer.question)) && google.includes(escape(customer.answer)),host);
    for (const option of site.service.requestOptions ?? [])
      assert.ok(!google.includes(escape(option.text)),host);
    const photo = html('/instagram/');
    assert.ok(photo.includes('Örnek mesaj') && photo.includes(escape(customer.example)),host);
    assert.ok(!photo.includes(encodeURIComponent(customer.example)),host);
    const landing=html('/landingpage/');
    assert.ok(landing.includes(escape(customer.agreement)),host);
    const hints=Array.from(landing.matchAll(/<input data-note-label="[^"]+"[^>]*placeholder="Örn\. ([^"]+)"/g),match=>match[1]);
    assert.deepEqual(hints,site.publication.fieldGuide.noteExamples.filter(Boolean).map(escape),host);
    const hub = site.publication.domain === site.hubDomain;
    if (hub) assert.ok(html('/bolgeler/').includes('id="hizmet-kapsami"'),host);
  }
});

test('Hizmet ana sayfaları bölgeyi ve hizmeti başlıkta, özgün saha notunu görünür metinde sunar',()=>{
  const seen=new Set();
  for(const [host,site] of buildSites(readCatalog())){
    if(host!==site.publication.domain)continue;
    const html=render(site);
    const {localTip}=site.publication.fieldGuide;
    const region=[site.region.city,site.region.area].filter(Boolean).join(' ');
    assert.ok(html.includes('<title>'+escape(region+' '+site.service.headline)+' | '),host);
    assert.ok(localTip?.trim()&&!seen.has(localTip),host);
    seen.add(localTip);
    assert.ok(html.includes('<p class="local-tip">'+escape(localTip)+'</p>'),host);
    const data=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
    assert.equal(data.areaServed.address.addressRegion,site.region.city);
    assert.equal(data.provider['@id'],'https://rnxyardim.com/#kurum');
  }
});
