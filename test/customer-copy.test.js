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
    assert.ok(html('/landingpage/').includes(escape(customer.agreement)),host);
    const hub = site.publication.domain === site.hubDomain;
    if (hub) assert.ok(html('/bolgeler/').includes('id="hizmet-kapsami"'),host);
  }
});
