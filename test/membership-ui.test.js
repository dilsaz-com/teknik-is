import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../public/merkez.js',import.meta.url),'utf8');
const next=()=>new Promise(resolve=>setImmediate(resolve));

test('Önceki ödeme incelenirken bağlantı açılmaz, yeniden denemede otomatik yenileme kendiliğinden seçilmez',async()=>{
  const listeners={},requests=[],controls=[],state={},error={};
  const dialog={open:true,dataset:{},classList:{remove(){},add(){}},
    hasAttribute:()=>false,setAttribute(){},removeAttribute(){}};
  const body={childElementCount:1,querySelector(selector){
    if(selector==='.payment-actions')return {insertAdjacentHTML:(_,html)=>controls.push(html)};
    return null;
  }};
  const document={
    querySelector:s=>({'#screen':{},'#notice':{scrollIntoView(){}},'#tabs':{classList:{toggle(){}}},'#tools':{},
      '#members':dialog,'#member-body':body,'#member-error':error,'#payment-state':state,'#subscribe':{elements:{}}})[s],
    addEventListener(name,listener){listeners[name]=listener;},
    body:{dataset:{},setAttribute(){},removeAttribute(){}}
  };
  const limits={messages:10,photos:3,videos:1};
  const plus={plan:'plus',name:'Plus',amountMinor:7900,recurringAvailable:true,limits};
  const membership={plan:'free',name:'Ücretsiz',limits,enabled:true,oneTimeAvailable:true,
    renewalProvider:'paytr',plans:[plus],order:{...plus,key:'old',state:'review',recurring:true,
      canRequestRetry:true,url:'https://payment.rnxyardim.com/pay/'+'b'.repeat(32)}};
  const fetch=async(url,options)=>{
    if(url.endsWith('/cards'))return Response.json({cards:[]});
    requests.push({url,body:JSON.parse(options.body)});
    return Response.json({membership});
  };
  const location=new URL('https://rnxyardim.com/taleplerim/#kartlarim');
  let approved=false;
  runInNewContext(script,{document,window:{addEventListener(){}},navigator:{},location,
    fetch,clearInterval,clearTimeout,setTimeout:()=>0,confirm:()=>approved});
  await next();
  const click=async act=>{
    listeners.click({target:{closest:()=>({dataset:{act,id:'old'}})}});
    await next();
    assert.equal(error.textContent,'');
  };
  await click('plans');
  assert.match(controls[0],/data-act="retry-plan"/);
  assert.match(body.innerHTML,/Ödeme durumunu kontrol et/);
  assert.doesNotMatch(body.innerHTML,/<iframe|payment\.rnxyardim\.com/);
  await click('refresh-plan');
  assert.deepEqual(requests.at(-1),{url:'/api/merkez/membership-recheck',body:{}});
  await click('retry-plan');
  assert.equal(requests.length,2);
  approved=true;
  await click('retry-plan');
  assert.match(state.textContent,/yeni bağlantı oluşturulmadı/);
  assert.doesNotMatch(body.innerHTML,/id="subscribe"/);
  membership.order=null;
  membership.retryPlan='plus';
  await click('retry-plan');
  assert.deepEqual(requests.at(-1),{url:'/api/merkez/membership-retry',body:{key:'old',confirm:true}});
  assert.match(body.innerHTML,/id="subscribe"/);
  assert.match(body.innerHTML,/name="consent"/);
  assert.match(body.innerHTML,/name="recurring" value="paytr"/);
  assert.equal(body.innerHTML.match(/type="checkbox"/g)?.length,1);
  assert.match(body.innerHTML,/Kart saklama hizmeti · PayTR/);
  assert.match(body.innerHTML,/iptal edene kadar her ay/);
  assert.doesNotMatch(body.innerHTML,/checked|<iframe|payment\.rnxyardim\.com/);
  assert.ok(!requests.some(r=>r.url.endsWith('/membership-start')));
  membership.order={...plus,key:'new',state:'open',url:'https://payment.rnxyardim.com/pay/'+'a'.repeat(32)};
  state.insertAdjacentHTML=(_,html)=>controls.push(html);
  await click('plans');
  const launch=controls.at(-1);
  assert.match(launch,/method="post" action="\/api\/merkez\/membership-checkout" target="_blank" rel="noopener"/);
  assert.match(launch,/name="key" value="new"/);
  assert.doesNotMatch(launch,/<iframe|noreferrer|payment\.rnxyardim\.com|phone|address|email/);
  listeners.submit({target:{id:'member-checkout'},preventDefault(){assert.fail('native launch stopped');}});
});
