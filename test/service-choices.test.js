import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {sendChallenge} from '../src/transport-sms.js';
import {submitLead,applyMailState,finalizePaidService,syncServiceInquiries} from '../src/leads.js';
import {buildSites,readCatalog} from '../src/catalog.js';
import {publicationPages} from '../src/pages.js';
import {render} from '../src/render.js';

const site={domain:'sihhi-tesisat.rnxyardim.com',serviceId:'sihhi-tesisat',serviceName:'Tesisatçı',regionName:'Adana',quoteFields:[]};
const settings={RNX_SERVICE_FEE:'1',RNX_FLEX_SERVICE:'1',TRANSPORT_SMS_SECRET:'test'.repeat(12),RESEND_API_KEY:'test',LEAD_TO_EMAIL:'test@example.org'};
const origin='https://'+site.domain,phone='05000000000',paymentId='a'.repeat(32);
const image=Uint8Array.of(255,216,255,...Array(20).fill(1));

async function setup({path='/teklif-iste/',base=0,unit=0}={}){
  const key=crypto.randomUUID(),calls=[],mail=[],messages=[],links=[];
  let code,cookie='';
  const env=localTransportEnv({...settings,PAYMENTS:{
    sendCode:async message=>{code=message.code;return true;},
    sendReceipt:async message=>{messages.push(message);return true;},
    service:async p=>{
      calls.push(p);
      if(p.action==='card')return {state:'open',paymentId,url:'https://payment.rnxyardim.com/pay/'+paymentId};
      return {state:'paid',paidMinor:100000,paymentId};
    },
    customer:async p=>{if(p.action==='attach')links.push(p);return {customerId:'d'.repeat(32)};}
  }},true);
  const db=env.METRICS_DB,one=q=>db.prepare(q).first();
  if(base||unit)await db.prepare('INSERT INTO ops_rates(site,base,unit,commission) VALUES(?,?,?,250)').bind(site.domain,base,unit).run();
  const send=async(_url,p)=>{mail.push(JSON.parse(p.body));return Response.json({id:'msg'+mail.length});};
  const challenge=await sendChallenge({phone,purpose:'teklif'},site,'local',env);
  async function submit(body,extra={}){
    const headers={Origin:origin,Accept:'application/json',Cookie:cookie,...extra};
    const request=new Request(origin+path,{method:'POST',headers,body});
    const response=await submitLead(request,site,env,send);
    const updated=response.headers.get('Set-Cookie');
    if(updated)cookie=updated.split(';')[0];
    return {status:response.status,...await response.json()};
  }
  function stage(data={},headers={}){
    return submit(new URLSearchParams({name:'Mehmet',phone,area:'Adana',message:'Musluktan su damlıyor',serviceFee:'100000',
      inquiryKey:key,smsChallenge:challenge.challenge,smsCode:code,...data}),headers);
  }
  const action=(act,body,headers)=>submit(body,{'X-RNX-Action':act,'X-RNX-Inquiry':key,...headers});
  return {stage,action,env,key,db,one,send,calls,mail,messages,links};
}

test('Flex requires both flags and offers optional appointment outside the promotion accordion on all lead pages',()=>{
  const s=buildSites(readCatalog()).get(site.domain);
  for(const page of publicationPages(s).filter(p=>['contact','quote','campaign'].includes(p.type))){
    const html=render(s,page);
    for(const flag of ['RNX_SERVICE_FEE','RNX_FLEX_SERVICE'])
      assert.doesNotMatch(applyMailState(html,{...settings,[flag]:'0'}),/name="serviceMode"/);
    const form=applyMailState(html,settings,page.channel);
    assert.equal(form.match(/name="serviceMode"/g)?.length,3);
    assert.match(form,/value="guaranteed" required checked/);
    assert.match(form,/value="free"/);
    assert.match(form,/value="deferred" disabled/);
    assert.match(form,/name="confirmedMinor" disabled/);
    assert.match(form,/name="appointment"[\s\S]*<details class="extras">/);
    assert.match(form,/1.000 TL/);
    assert.match(form,/%20/);
    assert.equal(form.match(/id="sms-code"/g)?.length,1);
  }
});

