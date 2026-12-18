import test from 'node:test';
import assert from 'node:assert/strict';
import {submitLead, applyMailState} from '../src/leads.js';
import {buildSites, readCatalog, leadContext} from '../src/catalog.js';
import {render} from '../src/render.js';
import {publicationPages,isIndexable} from '../src/pages.js';
import {sitemap} from '../src/discovery.js';
import {localTransportEnv} from '../src/transport-local.js';
import {sendChallenge} from '../src/transport-sms.js';

const site = {domain:'example.net', serviceName:'Çekici', regionName:'Adana merkez', quoteFields:['Alım noktası','Teslim noktası']};
const env = {RESEND_API_KEY:'test-key', LEAD_TO_EMAIL:'alici@example.net', RESEND_FROM_EMAIL:'form@example.net'};
const values = {name:'Deneme', phone:'05000000000', email:'ziyaretci@example.org', message:'Test için araç taşıma talebi.', area:'Seyhan', detail0:'Otopark', detail1:'Servis'};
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
      assert.equal(payload.reply_to,values.email);
      assert.ok(payload.text.includes(values.phone)&&payload.text.includes(values.email));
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
    [request(path),{},503], [request(path,{...values,phone:'x'}),env,422],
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

test('Her yerel yayın kendi hizmet, iletişim, teklif ve kampanya sayfalarını listeler',()=>{
  const sites=buildSites(readCatalog());
  for(const [host, site] of sites){
    if(host!==site.publication.domain) continue;
    const pages=publicationPages(site), home=render(site);
    const map=sitemap(host,pages.filter(p=>isIndexable(site,p)).map(p=>p.path));
    for(const p of pages){
      if(p.type==='article' && site.hubDomain!==host){
        assert.ok(home.includes('href="https://'+site.hubDomain+p.path+'"'));
        continue;
      }
      if(p.path!=='/' && p.type!=='coverage' && !(p.type==='partner'&&p.channel)) assert.ok(home.includes('href="'+p.path+'"'),host+p.path);
      const html=render(site,p), url='https://'+host+p.path;
      assert.ok(html.includes('rel="canonical" href="'+url+'"'));
      assert.equal(map.includes('<loc>'+url+'</loc>'), isIndexable(site,p));
      assert.equal(html.includes('noindex,follow'), !isIndexable(site,p));
      if(p.type==='article') for(const part of p.article.sections) assert.ok(html.includes(part.heading));
      if(p.type==='coverage') for(const loc of site.locations) assert.ok(html.includes('href="https://'+loc.domain+'/teklif-iste/"'));
      if(['contact','quote','campaign'].includes(p.type)) {
        assert.doesNotMatch(html,/Telefon veya e-posta|name="contact"/);
        assert.match(html,/<input type="tel" name="phone" required[^>]*autocomplete="tel"/);
        assert.match(html,/<input type="email" name="email"[^>]*autocomplete="email"/);
        assert.doesNotMatch(html,/<input[^>]*name="email"[^>]*required/);
        assert.match(html,/name="ai"[^<]*<span><b>RNX-Yardım-Agent/);
        const form=html.match(/<form [^>]+data-inquiry>[\s\S]*?<\/form>/)[0];
        assert.match(form,/<div data-attachment>[\s\S]*?<input type="file"[^>]*accept="image\//);
        assert.ok(form.indexOf('data-attachment')<form.indexOf('<details'),url);
        assert.doesNotMatch(form,/<input[^>]*type="file"[^>]*(?:required|hidden)/);
        assert.match(form,/data-remove-file hidden/);
        assert.match(form,/class="ai-recommendation">Önerilir/);
        assert.doesNotMatch(form,/<input[^>]*name="ai"[^>]*(?:required|checked)/);
        for(const [input] of form.matchAll(/<input[^>]*name="(?:area|detail\d+|promo)"[^>]*>/g)){
          assert.match(input,/placeholder="Örn\. [^"]+"/,url);
          assert.doesNotMatch(input,/\svalue=/);
        }
        const action = p.type === 'campaign' ? '/teklif-iste/?kaynak='+p.channel : p.path;
        assert.ok(html.includes('action="'+action+'" method="post"'));
        assert.ok(applyMailState(html,{}).includes('data-mail-fields disabled'));
        assert.ok(!applyMailState(html,env).includes('data-mail-fields disabled'));
      }
    }
  }
});

test('Aramaya açık sayfaların her biri kendi başlığını ve açıklamasını taşır', () => {
  const titles = new Set(), descriptions = new Set();
  for (const [host, site] of buildSites(readCatalog())) {
    if (host !== site.publication.domain) continue;
    for (const page of publicationPages(site).filter(item => isIndexable(site,item))) {
      const html = render(site,page);
      const title = html.match(/<title>([^<]+)<\/title>/)[1];
      const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
      assert.ok(!titles.has(title),host+page.path);
      assert.ok(!descriptions.has(description),host+page.path);
      titles.add(title);
      descriptions.add(description);
    }
  }
});

test('Bölge dışından da okunan rehber ve dizinlerde iki doğrudan iletişim bağlantısı bulunur', async () => {
  const sites = buildSites(readCatalog());
  const hub = [...sites.values()].find(site => site.publication.serviceHub);
  const routes = publicationPages(hub);
  const contact = leadContext(hub);
  const response = await submitLead(request('/iletisim/',{name:''},{Accept:'text/html'}),contact,{});
  assert.equal(response.status,422);
  const pages = [await response.text(), ...routes.map(route => render(hub,route))];
  for (const html of pages) {
    const bars = [...html.matchAll(/<aside class="dock"[^>]*>(.*?)<\/aside>/gs)];
    assert.equal(bars.length,1);
    assert.ok(bars[0][1].includes('href="'+contact.contact.tel+'"'));
    assert.ok(bars[0][1].includes(contact.contact.whatsapp.split('?')[0]+'?'));
  }
  for (const route of routes.filter(route => ['article','coverage'].includes(route.type))) {
    const bar = render(hub,route).split('<aside class="dock"')[1];
    assert.ok(!bar.includes(contact.contact.whatsapp));
  }
});

test('Yol yardım teklifinde seçilen konumlar doğrulanır ve e-postada harita bağlantısı olarak iletilir', async () => {
  const vehicle={...site,serviceId:'cekici'};
  const data={name:'Örnek',contact:'05000000000',message:'Araç için çekici gerekli.',pickupCoords:'[36.9914,35.3213]',pickupLabel:'Cihaz konumu'};
  let smsCode;
  const local=localTransportEnv({...env,TRANSPORT_SMS_SECRET:'test-only-'.repeat(4),
    PAYMENTS:{sendCode:async msg=>{smsCode=msg.code;return true;}}},true);
  async function proof(contact){
    const sms=await sendChallenge({phone:contact,purpose:'teklif'},vehicle,'local',local);
    assert.equal(sms.status,200);
    return {contact,smsCode,smsChallenge:sms.challenge};
  }
  const send=async (_url,opts)=>{
    const mail=JSON.parse(opts.body);
    assert.doesNotMatch(opts.body,/smsCode|smsChallenge/);
    assert.match(mail.text,/Aracın bulunduğu yer: Cihaz konumu · https:\/\/www.openstreetmap.org\/\?mlat=36.9914&mlon=35.3213/);
    assert.ok(!mail.text.includes('Talep bölgesi:'));
    assert.match(mail.html,/Alış noktasını haritada aç/);
    assert.equal(mail.html.includes('Bırakış noktasını haritada aç'),expectDropoff);
    assert.equal(mail.html.includes('Alıştan bırakışa yol tarifi'),expectDropoff);
    assert.equal(mail.text.includes('maps/dir/'),expectDropoff);
    assert.equal(mail.text.includes('Bırakış noktası: Servis · https://www.openstreetmap.org/?mlat=37.0294&mlon=35.2542'),Boolean(expectDropoff));
    return Response.json({id:'local-test-id'});
  };
  let expectDropoff=false;
  assert.equal((await submitLead(request('/teklif-iste/',data),vehicle,local,()=>assert.fail())).status,401);
  assert.equal((await submitLead(request('/teklif-iste/',values),vehicle,local,()=>assert.fail())).status,422);
  const verified={...data,...await proof(data.contact)};
  const first=await submitLead(request('/teklif-iste/',verified),vehicle,local,send);
  assert.equal(first.status,200);
  const Cookie=first.headers.get('Set-Cookie').split(';')[0];
  const another={...data,contact:'+905000000000',message:'Başka bir talep'};
  assert.equal((await submitLead(request('/teklif-iste/',another,{Cookie}),vehicle,local,send)).status,200);
  assert.equal((await submitLead(request('/teklif-iste/',{...another,contact:'05000000001'},{Cookie}),vehicle,local,()=>assert.fail())).status,401);
  assert.equal((await submitLead(request('/teklif-iste/',{...verified,message:'Başka bir talep'}),vehicle,local,()=>assert.fail())).status,401);
  expectDropoff=true;
  assert.equal((await submitLead(request('/teklif-iste/',{...data,...await proof('05000000001'),dropoffCoords:'[37.0294,35.2542]',dropoffLabel:'Servis'}),vehicle,local,send)).status,200);
  for(const bad of [{pickupCoords:''},{pickupCoords:'[0,0]'},{dropoffCoords:'[45,12]'},{dropoffLabel:'Seçimsiz yer'},{pickupCoords:'["36.9914","35.3213"]'}]){
    assert.equal((await submitLead(request('/teklif-iste/',{...data,...bad}),vehicle,env,()=>assert.fail())).status,422);
  }
});

test('Her hizmette iletişim, teklif ve kampanya formları onaylı konum seçimine izin verir',()=>{
  for(const s of new Set(buildSites(readCatalog()).values())){
    for(const page of publicationPages(s).filter(p=>['contact','quote','campaign'].includes(p.type))){
      const html=render(s,page);
      const mapped=page.type!=='contact'&&['cekici','yol-yardim','motosiklet-yardim','motosiklet-yol-yardim'].includes(s.service.id);
      assert.equal((html.match(/id="route-map"/g)||[]).length,1);
      assert.match(html,/id="map-query"[\s\S]+data-matches[\s\S]+data-confirm-map disabled/);
      assert.ok(html.includes('/rota/transport-ui.js')&&html.includes('/rota/transport.css'));
      assert.equal((html.match(/data-quote-gps/g)||[]).length,mapped?2:1);
      assert.equal(html.includes('data-quote-location'),mapped);
      assert.equal(html.includes('data-service-location'),!mapped);
      assert.equal(html.includes('id="sms-code"'),mapped);
      assert.equal(html.includes('/rota/sms.js'),mapped);
      assert.equal(html.includes('name="area"'),!mapped);
      if(mapped){
        assert.ok(html.includes('name="pickupCoords"')&&html.includes('name="dropoffCoords"'));
        if(s.service.id==='cekici') assert.doesNotMatch(html,/name="detail[01]"/);
      }else{
        assert.match(html,/name="serviceCoords"[\s\S]+name="serviceLabel"[\s\S]+data-quote-map[\s\S]+data-quote-clear/);
        assert.doesNotMatch(html,/name="pickupCoords"/);
        assert.equal(/name="area"[^>]*required/.test(html),page.type!=='contact');
      }
    }
  }
});

test('Hizmet konumu bölge yerine geçer, e-postada adres, ek tarif ve harita bağlantısı görünür',async()=>{
  const plumbing={...site,serviceId:'sihhi-tesisat',serviceName:'Sıhhi tesisat',quoteFields:['Bölüm']};
  const pin={...values,serviceCoords:'[36.9914,35.3213]',serviceLabel:'Çınarlı Mahallesi, Test Sokak · Seyhan / Adana',kaynak:'instagram'};
  const mails=[];
  const send=async(_,options)=>{mails.push(JSON.parse(options.body));return Response.json({id:'mock'});};
  for(const area of ['', 'Kat 3 <A>']){
    for(const path of ['/teklif-iste/','/iletisim/']){
      const res=await submitLead(request(path,{...pin,area}),plumbing,env,send);
      assert.equal(res.status,200);
      const {html,text}=mails.at(-1);
      for(const body of [html,text]){
        assert.ok(body.includes(pin.serviceLabel));
        assert.match(body,/Hizmet adresini haritada aç/);
        assert.match(body,/google\.com\/maps\/search\/\?api=1(?:&amp;|&)query=36\.9914%2C35\.3213/);
        assert.doesNotMatch(body,/Alış adresi|Bırakış noktası|Aracın bulunduğu yer/);
        assert.match(body,/Açılış sayfası: instagram/);
      }
      if(area)assert.match(html,/Adres tarifi: Kat 3 &lt;A&gt;/);
    }
  }
  assert.equal((await submitLead(request('/iletisim/',{...values,area:''}),plumbing,env,send)).status,200);
  assert.doesNotMatch(mails.at(-1).text,/Talep bölgesi|haritada aç/);
  for(const bad of [{serviceCoords:''},{serviceCoords:'[1,2]'},{serviceCoords:'{}'},{serviceLabel:'sokak\nhatalı'},{area:'x'.repeat(121)}]){
    assert.equal((await submitLead(request('/teklif-iste/',{...pin,...bad}),plumbing,env,send)).status,422);
  }
  assert.equal((await submitLead(request('/teklif-iste/',pin),{...site,serviceId:'cekici'},env,send)).status,422);
  assert.equal(mails.length,5);
});

test('E-posta telefona alternatif olamaz, eski formlardan da yalnız telefon kabul edilir',async()=>{
  const noSend=()=>assert.fail('Geçersiz başvuru gönderilmemeli');
  const {phone,...withoutPhone}=values;
  for(const path of ['/teklif-iste/','/iletisim/']){
    for(const form of [withoutPhone,{...withoutPhone,contact:values.email},{...values,phone:values.email},
      {...values,phone:'',contact:phone},{...values,phone:'0000000000'},{...values,phone:'12 345'},
      ...['a@b','..x@b.com','a@-b.com','a@b.com,foo@foo.com','x@example.com\r\nBcc:other@example.com','x'.repeat(65)+'@b.net'].map(email=>({...values,email}))]){
      assert.equal((await submitLead(request(path,form),site,env,noSend)).status,422);
    }
    for(const form of [{...values,email:''},{...withoutPhone,contact:phone,email:'  '},{...values,email:'test+acil@example.com'}]){
      let mail;
      const response=await submitLead(request(path,form),site,env,async (_,options)=>{
        mail=JSON.parse(options.body);return Response.json({id:'ok'});
      });
      assert.equal(response.status,200);
      assert.equal(mail.reply_to,form.email.trim()||undefined);
      assert.ok(mail.text.includes('Telefon: '+phone));
      assert.equal(mail.text.includes('E-posta: '),!!form.email.trim());
    }
  }
});

test('E-posta yönetim için saklanır, iş emrinin mesajına, SMS ve ziyaretçi yanıtına yazılmaz',async()=>{
  const sms=[];
  const local=localTransportEnv({...env,TRANSPORT_SMS_SECRET:'test-only-'.repeat(4),
    PAYMENTS:{sendReceipt:async data=>{sms.push(data);return true;}}},true);
  const plumbing={...site,serviceId:'sihhi-tesisat',serviceName:'Sıhhi tesisat'};
  const send=async()=>Response.json({id:'local'});
  for(let i=0;i<2;i++){
    const r=await submitLead(request('/teklif-iste/',{...values,email:'  '+values.email+'  '}),plumbing,local,send);
    assert.equal(r.status,200);
    assert.ok(!(await r.text()).includes(values.email));
  }
  const db=local.METRICS_DB;
  const jobs=db.prepare('SELECT * FROM ops_jobs').all().results;
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].contact,values.phone);
  assert.equal(sms.length,1);
  assert.ok(!JSON.stringify([jobs,sms]).includes(values.email));
  assert.equal(db.prepare('SELECT email FROM request_emails WHERE request_key=?').bind(jobs[0].source_key).first().email,values.email);
  const second=await submitLead(request('/teklif-iste/',{...values,email:'',message:'Başka bir hizmet istiyorum.'}),plumbing,local,send);
  assert.equal(second.status,200);
  assert.equal(db.prepare('SELECT count(*) n FROM request_emails').first().n,1);
});
