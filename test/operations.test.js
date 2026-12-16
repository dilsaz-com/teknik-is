import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localTransportEnv} from '../src/transport-local.js';
import {createWorker} from '../src/edge.js';
import {rootHost,controlHost,hash,one,importTransport} from '../src/ops-data.js';
import {leadContext,buildSites,readCatalog} from '../src/catalog.js';

const host='sihhi-tesisat.rnxyardim.com';
const site=leadContext(buildSites(readCatalog()).get(host));
const worker=createWorker(new Map([[host,{...site,paths:['/','/teklif-iste/','/iletisim/']}],
  [rootHost,{domain:rootHost,paths:['/']}]]),new Set());
async function setup(t){
  let msg;
  const mail=[];
  t.mock.method(globalThis,'fetch',async(url,opt)=>{
    assert.equal(url,'https://api.resend.com/emails');
    mail.push(JSON.parse(opt.body));return Response.json({id:'mock-'+mail.length});
  });
  const env=localTransportEnv({METRICS_ADMIN_SHA256:await hash('test-password'),TRANSPORT_SMS_SECRET:'test'.repeat(10),
    RESEND_API_KEY:'test',LEAD_TO_EMAIL:'support@example.org',PAYMENTS:{async sendCode(m){msg=m;return true;}}},true);
  const db=env.METRICS_DB;
  const auth='Basic '+btoa('admin:test-password');
  const call=(domain,path,payload,cookie='',extra={})=>{
    const origin='https://'+domain;
    const headers={Origin:origin,Accept:'application/json',Cookie:cookie,...extra};
    const content=payload instanceof URLSearchParams||payload instanceof Uint8Array;
    if(!content)headers['Content-Type']='application/json';
    const req=new Request(origin+path,{headers,...(payload?{method:'POST',body:content?payload:JSON.stringify(payload)}:{})});
    return worker.fetch(req,env);
  };
  const action=async(key,data={},token,code=200)=>{
    const resp=await call(token===auth?controlHost:rootHost,'/api/merkez/'+key,data,token,{...(token===auth?{Authorization:auth}:{})});
    const r=await resp.json();assert.equal(resp.status,code,key+' '+r.message);
    return r;
  };
  const admin=(key,d,code)=>action(key,d,auth,code);
  const login=async phone=>{
    const {challenge:smsChallenge}=await action('sms',{phone});
    assert.equal(msg.purpose,'giris');
    const payload={phone,smsChallenge,smsCode:msg.code};
    const r=await call(rootHost,'/api/merkez/login',payload);
    assert.equal(r.status,200);assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
    await action('login',payload,'',401);
    return r.headers.get('Set-Cookie').split(';')[0];
  };
  const lead=async(extra={})=>{
    const r=await call(host,'/teklif-iste/',new URLSearchParams({name:'Deneme',message:'Su kaçağını kontrol eder misiniz?',contact:'05000000000',
      area:'Kat 3',serviceCoords:'[36.991,35.324]',serviceLabel:'Seyhan',urgent:'1',kaynak:'instagram',...extra}));
    const data=await r.json();assert.equal(r.status,200,data.message);assert.ok(data.reference);return data;
  };
  return {admin,call,auth,action,login,lead,db,mail,env};
}

