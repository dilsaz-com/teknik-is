import test from 'node:test';
import assert from 'node:assert/strict';
import {submitLead, applyMailState} from '../src/leads.js';
import {buildSites, readCatalog, leadContext} from '../src/catalog.js';
import {render} from '../src/render.js';
import {sitePages} from '../src/pages.js';
import {sitemap} from '../src/discovery.js';

const site = {domain:'example.net', serviceName:'Çekici', regionName:'Adana merkez', quoteFields:['Alım noktası','Teslim noktası']};
const env = {RESEND_API_KEY:'test-key', LEAD_TO_EMAIL:'alici@example.net', RESEND_FROM_EMAIL:'form@example.net'};
const values = {name:'Deneme', contact:'ziyaretci@example.org', message:'Test için araç taşıma talebi.', area:'Seyhan', detail0:'Otopark', detail1:'Servis'};
function request(path, data=values, headers={}) {
  return new Request('https://example.net'+path, {method:'POST',headers:{Accept:'application/json',Origin:'https://example.net',...headers},body:new URLSearchParams(data)});
}

test('Teklif ve iletişim talepleri yalnız yapılandırılan işletmeye gider', async () => {
  for (const path of ['/teklif-iste/','/iletisim/']) {
    const keys=[];
    const send = async (url,options) => {
      assert.equal(url,'https://api.resend.com/emails');
      assert.equal(options.redirect,'manual');
      assert.equal(options.headers.Authorization,'Bearer test-key');
      assert.equal(options.headers['User-Agent'],'Rainix/1.0');
      const payload=JSON.parse(options.body);
      assert.equal(payload.from,env.RESEND_FROM_EMAIL);
      assert.deepEqual(payload.to,[env.LEAD_TO_EMAIL]);
      assert.equal(payload.reply_to,values.contact);
      assert.ok(payload.text.includes('Adana merkez') && payload.text.includes(site.domain) && payload.text.includes(values.message));
      assert.equal(payload.text.includes('Alım noktası: Otopark'),path==='/teklif-iste/');
      keys.push(options.headers['Idempotency-Key']);
      return Response.json({id:'simulated-message-id'});
    };
    for (let i=0;i<2;i++) {
      const response=await submitLead(request(path,{...values,to:'other@example.org'}),site,env,send);
      assert.equal(response.status,200);
      assert.equal((await response.json()).ok,true);
    }
    assert.equal(keys[0],keys[1]);
  }
});

test('Eksik ayar, geçersiz veri, kota ve sağlayıcı hatası başarı olarak bildirilmez', async t => {
  const log = t.mock.method(console,'error',()=>{});
  const path='/teklif-iste/';
  const noSend=async()=>{throw new Error('Gönderilmemeli');};
  for (const [req,config,status] of [
    [request(path),{},503], [request(path,{...values,contact:'x'}),env,422],
    [request(path,{...values,area:''}),env,422], [request(path,{...values,website:'spam'}),env,422],
    [request(path,values,{Origin:'https://other.example.net'}),env,403],
    [request(path,{...values,message:'a'.repeat(18000)}),env,413],
    [request(path),{...env,LEAD_LIMIT:{limit:async()=>({success:false})}},429]
  ]) {
    const response=await submitLead(req,site,config,noSend);
    assert.equal(response.status,status);
    assert.equal((await response.json()).ok,false);
  }
  const rejection = {name:'validation_error', message:'The example.net domain is not verified.'};
  const redirect = async () => Response.redirect('https://example.org/',307);
  for (const failure of [async()=>Response.json(rejection,{status:403}),redirect,async()=>Response.json({}),noSend]) {
    const r=await submitLead(request(path),site,env,failure);
    assert.equal(r.status,502);
    assert.equal((await r.json()).ok,false);
  }
  assert.deepEqual(log.mock.calls[0].arguments,['Resend delivery failed',{status:403,reason:'unverified_domain'}]);
});

test('Her sayfa kendi canonical adresiyle site haritasında yer alır ve ana sayfadan ulaşılır',()=>{
  const sites=buildSites(readCatalog());
  for(const [host, s] of sites){
    if(host!==s.publication.domain) continue;
    const pages=sitePages(s.service), home=render(s), map=sitemap(host,pages.filter(p=>p.type !== 'campaign').map(p=>p.path));
    for(const p of pages){
      const html=render(s,p), url='https://'+host+p.path;
      assert.ok(html.includes('rel="canonical" href="'+url+'"'));
      if (p.type === 'campaign') {
        assert.ok(!map.includes('<loc>'+url+'</loc>'));
        assert.ok(html.includes('noindex,follow'));
        assert.ok(html.includes('/teklif-iste/?kaynak='+p.channel));
        assert.ok(html.includes(s.region.city));
        continue;
      }
      assert.ok(map.includes('<loc>'+url+'</loc>'));
      if(p.path!=='/') assert.ok(home.includes('href="'+p.path+'"'));
      if(p.type==='article') for(const part of p.article.sections) assert.ok(html.includes(part.heading));
      if(['contact','quote'].includes(p.type)) {
        assert.ok(html.includes('action="'+p.path+'" method="post"'));
        assert.ok(applyMailState(html,{}).includes('data-mail-fields disabled'));
        assert.ok(!applyMailState(html,env).includes('data-mail-fields disabled'));
      }
    }
  }
});
