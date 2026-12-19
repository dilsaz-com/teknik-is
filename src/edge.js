import {cleanupDevices,deviceApi} from './devices.js';
import {flexible} from './service-options.js';
import {limitedBody,transportApi,transportPath} from './transport.js';
import {operations} from './operations.js';
import {confirmOffer,syncOffers,syncOfferSms} from './service-offers.js';
import {syncMemberships} from './membership.js';
import {controlHost,rootHost,syncServiceRefunds} from './ops-data.js';
import {eraseExpired} from './transport-insurance.js';
import {closeExpiredCheckouts} from './transport-order.js';
import {transportAdmin} from './transport-admin.js';
import {adminReport,countEvent,counterPrefix} from './counters.js';
import {configPath, googleConfigScript} from './measurement.js';
import {domainRedirect, sharedDestination} from './redirects.js';
import {finalizePaidService, syncServiceInquiries, applyMailState, campaignSource, isLeadPage, submitLead} from './leads.js';

// routes and publicPaths are compiled from the validated publication catalog and public directory.
export function createWorker(routes, publicPaths) {
  const documents = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/robots.txt', ['robots.txt', 'text/plain; charset=utf-8']],
    ['/sitemap.xml', ['sitemap.xml', 'application/xml; charset=utf-8']]
  ]);
  return {
    async scheduled(_event,env){
      if(!env.METRICS_DB)return;
      await eraseExpired(env.METRICS_DB);
      if(flexible(env))await cleanupDevices(env.METRICS_DB).catch(()=>console.error('Device cleanup unavailable'));
      if(env.PAYMENTS?.service)await syncServiceInquiries(env,routes).catch(()=>console.error('Service confirmation pending'));
      if(env.PAYMENTS?.service)await syncOffers(env).catch(()=>console.error('Offer confirmation pending'));
      if(env.PAYMENTS?.sendReceipt)await syncOfferSms(env).catch(()=>console.error('Offer SMS queue unavailable'));
      if(env.PAYMENTS?.feeStatus)await syncServiceRefunds(env).catch(()=>console.error('Refund sync pending'));
      if(env.PAYMENTS)await closeExpiredCheckouts(env);
      if(env.PAYMENTS?.membership)await syncMemberships(env);
    },
    async fetch(request, env, ctx) {
      if(ctx?.waitUntil&&request.method==='POST')env={...env,waitForReceipt:promise=>ctx.waitUntil(promise)};
      const url = new URL(request.url);
      const host = url.hostname.toLowerCase().replace(/\.$/, '');
      const site = host===controlHost ? {domain:controlHost,paths:[]} : routes.get(host);
      if (!site) return new Response('Yayın bulunamadı.', {status:404});

      const paths = site.paths || ['/'];
      // The payment Worker signs off orders against the exact origin recorded at checkout.
      // Only existing checkouts can use these RPCs on the pre-migration origin.
      if(request.method==='POST'&&url.protocol==='https:'&&host.endsWith('.rainix.top')&&
          site.domain===host.replace(/\.rainix\.top$/,'.rnxyardim.com')&&
          /^\/api\/tasima\/(durum|iptal|duzenle|kart|sonra)$/.test(url.pathname)){
        return transportApi(request,{...site,domain:host},env);
      }
      const shared = sharedDestination(site.domain, site.hubDomain, url.pathname + url.search, paths);
      if (shared) return Response.redirect(shared, ['GET','HEAD'].includes(request.method) ? 301 : 308);
      if (url.protocol !== 'https:' || host !== site.domain) {
        const {status,location} = domainRedirect(host,site.domain,request.method,url.pathname + url.search,paths);
        return Response.redirect(location,status);
      }
      if(url.pathname.startsWith('/api/cihaz/'))return deviceApi(request,env,routes);
      // Notification only wakes reconciliation. The server retrieves the fee
      // through a private service binding before releasing the stored request.
      const offerNotice=url.pathname==='/api/teklif/teyit';
      if(offerNotice||url.pathname==='/api/servis/teyit'){
        if((offerNotice?host!==rootHost:!site.serviceId)||request.method!=='POST'||request.headers.get('Origin')!==url.origin||
          request.headers.get('Content-Type')!=='application/json'||!env.PAYMENTS?.service||
          Number(request.headers.get('Content-Length'))>100)return new Response(null,{status:403});
        const ip=request.headers.get('CF-Connecting-IP')||'internal';
        if(env.EVENT_LIMIT&&!(await env.EVENT_LIMIT.limit({key:'fee-sync:'+ip})).success)return new Response(null,{status:429});
        let confirmed=false;
        try{
          const raw=await limitedBody(request,100);
          if(raw){
            const {key}=JSON.parse(raw);
            confirmed=offerNotice?await confirmOffer(env,key):await finalizePaidService(env,site,key);
          }
        }catch{}
        return Response.json({confirmed},{status:confirmed?200:409,headers:{'Cache-Control':'no-store'}});
      }
      if(url.pathname==='/seo-report.json'){
        if(host!==controlHost)return new Response(null,{status:404});
        return operations(request,site,env,routes);
      }
      if(host===rootHost&&['/is-ortagi','/taleplerim','/teklif'].includes(url.pathname)){
        url.pathname+='/';return Response.redirect(url.href,308);
      }
      if(host===controlHost&&!publicPaths.has(url.pathname)||url.pathname.startsWith('/api/merkez/')||
          host===rootHost&&['/is-ortagi/','/taleplerim/','/teklif/'].includes(url.pathname))
        return operations(request,site,env,routes);
      if (!url.pathname.endsWith('/') && paths.includes(url.pathname + '/')) {
        url.pathname += '/';
        return Response.redirect(url.href, 308);
      }
      if (url.pathname === '/admin/tasima/' || url.pathname === '/admin/tasima') return transportAdmin(request,env);
      if (url.pathname.startsWith(transportPath)) return transportApi(request,site,env);
      if (url.pathname === '/admin/' || url.pathname === '/admin') return adminReport(request,env,routes);
      if (url.pathname.startsWith(counterPrefix)) return countEvent(request,site,env);
      const campaign = campaignSource(url.pathname);
      const source = campaign ?? url.searchParams.get('kaynak');
      const form = paths.includes(url.pathname) && isLeadPage(url.pathname);
      if (request.method === 'POST' && form) return submitLead(request, site, env);
      if (!['GET','HEAD'].includes(request.method))
        return new Response(null, {status:405, headers:{Allow:form ? 'GET, HEAD, POST' : 'GET, HEAD'}});
      if (url.pathname === configPath)
        return new Response(request.method === 'HEAD' ? null : googleConfigScript(env), {headers:{
          'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
        }});
      const document = documents.get(url.pathname) || (paths.includes(url.pathname) ?
        [url.pathname.slice(1) + 'index.html', 'text/html; charset=utf-8'] : null);
      if (!document && !publicPaths.has(url.pathname))
        return new Response('Sayfa bulunamadı.', {status:404});
      if (document) url.pathname = '/_sites/' + site.id + '/' + document[0];
      url.search = '';
      const asset = await env.ASSETS.fetch(new Request(url, {method:request.method, headers:(form || campaign) ? undefined : request.headers}));
      const headers = new Headers(asset.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy','strict-origin-when-cross-origin');
      headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');
      if (document && asset.ok) {
        headers.set('Content-Type', document[1]);
        headers.set('Cache-Control','public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
        headers.set('CDN-Cache-Control','public, max-age=3600, stale-while-revalidate=86400');
        if (url.pathname.endsWith('/robots.txt')) {
          headers.set('Cache-Control','public, max-age=3600, s-maxage=86400');
          headers.set('CDN-Cache-Control','public, max-age=86400');
        } else if (url.pathname.endsWith('/sitemap.xml')) {
          headers.set('Cache-Control','public, max-age=3600, s-maxage=21600');
          headers.set('CDN-Cache-Control','public, max-age=21600, stale-while-revalidate=86400');
        }
      }
      if ((form || campaign) && asset.ok) {
        headers.set('Cache-Control','no-store');
        for (const key of ['etag','content-length','content-encoding','last-modified']) headers.delete(key);
        const body = request.method === 'HEAD' ? null : applyMailState(await asset.text(),env,source);
        return new Response(body,{status:asset.status,headers});
      }
      if (!document && asset.ok) {
        const staticAsset = /\.(?:css|js|woff2|webp|png|jpg|jpeg|svg|txt|xml|json|gz|webmanifest)$/.test(url.pathname);
        if (staticAsset) {
          const immutableAsset = /(?:^|\/)assets\/|[.-][a-f0-9]{32}\.(?:css|js|woff2|webp|png|jpg|jpeg|svg)$/i.test(url.pathname);
          if (immutableAsset) {
            headers.set('Cache-Control','public, max-age=31536000, immutable');
            headers.set('CDN-Cache-Control','public, max-age=31536000, immutable');
          } else {
            // Public assets use stable URLs, not per-version URLs. Keep browser
            // caching short so a new deployment cannot leave old client code active.
            headers.set('Cache-Control','public, max-age=300, s-maxage=3600');
            headers.set('CDN-Cache-Control','public, max-age=3600');
          }
        } else {
          headers.set('Cache-Control','no-store');
        }
      } else if (!asset.ok) {
        headers.set('Cache-Control','no-store');
      }
      return new Response(asset.body, {status:asset.status, headers});
    }
  };
}