test('Panel girişi, iş atama, kabul sonrası veri, süreli konum, tahsilat ve doğrulanmış değerlendirme',async t=>{
  const {admin,call,action,login,lead,db,mail}=await setup(t);
  assert.equal((await call(controlHost,'/')).status,401);
  assert.equal((await call(rootHost,'/taleplerim/')).status,200);
  assert.equal((await call(host,'/api/merkez/board',{})).status,404);
  await action('mine',{},'',401);
  const customer=await login('05000000000'),provider=await login('05000000001');
  const application={name:'Firma',site:host,address:'Seyhan',coords:[36.992,35.325],schedule:'Gündüz'};
  assert.equal((await action('join',application,provider)).duplicate,false);
  assert.equal((await action('join',application,provider)).duplicate,true);
  const id=(await admin('board')).partners[0].id;
  await action('availability',{partner:id,available:true,schedule:''},provider,403);
  await admin('approve',{id,status:'onay'});
  await action('availability',{partner:id,available:true,schedule:''},provider);
  await admin('rate',{site:host,base:10000,unit:1000,commission:1500,unitName:'Adet',auto:true});
  const a=await lead({quantity:'2'});
  assert.equal((await lead({quantity:'2'})).reference,a.reference);
  assert.equal(mail.filter(m=>m.subject.includes('İş ortağı başvurusu')).length,1);
  assert.ok(mail.some(m=>m.text.includes(a.reference)));
  const {jobs}=await admin('board');assert.equal(jobs.length,1);assert.equal(jobs[0].stage,'teklif');
  assert.equal(jobs[0].amount,12000);assert.equal(jobs[0].channel,'instagram');
  const initial=(await action('team',{},provider)).jobs[0];assert.equal(initial.contact,null);assert.equal(initial.lat,null);
  assert.equal((await action('mine',{},provider)).jobs.length,0);
  assert.equal((await action('mine',{},customer)).jobs.length,0);
  await action('claim',{ref:a.reference},customer);
  const move=async move=>{
    const j=(await action('team',{},provider)).jobs[0];
    return action('progress',{partner:id,id:j.id,revision:j.revision,move},provider);
  };
  await move('accept');await move('drive');
  const live={id:initial.id,partner:id,coords:[36.996,35.328]};
  await action('live',live,customer,403);await action('live',live,provider);
  assert.equal((await action('mine',{},customer)).jobs[0].live_lat,36.996);
  db.prepare('UPDATE ops_jobs SET live_time=unixepoch()-125').run();
  assert.equal((await action('mine',{},customer)).jobs[0].live_lat,null);
  await move('arrive');await move('finish');
  const detail=(await admin('detail',{id:initial.id})).job;
  await admin('update',{id:initial.id,revision:detail.revision,stage:'bitti',amount:12000,collected:true,notes:'Onaylandı'});
  const review={id:initial.id,rating:5,review:'İyi hizmet'};
  await action('review',review,customer);await action('review',review,customer,409);
  const latest=(await admin('detail',{id:initial.id})).job;
  assert.equal(latest.stage,'bitti');
  assert.equal((await admin('board')).totals.due,10200);
  await admin('update',{id:initial.id,revision:latest.revision,stage:'bitti',amount:12000,settled:true,publish:true,notes:''});
  const reviews=await (await call(host,'/api/merkez/reviews')).json();
  assert.equal(reviews.reviews[0].rating,5);
  assert.ok(!JSON.stringify(reviews).includes('0500'));
  await action('logout',{},provider);await action('team',{},provider,401);
});
test('Yükleme anahtarı ve dosya türü denetlenir, ek yalnız yetkili yöneticiye açılır',async t=>{
  const {admin,call,auth,lead}=await setup(t);
  const key='aa'.repeat(16);await lead({upload:key});
  const bytes=new Uint8Array(readFileSync('public/rnx-192.png'));
  const upload=(b,k)=>call(host,'/api/merkez/upload',b,'',{'content-length':String(b.length),'x-rnx-upload':k});
  assert.equal((await upload(bytes,'bb'.repeat(16))).status,403);
  assert.equal((await upload(new Uint8Array(50),key)).status,422);
  assert.equal((await upload(bytes,key)).status,200);
  assert.equal((await upload(bytes,key)).status,409);
  assert.equal((await admin('board')).jobs[0].hasFile,1);
  assert.equal((await call(controlHost,'/dosya?id=j1')).status,401);
  const file=await call(controlHost,'/dosya?id=j1',null,'',{Authorization:auth});
  assert.equal(file.headers.get('Content-Type'),'image/png');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
});
test('Taşıma aktarımı mükerrer kaydı ve kart bedelinin değiştirilmesini önler',async t=>{
  const {admin,db}=await setup(t);
  const order={id:4,created:'2026-12-16 10:11:12',phone:'05000000000',pickup:'Seyhan',dropoff:'Merkez',pickup_lat:37,pickup_lng:35,dropoff_lat:37.01,dropoff_lng:35,price:1800,paymentMethod:'paid',finalMinor:171000};
  for(let i=0;i<2;i++)await importTransport(db,site,order,'google');
  const r=await one(db,'SELECT * FROM ops_jobs');
  assert.equal(r.amount,171000);assert.equal(r.collected,1);
  const info=await admin('board');assert.equal(info.jobs.length,1);
  await admin('update',{id:r.id,revision:r.revision,stage:'yeni',amount:1,notes:''},422);
});

