import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from '../src/edge.js';

const adana = {id:'adana',domain:'cekici.example.org'};
const mersin = {id:'mersin',domain:'tasima.example.net'};
const alias = 'alternatif.example.org';
const worker = createWorker(new Map([[adana.domain,adana],[mersin.domain,mersin],[alias,adana]]),new Set(['/site.css','/assets/site.1234567890abcdef1234567890abcdef.css']));
const env = {ASSETS:{fetch(request) {
  return new Response(request.method === 'HEAD' ? null : new URL(request.url).pathname);
}}};

test('Worker yalnız ilgili yayının belgesini sunar, iç dosyaları ve bilinmeyen adları kapatır', async () => {
  for (const site of [adana,mersin]) {
    for (const [path,file] of [['/','index.html'],['/robots.txt','robots.txt'],['/sitemap.xml','sitemap.xml']]) {
      const response = await worker.fetch(new Request('https://' + site.domain + path + '?gclid=1'),env);
      assert.equal(response.status,200);
      assert.equal(await response.text(),'/_sites/' + site.id + '/' + file);
      assert.match(response.headers.get('Cache-Control') || '',/public, max-age=/);
      assert.match(response.headers.get('Referrer-Policy') || '',/strict-origin/);
    }
  }
  for (const url of ['https://tasima.example.net/_sites/adana/index.html','https://unknown.example.net/site.css']) {
    assert.equal((await worker.fetch(new Request(url),env)).status,404);
  }
  const asset = new Request('https://' + adana.domain + '/site.css');
  assert.equal(await (await worker.fetch(asset,env)).text(),'/site.css');
  assert.match((await worker.fetch(asset,env)).headers.get('Cache-Control') || '',/public, max-age=300, s-maxage=3600/);
  const immutable = new Request('https://' + adana.domain + '/assets/site.1234567890abcdef1234567890abcdef.css');
  assert.match((await worker.fetch(immutable,env)).headers.get('Cache-Control') || '',/max-age=31536000, immutable/);
  assert.equal(await (await worker.fetch(new Request(asset,{method:'HEAD'}),env)).text(),'');
});

test('Worker HTTP ve alternatif adları aynı HTTPS hedefine kalıcı yönlendirir', async () => {
  const suffix = '/?utm_source=google&gclid=A%2BB&fbclid=a%26b';
  for (const base of ['http://' + adana.domain, 'https://' + alias, 'http://' + alias]) {
    const response = await worker.fetch(new Request(base + suffix),env);
    assert.equal(response.status,308);
    assert.equal(response.headers.get('location'),'https://' + adana.domain + suffix);
  }
});

test('Eski Dilsaz adresi tek adımda RNX Yardım sayfasına taşınır', async () => {
  const old = 'motorsiklet-yol-yardim.dilsaz.com';
  const domain = 'motosiklet-yol-yardim.rnxyardim.com';
  const site = {id:'moto',domain,paths:['/','/teklif-iste/']};
  const migrated = createWorker(new Map([[old,site],[domain,site]]),new Set());
  const query = '?gclid=a%2Bb&utm_content=x%26y&utm_content=iki';
  for (const protocol of ['http','https']) {
    for (const [method,status] of [['GET',301],['HEAD',301],['POST',308]]) {
      const response = await migrated.fetch(new Request(protocol + '://' + old + '/teklif-iste' + query,{method}),env);
      assert.equal(response.status,status);
      assert.equal(response.headers.get('Location'),'https://' + domain + '/teklif-iste/' + query);
    }
  }
});

test('Bölge rehberi tek sıçramada ana kaynağa gider ve reklam formu bölgesinde kalır', async () => {
  const guide = '/rehber/otopark/';
  const site = {...mersin, hubDomain:adana.domain, paths:['/',guide,'/google/','/teklif-iste/']};
  const app = createWorker(new Map([[site.domain,site]]),new Set());
  const run = (path, options) => app.fetch(new Request('https://' + site.domain + path, options),env);
  for (const path of [guide, guide.slice(0,-1)]) {
    const query = '?gclid=A%2BB&utm_content=x&utm_content=y';
    const response = await run(path+query);
    assert.equal(response.status,301);
    assert.equal(response.headers.get('location'),'https://'+adana.domain+guide+query);
  }
  assert.equal((await run('/rehber/bilinmeyen/')).status,404);
  assert.equal((await run('/google/')).headers.get('cache-control'),'no-store');
  assert.equal((await run('/google/',{method:'POST'})).status,405);
});
