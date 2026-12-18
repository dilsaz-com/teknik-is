import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readCatalog,buildSites,leadContext} from '../src/catalog.js';
import {publicationPages} from '../src/pages.js';
import {render} from '../src/render.js';
import {partnerHost,partnerPath,transportServices} from '../src/locations.js';
import {transportApi} from '../src/transport.js';
import {transportAdmin} from '../src/transport-admin.js';
import {checkChallenge} from '../src/transport-sms.js';
import {localTransportEnv} from '../src/transport-local.js';

const sites=buildSites(readCatalog()),site=leadContext(sites.get(partnerHost));
const origin='https://'+partnerHost;
const data={kind:'arac',name:'Örnek Kişi',phone:'05000000000',coords:[36.9914,35.3213],source:'instagram'};
const secret='local-only';
const auth={Authorization:'Basic '+Buffer.from('admin:'+secret).toString('base64')};
function setup(t){
  const sms=[],mail=[],receipts=[];
  const env=localTransportEnv({RESEND_API_KEY:'mock',LEAD_TO_EMAIL:'system@example.invalid',RESEND_FROM_EMAIL:'partner@example.invalid',
    METRICS_ADMIN_SHA256:createHash('sha256').update(secret).digest('hex'),TRANSPORT_SMS_SECRET:'test-only-'.repeat(4),
    PAYMENTS:{sendReceipt:async data=>{receipts.push(data);return true;},sendCode:async msg=>{sms.push(msg);return true;}}},true);
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'https://api.resend.com/emails');
    mail.push({message:JSON.parse(opts.body),key:opts.headers['Idempotency-Key']});
    return env.rejectMail?Response.json({error:true},{status:503}):Response.json({id:'mock'});
  });
  const post=(action,input,headers={},target=site)=>transportApi(new Request(origin+'/api/tasima/'+action,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(input)
  }),target,env);
  const apply=(input,headers)=>post('basvuru',input,headers);
  async function proof(phone=data.phone,purpose='basvuru'){
    const res=await post('sms',{purpose,phone});
    assert.equal(res.status,200);
    const {challenge}=await res.json();
    return {smsChallenge:challenge,smsCode:sms.at(-1).code};
  }
  const admin=(fields,headers=auth)=>transportAdmin(new Request(origin+'/admin/tasima/?basvurular=1',{
    headers:{Origin:origin,...headers},...(fields?{method:'POST',body:new URLSearchParams(fields)}:{})
  }),env);
  return {env,sms,mail,post,apply,proof,admin,receipts};
}

test('36 yayın tek başvuru merkezine bağlanır ve reklamlar müşteri formlarından ayrıdır',()=>{
  let homes=0,pages=0;
  for(const item of new Set(sites.values())){
    const home=render(item);
    const eligible=transportServices.has(item.service.id);
    assert.equal(home.includes('class="partner-link"'),eligible);
    if(eligible){
      homes++;
      const rel=item.publication.domain===partnerHost?partnerPath:'https://'+partnerHost+partnerPath+'?bolge=';
      assert.ok(home.includes('href="'+rel));
      assert.ok(home.indexOf('class="route-entry"')<home.indexOf('class="partner-link"'));
    }
    for(const page of publicationPages(item).filter(p=>p.type==='partner')){
      pages++;
      assert.equal(item.publication.domain,partnerHost);
      const html=render(item,page);
      assert.ok(html.includes('data-partner-form')&&html.includes('data-partner-result'));
      assert.match(html,/<input name="phone" type="tel"[^>]* required>/);
      assert.match(html,/<input name="email" type="email" maxlength="254" autocomplete="email" placeholder="adiniz@ornek\.com">/);
      assert.ok(html.includes('data-channel="'+(page.channel||'')+'"'));
      assert.ok(html.includes('id="sms-code"')&&!html.includes('data-inquiry'));
      assert.equal((html.match(/id="route-map"/g)||[]).length,1);
      assert.match(html,/data-map-panel[^>]*>[\s\S]+id="map-query"[\s\S]+data-matches[\s\S]+id="route-map"[\s\S]+data-confirm-map disabled/);
    }
  }
  assert.equal(homes,36);assert.equal(pages,3);
});

test('Müşteri ve iş ortağı kodları birbirinin yerine kullanılamaz',async t=>{
  const {env,apply,proof,mail}=setup(t);
  const customer=await proof(data.phone,'talep');
  assert.equal((await apply({...data,...customer})).status,401);
  const other='05000000001';
  const partner=await proof(other);
  assert.equal(await checkChallenge(env,site,'talep',other,partner,[]),false);
  assert.equal(mail.length,0);
  assert.equal((await apply({...data,phone:other,...partner})).status,200);
});

test('Çekici başvurusunda e-posta isteğe bağlı ve özel kalır, SMS ile doğrulanmış telefon zorunludur',async t=>{
  const {env,apply,proof,mail,admin,sms,receipts}=setup(t);
  const email='test&kisi@example.org';
  assert.equal((await apply({...data,email,phone:''})).status,422);
  for(const invalid of ['test','a@b.c\r\nCc: a@b.c','a@b.c,b@c.d',['a@b.c']])
    assert.equal((await apply({...data,email:invalid})).status,422);
  assert.equal((await apply({...data,email})).status,401);
  assert.equal(mail.length,0);
  const first=await apply({...data,email:' '+email+' ',...await proof()});
  const Cookie=first.headers.get('Set-Cookie').split(';')[0];
  assert.equal(first.status,200);
  assert.equal((await (await apply({...data,email:'replacement@example.com'},{Cookie})).json()).duplicate,true);
  assert.equal(mail.length,1);
  assert.equal(mail[0].message.reply_to,email);
  assert.ok(mail[0].message.text.includes(email));
  assert.match(mail[0].message.html,/test&amp;kisi@example.org/);
  assert.match(await (await admin()).text(),/test&amp;kisi@example.org/);
  assert.equal(env.METRICS_DB.prepare("SELECT email FROM request_emails WHERE request_key='towpartner:1'").first().email,email);
  assert.ok(!JSON.stringify([await first.json(),sms,receipts]).includes(email));
});