test('No SMS, wrong number, disabled flag and unrecognized modes cannot place an order',async()=>{
  const {stage,env,one,calls}=await setup();
  const free={serviceMode:'free'};
  assert.equal((await stage({...free,smsCode:''})).status,401);
  assert.equal((await stage({...free,phone:'05550000000'})).status,401);
  assert.equal((await stage({...free,phone:'03220000000'})).status,422);
  assert.equal((await stage({serviceMode:'other'})).status,409);
  assert.equal((await stage({...free,serviceFee:'0'})).status,409);
  env.RNX_FLEX_SERVICE='0';
  assert.equal((await stage(free)).status,409);
  assert.equal(calls.length,0);
  assert.equal(await one('SELECT * FROM ops_jobs'),undefined);
});

test('Free quote preserves appointment, channel, email and callback. Replay cannot become a payment.',async()=>{
  const {stage,action,one,mail,messages,calls,links}=await setup({path:'/iletisim/'});
  const appointment=new Date(Date.now()+86400000).toISOString().slice(0,16);
  const data={serviceMode:'free',appointment,callback:1,kaynak:'google',email:'test@example.org',paymentId,paidMinor:100000};
  const a=await stage(data);
  assert.equal(a.state,'submitted');
  assert.equal(a.feeMinor,0);
  assert.equal(a.totalMinor,null);
  assert.match(a.message,/Ücretsiz teklif/);
  assert.equal((await stage(data)).reference,a.reference);
  assert.equal((await stage({})).status,409);
  assert.equal((await action('card')).reference,a.reference);
  const job=await one('SELECT * FROM ops_jobs');
  assert.equal(job.method,'quote');
  assert.equal(job.amount,null);
  assert.equal(job.verified,1);
  assert.equal(job.collected,0);
  assert.equal(job.channel,'google');
  assert.equal(job.appointment,appointment);
  assert.equal((await one('SELECT email FROM request_emails')).email,data.email);
  assert.match(mail[0].text,/Ücretsiz teklif/);
  assert.equal(mail.length,1);assert.equal(messages.length,1);
  assert.equal(messages[0].kind,'callback');
  assert.equal(calls.length+links.length,0);
  assert.equal(await one('SELECT * FROM ops_service_fees'),undefined);
});

test('Deferred is limited to tariff-backed quotes, requires exact confirmation and never contacts the card gateway',async()=>{
  const deferred={serviceMode:'deferred',confirmedMinor:216000};
  for(const options of [{},{path:'/iletisim/',base:180000}]){
    const {stage,one}=await setup(options);
    assert.equal((await stage(deferred)).status,409);
    assert.equal(await one('SELECT * FROM service_inquiries'),undefined);
  }
  const {stage,one,mail,messages,calls,db}=await setup({base:140000,unit:20000});
  assert.equal((await stage({serviceMode:'deferred'})).status,422);
  assert.equal((await stage({...deferred,quantity:1})).rateChanged,true);
  const data={...deferred,quantity:2,totalMinor:1,baseMinor:1,paymentId,smsChallenge:'',smsCode:''};
  const results=await Promise.all([stage(data),stage(data)]);
  const res=results.find(r=>r.ok);
  assert.equal(res?.totalMinor,216000);
  assert.equal(res.feeMinor,0);
  assert.equal(res.serviceMode,'deferred');
  assert.match(res.message,/2.160 TL/);
  const row=await one('SELECT * FROM ops_jobs');
  assert.equal(row.method,'later');
  assert.equal(row.amount,216000);
  assert.equal(row.collected,0);
  assert.equal((await one('SELECT base_minor FROM ops_job_options')).base_minor,180000);
  await db.prepare('DELETE FROM ops_rates').run();
  assert.equal((await stage(data)).reference,res.reference);
  assert.equal((await stage({...data,confirmedMinor:230000})).status,409);
  assert.equal((await one('SELECT count(*) n FROM ops_jobs')).n,1);
  assert.equal(await one('SELECT * FROM ops_service_fees'),undefined);
  assert.match(mail[0].text,/2.160 TL.*1.800 TL/);
  assert.equal(calls.length,0);assert.equal(mail.length,1);assert.equal(messages.length,1);
});

