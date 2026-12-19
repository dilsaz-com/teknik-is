import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {transportApi} from '../src/transport.js';
import {syncLegacy} from '../src/ops-data.js';

const domain='cekici.rnxyardim.com',origin='https://'+domain;
const site={domain,serviceId:'cekici',serviceName:'Çekici',regionName:'Adana',quoteFields:[]};
const phone='05000000000',paymentId='a'.repeat(32);
const fixed={from:[36.9914,35.3213],to:[37.0294,35.2542]};
const long={...fixed,to:[36.812,34.641]};
const slot=new Date(Date.now()+86400000*2).toISOString().slice(0,16);

function fixture(options={}){
  const charges=[],receipts=[],links=[];
  let code,state={state:'open',paymentId,url:'https://payment.rnxyardim.com/pay/'+paymentId};
  const env=localTransportEnv({RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1',TRANSPORT_SMS_SECRET:'local-only-'.repeat(4),
    PAYMENTS:{
      sendCode:async item=>{code=item.code;return true;},
      sendReceipt:async item=>{receipts.push(item);return true;},
      order:async input=>{charges.push(input);return state;},
      customer:async input=>{if(input.action==='attach')links.push(input);return {customerId:'b'.repeat(32)};}
    },...options},true);
  const db=env.METRICS_DB;
  const call=async(action,body,cookie)=>{
    const response=await transportApi(new Request(origin+'/api/tasima/'+action,{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},
      body:JSON.stringify(body)}),site,env);
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const read=async(...args)=>{
    const reply=await call(...args);
    assert.equal(reply.status,200,JSON.stringify(reply.data));
    return reply;
  };
  const proof=async(purpose='talep')=>{
    const {data}=await read('sms',{purpose,phone});
    return {smsChallenge:data.challenge,smsCode:code};
  };
  const draft=async(serviceMode,route=fixed)=>{
    const {data}=await read('fiyat',route);
    return {...route,...data,phone,pickup:'Alış adresi',dropoff:'Bırakış adresi',key:crypto.randomUUID(),serviceMode,
      ...(serviceMode==='deferred'?{confirmedTotalMinor:data.deferredMinor}:{})};
  };
  return {env,call,read,proof,draft,db,receipts,charges,links,setState:v=>{state=v;}};
}

test('Ücretsiz taşıma teklifinde SMS ve randevu, ücretsiz kayıt ekip yönlendirmez',async t=>{
  const mail=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{mail.push(JSON.parse(init.body).text);return Response.json({id:'local'});});
  const {call,read,draft,proof,db,receipts,charges}=fixture({RESEND_API_KEY:'local',LEAD_TO_EMAIL:'mail@example.invalid'});
  db.prepare('INSERT INTO ops_rates(site,auto) VALUES(?,1)').bind(domain).run();
  db.prepare(`INSERT INTO ops_partners(phone,name,service,address,lat,lon,status,available,active_until)
    VALUES('905000000001','Deneme','cekici','Alış',36.9914,35.3213,'onay',1,unixepoch()+900)`).run();
  const order={...await draft('free'),appointment:slot,email:'customer@example.org'};
  assert.equal((await call('talep',order)).status,401);
  assert.equal((await call('talep',{...order,appointment:'2001-05-01T10:00'})).status,422);
  assert.equal((await call('talep',{...order,appointment:[]})).status,422);
  assert.equal((await call('odeme',order)).status,409);
  assert.equal((await call('talep',{...order,policyOrder:{version:'x'}})).status,422);
  const {data,cookie}=await read('talep',{...order,...await proof()});
  assert.equal(data.state,'callback');
  assert.equal(data.summary.serviceMode,'free');
  assert.equal(data.finalMinor,null);
  assert.equal(data.paidMinor,0);
  const job=db.prepare('SELECT * FROM ops_jobs').first();
  assert.equal(job.amount,null);
  assert.equal(job.method,'quote');
  assert.equal(job.appointment,slot);
  assert.equal(job.partner,null);
  assert.equal(job.stage,'yeni');
  assert.equal(db.prepare('SELECT email FROM request_emails').first().email,order.email);
  assert.equal((await read('talep',order,cookie)).data.reference,data.reference);
  assert.equal((await call('talep',{...order,appointment:''},cookie)).status,409);
  assert.equal((await call('talep',{...order,serviceMode:'deferred',confirmedTotalMinor:216000},cookie)).status,409);
  assert.equal((await call('odeme',{...order,serviceMode:'guaranteed'},cookie)).status,409);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_jobs').first().n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM transport_orders').first().n,0);
  assert.equal(charges.length,0);
  assert.equal(receipts.length,1);
  assert.equal(mail.length,1);
  assert.match(mail[0],/Ücretsiz teklif talebi/);
  assert.ok(mail[0].includes(slot.replace('T',' ')));
});

