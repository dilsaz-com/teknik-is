import {publicationPages, isIndexable, pageFile} from '../src/pages.js';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { leadContext, buildSites, publicDir, readCatalog } from '../src/catalog.js';
import { render } from '../src/render.js';
import { robots, sitemap } from '../src/discovery.js';
import {portalRoute,portalHosts,renderPortal} from '../src/portal.js';

const out = 'dist';
const manifest = {};
function asset(path, bytes) {
  const file = out + '/assets' + path;
  mkdirSync(dirname(file), {recursive:true});
  writeFileSync(file, bytes);
  const hash = createHash('sha256').update(bytes.toString('base64') + extname(path).slice(1)).digest('hex').slice(0,32);
  manifest[path] = {hash, size:bytes.length};
}

const files = readdirSync(publicDir, {recursive:true, withFileTypes:true})
  .filter(entry => entry.isFile())
  .map(entry => '/' + relative(publicDir, join(entry.parentPath, entry.name)).split('\\').join('/'));
for (const file of files) asset(file, readFileSync(publicDir + file));
// Use the same local road and boundary matching in the browser and in dispatch emails.
files.push('/rota/address-details.js');
asset('/rota/address-details.js', readFileSync(new URL('../src/address-details.js',import.meta.url)));
const sites = buildSites(readCatalog());
const routes = portalHosts.map(host=>[host,portalRoute]);
const portalDir='/_sites/'+portalRoute.id+'/';
asset(portalDir+'index.html',Buffer.from(renderPortal(sites)));
asset(portalDir+'robots.txt',Buffer.from(robots(portalRoute.domain)));
asset(portalDir+'sitemap.xml',Buffer.from(sitemap(portalRoute.domain)));
for (const [host, site] of sites) {
  const {id, domain} = site.publication;
  const pages = publicationPages(site);
  const paths = pages.map(page=>page.path);
  routes.push([host, {...leadContext(site), hubDomain:site.hubDomain, paths}]);
  if (host !== domain) continue;
  const dir = '/_sites/' + id + '/';
  const primary = domain === site.hubDomain;
  for (const page of pages.filter(p => primary || p.type !== 'article')) asset(dir + pageFile(page.path), Buffer.from(render(site,page)));
  asset(dir + 'robots.txt', Buffer.from(robots(domain)));
  asset(dir + 'sitemap.xml', Buffer.from(sitemap(domain,pages.filter(p=>isIndexable(site,p)).map(p=>p.path))));
}
const handler = readFileSync(new URL('../src/edge.js', import.meta.url),'utf8');
const entry = '\nexport default createWorker(new Map(' + JSON.stringify(routes) + '), new Set(' + JSON.stringify(files) + '));\n';
writeFileSync(out + '/worker.js', handler + entry);
for (const name of ['leads.js','redirects.js','ui.js','measurement.js','counters.js','transport.js','transport-admin.js','transport-order.js','road-network.js','locations.js','address-details.js','transport-mail.js','transport-sms.js','partners.js']) {
  writeFileSync(out + '/' + name, readFileSync(new URL('../src/' + name,import.meta.url)));
}
writeFileSync(out + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Cloudflare paketi hazır. %d alan adı, %d dosya.', routes.length, Object.keys(manifest).length);
