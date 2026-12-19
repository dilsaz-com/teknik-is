import {bad,one,rows,run,query,string,num,uuid} from './ops-data.js';
import {readFile,imageAssessment} from './ops-files.js';
import {mobileNumber} from './transport-sms.js';

import {system,buildContext,directReply} from './assistant-context.js';
import {accessFor,admission,usage,membership} from './membership.js';

const maxJpeg=550000;
function clean(value){
  return value.replace(/https?:\/\/\S+|\S+@\S+|\b(?:TR\s*)?\d(?:[ ().+-]*\d){6,}\b|\b\d{2}\s*[a-zA-Z]{1,3}\s*\d{2,4}\b/gi,'[gizlendi]').trim();
}
function responseFields(raw){
  if(raw&&typeof raw==='object')raw=JSON.stringify(raw);
  if(typeof raw!=='string')throw Error('Invalid assistant result');
  const text=raw.replace(/^\s*```(?:json)?|```\s*$/gi,'').trim();
  let obj;
  try{obj=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));}
  catch{
    if(/[{}]|"technical"|"operator"/.test(text))throw Error('Incomplete result');
    obj={answer:text};
  }
  const safe=(v,max)=>typeof v==='string'?clean(v).slice(0,max):'';
  const answer=safe(obj?.answer,1600);
  if(!answer)throw Error('Empty response');
  return {answer,technical:safe(obj.technical,700),operator:safe(obj.operator,700)};
}

function asBase64(bytes){
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
}

async function getPhoto(db,turn){
  if(turn.photo==='original'){
    const file=await readFile(db,'j'+turn.job);
    if(file.type!=='image/jpeg'||file.size>maxJpeg)bad('Görsel için küçük bir JPEG gerekli.');
    return new Uint8Array(await file.arrayBuffer());
  }
  const row=await one(db,'SELECT jpeg FROM ops_ai_photos WHERE turn=? AND created>unixepoch()-2592000',turn.id);
  if(!row)bad('Fotoğrafın erişim süresi doldu.',404);
  return new Uint8Array(row.jpeg);
}

export async function customerPhoto(db,phone,id){
  const t=await one(db,`SELECT t.id,t.job,t.photo FROM ops_ai_turns t JOIN ops_jobs j ON j.id=t.job
    WHERE t.id=? AND j.verified=1 AND j.phone=? AND j.stage!='arsiv' AND t.photo!=''`,num(id),phone);
  if(!t)bad('Fotoğraf bulunamadı.',404);
  return new Response(await getPhoto(db,t),{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"}});
}

async function generate(env,j,t){
  const db=env.METRICS_DB;
  const bytes=t.photo?await getPhoto(db,t):null;
  const history=await rows(db,`SELECT question,answer FROM ops_ai_turns
    WHERE job=? AND state='ready' AND id<? ORDER BY id DESC LIMIT 6`,j.id,t.id);
  history.reverse();
  const direct=directReply(j,t,history);
  if(direct)return direct;
  if(!env.AI)throw Error('Unavailable');
  const context=buildContext(j,t,history);
  const paid=t.paidAccess;
  const quota=await one(db,`INSERT INTO ops_usage VALUES(date('now'),?,1)
    ON CONFLICT(day,kind) DO UPDATE SET n=n+1 WHERE n<? RETURNING n`,
    paid?(bytes?'paid-vision':'paid-assistant'):(bytes?'vision':'assistant'), paid?(bytes?500:2000):(bytes?10:100));
  if(!quota)bad('Günlük asistan kapasitesi doldu.',429);
  const params={temperature:0.2,max_tokens:520};
  const output=bytes
    ?await imageAssessment(env.AI,system,context,asBase64(bytes),params.max_tokens)
    :await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast',{...params,messages:[
      {role:'system',content:system},{role:'user',content:context}]});
  return responseFields(output.response);
}

// The lease and the transition into ready reserve one notification. Never
// retry a provider timeout: an SMS may already have been accepted.
async function answer(env,j,t){
  const db=env.METRICS_DB;
  let timer,ok;
  try{
    const result=await Promise.race([generate(env,j,t),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('AI timeout')),21000);
    })]);
    const phone=mobileNumber(j.phone);
    ok=await one(db,`UPDATE ops_ai_turns SET answer=?,technical=?,operator=?,state='ready',answered=unixepoch(),
      sms=CASE WHEN ?=0 THEN 'unavailable'
        WHEN (SELECT count(*) FROM ops_ai_turns a JOIN ops_jobs b ON a.job=b.id
          WHERE b.phone=? AND a.answered>unixepoch()-3600 AND a.sms NOT IN ('limited','unavailable'))>=?
        OR (SELECT count(*) FROM ops_ai_turns WHERE answered>unixepoch()-60 AND sms IN ('sending','accepted','unknown','failed'))>=40
        THEN 'limited' ELSE 'sending' END
      WHERE id=? AND lease=? AND state='pending' AND started>unixepoch()-60 RETURNING sms`,
      result.answer,result.technical,result.operator,+(!!phone&&!!env.PAYMENTS?.sendReceipt),phone,j.verified?20:5,t.id,t.lease);
  }catch(e){
    await run(db,"UPDATE ops_ai_turns SET state=? WHERE id=? AND lease=? AND state='pending'",e.publicStatus===429?'limited':'failed',t.id,t.lease);
    return;
  }finally{clearTimeout(timer);}
  if(ok?.sms!=='sending')return;
  let status='unknown';
  try{
    const sent=await env.PAYMENTS.sendReceipt({phone:j.phone,reference:j.ref,kind:'assistant'});
    if(sent===true)status='accepted';
    if(sent===false)status='failed';
  }catch{}
  await run(db,"UPDATE ops_ai_turns SET sms=? WHERE id=? AND sms='sending'",status,t.id);
}
async function dispatch(env,j,t){
  if(t?.state!=='pending')return;
  const work=answer(env,j,t).catch(()=>console.error('RNX assistant unavailable'));
  if(env.waitForReceipt)env.waitForReceipt(work);
  else await work;
}

