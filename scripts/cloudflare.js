import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const mediaTypes = {
  '.css':'text/css', '.js':'text/javascript', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.webp':'image/webp',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.woff2':'font/woff2',
  '.json':'application/json','.gz':'application/octet-stream', '.html':'text/html; charset=utf-8', '.txt':'text/plain; charset=utf-8', '.xml':'application/xml'
};

export const metadata = {
  main_module:'worker.js',
  compatibility_date:'2026-12-09',
  keep_bindings:['secret_text','plain_text'],
  bindings:[{type:'ai',name:'AI'},{type:'assets', name:'ASSETS'},
    {type:'service',name:'PAYMENTS',service:'rainix-payment',entrypoint:'TowPayments'},
    {type:'d1',name:'METRICS_DB',id:'5ca9f056-c1b6-4088-a883-cabdd728888a'},
    {type:'ratelimit',name:'EVENT_LIMIT',namespace_id:'701252',simple:{limit:120,period:60}}, {type:'ratelimit',name:'LEAD_LIMIT',namespace_id:'701251',simple:{limit:5,period:60}}],
  observability:{enabled:true, logs:{enabled:true, invocation_logs:false}, traces:{enabled:false}},
  assets:{config:{html_handling:'none', not_found_handling:'none', run_worker_first:true}}
};

async function api(account, path, token, method, body) {
  const headers = {Authorization:'Bearer ' + token};
  if (typeof body === 'string') headers['Content-Type'] = 'application/json';
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/' + path, {
    method, headers, body, signal:AbortSignal.timeout(120_000)
  });
  const json = await response.json();
  if (!response.ok || json.success === false)
    throw new Error('Cloudflare HTTP ' + response.status + ': ' + JSON.stringify(json.errors));
  return json.result;
}

export async function uploadAssets(account, session) {
  if (!session.buckets.length) return session.jwt;
  const manifest = JSON.parse(readFileSync('dist/manifest.json','utf8'));
  const paths = new Map(Object.entries(manifest).map(([path, file]) => [file.hash, path]));
  let completion;
  for (const bucket of session.buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const path = paths.get(hash);
      if (!path) throw new Error('Dosya pakette bulunamadı: ' + hash);
      const content = readFileSync('dist/assets' + path).toString('base64');
      form.append(hash, new Blob([content], {type:mediaTypes[extname(path)] || 'application/octet-stream'}), hash);
    }
    const result = await api(account,'assets/upload?base64=true',session.jwt,'POST',form);
    if (result?.jwt) completion = result.jwt;
  }
  if (!completion) throw new Error('Cloudflare dosya yüklemesini tamamlamadı.');
  return completion;
}

async function deploy() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID ve CLOUDFLARE_API_TOKEN gerekli.');
  const path = 'scripts/teknik-is';
  const manifest = JSON.parse(readFileSync('dist/manifest.json','utf8'));
  const session = await api(account, path + '/assets-upload-session', token, 'POST', JSON.stringify({manifest}));
  const jwt = await uploadAssets(account, session);
  const form = new FormData();
  const options = {...metadata, assets:{...metadata.assets, jwt}};
  form.append('metadata', new Blob([JSON.stringify(options)],{type:'application/json'}));
  for (const name of ['worker.js','leads.js','service-inquiries.js','service-options.js','service-offers.js','devices.js','redirects.js','ui.js','measurement.js','counters.js','transport.js','transport-admin.js','transport-order.js','transport-insurance.js','transport-policy.js','request-email.js','road-network.js','locations.js','address-details.js','transport-mail.js','transport-sms.js','partners.js','ops-data.js','operations.js','ops-files.js','ai-chat.js','membership.js','assistant-context.js','tracking.js','transport-form.js'])
    form.append(name, new Blob([readFileSync('dist/'+name)],{type:'application/javascript+module'}),name);
  const result = await api(account,path,token,'PUT',form);
  console.log('Cloudflare sürümü yayımlandı:', result.deployment_id || result.id);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  deploy().catch(error => { console.error(error.message); process.exitCode = 1; });
}
