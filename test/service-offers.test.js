import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {operations} from '../src/operations.js';
import {createWorker} from '../src/edge.js';
import {controlHost,rootHost,hash,one,run,saveInquiry,importTransport} from '../src/ops-data.js';
import {confirmOffer,syncOffers,syncOfferSms} from '../src/service-offers.js';

const site={domain:'sihhi-tesisat.rnxyardim.com',serviceId:'sihhi-tesisat',serviceName:'Tesisat',regionName:'Adana'};
const routes=new Map([[site.domain,site]]);
const paymentId='f'.repeat(32),url='https://payment.rnxyardim.com/pay/'+paymentId;
const paid={state:'paid',paymentId,paidMinor:100000,refundedMinor:0,refundPendingMinor:0};
const price=180003,note='Bağlantı değişimi ve işçilik';
const refusal=[403,404,409,422];
async function setup(mode='free'){
  const calls=[],checks=[],grants=[],messages=[];
  const remote={state:'open',url,paymentId};
  const env=localTransportEnv({
    METRICS_ADMIN_SHA256:await hash('test-password'),RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1',
    TRANSPORT_SMS_SECRET:'test'.repeat(12),
    PAYMENTS:{
      async service(data){
        calls.push(data);
        if(data.action==='cancel'&&['open','failed','selecting'].includes(remote.state))remote.state='cancelled';
        return {...remote};
      },
      async feeStatus(data){checks.push(data);return {...remote};},
      async wallet(data){grants.push(data);return {enabled:true,grant:'verified-owner-grant'};},
      async sendReceipt(data){messages.push(data);return true;}
    }
  },true);
  const db=env.METRICS_DB;
  const call=(host,headers={})=>async(action,data={},expected=200)=>{
    const origin='https://'+host;
    const response=await operations(new Request(origin+'/api/merkez/'+action,{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)}),site,env,routes);
    const result=await response.json();
    assert.ok([expected].flat().includes(response.status),action+' '+response.status+' '+(result.message||''));
    return result;
  };
  const account=async(phone,token)=>{
    await run(db,'INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+900)',await hash(token),phone,token);
    return call(rootHost,{Cookie:'__Host-rnx-account='+token});
  };
  const admin=call(controlHost,{Authorization:'Basic '+btoa('admin:test-password')});
  const customer=await account('905000000000','a'.repeat(64)),other=await account('905000000001','b'.repeat(64));
  const request={name:'Test',contact:'05000000000',verified:true,email:'test@example.org',message:'Musluk sızıntısı',
    quantity:1,location:{label:'Seyhan',lat:37,lon:35},urgent:false,callback:false,consent:false,slot:'',
    promo:'',serviceMode:mode,choiceKey:crypto.randomUUID(),baseMinor:price,totalMinor:mode==='free'?null:216004};
  const {id,ref,source_key}=await saveInquiry(env,site,request);
  const detail=async()=>(await admin('detail',{id})).job;
  const mine=async()=>(await customer('mine')).jobs[0];
  const publish=async(totalMinor=price,commissionBps)=>{
    await admin('offer-publish',{id,revision:(await detail()).revision,totalMinor,note,commissionBps});
    const {offer}=await detail();
    assert.equal(offer.status,'offered');
    return {id,offerId:offer.id};
  };
  const count=async()=> (await one(db,'SELECT COUNT(*) AS n FROM ops_service_fees')).n;
  return {env,db,id,ref,source_key,customer,other,admin,guest:call(rootHost),detail,mine,publish,count,
    remote,calls,checks,grants,messages};
}
const accept=(offer,totalMinor=price)=>({...offer,totalMinor,accept:true});

test('Yalnızca doğrulanmış ve fiyatı belirlenmemiş açık ücretsiz taleplere teklif gönderilebilir',async()=>{
  const {id,admin,db,customer,detail,mine,publish,calls}=await setup();
  const data={id,revision:1,totalMinor:price,note};
  assert.equal((await detail()).offer,null);
  assert.equal((await mine()).offer,null);
  for(const patch of [{totalMinor:99999},{totalMinor:100000001},{totalMinor:100000.5},{totalMinor:'180003'},{note:'a'.repeat(401)}]){
    await admin('offer-publish',{...data,...patch},422);
  }
  await customer('offer-publish',data,refusal);
  await admin('offer-publish',{...data,revision:99},409);
  await run(db,'UPDATE ops_jobs SET verified=0 WHERE id=?',id);
  await admin('offer-publish',data,refusal);
  await run(db,"UPDATE ops_jobs SET verified=1,stage='iptal' WHERE id=?",id);
  await admin('offer-publish',data,refusal);
  await run(db,"UPDATE ops_jobs SET stage='yeni',amount=120000 WHERE id=?",id);
  await admin('offer-publish',data,refusal);
  await run(db,"UPDATE ops_jobs SET amount=NULL,partner=1 WHERE id=?",id);
  await admin('offer-publish',data,refusal);
  await run(db,"UPDATE ops_jobs SET partner=NULL WHERE id=?",id);
  const offer=await publish();
  const board=await admin('board');
  for(const job of [await mine(),await detail(),board.jobs[0]]){
    assert.equal(job.offer.id,offer.offerId);
    assert.equal(job.offer.status,'offered');
    assert.equal(job.offer.note,note);
    assert.equal(job.offer.totalMinor,price);
    assert.equal(job.offer.feeMinor,100000);
    assert.equal(job.offer.remainingMinor,80003);
    assert.equal(job.amount,null);
  }
  assert.equal(board.offerMetrics.sent,1);
  assert.equal(board.offerMetrics.converted,0);
  const revision=(await detail()).revision;
  await admin('offer-publish',data,409);
  await admin('update',{id,revision,stage:'plan',amount:200000,notes:''},refusal);
  assert.equal((await detail()).amount,null);
  assert.equal(calls.length,0);
  const later=await setup('deferred');
  await later.admin('offer-publish',{...data,id:later.id},refusal);
});

