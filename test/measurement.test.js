import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {buildSites,readCatalog} from '../src/catalog.js';
import {renderPortal} from '../src/portal.js';
import {render} from '../src/render.js';
import {publicationPages} from '../src/pages.js';
import {createWorker} from '../src/edge.js';
import {configPath,googleConfigScript} from '../src/measurement.js';
import {submitLead} from '../src/leads.js';

test('Portal ve hizmet sayfalarında tek GTM etiketi onaya kadar pasif kalır',()=>{
  const sites=buildSites(readCatalog());
  function check(html) {
    const head=html.split('</head>')[0];
    assert.match(head,/<template id="rnx-gtm">\s*<script async src="https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=GTM-5W8WCR8K">/);
    assert.doesNotMatch(html.replace(/<template id="rnx-gtm">[\s\S]*?<\/template>/,''),/googletagmanager\.com|GTM-5W8WCR8K/);
    assert.equal(html.split('/google-measurement.js').length,2);
  }
  check(renderPortal(sites));
  for (const [host,site] of sites) {
    if (host!==site.publication.domain) continue;
    for(const page of publicationPages(site)) {
      if(page.type!=='article'||host===site.hubDomain) check(render(site,page));
    }
  }
});

test('Çarpı GTM yüklemez, yinelenen onay ve teslimler tek ölçüm üretir',()=>{
  const script=readFileSync(new URL('../public/google-measurement.js',import.meta.url),'utf8');
  const appended=[], listeners={};
  const element={parentElement:{},addEventListener(){},setAttribute(){}};
  const panel={querySelector:()=>({...element}),addEventListener:(key,fn)=>{listeners[key]=fn;}};
  const document={body:{dataset:{}},head:{append:node=>appended.push(node)},importNode:node=>node,
    querySelector:selector=>selector==='#rnx-gtm'?{content:'gtm'}:selector==='.measurement-preferences'?panel:element};
  const window={rainixGoogleConfig:{ga4:'G-TEST',ads:'',labels:{}},addEventListener(){}};
  const location=new URL('https://cekici.rnxyardim.com/?utm_source=kampanya&phone=private');
  runInNewContext(script,{window,document,location,URL,URLSearchParams});
  const choose=choice=>listeners.click({target:{closest:()=>({dataset:{choice}})}});
  const events=()=>window.dataLayer.filter(row=>row[0]==='event').map(row=>row[1]);
  assert.deepEqual(appended,[]);
  choose('close');
  window.rainixGoogleEvent('phone_click',{});
  assert.deepEqual(appended,[]);
  assert.equal(events().length,0);
  choose('accept');
  choose('accept');
  assert.deepEqual(appended,['gtm']);
  assert.equal(window.dataLayer.filter(row=>row.event==='gtm.js').length,1);
  for (const name of ['phone_click','whatsapp_click']) window.rainixGoogleEvent(name,{});
  for (let i=0;i<2;i++) {
    window.rainixGoogleEvent('generate_lead',{},'a'.repeat(64));
    window.rainixGoogleEvent('purchase',{},'b'.repeat(64));
  }
  assert.deepEqual([...events()],['page_view','phone_click','whatsapp_click','generate_lead','purchase']);
  assert.doesNotMatch(JSON.stringify(window.dataLayer),/private/);
});

function publicConfig(env) {
  const window={};
  runInNewContext(googleConfigScript(env),{window});
  return JSON.parse(JSON.stringify(window.rainixGoogleConfig));
}

test('Ölçüm ayarları yalnız geçerli ve herkese açık Google kimliklerini içerir',async()=>{
  const env={GA4_MEASUREMENT_ID:' G-A123456789 ', GOOGLE_ADS_ID:'AW-123456789',
    GOOGLE_ADS_PHONE_LABEL:'abc_123-xyz',GOOGLE_ADS_WHATSAPP_LABEL:'bad";',RESEND_API_KEY:'private-fixture'};
  assert.deepEqual(publicConfig(env),{ga4:'G-A123456789',ads:'AW-123456789',labels:{phone_click:'abc_123-xyz'}});
  assert.deepEqual(publicConfig({...env,GA4_MEASUREMENT_ID:'G-<invalid>',GOOGLE_ADS_ID:'123'}),{ga4:'',ads:'',labels:{}});
  const domain='example.org',app=createWorker(new Map([[domain,{id:'test',domain}]]),new Set());
  for (const method of ['GET','HEAD']) {
    const r=await app.fetch(new Request('https://'+domain+configPath,{method}),env);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('Cache-Control'),'no-store');
    assert.match(r.headers.get('Content-Type'),/javascript/);
    assert.equal(await r.text(),method==='GET' ? googleConfigScript(env) : '');
  }
});

test('Başarılı form yanıtı aynı teslim için sabit ve kişisel bilgi içermeyen ölçüm kimliği üretir',async()=>{
  const req = () => new Request('https://example.org/iletisim/',{method:'POST',headers:{Accept:'application/json'},
    body:new URLSearchParams({name:'Örnek',contact:'test@example.org',message:'Bir test mesajıdır.'})});
  const env={RESEND_API_KEY:'fixture',LEAD_TO_EMAIL:'fixture@example.org'};
  const site={domain:'example.org',regionName:'Test',serviceName:'Test',quoteFields:[]};
  const send = async()=>Response.json({id:'provider-fixture-123'});
  const first=await (await submitLead(req(),site,env,send)).json();
  const retry=await (await submitLead(req(),site,env,send)).json();
  assert.match(first.receipt,/^[0-9a-f]{64}$/);
  assert.equal(first.receipt,retry.receipt);
  assert.ok(!('receipt' in await (await submitLead(req(),site,{},send)).json()));
});
