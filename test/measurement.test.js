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
    assert.match(html,/<section class="measurement-preferences"[\s\S]*?<\/section>\s*<header>/);
    assert.equal(html.split('class="measurement-preferences"').length,2);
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

function visit(host='cekici.rnxyardim.com', jar={}, config={}) {
  const script=readFileSync(new URL('../public/google-measurement.js',import.meta.url),'utf8');
  const appended=[], listeners={}, controls={};
  const element={parentElement:{lastChild:{}},firstChild:{},addEventListener(){},setAttribute(){}};
  const panel={hidden:true,querySelector:key=>controls[key]??=({...element}),addEventListener:(key,fn)=>{listeners[key]=fn;}};
  const document={body:{dataset:{}},head:{append:node=>appended.push(node)},importNode:node=>node,addEventListener(){},
    get cookie(){if(jar.blocked)throw Error('blocked');return jar.value || '';},
    set cookie(value){
      if(jar.blocked)throw Error('blocked');
      jar.write=value;
      jar.value=value.includes('Max-Age=0')?'':value.split(';')[0];
    },
    querySelector:selector=>selector==='#rnx-gtm'?{content:'gtm'}:selector==='.measurement-preferences'?panel:element};
  const window={rainixGoogleConfig:{ga4:'G-TEST',ads:'',labels:{},...config},addEventListener:(key,fn)=>{listeners[key]=fn;},
    localStorage:{getItem:()=>JSON.stringify({analytics:true,ads:true})}};
  const location=new URL('https://'+host+'/?utm_source=kampanya&phone=private');
  location.reload=()=>{window.reloaded=true;};
  runInNewContext(script,{window,document,location,URL,URLSearchParams});
  const choose=choice=>listeners.click({target:{closest:()=>({dataset:{choice}})}});
  const events=()=>window.dataLayer.filter(row=>row[0]==='event').map(row=>row[1]);
  return {appended,choose,events,window,panel,listeners,controls};
}

test('Ortak onay ana site ve alt sitelerde iki yönlü geçerlidir, geri alma tümünü kapsar',()=>{
  for(const host of ['rnxyardim.com','cekici.rnxyardim.com']) {
    const jar={};
    const first=visit(host,jar);
    assert.equal(first.panel.hidden,false);
    first.choose('accept');
    assert.match(jar.write,/; Domain=rnxyardim\.com; Path=\/; Secure; SameSite=Lax; Max-Age=15552000$/);
    const second=visit('sihhi-tesisat.rnxyardim.com',jar);
    assert.equal(second.panel.hidden,true);
    assert.deepEqual(second.appended,['gtm']);
    assert.deepEqual(visit('rnxyardim.com',jar).appended,['gtm']);
    second.choose('reject');
    assert.equal(jar.value,'');
    first.listeners.focus();
    assert.equal(first.window.reloaded,true);
    assert.equal(visit(host,jar).panel.hidden,false);
  }
});

test('Onaysız ziyaretlerde yeniden sorulur, bozuk veya kapsamı değişmiş izinler uygulanmaz',()=>{
  for (const action of ['close','reject','save']) {
    const jar={};
    const first=visit('rnxyardim.com',jar);
    first.choose(action);
    assert.equal(first.panel.hidden,true);
    assert.equal(jar.value,'');
    assert.equal(visit('cekici.rnxyardim.com',jar).panel.hidden,false);
  }
  const consent={};
  visit('rnxyardim.com',consent).choose('accept');
  for (const jar of [{blocked:true},{value:consent.value+'x'},{value:consent.value+'; '+consent.value}]) {
    const page=visit('rnxyardim.com',jar);
    assert.equal(page.panel.hidden,false);
    assert.deepEqual(page.appended,[]);
  }
  assert.equal(visit('rnxyardim.com',consent,{meta:'123456'}).panel.hidden,false);
  const ads={ads:'AW-123456'};
  const partial=visit('rnxyardim.com',consent,ads);
  assert.equal(partial.panel.hidden,false);
  partial.controls['[name="analytics"]'].checked=true;
  partial.choose('save');
  const next=visit('cekici.rnxyardim.com',consent,ads);
  assert.equal(next.panel.hidden,true);
  assert.deepEqual(next.appended,['gtm']);
  assert.equal(next.window.dataLayer.find(row=>row[1]==='update')[2].ad_storage,'denied');
});

test('Çarpı GTM yüklemez, yinelenen onay ve teslimler tek ölçüm üretir',()=>{
  const {appended,choose,events,window}=visit();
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
    body:new URLSearchParams({name:'Örnek',phone:'05000000000',email:'test@example.org',message:'Bir test mesajıdır.'})});
  const env={RESEND_API_KEY:'fixture',LEAD_TO_EMAIL:'fixture@example.org'};
  const site={domain:'example.org',regionName:'Test',serviceName:'Test',quoteFields:[]};
  const send = async()=>Response.json({id:'provider-fixture-123'});
  const first=await (await submitLead(req(),site,env,send)).json();
  const retry=await (await submitLead(req(),site,env,send)).json();
  assert.match(first.receipt,/^[0-9a-f]{64}$/);
  assert.equal(first.receipt,retry.receipt);
  assert.ok(!('receipt' in await (await submitLead(req(),site,{},send)).json()));
});