test('Teklif yalnızca oturum sahibinindir, tutar ve onay ödeme çağrısından önce doğrulanır',async()=>{
  const {customer,other,guest,publish,admin,detail,calls,count}=await setup();
  const offer=await publish(),data=accept(offer);
  await guest('offer-start',data,401);
  for(const action of ['offer-start','offer-decline','offer-status','offer-cancel']){
    await other(action,action==='offer-start'?data:offer,404);
  }
  for(const patch of [{accept:false},{accept:1},{totalMinor:price-1},{totalMinor:undefined}]){
    await customer('offer-start',{...data,...patch},422);
  }
  await customer('offer-start',{...data,offerId:offer.offerId+1},409);
  await admin('offer-withdraw',{...offer,revision:(await detail()).revision});
  assert.equal((await detail()).offer.status,'withdrawn');
  await customer('offer-start',data,409);
  const replacement=await publish(price+1000);
  assert.notEqual(offer.offerId,replacement.offerId);
  await customer('offer-start',data,409);
  await customer('offer-decline',offer,409);
  assert.equal((await customer('offer-decline',replacement)).state,'declined');
  assert.equal((await detail()).offer.status,'declined');
  assert.equal(calls.length,0);
  assert.equal(await count(),0);
});

test('Başlatılan teklif sırasında fiyat değişmez, bankada bekleyen işlem iptal edilemez',async()=>{
  const {customer,admin,detail,publish,calls,grants,remote,mine,count}=await setup();
  const offer=await publish();
  const opened=await customer('offer-start',accept(offer));
  assert.equal(opened.state,'open');
  assert.equal(opened.url,url);
  assert.equal(opened.paymentId,paymentId);
  assert.equal(opened.grant,'verified-owner-grant');
  assert.equal(grants[0].phone,'905000000000');
  assert.equal((await mine()).offer.status,'checkout');
  const {key}=calls[0];
  assert.match(key,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  assert.deepEqual(calls[0],{key,origin:'https://'+site.domain,service:site.serviceId,totalMinor:price,action:'card',portal:true});
  assert.ok(!JSON.stringify([opened,await mine(),await detail()]).includes(key));
  const revision=(await detail()).revision;
  await admin('update',{id:offer.id,revision,stage:'plan',notes:'',amount:200000},refusal);
  await admin('offer-withdraw',{...offer,revision},refusal);
  await customer('offer-decline',offer,refusal);
  remote.state='pending';
  assert.equal((await customer('offer-cancel',offer)).state,'pending');
  assert.equal((await mine()).offer.status,'checkout');
  remote.state='failed';
  assert.equal((await customer('offer-status',offer)).state,'failed');
  assert.equal((await customer('offer-cancel',offer)).state,'cancelled');
  assert.equal((await detail()).offer.status,'cancelled');
  assert.equal(await count(),0);
  assert.ok(calls.every(c=>c.key===key));
});

test('Doğrulanmamış, iade edilmiş veya tutarı uyuşmayan ödeme işe dönüştürülmez',async()=>{
  const {customer,publish,remote,detail,count}=await setup();
  const offer=await publish();
  await customer('offer-start',accept(offer));
  for(const patch of [{paidMinor:99999},{paidMinor:100001},{paymentId:'invalid'},{refundedMinor:100000},{refundPendingMinor:1}]){
    Object.assign(remote,paid,patch);
    await customer('offer-status',offer,409);
    assert.equal(await count(),0);
    assert.equal((await detail()).amount,null);
  }
});

test('Eşzamanlı onay ve yinelenen bildirim aynı talep ve aynı servis ücretini korur',async()=>{
  const {env,customer,admin,publish,ref,remote,detail,mine,calls,checks,count,db,source_key,messages}=await setup();
  const offer=await publish();
  await customer('offer-start',accept(offer));
  const {key}=calls[0];
  assert.equal(await confirmOffer(env,crypto.randomUUID()),false);
  Object.assign(remote,paid);
  await Promise.all([confirmOffer(env,key),confirmOffer(env,key)]);
  assert.equal(await confirmOffer(env,key),true);
  assert.equal((await customer('offer-status',offer)).state,'paid');
  const sent=messages.length;
  assert.equal(await confirmOffer(env,key),true);
  assert.equal(messages.length,sent);
  assert.equal(await count(),1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_jobs')).n,1);
  const fee=await one(db,'SELECT * FROM ops_service_fees');
  assert.equal(fee.source_key,source_key);
  assert.equal(fee.fee_minor,100000);
  assert.equal(fee.payment_id,paymentId);
  const board=await admin('board');
  for(const job of [await mine(),await detail(),board.jobs[0]]){
    assert.equal(job.ref,'RNX-'+ref);
    assert.equal(job.offer.status,'paid');
    assert.equal(job.method,'service');
    assert.equal(job.serviceMode,'guaranteed');
    assert.equal(job.amount,price);
    assert.equal(job.remainingMinor,80003);
    assert.equal(job.collected,0);
  }
  assert.equal(board.offerMetrics.sent,1);
  assert.equal(board.offerMetrics.converted,1);
  assert.equal(board.offerMetrics.netMinor,100000);
  assert.equal(board.totals.revenue,100000);
  assert.equal(calls.filter(c=>c.action==='card').length,1);
  assert.ok(!JSON.stringify(await mine()).includes(paymentId));
  await admin('check-fee',{id:offer.id});
  assert.deepEqual(checks.at(-1),{key,origin:'https://'+site.domain});
  remote.refundedMinor=30000;
  await admin('check-fee',{id:offer.id});
  assert.deepEqual((await admin('board')).offerMetrics,{sent:1,converted:1,netMinor:70000,commissionMinor:0});
  await admin('offer-publish',{id:offer.id,revision:(await detail()).revision,totalMinor:price,note},refusal);
  await admin('update',{id:offer.id,revision:(await detail()).revision,stage:'plan',amount:200000,notes:''},refusal);
});

test('Güncellenen teklif önceki sürümü geçersiz kılar ve dönüşüm raporu işi bir kez sayar',async()=>{
  const {admin,customer,publish,calls,db,detail}=await setup();
  const prior=await publish();
  const replacement=await publish(price+1000);
  assert.notEqual(replacement.offerId,prior.offerId);
  assert.equal((await one(db,'SELECT status FROM ops_offers WHERE id=?',prior.offerId)).status,'superseded');
  await customer('offer-start',accept(prior),409);
  await admin('offer-withdraw',{...prior,revision:(await detail()).revision},409);
  await customer('offer-start',accept(replacement),422);
  assert.equal(calls.length,0);
  await customer('offer-start',accept(replacement,price+1000));
  assert.equal(calls[0].totalMinor,price+1000);
  assert.deepEqual((await admin('board')).offerMetrics,{sent:1,converted:0,netMinor:0,commissionMinor:0});
});

test('Tarayıcı kapandığında zamanlanmış doğrulama 1.000 TL tutarlı işi tek tahsilatla tamamlar',async()=>{
  const {db,env,customer,publish,count,remote,calls,detail}=await setup();
  const offer=await publish(100000);
  await customer('offer-start',accept(offer,100000));
  Object.assign(remote,paid);
  await run(db,"UPDATE ops_offers SET next_check=0 WHERE status='checkout'");
  await syncOffers(env);
  await syncOffers(env);
  const saved=await detail();
  assert.equal(saved.offer.status,'paid');
  assert.equal(saved.remainingMinor,0);
  assert.equal(saved.collected,1);
  assert.equal(await count(),1);
  assert.equal(calls.filter(c=>c.action==='card').length,1);
  assert.equal((await one(db,"SELECT count(*) n FROM ops_events WHERE actor='RNX Payment'")).n,1);
});

test('Çift tıklama aynı ödeme anahtarını kullanır. Ödenen teklif yeni kart işlemi başlatmaz',async()=>{
  const {env,customer,admin,publish,calls,db,detail,remote,count}=await setup();
  const offer=await publish();
  const [first,second]=await Promise.all([customer('offer-start',accept(offer)),customer('offer-start',accept(offer))]);
  assert.equal(first.url,url);
  assert.equal(second.url,url);
  assert.equal(first.paymentId,second.paymentId);
  assert.equal(new Set(calls.map(c=>c.key)).size,1);
  assert.equal((await one(db,"SELECT count(*) n FROM ops_events WHERE event LIKE 'Teklif kabul edildi%'")).n,1);
  await admin('offer-publish',{id:offer.id,revision:(await detail()).revision,totalMinor:price+1,note},409);
  remote.state='pending';
  assert.equal(await confirmOffer(env,calls[0].key),false);
  assert.equal(await count(),0);
  assert.equal((await customer('offer-status',{...offer,...paid})).state,'pending');
  assert.equal(await count(),0);
  Object.assign(remote,paid);
  assert.equal(await confirmOffer(env,calls[0].key),true);
  const activated=calls.length;
  assert.equal((await customer('offer-start',accept(offer))).state,'paid');
  assert.equal((await customer('offer-cancel',offer)).state,'paid');
  assert.equal(calls.length,activated);
  assert.equal(await count(),1);
});

test('İlk teklifin geri çekilmesi ve yeniden sunulması yalnızca son sürüme onay verir',async()=>{
  const {admin,customer,detail,publish,calls,mine}=await setup();
  const old=await publish();
  await admin('offer-withdraw',{...old,revision:(await detail()).revision});
  const next=await publish(price+10);
  await customer('offer-start',accept(old),409);
  const checkout=await customer('offer-start',accept(next,price+10));
  assert.equal(checkout.state,'open');
  assert.equal(checkout.offer.id,next.offerId);
  assert.equal((await mine()).offer.id,next.offerId);
  assert.equal(calls.length,1);
  assert.equal(calls[0].totalMinor,price+10);
});

test('Merkez bildirim adresi yalnızca sunucudan alınan ödeme durumunu kabul eder',async()=>{
  const {env,customer,publish,remote,calls,count}=await setup();
  const worker=createWorker(new Map([...routes,[rootHost,{domain:rootHost}]]),new Set());
  const offer=await publish();
  await customer('offer-start',accept(offer));
  const {key}=calls[0];
  const notify=(host=rootHost,origin=host,extra={})=>worker.fetch(
    new Request('https://'+host+'/api/teklif/teyit',{method:'POST',headers:{Origin:'https://'+origin,'Content-Type':'application/json'},
      body:JSON.stringify({key,...extra})}),env);
  assert.equal((await notify(site.domain)).status,403);
  assert.equal((await notify(rootHost,'other.example.com')).status,403);
  assert.equal(calls.length,1);
  assert.equal((await notify(rootHost,rootHost,{state:'paid',paidMinor:100000})).status,409);
  assert.equal(await count(),0);
  Object.assign(remote,paid);
  for(const reply of await Promise.all([notify(),notify()])){
    assert.equal(reply.status,200);
    assert.deepEqual(await reply.json(),{confirmed:true});
  }
  assert.equal(await count(),1);
});

test('Teklif komisyonu yöneticiye özeldir ve ödeme doğrulanınca iş kaydına geçer',async()=>{
  const {id,admin,db,detail,customer,publish,mine,remote}=await setup();
  await run(db,'UPDATE ops_jobs SET commission=1250 WHERE id=?',id);
  for(const commissionBps of [-1,10001,2500.5,'2500']){
    await admin('offer-publish',{id,revision:1,totalMinor:price,note,commissionBps},422);
  }
  await publish();
  assert.equal((await detail()).offer.commissionBps,1250);
  await publish(price,0);
  assert.equal((await detail()).offer.commissionBps,0);
  await publish(price,10000);
  assert.equal((await detail()).offer.commissionBps,10000);
  const offer=await publish(price,2500);
  assert.equal((await detail()).commission,1250);
  assert.equal((await detail()).offer.commissionBps,2500);
  assert.equal((await admin('board')).jobs[0].offer.commissionBps,2500);
  const before=await mine();
  assert.doesNotMatch(JSON.stringify(before),/commission/i);
  const opened=await customer('offer-start',{...accept(offer),commissionBps:0});
  assert.doesNotMatch(JSON.stringify(opened),/commission/i);
  assert.equal((await detail()).commission,1250);
  Object.assign(remote,paid);
  const confirmed=await customer('offer-status',offer);
  assert.doesNotMatch(JSON.stringify([confirmed,await mine()]),/commission/i);
  assert.equal((await detail()).commission,2500);
  assert.equal((await admin('board')).offerMetrics.commissionMinor,0);
  await run(db,`INSERT INTO ops_partners(phone,name,service,address,status,lat,lon,available,active_until)
    VALUES('905000000001','Test',?,'Merkez','onay',37,35,1,unixepoch()+1800)`,site.serviceId);
  await admin('assign',{id,revision:(await detail()).revision,partner:1});
  assert.equal((await admin('board')).offerMetrics.commissionMinor,0);
  const finish={id,stage:'bitti',amount:price,notes:''};
  await admin('update',{...finish,revision:(await detail()).revision});
  assert.equal((await admin('board')).offerMetrics.commissionMinor,0);
  await admin('update',{...finish,revision:(await detail()).revision,collected:true});
  const {offerMetrics,totals}=await admin('board');
  assert.deepEqual(offerMetrics,{sent:1,converted:1,netMinor:100000,commissionMinor:45001});
  assert.equal(totals.due,price-45001);
  remote.refundPendingMinor=5000;
  await admin('check-fee',{id});
  assert.equal((await admin('board')).offerMetrics.commissionMinor,0);
  Object.assign(remote,{refundedMinor:5000,refundPendingMinor:0});
  await admin('check-fee',{id});
  assert.deepEqual((await admin('board')).offerMetrics,{sent:1,converted:1,netMinor:95000,commissionMinor:0});
});

test('Randevulu çekici teklifinde ilk kayıt, aynı takip numarası ve doğru ödeme anahtarı korunur',async()=>{
  const {admin,customer,db,calls,checks,remote}=await setup();
  const key=crypto.randomUUID(),slot='2030-06-12T10:30';
  const transport={...site,serviceId:'cekici',domain:'cekici.rnxyardim.com'};
  await run(db,`INSERT INTO transport_requests(id,request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,kind,revision)
    VALUES(77,?,?,'05000000000','Alış','Bırakış',37,35,37.5,35.5,'manual',1)`,key,transport.domain);
  await run(db,"INSERT INTO transport_request_choices(request_key,mode,appointment) VALUES(?,'free',?)",key,slot);
  const request=await one(db,'SELECT * FROM transport_requests WHERE id=77');
  await importTransport(db,transport,{...request,appointment:slot,serviceMode:'free',finalMinor:null});
  const j=(await admin('board')).jobs.find(j=>j.service==='cekici');
  const {offer}=await admin('offer-publish',{id:j.id,revision:j.revision,totalMinor:180000,commissionBps:1500,note:'Çekici'});
  const data={id:j.id,offerId:offer.id};
  await customer('offer-start',accept(data,180000));
  assert.equal(calls[0].origin,'https://'+transport.domain);
  assert.equal(calls[0].service,'cekici');
  assert.notEqual(calls[0].key,key);
  Object.assign(remote,paid);
  await customer('offer-status',data);
  await admin('check-fee',{id:j.id});
  assert.deepEqual(checks.at(-1),{key:calls[0].key,origin:'https://'+transport.domain});
  const converted=(await customer('mine')).jobs.find(job=>job.id===j.id);
  assert.equal(converted.ref,j.ref);
  assert.equal(converted.serviceMode,'guaranteed');
  assert.equal(converted.remainingMinor,80000);
  assert.equal(converted.appointment,slot);
  assert.equal(converted.stage,'yeni');
  assert.equal((await one(db,'SELECT mode FROM transport_request_choices WHERE request_key=?',key)).mode,'free');
});

function checkOfferSms(message,ref){
  assert.match(message.ticket,/^[a-f0-9]{48}$/);
  assert.deepEqual(message,{kind:'offer',phone:'905000000000',reference:ref,ticket:message.ticket});
}

test('Her yayımlanan sürüm için yalnızca doğrulanmış talep sahibine bir teklif SMS’i gider',async()=>{
  const {admin,env,db,ref,id,messages,detail,mine,publish}=await setup();
  const data={id,revision:1,totalMinor:price,note,phone:'905000000001',reference:'654321',kind:'request'};
  await admin('offer-publish',{...data,totalMinor:500},422);
  assert.equal(messages.length,0);
  const {offer}=await admin('offer-publish',data);
  assert.equal(offer.smsState,'accepted');
  assert.equal((await detail()).offer.smsState,'accepted');
  assert.equal((await admin('board')).jobs[0].offer.smsState,'accepted');
  assert.ok(!Object.hasOwn((await mine()).offer,'smsState'));
  await admin('offer-publish',data,409);
  await syncOfferSms(env);
  assert.equal(messages.length,1);
  checkOfferSms(messages[0],ref);
  const next=await publish(price+100);
  checkOfferSms(messages[1],ref);
  assert.notEqual(messages[0].ticket,messages[1].ticket);
  assert.notEqual(offer.id,next.offerId);
  await admin('offer-withdraw',{...next,revision:(await detail()).revision});
  assert.equal(messages.length,2);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_offer_sms')).n,2);
  assert.equal((await one(db,'SELECT sms_state FROM rnx_tracking WHERE code=?',ref)).sms_state,'pending');
});

test('Teklif SMS sonucu belirsizse yeniden gönderilmez ve teklif satın alınabilir',async()=>{
  for(const outcome of ['unknown','unavailable','failed']){
    const {env,db,admin,id,ref,detail,mine,customer}=await setup();
    let attempts=0;
    if(outcome==='unavailable')delete env.PAYMENTS.sendReceipt;
    else env.PAYMENTS.sendReceipt=async()=>{
      attempts++;
      if(outcome==='unknown')throw Error('timeout');
      return false;
    };
    const {offer}=await admin('offer-publish',{id,revision:1,totalMinor:price,note});
    assert.equal(offer.smsState,outcome);
    await syncOfferSms(env);
    assert.equal(attempts,outcome==='unavailable'?0:1);
    assert.equal((await one(db,'SELECT COUNT(*) n FROM ops_offer_links')).n,outcome==='unknown'?1:0);
    assert.equal((await detail()).offer.smsState,outcome);
    assert.equal((await mine()).ref,'RNX-'+ref);
    const opened=await customer('offer-start',accept({id,offerId:offer.id}));
    assert.equal(opened.state,'open');
  }
});

test('Kesinti sonrası SMS kuyruğu yalnızca güncel ve henüz denenmemiş teklifleri gönderir',async()=>{
  const {env,db,id,messages,ref,detail}=await setup();
  const enqueue=()=>one(db,`INSERT INTO ops_offers(job,service_key,total_minor,note,commission_bps)
    VALUES(?,?,?,'',1500) RETURNING id`,id,crypto.randomUUID(),price);
  const old=await enqueue();
  const current=await enqueue();
  await Promise.all([syncOfferSms(env),syncOfferSms(env)]);
  assert.equal(messages.length,1);
  checkOfferSms(messages[0],ref);
  assert.equal((await one(db,'SELECT state FROM ops_offer_sms WHERE offer=?',old.id)).state,'skipped');
  assert.equal((await detail()).offer.smsState,'accepted');
  // Simulate a crash after the provider accepted but before the status was saved.
  await run(db,"UPDATE ops_offer_sms SET state='sending',attempted=unixepoch()-600 WHERE offer=?",current.id);
  await syncOfferSms(env);
  assert.equal((await detail()).offer.smsState,'unknown');
  assert.equal(messages.length,1);
  const withdrawn=await enqueue();
  await run(db,"UPDATE ops_offers SET status='withdrawn' WHERE id=?",withdrawn.id);
  await syncOfferSms(env);
  assert.equal((await detail()).offer.smsState,'skipped');
  assert.equal(messages.length,1);
});

test('SMS bağlantısı yalnızca oturum sahibinin ilgili teklifini, yüz kayıt sınırının önünde getirir',async()=>{
  const {customer,other,db,id,ref,publish}=await setup();
  await publish();
  const start=+ref<200000?200000:100000;
  for(let i=0;i<101;i++){
    const row=await one(db,`INSERT INTO ops_jobs(source_key,ref,site,service,region,phone,verified,method)
      VALUES(?,?,?,'sihhi-tesisat','Adana','905000000000',1,'quote') RETURNING id`,
      'choice:'+crypto.randomUUID(),String(start+i),site.domain);
    await run(db,`INSERT INTO ops_offers(job,service_key,total_minor,note,commission_bps)
      VALUES(?,?,?,'',1500)`,row.id,crypto.randomUUID(),price);
  }
  assert.equal((await customer('mine')).jobs.some(j=>j.id===id),false);
  const target={offerRef:'RNX-'+ref};
  const {jobs}=await customer('mine',target);
  assert.equal(jobs.length,100);
  assert.equal(jobs[0].id,id);
  assert.equal(jobs[0].offer.status,'offered');
  assert.equal((await other('mine',target)).jobs.length,0);
});

async function offerPost(env,action,data={},cookie='',expected=200,origin=rootHost,host=rootHost){
  const headers={'Content-Type':'application/json',Cookie:cookie};
  if(origin)headers.Origin='https://'+origin;
  const request=new Request('https://'+host+'/api/merkez/'+action,{method:'POST',headers,body:JSON.stringify(data)});
  const response=await operations(request,site,env,routes);
  const result=await response.json();
  assert.ok([expected].flat().includes(response.status),action+' '+response.status+' '+(result.message||''));
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const setCookie=response.headers.get('Set-Cookie')||'';
  return {result,status:response.status,setCookie,cookie:setCookie.split(';')[0]};
}

test('SMS önizlemesi bileti tüketmez, aynı biletle eşzamanlı iki girişten yalnızca biri başarılı olur',async()=>{
  const {env,db,ref,id,messages,publish,detail,mine,admin}=await setup();
  const {offerId}=await publish(price,1250);
  const {ticket}=messages[0];
  const worker=createWorker(new Map([...routes,[rootHost,{domain:rootHost}]]),new Set());
  for(const method of ['HEAD','GET']){
    const page=await worker.fetch(new Request('https://'+rootHost+'/teklif/?ticket='+ticket,{method}),env);
    assert.equal(page.status,200);
    assert.match(page.headers.get('Cache-Control'),/no-store/);
    assert.match(page.headers.get('X-Robots-Tag'),/noindex/);
    assert.equal(page.headers.get('Set-Cookie'),null);
    const html=await page.text();
    if(method==='HEAD')assert.equal(html,'');
    else assert.match(html,/teklif/i);
    assert.ok(!html.includes(ticket)&&!html.includes(note)&&!html.includes('RNX-'+ref));
  }
  for(const origin of [null,site.domain])await offerPost(env,'offer-link-open',{ticket},'',403,origin);
  await offerPost(env,'offer-link-open',{ticket},'',403,site.domain,site.domain);
  for(const invalid of [null,ref,'0'.repeat(48),ticket+'0'])await offerPost(env,'offer-link-open',{ticket:invalid},'',410);
  const lookup=()=>one(db,'SELECT *,unixepoch() now FROM ops_offer_links WHERE offer=?',offerId);
  const issued=await lookup();
  assert.equal(issued.token_hash,await hash(ticket));
  assert.ok(issued.expires-issued.now>=86390&&issued.expires-issued.now<=86400);
  assert.ok(!JSON.stringify([issued,await detail(),await mine(),await admin('board')]).includes(ticket));
  const race=await Promise.all([1,2].map(()=>offerPost(env,'offer-link-open',{ticket},'',[200,410])));
  const [opened,rejected]=race.sort((a,b)=>a.status-b.status);
  assert.equal(opened.status,200);
  assert.equal(rejected.status,410);
  assert.equal(rejected.setCookie,'');
  const {cookie,setCookie}=opened;
  assert.match(cookie,/^__Host-rnx-offer=[a-f0-9]{64}$/);
  for(const attribute of ['HttpOnly','Secure','SameSite=Strict','Max-Age=1800','Path=/']){
    assert.ok(setCookie.split('; ').includes(attribute));
  }
  assert.doesNotMatch(setCookie,/Domain=|__Host-rnx-account/i);
  const session=await lookup();
  assert.equal(session.token_hash,null);
  assert.equal(session.session_hash,await hash(cookie.split('=')[1]));
  assert.ok(session.session_expires-session.now>=1790&&session.session_expires-session.now<=1800);
  const job={id,ref:'RNX-'+ref,serviceName:site.serviceName,region:site.regionName,verified:1,offer:(await mine()).offer};
  assert.deepEqual(opened.result,{job});
  await offerPost(env,'offer-link-open',{ticket},cookie,410);
  const refresh=await offerPost(env,'offer-link-view',{},cookie);
  assert.deepEqual(refresh.result,{job});
  assert.equal(refresh.setCookie,'');
  assert.equal((await lookup()).session_expires,session.session_expires);
});

test('Teklif oturumu yalnızca ilgili sürümün ödeme ve izleme işlemlerine izin verir',async()=>{
  const {env,messages,publish,customer,other,calls,grants,mine}=await setup();
  const tickets=[],ticket='b'.repeat(64);
  env.PAYMENTS.prefill=async data=>{tickets.push(data);return {ticket};};
  const offer=await publish(),data=accept(offer);
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[0].ticket});
  for(const action of ['mine','cards','profile','offer-start','offer-status','offer-decline','offer-cancel','offer-seen','offer-resend']){
    await offerPost(env,action,data,cookie,401);
  }
  for(const action of ['offer-link-view','offer-link-start','offer-link-status','offer-link-seen']){
    await offerPost(env,action,data,'',410);
    await offerPost(env,action,data,cookie,403,site.domain);
    await offerPost(env,action,{...data,id:offer.id+1},cookie,409);
    await offerPost(env,action,{...data,offerId:offer.offerId+1},cookie,409);
  }
  for(const action of ['offer-link-cancel','offer-link-decline','offer-link-resend'])await offerPost(env,action,data,cookie,403);
  await offerPost(env,'offer-link-start',{...data,accept:false},cookie,422);
  await offerPost(env,'offer-link-start',{...data,totalMinor:price-1},cookie,422);
  await other('offer-start',data,404);
  assert.deepEqual((await other('mine')).jobs,[]);
  assert.equal(calls.length,0);
  assert.equal(grants.length,0);
  assert.equal((await mine()).offer.id,offer.offerId);
  const opened=await customer('offer-start',data);
  assert.equal(opened.ticket,ticket);
  assert.deepEqual(tickets,[{tenant:'rnxyardim',origin:'https://'+rootHost,paymentId,phone:'905000000000',
    name:'Test',email:'test@example.org',address:'Seyhan'}]);
  assert.ok(!JSON.stringify(opened).includes('test@example.org'));
  assert.equal(opened.grant,'verified-owner-grant');
  assert.equal(grants.length,1);
});

