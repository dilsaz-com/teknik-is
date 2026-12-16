import {escape} from './ui.js';

export const adminHost = 'cekici.rnxyardim.com';
const labels = {
  page_view:'Görüntüleme', phone_click:'Telefon', whatsapp_click:'WhatsApp', generate_lead:'İletilen form',
  consent_accept:'Tamam', consent_close:'Çarpı', consent_reject:'Reddet', consent_custom:'Özel tercih'
};
const browserEvents = new Set(Object.keys(labels).filter(key => key !== 'generate_lead'));
const counterColumns = 'INSERT INTO daily_counts(day,site,path,event,total)';
const increment = ' ON CONFLICT(day,site,path,event) DO UPDATE SET total=total+1';
const localDay = "date('now','+3 hours')";
export const counterPrefix = '/api/olcum/';

export async function countEvent(request,site,env) {
  const response = status => new Response(null,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
  if (request.method !== 'POST') return response(405);
  const url = new URL(request.url);
  if (request.headers.get('Origin') !== url.origin || request.headers.get('X-Rainix-Event') !== '1') return response(403);
  const match = /^([a-z_]+)(\/.*)$/.exec(url.pathname.slice(counterPrefix.length));
  if (url.search || !match || !browserEvents.has(match[1]) || !site.paths.includes(match[2])) return response(400);
  if (site.hubDomain !== site.domain && match[2].startsWith('/rehber/')) return response(400);
  // Workers may expose a readable stream even when the browser sent zero bytes.
  if (request.body) {
    const reader = request.body.getReader();
    try {
      for (;;) {
        const {value,done} = await reader.read();
        if (done) break;
        if (value.byteLength) { await reader.cancel(); return response(400); }
      }
    } finally { reader.releaseLock(); }
  }
  if (!env.METRICS_DB) return response(503);
  if (env.EVENT_LIMIT) {
    const result = await env.EVENT_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'local'});
    if (!result.success) return response(429);
  }
  await env.METRICS_DB.prepare(counterColumns+' VALUES ('+localDay+',?,?,?,1)'+increment).bind(site.domain,match[2],match[1]).run();
  return response(204);
}

// D1 batches run in one transaction. A Resend retry has the same opaque receipt.
export async function countDelivery(db,domain,path,receipt) {
  if (!db) return;
  await db.batch([
    db.prepare('DELETE FROM counted_deliveries WHERE expires <= unixepoch()'),
    db.prepare(counterColumns+" SELECT "+localDay+",?,?,'generate_lead',1 WHERE NOT EXISTS (SELECT 1 FROM counted_deliveries WHERE receipt=?)"+increment).bind(domain,path,receipt),
    db.prepare("INSERT OR IGNORE INTO counted_deliveries(receipt,expires) VALUES (?,unixepoch()+172800)").bind(receipt)
  ]);
}

export async function authenticated(request,expected) {
  if (!/^[0-9a-f]{64}$/.test(expected || '')) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Basic ') || auth.length > 800) return false;
  let input;
  try { input = atob(auth.slice(6)); } catch { return false; }
  if (!input.startsWith('admin:')) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input.slice(6))));
  let difference = 0;
  for (let i=0;i<digest.length;i++) difference |= digest[i] ^ parseInt(expected.slice(i*2,i*2+2),16);
  return difference === 0;
}

export const adminHeaders = {'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};

export async function adminReport(request,env,routes) {
  const url = new URL(request.url);
  const headers = {...adminHeaders};
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  if (url.hostname !== adminHost || url.pathname !== '/admin/') return new Response(null,{status:302,headers:{...headers,Location:'https://'+adminHost+'/admin/'}});
  if (!env.METRICS_DB || !env.METRICS_ADMIN_SHA256) return new Response('Rapor henüz yapılandırılmadı.',{status:503,headers});
  if (!await authenticated(request,env.METRICS_ADMIN_SHA256))
    return new Response(null,{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="RNX raporu", charset="UTF-8"'}});
  headers['Content-Type'] = 'text/html; charset=utf-8';
  if (request.method === 'HEAD') return new Response(null,{headers});
  const hosts = [...new Set([...routes.values()].map(site=>site.domain))].sort();
  const site = hosts.includes(url.searchParams.get('site')) ? url.searchParams.get('site') : '';
  const periods = {'1':'Bugün','7':'Son 7 gün','30':'Son 30 gün','90':'Son 90 gün',all:'Tüm dönem'};
  const period = Object.hasOwn(periods,url.searchParams.get('days')) ? url.searchParams.get('days') : '7';
  const where = [], params = [];
  if (period !== 'all') { where.push("day >= date('now','+3 hours',?)"); params.push('-'+(Number(period)-1)+' days'); }
  if (site) { where.push('site=?'); params.push(site); }
  const events = Object.keys(labels);
  const columns = events.map(event=>"SUM(CASE WHEN event='"+event+"' THEN total ELSE 0 END) AS "+event);
  const sql = 'SELECT site,path,'+columns.join(',')+' FROM daily_counts'+(where.length ? ' WHERE '+where.join(' AND ') : '')+
    ' GROUP BY site,path ORDER BY page_view DESC,site,path';
  const stmt = env.METRICS_DB.prepare(sql);
  const {results} = await (params.length ? stmt.bind(...params) : stmt).all();
  const totals = Object.fromEntries(events.map(key=>[key,results.reduce((sum,row)=>sum+row[key],0)]));
  const number = n=>Number(n).toLocaleString('tr-TR');
  const cells = row=>events.map(key=>'<td>'+number(row[key])+'</td>').join('');
  const options = (entries,selected)=>entries.map(([key,label])=>'<option value="'+escape(key)+'"'+(key===selected?' selected':'')+'>'+escape(label)+'</option>').join('');
  const rows = results.map(row=>'<tr><th scope="row">'+escape(row.site)+'</th><td>'+escape(row.path)+'</td>'+cells(row)+'</tr>').join('');
  return new Response(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RNX Yardım · Kullanım raporu</title><link rel="stylesheet" href="/admin.css"></head><body><main>
    <p><a href="https://admin.rnxyardim.com/">Operasyon merkezi</a> · <a href="/admin/tasima/">Taşıma tarifesi ve talepler</a></p><h1>RNX Yardım kullanım raporu</h1><p>Türkiye saatine göre günlük toplamlar. Aynı kişinin birden fazla ziyareti ayrı görüntüleme sayılır.</p>
    <form method="get"><label>Dönem<select name="days">${options(Object.entries(periods),period)}</select></label>
    <label>Hizmet sitesi<select name="site">${options([['','Tüm siteler'],...hosts.map(h=>[h,h])],site)}</select></label><button>Göster</button></form>
    <div class="table-wrap" tabindex="0" aria-label="Sayfa bazında ölçüm tablosu"><table><caption>Seçilen dönem ve sitelerdeki etkinlikler</caption><thead><tr><th>Site</th><th>Sayfa</th>${Object.values(labels).map(label=>'<th>'+label+'</th>').join('')}</tr></thead>
    <tbody>${rows || '<tr><td colspan="10">Bu seçim için henüz kayıt yok.</td></tr>'}</tbody><tfoot><tr><th colspan="2">Toplam</th>${cells(totals)}</tr></tfoot></table></div></main></body></html>`,{headers});
}
