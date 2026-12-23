import {bad,hash,num,one,run} from './ops-data.js';
import {escape} from './ui.js';
import {publicReference} from './tracking.js';
import {premiumMinor,validOwnerId,canProtectIdentity,encryptOwner,decryptOwner} from './transport-insurance.js';

// Delivery premiums belong to RNX, not the tow operator. Keep the gross price
// visible after collection but only add an outstanding premium to the balance.
export function policyTotals(totalMinor,remainingMinor,policyMinor,policyCollected=false){
  return {
    grandTotalMinor:totalMinor==null?null:totalMinor+policyMinor,
    grandRemainingMinor:remainingMinor==null?null:remainingMinor+(policyCollected?0:policyMinor)
  };
}

export async function policyOffer(env,site){
  if(!canProtectIdentity(env)||!env.TRANSPORT_INSURANCE_CONFIG)return null;
  let c;
  try{c=JSON.parse(env.TRANSPORT_INSURANCE_CONFIG);}catch{return null;}
  if(c?.mode!=='on_delivery'||c.enabled!==true||!Array.isArray(c.services)||!c.services.includes(site.serviceId))return null;
  return {premiumMinor,version:await hash('rnx-policy:delivery:v1:'+site.domain+':'+premiumMinor)};
}

export function reservePolicy(db,data,offer){
  return db.prepare(`INSERT INTO transport_policy_orders(request_key,premium_minor,offer_version)
    SELECT ?,?,? FROM transport_tariff WHERE id=1 AND revision=?
    AND NOT EXISTS (SELECT 1 FROM transport_orders WHERE request_key=?)
    AND NOT EXISTS (SELECT 1 FROM transport_requests WHERE request_key=?)`)
    .bind(data.key,offer.premiumMinor,offer.version,data.revision,data.key,data.key);
}

const eligible=`EXISTS (SELECT 1 FROM ops_jobs j JOIN transport_requests r ON 'tow:'||r.id=j.source_key
  WHERE r.request_key=transport_policy_orders.request_key AND j.verified=1 AND j.id=? AND j.phone=?
    AND j.stage NOT IN ('iptal','arsiv','bitti','teyit'))`;
const conflict=()=>bad('Sigorta siparişi değişti. Taleplerim sayfasını yenileyin.',409);

export async function customerPolicy(env,phone,action,d){
  const id=num(d.id,Number.MAX_SAFE_INTEGER,1),db=env.METRICS_DB;
  if(action==='policy-cancel'){
    const res=await run(db,`UPDATE transport_policy_orders SET cancelled_at=unixepoch(),owner_cipher=NULL
      WHERE request_key=(SELECT r.request_key FROM transport_requests r JOIN ops_jobs j ON j.source_key='tow:'||r.id
      WHERE j.id=? AND j.phone=? AND j.verified=1) AND cancelled_at IS NULL AND issued_at IS NULL`,id,phone);
    if(!res.meta.changes)conflict();
    return {ok:true};
  }
  if(action!=='policy-purchase'||d.confirmed!==true||typeof d.version!=='string'||!/^[0-9a-f]{64}$/.test(d.version))
    bad('Sigorta koşullarını inceleyip onaylayın.');
  if(!validOwnerId(d.ownerId))bad('Araç sahibinin T.C. kimlik numarasını kontrol edin.');
  if(!canProtectIdentity(env))bad('Sigorta işlemi şu an tamamlanamıyor.',503);
  const row=await one(db,`SELECT p.request_key,p.terms_version,o.site FROM ops_jobs j
    JOIN transport_requests r ON j.source_key='tow:'||r.id JOIN transport_orders o ON o.request_key=r.request_key
    JOIN transport_policy_orders p ON p.request_key=o.request_key
    WHERE j.id=? AND j.phone=? AND j.verified=1 AND j.stage NOT IN ('iptal','arsiv','bitti','teyit')
    AND o.method IN ('paid','later') AND p.terms_version=? AND p.accepted_at IS NULL AND p.cancelled_at IS NULL`,id,phone,d.version);
  if(!row)conflict();
  const cipher=await encryptOwner(env,row.site,row.request_key,'delivery:'+row.terms_version,d.ownerId);
  const res=await run(db,`UPDATE transport_policy_orders SET accepted_at=unixepoch(),owner_cipher=?,expires_at=unixepoch()+604800
    WHERE request_key=? AND terms_version=? AND accepted_at IS NULL AND cancelled_at IS NULL AND ${eligible}`,
    cipher,row.request_key,d.version,id,phone);
  if(!res.meta.changes)conflict();
  return {ok:true};
}

