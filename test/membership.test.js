import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {membership,plans,syncMemberships} from '../src/membership.js';
import {customerAi,customerPhoto,startAssistant} from '../src/ai-chat.js';
import {operations} from '../src/operations.js';
import {rootHost,hash,one,uuid} from '../src/ops-data.js';

const owner='905000000000',other='905000000001',origin='https://'+rootHost;
const jpeg=btoa('\xff\xd8\xff'+'a'.repeat(15)+'\xff\xd9');
const plus={plan:'plus',amountMinor:7900,recurring:false,consent:true};
const url='https://payment.rnxyardim.com/pay/'+'a'.repeat(32);
const now=()=>Math.floor(Date.now()/1000);
const period=opts=>({state:'paid',plan:'plus',amountMinor:7900,periodStart:now()-10,periodEnd:now()+86400*30,renewing:false,...opts});

function setup(){
  const calls=[],answers=[];
  const pos={enabled:true,recurring:true,result:{state:'open',url}};
  const env=localTransportEnv({
    PAYMENTS:{membership:async input=>{
      if(input.action==='capabilities'){
        pos.lastRequest=input;
        return {enabled:pos.enabled,recurring:pos.recurring,renewalProvider:'rnx',recurringPlans:plans,...pos.capabilities};
      }
      calls.push(input);
      if(pos.offline)throw Error('timeout');
      return pos.result;
    }},
    AI:{run:async (_model,body)=>{answers.push(body);return {response:{answer:'Kontrol önerisi'}};}}
  },true);
  env.RNX_VAULT_ORIGIN='https://kasa.payment.rnxyardim.com';
  const db=env.METRICS_DB;
  for(const [id,phone] of [[1,owner],[2,owner],[3,other]]){
    db.prepare(`INSERT INTO ops_jobs(id,source_key,ref,site,service,region,phone,verified)
      VALUES(?,?,?,?,'sihhi-tesisat','Adana',?,1)`).bind(id,'form:'+id,String(100000+id),id+'.rnxyardim.com',phone).run();
  }
  const info=(action='membership',data,phone=owner)=>membership(env,phone,action,data);
  const ask=(id,after,options={})=>customerAi(env,id===3?other:owner,'ask',{
    id,after,consent:true,message:'Talebim için ne hazırlayayım?',client:uuid(),...options
  });
  const usage=async()=>({...((await info()).used)});
  return {env,db,pos,calls,answers,info,ask,usage};
}

test('Taleplerim, üyelik kart formunun ödeme kuruluşuna geçişine yalnızca ödeme çerçevesinde izin verir',async()=>{
  const {env}=setup();
  delete env.RNX_VAULT_ORIGIN;
  async function policy(path){
    const page=await operations(new Request(origin+path),{domain:rootHost},env,new Map());
    assert.equal(page.status,200);
    return page.headers.get('Content-Security-Policy').split(';').map(rule=>rule.trim());
  }
  const rules=await policy('/taleplerim/');
  assert.deepEqual(rules.filter(rule=>rule.includes('paytr.com')),[
    'frame-src https://payment.rnxyardim.com https://www.paytr.com'
  ]);
  assert.deepEqual(rules.filter(rule=>rule.includes('kasa.rnxyardim.com')),[
    "form-action 'self' https://payment.rnxyardim.com https://kasa.rnxyardim.com"
  ]);
  assert.ok(rules.includes("script-src 'self'"));
  for(const path of ['/teklif/','/is-ortagi/'])
    assert.ok(!(await policy(path)).some(rule=>/paytr\.com|kasa\.rnxyardim\.com/.test(rule)));
});

test('Üyelik API’si hesap oturumunu ve kaynağı denetler, sipariş yalnızca sahibinin cihazlarında görünür',async()=>{
  const {env,db,calls}=setup();
  async function session(phone){
    const token=uuid()+uuid();
    db.prepare('INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+300)').bind(await hash(token),phone,uuid()).run();
    return '__Host-rnx-account='+token;
  }
  const first=await session(owner),second=await session(owner),stranger=await session(other);
  async function post(key,cookie='',payload={},expected=200,source=origin){
    const req=new Request(origin+'/api/merkez/'+key,{method:'POST',body:JSON.stringify(payload),
      headers:{Cookie:cookie,Origin:source,'Content-Type':'application/json'}});
    const response=await operations(req,{domain:rootHost},env,new Map());
    assert.equal(response.status,expected,key);
    assert.match(response.headers.get('Cache-Control'),/no-store/);
    return (await response.json()).membership;
  }
  for(const key of ['membership','membership-start','membership-cancel','membership-recheck','membership-retry'])await post(key,'',{},401);
  await post('membership-start',first,plus,403,'https://other.example.invalid');
  assert.equal(calls.length,0);
  const {order}=await post('membership-start',first,plus);
  assert.equal(order.url,url);
  assert.equal((await post('membership',second)).order.key,order.key);
  assert.equal((await post('mine',second)).order.key,order.key);
  assert.equal((await post('membership',stranger)).order,null);
  await post('membership-cancel',stranger,{key:order.key,confirm:true},409);
  await post('membership-cancel',first,{key:order.key,confirm:false},409);
  await post('membership-retry',stranger,{key:order.key,confirm:true},409);
  await post('membership-retry',first,{key:order.key,confirm:false},409);
  await post('membership-retry',first,{key:order.key,confirm:true},403,'https://wrong.invalid');
  assert.equal(calls.some(c=>c.action==='retry'),false);
  const checked=await post('membership-recheck',second);
  assert.equal(checked.order.key,order.key);
  assert.equal(calls.at(-1).recheck,true);
  assert.equal(calls.at(-1).action,'status');
  assert.equal(calls.some(c=>c.action==='cancel'),false);
  assert.doesNotMatch(JSON.stringify(calls),/phone|9050000000|token|session|cvv/i);
});

