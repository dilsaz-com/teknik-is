import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {operations} from '../src/operations.js';
import {controlHost,rootHost,hash,one,run,saveInquiry,importTransport} from '../src/ops-data.js';

const site={domain:'sihhi-tesisat.rnxyardim.com',serviceId:'sihhi-tesisat',serviceName:'Tesisat',regionName:'Adana'};
const routes=new Map([[site.domain,site]]);
const slot='2030-06-12T10:30';
async function setup(){
  const env=localTransportEnv({METRICS_ADMIN_SHA256:await hash('test-password'),RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1'},true);
  const db=env.METRICS_DB;
  const call=(host,extra)=>async(action,body={},expected=200)=>{
    const origin='https://'+host;
    const res=await operations(new Request(origin+'/api/merkez/'+action,{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json',...extra},body:JSON.stringify(body)}),site,env,routes);
    const result=await res.json();
    assert.equal(res.status,expected,action+' '+result.message);
    return result;
  };
  const account=async (phone,token)=>{
    await run(db,'INSERT INTO ops_sessions VALUES(?,?,?,unixepoch()+900)',await hash(token),phone,token);
    return call(rootHost,{Cookie:'__Host-rnx-account='+token});
  };
  const admin=call(controlHost,{Authorization:'Basic '+btoa('admin:test-password')});
  const customer=await account('905000000000','a'.repeat(64)),team=await account('905000000001','b'.repeat(64));
  await run(db,`INSERT INTO ops_partners(phone,name,service,address,status,lat,lon,available,active_until)
    VALUES('905000000001','Test',?,'Merkez','onay',37,35,1,unixepoch()+1800)`,site.serviceId);
  await admin('rate',{site:site.domain,base:180003,unit:0,commission:1500,unitName:'Adet',auto:true});
  return {env,db,admin,customer,team,publicSite:call(site.domain,{})};
}
function lead(mode){
  return {name:'Test',contact:'05000000000',verified:true,email:'test@example.org',message:'Test',quantity:1,
    location:{label:'Merkez',lat:37,lon:35},urgent:false,callback:false,consent:false,slot,promo:'ABC',
    serviceMode:mode,choiceKey:crypto.randomUUID(),baseMinor:180003,totalMinor:mode==='free'?null:216004};
}

test('Ücretsiz teklif kendiliğinden işe dönüşmez, anlaşma ile 1.000 TL altında da iş atanabilir',async()=>{
  const {db,env,admin,customer,team}=await setup();
  const data=lead('free');
  const [j,duplicate]=await Promise.all([saveInquiry(env,site,data),saveInquiry(env,site,data)]);
  assert.equal(j.id,duplicate.id);
  const id=j.id,update={id,revision:1,notes:'',stage:'plan',amount:null};
  const detail=(await admin('detail',{id})).job;
  assert.equal(detail.email,data.email);assert.equal(detail.serviceMode,'free');assert.equal(detail.partner,null);
  assert.equal(detail.amount,null);assert.equal(detail.baseMinor,null);assert.equal(detail.remainingMinor,null);
  assert.equal(detail.appointment,slot);
  assert.equal((await team('team')).jobs.length,0);
  await admin('assign',{id,revision:1,partner:1},422);
  await admin('update',update,422);
  await admin('update',{...update,stage:'bitti',amount:0,collected:true},422);
  await admin('update',{...update,amount:75000});
  await admin('update',{...update,revision:2,amount:90000},422);
  await admin('assign',{id,revision:2,partner:1});
  const quote=(await customer('mine')).jobs[0];
  assert.equal(quote.remainingMinor,75000);
  assert.equal(quote.serviceFeeMinor,null);assert.equal(quote.collected,0);
  assert.equal((await team('team')).jobs[0].serviceMode,'free');
  assert.equal((await saveInquiry(env,site,data)).amount,75000);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_service_fees')).n,0);
});

test('İş sonu fiyatı sunucuda yuvarlanır, değişmez ve tahsil edilmeden hakediş oluşmaz',async()=>{
  const {env,admin,publicSite,customer,team}=await setup();
  const rate=await publicSite('rate',{quantity:1});
  assert.equal(rate.onlineMinor,180003);assert.equal(rate.deferredMinor,216004);
  const data={...lead('deferred'),slot:''};
  await admin('rate',{site:site.domain,base:50000,unit:0,commission:1500,unitName:'Adet',auto:true});
  assert.equal((await publicSite('rate',{quantity:1})).deferredMinor,120000);
  const {id}=await saveInquiry(env,site,data);
  for(const job of [(await admin('board')).jobs[0],(await customer('mine')).jobs[0],(await team('team')).jobs[0]]){
    assert.equal(job.serviceMode,'deferred');assert.equal(job.amount,216004);assert.equal(job.baseMinor,180003);
    assert.equal(job.remainingMinor,216004);assert.equal(job.serviceFeeMinor,null);assert.equal(job.stage,'teklif');
    assert.ok(!JSON.stringify(job).includes(data.choiceKey));
  }
  const save={id,revision:2,stage:'bitti',amount:216004,notes:''};
  await admin('update',{...save,amount:180003},422);
  await admin('update',{...save,apply:true},422);
  await admin('update',{...save,stage:'teklif',collected:true},422);
  await admin('update',save);
  assert.equal((await admin('board')).totals.due,0);
  await admin('update',{...save,revision:3,collected:true});
  const {totals,jobs}=await admin('board');
  assert.equal(totals.revenue,216004);assert.equal(totals.due,183603);assert.equal(jobs[0].remainingMinor,0);
});

test('Seçenekler karıştırılamaz, ücretli kayıt tek ödemeden mahsup edilir',async()=>{
  const {env,admin,db,publicSite}=await setup();
  const data=lead('deferred');
  for(const change of [{verified:false},{baseMinor:null},{totalMinor:180003},{serviceMode:'free'},
      {serviceMode:'guaranteed'},{choiceKey:'bad'},{serviceFeeMinor:100000},{serviceKey:crypto.randomUUID()}]){
    await assert.rejects(saveInquiry(env,site,{...data,...change}),{publicStatus:409});
  }
  env.RNX_FLEX_SERVICE='0';
  await assert.rejects(saveInquiry(env,site,lead('free')),{publicStatus:409});
  assert.equal((await publicSite('rate',{quantity:1})).deferredMinor,undefined);
  assert.equal((await one(db,'SELECT count(*) n FROM ops_jobs')).n,0);
  env.RNX_FLEX_SERVICE='1';
  const paid={...data,choiceKey:undefined,serviceKey:crypto.randomUUID(),paymentId:'a'.repeat(32),
    serviceFeeMinor:100000,serviceMode:'guaranteed',totalMinor:180003};
  await saveInquiry(env,site,paid);
  const {jobs,totals}=await admin('board');
  assert.equal(jobs[0].serviceMode,'guaranteed');assert.equal(jobs[0].remainingMinor,80003);
  assert.equal(totals.revenue,100000);
});

test('Yarım kalan taşıma bildirimi teklif, vade farkı ve randevu tercihini korur',async()=>{
  const {db,admin}=await setup();
  for(const mode of ['free','deferred','guaranteed']){
    const key=crypto.randomUUID(),free=mode==='free',amount=free?null:mode==='deferred'?216000:180000;
    await run(db,`INSERT INTO transport_requests(request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,price,kind,revision)
      VALUES(?,?,'05000000000','A','B',37,35,37.01,35,?,'fixed',1)`,key,site.domain,free?null:amount/100);
    await run(db,'INSERT INTO transport_request_choices VALUES(?,?,?,?,?)',key,mode,slot,free?null:180000,amount);
  }
  const {jobs}=await admin('board');
  assert.equal(jobs.length,2); // Unpaid guaranteed order cannot be imported.
  const later=jobs.find(j=>j.serviceMode==='deferred'),quote=jobs.find(j=>j.serviceMode==='free');
  assert.equal(later.serviceMode,'deferred');assert.equal(later.appointment,slot);assert.equal(later.remainingMinor,216000);
  assert.equal(quote.serviceMode,'free');assert.equal(quote.appointment,slot);assert.equal(quote.amount,null);assert.equal(quote.stage,'yeni');
  await assert.rejects(importTransport(db,site,{id:3,serviceMode:'deferred',baseMinor:180000,finalMinor:180000,paymentMethod:'later'}),{publicStatus:409});
  assert.equal((await admin('board')).jobs.length,2);
});


test('Randevulu talep doğrudan ekibe atanmaz, teyitten sonra yönlendirilebilir',async()=>{
  const {admin,team,env}=await setup();
  const {id}=await saveInquiry(env,site,lead('deferred'));
  const {job}=await admin('detail',{id});
  assert.equal(job.stage,'yeni');
  assert.equal(job.appointment,slot);
  assert.equal((await team('team')).jobs.length,0);
  await admin('assign',{id,revision:1,partner:1});
  assert.equal((await team('team')).jobs[0].appointment,slot);
});