test('Free quote attachment is published once with AI consent and no payment, including duplicate upload and SMS retry',async()=>{
  const {stage,action,one,calls,messages,mail,env,send}=await setup({base:180000});
  const data={serviceMode:'free',upload:'f'.repeat(32),ai:2,aiPhoto:1};
  env.AI={run:async()=>({response:'Talebiniz alındı.'})};
  const first=await stage(data);
  assert.equal(first.state,'file');
  assert.equal(first.totalMinor,null);
  assert.equal((await action('card')).state,'file');
  assert.equal((await action('upload',image,{Cookie:''})).status,403);
  const row=await one('SELECT * FROM service_inquiries');
  assert.equal(await finalizePaidService(env,site,row.service_key,send),false);
  assert.equal(await one('SELECT * FROM ops_jobs'),undefined);
  const done=await action('upload',image);
  assert.equal(done.state,'submitted');
  assert.equal(done.attached,true);
  assert.equal(done.aiQueued,true);
  assert.equal((await action('upload',image)).reference,done.reference);
  assert.equal((await stage(data)).reference,done.reference);
  assert.equal((await one('SELECT owner FROM ops_files')).owner,'j1');
  assert.equal((await one('SELECT photo FROM ops_ai_turns')).photo,'original');
  assert.equal((await one('SELECT count(*) n FROM ops_ai_turns')).n,1);
  assert.equal((await one('SELECT count(*) n FROM ops_jobs')).n,1);
  assert.equal(messages.filter(m=>m.kind==='request').length,1);
  assert.equal(mail.length,1);
  assert.equal(calls.length,0);
});

test('Free attachment cancellation and scheduled recovery cannot turn an unpaid intent into a paid checkout',async()=>{
  const {stage,action,one,calls,db,send,env,mail}=await setup();
  const draft={serviceMode:'free',upload:'a'.repeat(32)};
  await stage(draft);
  assert.equal((await action('cancel')).state,'cancelled');
  assert.equal((await action('upload',image)).state,'cancelled');
  assert.equal(await one('SELECT * FROM ops_jobs'),undefined);
  const delayed={...draft,inquiryKey:crypto.randomUUID()};
  await stage(delayed);
  // Simulate a request interrupted after the last file write and transition.
  const {service_key:key}=await one("SELECT service_key FROM service_inquiries WHERE state='file'");
  await db.prepare('INSERT INTO ops_files(owner,part,mime,bytes) VALUES(?,0,?,?)').bind('s'+key,'image/jpeg',image.buffer).run();
  await db.prepare("UPDATE service_inquiries SET state='checking',next_check=0 WHERE service_key=?").bind(key).run();
  assert.equal(await finalizePaidService(env,site,key,send),false);
  await syncServiceInquiries(env,null,send);
  await syncServiceInquiries(env,null,send);
  assert.equal((await one('SELECT method FROM ops_jobs')).method,'quote');
  assert.equal(mail.length,1);
  assert.equal(calls.length,0);
});

test('Old client defaults to guaranteed. A concurrent free retry cannot bypass a pending deposit.',async()=>{
  const {stage,action,one,calls,links}=await setup({base:180000});
  const draft=await stage();
  assert.equal(draft.state,'ready');
  assert.equal(draft.totalMinor,180000);
  const [card,retry]=await Promise.all([action('card'),stage({serviceMode:'free'})]);
  assert.equal(card.state,'open');
  assert.equal(retry.status,409);
  assert.equal(await one('SELECT * FROM ops_jobs'),undefined);
  assert.deepEqual(links,[{action:'attach',phone:'905000000000',paymentId,tenant:'rnxyardim',origin}]);
  assert.equal((await action('status')).state,'paid');
  assert.equal((await one('SELECT mode FROM ops_job_options')).mode,'guaranteed');
  assert.equal((await one('SELECT fee_minor FROM ops_service_fees')).fee_minor,100000);
  assert.equal((await one('SELECT amount FROM ops_jobs')).amount,180000);
  assert.deepEqual(calls.map(c=>c.action),['card','status']);
});

