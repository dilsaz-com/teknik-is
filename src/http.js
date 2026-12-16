import {adminReport} from './counters.js';
import {transportAdmin} from './transport-admin.js';
import {transportApi,transportPath,transportServices} from './transport.js';
import {configPath, googleConfigScript} from './measurement.js';
import {domainRedirect, sharedDestination} from './redirects.js';
import {Readable} from 'node:stream';
import {publicationPages,isIndexable} from './pages.js';
import {applyMailState,campaignSource,isLeadPage,submitLead} from './leads.js';
import {createServer} from 'node:http';
import {readdirSync, readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {publicDir,leadContext} from './catalog.js';
import {render} from './render.js';
import {robots, sitemap} from './discovery.js';
import {portalRoute,portalHosts,renderPortal} from './portal.js';
import {operations} from './operations.js';
import {controlHost,rootHost} from './ops-data.js';

const types = {'.webmanifest':'application/manifest+json','.gz':'application/octet-stream','.txt':'text/plain; charset=utf-8','.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.woff2':'font/woff2'};
function loadAssets() {
  const assets = new Map();
  for (const name of readdirSync(publicDir, {recursive:true})) {
    const type = types[extname(name)];
    if (type) assets.set('/' + name, {type, body:readFileSync(publicDir + name)});
  }
  assets.set('/rota/address-details.js', {type:types['.js'],body:readFileSync(new URL('./address-details.js',import.meta.url))});
  return assets;
}

export function makeServer(sites, previewDomain) {
  const assets = loadAssets();
  const portal=!previewDomain&&[...sites.values()].some(s=>s.publication.serviceHub&&s.publication.domain.endsWith('.'+portalRoute.domain))?renderPortal(sites):null;
  const ASSETS={fetch:async request=>new Response(assets.get(new URL(request.url).pathname)?.body)};
  const routes=new Map([[rootHost,portalRoute],...[...sites].map(([name,s])=>[name,{...leadContext(s),paths:publicationPages(s).map(p=>p.path)}])]);
  let transportEnv;
  return createServer(async (req, res) => {
    const send = (status, body, type='text/plain; charset=utf-8', extra={}) => {
      res.writeHead(status, {'Content-Type':type, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-cache', ...extra});
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const rawHost = req.headers.host || '';
    if (!/^[a-z0-9.-]+(?::[0-9]{1,5})?$/i.test(rawHost)) return send(404, 'Yayın bulunamadı.');
    const host = rawHost.toLowerCase().split(':')[0].replace(/\.$/,'');
    const opPath=req.url.split('?')[0],tenant=routes.get(host);
    if(!previewDomain&&portal&&(host===controlHost||tenant?.domain===host&&
      (opPath.startsWith('/api/merkez/')||host===rootHost&&['/taleplerim/','/is-ortagi/'].includes(opPath)))){
      const resource=assets.get(opPath);
      if(resource)return send(200,resource.body,resource.type);
      const {localTransportEnv}=await import('./transport-local.js');
      transportEnv??=localTransportEnv({...process.env,ASSETS},false);
      const headers=new Headers(req.headers);
      if(headers.get('origin')==='http://'+rawHost)headers.set('origin','https://'+host);
      const request=new Request('https://'+host+req.url,{method:req.method,headers,
        ...(['GET','HEAD'].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:'half'})});
      const result=await operations(request,tenant||{domain:host,paths:[]},transportEnv,routes);
      return send(result.status,Buffer.from(await result.arrayBuffer()),result.headers.get('content-type')||'text/plain',Object.fromEntries(result.headers));
    }
    if(portal && portalHosts.includes(host)){
      const path=req.url.split('?')[0];
      if(host!==portalRoute.domain)return send(['GET','HEAD'].includes(req.method)?301:308,'',undefined,{Location:'https://'+portalRoute.domain+req.url});
      if(!['GET','HEAD'].includes(req.method))return send(405,'Yöntem desteklenmiyor.');
      if(path==='/')return send(200,portal,'text/html; charset=utf-8');
      if(path==='/robots.txt')return send(200,robots(host));
      if(path==='/sitemap.xml')return send(200,sitemap(host),'application/xml; charset=utf-8');
      if(path===configPath)return send(200,googleConfigScript(process.env),'application/javascript; charset=utf-8');
      const asset=assets.get(path);
      return asset?send(200,asset.body,asset.type):send(404,'Sayfa bulunamadı.');
    }
    const localPreview = previewDomain && ['localhost','127.0.0.1'].includes(host);
    const site = sites.get(localPreview ? previewDomain : host);
    if (!site) return send(404, 'Yayın bulunamadı.');
    const target = req.url || '/';
    if (!target.startsWith('/') || target.startsWith('//') || /[\\\s#]/.test(target)) return send(400, 'Geçersiz istek.');
    const url = 'https://' + site.publication.domain;
    const pages = publicationPages(site);
    const paths = pages.map(page=>page.path);
    const shared = sharedDestination(site.publication.domain, site.hubDomain, target, paths);
    if (shared) return send(['GET','HEAD'].includes(req.method) ? 301 : 308, '', undefined, {Location:shared});
    if (!localPreview && host !== site.publication.domain) {
      const {status,location} = domainRedirect(host,site.publication.domain,req.method,target,paths);
      return send(status,'',undefined,{Location:location});
    }
    const path = target.split('?')[0];
    if (previewDomain) res.setHeader('X-Robots-Tag','noindex, nofollow');
    const page = pages.find(item=>item.path === path);
    if (!page && pages.some(item=>item.path === path + '/'))
      return send(308, '', undefined, {Location:path + '/' + target.slice(path.length)});
    const form = page && isLeadPage(path);
    const env = previewDomain ? {} : process.env;
    if (path.startsWith(transportPath) || ['/admin','/admin/','/admin/tasima','/admin/tasima/'].includes(path)) {
      try {
        const {localTransportEnv}=await import('./transport-local.js');
        transportEnv??=localTransportEnv({...env,ASSETS},Boolean(previewDomain));
        const headers=new Headers(req.headers);
        if(localPreview && headers.get('origin')==='http://'+rawHost)headers.set('origin',url);
        const request=new Request(url+target,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:'half'})});
        const result=path.startsWith(transportPath)?await transportApi(request,leadContext(site),transportEnv):
          path.startsWith('/admin/tasima')?await transportAdmin(request,transportEnv):
          await adminReport(request,transportEnv,new Map([...sites].map(([host,s])=>[host,{domain:s.publication.domain}])));
        return send(result.status,await result.text(),result.headers.get('Content-Type'),Object.fromEntries(result.headers));
      }catch{return send(503,'Taşıma hizmeti şu anda kullanılamıyor.');}
    }
    if (form && req.method === 'POST') {
      try {
        const scheme = req.headers.origin === 'https://' + rawHost ? 'https://' : 'http://';
        const request = new Request(scheme + rawHost + target, {
          method:'POST', headers:req.headers, body:Readable.toWeb(req), duplex:'half'
        });
        if (!previewDomain||path==='/teklif-iste/' && transportServices.has(site.service.id)) {
          const {localTransportEnv}=await import('./transport-local.js');
          transportEnv??=localTransportEnv({...env,ASSETS},Boolean(previewDomain));
        }
        const result = await submitLead(request,leadContext(site),transportEnv??{...env,ASSETS});
        return send(result.status,await result.text(),result.headers.get('content-type'),Object.fromEntries(result.headers));
      } catch { return send(400,'Form okunamadı.'); }
    }
    if (!['GET','HEAD'].includes(req.method))
      return send(405, 'Yöntem desteklenmiyor.', undefined, {Allow:form ? 'GET, HEAD, POST' : 'GET, HEAD'});
    if (path === configPath) return send(200,googleConfigScript(env),'application/javascript; charset=utf-8',{'Cache-Control':'no-store'});
    if (page) {
      const html = render(site,page);
      const channel = campaignSource(path);
      const withForm = form || channel;
      return send(200,withForm ? applyMailState(html,env,channel ?? new URL(target,url).searchParams.get('kaynak')) : html,'text/html; charset=utf-8',withForm ? {'Cache-Control':'no-store'} : {});
    }
    if (path === '/robots.txt') return send(200, previewDomain ? 'User-agent: *\nDisallow: /\n' : robots(site.publication.domain));
    if (path === '/sitemap.xml') return send(200, sitemap(site.publication.domain,pages.filter(p=>isIndexable(site,p)).map(p=>p.path)), 'application/xml; charset=utf-8');
    const asset = assets.get(path);
    if (asset) return send(200, asset.body, asset.type);
    return send(404, 'Sayfa bulunamadı.');
  });
}