test('Hizmet sonunda %20 fark dahil toplam açıkça onaylanmadan kayda geçmez',async()=>{
  const {db,draft,read,proof,call,charges}=fixture();
  const order=await draft('deferred');
  assert.equal(order.price,1800);
  assert.equal(order.deferredMinor,216000);
  assert.deepEqual(order.serviceModes,['guaranteed','free','deferred']);
  for(const change of [{confirmedTotalMinor:null},{confirmedTotalMinor:180000},{price:1},{serviceMode:'unknown'}])
    assert.equal((await call('talep',{...order,...change})).status,409);
  assert.equal((await call('talep',{...order,insurance:{version:'test'}})).status,422);
  assert.equal((await call('talep',order)).status,401);
  assert.equal(db.prepare('SELECT count(*) n FROM transport_request_choices').first().n,0);
  const {data,cookie}=await read('talep',{...order,...await proof()});
  assert.equal(data.state,'later');
  assert.equal(data.finalMinor,216000);
  assert.equal(data.paidMinor,0);
  assert.equal(data.summary.baseMinor,180000);
  const job=db.prepare('SELECT * FROM ops_jobs').first();
  assert.equal(job.method,'later');
  assert.equal(job.amount,216000);
  assert.equal(job.collected,0);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_service_fees').first().n,0);
  assert.equal(charges.length,0);
  db.prepare('UPDATE transport_tariff SET first_price=2000,revision=revision+1').run();
  assert.deepEqual((await read('talep',order,cookie)).data,data);
  assert.equal((await call('talep',{...order,confirmedTotalMinor:240000},cookie)).status,409);
  const updated=await call('talep',{...order,key:crypto.randomUUID()},cookie);
  assert.equal(updated.status,409);
  assert.equal(updated.data.quote.deferredMinor,240000);
  assert.equal((await call('kart',{key:order.key})).status,404);
});

test('Belirsiz fiyat için vadeli satış yok, geri arama ücretsiz olabilir',async()=>{
  const {call,read,proof,draft,charges,db}=fixture();
  const order=await draft('deferred',long);
  assert.equal(order.price,null);
  assert.ok(!order.serviceModes.includes('deferred'));
  assert.equal((await call('talep',{...order,confirmedTotalMinor:120000})).status,409);
  const {data}=await read('talep',{...order,serviceMode:'free',...await proof()});
  assert.equal(data.finalMinor,null);
  assert.equal(db.prepare('SELECT method FROM ops_jobs').first().method,'quote');
  assert.equal(charges.length,0);
});

test('Garantili sipariş seçim ve randevusu sabittir, ödeme onaylanana kadar bekler',async()=>{
  const {env,call,read,proof,draft,db,charges,links,setState}=fixture();
  const order={...await draft('guaranteed'),appointment:slot};
  const key={key:order.key};
  assert.equal((await call('talep',order)).status,409);
  const {data,cookie}=await read('odeme',{...order,...await proof('odeme')});
  assert.equal(data.summary.remainingMinor,80000);
  assert.equal(data.summary.appointment,slot);
  assert.equal((await call('odeme',{...order,appointment:''},cookie)).status,409);
  await read('kart',key);
  assert.equal(links.length,0);
  await read('kart',key,cookie);
  assert.equal(charges.at(-1).cardMinor,100000);
  assert.deepEqual(links,[{action:'attach',phone:'905000000000',origin,tenant:'rnxyardim',paymentId}]);
  for(const mode of ['free','deferred'])assert.equal((await call('talep',{...order,serviceMode:mode},cookie)).status,409);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_jobs').first().n,0);
  env.RNX_FLEX_SERVICE='0';
  setState({state:'paid',paymentId,paidMinor:100000});
  const result=(await read('durum',key)).data;
  assert.equal(result.summary.serviceMode,'guaranteed');
  assert.equal(result.summary.appointment,slot);
  assert.equal(result.paidMinor,100000);
  const job=db.prepare('SELECT * FROM ops_jobs').first();
  assert.equal(job.amount,180000);
  assert.equal(job.appointment,slot);
  assert.equal((await call('talep',{...order,serviceMode:'free'})).status,409);
  assert.deepEqual((await read('durum',key)).data,result);
});

test('Aynı anahtar için çakışan seçimlerden tek talep oluşturulur, geciken operasyon kaydı doğru seçenekle tamamlanır',async()=>{
  const {db,read,call,draft,proof}=fixture();
  const first=await draft('free');
  const {cookie}=await read('talep',{...first,...await proof()});
  const order=await draft('deferred');
  const replies=await Promise.all([call('talep',order,cookie),call('talep',{...order,serviceMode:'free'},cookie)]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  assert.equal(db.prepare('SELECT count(*) n FROM transport_requests').first().n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM ops_jobs').first().n,2);
  const deferred={...await draft('deferred'),appointment:slot};
  const {data}=await read('talep',deferred,cookie);
  db.prepare('DELETE FROM ops_job_options').run();
  db.prepare('DELETE FROM ops_jobs').run();
  await syncLegacy(db,new Map([[domain,site]]));
  const recovery=db.prepare("SELECT * FROM ops_jobs WHERE appointment=?").bind(slot).first();
  assert.ok(data.reference.endsWith(recovery.ref));
  assert.equal(recovery.amount,216000);
  assert.equal(recovery.method,'later');
  assert.equal(recovery.stage,'yeni');
});

test('Önceki ödeme ekranı, açıkça onaylanmış servis ücretiyle devam eder ve açık eski siparişin koşulları değişmez',async()=>{
  const {env,call,read,draft,proof,charges,setState}=fixture({RNX_FLEX_SERVICE:'0'});
  const cached=await draft(),pending=await draft();
  assert.equal(cached.serviceModes,undefined);
  const {cookie}=await read('odeme',{...pending,...await proof('odeme')});
  env.RNX_FLEX_SERVICE='1';
  const old=await read('kart',{key:pending.key},cookie);
  assert.equal(old.data.summary.serviceMode,undefined);
  assert.equal(charges.at(-1).cardMinor,100000);
  assert.equal((await call('odeme',{...cached,serviceFeeMinor:undefined},cookie)).status,409);
  const staged=await read('odeme',cached,cookie);
  assert.equal(staged.data.summary.serviceMode,'guaranteed');
  assert.equal((await read('odeme',cached,cookie)).data.summary.serviceMode,'guaranteed');
  setState({state:'paid',paidMinor:100000,paymentId});
  const receipt=(await read('durum',{key:pending.key})).data;
  assert.equal(receipt.summary.remainingMinor,80000);
  assert.equal(receipt.summary.serviceMode,undefined);
});