test('Paket ve yenileme için sunucu fiyatı, açık onay ve POS yetkisi gerekir',async()=>{
  const {info,pos,calls,db}=setup();
  const free=await info();
  assert.equal(free.plan,'free');
  assert.deepEqual(free.limits,{messages:10,photos:3,videos:1});
  assert.deepEqual(free.plans.map(p=>p.plan),['plus','plus_max','gold']);
  for(const input of [{amountMinor:1},{amountMinor:'7900'},{plan:'gold'},{plan:'other'},{consent:false},
    {recurring:'true'},{status:'paid'},{phone:other},{token:'not-accepted'}])
    await assert.rejects(info('membership-start',{...plus,...input}),{publicStatus:422});
  pos.recurring=false;
  const manual=await info();
  assert.equal(manual.recurringAvailable,false);
  await assert.rejects(info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'}),{publicStatus:503});
  pos.enabled=false;
  await assert.rejects(info('membership-start',plus),{publicStatus:503});
  assert.equal(calls.length,0);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_memberships')).n,0);
});

test('Aynı sipariş tekrar kullanılabilir, belirsiz durum veya yanlış tutar hak kazandırmaz',async()=>{
  const {info,pos,calls,db}=setup();
  pos.offline=true;
  const first=await info('membership-start',plus);
  assert.equal(first.plan,'free');
  assert.equal(first.order.state,'starting');
  pos.offline=false;
  pos.result={state:'open',url:'https://payment.rnxyardim.com.example.invalid/pay/'+'b'.repeat(32)};
  assert.equal((await info()).order.url,null);
  pos.result={state:'open',url};
  const second=await info('membership-start',plus);
  assert.equal(second.order.key,first.order.key);
  assert.equal(second.order.url,url);
  await assert.rejects(info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'}),{publicStatus:409});
  for(const result of [{state:'pending'},period({plan:'gold'}),period({amountMinor:100}),period({renewing:true}),
    period({periodEnd:now()-1}),period({periodEnd:now()+86400*365})]){
    pos.result=result;
    assert.equal((await info()).plan,'free');
  }
  assert.equal(new Set(calls.map(c=>c.key)).size,1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_memberships')).n,1);
  pos.result=period();
  const paid=await info();
  assert.equal(paid.plan,'plus');
  assert.equal(paid.order.url,null);
  assert.equal(paid.renewing,false);
  await assert.rejects(info('membership-start',plus),{publicStatus:409});
});

test('Otomatik yenilemeyi iptal etmek ödenmiş ayı korur, dönem bitince ücretsiz eski sayaca dönülür',async()=>{
  const {info,pos,ask,usage,db,env}=setup();
  await ask(1,0);
  const {order}=await info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'});
  pos.result=period({renewing:true});
  db.prepare('UPDATE ops_memberships SET checked_at=0').run();
  await syncMemberships(env);
  assert.equal((await info()).renewing,true);
  assert.deepEqual(await usage(),{messages:0,photos:0,videos:0});
  await ask(2,0,{photo:jpeg});
  assert.deepEqual(await usage(),{messages:1,photos:1,videos:0});
  pos.result={...pos.result,renewing:false};
  const cancelled=await info('membership-cancel',{key:order.key,confirm:true});
  assert.equal(cancelled.plan,'plus');
  assert.equal(cancelled.renewing,false);
  assert.equal(cancelled.periodEnd,pos.result.periodEnd);
  db.prepare('UPDATE ops_memberships SET period_end=unixepoch()-1,checked_at=0').run();
  pos.result={state:'cancelled'};
  await syncMemberships(env);
  const expired=await info();
  assert.equal(expired.order,null);
  assert.equal(expired.plan,'free');
  assert.deepEqual({...expired.used},{messages:1,photos:0,videos:0});
  assert.equal((await info()).plan,'free');
});

test('Ödenmiş her paketin hakları bağımsızdır, yenilenen dönemin sayacı sıfırlanır',async()=>{
  for(const plan of plans){
    const {info,pos,ask,usage,db}=setup();
    const input={...plus,plan:plan.plan,amountMinor:plan.amountMinor,recurring:true,renewalProvider:'rnx'};
    await info('membership-start',input);
    pos.result=period({plan:plan.plan,amountMinor:plan.amountMinor,renewing:true});
    assert.deepEqual((await info()).limits,plan.limits);
    await ask(1,0,{video:jpeg});
    await ask(2,0);
    assert.deepEqual(await usage(),{messages:2,photos:0,videos:1});
    db.prepare('UPDATE ops_memberships SET period_end=unixepoch()-1,checked_at=0').run();
    pos.result={...pos.result,periodStart:now(),periodEnd:now()+30*86400};
    const next=await info();
    assert.equal(next.plan,plan.plan);
    assert.deepEqual({...next.used},{messages:0,photos:0,videos:0});
  }
});

test('Onuncu mesaj dahil, son hak ayrı talepler arasında da yalnız bir defa harcanır',async()=>{
  const {ask,info,usage,env,answers}=setup();
  let after=0;
  for(let i=0;i<9;i++)after=(await ask(1,after)).turns.at(-1).id;
  const racing=await Promise.allSettled([ask(1,after),ask(2,0)]);
  assert.equal(racing.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(racing.find(r=>r.status==='rejected').reason.publicStatus,402);
  assert.equal((await info()).exhausted,true);
  assert.deepEqual(await usage(),{messages:10,photos:0,videos:0});
  assert.equal(answers.length,10);
  const existing=await customerAi(env,owner,'conversation',{id:1});
  assert.ok(existing.turns.length>=9);
  await assert.rejects(ask(1,existing.turns.at(-1).id,{photo:jpeg}),{publicStatus:402});
  assert.equal((await ask(3,0)).turns.length,1);
});

test('Üçüncü fotoğraf veya ilk video sonrası ortak hak tükenir, tekrarlanan istemci mesajı sayılmaz',async()=>{
  for(const key of ['photo','video']){
    const {ask,info,env,db,answers}=setup();
    const limit=key==='photo'?3:1;
    await assert.rejects(ask(1,0,{photo:jpeg,video:jpeg}),{publicStatus:422});
    await assert.rejects(ask(1,0,{video:'not-an-image'}),{publicStatus:422});
    let after=0,last;
    for(let i=0;i<limit;i++){
      const client=uuid();
      const msg={client,[key]:jpeg};
      const chat=await ask(1,after,msg);
      last=chat.turns.at(-1);
      assert.ok(last.hasPhoto);
      assert.equal(!!last.isVideo,key==='video');
      assert.equal((await ask(1,after,msg)).turns.length,i+1);
      after=last.id;
    }
    assert.equal((await info()).exhausted,true);
    assert.equal((await info()).used[key+'s'],limit);
    await assert.rejects(ask(2,0),{publicStatus:402});
    assert.equal(answers.length,limit);
    await assert.rejects(customerPhoto(db,other,last.id),{publicStatus:404});
    assert.equal((await customerPhoto(db,owner,last.id)).status,200);
  }
});

test('Bekleyen video hakkı ayırır, başarısız yanıttan sonra tekrar deneme yalnızca bir hak kullanır',async()=>{
  const {env,ask,usage,info}=setup(),pending=[];
  const model=env.AI;
  let reject;
  const hold=new Promise((_,fail)=>{reject=fail;});
  env.waitForReceipt=p=>pending.push(p);
  env.AI={run:()=>hold};
  const turn=(await ask(1,0,{video:jpeg})).turns[0];
  assert.equal(turn.state,'pending');
  assert.equal((await info()).exhausted,true);
  await assert.rejects(ask(2,0),{publicStatus:402});
  reject(Error('model offline'));
  await Promise.all(pending);
  assert.deepEqual(await usage(),{messages:0,photos:0,videos:0});
  env.AI=model;
  delete env.waitForReceipt;
  const payload={id:1,turn:turn.id,consent:true};
  await customerAi(env,owner,'retry-ai',payload);
  await assert.rejects(customerAi(env,owner,'retry-ai',payload),{publicStatus:409});
  assert.deepEqual(await usage(),{messages:1,photos:0,videos:1});
  assert.equal((await info()).exhausted,true);
});

test('Ücretsiz limit doluyken yeni bir talep açmak yapay zekâ sınırını aşmaz',async()=>{
  const {db,env,ask,answers}=setup();
  await ask(1,0,{video:jpeg});
  const job=await one(db,'SELECT * FROM ops_jobs WHERE id=2');
  await startAssistant(env,job,'Yeni teklifimi inceleyebilir misiniz?');
  assert.equal(answers.length,1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_jobs')).n,3);
});

test('Plus, ücretsiz video sınırından sonra açılır. Dördüncü videodan sonra yeni sohbet durur',async()=>{
  const {info,pos,ask,usage,db}=setup();
  await ask(1,0,{video:jpeg});
  assert.equal((await info()).exhausted,true);
  await info('membership-start',plus);
  pos.result=period();
  assert.equal((await info()).exhausted,false);
  // Free-service capacity is separate from paid plans.
  db.prepare("UPDATE ops_usage SET n=10 WHERE kind='vision'").run();
  let after=0;
  for(let i=0;i<4;i++){
    const response=await ask(2,after,{video:jpeg});
    assert.equal(response.turns.at(-1).state,'ready');
    after=response.turns.at(-1).id;
  }
  assert.deepEqual(await usage(),{messages:4,photos:0,videos:4});
  await assert.rejects(ask(2,after),{publicStatus:402});
});

test('Başkası doğrulanmamış telefon numarasıyla talep oluşturunca ücretli haklar harcanmaz',async()=>{
  const {info,pos,env,db,usage}=setup();
  await info('membership-start',plus);
  pos.result=period();
  await info();
  db.prepare("UPDATE ops_jobs SET verified=0 WHERE id=2").run();
  const job=await one(db,'SELECT * FROM ops_jobs WHERE id=2');
  await startAssistant(env,job,'Görüşmede hangi bilgiler gerekiyor?');
  assert.deepEqual(await usage(),{messages:0,photos:0,videos:0});
  db.prepare("UPDATE ops_jobs SET verified=1 WHERE id=2").run();
  assert.deepEqual(await usage(),{messages:0,photos:0,videos:0});
});

test('İptalden önce başlayan yavaş durum sorgusu otomatik yenilemeyi tekrar açamaz',async()=>{
  const {info,pos,env}=setup();
  const {order}=await info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'});
  pos.result=period({renewing:true});
  await info();
  const oldStatus=pos.result;
  const requested=Promise.withResolvers(),pending=Promise.withResolvers();
  const rpc=env.PAYMENTS.membership;
  env.PAYMENTS.membership=async input=>{
    if(input.action==='status'){
      requested.resolve();
      return pending.promise;
    }
    return rpc(input);
  };
  const late=info();
  await requested.promise;
  pos.result={...oldStatus,renewing:false};
  const cancelled=await info('membership-cancel',{key:order.key,confirm:true});
  assert.equal(cancelled.renewing,false);
  pending.resolve(oldStatus);
  assert.equal((await late).renewing,false);
  assert.equal((await info('read')).renewing,false);
});

test('Ücretli sınırda yalnız açık onaylı üst pakete geçilir. Başarısız yükseltme önceki dönemi korur',async()=>{
  const {info,pos,ask,db}=setup();
  const {order}=await info('membership-start',plus);
  const upgrade={...plus,plan:'plus_max',amountMinor:14900,replaceKey:order.key};
  pos.result=period();
  assert.equal((await info()).canUpgrade,false);
  await assert.rejects(info('membership-start',upgrade),{publicStatus:409});
  let after=0;
  for(let i=0;i<4;i++)after=(await ask(1,after,{video:jpeg})).turns.at(-1).id;
  assert.equal((await info()).canUpgrade,true);
  await assert.rejects(info('membership-start',{...upgrade,recurring:true,renewalProvider:'rnx'}),{publicStatus:422});
  await assert.rejects(info('membership-start',{...plus,replaceKey:order.key}),{publicStatus:409});
  pos.result={state:'open',url};
  const opened=await info('membership-start',upgrade);
  assert.equal(opened.order.plan,'plus_max');
  assert.equal(opened.exhausted,true);
  await assert.rejects(ask(2,0),{publicStatus:402});
  pos.result={state:'failed'};
  assert.equal((await info()).order.key,order.key);
  pos.result={state:'open',url};
  const retry=await info('membership-start',upgrade);
  assert.notEqual(retry.order.key,opened.order.key);
  pos.result=period({plan:'plus_max',amountMinor:14900});
  const active=await info();
  assert.equal(active.plan,'plus_max');
  assert.deepEqual({...active.used},{messages:0,photos:0,videos:0});
  assert.equal((await one(db,"SELECT count(*) n FROM ops_memberships WHERE state='paid'")).n,1);
});

test('Kasa için sabit HTTPS izni sadece Taleplerim ödeme çerçevesine eklenir',async()=>{
  const {env}=setup();
  const page=path=>operations(new Request(origin+path),{domain:rootHost},env,new Map());
  env.RNX_VAULT_ORIGIN='https://secure.example.invalid';
  env.RNX_VAULT_CHALLENGE_ORIGINS='https://auth.example.invalid, https://secure3d.example.invalid';
  const mine=await page('/taleplerim/');
  const policy=mine.headers.get('Content-Security-Policy').split(';').filter(d=>d.includes('secure.example.invalid'));
  assert.equal(policy.length,1);
  assert.match(policy[0].trim(),/^frame-src /);
  assert.ok(policy[0].endsWith('https://auth.example.invalid https://secure3d.example.invalid'));
  env.RNX_VAULT_CHALLENGE_ORIGINS='https://auth.example.invalid, https://bank.example.invalid; script-src *';
  assert.doesNotMatch((await page('/taleplerim/')).headers.get('Content-Security-Policy'),/auth\.example|bank\.example/);
  env.RNX_VAULT_CHALLENGE_ORIGINS='https://auth.example.invalid';
  assert.match(await mine.text(),/merkez\.js\?billing=5/);
  for(const path of ['/teklif/','/is-ortagi/'])
    assert.doesNotMatch((await page(path)).headers.get('Content-Security-Policy'),/secure\.example|auth\.example/);
  for(const value of ['https://secure.example.invalid; script-src *','http://secure.example.invalid','https://secure.example.invalid/path']){
    env.RNX_VAULT_ORIGIN=value;
    assert.doesNotMatch((await page('/taleplerim/')).headers.get('Content-Security-Policy'),/secure\.example|auth\.example/);
  }
});

async function expiredRenewal(){
  const f=setup();
  const {order}=await f.info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'});
  f.pos.result=period({renewing:true});
  await f.info();
  const end=now()-60;
  f.db.prepare('UPDATE ops_memberships SET period_end=?,checked_at=0').bind(end).run();
  f.pos.result={state:'pending',renewing:true,billingStatus:'failed',billingDeadline:end+15*86400,retryAt:end+86400};
  return {...f,order};
}

test('Tahsil edilemeyen otomatik yenileme ücretsiz haklara döner ve tek siparişten kapatılabilir',async()=>{
  const {db,pos,calls,info,order}=await expiredRenewal();
  const failed=await info();
  assert.equal(failed.plan,'free');
  assert.equal(failed.renewing,true);
  assert.equal(failed.order.key,order.key);
  assert.equal(failed.order.url,null);
  assert.equal(failed.order.billingStatus,'failed');
  assert.equal(failed.order.billingDeadline,pos.result.billingDeadline);
  assert.equal(failed.order.retryAt,pos.result.retryAt);
  assert.ok(!failed.order.canRequestRetry);
  await assert.rejects(info('membership-retry',{key:order.key,confirm:true}),{publicStatus:409});
  assert.ok(!calls.some(c=>c.action==='retry'));
  assert.equal((await info('read')).order.billingStatus,'checking');
  await assert.rejects(info('membership-start',{...plus,recurring:true,renewalProvider:'rnx'}),{publicStatus:409});
  assert.equal(calls.filter(c=>c.action==='start').length,1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_memberships')).n,1);
  pos.result={state:'cancelled',renewing:false};
  const result=await info('membership-cancel',{key:order.key,confirm:true});
  assert.equal(result.order,null);
  assert.equal(result.renewing,false);
});

test('Eski sağlayıcısız Plus işlemi yalnız POS tahsilat olmadığını doğruladığında yeni onaya açılır',async()=>{
  const {db,info,calls,pos}=setup();
  const key=crypto.randomUUID(),consentAt=now()-105*3600;
  db.prepare(`INSERT INTO ops_memberships(order_key,phone,plan,amount_minor,consent_at,auto_requested,state)
    VALUES(?,?,'plus',7900,?,1,'review')`).bind(key,owner,consentAt).run();
  pos.capabilities={renewalProvider:'paytr'};
  pos.result={state:'review'};
  const original=await info();
  assert.equal(original.order.canRequestRetry,true);
  assert.equal(original.order.renewalProvider,undefined);
  assert.equal(original.order.url,null);
  assert.equal(calls.at(-1).recheck,undefined);
  const retry={key,confirm:true};
  for(const input of [{key},{key,confirm:'true'},{...retry,plan:'gold'},{...retry,key:crypto.randomUUID()}])
    await assert.rejects(info('membership-retry',input),{publicStatus:409});
  assert.equal(calls.length,1);
  const checked=await info('membership-recheck');
  assert.equal(checked.order.state,'review');
  assert.deepEqual(calls.at(-1),{action:'status',key,plan:'plus',amountMinor:7900,recurring:true,origin,consentAt,recheck:true});
  for(const state of ['review','pending']){
    pos.result={state};
    const locked=await info('membership-retry',retry);
    assert.equal(locked.order.key,key);
    assert.equal(locked.order.state,state);
    assert.equal(locked.retryPlan,undefined);
    assert.equal(locked.order.url,null);
    assert.deepEqual(calls.at(-1),{action:'retry',key,plan:'plus',amountMinor:7900,recurring:true,origin,consentAt});
  }
  const auto={...plus,recurring:true,renewalProvider:'paytr'};
  await assert.rejects(info('membership-start',auto),{publicStatus:409});
  pos.offline=true;
  for(const action of ['membership-retry','membership-recheck'])
    await assert.rejects(info(action,retry),{publicStatus:503});
  pos.offline=false;
  for(const result of [{state:'unavailable'},period({amountMinor:1}),{state:'failed',url}]){
    pos.result=result;
    await assert.rejects(info('membership-retry',retry),{publicStatus:503});
  }
  assert.equal((await one(db,'SELECT count(*) n FROM ops_memberships')).n,1);
  pos.result={state:'failed'};
  const released=await info('membership-retry',retry);
  assert.equal(released.order,null);
  assert.equal(released.retryPlan,'plus');
  assert.equal(released.renewalProvider,'paytr');
  assert.equal((await info()).retryPlan,'plus');
  assert.ok(!calls.some(c=>c.action==='start'));
  await assert.rejects(info('membership-start',{...auto,consent:false}),{publicStatus:422});
  pos.result={state:'open',url};
  const fresh=await info('membership-start',auto);
  assert.notEqual(fresh.order.key,key);
  assert.equal(fresh.order.renewalProvider,'paytr');
  assert.equal(calls.at(-1).verifiedPhone,owner);
  assert.equal(calls.filter(c=>c.action==='start').length,1);
  await assert.rejects(info('membership-retry',retry),{publicStatus:409});
  assert.equal((await one(db,'SELECT count(*) n FROM ops_memberships')).n,2);
});

test('Yeniden deneme sırasında gelen ödeme geçerlidir, kapanan ilk bağlantı ise yeniden kullanılmaz',async()=>{
  for(const terminal of ['cancelled','paid']){
    const {info,pos,db,calls}=setup();
    const {order}=await info('membership-start',plus);
    pos.result=terminal==='paid'?period():{state:terminal};
    const result=await info('membership-retry',{key:order.key,confirm:true});
    assert.equal((await one(db,'SELECT checkout FROM ops_memberships WHERE order_key=?',order.key)).checkout,null);
    assert.equal(calls.filter(c=>c.action==='start').length,1);
    if(terminal==='paid'){
      assert.equal(result.plan,'plus');
      assert.equal(result.retryPlan,undefined);
      assert.ok(!result.order.canRequestRetry);
      await assert.rejects(info('membership-retry',{key:order.key,confirm:true}),{publicStatus:409});
      await assert.rejects(info('membership-start',plus),{publicStatus:409});
    }else{
      assert.equal(result.order,null);
      assert.equal(result.retryPlan,'plus');
      pos.result={state:'open',url:url.replace('a'.repeat(32),'b'.repeat(32))};
      const fresh=await info('membership-start',plus);
      assert.notEqual(fresh.order.key,order.key);
      assert.notEqual(fresh.order.url,order.url);
    }
  }
});

test('Yenileme durdurulduktan sonra bekleyen bankaya ikinci ödeme gönderilmez ve geç onay dönemi açar',async()=>{
  const {pos,calls,info,order}=await expiredRenewal();
  pos.result={...pos.result,billingStatus:'pending',retryAt:null};
  const original=pos.result;
  assert.equal((await info()).order.billingStatus,'pending');
  pos.result={state:'pending',renewing:false};
  const stopped=await info('membership-cancel',{key:order.key,confirm:true});
  assert.equal(stopped.renewing,false);
  assert.equal(stopped.order.billingStatus,'stopped');
  assert.equal(stopped.order.url,null);
  assert.equal(stopped.plan,'free');
  pos.result=original;
  assert.equal((await info()).order.billingStatus,'stopped');
  await assert.rejects(info('membership-start',plus),{publicStatus:409});
  pos.result=period({renewing:false,periodStart:now()});
  const paid=await info();
  assert.equal(paid.plan,'plus');
  assert.equal(paid.renewing,false);
  assert.equal(paid.order.key,order.key);
  assert.equal(paid.order.billingStatus,undefined);
  assert.equal(calls.filter(c=>c.action==='start').length,1);
});

test('Kesinleşmeyen sonuç, geçersiz tarih veya kesinti yeni bir ödeme bağlantısı açamaz',async()=>{
  const {pos,info}=await expiredRenewal();
  const expected=pos.result;
  for(const patch of [{retryAt:expected.billingDeadline},{billingDeadline:now()+16*86400},{url},
    {billingStatus:'paid'},{state:'open',url}]){
    pos.result={...expected,...patch};
    const result=await info();
    assert.equal(result.order.billingStatus,'checking');
    assert.equal(result.order.url,null);
    assert.equal(result.order.billingDeadline,undefined);
    assert.equal(result.renewing,true);
  }
  pos.offline=true;
  assert.equal((await info()).order.billingStatus,'checking');
  pos.offline=false;
  pos.result={...expected,retryAt:null};
  assert.equal((await info()).order.retryAt,null);
  pos.result={state:'cancelled',renewing:false};
  assert.equal((await info()).order,null);
});

test('RNX kasası paket ve tutar eşleşmesi ister, tek çekim kullanılamasa da çalışabilir',async()=>{
  const {info,env,calls,pos}=setup();
  pos.enabled=false;
  pos.capabilities={recurringPlans:[{plan:'plus',amountMinor:7900},{plan:'gold',amountMinor:100}]};
  const caps=await info();
  assert.equal(caps.enabled,true);
  assert.equal(caps.oneTimeAvailable,false);
  assert.deepEqual(caps.plans.map(p=>p.recurringAvailable),[true,false,false]);
  const order={...plus,recurring:true,renewalProvider:'rnx'};
  await assert.rejects(info('membership-start',plus),{publicStatus:503});
  await assert.rejects(info('membership-start',{...order,plan:'gold',amountMinor:29900}),{publicStatus:503});
  await assert.rejects(info('membership-start',{...order,verifiedPhone:other}),{publicStatus:422});
  const live=env.RNX_VAULT_ORIGIN;
  for(const invalid of [undefined,'https://rnx-kasa-test.dilsaz.workers.dev','https://kasa-test.payment.rnxyardim.com']){
    env.RNX_VAULT_ORIGIN=invalid;
    await assert.rejects(info('membership-start',order),{publicStatus:503});
  }
  env.RNX_VAULT_ORIGIN=live;
  pos.capabilities.renewalProvider='other';
  await assert.rejects(info('membership-start',order),{publicStatus:503});
  assert.equal(calls.length,0);
  pos.capabilities.renewalProvider='rnx';
  const answer=await info('membership-start',order);
  assert.equal(answer.order.url,url);
  assert.equal(calls[0].verifiedPhone,owner);
  assert.equal(calls[0].renewalProvider,'rnx');
  assert.ok(!JSON.stringify(answer).includes(owner));
  await info();
  assert.ok(!('verifiedPhone' in calls.at(-1)));
});

test('PayTR için kasa adresi gerekmez, yalnızca seçili sağlayıcı ve oturumdaki numara ilk talimata iletilir',async()=>{
  const {env,db,pos,calls}=setup();
  delete env.RNX_VAULT_ORIGIN;
  pos.capabilities={renewalProvider:'paytr',recurringPlans:[{plan:'plus',amountMinor:7900,secret:'not-public'}]};
  const session=uuid()+uuid();
  db.prepare('INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+300)').bind(await hash(session),other,uuid()).run();
  const post=async(action,payload={},expected=200)=>{
    const response=await operations(new Request(origin+'/api/merkez/'+action,{
      method:'POST',headers:{Cookie:'__Host-rnx-account='+session,Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    }),{domain:rootHost},env,new Map());
    assert.equal(response.status,expected);
    return (await response.json()).membership;
  };
  const caps=await post('membership');
  assert.deepEqual(pos.lastRequest,{action:'capabilities',renewalProvider:'auto',vaultOrigin:null});
  assert.equal(caps.renewalProvider,'paytr');
  assert.deepEqual(caps.plans.map(p=>p.recurringAvailable),[true,false,false]);
  const auto={...plus,recurring:true,renewalProvider:'paytr'};
  for(const patch of [{renewalProvider:undefined},{renewalProvider:'auto'},{renewalProvider:'other'},
    {verifiedPhone:owner},{consent:false},{recurring:false}])
    await post('membership-start',{...auto,...patch},422);
  await post('membership-start',{...auto,renewalProvider:'rnx'},409);
  assert.equal(calls.length,0);
  const result=await post('membership-start',auto);
  assert.equal(result.order.renewalProvider,'paytr');
  assert.doesNotMatch(JSON.stringify(result),/verifiedPhone|9050000000|not-public|vaultOrigin/);
  assert.equal(calls[0].action,'start');
  assert.equal(calls[0].verifiedPhone,other);
  assert.equal(calls[0].renewalProvider,'paytr');
  await post('membership');
  pos.result={state:'cancelled'};
  await post('membership-cancel',{key:result.order.key,confirm:true});
  assert.deepEqual(calls.slice(1).map(c=>c.action),['status','cancel']);
  for(const call of calls.slice(1)){
    assert.equal(Object.hasOwn(call,'verifiedPhone'),false);
    assert.equal(Object.hasOwn(call,'renewalProvider'),false);
  }
});

test('Sağlayıcı değişikliği önceki onayı devralamaz. Belirsiz başlangıç aynı sağlayıcı ve anahtarla sorgulanır',async()=>{
  const {env,db,pos,calls,info}=setup();
  const auto={...plus,recurring:true,renewalProvider:'paytr'};
  pos.capabilities={renewalProvider:'paytr'};
  assert.equal((await info()).renewalProvider,'paytr');
  pos.capabilities.renewalProvider='rnx';
  await assert.rejects(info('membership-start',auto),{publicStatus:409});
  assert.equal(calls.length,0);
  pos.capabilities.renewalProvider='paytr';
  pos.offline=true;
  const first=await info('membership-start',auto);
  assert.equal(first.order.state,'starting');
  assert.equal((await one(db,'SELECT renewal_provider FROM ops_memberships')).renewal_provider,'paytr');
  pos.capabilities.renewalProvider='rnx';
  pos.offline=false;
  await assert.rejects(info('membership-start',{...auto,renewalProvider:'rnx'}),{publicStatus:409});
  db.prepare('UPDATE ops_memberships SET checked_at=0').run();
  await syncMemberships(env);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(calls[1].renewalProvider,'paytr');
  const current=await info();
  assert.equal(current.order.key,first.order.key);
  assert.equal(current.order.renewalProvider,'paytr');
  assert.equal(current.renewalProvider,'rnx');
});

test('Eksik sağlayıcı veya eski POS yanıtı otomatik ödeme seçeneği açamaz',async()=>{
  const {info,pos,calls}=setup();
  for(const capabilities of [{renewalProvider:undefined,recurringPlans:undefined},{renewalProvider:'auto'},
    {renewalProvider:'other'},{renewalProvider:'paytr',recurringPlans:null},{enabled:undefined},
    {renewalProvider:'paytr',recurringPlans:[{plan:'plus',amountMinor:9000}]}]){
    pos.capabilities=capabilities;
    const caps=await info();
    assert.equal(caps.renewalProvider,undefined);
    assert.equal(caps.recurringAvailable,false);
    await assert.rejects(info('membership-start',{...plus,recurring:true,renewalProvider:'paytr'}),{publicStatus:503});
  }
  assert.equal(calls.length,0);
  await info('membership-start',plus);
  assert.equal(calls[0].recurring,false);
  assert.equal(Object.hasOwn(calls[0],'renewalProvider'),false);
  assert.equal(Object.hasOwn(calls[0],'verifiedPhone'),false);
});

test('Sağlayıcı kaydı bulunmayan eski talimat yeniden başlatılmaz, durum ve iptal korunur',async()=>{
  const {env,db,info,calls,pos}=setup();
  const key=crypto.randomUUID();
  db.prepare("INSERT INTO ops_memberships(order_key,phone,plan,amount_minor,consent_at,auto_requested,state) VALUES(?,?,'plus',7900,unixepoch(),1,'starting')").bind(key,owner).run();
  pos.result={state:'unavailable'};
  await syncMemberships(env);
  assert.equal((await info()).order.state,'starting');
  pos.result=period({renewing:true});
  const active=await info();
  assert.equal(active.renewing,true);
  assert.equal(active.order.renewalProvider,undefined);
  pos.result=period();
  const cancelled=await info('membership-cancel',{key,confirm:true});
  assert.equal(cancelled.renewing,false);
  assert.equal(cancelled.plan,'plus');
  assert.deepEqual(calls.map(c=>c.action),['status','status','status','cancel']);
  assert.doesNotMatch(JSON.stringify(calls),/verifiedPhone|renewalProvider/);
});

test('Üyelik aktarımı açık sipariş ve kullanıcıya bağlıdır, yalnızca tek kullanımlık kod tarayıcıya döner',async()=>{
  const {env,db,pos,info}=setup();
  pos.capabilities={renewalProvider:'paytr'};
  const tickets=[],ticket='a1'.repeat(32);
  env.PAYMENTS.prefill=async fields=>{tickets.push(fields);return {ticket};};
  const cookie=async phone=>{
    const token=uuid()+uuid();
    db.prepare('INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+600)').bind(await hash(token),phone,uuid()).run();
    return '__Host-rnx-account='+token;
  };
  const session=await cookie(owner),stranger=await cookie(other);
  for(const id of [1,2,3]){
    db.prepare('UPDATE ops_jobs SET name=?,address=?,lat=37.34343,lon=35.23123 WHERE id=?')
      .bind('Örnek '+id,'Mahalle '+id,id).run();
    db.prepare('INSERT INTO request_emails VALUES(?,?)').bind('form:'+id,'test'+id+'@example.org').run();
  }
  const open=(body,Cookie=session,Origin=origin)=>operations(new Request(origin+'/api/merkez/membership-checkout',{
    method:'POST',headers:{Origin,Cookie},body:new URLSearchParams(body)
  }),{domain:rootHost},env,new Map());
  const {order}=await info('membership-start',{...plus,recurring:true,renewalProvider:'paytr'});
  const form={key:order.key,ref:'100001'};
  assert.equal((await open(form,'')).headers.get('Location'),origin+'/taleplerim/');
  assert.equal((await open(form,stranger)).status,409);
  assert.equal((await open(form,session,'https://other.example.org')).status,403);
  assert.equal((await open({...form,name:'Geçersiz'})).status,422);
  assert.equal((await open({...form,renew:'1'})).status,422);
  assert.equal((await open({...form,ref:'abc'})).status,422);
  assert.equal((await open({...form,key:'other'})).status,409);
  assert.equal(tickets.length,0);
  const response=await open(form);
  const html=await response.text();
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  assert.equal(response.headers.get('Referrer-Policy'),'strict-origin');
  assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors 'none'; form-action https:\/\/payment\.rnxyardim\.com; script-src 'nonce-/);
  assert.ok(html.includes('method="post" action="'+url+'/prefill"'));
  assert.ok(html.includes('name="ticket" value="'+ticket+'"'));
  assert.match(html,/name="renew" value="1"/);
  assert.doesNotMatch(html,/Örnek|Mahalle|9050|example\.org|37\.34343|35\.23123|script src|localStorage|sessionStorage/);
  assert.deepEqual(tickets[0],{tenant:'rnxyardim',origin,paymentId:url.slice(-32),phone:owner,
    name:'Örnek 1',email:'test1@example.org',address:'Mahalle 1'});
  await open({key:order.key});
  assert.equal(tickets.at(-1).name,'Örnek 2');
  for(const ref of ['100003','123456']){
    await open({...form,ref});
    assert.equal(tickets.at(-1).name,'');
    assert.equal(tickets.at(-1).address,'');
    assert.equal(tickets.at(-1).email,'');
  }
  db.prepare("UPDATE ops_jobs SET verified=0 WHERE id=2").run();
  db.prepare("UPDATE ops_jobs SET address='37.121, 35.4321' WHERE id=1").run();
  await open({key:order.key});
  assert.equal(tickets.at(-1).name,'Örnek 1');
  assert.equal(tickets.at(-1).address,'');
  const count=tickets.length;
  pos.result={state:'pending'};
  await info();
  assert.equal((await open(form)).status,409);
  assert.equal(tickets.length,count);
});

test('Tek seferlik paket yenileme istemez ve bilet alınamazsa normal ödeme ekranı açılır',async()=>{
  const {db,env,info}=setup();
  const session=uuid()+uuid();
  db.prepare('INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+300)').bind(await hash(session),owner,uuid()).run();
  const {order}=await info('membership-start',plus);
  const launch=()=>operations(new Request(origin+'/api/merkez/membership-checkout',{
    method:'POST',headers:{Cookie:'__Host-rnx-account='+session,Origin:origin},body:new URLSearchParams({key:order.key})
  }),{domain:rootHost},env,new Map());
  env.PAYMENTS.prefill=async()=>({ticket:'c'.repeat(64)});
  const html=await (await launch()).text();
  assert.match(html,/name="ticket"/);
  assert.doesNotMatch(html,/renew/);
  for(const response of [undefined,async()=>({ticket:'bogus'}),async()=>{throw Error('offline');}]){
    env.PAYMENTS.prefill=response;
    const reply=await launch();
    assert.equal(reply.status,303);
    assert.equal(reply.headers.get('Location'),url);
  }
});
