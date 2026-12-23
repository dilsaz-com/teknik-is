import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {localTransportEnv} from '../src/transport-local.js';
import {transportApi} from '../src/transport.js';
import {transportAdmin} from '../src/transport-admin.js';
import {remembered,verifyMobile,walletLifetime} from '../src/transport-sms.js';

const host='cekici.rnxyardim.com',origin='https://'+host;
const site={domain:host,serviceId:'cekici',serviceName:'Çekici',regionName:'Adana',quoteFields:[]};
const phone='05000000000',number='905000000000';
const fixed={from:[36.9914,35.3213],to:[37.0294,35.2542]};
const callback={...fixed,to:[36.812,34.641]};
const paymentId='f'.repeat(32);
const paid={state:'paid',paymentId,paidMinor:100000};
const open={state:'open',paymentId,url:'https://payment.rnxyardim.com/pay/'+paymentId};
const password='fixture-only',auth={Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64')};

function fixture(options={}){
  let code,state=open;
  const calls=[],grants=[],receipts=[];
  const env=localTransportEnv({RNX_SERVICE_FEE:'1',TRANSPORT_SMS_SECRET:'mobile-test-'.repeat(4),
    METRICS_ADMIN_SHA256:createHash('sha256').update(password).digest('hex'),
    PAYMENTS:{
      sendCode:async input=>{code=input.code;return true;},
      sendReceipt:async input=>{receipts.push(input);return true;},
      order:async input=>{calls.push(input);return state;},
      wallet:async input=>{grants.push(input);return {enabled:true,grant:'for-iframe-only'};}
    },...options},true);
  const db=env.METRICS_DB;
  const call=(action,body,cookie,target=site)=>transportApi(new Request('https://'+target.domain+'/api/tasima/'+action,{
    method:'POST',headers:{'Content-Type':'application/json',Origin:'https://'+target.domain,...(cookie?{Cookie:cookie}:{})},
    body:JSON.stringify(body)
  }),target,env);
  async function read(...args){
    const r=await call(...args),data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;
  }
  async function proof(cookie){
    const {challenge}=await read('sms',{purpose:'odeme',phone,fresh:!!cookie},cookie);
    return {smsChallenge:challenge,smsCode:code};
  }
  async function draft(route=fixed){
    return {...route,...await read('fiyat',route),pickup:'Deneme alış',dropoff:'Deneme bırakış',phone,key:crypto.randomUUID()};
  }
  async function stage(input,cookie){
    const r=await call('odeme',{...input,...(cookie?{}:await proof())},cookie);
    const data=await r.json();
    assert.equal(r.status,200,JSON.stringify(data));
    assert.equal(data.state,'selecting');
    return r.headers.get('set-cookie').split(';')[0];
  }
  return {env,call,read,proof,stage,draft,db,grants,calls,receipts,setState:value=>{state=value;}};
}

test('Tek bir servis ücreti, doğrulanmış ödeme, kalan tutar ve idempotent sipariş',async t=>{
  const emails=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://api.resend.com/emails');
    emails.push(JSON.parse(options.body));
    return Response.json({id:'local'});
  });
  const {call,read,stage,draft,db,setState,env,calls,grants,receipts}=fixture({
    RESEND_API_KEY:'local',LEAD_TO_EMAIL:'local@example.invalid'
  });
  const input=await draft(),status={key:input.key};
  assert.equal(input.price,1800);
  assert.equal(input.serviceFeeMinor,100000);
  assert.equal(input.remainingMinor,80000);
  assert.equal((await call('talep',input)).status,409);
  assert.equal((await call('odeme',{...input,serviceFeeMinor:1})).status,409);
  assert.equal((await call('odeme',input)).status,401);
  const cookie=await stage(input);
  assert.equal((await call('sonra',status)).status,409);
  assert.equal((await read('kart',status)).walletGrant,undefined);
  assert.equal(grants.length,0);
  const opened=await read('kart',status,cookie);
  assert.equal(opened.walletGrant,'for-iframe-only');
  assert.equal(opened.checkoutPhone,phone);
  assert.deepEqual(grants,[{action:'grant',paymentId,origin,tenant:'rnxyardim',phone:number}]);
  assert.deepEqual(calls.at(-1),{...status,origin,action:'card',cardMinor:100000,totalMinor:180000,serviceFee:true});
  assert.equal((await read('durum',status,cookie)).walletGrant,undefined);
  for(const reply of [{state:'later'},{state:'paid',paidMinor:1,paymentId},{state:'paid'},{...paid,paymentId:''}]){
    setState(reply);
    assert.equal((await read('durum',status)).state,'review');
  }
  setState({state:'failed'});
  assert.equal((await read('durum',status)).state,'failed');
  setState(open);
  assert.equal((await read('kart',status,cookie)).state,'open');
  assert.equal(db.prepare('SELECT count(*) n FROM transport_requests').first().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_jobs').first().n,0);
  assert.equal(receipts.length+emails.length,0);
  setState(paid);
  env.RNX_SERVICE_FEE='0';
  const result=await read('durum',status);
  assert.equal(result.paidMinor,100000);
  assert.equal(result.finalMinor,180000);
  assert.equal(result.summary.remainingMinor,80000);
  assert.equal(result.state,'paid');
  const rpcCount=calls.length;
  assert.deepEqual(await read('kart',status),result);
  assert.equal(rpcCount,calls.length);
  assert.equal(db.prepare('SELECT count(*) n FROM transport_requests').first().n,1);
  const row=db.prepare('SELECT * FROM ops_jobs').first();
  assert.equal(row.amount,180000);
  assert.equal(row.collected,0);
  assert.equal(db.prepare('SELECT payment_id FROM ops_service_fees').first().payment_id,paymentId);
  assert.equal(receipts.length,1);
  assert.equal(emails.length,1);
  assert.match(emails[0].text,/Kartla alınan servis ücreti: 1.000 TL/);
  assert.match(emails[0].text,/Hizmet sonunda kalan: 800 TL/);
  const admin=await transportAdmin(new Request(origin+'/admin/tasima/',{headers:auth}),env);
  assert.match(await admin.text(),/Kalan 800 TL/);
});