test('Süresi dolan bilet ve oturum kullanılamaz, normal hesap girişi etkilenmez',async()=>{
  const {env,db,publish,messages,mine,customer,calls}=await setup();
  const first=await publish();
  await run(db,'UPDATE ops_offer_links SET expires=unixepoch()-1 WHERE offer=?',first.offerId);
  await offerPost(env,'offer-link-open',{ticket:messages[0].ticket},'',410);
  const next=await publish();
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[1].ticket});
  await run(db,'UPDATE ops_offer_links SET session_expires=unixepoch()-1 WHERE offer=?',next.offerId);
  await offerPost(env,'offer-link-view',{},cookie,410);
  await offerPost(env,'offer-link-seen',next,cookie,410);
  await offerPost(env,'offer-link-start',accept(next),cookie,410);
  await offerPost(env,'offer-link-open',{ticket:messages[1].ticket},'',410);
  await syncOfferSms(env);
  assert.equal((await one(db,'SELECT COUNT(*) n FROM ops_offer_links')).n,0);
  assert.equal(calls.length,0);
  assert.equal((await mine()).offer.id,next.offerId);
  assert.equal((await customer('offer-start',accept(next))).state,'open');
});

test('Yeni fiyat ve geri çekme SMS yetkisini kaldırır, aktif teklif başka telefona aktarılamaz',async()=>{
  const {env,db,id,publish,messages,admin,detail,calls}=await setup();
  const open=(expected=200)=>offerPost(env,'offer-link-open',{ticket:messages.at(-1).ticket},'',expected);
  await publish();
  const first=messages[0].ticket;
  await publish();
  await offerPost(env,'offer-link-open',{ticket:first},'',410);
  const old=await open();
  const next=await publish(price+100);
  await offerPost(env,'offer-link-start',accept(next,price+100),old.cookie,410);
  const current=await open();
  await admin('offer-withdraw',{...next,revision:(await detail()).revision});
  await offerPost(env,'offer-link-view',{},current.cookie,410);
  const withdrawn=await publish();
  await admin('offer-withdraw',{...withdrawn,revision:(await detail()).revision});
  await open(410);
  await publish();
  await assert.rejects(async()=>run(db,"UPDATE ops_jobs SET phone='905000000001' WHERE id=?",id),/Active offer/);
  assert.equal(calls.length,0);
});

