import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../public/merkez.js',import.meta.url),'utf8');
const next=()=>new Promise(resolve=>setImmediate(resolve));
const id='c'.repeat(32),ticket='sc_'+'d'.repeat(64);

async function portal(saved){
  const screen={},tabs={classList:{toggle(){}}},notice={scrollIntoView(){}};
  const listeners={},api=[],posts=[];
  const state={approved:false,ticket};
  const document={
    querySelector:s=>({'#screen':screen,'#notice':notice,'#tabs':tabs,'#tools':{}})[s],
    addEventListener(name,listener){listeners[name]=listener;},
    body:{dataset:{},setAttribute(){},removeAttribute(){},append(form){state.form=form;}},
    createElement(tag){
      if(tag==='input')return {};
      if(tag!=='form')throw Error('Beklenmeyen öğe');
      return {fields:[],append(field){this.fields.push(field);},remove(){state.form=null;},
        submit(){posts.push({method:this.method,action:this.action,target:this.target,
          fields:this.fields.map(({type,name,value})=>({type,name,value}))});}};
    }
  };
  const fetch=async(url,opts)=>{
    api.push({url,body:JSON.parse(opts.body)});
    if(url.endsWith('/start-saved-card'))return Response.json({ticket:state.ticket,url:'https://example.invalid'});
    if(url.endsWith('/remove-saved-card'))return Response.json({deleted:true});
    return Response.json({cards:[{id:'a'.repeat(32),brand:'Visa',last4:'9876'}],saved});
  };
  const location=new URL('https://rnxyardim.com/taleplerim/#kartlarim');
  runInNewContext(script,{document,window:{addEventListener(){}},navigator:{},location,
    fetch,clearInterval,confirm:()=>state.approved});
  await next();
  const click=async act=>{
    listeners.click({target:{closest:()=>({dataset:{act,id}})}});
    await next();
  };
  return {api,posts,screen,notice,state,click,location};
}

test('Kartlarım bağlantısı kasaya yalnızca bileti üst sayfadan POST eder, silmeden önce onay ister',async()=>{
  const {api,posts,screen,notice,state,click,location}=await portal({canSave:true,cards:[{id,last4:'0001'}]});
  assert.equal(api[0].url,'/api/merkez/cards');
  assert.match(screen.innerHTML,/RNX kart kasası.*?0001.*?Ödeme sırasında kaydedilen kartlar.*?9876/s);
  assert.match(screen.innerHTML,/ödeme veya abonelik başlatmaz/);
  assert.match(screen.innerHTML,/kartın size ait olduğunu doğrulamaz/);
  assert.doesNotMatch(screen.innerHTML,/<input|sc_|<iframe/);
  await click('start-saved-card');
  assert.deepEqual(posts,[{method:'post',target:'_top',action:'https://kasa.rnxyardim.com/cards/new',
    fields:[{type:'hidden',name:'ticket',value:ticket}]}]);
  assert.equal(state.form,null);
  assert.equal(location.href,'https://rnxyardim.com/taleplerim/#kartlarim');
  state.ticket='wrong';
  await click('start-saved-card');
  assert.equal(posts.length,1);
  assert.match(notice.textContent,/açılamadı/);
  await click('remove-saved-card');
  assert.equal(api.length,3);
  state.approved=true;
  await click('remove-saved-card');
  assert.deepEqual(api.slice(-2),[
    {url:'/api/merkez/remove-saved-card',body:{cardId:id,confirm:true}},
    {url:'/api/merkez/cards',body:{}}
  ]);
});

test('Kasa kapalıyken mevcut ödeme kartları görünür, yeni kayıt butonu sunulmaz',async()=>{
  const legacy=await portal();
  assert.doesNotMatch(legacy.screen.innerHTML,/RNX kart kasası|start-saved-card/);
  assert.match(legacy.screen.innerHTML,/Visa · •••• 9876/);
  const readOnly=await portal({canSave:false,cards:[{id,last4:'0001'}]});
  assert.match(readOnly.screen.innerHTML,/data-act="remove-saved-card"/);
  assert.doesNotMatch(readOnly.screen.innerHTML,/data-act="start-saved-card"/);
});