test('Temsilci fiyatlı uzun taşıma başvurusu da kart onayını bekler, toplamı belirsiz kalır',async()=>{
  const {call,read,stage,draft,db,setState,calls}=fixture();
  const input=await draft(callback),status={key:input.key};
  assert.equal(input.kind,'long');
  assert.equal(input.price,null);
  assert.equal(input.remainingMinor,null);
  assert.equal((await call('talep',input)).status,409);
  const cookie=await stage(input);
  const started=await read('kart',status,cookie);
  assert.equal(started.summary.kind,'long');
  assert.equal(calls.at(-1).totalMinor,null);
  assert.equal((await call('sonra',status)).status,409);
  assert.equal(db.prepare('SELECT count(*) n FROM transport_requests').first().n,0);
  setState(paid);
  const result=await read('durum',status);
  assert.equal(result.paidMinor,100000);
  assert.equal(result.finalMinor,null);
  const request=db.prepare('SELECT * FROM transport_requests').first();
  assert.equal(request.price,null);
  assert.equal(request.kind,'long');
  const job=db.prepare('SELECT * FROM ops_jobs').first();
  assert.equal(job.amount,null);
  assert.equal(job.collected,0);
});

test('Minimum bedel ve sipariş iptali, önceki ödeme koşullarının korunması',async()=>{
  const {env,read,stage,draft,db,setState,calls}=fixture();
  db.prepare('UPDATE transport_tariff SET first_price=400').run();
  const input=await draft();
  assert.equal(input.price,1000);
  assert.equal(input.remainingMinor,0);
  const cookie=await stage(input);
  setState({state:'cancelled'});
  assert.equal((await read('iptal',{key:input.key})).state,'cancelled');
  assert.equal(calls.at(-1).totalMinor,100000);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_jobs').first().n,0);
  env.RNX_SERVICE_FEE='0';
  const legacy=await draft();
  assert.equal(legacy.price,400);
  await stage(legacy,cookie);
  env.RNX_SERVICE_FEE='1';
  setState({state:'later'});
  const result=await read('sonra',{key:legacy.key});
  assert.equal(result.finalMinor,40000);
  assert.equal(calls.at(-1).serviceFee,undefined);
});

test('Sekiz saati geçen doğrulama talebi açabilir, yeni SMS olmadan kart erişimi alamaz',async t=>{
  const {read,call,proof,stage,draft,env,grants,db}=fixture();
  const input=await draft(),cookie=await stage(input);
  const request=new Request(origin+'/api/tasima/durum',{headers:{Cookie:cookie,Origin:origin}});
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+(walletLifetime+100)*1000);
  assert.ok(await remembered(request,site,env,number));
  assert.ok(!await remembered(request,site,env,number,walletLifetime));
  const reused=await verifyMobile(request,env,site,'odeme',phone,{},['other']);
  assert.equal(reused.split(';')[0],cookie);
  const status={key:input.key,restoreContact:true};
  assert.equal((await read('durum',status,cookie)).walletVerify,true);
  assert.equal(grants.length,0);
  assert.equal((await call('durum',{...status,fresh:true},cookie)).status,401);
  db.prepare('UPDATE transport_sms SET created=created-100').run();
  const result=await call('durum',{...status,fresh:true,...await proof(cookie)},cookie);
  assert.equal((await result.json()).walletGrant,'for-iframe-only');
  assert.equal(grants.length,1);
  assert.notEqual(result.headers.get('set-cookie')?.split(';')[0],cookie);
});

test('Başka hizmet sitelerine yalnız teklif için SMS izni verilir',async()=>{
  const {call}=fixture(),other={domain:'elektrik.rnxyardim.com',serviceId:'elektrik'};
  for(const purpose of ['odeme','giris','basvuru','talep'])
    assert.equal((await call('sms',{phone,purpose},null,other)).status,404);
  assert.equal((await call('sms',{phone,purpose:'teklif'},null,other)).status,200);
});

test('Taşıma ödeme bileti yalnızca doğrulanan telefonun adına ve siparişin alış noktasına bağlıdır',async()=>{
  const {env,db,draft,stage,read}=fixture();
  const tickets=[],ticket='c'.repeat(64);
  env.PAYMENTS.prefill=async data=>{tickets.push(data);return {ticket};};
  for(const [id,account,verified] of [[1,number,1],[2,'905000000001',1],[3,number,0]]){
    db.prepare('INSERT INTO ops_jobs(id,source_key,ref,site,service,region,phone,verified,name,address) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(id,'form:'+id,String(100000+id),host,'cekici','Adana',account,verified,'Ad Soyad '+id,'Eski adres').run();
  }
  const input={...await draft(),email:'test@example.org'};
  const cookie=await stage(input),status={key:input.key};
  await read('kart',status);
  await read('durum',status,cookie);
  assert.equal(tickets.length,0);
  const checkout=await read('kart',status,cookie);
  assert.equal(checkout.ticket,ticket);
  assert.deepEqual(tickets,[{tenant:'rnxyardim',origin,paymentId,phone:number,name:'Ad Soyad 1',email:input.email,address:input.pickup}]);
  assert.doesNotMatch(JSON.stringify(checkout),/test@example.org|Ad Soyad/);
});
