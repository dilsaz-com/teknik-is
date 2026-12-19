import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {createWorker} from '../src/edge.js';
import {sendChallenge,verifyMobile,remembered,walletLifetime} from '../src/transport-sms.js';
import {linkPayment,servicePrices} from '../src/service-options.js';
import {cleanupDevices} from '../src/devices.js';

const main='https://rnxyardim.com',first='https://cekici.rnxyardim.com',other='https://sihhi-tesisat.rnxyardim.com';
const number='905000000000',alt='905000000001',phone='0'+number.slice(-10);
const host=url=>new URL(url).hostname;
const routes=new Map([main,first,other].map((url,i)=>[host(url),{domain:host(url),serviceId:i===0?null:i===1?'cekici':'sihhi-tesisat'}]));
const worker=createWorker(routes,new Set());
const cookie=(response,key)=>response.headers.getSetCookie().find(c=>c.startsWith(key+'='))?.split(';')[0];
function setup(){
  const seen=[],messages=[],customerId='a'.repeat(32);
  const env=localTransportEnv({RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1',TRANSPORT_SMS_SECRET:'local'.repeat(10),
    PAYMENTS:{sendCode:async m=>{messages.push(m);return true;},
      customer:async data=>{
        seen.push(data);
        return {customerId,payments:[{id:'secret-id',origin:first,amountMinor:100000,paidMinor:100000,refundedMinor:0,
          status:'paid',createdAt:'2026-11-02T05:08:00Z'}]};
      }}},true);
  const db=env.METRICS_DB;
  const call=(server,path,body,token='',peer=server)=>worker.fetch(new Request(server+path,{
    method:'POST',headers:{Origin:peer,Cookie:token,'Content-Type':path.includes('cihaz')?'text/plain':'application/json'},
    body:JSON.stringify(body)
  }),env);
  const grant=async(server,peer,token,body={})=>call(server,'/api/cihaz/aktar',{phone,...body},token,peer);
  const redeem=async(server,peer,ticket,body={},token='')=>call(server,'/api/cihaz/kabul',{phone,ticket,...body},token,peer);
  const req=(origin,token='')=>new Request(origin,{headers:{Cookie:token,Origin:origin}});
  const use=(origin,token,phone=number,fresh=false)=>remembered(req(origin,token),routes.get(host(origin)),env,phone,fresh?walletLifetime:Infinity);
  const sms=async()=>{
    const site=routes.get(host(first));
    const {challenge}=await sendChallenge({phone,purpose:'odeme'},site,'local',env);
    return verifyMobile(req(first),env,site,'odeme',phone,{smsChallenge:challenge,smsCode:messages.at(-1).code},['case']);
  };
  const transfer=async(server,peer,token)=>{
    const {ticket}=await (await grant(server,peer,token)).json();
    assert.match(ticket,/^[a-f0-9]{64}$/);
    const result=await redeem(server===main?peer:main,peer,ticket);
    assert.equal((await result.json()).verified,true);
    return cookie(result,'__Host-rainix-mobile');
  };
  const portal=(path,token,d={})=>call(main,'/api/merkez/'+path,d,token);
  async function login(){
    const c=await (await portal('sms','',{phone})).json();
    const res=await portal('login','',{phone,smsCode:messages.at(-1).code,smsChallenge:c.challenge});
    assert.equal(res.status,200);
    return [cookie(res,'__Host-rnx-account'),cookie(res,'__Host-rainix-mobile')];
  }
  return {env,seen,db,call,grant,redeem,sms,use,portal,transfer,login};
}

test('Ücretleri kuruş olarak hesaplar, belirsiz fiyata sonradan ödeme eklemez',()=>{
  assert.deepEqual(servicePrices(180000),{onlineMinor:180000,deferredMinor:216000});
  assert.deepEqual(servicePrices(100001),{onlineMinor:100001,deferredMinor:120001});
  assert.deepEqual(servicePrices(null),{onlineMinor:null,deferredMinor:null});
  assert.throws(()=>servicePrices(-2));assert.throws(()=>servicePrices('1'));
});

