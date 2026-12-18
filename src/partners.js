import {towPartnerReference,confirmReceipt,publicReference} from './tracking.js';
import {escape} from './ui.js';
import {validLocation,partnerHost,partnerPath} from './locations.js';
import {countDelivery} from './counters.js';
import {mobileNumber,mobileHint,verifyMobile,withMobileCookie,codeError} from './transport-sms.js';
import {addressLookup} from './transport-mail.js';
import {mailReady} from './leads.js';
import {optionalEmail} from './request-email.js';

const sources={site:'RNX Yardım',instagram:'Instagram',facebook:'Facebook'};
const kinds={arac:'Araç sahibi',firma:'Çekici firması'};
const statuses={yeni:'Yeni',arandi:'Arandı',tekrar:'Tekrar ara',uygun:'Uygun',kapali:'Kapalı'};
const time=row=>new Date(row.created.replace(' ','T')+'Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'});
const map=row=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(row.lat+','+row.lon);
const phoneLink=row=>`<a href="tel:+${row.phone}">+${row.phone}</a>`;
const adminUrl='/admin/tasima/?basvurular=1';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});

// One database row owns the notification. Concurrent retries share a lease and
// the provider's idempotency key, including after a lost delivery response.
async function notifyPartner(env,id){
  if(!mailReady(env))return false;
  const db=env.METRICS_DB;
  const row=await db.prepare(`UPDATE transport_partners SET sending_until=unixepoch()+90
    WHERE id=? AND notified=0 AND sending_until<=unixepoch() RETURNING *`).bind(id).first();
  if(!row)return false;
  const email=optionalEmail((await db.prepare('SELECT email FROM request_emails WHERE request_key=?').bind('towpartner:'+id).first())?.email);
  const reference=await towPartnerReference(db,row.phone);
  const subject='Çekici iş ortaklığı başvurusu '+publicReference(reference)+' · '+sources[row.source];
  const details=[kinds[row.kind]+' · '+row.name,'Kaynak: '+sources[row.source],
    'Başvuru: '+time(row)+' (Türkiye)','Hizmet noktası: '+row.address];
  if(email)details.push('E-posta: '+email);
  const text=[subject,...details,'Doğrulanmış telefon: +'+row.phone,'Haritada aç: '+map(row),
    'Başvuruyu inceleyip telefonla görüşün.'].join('\n');
  const html=`<div style="max-width:600px;font:16px/1.6 Arial,sans-serif;color:#1c2524">
    <h2>${escape(subject)}</h2><p>${details.map(escape).join('<br>')}</p>
    <p>Doğrulanmış telefon · ${phoneLink(row)}</p>
    <p><a href="${escape(map(row))}">Hizmet noktasını haritada aç</a></p>
    <p>Başvuruyu inceleyip telefonla görüşün.</p></div>`;
  let accepted=false;
  try{
    const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY.trim(),'Content-Type':'application/json',
        'Idempotency-Key':'rainix-partner/'+row.delivery_key},
      body:JSON.stringify({from:env.RESEND_FROM_EMAIL||env.LEAD_TO_EMAIL,to:[env.LEAD_TO_EMAIL],subject,text,html,...(email?{reply_to:email}:{})}),
      signal:AbortSignal.timeout(12000)});
    accepted=response.ok&&Boolean((await response.json()).id);
  }catch{ /* Leave the application visible in the private review queue. */ }
  await db.prepare('UPDATE transport_partners SET notified=?,sending_until=0 WHERE id=?')
    .bind(accepted?1:0,id).run();
  if(accepted){
    const path=partnerPath+(row.source==='site'?'':row.source+'/');
    await countDelivery(db,partnerHost,path,'partner/'+row.delivery_key)
      .catch(()=>console.error('Partner delivery count unavailable'));
  }else console.error('Partner notification pending');
  return accepted;
}