// The quota gate, attachment and metering attribution commit as one D1 transaction.
async function reserve(env,j,access,statement,lease,bytes){
  const db=env.METRICS_DB;
  const batch=[statement,query(db,`INSERT OR REPLACE INTO ops_ai_meter(turn,bucket)
    SELECT id,? FROM ops_ai_turns WHERE job=? AND lease=?`,access.bucket,j.id,lease)];
  if(bytes)batch.push(query(db,`INSERT INTO ops_ai_photos(turn,jpeg)
    SELECT id,? FROM ops_ai_turns WHERE job=? AND lease=?`,bytes.buffer,j.id,lease));
  const [inserted]=await db.batch(batch);
  if(!inserted.meta.changes)return null;
  const t=await one(db,'SELECT * FROM ops_ai_turns WHERE job=? AND lease=?',j.id,lease);
  if(t)await dispatch(env,j,{...t,paidAccess:access.plan!=='free'});
  return t;
}

function upgrade(){
  bad('Yapay zekâ kullanım sınırına ulaştınız. Devam etmek için üyelik seçeneklerini inceleyin.',402);
}

// Ordinary service requests are accepted even when AI access is exhausted.
export async function startAssistant(env,j,description,photo=false){
  if(!j?.phone||!description)return;
  const db=env.METRICS_DB,access=await accessFor(env,j),gate=admission(j.phone,access),lease=uuid();
  const statement=query(db,`INSERT OR IGNORE INTO ops_ai_turns(job,client,question,photo,state,lease)
    SELECT ?,'initial',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM ops_ai_turns WHERE job=?) AND ${gate.sql}`,
    j.id,clean(description).slice(0,2400),photo?'original':'',photo?'upload':'pending',lease,j.id,...gate.args);
  return !!await reserve(env,j,access,statement,lease)||
    !!await one(db,"SELECT 1 FROM ops_ai_turns WHERE job=? AND client='initial'",j.id);
}
export async function finishUpload(env,job,mime,size){
  const db=env.METRICS_DB;
  const j=await one(db,'SELECT * FROM ops_jobs WHERE id=? AND ai_consent=2',job);
  if(!j)return;
  const image=mime==='image/jpeg'&&size<=maxJpeg;
  const t=await one(db,`UPDATE ops_ai_turns SET state='pending',started=unixepoch(),photo=?,lease=?
    WHERE job=? AND state='upload' AND started>unixepoch()-60 RETURNING *`,image?'original':'',uuid(),j.id);
  if(t){
    const meter=await one(db,'SELECT bucket FROM ops_ai_meter WHERE turn=?',t.id);
    await dispatch(env,j,{...t,paidAccess:!!meter&&meter.bucket!=='free'});
  }
}

const effectiveState=`CASE WHEN state IN ('pending','upload') AND started<=unixepoch()-60 THEN 'failed' ELSE state END`;
export const stateSQL=`(SELECT ${effectiveState} FROM ops_ai_turns WHERE job=ops_jobs.id ORDER BY id DESC LIMIT 1) aiState`;
export const teamSQL=`CASE WHEN j.stage IN ('kabul','yolda','sahada') THEN
  (SELECT technical FROM ops_ai_turns WHERE job=j.id AND state='ready' AND technical!='' ORDER BY id DESC LIMIT 1) END technical`;

export async function adminAi(db,id){
  return rows(db,`SELECT id,${effectiveState} state,answer,technical,operator,sms,answered
    FROM ops_ai_turns WHERE job=? ORDER BY id DESC LIMIT 10`,id);
}
async function thread(env,id,phone){
  const db=env.METRICS_DB;
  return {turns:await rows(db,`SELECT id,question,answer,${effectiveState} state,started,answered,
    photo='video' isVideo,CASE WHEN photo IN ('chat','video') THEN EXISTS(SELECT 1 FROM ops_ai_photos WHERE turn=ops_ai_turns.id AND created>unixepoch()-2592000)
      WHEN photo='original' THEN EXISTS(SELECT 1 FROM ops_files WHERE owner='j'||ops_ai_turns.job AND part=0 AND created>unixepoch()-2592000)
      ELSE 0 END hasPhoto
    FROM ops_ai_turns WHERE job=? ORDER BY id`,id),membership:await membership(env,phone)};
}

