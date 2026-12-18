import {hash} from './ops-data.js';
import {escape} from './ui.js';
import {publicReference} from './tracking.js';

export const premiumMinor=49000;
const encoder=new TextEncoder();
const validKey=value=>typeof value==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(value)&&atob(value).length===32;
export const canProtectIdentity=env=>validKey(env.TRANSPORT_INSURANCE_KEY)&&/^[a-f0-9]{64}$/.test(env.METRICS_ADMIN_SHA256||'');
const https=value=>{
  if(typeof value!=='string'||value.length>512)return false;
  const url=new URL(value);
  return url.protocol==='https:'&&!url.username&&!url.password;
};

// The public offer contains only approved text and URLs. Missing setup must
// never turn a normal transport checkout into a collection of identity data.
export async function insuranceOffer(env,site){
  if(!env.TRANSPORT_INSURANCE_CONFIG||!canProtectIdentity(env))return null;
  try{
    const c=JSON.parse(env.TRANSPORT_INSURANCE_CONFIG);
    if(c.mode!==undefined||c.enabled!==true||!Array.isArray(c.services)||!c.services.includes(site.serviceId)||
       !https(c.termsUrl)||!https(c.privacyUrl)||typeof c.provider!=='string'||!c.provider.trim()||c.provider.length>140||
       typeof c.details!=='string'||!c.details.trim()||c.details.length>1500)return null;
    const offer={premiumMinor,provider:c.provider.trim(),termsUrl:c.termsUrl,privacyUrl:c.privacyUrl,details:c.details.trim()};
    return {...offer,version:await hash(JSON.stringify(offer))};
  }catch{return null;}
}

// Checksum validation only. This does not establish identity or ownership.
export function validOwnerId(value){
  if(typeof value!=='string'||!/^[1-9]\d{10}$/.test(value))return false;
  const d=Array.from(value,Number);
  const odd=d[0]+d[2]+d[4]+d[6]+d[8],even=d[1]+d[3]+d[5]+d[7];
  return (7*odd-even+40)%10===d[9]&&(odd+even+d[9])%10===d[10];
}

const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const identityKey=env=>crypto.subtle.importKey('raw',decode(env.TRANSPORT_INSURANCE_KEY),'AES-GCM',false,['encrypt','decrypt']);
const params=(iv,site,key,version)=>({name:'AES-GCM',iv,additionalData:encoder.encode(JSON.stringify(['tow-v1',site,key,version]))});

export async function encryptOwner(env,domain,key,version,id){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt(params(iv,domain,key,version),await identityKey(env),encoder.encode(id));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
}
export async function decryptOwner(env,domain,key,version,cipher){
  const bytes=decode(cipher);
  const raw=await crypto.subtle.decrypt(params(bytes.slice(0,12),domain,key,version),await identityKey(env),bytes.slice(12));
  return new TextDecoder().decode(raw);
}
export async function reserveInsurance(env,site,data,offer){
  const cipher=await encryptOwner(env,site.domain,data.key,offer.version,data.insurance.ownerId);
  // This and the order are written in a single D1 transaction. Never attach
  // insurance to a preexisting (possibly already paid) order on a retry.
  return env.METRICS_DB.prepare(`INSERT INTO transport_insurance
    (request_key,premium_minor,offer_version,provider,terms_url,privacy_url,details,owner_cipher,expires_at)
    SELECT ?,?,?,?,?,?,?,?,unixepoch()+86400 FROM transport_tariff WHERE id=1 AND revision=?
    AND NOT EXISTS(SELECT 1 FROM transport_orders WHERE request_key=?)
    AND NOT EXISTS(SELECT 1 FROM transport_requests WHERE request_key=?)`)
    .bind(data.key,offer.premiumMinor,offer.version,offer.provider,offer.termsUrl,offer.privacyUrl,offer.details,cipher,data.revision,data.key,data.key);
}

export function eraseExpired(db){
  return db.batch(['transport_insurance','transport_policy_orders'].map(table=>
    db.prepare('UPDATE '+table+' SET owner_cipher=NULL WHERE owner_cipher IS NOT NULL AND expires_at<=unixepoch()')));
}

export function insuranceCell(row){
  if(!row.premium_minor)return '—';
  const label=(row.premium_minor/100).toLocaleString('tr-TR')+' TL · '+escape(row.provider);
  if(['iptal','arsiv'].includes(row.stage))return label+'<br>Talep kapatıldı'+(row.issued_at?' · Poliçeyi kontrol edin':'');
  if(row.issued_at)return label+'<br>Poliçe düzenlendi';
  const code=publicReference(row.code);
  if(!code)return label+'<br>Takip numarası bekleniyor';
  return label+'<br>Poliçe bekliyor'+
    (row.id_available?'':' · Kimlik saklama süresi doldu')+
    `<form method="post" action="/admin/tasima/"><input type="hidden" name="insuranceRef" value="${code}">
    <button name="insuranceAction" value="view">Sigorta işlemleri</button></form>`;
}

