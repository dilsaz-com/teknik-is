import test from 'node:test';
import assert from 'node:assert/strict';
import {localTransportEnv} from '../src/transport-local.js';
import {sendChallenge} from '../src/transport-sms.js';
import {submitLead,syncServiceInquiries,finalizePaidService,applyMailState} from '../src/leads.js';
import {buildSites,readCatalog} from '../src/catalog.js';
import {publicationPages} from '../src/pages.js';
import {render} from '../src/render.js';

const site={domain:'sihhi-tesisat.rnxyardim.com',serviceId:'sihhi-tesisat',serviceName:'Tesisatçı',regionName:'Adana',quoteFields:['Yeri']};
const settings={RNX_SERVICE_FEE:'1',TRANSPORT_SMS_SECRET:'test'.repeat(12),RESEND_API_KEY:'mock',LEAD_TO_EMAIL:'test@example.net'};
const origin='https://'+site.domain;
const paymentId='f'.repeat(32),payurl='https://payment.rnxyardim.com/pay/'+paymentId;
const paid={state:'paid',paymentId,paidMinor:100000};
const opened={state:'open',paymentId,url:payurl};
async function setup(path='/teklif-iste/',amount){
  const token=crypto.randomUUID(),messages=[],mail=[],calls=[],grants=[];
  const remote={...opened};
  let code,cookie='';
  const env=localTransportEnv({...settings,PAYMENTS:{
    sendCode:async msg=>{code=msg.code;return true;},
    sendReceipt:async msg=>{messages.push(msg);return true;},
    service:async data=>{
      calls.push(data);
      if(data.action==='cancel'&&!['pending','paid'].includes(remote.state))remote.state='cancelled';
      return {...remote};
    },
    wallet:async data=>{grants.push(data);return {enabled:true,grant:'grant-for-phone'};}
  }},true);
  const db=env.METRICS_DB,one=q=>db.prepare(q).first();
  if(amount)await db.prepare('INSERT INTO ops_rates(site,base,unit,commission) VALUES(?,?,0,250)').bind(site.domain,amount).run();
  const send=async(url,options)=>{mail.push(options);return Response.json({id:'mail-id'});};
  async function submit(body,extra={}){
    const request=new Request(origin+path,{method:'POST',headers:{Origin:origin,Accept:'application/json',Cookie:cookie,...extra},body});
    const response=await submitLead(request,site,env,send);
    const updated=response.headers.get('Set-Cookie');
    if(updated)cookie=updated.split(';')[0];
    const result=await response.json();
    return {status:response.status,...result};
  }
  const phone='05000000000';
  const challenge=await sendChallenge({phone,purpose:'teklif'},site,'local',env);
  const stage=(extra={})=>submit(new URLSearchParams({name:'Mehmet',phone,area:'Adana',message:'Musluktan su damlıyor',
    inquiryKey:token,serviceFee:'100000',smsChallenge:challenge.challenge,smsCode:code,...extra}));
  const action=(action,extra={},body)=>submit(body,{'X-RNX-Action':action,'X-RNX-Inquiry':token,...extra});
  return {stage,action,one,token,remote,env,mail,messages,calls,grants,db,send};
}

test('All service request pages show a single SMS dialog, the service fee and clear minimum when enabled',()=>{
  for(const [host,s] of buildSites(readCatalog())){
    if(host!==s.publication.domain)continue;
    for(const page of publicationPages(s).filter(p=>['contact','quote','campaign'].includes(p.type))){
      const html=applyMailState(render(s,page),settings,page.channel);
      assert.equal(html.match(/id="sms-code"/g)?.length,1,host);
      assert.equal(html.match(/data-service-fee/g)?.length,1,host);
      assert.match(html,/en düşük hizmet bedeli 1.000 TL/);
      assert.match(html,/1.000 TL ödemeye geç/);
      assert.match(html,/src="\/inquiry-payment.js"/);
    }
  }
});

