import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../src/ops-data.js';
import {operations} from '../src/operations.js';
import {transportApi} from '../src/transport.js';
import {customerPolicy} from '../src/transport-policy.js';
import {eraseExpired} from '../src/transport-insurance.js';
import {transportAdmin} from '../src/transport-admin.js';
import {localTransportEnv} from '../src/transport-local.js';

const site={domain:'cekici.rnxyardim.com',serviceId:'cekici',serviceName:'Çekici',regionName:'Adana',quoteFields:[]};
const origin='https://'+site.domain,phone='05000000000',normalized='905000000000',other='905000000001';
const route={from:[36.9914,35.3213],to:[37.0294,35.2542]};
const credentials={Authorization:'Basic '+btoa('admin:test-only'),Origin:origin};
const terms={provider:'Test acentesi',details:'Yalnız yerel deneme için örnek taşıma sigortası şartları.',
  termsUrl:'https://example.invalid/terms',privacyUrl:'https://example.invalid/privacy'};
const syntheticId='10000000146';
const privateData=value=>assert.ok(!JSON.stringify(value).includes(syntheticId),'Kimlik numarası açığa çıktı');

async function fixture(guaranteed=false){
  let code;
  const orders=[],receipts=[];
  const env=localTransportEnv({
    ...(guaranteed?{RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1'}:{}),
    TRANSPORT_SMS_SECRET:'test-only-'.repeat(4),METRICS_ADMIN_SHA256:await hash('test-only'),
    TRANSPORT_INSURANCE_KEY:Buffer.alloc(32,8).toString('base64'),
    TRANSPORT_INSURANCE_CONFIG:JSON.stringify({mode:'on_delivery',enabled:true,services:['cekici']}),
    PAYMENTS:{
      sendCode:async data=>{code=data.code;return true;},
      sendReceipt:async data=>{receipts.push(data);return true;},
      order:async input=>{
        orders.push(input);
        if(guaranteed&&input.action==='card')return {state:'paid',paymentId:'a'.repeat(32),paidMinor:100000};
        return {state:({card:'paid',later:'later',cancel:'cancelled',status:'selecting'})[input.action]};
      }
    }
  },true);
  const db=env.METRICS_DB;
  async function api(action,body,status=200){
    const req=new Request(origin+'/api/tasima/'+action,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const r=await transportApi(req,site,env);
    const data=await r.json();
    assert.equal(r.status,status,action+' '+(data.message||''));
    privateData(data);
    return data;
  }
  const key=crypto.randomUUID(),q=await api('fiyat',route);
  assert.equal(q.insurance,undefined);
  assert.equal(q.policyOrder?.premiumMinor,49000);
  const draft={...route,price:q.price,revision:q.revision,key,phone,pickup:'Alış',dropoff:'Bırakış',policyOrder:{version:q.policyOrder.version}};
  if(guaranteed)Object.assign(draft,{serviceFeeMinor:q.serviceFeeMinor,serviceMode:'guaranteed',kind:q.kind});
  async function select(payload=draft){
    const {challenge}=await api('sms',{phone,purpose:'odeme'});
    return api('odeme',{...payload,smsChallenge:challenge,smsCode:code});
  }
  const row=()=>db.prepare('SELECT * FROM transport_policy_orders WHERE request_key=?').bind(key).first();
  const job=()=>db.prepare('SELECT * FROM ops_jobs').first();
  return {env,db,api,key,draft,select,row,job,orders,receipts};
}

async function submitted(guaranteed=false){
  const f=await fixture(guaranteed);
  await f.select();
  const {reference}=await f.api(guaranteed?'kart':'sonra',{key:f.key});
  const admin=(policyAction,fields={},headers=credentials)=>transportAdmin(new Request(origin+'/admin/tasima/',{
    method:'POST',headers,body:new URLSearchParams({policyRef:reference,policyAction,...fields})
  }),f.env);
  const id=f.job().id;
  const purchase=(change={},owner=normalized)=>customerPolicy(f.env,owner,'policy-purchase',{
    id,version:f.row().terms_version,confirmed:true,ownerId:syntheticId,...change});
  const cancel=(owner=normalized)=>customerPolicy(f.env,owner,'policy-cancel',{id});
  return {...f,admin,purchase,cancel};
}

test('Teslimde sigorta yalnız uygun teklife eklenir, ilk adımda kimlik veya eski sürüm kabul edilmez',async()=>{
  const {env,api,draft,row}=await fixture();
  assert.equal((await api('fiyat',{...route,to:[36.812,34.641]})).policyOrder,undefined);
  await api('odeme',{...draft,policyOrder:{version:'eski'}},409);
  await api('odeme',{...draft,policyOrder:{...draft.policyOrder,ownerId:syntheticId}},422);
  await api('odeme',{...draft,policyOrder:{...draft.policyOrder,premiumMinor:1}},422);
  await api('odeme',draft,401);
  assert.ok(!row());
  env.TRANSPORT_INSURANCE_KEY='';
  assert.equal((await api('fiyat',route)).policyOrder,undefined);
});

test('Sigorta seçmeden ilerleyen siparişe sonradan tekrar isteğiyle prim eklenemez',async()=>{
  const {api,key,draft,select,row}=await fixture();
  const started=await select({...draft,policyOrder:undefined});
  assert.equal(started.summary.policyOrderMinor,undefined);
  await api('odeme',draft,409);
  const result=await api('kart',{key});
  assert.equal(result.finalMinor,171000);
  assert.equal(result.summary.policyOrderMinor,undefined);
  assert.ok(!row());
});

test('Teslimde sigorta kart, hizmet sonu ve hakediş tutarlarına eklenmez, tekrarlar tek sipariş oluşturur',async()=>{
  for(const [action,total] of [['kart',171000],['sonra',180000]]){
    const {api,key,draft,select,row,job,orders,receipts,db}=await fixture();
    assert.equal((await select()).summary.policyOrderMinor,49000);
    assert.equal((await api('odeme',draft)).summary.policyOrderMinor,49000);
    await api('odeme',{...draft,policyOrder:undefined},409);
    assert.equal(row().owner_cipher,null);
    assert.equal(row().terms_version,null);
    assert.equal(row().premium_minor,49000);
    const final=await api(action,{key});
    assert.equal(final.finalMinor,total);
    assert.equal(final.summary.policyOrderMinor,49000);
    assert.equal((await api('durum',{key})).reference,final.reference);
    assert.equal((await api(action,{key})).reference,final.reference);
    assert.equal(job().amount,total);
    assert.equal(receipts.length,1);
    assert.ok(orders.every(item=>item.cardMinor===171000));
    assert.equal(db.prepare('SELECT count(*) n FROM transport_policy_orders').first().n,1);
    assert.equal(db.prepare('SELECT count(*) n FROM transport_insurance').first().n,0);
    privateData([orders,receipts,job()]);
  }
});

test('Düzenlenen ve iptal edilen güzergâhtan geçerli bir sigorta siparişi kalmaz',async()=>{
  for(const action of ['duzenle','iptal']){
    const {api,key,select,row,job,orders,receipts}=await fixture();
    await select();
    const result=await api(action,{key});
    assert.equal(result.state,'cancelled');
    if(action==='duzenle')assert.ok(result.replacementKey);
    assert.ok(!row()||row().cancelled_at);
    assert.equal(orders.at(-1).action,'cancel');
    assert.ok(!job());
    assert.equal(receipts.length,0);
  }
});

test('Sigortayı yalnız doğrulanmış müşteri güncel koşullarla alır, teslim ve tahsilat ayrı kaydedilir',async()=>{
  const {admin,purchase,cancel,row,job,orders,receipts}=await submitted();
  const yes={confirmed:'yes'};
  await assert.rejects(purchase({version:'a'.repeat(64)}));
  assert.equal((await admin('offer',terms,{})).status,401);
  assert.equal((await admin('offer',terms,{...credentials,Origin:'https://example.invalid'})).status,403);
  assert.equal((await admin('offer',terms)).status,303);
  assert.match(row().terms_version,/^[a-f0-9]{64}$/);
  await assert.rejects(purchase({confirmed:false}));
  await assert.rejects(purchase({version:'a'.repeat(64)}));
  await assert.rejects(purchase({ownerId:'10000000147'}));
  await assert.rejects(purchase({},other));
  assert.equal(row().owner_cipher,null);
  assert.equal((await purchase()).ok,true);
  assert.ok(row().accepted_at&&row().owner_cipher);
  await assert.rejects(purchase());
  privateData([row(),job(),orders,receipts,await (await admin('view')).text()]);
  const response=await admin('reveal');
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.ok((await response.text()).includes(syntheticId));
  assert.ok(row().viewed_at);
  assert.ok((await admin('collected',yes)).status>=400);
  assert.ok((await admin('issued')).status>=400);
  assert.equal((await admin('issued',yes)).status,303);
  assert.equal(row().owner_cipher,null);
  assert.ok(row().issued_at);
  assert.equal(row().collected_at,null);
  await assert.rejects(cancel());
  assert.ok((await admin('collected')).status>=400);
  assert.equal((await admin('collected',yes)).status,303);
  assert.ok(row().collected_at);
  privateData(await (await admin('reveal')).text());
  assert.equal(job().amount,180000);
  assert.equal(job().collected,0);
});

test('Teslimden önce müşteri sigortayı iptal edebilir, kimlik silinir, taşıma devam eder',async()=>{
  const {admin,purchase,cancel,row,job}=await submitted();
  assert.equal((await admin('offer',terms)).status,303);
  await purchase();
  await assert.rejects(cancel(other));
  assert.ok(row().owner_cipher);
  assert.equal((await cancel()).ok,true);
  assert.ok(row().cancelled_at);
  assert.equal(row().owner_cipher,null);
  await assert.rejects(purchase());
  privateData(await (await admin('reveal')).text());
  assert.notEqual(job().stage,'iptal');
  assert.equal(job().amount,180000);
});

test('Teslimde sigorta için de süre dolunca numara gösterilmez, temizleme yalnız şifreli kimliği siler',async()=>{
  const {db,admin,purchase,row}=await submitted();
  assert.equal((await admin('offer',terms)).status,303);
  await purchase();
  db.prepare('UPDATE transport_policy_orders SET expires_at=unixepoch()-1').run();
  privateData(await (await admin('reveal')).text());
  await eraseExpired(db);
  assert.equal(row().owner_cipher,null);
  assert.ok(row().accepted_at);
  assert.equal(row().premium_minor,49000);
});

test('Garantili hizmette sigorta toplamı günceller, kart ve taşıma hakedişi değişmez',async t=>{
  const mail=[];
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
    mail.push(JSON.parse(init.body).text);
    return Response.json({id:'local'});
  });
  const {env,db,api,select,key,orders,job}=await fixture(true);
  env.LEAD_TO_EMAIL='test@example.invalid';
  env.RESEND_API_KEY='local';
  const start=await select();
  assert.equal(start.summary.grandTotalMinor,229000);
  assert.equal(start.summary.grandRemainingMinor,129000);
  assert.equal(start.summary.serviceFeeMinor,100000);
  assert.equal(start.summary.remainingMinor,80000);
  assert.equal(start.summary.policyOrderMinor,49000);
  const total=db.prepare('SELECT base_minor,total_minor FROM transport_request_choices').first();
  assert.equal(total.base_minor,180000);
  assert.equal(total.total_minor,229000);
  assert.equal((await api('durum',{key})).summary.grandTotalMinor,229000);
  const receipt=await api('kart',{key});
  assert.equal(receipt.paidMinor,100000);
  assert.equal(receipt.finalMinor,180000);
  assert.equal(receipt.summary.grandTotalMinor,229000);
  assert.equal(receipt.summary.grandRemainingMinor,129000);
  assert.ok(orders.every(o=>o.cardMinor===100000&&o.totalMinor===229000&&o.serviceFee===true));
  assert.equal(job().amount,180000);
  assert.equal(job().collected,0);
  assert.deepEqual(await api('durum',{key}),receipt);
  assert.equal(mail.length,1);
  assert.match(mail[0],/Sigorta dahil toplam: 2\.290 TL/);
  assert.match(mail[0],/Toplam kalan: 1\.290 TL/);
  assert.match(mail[0],/Taşıma için hizmet sonunda kalan: 800 TL/);
});

test('Garantili hizmette ayrı sigorta tahsilatı ve taşıma tahsilatı bakiyeden yalnız birer kez düşer',async()=>{
  const {env,db,key,api,admin,purchase}=await submitted(true);
  const token='a'.repeat(64);
  db.prepare('INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+900)').bind(await hash(token),normalized,token).run();
  const jobs=async isAdmin=>{
    const host=isAdmin?'https://admin.rnxyardim.com':'https://rnxyardim.com';
    const headers={Origin:host,'Content-Type':'application/json',...(isAdmin?
      {Authorization:credentials.Authorization}:{Cookie:'__Host-rnx-account='+token})};
    const res=await operations(new Request(host+'/api/merkez/'+(isAdmin?'board':'mine'),{
      method:'POST',headers,body:'{}'}),site,env,new Map([[site.domain,site]]));
    assert.equal(res.status,200);
    return (await res.json()).jobs[0];
  };
  const check=async remaining=>{
    for(const job of [await jobs(true),await jobs(false)]){
      assert.equal(job.amount,180000);
      assert.equal(job.grandTotalMinor,229000);
      assert.equal(job.grandRemainingMinor,remaining);
    }
    const summary=(await api('durum',{key})).summary;
    assert.equal(summary.grandTotalMinor,229000);
    assert.equal(summary.grandRemainingMinor,remaining);
    const report=await transportAdmin(new Request(origin+'/admin/tasima/',{headers:credentials}),env);
    assert.equal(report.status,200);
    const page=await report.text();
    assert.ok(page.includes('Sigorta dahil toplam 2.290 TL'));
    assert.ok(page.includes('Toplam kalan '+(remaining/100).toLocaleString('tr-TR')+' TL'));
  };
  const confirmed={confirmed:'yes'};
  await check(129000);
  assert.equal((await admin('offer',terms)).status,303);
  await purchase();
  assert.equal((await admin('issued',confirmed)).status,303);
  await check(129000);
  assert.equal((await admin('collected',confirmed)).status,303);
  await check(80000);
  db.prepare('UPDATE ops_jobs SET collected=1').run();
  await check(0);
});

test('İptal edilen ayrı sigorta ve eski ödeme oturumu aynı fiyatı ikinci kez artırmaz',async()=>{
  const {db,select,key,orders,api}=await fixture(true);
  await select();
  // Pre-upgrade payment keys were issued with the original transport total.
  db.prepare('UPDATE transport_request_choices SET total_minor=base_minor').run();
  const status=await api('kart',{key});
  assert.equal(orders.at(-1).totalMinor,180000);
  assert.equal(status.summary.grandTotalMinor,229000);
  const id=db.prepare('SELECT id FROM ops_jobs').first().id;
  await customerPolicy({METRICS_DB:db},normalized,'policy-cancel',{id});
  const after=await api('durum',{key});
  assert.equal(after.summary.grandTotalMinor,undefined);
  assert.equal(after.summary.policyOrderMinor,undefined);
  assert.equal(after.finalMinor,180000);
  assert.equal(after.summary.remainingMinor,80000);
});
