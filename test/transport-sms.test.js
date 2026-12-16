import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {sendChallenge,checkChallenge,mobileNumber} from '../src/transport-sms.js';

const host={domain:'cekici.rnxyardim.com'},other={domain:'tarsus-cekici.rnxyardim.com'};
const phone='05000000000',ip='192.0.2.100';
function setup(){
  const messages=[];
  const env=localTransportEnv({TRANSPORT_SMS_SECRET:'test-only-'.repeat(4),
    PAYMENTS:{sendCode:async msg=>{messages.push(msg);return true;}}},true);
  const send=(purpose='odeme',number=phone,site=host)=>sendChallenge({purpose,phone:number},site,ip,env);
  const check=(proof,payload=['one'],purpose='odeme',number=phone,site=host)=>
    checkChallenge(env,site,purpose,number,proof,payload);
  const age=seconds=>env.METRICS_DB.prepare('UPDATE transport_sms SET created=created-?').bind(seconds).run();
  async function start(){
    const result=await send();
    assert.equal(result.status,200);
    assert.deepEqual(Object.keys(result).sort(),['challenge','retryAfter','status']);
    const msg=messages.at(-1);
    assert.match(msg.code,/^\d{6}$/);
    assert.equal(msg.phone,'905000000000');
    return {smsChallenge:result.challenge,smsCode:msg.code};
  }
  return {env,send,start,check,age,messages};
}

test('Tek kullanımlık kod yalnız aynı telefon, yayın, işlem ve talep için geçerlidir',async()=>{
  const {env,send,start,check,messages}=setup();
  for(const value of ['+90 500 000 00 00','5000000000','0 (500) 000-00-00','00905000000000'])
    assert.equal(mobileNumber(value),'905000000000');
  for(const value of [null,'123','02120000000','+15555555555','05x00000000'])
    assert.equal((await send('odeme',value)).status,422);
  assert.equal((await send('durum')).status,422);
  assert.equal(messages.length,0);
  const proof=await start();
  const row=env.METRICS_DB.prepare('SELECT * FROM transport_sms').first();
  for(const v of Object.values(row))assert.ok(![ip,phone,messages[0].phone,proof.smsCode].includes(v));
  assert.equal(await check(proof,['one'],'teklif'),false);
  assert.equal(await check(proof,['one'],'odeme','05000000001'),false);
  assert.equal(await check(proof,['one'],'odeme',phone,other),false);
  assert.equal(await check(proof,['one'],'odeme','+90 500 000 00 00'),true);
  assert.equal(await check(proof,['two']),false);
  assert.equal(await check(proof),true);
});

test('Beş yanlış deneme, beş dakika veya yeni SMS önceki kodu geçersiz kılar',async()=>{
  const {start,age,check}=setup();
  const first=await start();
  const wrong=first.smsCode==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.equal(await check({...first,smsCode:wrong}),false);
  assert.equal(await check(first),false);
  age(61);
  const second=await start();
  age(61);
  const latest=await start();
  assert.equal(await check(second),false);
  age(301);
  assert.equal(await check(latest),false);
});

test('Tüm yayınlarda aynı numaraya eşzamanlı tek SMS ve saatte en fazla beş SMS gider',async()=>{
  const {send,age,messages,env}=setup();
  const results=await Promise.all([send(),send('talep','+905000000000',other)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,429]);
  assert.ok(results.find(r=>r.status===429).retryAfter>0);
  for(let i=1;i<=4;i++){age(61);assert.equal((await send()).status,200);}
  age(61);
  assert.equal((await send()).status,429);
  assert.equal(messages.length,5);
  age(3601);
  assert.equal((await send()).status,200);
  assert.equal(env.METRICS_DB.prepare('SELECT COUNT(*) AS n FROM transport_sms').first().n,1);
});

test('SMS sağlayıcısı gönderimi onaylamadığında işlem doğrulanamaz',async()=>{
  const {send,env,check}=setup();
  let code;
  env.PAYMENTS.sendCode=async input=>{code=input.code;throw Error('unavailable');};
  const result=await send();
  assert.equal(result.status,503);
  assert.ok(!result.challenge);
  const row=env.METRICS_DB.prepare('SELECT id,sent FROM transport_sms').first();
  assert.equal(row.sent,0);
  assert.equal(await check({smsChallenge:row.id,smsCode:code}),false);
});

test('Talep veya ödeme kodunun hemen ardından hesap giriş kodu gönderilir, doğrulamalar birbirini geçersiz kılmaz',async()=>{
  const {send,start,check,age,messages}=setup(),root={domain:'rnxyardim.com'};
  const order=await start();
  age(1);
  const login=await send('giris',phone,root);
  assert.equal(login.status,200);
  assert.equal(messages.length,2);
  const proof={smsChallenge:login.challenge,smsCode:messages[1].code};
  assert.equal(await check(proof,['request'],'talep'),false);
  assert.equal(await check(order,['giris'],'giris',phone,root),false);
  assert.equal(await check(order),true);
  const repeated=await send('giris',phone,root);
  assert.equal(repeated.resumed,true);
  assert.equal(repeated.challenge,login.challenge);
  assert.ok(repeated.retryAfter>0);
  assert.equal(messages.length,2);
  age(61);
  assert.equal((await send('teklif')).status,200);
  assert.equal(await check(proof,['giris'],'giris',phone,root),true);
  assert.equal(await check(proof,['giris'],'giris',phone,root),false);
});

test('Hesap girişi için tekrar gönderme sadece aynı akışın yeni kodunu geçerli bırakır ve toplam saatlik kotayı korur',async()=>{
  const {send,check,age,messages}=setup(),root={domain:'rnxyardim.com'};
  const first=await send('giris',phone,root);
  const original={smsChallenge:first.challenge,smsCode:messages.at(-1).code};
  age(61);
  const next=await send('giris',phone,root);
  assert.notEqual(next.challenge,first.challenge);
  assert.equal(await check(original,['giris'],'giris',phone,root),false);
  for(let i=0;i<3;i++){age(61);assert.equal((await send()).status,200);}
  const blocked=await send('giris',phone,root);
  assert.equal(blocked.status,429);
  assert.ok(blocked.retryAfter>60);
  assert.equal(messages.length,5);
});