test('Rapor ve Google bağlantıları yalnız doğru mülkü ve belirtilen kampanyaları sorgular',async t=>{
  const {admin,env}=await setup(t);
  for(const type of ['maps','audit'])await admin(type,{start:0},503);
  await admin('inspect',{url:'https://example.org/'},422);
  Object.assign(env,{GSC_ACCESS_TOKEN:'mock',ADS_ACCESS_TOKEN:'mock',ADS_DEVELOPER_TOKEN:'mock',
    ADS_CUSTOMER_ID:'1111111111',ADS_CAMPAIGN_IDS:'123,456'});
  const maps=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('googleapis.com/webmasters/')){
      assert.equal(opts.method,'PUT');maps.push(decodeURIComponent(url));return new Response(null,{status:204});
    }
    const body=JSON.parse(opts.body);
    if(url.includes('googleads.googleapis.com')){
      assert.match(body.query,/IN \(123,456\)/);assert.match(body.query,/2026-02-28/);
      return Response.json({results:[{customer:{currencyCode:'TRY'},metrics:{costMicros:'12450000'}}]});
    }
    assert.equal(url,'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect');
    assert.equal(body.siteUrl,'sc-domain:rnxyardim.com');
    return Response.json({inspectionResult:{indexStatusResult:{verdict:'PASS',coverageState:'Mock'}}});
  });
  assert.equal((await admin('maps',{start:0})).done,2);
  assert.ok(maps.every(u=>u.includes('sc-domain:rnxyardim.com')&&u.endsWith('/sitemap.xml')));
  assert.equal((await admin('audit',{start:0})).done,4);
  assert.equal((await admin('googleCost',{month:'2026-02'})).amount,1245);
  const report=await admin('reports',{month:'2026-02'});
  assert.equal(report.audit.length,4);assert.equal(report.spend.length,0);
});
test('İzinli fotoğraf değerlendirmesi ve 30 günlük erişim sınırı',async t=>{
  const {admin,env,lead,call,db,auth}=await setup(t);
  let count=0;
  env.AI={run:async(name,data)=>{assert.ok(data.image);count++;return {response:'Örnek değerlendirme'};}};
  const key='ac'.repeat(16);
  await lead({upload:key,ai:'1'});
  const bytes=new Uint8Array(32);bytes.set([255,216,255]);
  assert.equal((await call(host,'/api/merkez/upload',bytes,'',{'x-rnx-upload':key})).status,200);
  assert.equal((await admin('vision',{id:1})).summary,'Örnek değerlendirme');
  db.prepare('UPDATE ops_jobs SET ai_consent=0').run();
  await admin('vision',{id:1},403);assert.equal(count,1);
  db.prepare('UPDATE ops_files SET created=unixepoch()-2678400').run();
  assert.equal((await call(controlHost,'/dosya?id=j1',null,'',{Authorization:auth})).status,404);
  assert.equal((await admin('board')).jobs[0].hasFile,0);
});