test('Concurrent different modes sharing one intent produce just one outcome and can never relabel that job',async()=>{
  const {stage,action,one,mail,messages}=await setup({base:180000});
  // Verify the device first, so both contenders are independently authorized.
  await stage({serviceMode:'free',upload:'b'.repeat(32),inquiryKey:crypto.randomUUID()});
  const [guaranteed,free]=await Promise.all([stage({serviceMode:'guaranteed'}),stage({serviceMode:'free'})]);
  assert.deepEqual([guaranteed.status,free.status].sort(),[200,409]);
  if(guaranteed.status===200){
    assert.equal(await one('SELECT * FROM ops_jobs'),undefined);
    await action('card');
    await action('status');
  }
  assert.equal((await one('SELECT count(*) n FROM ops_jobs')).n,1);
  assert.equal((await one('SELECT method FROM ops_jobs')).method,guaranteed.status===200?'service':'quote');
  assert.equal((await one('SELECT count(*) n FROM ops_service_fees')).n,guaranteed.status===200?1:0);
  assert.equal(mail.length,1);
  assert.equal(messages.length,1);
});

test('Delayed second upload cannot leave a loose file after the first upload dispatches',async()=>{
  const {stage,action,one,mail,messages,db}=await setup();
  await stage({serviceMode:'free',upload:'b'.repeat(32)});
  const {storeFile}=await import('../src/ops-files.js');
  const key=(await one('SELECT service_key FROM service_inquiries')).service_key;
  let unblock,started;
  const blocked=new Promise(resolve=>{unblock=resolve;});
  const reading=new Promise(resolve=>{started=resolve;});
  const req={headers:new Headers(),body:{getReader(){
    let done=false;
    return {async read(){
      if(done)return {done:true};
      done=true;started();await blocked;
      return {done:false,value:image};
    }};
  }}};
  const late=storeFile(req,db,null,key);
  await reading;
  assert.equal((await action('upload',image)).state,'submitted');
  unblock();
  await assert.rejects(late,{publicStatus:409});
  assert.equal((await one('SELECT count(*) n FROM ops_files')).n,1);
  assert.equal((await one('SELECT owner FROM ops_files')).owner,'j1');
  assert.equal(mail.length,1);
  assert.equal(messages.length,1);
});

test('Yerinde hizmet taleplerinin hepsinde kartla ön ödeme ve ücretsiz telefonla dönüş seçenekleri var',async()=>{
  const sites=buildSites(readCatalog());
  const services=new Set();
  for(const [domain,site] of sites){
    if(site.publication.domain!==domain)continue;
    services.add(site.publication.service);
    for(const p of publicationPages(site).filter(p=>['contact','quote','campaign'].includes(p.type))){
      const form=applyMailState(render(site,p),settings,p.channel);
      assert.match(form,/value="guaranteed"[\s\S]*?1.000 TL ön ödeme toplam hizmet bedelinden düşülür/,domain+p.path);
      assert.match(form,/value="free"[\s\S]*?Ön ödeme yok[\s\S]*?sizi arayacağız/,domain+p.path);
    }
  }
  for(const name of ['sihhi-tesisat','yol-yardim','motosiklet-tamircisi'])assert.ok(services.has(name));
  const {stage,one,calls}=await setup();
  const response=await stage({serviceMode:'free'});
  assert.equal(response.state,'submitted');
  assert.match(response.summary,/sizi arayacağız/);
  assert.equal((await one('SELECT callback FROM ops_jobs')).callback,1);
  assert.equal(calls.length,0);
});
