import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {createWorker} from '../src/edge.js';
import {configPath,googleConfigScript} from '../src/measurement.js';
import {submitLead} from '../src/leads.js';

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