test('SMS üzerinden ödeme cüzdan ve iletişim verilerini paylaşmaz, 1.000 TL doğrulanınca tek kez işlenir',async()=>{
  const {env,db,publish,messages,remote,grants,calls,count,mine,detail}=await setup();
  const tickets=[];
  env.PAYMENTS.prefill=async data=>{tickets.push(data);return {ticket:'a'.repeat(64)};};
  const offer=await publish();
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[0].ticket});
  const status=async(expected=200)=>(await offerPost(env,'offer-link-status',{...offer,...paid},cookie,expected)).result;
  const opened=await offerPost(env,'offer-link-start',accept(offer),cookie);
  const terms=(await mine()).offer;
  assert.deepEqual(opened.result,{state:'open',offer:terms,paymentId,url});
  assert.deepEqual(tickets,[]);
  assert.equal(terms.status,'checkout');
  assert.equal(calls[0].action,'card');
  assert.equal(calls[0].totalMinor,price);
  remote.state='pending';
  assert.deepEqual(await status(),{state:'pending',offer:terms});
  assert.equal(await count(),0);
  for(const invalid of [{paidMinor:price},{paymentId:'bad'},{refundedMinor:1},{refundPendingMinor:1}]){
    Object.assign(remote,paid,invalid);
    await status(409);
    assert.equal(await count(),0);
  }
  Object.assign(remote,paid);
  assert.equal((await status()).state,'paid');
  assert.equal((await status()).state,'paid');
  const receipt=(await offerPost(env,'offer-link-view',{},cookie)).result.job;
  assert.equal(receipt.offer.status,'paid');
  assert.equal(receipt.offer.remainingMinor,price-100000);
  assert.ok(!JSON.stringify(receipt).includes(paymentId));
  assert.equal((await detail()).amount,price);
  assert.equal(await count(),1);
  assert.equal(grants.length,0);
  assert.equal(calls.filter(c=>c.action==='card').length,1);
  await run(db,"UPDATE ops_jobs SET phone='905000000001' WHERE id=?",offer.id);
  await offerPost(env,'offer-link-view',{},cookie,410);
});

