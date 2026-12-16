import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createWorker} from '../src/edge.js';
import {countDelivery} from '../src/counters.js';

const domain = 'cekici.rnxyardim.com', base = 'https://'+domain;
const site = {domain,hubDomain:domain,paths:['/','/teklif-iste/']};
const routes = new Map([[domain,site],['tarsus-cekici.rnxyardim.com',{...site,domain:'tarsus-cekici.rnxyardim.com'}]]);
const worker = createWorker(routes,new Set());
const password = 'test-only', digest = createHash('sha256').update(password).digest('hex');
const headers = {Origin:base,'X-Rainix-Event':'1'};
const request = (suffix,options={})=>new Request(base+'/api/olcum/'+suffix,{method:'POST',headers,...options});

test('Sayaç yalnız bilinen sayfa ve olayları kabul eder, istemci form başarısı yazamaz',async()=>{
  for (const [req,code] of [
    [request('page_view/',{headers:{...headers,Origin:'https://example.org'}}),403],
    [request('page_view/',{headers:{Origin:base}}),403],
    [request('page_view/unknown/'),400],[request('generate_lead/'),400],
    [request('phone_click/?utm_term=example'),400],[request('phone_click/',{body:'private'}),400],
    [request('page_view/',{method:'GET'}),405]
  ]) assert.equal((await worker.fetch(req,{})).status,code);
});

test('Anonim artışlar, tekil teslim ve yönetici raporu birlikte çalışır',async t=>{
  const {DatabaseSync} = await import('node:sqlite').catch(()=>({}));
  if (!DatabaseSync) return t.skip('SQLite test motoru bu Node sürümünde bulunmuyor');
  const sqlite = new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec(readFileSync(new URL('../migrations/0001-measurement.sql',import.meta.url),'utf8'));
  const db = {prepare(sql,params=[]) {
    const stmt = sqlite.prepare(sql);
    return {bind:(...args)=>this.prepare(sql,args),run:()=>stmt.run(...params),all:()=>({results:stmt.all(...params)})};
  },batch(stmts) {
    sqlite.exec('BEGIN');
    try { const results=stmts.map(s=>s.run()); sqlite.exec('COMMIT'); return results; }
    catch(e){sqlite.exec('ROLLBACK');throw e;}
  }};
  const env = {METRICS_DB:db,METRICS_ADMIN_SHA256:digest};
  for (const key of ['page_view','page_view','consent_close','phone_click','whatsapp_click','consent_accept'])
    assert.equal((await worker.fetch(request(key+'/',{body:new Uint8Array(0)}),env)).status,204);
  for (const id of ['a','a','b']) await countDelivery(db,domain,'/teklif-iste/',id);
  const count = key=>sqlite.prepare('SELECT total FROM daily_counts WHERE event=?').get(key).total;
  assert.equal(count('generate_lead'),2);
  assert.equal(count('page_view'),2);
  assert.equal(count('consent_close'),1);
  const auth = {Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64')};
  const get = (suffix,headers)=>worker.fetch(new Request(base+suffix,{headers}),env);
  assert.equal((await get('/admin/')).status,401);
  assert.equal((await get('/admin/',{Authorization:'Basic bad'})).status,401);
  assert.equal((await worker.fetch(new Request('https://tarsus-cekici.rnxyardim.com/admin/'),env)).headers.get('Location'),base+'/admin/');
  const report=await get('/admin/?days=all',auth);
  assert.equal(report.status,200);
  assert.match(report.headers.get('Cache-Control'),/no-store/);
  assert.match(report.headers.get('X-Robots-Tag'),/noindex/);
  const html=await report.text();
  assert.match(html,/<th colspan="2">Toplam<\/th><td>2<\/td><td>1<\/td><td>1<\/td><td>2<\/td>/);
  assert.doesNotMatch(html,/google-measurement|dataLayer|googletagmanager/);
  assert.match(await (await get('/admin/?site=tarsus-cekici.rnxyardim.com',auth)).text(),/henüz kayıt yok/);
});
