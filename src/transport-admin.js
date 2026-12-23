import {policyAdmin,policyCell,policyTotals} from "./transport-policy.js";
import {adminHost,authenticated,adminHeaders} from './counters.js';
import {insuranceAdmin,insuranceCell,eraseExpired} from './transport-insurance.js';
import {escape} from './ui.js';
import {limitedBody,tariffSql,validTariff} from './transport.js';
import {publicReference} from './tracking.js';
import {partnerList,partnerUpdate} from './partners.js';
import {flexible} from './service-options.js';

const path='/admin/tasima/';
const moneyMinor=n=>(n/100).toLocaleString('tr-TR')+' TL';
function paidSummary(r){
  if(r.mode==='free')return 'Ücretsiz teklif talebi<br>Otomatik yönlendirme yok';
  if(r.mode==='deferred')return 'Online fiyat '+moneyMinor(r.base_minor)+'<br>%20 fark dahil '+
    moneyMinor(r.total_minor)+'<br>'+(r.collected?'Tahsil edildi':'Hizmet sonunda ödenecek');
  if(!r.fee_minor)return r.method?moneyMinor(r.final_minor)+' · '+(r.method==='paid'?'Kartla ödendi':'Hizmet sonunda tahsil edilecek'):
    r.price===null?'Fiyat için geri arayın':moneyMinor(r.price*100);
  const lines=['Kartla alınan servis ücreti '+moneyMinor(r.fee_minor)];
  if(r.mode==='guaranteed')lines.unshift('Garantili hizmet');
  if(r.refunded_minor)lines.push('İade edilen '+moneyMinor(r.refunded_minor));
  if(r.pending_minor)lines.push('İade bekliyor '+moneyMinor(r.pending_minor));
  const total=r.amount??r.final_minor;
  if(total===null)lines.push('Fiyat için geri arayın');
  else if(r.policy_amount&&!r.policy_cancelled&&!['iptal','arsiv'].includes(r.stage)){
    const remaining=r.collected?0:total-r.fee_minor;
    const sums=policyTotals(total,remaining,r.policy_amount,r.policy_collected);
    lines.push('Taşıma '+moneyMinor(total),'Sigorta dahil toplam '+moneyMinor(sums.grandTotalMinor));
    if(!r.refunded_minor&&!r.pending_minor){
      lines.push('Taşıma bakiyesi '+moneyMinor(remaining),
        'RNX sigorta bakiyesi '+moneyMinor(r.policy_collected?0:r.policy_amount),
        'Toplam kalan '+moneyMinor(sums.grandRemainingMinor));
    }
  }
  else{
    lines.push('Toplam '+moneyMinor(total));
    if(!r.refunded_minor&&!r.pending_minor&&r.stage!=='iptal')
      lines.push(r.collected?'Tamamı ödendi':'Kalan '+moneyMinor(total-r.fee_minor));
  }
  return lines.join('<br>');
}