export async function applyPartner(request,site,env,data){
  const phone=mobileNumber(data?.phone);
  if(!phone)return json({message:mobileHint},422);
  const email=optionalEmail(data.email);
  if(email===null)return json({message:'E-posta adresinizi kontrol edin veya alanı boş bırakın.'},422);
  const {kind,source,coords}=data;
  const name=typeof data.name==='string'?data.name.trim().replace(/ +/g,' '):'';
  if(typeof kind!=='string'||typeof source!=='string'||!Object.hasOwn(kinds,kind)||!Object.hasOwn(sources,source)||data.website||
    name.length<2||name.length>120||!/[\p{L}]/u.test(name)||/[\u0000-\u001f<>]/.test(name)||
    (kind==='arac'&&name.split(' ').filter(word=>/\p{L}/u.test(word)).length<2))
    return json({message:'Adınızı ve soyadınızı veya firmanızın tam adını girin.'},422);
  if(!validLocation(coords))return json({message:'Türkiye içinde hizmet verdiğiniz noktayı seçin.'},422);
  const selected=data.address??'';
  if(typeof selected!=='string'||selected.length>240||/[\u0000-\u001f<>]/.test(selected))
    return json({message:'Lütfen haritadaki konumu yeniden seçin.'},422);
  const cookie=await verifyMobile(request,env,site,'basvuru',phone,data,[kind,name,coords,source,selected]);
  if(!cookie)return json({message:codeError},401);
  // Never reveal whether a number has applied before ownership is verified.
  const duplicate=async()=>withMobileCookie(json({duplicate:true,reference:publicReference(await towPartnerReference(env.METRICS_DB,phone))}),cookie);
  const db=env.METRICS_DB;
  if(await db.prepare('SELECT 1 FROM transport_partners WHERE phone=?').bind(phone).first())return duplicate();
  if(await db.prepare("SELECT 1 FROM ops_partners WHERE phone=? AND service='cekici'").bind(phone).first())return duplicate();
  const [lat,lon]=coords.map(v=>Number(v.toFixed(6)));
  const lookup=addressLookup(env,new URL(request.url).origin);
  const detail=await lookup([lat,lon]).catch(()=>'');
  const label=selected==='Harita noktası'?'':selected.trim();
  const address=detail&&label&&!label.includes(detail)?label+' · '+detail:label||detail||'Haritada işaretlenen nokta';
  // Only the newly inserted application owns this delivery key, even on concurrent retries.
  const key=crypto.randomUUID();
  const insert=db.prepare(`INSERT INTO transport_partners(phone,kind,name,lat,lon,address,source,delivery_key)
    SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM ops_partners WHERE phone=? AND service='cekici')
    ON CONFLICT(phone) DO NOTHING`).bind(phone,kind,name,lat,lon,address,source,key,phone);
  const saved=email?(await db.batch([insert,db.prepare(`INSERT INTO request_emails(request_key,email)
    SELECT 'towpartner:'||id,? FROM transport_partners WHERE phone=? AND delivery_key=?`).bind(email,phone,key)]))[0]:await insert.run();
  if(!saved.meta.changes)return duplicate();
  const reference=await towPartnerReference(db,phone);
  await confirmReceipt(env,reference,phone,'partner');
  try{await notifyPartner(env,saved.meta.last_row_id??saved.meta.lastInsertRowid);}catch{console.error('Partner notification pending');}
  return withMobileCookie(json({duplicate:false,reference:publicReference(reference)}),cookie);
}

// Authentication, origin and form type are checked by transportAdmin.
export async function partnerUpdate(env,fields,respond){
  const id=Number(fields.get('id')),status=fields.get('status');
  if(!Number.isSafeInteger(id)||id<1)return respond('Geçersiz kayıt.',422);
  if(fields.get('retry')==='1'){
    const sent=await notifyPartner(env,id);
    return respond(null,303,{Location:adminUrl+'&posta='+(sent?'gonderildi':'kontrol')});
  }
  if(!Object.hasOwn(statuses,status))return respond('Geçersiz durum.',422);
  await env.METRICS_DB.prepare('UPDATE transport_partners SET status=? WHERE id=?').bind(status,id).run();
  return respond(null,303,{Location:adminUrl});
}

export async function partnerList(env,url,respond){
  const before=Number(url.searchParams.get('once'))||Number.MAX_SAFE_INTEGER;
  const {results}=await env.METRICS_DB.prepare(`SELECT p.*,t.code,e.email FROM transport_partners p
    LEFT JOIN request_emails e ON e.request_key='towpartner:'||p.id
    LEFT JOIN ops_partners o ON o.phone=p.phone AND o.service='cekici'
    LEFT JOIN rnx_tracking t ON t.subject='partner:'||o.id WHERE p.id<? ORDER BY p.id DESC LIMIT 31`).bind(before).all();
  const feedback=url.searchParams.get('posta');
  return respond(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>RNX Yardım · Çekici başvuruları</title><link rel="stylesheet" href="/admin.css"></head><body><main>
    <a href="/admin/tasima/">Taşıma yönetimi</a><h1>Çekici başvuruları</h1>
    <p>Numaralar SMS ile doğrulandı. Durum değişikliği yalnızca takip içindir. Başvuru sahibine bildirim gitmez.</p>
    ${feedback?'<p role="status">'+(feedback==='gonderildi'?'E-posta iletim için kabul edildi.':'E-posta durumunu kontrol edin.')+'</p>':''}
    <div class="table-wrap partner-table"><table><thead><tr><th>Başvuru</th><th>Ad veya firma</th><th>İletişim</th><th>Hizmet noktası</th><th>Kaynak</th><th>Bildirim</th><th>Takip</th></tr></thead>
    <tbody>${results.slice(0,30).map(row=>`<tr><th>${publicReference(row.code)||'—'}<br>${time(row)}</th>
      <td>${escape(row.name)}<br>${kinds[row.kind]}</td><td>${phoneLink(row)}${row.email?'<br>'+escape(row.email):''}</td>
      <td><a rel="noreferrer" target="_blank" href="${escape(map(row))}">${escape(row.address)}</a></td>
      <td>${sources[row.source]}</td><td>${row.notified?'İletildi':`<form method="post" action="${adminUrl}"><input type="hidden" name="id" value="${row.id}"><button name="retry" value="1">E-postayı tekrar gönder</button></form>`}</td>
      <td><form method="post" action="${adminUrl}"><input type="hidden" name="id" value="${row.id}">
        <select name="status" aria-label="Takip durumu ${publicReference(row.code)||'—'}">${Object.entries(statuses).map(([value,label])=>`<option value="${value}"${row.status===value?' selected':''}>${label}</option>`).join('')}</select>
        <button>Kaydet</button></form></td></tr>`).join('')||'<tr><td colspan="7">Henüz başvuru yok.</td></tr>'}</tbody></table></div>
    ${results.length>30?'<a href="?basvurular=1&amp;once='+results[29].id+'">Önceki başvurular</a>':''}</main></body></html>`);
}
