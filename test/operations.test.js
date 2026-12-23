import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localTransportEnv} from '../src/transport-local.js';
import {createWorker} from '../src/edge.js';
import {rootHost,controlHost,hash,one,importTransport,saveInquiry,syncServiceRefunds} from '../src/ops-data.js';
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
test('İş ortağı e-postası yalnız yöneticiye iletilir, çekici eşleştirmesinde telefon ve hizmet kontrol edilir',async t=>{
  const {db,login,action,admin,mail,env}=await setup(t);
  const provider=await login('05000000001');
  const email='ortak+servis@example.org',towEmail='cekici@example.org',sms=[];
  env.PAYMENTS.sendReceipt=async data=>{sms.push(data);return true;};
  const application={name:'Firma',site:host,address:'Seyhan',coords:[36.992,35.325],schedule:'Gündüz',email:' '+email+' '};
  await action('join',application,'',401);
  for(const invalid of ['test','a@ex.org\nCc: b@ex.org',{},'a@ex.org,b@ex.org'])
    await action('join',{...application,email:invalid},provider,422);
  const first=await action('join',application,provider);
  assert.equal(first.duplicate,false);
  assert.equal((await action('join',{...application,email:'replacement@example.org'},provider)).duplicate,true);
  assert.equal(mail.length,1);assert.equal(mail[0].reply_to,email);assert.ok(mail[0].text.includes(email));
  assert.ok(!JSON.stringify([sms,first]).includes(email));
  const original=(await admin('board')).partners[0];
  assert.equal(original.email,email);
  assert.equal((await one(db,'SELECT email FROM request_emails WHERE request_key=?','partner:'+original.id)).email,email);
  db.prepare(`INSERT INTO transport_partners(id,phone,kind,name,lat,lon,address,source,delivery_key)
    VALUES(49,?,'firma','Çekici',37,35,'Seyhan','site','sample')`).bind(original.phone).run();
  db.prepare("INSERT INTO request_emails VALUES('towpartner:49',?)").bind(towEmail).run();
  const team=await action('team',{},provider);
  assert.equal(team.partners.length,2);
  assert.ok(team.partners.every(p=>!('email' in p)));
  const {partners}=await admin('board');
  assert.equal(partners.find(p=>p.service==='cekici').email,towEmail);
  assert.equal(partners.find(p=>p.service==='sihhi-tesisat').email,email);
});