export async function transportAdmin(request,env) {
  const url=new URL(request.url), headers={...adminHeaders,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8'};
  const respond=(body,status=200,extra={})=>new Response(request.method==='HEAD'?null:body,{status,headers:{...headers,...extra}});
  if(url.hostname!==adminHost||url.pathname!==path)return respond(null,302,{Location:'https://'+adminHost+path});
  if(!env.METRICS_ADMIN_SHA256||!env.METRICS_DB)return respond('Yönetim paneli yapılandırılmadı.',503);
  if(!await authenticated(request,env.METRICS_ADMIN_SHA256))return respond(null,401,{'WWW-Authenticate':'Basic realm="RNX raporu", charset="UTF-8"'});
  const db=env.METRICS_DB;
  const partners=url.searchParams.get('basvurular')==='1';
  if(request.method==='POST'){
    if(request.headers.get('Origin')!==url.origin)return respond('Kaydı yönetim panelinden yapın.',403);
    if(request.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded')return respond('Geçersiz biçim.',415);
    const raw=await limitedBody(request,18000);if(raw===null)return respond('Form okunamadı.',400);
    const fields=new URLSearchParams(raw);
    if(fields.has('policyRef'))return policyAdmin(env,fields,respond);
    if(fields.has('insuranceRef'))return insuranceAdmin(env,fields,respond);
    if(partners)return partnerUpdate(env,fields,respond);
    const val=k=>/^\d{1,10}$/.test(fields.get(k)||'')?Number(fields.get(k)):NaN;
    const t={first_km:val('first_km'),first_price:val('first_price'),second_km:val('second_km'),second_price:val('second_price')};
    if(!validTariff(t))return respond('Pozitif tam sayı girin. İkinci sınır ilkinden büyük ve en fazla 5000 km olmalı. <a href="./">Tarifeye dön</a>',422);
    const rs=await db.prepare('UPDATE transport_tariff SET first_km=?,first_price=?,second_km=?,second_price=?,revision=revision+1 WHERE id=1 AND revision=?')
      .bind(t.first_km,t.first_price,t.second_km,t.second_price,val('revision')).run();
    if(!rs.meta?.changes)return respond('Tarife başka bir oturumda değişti. <a href="./">Güncel tarifeyi aç</a>',409);
    return respond(null,303,{Location:path+'?kaydedildi=1'});
  }
  if(!['GET','HEAD'].includes(request.method))return respond(null,405,{Allow:'GET, HEAD, POST'});
  if(request.method==='HEAD')return respond(null);
  if(partners)return partnerList(env,url,respond);
  await eraseExpired(db);
  const tariff=await db.prepare(tariffSql).first();
  const before=Number(url.searchParams.get('once'))||Number.MAX_SAFE_INTEGER;
  // A quote keeps its original transport snapshot. Only a confirmed service
  // payment in operations turns that quote into a guaranteed job here.
  const {results}=await db.prepare(`SELECT r.*,e.email,o.method,coalesce(o.final_minor,opt.base_minor) final_minor,
      t.code,t.sms_state,i.premium_minor,i.provider,i.issued_at,
      coalesce(opt.mode,c.mode) mode,c.appointment,c.base_minor,c.total_minor,
      i.owner_cipher IS NOT NULL id_available,j.stage,j.amount,j.collected,
      coalesce(sf.fee_minor,f.fee_minor) fee_minor,sf.refunded_minor,sf.pending_minor,p.premium_minor policy_amount,p.terms_version policy_terms,
      p.accepted_at policy_accepted,p.issued_at policy_issued,p.collected_at policy_collected,p.cancelled_at policy_cancelled
    FROM transport_requests r LEFT JOIN transport_orders o ON r.request_key=o.request_key
    LEFT JOIN request_emails e ON e.request_key='tow:'||r.request_key
    LEFT JOIN transport_insurance i ON i.request_key=r.request_key LEFT JOIN rnx_tracking t ON t.subject='tow:'||r.id
    LEFT JOIN transport_policy_orders p ON p.request_key=r.request_key
    LEFT JOIN transport_fee_orders f ON f.request_key=r.request_key
    LEFT JOIN transport_request_choices c ON c.request_key=r.request_key
    LEFT JOIN ops_jobs j ON j.source_key='tow:'||r.id
    LEFT JOIN ops_service_fees sf ON sf.source_key=j.source_key
    LEFT JOIN ops_job_options opt ON opt.source_key=sf.source_key AND opt.mode='guaranteed'
    WHERE r.id<? ORDER BY r.id DESC LIMIT 31`).bind(before).all();
  const fields=(key,value,max)=>'<input type="number" name="'+key+'" value="'+value+'" min="1" max="'+max+'" step="1" required>';
  const place=(label,y,x)=>'<a rel="noreferrer" href="https://www.openstreetmap.org/?mlat='+y+'&amp;mlon='+x+'#map=17/'+y+'/'+x+'">'+escape(label)+'</a>';
  return respond(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RNX Yardım · Taşıma tarifesi ve talepler</title><link rel="stylesheet" href="/admin.css"></head><body><main>
    <p><a href="/admin/">Kullanım raporu</a> · <a href="?basvurular=1">Çekici başvuruları</a></p><h1>Araç taşıma tarifesi</h1>
    <p>Bu tarife tüm çekici ve yol yardım sitelerinde araç taşımasına uygulanır. Her dilimin üst kilometre sınırı fiyata dahildir.${env.RNX_SERVICE_FEE==='1'?' Servis ücreti toplamdan düşülür. En düşük taşıma bedeli 1.000 TL’dir.':''}${flexible(env)?' Ön ödemesiz hizmetin bedeli online fiyattan %20 yüksektir. Sadece teklif istemek ücretsizdir.':''}</p>
    ${url.searchParams.get('kaydedildi')==='1'?'<p role="status">Tarife kaydedildi.</p>':''}
    <form action="${path}" method="post"><input type="hidden" name="revision" value="${tariff.revision}">
    ${[['first','Birinci'],['second','İkinci']].map(([key,title])=>`<fieldset><legend>${title} dilim</legend><label>Son kilometre${fields(key+'_km',tariff[key+'_km'],5000)}</label><label>Fiyat (TL)${fields(key+'_price',tariff[key+'_price'],10000000)}</label></fieldset>`).join('')}
    <button>Tarifeyi kaydet</button></form><h2>Taşıma talepleri</h2>
    <div class="table-wrap"><table><thead><tr><th>Talep</th><th>Site / zaman (Türkiye)</th><th>Telefon</th><th>E-posta</th><th>Alış</th><th>Bırakış</th><th>Mesafe</th><th>Toplam</th><th>Sigorta</th></tr></thead><tbody>
    ${results.slice(0,30).map(r=>`<tr><th>${publicReference(r.code)||'—'}</th><td>${escape(r.site)}<br>${new Date(r.created.replace(' ','T')+'Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}</td><td><a href="tel:${escape(r.phone.replace(/[^+\d]/g,''))}">${escape(r.phone)}</a></td><td><bdi>${escape(r.email||"—")}</bdi></td><td>${place(r.pickup,r.pickup_lat,r.pickup_lng)}</td><td>${place(r.dropoff,r.dropoff_lat,r.dropoff_lng)}</td><td>${r.metres===null?'Temsilci teyidi':(r.metres/1000).toLocaleString('tr-TR',{maximumFractionDigits:4})+' km'}</td><td>${paidSummary(r)}${r.appointment?'<br>İstenen randevu '+escape(r.appointment.replace('T',' ')):''}</td><td>${r.policy_amount?policyCell(r):insuranceCell(r)}</td></tr>`).join('')||'<tr><td colspan="9">Henüz taşıma talebi yok.</td></tr>'}
    </tbody></table></div>${results.length>30?'<a href="?once='+results[29].id+'">Önceki talepler</a>':''}</main></body></html>`);
}