const price=minor=>(minor/100).toLocaleString('tr-TR')+' TL';
const back='<a href="/admin/tasima/">Taşıma taleplerine dön</a>';
const post=(ref,action,text,fields='')=>`<form method="post" action="/admin/tasima/">
  <input type="hidden" name="policyRef" value="${ref}"><input type="hidden" name="policyAction" value="${action}">
  ${fields}<button type="submit">${text}</button></form>`;

export function policyCell(row){
  const ref=publicReference(row.code);
  const label='RNX · '+price(row.policy_amount)+' ayrı';
  if(row.policy_cancelled||['iptal','arsiv'].includes(row.stage))
    return label+'<br>İptal edildi'+(row.policy_issued?' · Poliçeyi kontrol edin':'');
  const status=row.policy_collected?'Tahsil edildi':row.policy_issued?'Teslim edildi, tahsilat bekliyor':
    row.policy_accepted?'Müşteri onayladı':row.policy_terms?'Müşteri onayı bekleniyor':'Koşullar bekleniyor';
  return label+'<br>'+status+(ref?post(ref,'view','Sigorta siparişi'):'');
}

const active=`cancelled_at IS NULL AND EXISTS (SELECT 1 FROM ops_jobs j JOIN transport_requests r ON 'tow:'||r.id=j.source_key
  WHERE r.request_key=transport_policy_orders.request_key AND j.stage NOT IN ('iptal','arsiv') AND j.verified=1)`;
const beforeTransport=active+` AND NOT EXISTS (SELECT 1 FROM ops_jobs j JOIN transport_requests r ON 'tow:'||r.id=j.source_key
  WHERE r.request_key=transport_policy_orders.request_key AND j.stage IN ('teyit','bitti'))`;
function secureLink(value){
  try{
    const u=new URL(value);
    return value.length<=512&&u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=512?u.href:null;
  }catch{return null;}
}