test('Başvuru yalnız doğru SMS ve konumla yapılır. Aynı numaraya tek kayıt ve tek bildirim gider',async t=>{
  const {env,sms,mail,post,apply,proof,receipts}=setup(t);
  assert.equal((await apply(data)).status,401);
  assert.equal((await apply(data,{Origin:'https://other.example'})).status,403);
  assert.equal((await post('basvuru',data,{}, {...site,domain:'tarsus-cekici.rnxyardim.com'})).status,404);
  for(const bad of [{coords:[0,0]},{coords:null},{phone:'02120000000'},{name:'Tek'},{name:'<script>'},{source:'email'},{kind:'test'},{kind:['arac']},{source:['site']}])
    assert.equal((await apply({...data,...bad})).status,422);
  const otp=await proof();
  assert.equal(sms[0].purpose,'basvuru');
  assert.equal((await apply({...data,...otp,smsCode:otp.smsCode==='000000'?'111111':'000000'})).status,401);
  assert.equal(mail.length,0);
  const replies=await Promise.all([apply({...data,...otp}),apply({...data,...otp})]);
  const Cookie=replies[0].headers.get('Set-Cookie').split(';')[0];
  const answers=await Promise.all(replies.map(r=>r.json()));
  assert.equal(answers.filter(r=>r.duplicate).length,1);
  const reference=answers.find(r=>!r.duplicate).reference;
  assert.match(reference,/^RNX-[1-9]\d{5}$/);
  assert.ok(answers.every(a=>a.reference===reference));
  const again={...data,kind:'firma',name:'Başka Firma',phone:'+90 (500) 000-00-00',source:'facebook'};
  assert.equal((await apply(again)).status,401);
  assert.deepEqual(await (await apply(again,{Cookie})).json(),{duplicate:true,reference});
  assert.deepEqual(receipts,[{kind:'partner',reference:reference.slice(4),phone:'905000000000'}]);
  assert.ok(mail[0].message.subject.includes(reference));
  const rows=env.METRICS_DB.prepare('SELECT * FROM transport_partners').all().results;
  assert.equal(rows.length,1);assert.equal(rows[0].name,data.name);assert.equal(rows[0].notified,1);
  assert.equal(mail.length,1);assert.equal(sms.length,1);
  const counts=env.METRICS_DB.prepare("SELECT path,total FROM daily_counts WHERE event='generate_lead'").all().results;
  assert.equal(counts.length,1);assert.equal(counts[0].path,partnerPath+'instagram/');assert.equal(counts[0].total,1);
  const {message}=mail[0];
  assert.deepEqual(message.to,['system@example.invalid']);
  assert.match(message.subject,/Instagram/);
  assert.match(message.html,/href="tel:\+905000000000"/);
  assert.match(message.html,/Çınarlı Mahallesi.*Seyhan/);
  assert.match(message.text,/google\.com\/maps\/search\/\?api=1&query=36.9914%2C35.3213/);
  assert.ok(!message.text.includes(otp.smsChallenge));
});

test('Onaylanan yer, sokak adresi ve harita bağlantısı birlikte saklanır',async t=>{
  const {env,apply,proof,mail}=setup(t);
  assert.equal((await apply({...data,address:'<h1>geçersiz</h1>'})).status,422);
  assert.equal((await apply({...data,address:'Test İş Merkezi',...await proof()})).status,200);
  const row=env.METRICS_DB.prepare('SELECT address,lat,lon FROM transport_partners').first();
  assert.match(row.address,/Test İş Merkezi · Çınarlı Mahallesi/);
  assert.deepEqual([row.lat,row.lon],data.coords);
  assert.ok(mail[0].message.text.includes(row.address));
});

test('Firma kaydı e-posta hatasında saklanır ve yalnız yönetici yeniden gönderebilir',async t=>{
  const {env,mail,apply,proof,admin}=setup(t);
  env.rejectMail=true;
  t.mock.method(console,'error',()=>{});
  const company={...data,kind:'firma',name:'Test & Ortakları',source:'facebook',email:'firma@example.org',...await proof()};
  const r=await apply(company);
  assert.equal(r.status,200);
  const Cookie=r.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await (await apply(company,{Cookie})).json()).duplicate,true);
  assert.equal(mail.length,1);
  assert.equal((await admin(null,{})).status,401);
  const page=await (await admin()).text();
  assert.match(page,/Test &amp; Ortakları/);assert.match(page,/Facebook/);
  assert.match(page,/E-postayı tekrar gönder/);
  const retry={id:'1',retry:'1'};
  assert.equal((await admin(retry,{...auth,Origin:'https://example.org'})).status,403);
  env.rejectMail=false;
  assert.equal((await admin(retry)).status,303);await admin(retry);
  assert.equal(mail.length,2);assert.deepEqual(mail[0],mail[1]);
  assert.equal(mail[1].message.reply_to,company.email);
  assert.equal(env.METRICS_DB.prepare("SELECT total FROM daily_counts WHERE path='/cekici-basvuru/facebook/'").first().total,1);
  assert.equal((await admin({id:'1',status:'arandi'})).status,303);
  const updated=await (await admin()).text();
  assert.match(updated,/value="arandi" selected/);
  assert.doesNotMatch(updated,/E-postayı tekrar gönder/);
});