test('Payment key is server-only, phone verification precedes checkout and amount cannot be changed by the caller',async()=>{
  const {stage,action,one,token,calls,remote,messages,mail,grants}=await setup('/teklif-iste/',180000);
  assert.equal((await stage({serviceFee:99999})).status,409);
  assert.equal((await stage({smsCode:''})).status,401);
  const draft=await stage({status:'paid',totalMinor:'9',paymentId});
  assert.equal(draft.state,'ready');
  assert.equal(draft.totalMinor,180000);
  const row=await one('SELECT * FROM service_inquiries');
  assert.notEqual(row.service_key,token);
  assert.doesNotMatch(row.payload,/smsCode|smsChallenge|paymentId/);
  assert.equal((await stage({message:'Musluğu değiştireceğim.'})).status,409);
  assert.equal((await action('card',{Cookie:''})).status,403);
  assert.equal((await action('card',{Origin:'https://other.example.org'})).status,403);
  assert.equal((await action('status',{'X-RNX-Inquiry':crypto.randomUUID()})).status,404);
  assert.equal(calls.length,0);
  const checkout=await action('card');
  assert.equal(checkout.grant,'grant-for-phone');
  assert.equal(checkout.url,payurl);
  assert.equal(checkout.phone,'05000000000');
  assert.equal(grants[0].phone,'905000000000');
  assert.deepEqual(calls[0],{origin,action:'card',key:row.service_key,service:site.serviceId,totalMinor:180000});
  assert.equal((await action('status')).grant,undefined);
  for(const mode of ['open','starting','pending','review','failed','paid']){
    Object.assign(remote,{state:mode,paidMinor:99999});
    assert.equal((await action('status')).ok,false);
  }
  assert.equal((await one('SELECT count(*) AS n FROM ops_jobs')).n,0);
  assert.equal(mail.length+messages.length,0);
  Object.assign(remote,paid);
  await Promise.all([action('status'),action('status')]);
  const result=await action('status');
  assert.equal(result.ok,true);
  assert.match(result.reference,/^RNX-\d{6}$/);
  assert.equal((await action('card')).reference,result.reference);
  assert.equal((await stage()).reference,result.reference);
  assert.equal(messages.length,1);assert.equal(mail.length,1);
  assert.match(mail[0].body,/Tahmini kalan tutar: 800 TL/);
  assert.equal((await one('SELECT count(*) AS n FROM ops_jobs')).n,1);
  const job=await one('SELECT * FROM ops_jobs');
  assert.equal(job.verified,1);
  assert.equal(job.amount,180000);
  assert.equal(job.collected,0);
  assert.equal((await one('SELECT * FROM ops_service_fees')).fee_minor,100000);
  assert.equal((await one('SELECT payload FROM service_inquiries')).payload,null);
});

test('Unknown-price callback recovered by the scheduled verifier after the tab closes',async()=>{
  const {stage,action,one,remote,calls,messages,mail,db,env,send}=await setup('/iletisim/');
  assert.equal((await stage({callback:1})).totalMinor,null);
  await action('card');
  Object.assign(remote,paid);
  await db.prepare('UPDATE service_inquiries SET next_check=0').run();
  await syncServiceInquiries(env,null,send);
  await syncServiceInquiries(env,null,send);
  const job=await one('SELECT * FROM ops_jobs');
  assert.equal(job.amount,null);
  assert.equal(job.callback,1);
  assert.equal(job.collected,0);
  assert.equal(mail.length,1);
  assert.equal(messages[0].kind,'callback');
  assert.deepEqual(calls.map(c=>c.action),['card','status']);
  assert.equal((await action('status')).ok,true);
});

test('A staged attachment stays private until confirmed. Recovery and callbacks never duplicate it.',async()=>{
  const {stage,action,one,remote,calls,messages,mail,env,send}=await setup('/teklif-iste/',50000);
  const file=Uint8Array.of(255,216,255,...Array(20).fill(1));
  const draft=await stage({upload:'a'.repeat(32)});
  assert.equal(draft.state,'file');
  assert.equal(draft.totalMinor,100000);
  assert.equal((await action('card')).state,'file');
  assert.equal(calls.length,0);
  assert.equal((await action('upload',{},file)).state,'ready');
  assert.match((await one('SELECT owner FROM ops_files')).owner,/^s/);
  await action('card');
  Object.assign(remote,paid);
  const key=calls[0].key;
  assert.equal(await finalizePaidService(env,{...site,domain:'other.example'},key,send),false);
  assert.equal(await finalizePaidService(env,site,key,send),true);
  assert.equal(await finalizePaidService(env,site,key,send),true);
  assert.equal((await one('SELECT owner FROM ops_files')).owner,'j1');
  assert.equal((await one('SELECT collected FROM ops_jobs')).collected,1);
  assert.equal((await action('status')).attached,true);
  assert.equal(messages.length,1);assert.equal(mail.length,1);
});

test('Cancellation closes only unstarted checkouts and erases drafts without a dispatch',async()=>{
  const {stage,action,one,remote,messages,mail}=await setup();
  await stage();await action('card');
  remote.state='pending';
  assert.equal((await action('cancel')).state,'pending');
  remote.state='failed';
  assert.equal((await action('cancel')).state,'cancelled');
  assert.equal((await action('card')).state,'cancelled');
  assert.equal((await one('SELECT payload FROM service_inquiries')).payload,null);
  assert.equal((await one('SELECT count(*) AS n FROM ops_jobs')).n,0);
  assert.equal(messages.length+mail.length,0);
});

test('Teklif ödemesi sadece onaylı talebin iletişim bilgileri ile bilet üretir',async()=>{
  const {env,stage,action}=await setup();
  const tickets=[],ticket='a'.repeat(64);
  env.PAYMENTS.prefill=async data=>{tickets.push(data);return {ticket};};
  await stage({email:'test@example.org',serviceLabel:'Seyhan Mahallesi',serviceCoords:'[37.1,35.2]',area:'Bina 2'});
  await action('card',{Cookie:''});
  await action('status');
  assert.equal(tickets.length,0);
  const checkout=await action('card');
  assert.equal(checkout.ticket,ticket);
  assert.deepEqual(tickets,[{tenant:'rnxyardim',origin,paymentId,phone:'905000000000',name:'Mehmet',
    email:'test@example.org',address:'Seyhan Mahallesi · Bina 2'}]);
  assert.doesNotMatch(JSON.stringify(checkout),/test@example.org|Mehmet/);
  await action('status');
  assert.equal(tickets.length,1);
});