test('Hesap ve teklif oturumları birbirinden bağımsızdır, çıkışta teklif oturumu da kapanır',async()=>{
  const {env,publish,messages}=await setup();
  await publish();
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[0].ticket});
  const account='__Host-rnx-account='+'b'.repeat(64);
  const both=account+'; '+cookie;
  await offerPost(env,'offer-link-view',{},account,410);
  assert.deepEqual((await offerPost(env,'mine',{},both)).result.jobs,[]);
  await offerPost(env,'logout',{},both);
  await offerPost(env,'offer-link-view',{},cookie,410);
  await offerPost(env,'mine',{},account,401);
});

test('Hesaptan ödenen teklifin okunmamış SMS’i ve iade sürecindeki makbuz tekrar açılamaz',async()=>{
  for(const redeemed of [false,true]){
    const {env,publish,messages,customer,remote,admin}=await setup();
    const offer=await publish();
    const ticket=messages[0].ticket;
    const session=redeemed?await offerPost(env,'offer-link-open',{ticket}):null;
    await customer('offer-start',accept(offer));
    Object.assign(remote,paid);
    assert.equal((await customer('offer-status',offer)).state,'paid');
    await offerPost(env,'offer-link-open',{ticket},'',410);
    if(session){
      assert.equal((await offerPost(env,'offer-link-view',{},session.cookie)).result.job.offer.status,'paid');
      remote.refundPendingMinor=100000;
      await admin('check-fee',{id:offer.id});
      await offerPost(env,'offer-link-view',{},session.cookie,410);
    }
  }
});