function decodePhoto(value){
  if(value===undefined||value===null||value==='')return null;
  if(typeof value!=='string'||value.length>734000||!value.startsWith('/9j/')||!/^[a-zA-Z0-9+/]+={0,2}$/.test(value))
    bad('Tek bir JPEG fotoğraf seçin.');
  let b;
  try{b=Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{bad('Fotoğraf okunamadı.');}
  if(b.length>maxJpeg||b.length<16||b.at(-2)!==255||b.at(-1)!==217)bad('Fotoğrafı küçültüp yeniden seçin.');
  return b;
}

export async function customerAi(env,phone,action,d){
  const db=env.METRICS_DB;
  const j=await one(db,"SELECT id,ref,service,phone,verified,stage,appointment FROM ops_jobs WHERE id=? AND phone=? AND verified=1 AND stage!='arsiv'",num(d.id),phone);
  if(!j)bad('Talep bulunamadı.',404);
  if(action==='conversation')return thread(env,j.id,phone);
  if(d.consent!==true)bad('Sohbet için inceleme izni gerekli.',403);
  const last=await one(db,`SELECT *,${effectiveState} current FROM ops_ai_turns WHERE job=? ORDER BY id DESC LIMIT 1`,j.id);
  if(action==='retry-ai'){
    if(!last||last.id!==d.turn||!['failed','limited'].includes(last.current))bad('Bu yanıt tekrar istenemez.',409);
    const access=await accessFor(env,j),gate=admission(phone,access),lease=uuid();
    const update=query(db,`UPDATE ops_ai_turns SET state='pending',lease=?,started=unixepoch(),
      photo=CASE WHEN state='upload' AND NOT EXISTS(SELECT 1 FROM ops_files WHERE owner='j'||job) THEN '' ELSE photo END
      WHERE id=? AND lease=? AND state!='ready' AND id=(SELECT max(id) FROM ops_ai_turns WHERE job=?) AND ${gate.sql}`,
      lease,last.id,last.lease,j.id,...gate.args);
    if(!await reserve(env,j,access,update,lease)){
      if((await usage(db,phone,access)).exhausted)upgrade();
      bad('Sohbeti yeniden açın.',409);
    }
    return thread(env,j.id,phone);
  }
  if(!/^[a-f0-9]{32}$/.test(d.client)||typeof d.client!=='string')bad();
  if(await one(db,'SELECT id FROM ops_ai_turns WHERE job=? AND client=?',j.id,d.client))return thread(env,j.id,phone);
  if((last?.id||0)!==d.after||['pending','upload'].includes(last?.current))bad('Yeni yanıt için sohbeti yenileyin.',409);
  if((d.photo!=null&&d.video!=null)||Object.keys(d).some(k=>!['id','client','after','consent','message','photo','video'].includes(k)))
    bad('Mesaja bir fotoğraf veya bir video ekleyebilirsiniz.');
  if(last?.current==='failed'&&last.state!=='failed')
    await run(db,"UPDATE ops_ai_turns SET state='failed' WHERE id=? AND lease=? AND state!='ready'",last.id,last.lease);
  const bytes=decodePhoto(d.video??d.photo);
  const type=bytes?(d.video?'video':'chat'):'';
  const message=clean(string(d.message,1200,bytes?0:1))||(d.video?'Video karelerinde ne görüyorsunuz?':'Bu fotoğrafta ne görüyorsunuz?');
  const access=await accessFor(env,j),gate=admission(phone,access);
  if((await usage(db,phone,access)).exhausted)upgrade();
  const lease=uuid();
  if(bytes){
    await run(db,'DELETE FROM ops_ai_photos WHERE created<=unixepoch()-2592000');
    const quota=await one(db,`INSERT INTO ops_usage SELECT date('now'),'bytes',?
      WHERE (SELECT coalesce(sum(n),0) FROM ops_usage WHERE kind='bytes')+?<=734003200
      ON CONFLICT(day,kind) DO UPDATE SET n=n+excluded.n WHERE n+excluded.n<=25165824 RETURNING n`,bytes.length,bytes.length);
    if(!quota)bad('Görsel kapasitesi doldu. Metinle devam edebilirsiniz.',429);
  }
  const insert=query(db,`INSERT OR IGNORE INTO ops_ai_turns(job,client,question,photo,state,lease)
    SELECT ?,?,?,?,'pending',? WHERE coalesce((SELECT max(id) FROM ops_ai_turns WHERE job=?),0)=?
      AND ${gate.sql}`,j.id,d.client,message,type,lease,j.id,d.after,...gate.args);
  if(!await reserve(env,j,access,insert,lease,bytes)){
    if(await one(db,'SELECT 1 FROM ops_ai_turns WHERE job=? AND client=?',j.id,d.client))return thread(env,j.id,phone);
    if((await usage(db,phone,access)).exhausted)upgrade();
    bad('Sohbet değişti. Taleplerim ekranını yenileyin.',409);
  }
  return thread(env,j.id,phone);
}