// Entry is restricted by transportAdmin to authenticated, same-origin form posts.
export async function policyAdmin(env,fields,respond){
  const ref=fields.get('policyRef'),action=fields.get('policyAction'),db=env.METRICS_DB;
  if(!/^RNX-[1-9]\d{5}$/.test(ref)||!['view','offer','reveal','issued','collected','cancel'].includes(action))
    return respond('Geçersiz işlem.',422);
  const row=await one(db,`SELECT p.request_key,p.premium_minor,p.provider,p.details,p.terms_url,p.privacy_url,p.terms_version,
      p.accepted_at,p.issued_at,p.collected_at,o.site,j.stage,p.owner_cipher IS NOT NULL AND p.expires_at>unixepoch() available
    FROM transport_policy_orders p JOIN transport_orders o ON p.request_key=o.request_key
    JOIN transport_requests r ON r.request_key=o.request_key JOIN ops_jobs j ON j.source_key='tow:'||r.id
    JOIN rnx_tracking t ON t.subject=j.source_key
    WHERE t.code=? AND j.verified=1 AND j.stage NOT IN ('iptal','arsiv') AND p.cancelled_at IS NULL
    AND o.method IN ('paid','later')`,ref.slice(4));
  if(!row)return respond('Açık sigorta siparişi bulunamadı. '+back,404);
  const key=row.request_key;
  const saved=r=>r.meta.changes?respond(null,303,{Location:'/admin/tasima/'}):respond('Sipariş durumu değişti. '+back,409);
  if(action==='offer'){
    const field=k=>(fields.get(k)||'').trim();
    const provider=field('provider'),details=field('details'),terms=secureLink(field('termsUrl')),privacy=secureLink(field('privacyUrl'));
    if(!provider||provider.length>140||!details||details.length>1500||!terms||!privacy)
      return respond('Sigortacıyı, koşulları ve iki geçerli HTTPS bağlantısını girin. '+back,422);
    const version=await hash(JSON.stringify([key,row.premium_minor,provider,details,terms,privacy]));
    return saved(await run(db,`UPDATE transport_policy_orders SET provider=?,details=?,terms_url=?,privacy_url=?,terms_version=?
      WHERE request_key=? AND coalesce(terms_version,'')=? AND accepted_at IS NULL AND ${beforeTransport}`,
      provider,details,terms,privacy,version,key,field('previous')));
  }
  if(['issued','collected','cancel'].includes(action)){
    if(fields.get('confirmed')!=='yes')return respond('İşlemi doğrulayın. '+back,422);
    const changes={
      issued:`issued_at=unixepoch(),owner_cipher=NULL WHERE request_key=? AND accepted_at IS NOT NULL AND issued_at IS NULL AND ${beforeTransport}`,
      collected:`collected_at=unixepoch() WHERE request_key=? AND issued_at IS NOT NULL AND collected_at IS NULL AND ${active}`,
      cancel:`cancelled_at=unixepoch(),owner_cipher=NULL WHERE request_key=? AND issued_at IS NULL AND ${active}`
    };
    return saved(await run(db,'UPDATE transport_policy_orders SET '+changes[action],key));
  }
  let identity='';
  if(action==='reveal'){
    const entry=await one(db,`UPDATE transport_policy_orders SET viewed_at=unixepoch()
      WHERE request_key=? AND accepted_at IS NOT NULL AND issued_at IS NULL AND owner_cipher IS NOT NULL
        AND expires_at>unixepoch() AND ${beforeTransport} RETURNING owner_cipher`,key);
    if(!entry)return respond('Kimlik bilgisi kullanılamıyor. '+back,410);
    try{
      const id=await decryptOwner(env,row.site,key,'delivery:'+row.terms_version,entry.owner_cipher);
      identity='<p>Araç sahibinin T.C. kimlik numarası <strong>'+escape(id)+'</strong></p>';
    }catch{return respond('Şifreli kayıt açılamadı. '+back,503);}
  }
  const check=text=>`<label class="confirm"><input type="checkbox" name="confirmed" value="yes" required> ${text}</label>`;
  const amount=price(row.premium_minor);
  let content='';
  if(row.collected_at)content='<p>Poliçe teslim edildi ve sigorta bedeli tahsil edildi.</p>';
  else if(row.issued_at)content='<p>Poliçe teslim edildi. Bu kayıt ödeme başlatmaz.</p>'+
    post(ref,'collected','Tahsilatı kaydet',check('RNX sigorta bedelini ayrıca tahsil etti.'));
  else if(['bitti','teyit'].includes(row.stage))content='<p>Taşıma tamamlandığı için yeni poliçe işlemi yapılamaz.</p>';
  else if(row.accepted_at){
    content='<h2>Müşteri satın almayı onayladı</h2><p>'+escape(row.provider)+' · '+escape(row.details)+'</p>'+
      (identity||(row.available?post(ref,'reveal','Kimlik numarasını göster'):'<p>Kimlik kaydının saklama süresi doldu.</p>'))+
      '<p>Numarayı yalnız poliçe için kullanın. Bu panel poliçe düzenlemez.</p>'+
      post(ref,'issued','Teslimi kaydet ve kimliği sil',check('Sigortacı poliçeyi düzenledi ve müşteriye iletti.'));
  }else{
    const field=(key,label,stored,type='text')=>`<label>${label}<input name="${key}" type="${type}" required maxlength="${type==='url'?512:140}" value="${escape(stored||'')}"></label>`;
    content='<h2>'+(row.terms_version?'Müşteri onayı bekleniyor':'Poliçe koşulları')+'</h2>'+
      '<p>Onaylı koşulları kaydedin. Müşteriye taşıma başlamadan önce Taleplerim ekranından onay vermesi gerektiğini bildirin. Bu işlem SMS göndermez.</p>'+
      post(ref,'offer','Taleplerim ekranında yayımla',
        '<input type="hidden" name="previous" value="'+(row.terms_version||'')+'">'+
        field('provider','Sigorta şirketi veya yetkili acente',row.provider)+
        '<label>Teminat kapsamı, başlangıcı, limitleri ve istisnaları<textarea name="details" rows="5" required maxlength="1500">'+escape(row.details||'')+'</textarea></label>'+
        field('termsUrl','Poliçe koşulları bağlantısı',row.terms_url,'url')+
        field('privacyUrl','Aydınlatma metni bağlantısı',row.privacy_url,'url'));
  }
  if(!row.issued_at)content+=post(ref,'cancel','Sigorta siparişini iptal et',check('Yalnız sigorta siparişini iptal ediyorum.'));
  return respond(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>RNX sigorta siparişi</title><link rel="stylesheet" href="/admin.css"></head><body><main class="policy-admin">${back}
    <h1>${ref} · Taşıma sigortası</h1><p>${amount} · Taşıma ücretinden ayrı, poliçe tesliminde RNX tarafından tahsil edilir.</p>
    ${content}</main></body></html>`);
}