const ageSms=(db,offer)=>run(db,'UPDATE ops_offer_sms SET attempted=unixepoch()-61 WHERE offer=?',offer.offerId);
async function resendData(detail){
  const {id,revision,offer}=await detail();
  return {id,revision,offerId:offer.id,resendCount:offer.resendCount};
}
function noAdminFields(offer){
  for(const name of ['firstViewed','lastViewed','smsAttempted','accepted','smsState','resendCount','commissionBps']){
    assert.ok(!Object.hasOwn(offer,name),name);
  }
}

test('SMS oturumu ve talep listesi açıldığında değil, ilgili teklif görüntülendiğinde panelde saat görünür',async()=>{
  const {env,db,publish,messages,customer,other,admin,guest,detail,mine,calls}=await setup();
  const offer=await publish();
  const {cookie,result}=await offerPost(env,'offer-link-open',{ticket:messages[0].ticket});
  noAdminFields(result.job.offer);
  noAdminFields((await offerPost(env,'offer-link-view',offer,cookie)).result.job.offer);
  noAdminFields((await mine()).offer);
  await guest('offer-seen',offer,401);
  await other('offer-seen',offer,404);
  await customer('offer-seen',{...offer,offerId:offer.offerId+1},409);
  await offerPost(env,'offer-link-seen',{...offer,id:offer.id+1},cookie,409);
  const before=await detail();
  assert.equal(before.offer.firstViewed,null);
  assert.equal(before.offer.lastViewed,null);
  assert.equal(before.offer.accepted,null);
  assert.equal(before.offer.smsState,'accepted');
  assert.equal(before.offer.resendCount,0);
  assert.ok(Number.isSafeInteger(before.offer.smsAttempted)&&before.offer.smsAttempted>0);
  const {now}=await one(db,'SELECT unixepoch() now');
  const seen=await offerPost(env,'offer-link-seen',{...offer,firstViewed:1,lastViewed:1},cookie);
  assert.deepEqual(seen.result,{ok:true});
  const {firstViewed,lastViewed}=(await detail()).offer;
  assert.ok(Number.isSafeInteger(firstViewed)&&firstViewed>=now);
  assert.equal(lastViewed,firstViewed);
  // Advance past the same-second case without slowing down the suite.
  await run(db,'UPDATE ops_offer_views SET first_viewed=first_viewed-120,last_viewed=last_viewed-120 WHERE offer=?',offer.offerId);
  assert.deepEqual(await customer('offer-seen',{...offer,firstViewed:1,lastViewed:1}),{ok:true});
  const after=await detail();
  assert.equal(after.revision,before.revision);
  assert.equal(after.offer.firstViewed,firstViewed-120);
  assert.ok(after.offer.lastViewed>=lastViewed);
  assert.deepEqual((await admin('board')).jobs[0].offer,after.offer);
  assert.equal(after.offer.status,'offered');
  assert.equal(calls.length,0);
  noAdminFields((await mine()).offer);
  const revised=await publish(price+100);
  await customer('offer-seen',offer,409);
  await offerPost(env,'offer-link-seen',offer,cookie,410);
  assert.equal((await detail()).offer.firstViewed,null);
  await customer('offer-seen',revised);
  assert.ok((await detail()).offer.firstViewed>=now);
});