// This handler is only reachable behind the transport admin's authentication,
// same-origin POST and no-store, no-index, no-frame, same-origin referrer headers.
const activeRequest=`NOT EXISTS (SELECT 1 FROM transport_requests r JOIN ops_jobs j ON j.source_key='tow:'||r.id
  WHERE r.request_key=transport_insurance.request_key AND j.stage IN ('iptal','arsiv'))`;
export async function insuranceAdmin(env,fields,respond){
  const ref=fields.get('insuranceRef'),action=fields.get('insuranceAction');
  if(!/^RNX-[1-9]\d{5}$/.test(ref)||!['view','reveal','issued'].includes(action))return respond('Geçersiz işlem.',422);
  const db=env.METRICS_DB;
  const row=await db.prepare(`SELECT i.request_key,i.provider,i.terms_url,i.details,i.offer_version,i.issued_at,
      i.expires_at>unixepoch() AND i.owner_cipher IS NOT NULL available,o.site
    FROM transport_insurance i JOIN transport_orders o ON i.request_key=o.request_key
    JOIN transport_requests r ON r.request_key=o.request_key JOIN rnx_tracking t ON t.subject='tow:'||r.id
    LEFT JOIN ops_jobs j ON j.source_key=t.subject
    WHERE t.code=? AND o.method IN ('paid','later') AND COALESCE(j.stage,'') NOT IN ('iptal','arsiv')`).bind(ref.slice(4)).first();
  if(!row)return respond('Sigorta talebi bulunamadı.',404);
  const back='<a href="/admin/tasima/">Taşıma taleplerine dön</a>';
  if(row.issued_at)return respond('Poliçe kaydı tamamlandı. '+back);
  if(action==='issued'){
    if(fields.get('confirmed')!=='yes')return respond('Önce poliçe düzenlendiğini doğrulayın. '+back,422);
    const updated=await db.prepare(`UPDATE transport_insurance SET issued_at=unixepoch(),owner_cipher=NULL
      WHERE request_key=? AND issued_at IS NULL AND ${activeRequest}`)
      .bind(row.request_key).run();
    if(!updated.meta.changes)return respond('Talep değişti. '+back,409);
    return respond(null,303,{Location:'/admin/tasima/'});
  }
  let identity=row.available?'':'Kimlik bilgisi artık saklanmıyor.';
  if(action==='reveal'){
    const entry=await db.prepare(`UPDATE transport_insurance SET viewed_at=unixepoch()
      WHERE request_key=? AND expires_at>unixepoch() AND owner_cipher IS NOT NULL AND issued_at IS NULL AND ${activeRequest}
      RETURNING owner_cipher`).bind(row.request_key).first();
    if(!entry)return respond('Kimlik bilgisi artık saklanmıyor. '+back,410);
    try{
      const id=await decryptOwner(env,row.site,row.request_key,row.offer_version,entry.owner_cipher);
      identity='Araç sahibinin T.C. kimlik numarası <b>'+escape(id)+'</b>';
    }catch{return respond('Şifreli kayıt açılamadı. '+back,503);}
  }
  return respond(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Poliçe işlemleri</title><link rel="stylesheet" href="/admin.css"></head><body><main>${back}
    <h1>${ref} · Taşıma sigortası</h1><h2>${escape(row.provider)}</h2>
    <p>${escape(row.details)}</p><a rel="noreferrer" href="${escape(row.terms_url)}">Ürün koşulları</a>
    <p>Kimlik numarasını yalnızca yetkili sigortacıya poliçe düzenletmek için kullanın. İşiniz bitince bu ekranı kapatın.</p>
    <form method="post"><input type="hidden" name="insuranceRef" value="${ref}">
    ${identity||'<button name="insuranceAction" value="reveal">Kimlik numarasını göster</button>'}</form>
    <form method="post"><input type="hidden" name="insuranceRef" value="${ref}">
    <label><input type="checkbox" name="confirmed" value="yes" required> Sigortacı poliçeyi düzenledi ve müşteriye iletti.</label>
    <button name="insuranceAction" value="issued">Kaydı tamamla ve kimlik numarasını sil</button></form>
    <p>Bu ekran poliçe oluşturmaz. Sigortacıdan teyit aldıktan sonra işaretleyin.</p></main></body></html>`);
}