test('Aynı SMS doğrulaması yalnız kayıtlı alan adı ve numara için tek kullanımlık biletle paylaşılır',async()=>{
  const {sms,grant,redeem,use,transfer,seen,db,portal}=setup();
  const saved=await sms();
  assert.match(saved,/^__Host-rainix-mobile=v3\..*HttpOnly; SameSite=Strict$/);
  assert.doesNotMatch(saved,/05000000000|Domain=/);
  const local=saved.split(';')[0];
  assert.equal(await use(first,local),true);
  assert.equal(await use(other,local),false);
  assert.equal(await use(first,local,alt),false);
  assert.equal(await use(first,local.slice(0,-4)+'bad='),false);
  const root=await transfer(first,first,local);
  assert.equal((await portal('profile',root)).status,401);
  for(const origin of ['https://someone.example','https://other.rnxyardim.com','https://payment.rnxyardim.com',other+':8443'])
    assert.equal((await grant(main,origin,root)).status,403);
  assert.deepEqual(await (await grant(main,other,root,{phone:alt})).json(),{});
  const response=await grant(main,other,root);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),other);
  const {ticket}=await response.json();
  assert.deepEqual(await (await redeem(first,first,ticket)).json(),{});
  const next=await redeem(other,other,ticket);
  assert.equal(await use(other,cookie(next,'__Host-rainix-mobile'),number,true),true);
  assert.deepEqual(await (await redeem(other,other,ticket)).json(),{});
  assert.equal(seen.length,1);assert.equal(seen[0].phone,number);
  const profile=db.prepare('SELECT * FROM rnx_identities').first();
  assert.equal(profile.payment_customer,'a'.repeat(32));assert.ok(!JSON.stringify(profile).includes(number));
  const {ticket:late}=await (await grant(main,other,root)).json();
  db.prepare('UPDATE rnx_device_tickets SET expires=0').run();
  assert.deepEqual(await (await redeem(other,other,late)).json(),{});
  await cleanupDevices(db);assert.equal(db.prepare('SELECT count(*) n FROM rnx_device_tickets').first().n,0);
});

test('Tarayıcı değiş tokuşu kart doğrulamasını uzatmaz, cihazlar ve oturumlar ayrı yönetilir',async t=>{
  const {login,transfer,portal,use,grant,seen,db,env}=setup();
  const [session,device]=await login();
  const local=await transfer(main,other,device);
  const before=Date.now();
  t.mock.method(Date,'now',()=>before+(walletLifetime+30)*1000);
  assert.equal(await use(other,local),true);
  assert.equal(await use(other,local,number,true),false);
  assert.deepEqual(await (await grant(main,other,device,{fresh:true})).json(),{});
  const next=await transfer(main,first,device);
  assert.equal(await use(first,next,number,true),false);
  t.mock.restoreAll();
  await linkPayment(env,number,'b'.repeat(32),first);
  const profile=await (await portal('profile',session,{phone:alt})).json();
  assert.equal(profile.devices,1);assert.equal(profile.payments[0].paidMinor,100000);
  assert.doesNotMatch(JSON.stringify(profile),/secret-id|905000000000|aaaaaaaaaaaaaaaa/);
  assert.ok(seen.every(data=>data.phone===number));
  assert.equal((await portal('forget-devices',session)).status,422);
  assert.equal((await portal('forget-devices',session,{confirm:true,phone:alt})).status,200);
  assert.equal(await use(other,local),false);
  assert.equal(db.prepare('SELECT count(*) n FROM rnx_devices').first().n,0);
  assert.equal((await portal('profile',session)).status,200);
  assert.equal((await portal('logout',session)).status,200);
  assert.equal((await portal('profile',session)).status,401);
});

test('Çıkış bütün hizmetlerde aynı tarayıcı iznini kaldırır, ödeme servisi kapalıysa talep doğrulanabilir',async()=>{
  const {login,portal,use,transfer,env}=setup();
  env.PAYMENTS.customer=async()=>{throw Error('offline');};
  const [session,device]=await login();
  const peer=await transfer(main,other,device);
  assert.equal(await use(other,peer),true);
  assert.equal((await (await portal('profile',session)).json()).payments,null);
  assert.equal((await portal('logout',session+'; '+device)).status,200);
  assert.equal(await use(other,peer),false);
});