test('Yönetici aynı teklifi yeni biletle bir kez gönderebilir, eski bilet ve geç gönderilen komut geçersizdir',async()=>{
  const {db,admin,customer,detail,env,messages,ref,publish,count,calls}=await setup();
  const offer=await publish(price,1250);
  const data=await resendData(detail),before=await detail();
  const resend=(patch={},expected=200)=>admin('offer-resend',{...data,...patch},expected);
  await resend({},[409,429]);
  await ageSms(db,offer);
  await customer('offer-resend',data,refusal);
  for(const patch of [{revision:data.revision-1},{offerId:data.offerId+1},{resendCount:1},{resendCount:undefined}]){
    await resend(patch,refusal);
  }
  assert.equal(messages.length,1);
  const results=await Promise.all([1,2].map(()=>resend({phone:'905000000001',reference:'654321'},[200,409,429])));
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.equal(results.find(r=>r.ok).offer.smsState,'accepted');
  await syncOfferSms(env);
  assert.equal(messages.length,2);
  checkOfferSms(messages[1],ref);
  assert.notEqual(messages[1].ticket,messages[0].ticket);
  await offerPost(env,'offer-link-open',{ticket:messages[0].ticket},'',410);
  const after=await detail();
  for(const field of ['id','totalMinor','commissionBps','note','status','created']){
    assert.equal(after.offer[field],before.offer[field]);
  }
  assert.equal(after.offer.resendCount,1);
  assert.equal(after.offer.smsState,'accepted');
  assert.ok(after.offer.smsAttempted>=before.offer.smsAttempted);
  assert.equal(after.offer.firstViewed,null);
  assert.ok(!JSON.stringify([after,results,await admin('board')]).includes(messages[1].ticket));
  assert.equal((await one(db,'SELECT count(*) n FROM ops_offers')).n,1);
  assert.equal((await admin('board')).offerMetrics.sent,1);
  await ageSms(db,offer);
  await resend({revision:after.revision},refusal);
  assert.equal(messages.length,2);
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[1].ticket});
  await offerPost(env,'offer-link-seen',offer,cookie);
  const seen=(await detail()).offer.firstViewed;
  assert.ok(seen);
  await admin('offer-resend',await resendData(detail));
  assert.equal(messages.length,3);
  assert.equal((await detail()).offer.firstViewed,seen);
  await offerPost(env,'offer-link-view',offer,cookie,410);
  await offerPost(env,'offer-link-start',accept(offer),cookie,410);
  const fresh=await offerPost(env,'offer-link-open',{ticket:messages[2].ticket});
  assert.equal(fresh.result.job.offer.id,offer.offerId);
  noAdminFields(fresh.result.job.offer);
  assert.equal(calls.length,0);
  assert.equal(await count(),0);
});

