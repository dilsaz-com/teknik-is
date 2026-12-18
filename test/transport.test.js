import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { readCatalog,buildSites } from '../src/catalog.js';
import {render} from '../src/render.js';
import {publicationPages} from '../src/pages.js';
import {defaultTariff,priceFor,validTariff,transportApi,transportServices} from '../src/transport.js';
import {transportAdmin} from '../src/transport-admin.js';
import {localTransportEnv} from '../src/transport-local.js';

const host='cekici.rnxyardim.com',origin='https://'+host;
const site={domain:host,serviceId:'cekici',serviceName:'Çekici',regionName:'Adana',quoteFields:[]};
const password='test-only',hash=createHash('sha256').update(password).digest('hex');
const auth={Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64')};
const endpoint=(name,body)=>new Request(origin+'/api/tasima/'+name,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const admin=(opts={})=>new Request(origin+'/admin/tasima/',opts);
async function proof(env,purpose,phone='05000000000'){
  env.TRANSPORT_SMS_SECRET='test-only-'.repeat(4);
  env.PAYMENTS??={};
  let message;
  env.PAYMENTS.sendCode=async data=>{message=data;return true;};
  const r=await transportApi(endpoint('sms',{phone,purpose}),site,env);
  assert.equal(r.status,200);
  assert.equal(message.purpose,purpose);
  const {challenge}=await r.json();
  return {smsChallenge:challenge,smsCode:message.code};
}
test('Tam 20 ve 40 km dahil, bir desimetre fazlası sonraki dilimdedir',()=>{
  assert.deepEqual([19999.9,20000,20000.1,40000,40000.1,null].map(n=>priceFor(n,defaultTariff)),[1800,1800,3900,3900,null,null]);
  assert.ok(!validTariff({...defaultTariff,second_km:20}));
});
test('36 ana sayfa yalnız kendi taşıma ekranına gider, genel teklif formu ayrı kalır',()=>{
  let n=0;
  for(const site of new Set(buildSites(readCatalog()).values())){
    const allowed=transportServices.has(site.service.id);
    const page=publicationPages(site).find(p=>p.path==='/tasima/');
    const home=render(site),quote=render(site,{type:'quote',path:'/teklif-iste/'});
    assert.equal(!!page,allowed);
    assert.equal(home.includes('href="/tasima/"'),allowed);
    assert.equal(quote.includes('href="/tasima/"'),allowed);
    assert.ok(!quote.includes('data-transport-request')&&quote.includes('data-inquiry'));
    if(allowed){
      const html=render(site,page);
      assert.ok(home.indexOf('href="/tasima/"')<home.indexOf('<div class="actions">'));
      assert.ok(!html.includes('data-inquiry')&&!html.includes('data-quote-location'));
      assert.equal((html.match(/id="route-map"/g)||[]).length,1);
      assert.match(html,/<input type="tel" id="route-phone"[^>]* required/);
      assert.match(html,/<label for="route-email">[^<]*<small>\(isteğe bağlı\)<\/small>/);
      const email=html.match(/<input [^>]+id="route-email"[^>]*>/)?.[0];
      for(const attr of ['name="email"','type="email"','inputmode="email"','autocomplete="email"','maxlength="254"'])
        assert.ok(email?.includes(attr));
      assert.doesNotMatch(email,/required/);
      const consent=html.match(/data-tow-ai[\s\S]*?<\/label>/)?.[0];
      assert.match(consent,/RNX-Yardım-Agent[\s\S]*yapay zekâ[\s\S]*izin veriyorum/);
      assert.match(consent,/class="ai-recommendation">Önerilir/);
      assert.doesNotMatch(html,/<input[^>]*data-tow-ai[^>]*(?:required|checked)/);
      assert.doesNotMatch(consent,/Cloudflare/);
      for(const content of [html,quote]){
        assert.match(content,/<dialog[^>]+data-map-panel[\s\S]+id="map-query"[\s\S]+data-matches[\s\S]+id="route-map"[\s\S]+data-confirm-map disabled/);
        assert.equal((content.match(/id="map-query"/g)||[]).length,1);
      }
      for(const marker of ['data-transport-request','data-edit-trip','data-confirm-cancel','data-trip-complete','data-new-trip','data-trip-inputs','id="sms-code"'])
        assert.ok(html.includes(marker));
    }
    if(allowed)n++;
  }
  assert.equal(n,36);
});

test('Telefon doğrulaması aynı tarayıcı ve numarada tekrar kullanılır, sipariş anahtarı çerez vermez',async()=>{
  const env=localTransportEnv({},true),from=[36.9914,35.3213],to=[37.0294,35.2542],phone='05000000000';
  const call=(action,body,cookie,target=site)=>{
    const req=endpoint(action,body);
    if(cookie)req.headers.set('Cookie','other=one; '+cookie);
    return transportApi(req,target,env);
  };
  const quote=await (await call('fiyat',{from,to})).json();
  const order={...quote,from,to,key:crypto.randomUUID(),phone,pickup:'Alış',dropoff:'Bırakış'};
  const verified=await call('odeme',{...order,...await proof(env,'odeme')});
  assert.equal(verified.status,200);
  const header=verified.headers.get('set-cookie');
  assert.match(header,/^__Host-rainix-mobile=.*Max-Age=31536000; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.ok(!header.includes(phone)&&!header.includes('Domain='));
  const cookie=header.split(';')[0],modified=cookie.slice(0,-6)+'!bad!=';
  env.PAYMENTS={sendCode:()=>assert.fail('İkinci SMS istenmemeli'),order:async()=>({state:'selecting'})};
  const number='+90 500 000 00 00',again={...order,key:crypto.randomUUID(),phone:number};
  const check={phone:number,purpose:'odeme',checkOnly:true};
  for(const purpose of ['odeme','teklif','talep'])
    assert.deepEqual(await (await call('sms',{phone:number,purpose},cookie)).json(),{verified:true});
  for(const value of [undefined,modified,cookie.replace(/=\d{10}\./,'=1000000000.')]){
    assert.equal((await (await call('sms',check,value)).json()).verified,false);
    assert.equal((await call('odeme',again,value)).status,401);
  }
  assert.equal((await call('odeme',{...again,phone:'05000000001'},cookie)).status,401);
  assert.equal((await call('odeme',again,cookie,{...site,domain:'mersin-cekici.rnxyardim.com'})).status,401);
  assert.equal((await call('odeme',again,cookie)).status,200);
  assert.equal((await call('durum',{key:order.key})).headers.get('Set-Cookie'),null);
  env.PAYMENTS.order=async()=>({state:'open',url:'https://payment.rnxyardim.com/pay/'+'a'.repeat(32)});
  const restore={key:again.key,restoreContact:true};
  assert.equal((await (await call('durum',restore,cookie)).json()).checkoutPhone,phone);
  assert.equal((await (await call('kart',{key:again.key},cookie)).json()).checkoutPhone,phone);
  for(const proof of [undefined,modified,cookie.replace(/=\d{10}\./,'=1000000000.')]){
    assert.ok(!(await (await call('durum',restore,proof)).text()).includes(phone));
    assert.ok(!(await (await call('kart',{key:again.key},proof)).text()).includes(phone));
  }
  assert.ok(!(await (await call('durum',{key:again.key},cookie)).text()).includes(phone));
  env.PAYMENTS.order=async()=>({state:'pending',url:'https://payment.rnxyardim.com/pay/'+'a'.repeat(32)});
  assert.ok(!(await (await call('durum',restore,cookie)).text()).includes(phone));
  const callback={...again,key:crypto.randomUUID(),to:[36.812,34.641]};
  Object.assign(callback,await (await call('fiyat',{from,to:callback.to})).json());
  assert.equal((await call('talep',callback,cookie)).status,200);
  assert.equal(env.METRICS_DB.prepare('SELECT COUNT(*) AS n FROM transport_sms').first().n,1);
});
test('Yerel yol ağı, gerçek güzergâhlar, yönetilen tarife ve tekil geri arama talebi',async()=>{
  const env=localTransportEnv({METRICS_ADMIN_SHA256:hash},true), call=(name,data)=>transportApi(endpoint(name,data),site,env);
  const from=[36.9914,35.3213];const route=to=>({from,to});
  const near=route([37.0294,35.2542]),mid=route([37.035,35.11]),far=route([36.812,34.641]);
  const read=async data=>{const r=await call('fiyat',data);assert.equal(r.status,200);return r.json();};
  const a=await read(near),b=await read(mid),c=await read(far);
  assert.equal(a.price,1800);assert.ok(a.metres>8000&&a.metres<13000);
  assert.equal(b.price,3900);assert.ok(b.metres>20000&&b.metres<=40000);
  assert.equal(c.kind,'long');assert.equal(c.price,null);
  assert.equal((await read(route([39.92,32.85]))).kind,'long');
  const unreachable=await read({from:[36.46,34.5],to:[36.47,34.51]});
  assert.equal(unreachable.kind,'manual');assert.equal(unreachable.price,null);
  assert.equal((await call('fiyat',{from,to:from})).status,422);
  assert.equal((await transportApi(endpoint('fiyat',near),{...site,serviceId:'sihhi-tesisat'},env)).status,404);
  assert.equal((await transportAdmin(admin(),env)).status,401);
  const edit=(fields,src=origin)=>transportAdmin(admin({method:'POST',headers:{...auth,Origin:src},body:new URLSearchParams(fields)}),env);
  const config={first_km:'22',second_km:'55',first_price:'2100',second_price:'4400',revision:'1'};
  assert.equal((await edit(config,'https://example.org')).status,403);
  assert.equal((await edit({...config,second_km:'19'})).status,422);
  assert.equal((await edit(config)).status,303);
  assert.equal((await edit(config)).status,409);
  const fresh=await read(near);assert.equal(fresh.price,2100);assert.equal(fresh.revision,2);
  const req={...near,key:crypto.randomUUID(),kind:'fixed',revision:1,price:1800,phone:'05000000000',pickup:'Test alış',dropoff:'Test bırakış'};
  assert.equal((await call('talep',req)).status,409);
  assert.equal((await call('talep',{...req,revision:2,price:100})).status,409);
  const long=await read(far);
  const payload={...req,...far,kind:'long',revision:long.revision,price:null};
  assert.equal((await call('talep',payload)).status,401);
  Object.assign(payload,await proof(env,'talep'));
  const saved=await (await call('talep',payload)).json();
  assert.ok(saved.reference);assert.match(saved.message,/müşteri temsilcimiz/);
  const retry=await (await call('talep',payload)).json();assert.equal(retry.reference,saved.reference);
  const phone='05000000001';
  const first=await call('talep',{...req,key:crypto.randomUUID(),revision:2,price:2100,phone,...await proof(env,'talep',phone)});assert.equal(first.status,200);
  const rows=await env.METRICS_DB.prepare('SELECT * FROM transport_requests ORDER BY id').all();
  assert.equal(rows.results.length,2);assert.equal(rows.results[0].price,null);assert.equal(rows.results[1].price,2100);
  const page=await transportAdmin(admin({headers:auth}),env);
  assert.match(await page.text(),/Fiyat için geri arayın/);
});

test('Taşıma siparişi banka onayıyla veya hizmet sonunda ödeme seçimiyle bir kez kaydolur',async()=>{
  const env=localTransportEnv({},true),from=[36.9914,35.3213],to=[37.0294,35.2542];
  const call=(action,data)=>transportApi(endpoint(action,data),site,env);
  const quote=await (await call('fiyat',{from,to})).json();
  const payload={from,to,...quote,key:crypto.randomUUID(),phone:'05000000000',pickup:'Alış noktası',dropoff:'Bırakış noktası'};
  let state='open',invocations=0;
  const receipts=[];
  env.PAYMENTS={async sendReceipt(d){receipts.push(d);return true;},async order(input){invocations++;assert.equal(input.origin,origin);assert.equal(input.cardMinor,171000);return {state};}};
  assert.equal((await call('odeme',{...payload,price:1})).status,409);
  const status={key:payload.key};
  for(const action of ['kart','sonra','odeme'])assert.equal((await call(action,payload)).status,401);
  assert.equal((await call('kart',status)).status,404);
  const sms=await proof(env,'odeme');
  assert.equal((await (await call('odeme',{...payload,...sms})).json()).state,'selecting');
  assert.equal(invocations,0);
  assert.equal((await call('odeme',{...payload,...sms,key:crypto.randomUUID()})).status,401);
  env.METRICS_DB.prepare('DELETE FROM transport_sms').run();
  assert.equal((await (await call('kart',status)).json()).state,'open');
  state='failed';assert.equal((await (await call('durum',status)).json()).state,'failed');
  state='open';assert.equal((await (await call('kart',status)).json()).state,'open');
  assert.equal((await call('talep',payload)).status,409);
  assert.equal(env.METRICS_DB.prepare('SELECT count(*) AS n FROM transport_requests').first().n,0);
  assert.equal(receipts.length,0);
  state='paid';const paid=await (await call('durum',status)).json();
  assert.equal(paid.finalMinor,171000);assert.match(paid.reference,/^RNX-[1-9]\d{5}$/);
  const retry=await (await call('sonra',status)).json();assert.equal(retry.reference,paid.reference);assert.equal(retry.state,'paid');
  const second=crypto.randomUUID();state='later';
  assert.equal((await call('odeme',{...payload,key:second,...await proof(env,'odeme')})).status,200);
  const cash=await (await call('sonra',{key:second})).json();assert.equal(cash.finalMinor,180000);
  assert.equal((await (await call('kart',{key:second})).json()).state,'later');
  assert.equal(env.METRICS_DB.prepare('SELECT count(*) AS n FROM transport_requests').first().n,2);
  assert.equal((await call('durum',{key:crypto.randomUUID()})).status,404);
  assert.equal((await call('tarife',{})).status,404);
  assert.notEqual(cash.reference,paid.reference);
  assert.deepEqual(receipts,[paid,cash].map(r=>({phone:'905000000000',reference:r.reference.slice(4),kind:'order'})));
});

test('İsteğe bağlı e-posta yalnız onay aşamasında kabul edilir ve ilk kayıt sonradan değiştirilemez',async()=>{
  const env=localTransportEnv({METRICS_ADMIN_SHA256:hash},true);
  const db=env.METRICS_DB,call=(action,data)=>transportApi(endpoint(action,data),site,env);
  const quote=await (await call('fiyat',route)).json();
  const key=crypto.randomUUID(),email='musteri&filo@example.org';
  const input={...route,...quote,key,phone:'05000000000',pickup:'Alış',dropoff:'Bırakış'};
  const saved=()=>db.prepare('SELECT * FROM request_emails').all().results;
  for(const action of ['fiyat','sms','durum','kart','sonra','duzenle','iptal'])
    assert.equal((await call(action,{key,email})).status,422);
  for(const action of ['odeme','talep']){
    for(const invalid of ['isim@ornek','a@example.org\nBCC: b@example.org','<a>@example.org','a'.repeat(247)+'@test.org',['a@example.org']])
      assert.equal((await call(action,{...input,email:invalid})).status,422);
    assert.equal((await call(action,{...input,email})).status,401);
  }
  assert.deepEqual(saved(),[]);
  const rpc=[];
  env.PAYMENTS={order:async args=>{rpc.push(args);return {state:'open'};}};
  const sms=await proof(env,'odeme');
  const start=await call('odeme',{...input,email:'  '+email+' ',...sms});
  assert.equal(start.status,200);
  assert.ok(!(await start.text()).includes(email));
  const cookie=start.headers.get('set-cookie').split(';')[0];
  const replay=await call('odeme',{...input,email:'changed@example.org'});
  assert.equal(replay.status,200);
  for(const action of ['kart','durum']){
    const request=endpoint(action,action==='kart'?{key}:{key,restoreContact:true});
    request.headers.set('Cookie',cookie);
    const response=await transportApi(request,site,env);
    assert.equal(response.status,200);
    assert.ok(!(await response.text()).includes(email));
  }
  env.PAYMENTS.order=async args=>{rpc.push(args);return {state:'later'};};
  const done=await call('sonra',{key});
  assert.equal(done.status,200);assert.ok(!(await done.text()).includes(email));
  assert.ok(!JSON.stringify(rpc).includes(email));
  const noEmail={...input,key:crypto.randomUUID(),email:'  '};
  const blank=endpoint('odeme',noEmail);blank.headers.set('Cookie',cookie);
  assert.equal((await transportApi(blank,site,env)).status,200);
  assert.equal((await call('odeme',{...noEmail,email})).status,200);
  assert.deepEqual(saved().map(row=>[row.request_key,row.email]),[['tow:'+key,email]]);
  const html=await (await transportAdmin(admin({headers:auth}),env)).text();
  assert.match(html,/musteri&amp;filo@example\.org/);
  assert.ok(!html.includes(email));
});

test('Düzenleme eski bağlantıyı kapatır ve yalnız aynı telefona bir yeni ödeme izni verir',async()=>{
  const env=localTransportEnv({},true),from=[36.9914,35.3213],to=[37.0294,35.2542];
  const call=(action,data,target=site)=>transportApi(endpoint(action,data),target,env);
  const quote=await (await call('fiyat',{from,to})).json();
  const key=crypto.randomUUID(),phone='05000000000';
  const input={from,to,...quote,key,phone,pickup:'Alış',dropoff:'Bırakış',email:'ilk@example.org'};
  const emails=()=>env.METRICS_DB.prepare('SELECT email FROM request_emails').all().results.map(r=>r.email);
  const closed=new Set();
  let pending=true;
  env.PAYMENTS={async order({action,key}){
    if(pending)return {state:'pending'};
    if(action==='cancel')closed.add(key);
    return {state:closed.has(key)?'cancelled':'open'};
  }};
  assert.equal((await call('odeme',{...input,...await proof(env,'odeme')})).status,200);
  assert.equal((await (await call('iptal',{key})).json()).state,'pending');
  assert.equal((await (await call('duzenle',{key})).json()).state,'pending');
  assert.equal(env.METRICS_DB.prepare('SELECT COUNT(*) AS n FROM transport_closed').first().n,0);
  assert.deepEqual(emails(),[input.email]);
  pending=false;
  const edited=await (await call('duzenle',{key})).json();
  assert.equal(edited.state,'cancelled');assert.ok(edited.replacementKey);
  assert.deepEqual(emails(),[]);
  assert.deepEqual(await (await call('duzenle',{key})).json(),edited);
  for(const action of ['durum','kart','sonra'])
    assert.deepEqual(await (await call(action,{key})).json(),{state:'cancelled'});
  const newTo=[37.035,35.11],nextQuote=await (await call('fiyat',{from,to:newTo})).json();
  const updated={...input,...nextQuote,to:newTo,key:edited.replacementKey,dropoff:'Başka nokta',resumeEdit:true,email:'yeni@example.org'};
  assert.equal((await call('odeme',{...updated,phone:'05000000001'})).status,401);
  assert.equal((await call('odeme',updated,{...site,domain:'tarsus-cekici.rnxyardim.com'})).status,401);
  assert.equal((await call('odeme',{...updated,key:crypto.randomUUID()})).status,401);
  assert.equal((await call('odeme',{...updated,price:1})).status,409);
  const reopened=await (await call('odeme',updated)).json();
  assert.equal(reopened.state,'selecting');assert.equal(reopened.summary.price,3900);
  assert.deepEqual(emails(),[updated.email]);
  assert.equal((await call('odeme',{...updated,phone:'05000000001'})).status,409);
  assert.deepEqual(await (await call('iptal',{key:updated.key})).json(),{state:'cancelled'});
  assert.deepEqual(emails(),[]);
  assert.deepEqual(await (await call('duzenle',{key:updated.key})).json(),{state:'cancelled'});
  assert.equal(env.METRICS_DB.prepare('SELECT COUNT(*) AS n FROM transport_requests').first().n,0);
  assert.equal((await call('iptal',{key:crypto.randomUUID()})).status,404);
  assert.equal((await call('iptal',{key:'bad'})).status,422);
});

test('Süresi geçen düzenlemede doğrulama devredilmez',async()=>{
  const env=localTransportEnv({PAYMENTS:{order:async()=>({state:'cancelled'})}},true);
  const call=(action,body)=>transportApi(endpoint(action,body),site,env);
  const from=[36.9914,35.3213],to=[37.0294,35.2542],key=crypto.randomUUID();
  const quote=await (await call('fiyat',{from,to})).json();
  const input={...quote,from,to,key,phone:'05000000000',pickup:'Test 1',dropoff:'Test 2'};
  await call('odeme',{...input,...await proof(env,'odeme')});
  const edit=await (await call('duzenle',{key})).json();
  assert.ok(edit.replacementKey);
  env.METRICS_DB.prepare('UPDATE transport_closed SET valid_until=unixepoch()-1').run();
  assert.equal((await call('odeme',{...input,key:edit.replacementKey,resumeEdit:true})).status,401);
});

test('Satın alma ve geri arama e-postalarında adresler, seçilen noktalar ve ödeme bilgisi birlikte iletilir',async t=>{
  const messages=[],receipts=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://api.resend.com/emails');
    messages.push(JSON.parse(options.body));
    return Response.json({id:'simulated-'+messages.length});
  });
  const env=localTransportEnv({RESEND_API_KEY:'test',LEAD_TO_EMAIL:'local@example.invalid'},true);
  const call=async(action,body)=>{
    const response=await transportApi(endpoint(action,body),site,env);
    assert.equal(response.status,200);
    return response.json();
  };
  const from=[36.9914,35.3213];
  for(const method of ['later','paid','callback']){
    env.PAYMENTS={order:async()=>({state:method}),sendReceipt:async d=>{receipts.push(d);return true;}};
    const to=method==='callback'?[36.812,34.641]:[37.0294,35.2542];
    const quote=await call('fiyat',{from,to});
    const data={...quote,from,to,key:crypto.randomUUID(),phone:'05000000000',pickup:'Cihaz konumu',dropoff:'Servis <B> & Otopark'};
    const action={later:'sonra',paid:'kart',callback:'talep'}[method];
    const before=messages.length;
    const purpose=method==='callback'?'talep':'odeme';
    env.METRICS_DB.prepare('UPDATE transport_sms SET created=created-61').run();
    const email=method+'+test@example.org';
    const verified={...data,email,...await proof(env,purpose)};
    if(purpose==='odeme')await call('odeme',verified);
    const input=purpose==='talep'?verified:{key:data.key};
    const receipt=await call(action,input);
    await call(action,purpose==='talep'?{...input,email:'changed@example.org'}:input);
    assert.equal(env.METRICS_DB.prepare('SELECT email FROM request_emails WHERE request_key=?').bind('tow:'+data.key).first().email,email);
    assert.ok(!JSON.stringify([receipt,receipts]).includes(email));
    assert.equal(messages.length,before+1);
    assert.equal(receipts.length,before+1);
    assert.equal(receipts.at(-1).reference,receipt.reference.slice(4));
    assert.equal(receipts.at(-1).kind,method==='callback'?'callback':'order');
    const {html,text}=messages.at(-1);
    assert.ok(html.includes(email)&&text.includes(email));
    assert.ok(html.includes('Taşıma talebi '+receipt.reference));
    assert.match(html,/Çınarlı Mahallesi.*Seyhan \/ Adana/);
    assert.match(html,method==='callback'?/Akdeniz \/ Mersin/:/Bahçeşehir Mahallesi/);
    assert.match(html,/Servis &lt;B&gt; &amp; Otopark/);
    assert.match(html,/href="tel:\+905000000000"/);
    assert.match(html,/Karayolu: [\d,]+ km/);
    const payment={later:'Hizmet sonunda tahsil edilecek: 1.800 TL',paid:'Kartla tahsil edildi: 1.710 TL',callback:'Fiyat için müşteri geri aranacak.'};
    assert.ok(html.includes(payment[method])&&text.includes(payment[method]));
    const maps=[...html.matchAll(/href="(https:\/\/www\.google\.com\/maps\/[^"]+)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&')));
    assert.equal(maps.length,3);
    assert.equal(maps[0].searchParams.get('query'),from.join(','));
    assert.equal(maps[1].searchParams.get('query'),to.join(','));
    assert.equal(maps[2].searchParams.get('origin'),from.join(','));
    assert.equal(maps[2].searchParams.get('destination'),to.join(','));
    for(const map of maps)assert.ok(text.includes(map.href));
  }
});

test('Taşıma asistanı yalnız onaylı siparişten sonra çalışır ve tam konumu modele vermez',async()=>{
  const env=localTransportEnv({},true),from=[36.9914,35.3213],to=[37.0294,35.2542];
  const call=(action,data)=>transportApi(endpoint(action,data),site,env);
  const quote=await (await call('fiyat',{from,to})).json();
  const key=crypto.randomUUID(),sms=[],prompts=[];
  env.AI={run:async(model,p)=>{prompts.push(p);return {response:'Teknik yanıt'};}};
  env.PAYMENTS={async sendReceipt(d){sms.push(d.kind);return true;},async order(){return {state:'later'};}};
  const order={from,to,...quote,key,phone:'05000000000',email:'asistan@example.org',pickup:'Alış noktası',dropoff:'Bırakış noktası',
    assistant:true,question:'Araç için belge gerekli mi?',...await proof(env,'odeme')};
  assert.equal((await call('odeme',order)).status,200);
  assert.equal(prompts.length,0);
  assert.equal((await call('sonra',{key})).status,200);
  await call('durum',{key});
  assert.deepEqual(sms,['order','assistant']);
  assert.equal(prompts.length,1);assert.match(JSON.stringify(prompts),/belge gerekli/);
  assert.doesNotMatch(JSON.stringify(prompts),/36.991|050000|Alış noktası|Bırakış noktası|asistan@example/);
});

const policy={enabled:true,services:['cekici'],provider:'Test acentesi',details:'Deneme koşulları',
  termsUrl:'https://example.invalid/terms',privacyUrl:'https://example.invalid/privacy'};
const route={from:[36.9914,35.3213],to:[37.0294,35.2542]};
const syntheticId='10000000146';
function insuredFixture(overrides={}){
  const env=localTransportEnv({METRICS_ADMIN_SHA256:hash,TRANSPORT_INSURANCE_CONFIG:JSON.stringify(policy),
    TRANSPORT_INSURANCE_KEY:Buffer.alloc(32,7).toString('base64'),...overrides},true);
  const call=(action,data)=>transportApi(endpoint(action,data),site,env);
  const read=async(action,data)=>{
    const res=await call(action,data);
    assert.equal(res.status,200);
    const value=await res.json();
    assert.ok(!JSON.stringify(value).includes(syntheticId));
    return value;
  };
  const draft=async()=>{
    const q=await read('fiyat',route);
    assert.equal(q.insurance.premiumMinor,49000);
    return {...route,price:q.price,revision:q.revision,key:crypto.randomUUID(),phone:'05000000000',
      pickup:'Alış',dropoff:'Bırakış',insurance:{ownerId:syntheticId,version:q.insurance.version}};
  };
  return {env,call,read,draft,db:env.METRICS_DB};
}

test('Sigorta duyurusu satın alınamaz, eksik yapılandırma, kapsam dışı hizmet veya uzun güzergâh satış açmaz',async()=>{
  const {env,call,read,draft,db}=insuredFixture();
  const input=await draft();
  assert.equal((await read('fiyat',{...route,to:[36.812,34.641]})).insurance,undefined);
  for(const value of [undefined,'{}','{',JSON.stringify({...policy,enabled:false}),JSON.stringify({...policy,services:['yol-yardim']}),
    JSON.stringify({...policy,termsUrl:'http://example.invalid'}),JSON.stringify({...policy,privacyUrl:'javascript:void(0)'})]){
    env.TRANSPORT_INSURANCE_CONFIG=value;
    const q=await read('fiyat',route);
    assert.equal(q.insurance,undefined);
    assert.equal(q.insurancePreviewMinor,value===undefined?49000:undefined);
    assert.equal((await call('odeme',input)).status,409);
  }
  env.TRANSPORT_INSURANCE_CONFIG=JSON.stringify(policy);
  env.TRANSPORT_INSURANCE_KEY='missing';
  assert.equal((await read('fiyat',route)).insurance,undefined);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transport_insurance').first().n,0);
});

test('Sigorta koşulları, kimlik kontrol basamakları ve SMS doğrulanmadan kimlik saklanmaz',async()=>{
  const {call,draft,db}=insuredFixture();
  const input=await draft();
  assert.equal((await call('odeme',input)).status,401);
  assert.equal((await call('odeme',{...input,insurance:{...input.insurance,version:'eski'}})).status,409);
  for(const ownerId of [undefined,10000000146,'01234567890','10000000147','10000000156','1234567890'])
    assert.equal((await call('odeme',{...input,insurance:{...input.insurance,ownerId}})).status,422);
  for(const action of ['fiyat','talep','kart','sonra','sms','durum'])
    assert.equal((await call(action,input)).status,422);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM transport_insurance').first().n,0);
});

test('Sigorta primi yalnız bir kere eklenir, ileti ve ödeme kayıtlarına kimlik girmez, poliçe teyidiyle silinir',async t=>{
  const messages=[],rpc=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.resend.com/emails');
    messages.push(JSON.parse(options.body));
    return Response.json({id:'local'});
  });
  for(const [action,state,total] of [['kart','paid',220000],['sonra','later',229000]]){
    const {env,draft,db,call,read}=insuredFixture({RESEND_API_KEY:'test',LEAD_TO_EMAIL:'local@example.invalid',
      PAYMENTS:{order:async data=>{rpc.push(data);assert.equal(data.cardMinor,220000);return {state};},
        sendReceipt:async data=>{rpc.push(data);return true;}}});
    const input=await draft(),key=input.key;
    input.insurance.premiumMinor=1;
    const started=await read('odeme',{...input,...await proof(env,'odeme')});
    assert.equal(started.summary.insuranceMinor,49000);
    const saved=()=>db.prepare('SELECT * FROM transport_insurance WHERE request_key=?').bind(key).first();
    assert.ok(saved().owner_cipher&&!saved().owner_cipher.includes(syntheticId));
    assert.equal((await call('odeme',{...input,insurance:undefined})).status,409);
    const result=await read(action,{key});
    assert.equal(result.state,state);
    assert.equal(result.finalMinor,total);
    assert.deepEqual(await read('durum',{key}),result);
    assert.equal(db.prepare('SELECT amount FROM ops_jobs').first().amount,total);
    assert.match(messages.at(-1).text,/Taşıma sigortası talebi: 490 TL/);
    assert.ok(!JSON.stringify([messages,rpc,db.prepare('SELECT * FROM ops_jobs').all()]).includes(syntheticId));
    const panel=await transportAdmin(admin({headers:auth}),env);
    const list=await panel.text();
    assert.equal(panel.headers.get('Referrer-Policy'),'same-origin');
    assert.ok(list.includes('Sigorta işlemleri')&&!list.includes(syntheticId));
    const post=(insuranceAction,confirmed='',headers={...auth,Origin:origin})=>transportAdmin(admin({method:'POST',headers,
      body:new URLSearchParams({insuranceAction,insuranceRef:result.reference,confirmed})}),env);
    assert.equal((await post('reveal','',{})).status,401);
    assert.equal((await post('reveal','',{...auth,Origin:'https://example.invalid'})).status,403);
    assert.ok(!(await (await post('view')).text()).includes(syntheticId));
    const shown=await post('reveal');
    assert.match(shown.headers.get('Cache-Control'),/no-store/);
    assert.ok((await shown.text()).includes(syntheticId));
    assert.ok(saved().viewed_at);
    assert.equal((await post('issued')).status,422);
    assert.equal((await post('issued','yes')).status,303);
    assert.equal(saved().owner_cipher,null);
    assert.ok(saved().issued_at);
    assert.ok(!(await (await post('reveal')).text()).includes(syntheticId));
  }
  assert.equal(messages.length,2);
});

test('Düzenleme, iptal ve süre sonu kimliği siler, geçersiz kart bağlantısı geri açılmaz',async()=>{
  const {createWorker}=await import('../src/edge.js');
  for(const action of ['duzenle','iptal','durum','cron']){
    const calls=[];
    const {env,db,read,draft}=insuredFixture({PAYMENTS:{order:async request=>{
      calls.push(request.action);
      return request.action==='cancel'?{state:'cancelled'}:{state:'open',url:'https://example.invalid/checkout'};
    }}});
    const input=await draft(),key=input.key;
    await read('odeme',{...input,...await proof(env,'odeme')});
    if(action==='cron'||action==='durum')db.prepare('UPDATE transport_insurance SET expires_at=0').run();
    if(action==='cron')await createWorker([],[]).scheduled({},env);
    else assert.equal((await read(action,{key})).state,'cancelled');
    assert.equal(calls.at(-1),'cancel');
    assert.equal(db.prepare('SELECT owner_cipher FROM transport_insurance').first().owner_cipher,null);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM transport_closed').first().n,1);
  }
});