test('Yönetici iletişim adresini yalnız ilgili form veya taşıma anahtarıyla görür',async t=>{
  const {db,login,action,admin,lead}=await setup(t);
  const customer=await login('05000000000'),partner=await login('05000000001');
  await lead();
  const form=await one(db,'SELECT * FROM ops_jobs');
  const tow=await separatePolicy(db);
  db.prepare('INSERT INTO request_emails VALUES(?,?),(?,?)').bind(form.source_key,'form@example.org','tow:'+tow.key,'tow@example.org').run();
  assert.equal((await admin('detail',{id:form.id})).job.email,'form@example.org');
  assert.equal((await admin('detail',{id:tow.job.id})).job.email,'tow@example.org');
  db.prepare("INSERT INTO ops_partners(phone,name,service,address,status,lat,lon) VALUES('905000000001','Test','cekici','Seyhan','onay',37,35)").run();
  db.prepare("UPDATE ops_jobs SET partner=1,stage='kabul',verified=1").run();
  for(const response of [await action('team',{},partner),await action('mine',{},customer)]){
    assert.equal(response.jobs.length,2);
    assert.ok(response.jobs.every(j=>!('email' in j)));
    assert.doesNotMatch(JSON.stringify(response),/@example\.org/);
  }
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

async function insuredTow(db,paymentMethod='paid'){
  const tow=leadContext(buildSites(readCatalog()).get('cekici.rnxyardim.com'));
  const key=crypto.randomUUID();
  const req=await one(db,`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,price,kind,revision)
    VALUES(?,?,'05000000000','Seyhan','Çukurova',37,35,37.01,35,1800,'fixed',1) RETURNING *`,key,tow.domain);
  db.prepare(`INSERT INTO transport_insurance(request_key,premium_minor,offer_version,provider,terms_url,privacy_url,details,owner_cipher,expires_at)
    VALUES(?,49000,'v1','Test','https://example.org/terms','https://example.org/privacy','Test','private-test-marker',unixepoch()+3600)`).bind(key).run();
  await importTransport(db,tow,{...req,paymentMethod,finalMinor:paymentMethod==='paid'?220000:229000},'direct');
  return {key,job:await one(db,'SELECT * FROM ops_jobs WHERE source_key=?','tow:'+req.id)};
}

async function separatePolicy(db){
  const tow=leadContext(buildSites(readCatalog()).get('cekici.rnxyardim.com'));
  const key=crypto.randomUUID();
  const req=await one(db,`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,price,kind,revision)
    VALUES(?,?,'05000000000','Seyhan','Çukurova',37,35,37.01,35,1800,'fixed',1) RETURNING *`,key,tow.domain);
  db.prepare(`INSERT INTO transport_orders(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,revision,method,final_minor)
    SELECT request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,1000,price,revision,'later',180000
    FROM transport_requests WHERE request_key=?`).bind(key).run();
  db.prepare("INSERT INTO transport_policy_orders(request_key,premium_minor,offer_version) VALUES(?,49000,'test')").bind(key).run();
  await importTransport(db,tow,{...req,paymentMethod:'later',finalMinor:180000},'direct');
  const job=await one(db,"SELECT * FROM ops_jobs WHERE source_key=?",'tow:'+req.id);
  const version=await hash(key);
  const publish=()=>db.prepare(`UPDATE transport_policy_orders SET terms_version=?,provider='Test kuruluşu',
    details='Örnek koşullar',terms_url='https://example.org/terms',privacy_url='https://example.org/privacy' WHERE request_key=?`).bind(version,key).run();
  const saved=()=>db.prepare('SELECT * FROM transport_policy_orders WHERE request_key=?').bind(key).first();
  const issue=()=>db.prepare('UPDATE transport_policy_orders SET owner_cipher=NULL,issued_at=unixepoch() WHERE request_key=?').bind(key).run();
  return {key,job,publish,saved,issue,payload:{id:job.id,version,ownerId:'10000000146',confirmed:true}};
}

test('Ayrı poliçe müşteri onayından sonra işlenir, taşıma ve iş ortağı hakedişini etkilemez',async t=>{
  const {env,db,admin,action,login}=await setup(t);
  env.TRANSPORT_INSURANCE_KEY=Buffer.alloc(32,7).toString('base64');
  const customer=await login('05000000000'),partner=await login('05000000001');
  const {job,payload,publish,saved,issue,key}=await separatePolicy(db);
  const mine=async()=>(await action('mine',{},customer)).jobs[0];
  assert.equal((await mine()).policyMinor,49000);
  assert.equal((await mine()).policyVersion,null);
  await action('policy-purchase',payload,customer,409);
  publish();
  assert.equal((await mine()).policyProvider,'Test kuruluşu');
  assert.equal((await mine()).policyTermsUrl,'https://example.org/terms');
  assert.deepEqual((await action('mine',{},partner)).jobs,[]);
  await action('policy-purchase',payload,partner,409);
  await action('policy-purchase',{...payload,confirmed:false},customer,422);
  await action('policy-purchase',payload,customer);
  await action('policy-purchase',payload,customer,409);
  assert.ok(saved().owner_cipher);
  const accepted=await mine(),detail=(await admin('detail',{id:job.id})).job;
  assert.ok(accepted.policyAcceptedAt&&detail.policyAcceptedAt);
  assert.equal(detail.policyDetails,undefined);
  for(const value of [payload.ownerId,saved().owner_cipher,key])assert.ok(!JSON.stringify([accepted,detail]).includes(value));
  issue();
  await action('policy-cancel',{id:job.id},customer,409);
  db.prepare('UPDATE transport_policy_orders SET collected_at=unixepoch()').run();
  db.prepare("INSERT INTO ops_partners(phone,name,service,address,status,lat,lon) VALUES('905000000001','Test','cekici','Seyhan','onay',37,35)").run();
  db.prepare("UPDATE ops_jobs SET partner=1,commission=1500,stage='bitti',collected=1").run();
  const board=await admin('board');
  assert.equal(board.totals.due,153000);
  assert.equal(board.totals.revenue,180000);
  assert.ok(board.jobs[0].policyCollectedAt&&(await mine()).policyCollectedAt);
  const team=(await action('team',{},partner)).jobs[0];
  assert.equal(team.amount,180000);assert.equal(team.insuranceMinor,0);
  assert.ok(!Object.keys(team).some(k=>k.startsWith('policy')));
});

test('Taşıma iptali bekleyen poliçeyi kapatır, teslim edilmiş poliçede inceleme notu bırakır',async t=>{
  const {env,db,admin,action,login}=await setup(t);
  env.TRANSPORT_INSURANCE_KEY=Buffer.alloc(32,7).toString('base64');
  const customer=await login('05000000000');
  const pending=await separatePolicy(db),issued=await separatePolicy(db),other=await separatePolicy(db);
  for(const p of [pending,issued,other]){
    p.publish();await action('policy-purchase',p.payload,customer);
  }
  issued.issue();
  const cancel=({job:{id,revision,amount}})=>admin('update',{id,revision,amount,stage:'iptal',notes:''});
  await cancel(pending);
  assert.ok(pending.saved().cancelled_at);assert.equal(pending.saved().owner_cipher,null);
  assert.ok(other.saved().owner_cipher);
  await action('policy-cancel',{id:other.job.id},customer);
  assert.ok(other.saved().cancelled_at);assert.equal(other.saved().owner_cipher,null);
  assert.equal((await admin('detail',{id:other.job.id})).job.stage,'yeni');
  await cancel(issued);
  assert.ok(issued.saved().issued_at);assert.equal(issued.saved().cancelled_at,null);
  assert.ok((await admin('detail',{id:issued.job.id})).log.some(e=>e.event.includes('poliçeyi')));
});

test('Yönetici iptalinde yalnız ilgili taşımanın şifreli kimliği silinir, prim korunur',async t=>{
  const {admin,db}=await setup(t);
  const later=await insuredTow(db,'later'),paid=await insuredTow(db);
  const identity=key=>one(db,'SELECT owner_cipher,premium_minor FROM transport_insurance WHERE request_key=?',key);
  const cancel=({id,revision,amount},expected)=>admin('update',{id,revision,amount,stage:'iptal',notes:''},expected);
  await cancel(paid.job,422);
  await cancel({...later.job,revision:0},409);
  assert.ok((await identity(later.key)).owner_cipher);
  await cancel(later.job,200);
  const cancelled=await identity(later.key);
  assert.equal(cancelled.owner_cipher,null);
  assert.equal(cancelled.premium_minor,49000);
  assert.ok((await identity(paid.key)).owner_cipher);
});

test('Taşıma sigortası tahsilata dahildir, hakedişe eklenmez ve panellere kimlik verisi çıkmaz',async t=>{
  const {admin,db,login,action}=await setup(t);
  const customer=await login('05000000000'),partner=await login('05000000001');
  const {key}=await insuredTow(db);
  db.prepare("INSERT INTO ops_partners(phone,name,service,address,status,lat,lon) VALUES('905000000001','Test','cekici','Seyhan','onay',37,35)").run();
  db.prepare("UPDATE ops_jobs SET stage='bitti',partner=1,commission=1500").run();
  const {jobs,totals}=await admin('board');
  assert.equal(totals.revenue,220000);
  assert.equal(totals.due,145350); // 1.710 TL transport less 15% commission
  const id=jobs[0].id;
  for(const j of [jobs[0],(await admin('detail',{id})).job,(await action('mine',{},customer)).jobs[0],(await action('team',{},partner)).jobs[0]]){
    assert.equal(j.amount,220000);
    assert.equal(j.insuranceMinor,49000);
    assert.ok(!JSON.stringify(j).includes(key));
    assert.doesNotMatch(JSON.stringify(j),/private-test-marker|owner_cipher/);
  }
  assert.equal(jobs[0].insuranceIssuedAt,null);
  db.prepare('UPDATE transport_insurance SET owner_cipher=NULL,issued_at=unixepoch()').run();
  assert.ok((await action('mine',{},customer)).jobs[0].insuranceIssuedAt>0);
  assert.equal((await admin('board')).totals.due,145350);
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
  env.AI={run:async(name,data)=>{assert.match(data.messages[1].content[0].image_url.url,/^data:image\/jpeg;base64,/);count++;return {response:'Örnek değerlendirme'};}};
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

test('Her hizmet ve iş ortaklığında takip numarası tekildir. Aynı kayıt için SMS bir kere ayrılır',async t=>{
  const {env,admin,login,call,lead,action,mail,db}=await setup(t);
  const sms=[];
  env.PAYMENTS.sendReceipt=async msg=>{sms.push(msg);return true;};
  const [a,b]=await Promise.all([lead(),lead()]);
  assert.match(a.reference,/^RNX-[1-9]\d{5}$/);
  assert.equal(a.reference,b.reference);assert.ok(a.message.includes(a.reference));
  assert.equal(sms.length,1);
  assert.deepEqual(sms[0],{kind:'request',phone:'905000000000',reference:a.reference.slice(4)});
  const contact=await (await call(host,'/iletisim/',new URLSearchParams({
    name:'Örnek',contact:'+90 500 000 00 00',message:'Lütfen beni arayın.',callback:'1'}))).json();
  assert.equal(sms[1].kind,'callback');assert.equal(sms[1].reference,contact.reference.slice(4));
  const email=await lead({contact:'0322 123 45 67',email:'sample@example.com'});
  assert.equal(sms.length,2);
  const token=await login('05000000000');
  const application={name:'Firma',site:host,address:'Seyhan',coords:[36.992,35.325],schedule:'Gündüz'};
  const team=await action('join',application,token);
  const repeat=await action('join',application,token);
  assert.ok(repeat.duplicate);assert.equal(repeat.reference,team.reference);
  assert.equal(sms.length,3);assert.equal(sms[2].reference,team.reference.slice(4));assert.equal(sms[2].kind,'partner');
  const refs=[a,contact,email,team].map(r=>r.reference);
  assert.equal(new Set(refs).size,4);
  for(const ref of refs){
    assert.match(ref,/^RNX-[1-9]\d{5}$/);
    assert.ok(mail.some(m=>m.subject.includes(ref)||m.text.includes(ref)));
  }
  assert.equal((await action('team',{},token)).partners[0].reference,team.reference);
  const board=await admin('board');assert.equal(board.partners[0].reference,team.reference);
  assert.equal(board.jobs.find(j=>j.ref===email.reference).sms_state,'no_mobile');
  assert.equal(board.jobs.find(j=>j.ref===a.reference).sms_state,'accepted');
  assert.equal((await one(db,'SELECT count(*) n FROM rnx_tracking')).n,4);
});
test('SMS sonucu belirsiz kaldığında kayıt korunur. İstek tekrarı ikinci SMS göndermez',async t=>{
  const {env,lead,admin}=await setup(t);
  let n=0;
  env.PAYMENTS.sendReceipt=async()=>{n++;throw Error('timeout');};
  const a=await lead();const b=await lead();
  assert.equal(a.reference,b.reference);assert.equal(n,1);
  const job=(await admin('board')).jobs[0];
  assert.equal(job.sms_state,'unknown');assert.equal(job.ref,a.reference);
  for(let i=0;i<5;i++)await lead({message:'Kontrol istiyorum '+i});
  assert.equal(n,5);
  assert.equal((await admin('board')).jobs[0].sms_state,'limited');
});
test('Numara çakışması yeniden çekilir. Eski takip numarasıyla doğrulama çalışır ve eski kayda SMS gitmez',async t=>{
  const {db,admin,login,action,env}=await setup(t);
  const {trackingFor,confirmReceipt}=await import('../src/tracking.js');
  const token=await login('05000000000');
  db.prepare("INSERT INTO ops_jobs(source_key,ref,site,service,region,phone) VALUES('form:old','RNX-ABCDEF123456',?,'sihhi-tesisat','Seyhan','905000000000')").bind(host).run();
  const migration=readFileSync('migrations/0008-tracking.sql','utf8').split(';').filter(x=>x.trim());
  for(let i=0;i<2;i++)for(const sql of migration)db.prepare(sql).run();
  let sent=false;
  env.PAYMENTS.sendReceipt=async()=>{sent=true;return true;};
  const job=(await admin('board')).jobs[0];
  assert.match(job.ref,/^RNX-[1-9]\d{5}$/);assert.equal(job.prior,'RNX-ABCDEF123456');
  await confirmReceipt(env,job.ref.slice(4),'05000000000','request');assert.equal(sent,false);
  await action('claim',{ref:job.prior},token);
  assert.equal((await action('mine',{},token)).jobs[0].ref,job.ref);
  const sequence=[Number(job.ref.slice(4))-100000,Number(job.ref.slice(4))===100123?456:123];
  t.mock.method(crypto,'getRandomValues',bytes=>{bytes[0]=sequence.shift();return bytes;});
  const next=await trackingFor(db,'form:new');
  assert.notEqual(next,job.ref.slice(4));assert.equal(sequence.length,0);
});

test('Taleplerim girişinde yanlış kod ve sayfa yenileme yeni SMS gerektirmez. Çıkış sonrasında kod tekrar kullanılamaz',async t=>{
  const {env,action,call,db}=await setup(t);
  const messages=[];
  env.PAYMENTS.sendCode=async m=>{messages.push(m);return true;};
  const phone='5000000000';
  const start=await action('sms',{phone});
  const correct=messages[0].code;
  assert.ok(start.ticket&&!start.ticket.includes(phone));
  const wrong=correct==='000000'?'111111':'000000';
  const data={phone,smsCode:correct,smsChallenge:start.challenge};
  const error=await action('login',{...data,smsCode:wrong},'',401);
  assert.equal(error.expired,false);
  const refresh=await action('mine',{ticket:start.ticket},'',401);
  assert.equal(refresh.pending.phone,'0'+phone);assert.equal(refresh.pending.challenge,start.challenge);
  assert.ok(refresh.pending.expiresIn>0);
  const again=await action('sms',{phone:'+90'+phone});
  assert.equal(again.challenge,start.challenge);assert.equal(again.resumed,true);
  assert.equal(messages.length,1);
  assert.equal(db.prepare('SELECT attempts FROM transport_sms').first().attempts,1);
  assert.equal((await action('mine',{ticket:'damaged'+start.ticket},'',401)).pending,null);
  const logged=await call(rootHost,'/api/merkez/login',data);
  assert.equal(logged.status,200);
  const cookie=logged.headers.get('Set-Cookie').split(';')[0];
  await action('logout',{},cookie);
  assert.equal((await action('mine',{ticket:start.ticket},'',401)).pending,null);
  await action('login',data,'',401);
});

test('Beş deneme veya süre sonrasında bekleyen giriş geri yüklenmez',async t=>{
  const {env,action,db}=await setup(t);
  let code;
  env.PAYMENTS.sendCode=async m=>{code=m.code;return true;};
  const phone='05000000000';
  const first=await action('sms',{phone});
  for(let i=0;i<5;i++){
    const r=await action('login',{phone,smsChallenge:first.challenge,smsCode:code==='000000'?'111111':'000000'},'',401);
    assert.equal(r.expired,i===4);
  }
  assert.equal((await action('team',{ticket:first.ticket},'',401)).pending,null);
  assert.ok((await action('sms',{phone},'',429)).retryAfter>0);
  db.prepare('UPDATE transport_sms SET created=created-61').run();
  const second=await action('sms',{phone});
  db.prepare('UPDATE transport_sms SET created=created-301').run();
  assert.equal((await action('mine',{ticket:second.ticket},'',401)).pending,null);
  await action('login',{phone,smsChallenge:second.challenge,smsCode:code},'',401);
});

test('Eski taşıma kayıtları yalnız doğrulanan numarada tarih ve takip numarasıyla, tek kez görünür',async t=>{
  const {login,action,db}=await setup(t);
  const token=await login('05000000000');
  for(const [i,phone] of ['5000000000','+90 (500) 000 00 00','05000000001'].entries()){
    db.prepare("INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,kind,revision) VALUES(?,'cekici.rainix.top',?,'Alış','Bırakış',37,35,37,35,'long',1)").bind(String(i),phone).run();
    db.prepare("INSERT INTO rnx_tracking(subject,code,sms_state) VALUES(?,?,'legacy')").bind('tow:'+(i+1),String(134562+i)).run();
  }
  const initial=await action('mine',{},token);
  assert.deepEqual(initial.past.map(x=>x.ref),['RNX-134563','RNX-134562']);
  assert.deepEqual(Object.keys(initial.past[0]).sort(),['created','ref']);
  db.prepare("INSERT INTO ops_jobs(source_key,ref,site,service,region,phone,verified,stage) VALUES('tow:1','134562',?,'cekici','Adana','905000000000',1,'arsiv')").bind(host).run();
  assert.equal((await action('mine',{},token)).past.length,2);
  db.prepare("UPDATE ops_jobs SET stage='yeni'").run();
  const live=await action('mine',{},token);
  assert.equal(live.jobs.length,1);assert.equal(live.past.length,1);
});

test('İzinli açıklama yanıtı kaydedildikten sonra bir SMS çıkar. Sohbet talep sahibiyle sınırlıdır',async t=>{
  const {env,db,lead,action,login,admin,call}=await setup(t);
  const sms=[],inputs=[];
  env.PAYMENTS.sendReceipt=async data=>{
    if(data.kind==='assistant'){
      const turn=await one(db,"SELECT answer FROM ops_ai_turns WHERE state='ready' ORDER BY id DESC LIMIT 1");
      sms.push({...data,saved:!!turn?.answer});
    }
    return true;
  };
  env.AI={run:async(name,input)=>{
    inputs.push(input);
    return {response:{answer:'Yanıt '+inputs.length,technical:'Teknik gözlem',operator:'Yönetici önerisi'}};
  }};
  const mobile='05000000000',customer=await login(mobile),other=await login('05000000001');
  const a=await lead({ai:'2',message:'Su kaçağı oldu, 0500 000 00 00'});
  await lead({ai:'2',message:'Su kaçağı oldu, 0500 000 00 00'});
  assert.deepEqual(sms,[{kind:'assistant',reference:a.reference.slice(4),phone:'905000000000',saved:true}]);
  assert.equal(inputs.length,1);assert.doesNotMatch(JSON.stringify(inputs),/0500|Seyhan|Kat 3|Deneme/);
  await action('conversation',{id:1},customer,404);
  await action('claim',{ref:a.reference},customer);
  assert.equal((await action('mine',{},customer)).jobs[0].aiState,'ready');
  await action('conversation',{id:1},other,404);
  await action('conversation',{id:1},'',401);
  const initial=await action('conversation',{id:1},customer);
  assert.doesNotMatch(JSON.stringify(initial),/Teknik gözlem|Yönetici|phone|operator/);
  assert.equal(initial.turns[0].answer,'Yanıt 1');
  assert.equal((await admin('detail',{id:1})).assistant[0].operator,'Yönetici önerisi');
  const photo=btoa('\xff\xd8\xff'+'a'.repeat(15)+'\xff\xd9');
  const msg={id:1,consent:true,client:'a'.repeat(32),after:initial.turns[0].id,message:'Evet, yalnız akşamları.',photo};
  await action('ask',msg,other,404);
  await action('ask',{...msg,consent:false},customer,403);
  await action('ask',{...msg,photo:[photo,photo]},customer,422);
  await action('ask',{...msg,photo:'nonjpeg'},customer,422);
  await action('ask',{...msg,photos:[photo]},customer,422);
  const result=await action('ask',msg,customer);
  assert.equal(result.turns.length,2);assert.equal(result.turns[1].hasPhoto,1);
  assert.equal(result.turns[1].answer,'Yanıt 2');
  assert.match(JSON.stringify(inputs[1]),/Yanıt 1/);assert.match(JSON.stringify(inputs[1]),/image_url/);
  await action('ask',msg,customer);
  await action('ask',{...msg,client:'b'.repeat(32)},customer,409);
  assert.equal(inputs.length,2);assert.equal(sms.length,2);
  const path='/api/merkez/chat-photo?turn='+result.turns[1].id;
  assert.equal((await call(rootHost,path,null,other)).status,404);
  assert.equal((await call(rootHost,path)).status,401);
  const own=await call(rootHost,path,null,customer);
  assert.equal(own.status,200);assert.match(own.headers.get('Cache-Control'),/no-store/);
  assert.equal(Buffer.from(await own.arrayBuffer()).toString('base64'),photo);
  db.prepare('UPDATE ops_ai_photos SET created=unixepoch()-2592001').run();
  assert.equal((await call(rootHost,path,null,customer)).status,404);
  db.prepare("INSERT INTO ops_partners(id,phone,name,service,status,address,lat,lon) VALUES(7,'905000000001','Ekip','sihhi-tesisat','onay','Adana',37,35)").run();
  db.prepare("UPDATE ops_jobs SET partner=7,stage='teklif'").run();
  assert.equal((await action('team',{},other)).jobs[0].technical,null);
  db.prepare("UPDATE ops_jobs SET stage='kabul'").run();
  const active=await action('team',{},other);
  assert.equal(active.jobs[0].technical,'Teknik gözlem');
  assert.doesNotMatch(JSON.stringify(active),/Yönetici önerisi|Yanıt 2|akşamları/);
  db.prepare("UPDATE ops_jobs SET stage='bitti'").run();
  assert.equal((await action('team',{},other)).jobs[0].technical,null);
  assert.doesNotMatch(await (await call(host,'/api/merkez/reviews')).text(),/Yanıt 2|Teknik gözlem/);
});

test('Fotoğraf yüklemesi beklenir, başarısız analize SMS gönderilmez, yeniden deneme ve bildirim tekildir',async t=>{
  const {env,db,lead,call,action,login}=await setup(t);
  const out=[],work=[];
  const owner=await login('05000000000');
  env.PAYMENTS.sendReceipt=async m=>{if(m.kind==='assistant'){out.push(m);throw Error('timeout');}return true;};
  let calls=0;
  env.AI={run:async(name,p)=>{
    calls++;
    if(calls===1)throw Error('temporarily unavailable');
    assert.ok(p.messages[1].content[0].image_url.url.startsWith('data:image/jpeg;base64,'));
    return {response:JSON.stringify({answer:'Fotoğraf geldi',technical:'Kontrol',operator:'Soru'})};
  }};
  const key='ab'.repeat(16);
  const first=await lead({upload:key,ai:'2',aiPhoto:'1'});
  await action('claim',{ref:first.reference},owner);
  assert.equal(calls,0);assert.equal((await action('conversation',{id:1},owner)).turns[0].state,'upload');
  const bytes=new Uint8Array(32);bytes.set([255,216,255]);bytes.set([255,217],30);
  assert.equal((await call(host,'/api/merkez/upload',bytes,'',{'x-rnx-upload':key})).status,200);
  const failed=(await action('conversation',{id:1},owner)).turns[0];
  assert.equal(failed.state,'failed');assert.equal(out.length,0);
  env.waitForReceipt=p=>work.push(p);
  const again={id:1,turn:failed.id,consent:true};
  await action('retry-ai',again,owner);await Promise.all(work);
  await action('retry-ai',again,owner,409);
  assert.equal(out.length,1);assert.equal(calls,2);
  assert.equal((await one(db,'SELECT sms FROM ops_ai_turns')).sms,'unknown');
  assert.equal((await action('conversation',{id:1},owner)).turns[0].answer,'Fotoğraf geldi');
});

test('Eski izinler otomatik sohbet başlatmaz. Müşteri onayıyla iki eşzamanlı gönderim bir yanıta dönüşür',async t=>{
  const {env,login,action,call,lead,db}=await setup(t);
  const owner=await login('05000000000'),ref=(await lead()).reference;
  await action('claim',{ref},owner);
  let n=0;
  const work=[];
  env.waitForReceipt=p=>work.push(p);
  env.AI={run:async()=>{n++;return {response:'Merhaba'};}};
  db.prepare("UPDATE ops_jobs SET ai_consent=1,summary='Eski not'").run();
  assert.deepEqual((await action('conversation',{id:1},owner)).turns,[]);
  const send={id:1,consent:true,client:'b'.repeat(32),after:0,message:'Ne hazırlamalıyım?'};
  // Either request may win the same usage reservation.
  const r=await Promise.all(['b','c'].map(x=>call(rootHost,'/api/merkez/ask',{...send,client:x.repeat(32)},owner)));
  assert.deepEqual(r.map(response=>response.status).sort(),[200,409]);
  await Promise.all(work);
  assert.equal(n,1);assert.equal(r.length,2);
  assert.equal((await action('conversation',{id:1},owner)).turns.length,1);
  db.prepare("INSERT INTO ops_usage VALUES(date('now'),'vision',10)").run();
  const photo=btoa('\xff\xd8\xff'+'x'.repeat(14)+'\xff\xd9');
  await action('ask',{...send,after:1,photo,client:'d'.repeat(32)},owner);
  await Promise.all(work);
  assert.equal((await action('conversation',{id:1},owner)).turns[1].state,'limited');
  assert.equal(n,1);
});

test('RNX- ve tam altı rakam her panelde aynıdır. Öneksiz ve küçük harfli takip de çalışır',async t=>{
  const {lead,login,action,admin,db,mail}=await setup(t);
  const customer=await login('05000000000');
  for(const kind of ['digits','full','lower']){
    const {reference,message}=await lead({message:'Sızıntı bildirimi '+kind});
    assert.match(reference,/^RNX-[1-9]\d{5}$/);
    assert.ok(message.endsWith('Takip no: '+reference));
    assert.ok(mail.at(-1).text.includes('Takip no: '+reference));
    const {id,ref}=await one(db,'SELECT id,ref FROM ops_jobs ORDER BY id DESC LIMIT 1');
    assert.equal(reference,'RNX-'+ref);
    assert.equal((await admin('detail',{id})).job.ref,reference);
    await action('claim',{ref:reference+'0'},customer,422);
    await action('claim',{ref:kind==='digits'?ref:kind==='lower'?reference.toLowerCase():reference},customer);
    assert.equal((await action('mine',{},customer)).jobs[0].ref,reference);
  }
});

function feeData(totalMinor){
  return {
    serviceKey:crypto.randomUUID(),paymentId:crypto.randomUUID().replaceAll('-',''),totalMinor,
    name:'Deneme',contact:'05000000000',message:'Musluk sızdırıyor',email:'deneme@example.org',
    verified:true,serviceFeeMinor:100000,quantity:1,slot:'',urgent:false,callback:false,consent:false,promo:'',channel:'google'
  };
}

test('Servis ücreti aynı talep için bir kez muhasebeleşir ve hakediş tam tahsilatı bekler',async t=>{
  const {admin,action,login,env,db}=await setup(t);
  const customer=await login('05000000000'),team=await login('05000000001');
  env.RNX_SERVICE_FEE='1';
  const paid=feeData(180000);
  const status={paymentId:paid.paymentId,paidMinor:100000,refundedMinor:0,refundPendingMinor:0};
  env.PAYMENTS.feeStatus=async input=>{
    assert.deepEqual(input,{key:paid.serviceKey,origin:'https://'+host});return status;
  };
  await admin('rate',{site:host,base:220000,unit:0,commission:1500,unitName:'Adet',auto:false});
  for(const invalid of [{serviceFeeMinor:1},{serviceKey:null},{totalMinor:95000},{verified:false}]){
    await assert.rejects(saveInquiry(env,site,{...paid,...invalid}),{publicStatus:409});
  }
  const [oneJob,two]=await Promise.all([saveInquiry(env,site,paid),saveInquiry(env,site,paid)]);
  const {id}=oneJob;
  assert.equal(id,two.id);assert.equal(oneJob.source_key,'service:'+paid.serviceKey);
  assert.equal(oneJob.amount,180000);assert.equal(oneJob.collected,0);
  await assert.rejects(saveInquiry(env,site,{...paid,contact:'05000000001'}),{publicStatus:409});
  await assert.rejects(saveInquiry(env,site,{...paid,serviceKey:crypto.randomUUID()}),/UNIQUE/);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_jobs')).n,1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_service_fees')).n,1);
  db.prepare("INSERT INTO ops_partners(phone,name,service,address,status,lat,lon) VALUES('905000000001','Test','sihhi-tesisat','Seyhan','onay',37,35)").run();
  db.prepare("UPDATE ops_jobs SET partner=1,stage='kabul'").run();
  const detail=(await admin('detail',{id})).job;
  assert.equal(detail.email,paid.email);assert.equal(detail.feePaymentId,paid.paymentId);
  const board=await admin('board');
  assert.equal(board.totals.revenue,100000);
  const mine=(await action('mine',{},customer)).jobs[0],assigned=(await action('team',{},team)).jobs[0];
  for(const j of [detail,mine,assigned,board.jobs[0]]){
    assert.equal(j.serviceFeeMinor,100000);assert.equal(j.remainingMinor,80000);
  }
  assert.ok(![paid.serviceKey,paid.paymentId,paid.email].some(v=>JSON.stringify([mine,assigned]).includes(v)));
  const update={id,notes:'',stage:'bitti',revision:1,amount:180000};
  await admin('update',{...update,amount:999999},422);
  await admin('update',update);
  assert.equal((await admin('board')).totals.due,0);
  await admin('update',{...update,revision:2,settled:true},422);
  await admin('update',{...update,revision:2,collected:true});
  const settled=await admin('board');
  assert.equal(settled.totals.revenue,180000);
  assert.equal(settled.totals.due,153000);
  assert.equal(settled.jobs[0].remainingMinor,0);
  await admin('update',{...update,revision:3,settled:true});
  assert.equal((await admin('board')).totals.due,0);
});

test('Asgari bedel tarifeye, indirimlere ve satış raporlarına yansır',async t=>{
  const {admin,call,env}=await setup(t);
  env.RNX_SERVICE_FEE='1';
  await admin('rate',{site:host,base:35000,unit:0,commission:1000,unitName:'Adet',auto:false});
  assert.equal((await (await call(host,'/api/merkez/rate',{quantity:1})).json()).amount,100000);
  const first=feeData(100000),j=await saveInquiry(env,site,first);
  assert.equal(j.collected,1);
  assert.equal((await admin('detail',{id:j.id})).job.remainingMinor,0);
  const month=new Date((j.created+10800)*1000).toISOString().slice(0,7);
  const sales=async()=>(await admin('reports',{month})).ads[0];
  assert.deepEqual(await sales(),{channel:'google',leads:1,sales:1,revenue:100000});
  env.PAYMENTS.feeStatus=async()=>({paymentId:first.paymentId,paidMinor:100000,refundedMinor:100000,refundPendingMinor:0});
  await admin('update',{id:j.id,stage:'iptal',amount:100000,revision:1,notes:''});
  assert.deepEqual(await sales(),{channel:'google',leads:1,sales:0,revenue:0});
  await admin('promo',{kind:'first',code:'TEST',enabled:true,percent:20});
  const {id}=await saveInquiry(env,site,{...feeData(null),promo:'TEST'});
  const update={id,stage:'plan',revision:1,notes:'',apply:true};
  await admin('update',{...update,amount:110000},422);
  await admin('update',{...update,amount:125000});
  const job=(await admin('detail',{id})).job;
  assert.equal(job.collected,1);assert.equal(job.discount,25000);assert.equal(job.remainingMinor,0);
  assert.deepEqual(await sales(),{channel:'google',leads:2,sales:1,revenue:100000});
});

test('Bedeli bilinmeyen talep, doğrulanmış iade ve ödeme eşleşmesi',async t=>{
  const {admin,db,env,action,login}=await setup(t);
  const customer=await login('05000000000');
  const paid=feeData(null),{id}=await saveInquiry(env,site,paid);
  const mine=async()=>(await action('mine',{},customer)).jobs[0];
  assert.equal((await mine()).remainingMinor,null);
  assert.equal((await admin('board')).totals.revenue,100000);
  const quote={id,notes:'',stage:'arandi',revision:1,amount:125000};
  await admin('update',{...quote,amount:99999},422);
  await admin('update',{...quote,stage:'bitti',amount:null},422);
  await admin('update',quote);
  await admin('update',{...quote,revision:2,amount:140000},422);
  assert.equal((await mine()).remainingMinor,25000);
  const cancel={...quote,revision:2,stage:'iptal',refundedMinor:100000};
  await admin('update',cancel,503);
  const status={paymentId:'e'.repeat(32),paidMinor:100000,refundedMinor:100000,refundPendingMinor:0};
  env.PAYMENTS.feeStatus=async()=>status;
  await admin('update',cancel,409);
  Object.assign(status,{paymentId:paid.paymentId,refundedMinor:0,refundPendingMinor:100000});
  await admin('update',cancel,409);
  assert.equal((await mine()).feePendingMinor,100000);
  Object.assign(status,{refundedMinor:30000,refundPendingMinor:0});
  db.prepare('UPDATE ops_service_fees SET checked=NULL').run();
  await syncServiceRefunds(env);
  assert.equal((await admin('board')).totals.revenue,70000);
  assert.equal((await mine()).remainingMinor,null);
  await admin('update',{...cancel,stage:'bitti',collected:true},409);
  await admin('update',cancel,409);
  status.refundedMinor=100000;
  await admin('check-fee',{id});
  await admin('update',cancel);
  assert.equal((await mine()).stage,'iptal');
  assert.equal((await admin('board')).totals.revenue,0);
  await admin('update',{...quote,revision:3},422);
});

test('Taşıma kaydı yarım kalan bildirimden kurtarılır ve servis ücreti tahsilata bir kez yansır',async t=>{
  const {admin,db,env}=await setup(t);
  const {serviceKey:key,paymentId}=feeData(180000);
  const req=await one(db,`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,price,kind,revision)
    VALUES(?,?,'05000000000','A','B',37,35,37.01,35,1800,'fixed',1) RETURNING *`,key,host);
  db.prepare(`INSERT INTO transport_orders(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,metres,price,revision,method,final_minor)
    SELECT request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,1000,price,revision,NULL,NULL
    FROM transport_requests WHERE request_key=?`).bind(key).run();
  db.prepare("INSERT INTO transport_fee_orders(request_key,kind,price,fee_minor,payment_id) VALUES(?,'fixed',1800,100000,?)").bind(key,paymentId).run();
  assert.equal((await admin('board')).jobs.length,0);
  db.prepare("UPDATE transport_orders SET method='paid',final_minor=180000").run();
  const first=await admin('board');
  assert.equal(first.jobs[0].stage,'yeni');assert.equal(first.jobs[0].remainingMinor,80000);
  await importTransport(db,site,{...req,serviceFeeMinor:100000,paymentMethod:'paid',finalMinor:180000,paymentId},'google');
  assert.equal((await admin('board')).totals.revenue,100000);
  env.PAYMENTS.feeStatus=async input=>{
    assert.deepEqual(input,{origin:'https://'+host,key});
    return {paymentId,paidMinor:100000,refundedMinor:100000,refundPendingMinor:0};
  };
  await admin('update',{id:first.jobs[0].id,revision:1,amount:180000,notes:'',stage:'iptal'});
  assert.equal((await admin('board')).totals.revenue,0);
});

test('Kart yönetimi yalnızca SMS oturumundaki telefonla çalışır, sağlayıcı bilgileri istemciye gitmez',async t=>{
  const {env,login,action}=await setup(t);
  const id='a'.repeat(32),phone='905000000000',card={id,brand:'Visa',last4:'1234'},calls=[];
  env.PAYMENTS.wallet=async input=>{
    calls.push(input);
    return input.action==='delete'?{enabled:true,cards:[],deleted:true}:{enabled:true,cards:[{...card,privateToken:'secret'}]};
  };
  await action('cards',{},'',401);
  const cookie=await login('05000000000');
  const forged={phone:'905111111111',tenant:'elsewhere'};
  const list=await action('cards',forged,cookie);
  assert.deepEqual(list.cards,[card]);
  await action('remove-card',{cardId:id},cookie,422);
  const result=await action('remove-card',{...forged,cardId:id,confirm:true},cookie);
  assert.equal(result.deleted,true);
  assert.deepEqual(calls,[{action:'list',phone,tenant:'rnxyardim'},{action:'delete',phone,tenant:'rnxyardim',cardId:id}]);
});

test('RNX kart kasasına yalnızca SMS oturumunun sahibi erişir ve her işlem için sadece gerekli alanlar taşınır',async t=>{
  const {env,login,call,action}=await setup(t);
  const calls=[],id='e'.repeat(32),ticket='sc_'+'f'.repeat(64);
  const customer={tenant:'rnxyardim',phone:'905000000000'};
  const cookie=await login('05000000000'),card={id,last4:'0012'};
  env.PAYMENTS.savedCards=async data=>{
    calls.push(data);
    return {enabled:true,canSave:true,cards:[{...card,privateToken:'secret'}],ticket,deleted:true,internal:'secret'};
  };
  env.PAYMENTS.wallet=async()=>({enabled:true,cards:[{id:'b'.repeat(32),brand:'Visa',last4:'4321'}]});
  const forged={tenant:'wrong',phone:'905111111111',action:'delete',target:'https://example.invalid',cardId:id,confirm:true};
  for(const name of ['cards','start-saved-card','remove-saved-card']){
    const path='/api/merkez/'+name;
    await action(name,forged,'',401);
    assert.equal((await call(rootHost,path,forged,cookie,{Origin:'https://'+host})).status,403);
    assert.equal((await call(rootHost,path,undefined,cookie)).status,404);
    assert.equal((await call(host,path,forged,cookie)).status,404);
  }
  for(const invalid of [{cardId:id},{cardId:id,confirm:'true'},{cardId:'other',confirm:true}])
    await action('remove-saved-card',invalid,cookie,422);
  assert.deepEqual(calls,[]);
  const listed=await action('cards',forged,cookie);
  assert.deepEqual(listed.saved,{canSave:true,cards:[card]});
  assert.equal(listed.cards[0].brand,'Visa');
  assert.doesNotMatch(JSON.stringify(listed),/secret|sc_|phone/);
  const result=await call(rootHost,'/api/merkez/start-saved-card',forged,cookie);
  assert.match(result.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await result.json(),{ticket});
  assert.deepEqual(await action('remove-saved-card',forged,cookie),{deleted:true});
  assert.deepEqual(calls,[{...customer,action:'list'},{...customer,action:'start'},{...customer,action:'delete',cardId:id}]);
  env.LEAD_LIMIT={limit:async()=>({success:false})};
  for(const key of ['start-saved-card','remove-saved-card'])await action(key,forged,cookie,429);
  assert.equal(calls.length,3);
});

test('İki kart kaydı birbirinden bağımsız çalışır, kapalı kasa gizlenir ve hatalı bilet dışarı çıkmaz',async t=>{
  const {env,login,action}=await setup(t);
  const cookie=await login('05000000000'),id='b'.repeat(32),ticket='sc_'+'c'.repeat(64);
  const list=()=>action('cards',{},cookie);
  env.PAYMENTS.wallet=async()=>({enabled:true,cards:[],canSave:true,enrollment:'checking'});
  const original=await list();
  const report={enabled:true,canSave:true,cards:[],ticket};
  const failure=async()=>{throw Error('private provider message');};
  for(const service of [failure,async()=>({...report,enabled:false}),async()=>({...report,canSave:false}),
    async()=>({...report,cards:[{id,last4:'invalid'}]})]){
    env.PAYMENTS.savedCards=service;
    assert.deepEqual(await list(),original);
  }
  for(const service of [failure,async()=>({...report,enabled:false}),async()=>({...report,canSave:false}),
    async()=>({...report,ticket:'sc_bad'}),async()=>({...report,ticket:ticket+'1'})]){
    env.PAYMENTS.savedCards=service;
    const rejected=await action('start-saved-card',{},cookie,503);
    assert.doesNotMatch(JSON.stringify(rejected),/private|sc_|ticket/);
  }
  const card={id,last4:'2000'};
  env.PAYMENTS.savedCards=async data=>({...report,canSave:false,cards:[card],deleted:data.action==='delete'});
  for(const legacy of [undefined,failure,async()=>({enabled:false})]){
    env.PAYMENTS.wallet=legacy;
    const mixed=await list();
    assert.equal(mixed.legacyUnavailable,true);
    assert.deepEqual(mixed.saved,{canSave:false,cards:[card]});
  }
  assert.deepEqual(await action('remove-saved-card',{cardId:id,confirm:true},cookie),{deleted:true});
});