test('Ödeme ekranını kapatan müşteriye yeni SMS aynı ödeme anahtarıyla ve aynı fiyatla devam ettirir',async()=>{
  const {db,admin,detail,publish,env,messages,calls,grants,remote,count,mine}=await setup();
  const offer=await publish();
  const {cookie}=await offerPost(env,'offer-link-open',{ticket:messages[0].ticket});
  await offerPost(env,'offer-link-seen',offer,cookie);
  await offerPost(env,'offer-link-start',accept(offer),cookie);
  const {key}=calls[0],before=(await detail()).offer;
  assert.ok(Number.isSafeInteger(before.accepted)&&before.accepted>=before.firstViewed);
  await ageSms(db,offer);
  await admin('offer-resend',await resendData(detail));
  assert.deepEqual(calls.map(c=>c.action),['card','status']);
  assert.equal(messages.length,2);
  const after=(await detail()).offer;
  assert.equal(after.id,before.id);
  assert.equal(after.firstViewed,before.firstViewed);
  assert.equal(after.accepted,before.accepted);
  assert.equal(after.status,'checkout');
  assert.equal(after.resendCount,1);
  await offerPost(env,'offer-link-status',offer,cookie,410);
  const fresh=await offerPost(env,'offer-link-open',{ticket:messages[1].ticket});
  assert.equal(fresh.result.job.offer.status,'checkout');
  noAdminFields(fresh.result.job.offer);
  await offerPost(env,'offer-link-seen',offer,fresh.cookie);
  const resumed=await offerPost(env,'offer-link-start',accept(offer),fresh.cookie);
  assert.equal(resumed.result.url,url);
  assert.equal(resumed.result.paymentId,paymentId);
  assert.equal(grants.length,0);
  Object.assign(remote,paid);
  assert.equal((await offerPost(env,'offer-link-status',offer,fresh.cookie)).result.state,'paid');
  assert.equal(await count(),1);
  assert.ok(calls.every(c=>c.key===key&&c.totalMinor===price));
  noAdminFields((await mine()).offer);
  await ageSms(db,offer);
  await admin('offer-resend',await resendData(detail),refusal);
  assert.equal(messages.length,2);
  assert.equal(await count(),1);
});

test('Yeniden gönderim öncesi banka durumu kontrol edilir, başarı veya belirsizlikte SMS gitmez',async()=>{
  const {db,admin,customer,detail,remote,publish,messages,calls,count}=await setup();
  const offer=await publish();
  await customer('offer-start',accept(offer));
  await ageSms(db,offer);
  const data=await resendData(detail);
  for(const state of ['pending','starting','review','paid']){
    Object.assign(remote,state==='paid'?paid:{state});
    const before=calls.length;
    await admin('offer-resend',data,409);
    assert.equal(messages.length,1);
    assert.equal(calls.length,before+1);
    assert.equal(calls.at(-1).action,'status');
    assert.equal(await count(),state==='paid'?1:0);
  }
  assert.equal((await detail()).offer.status,'paid');
});

test('Yeni SMS hazırlanırken banka onayı gelirse eski açık durumuyla yeni bilet düzenlenmez',async()=>{
  const {db,env,admin,customer,detail,remote,publish,messages,count}=await setup();
  const offer=await publish();
  await customer('offer-start',accept(offer));
  await ageSms(db,offer);
  const service=env.PAYMENTS.service;
  env.PAYMENTS.service=async input=>{
    const previous=await service(input);
    env.PAYMENTS.service=service;
    Object.assign(remote,paid);
    await confirmOffer(env,input.key);
    return previous;
  };
  await admin('offer-resend',await resendData(detail),409);
  assert.equal((await detail()).offer.status,'paid');
  assert.equal(await count(),1);
  assert.equal(messages.length,1);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_offer_links')).n,0);
});

test('Reddedilen, geri çekilen, iptal edilen veya değiştirilen teklifin SMS’i yeniden gönderilemez',async()=>{
  for(const state of ['declined','withdrawn','cancelled','superseded']){
    const {db,admin,customer,detail,publish,messages}=await setup();
    const offer=await publish();
    await ageSms(db,offer);
    if(state==='declined')await customer('offer-decline',offer);
    if(state==='withdrawn')await admin('offer-withdraw',{...offer,revision:(await detail()).revision});
    if(state==='cancelled'){
      await customer('offer-start',accept(offer));
      await customer('offer-cancel',offer);
    }
    if(state==='superseded')await publish(price+100);
    const before=messages.length;
    await admin('offer-resend',{...await resendData(detail),...offer},refusal);
    assert.equal(messages.length,before);
  }
});

test('Sağlayıcı reddi ve zaman aşımı teklifi değiştirmez, arka plan otomatik SMS tekrarı yapmaz',async()=>{
  for(const outcome of ['failed','unknown']){
    const {db,env,admin,customer,detail,publish,messages}=await setup();
    const offer=await publish();
    await ageSms(db,offer);
    env.PAYMENTS.sendReceipt=async data=>{
      messages.push(data);
      if(outcome==='unknown')throw Error('timeout');
      return false;
    };
    await admin('offer-resend',await resendData(detail));
    await syncOfferSms(env);
    const saved=(await detail()).offer;
    assert.equal(saved.id,offer.offerId);
    assert.equal(saved.smsState,outcome);
    assert.equal(saved.status,'offered');
    assert.equal(messages.length,2);
    await offerPost(env,'offer-link-open',{ticket:messages[0].ticket},'',410);
    await offerPost(env,'offer-link-open',{ticket:messages[1].ticket},'',outcome==='failed'?410:200);
    assert.equal((await customer('offer-start',accept(offer))).state,'open');
  }
});
