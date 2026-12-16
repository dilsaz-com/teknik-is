import assert from 'node:assert/strict';
import {buildSites, digits, expand, readCatalog, regionName} from '../src/catalog.js';
import {escape} from '../src/render.js';
import {publicationPages,isIndexable} from '../src/pages.js';

const query = '?utm_source=google&utm_medium=cpc&gclid=A%2BB&wbraid=ornek&gbraid=ornek&fbclid=C%26D';
const sites = buildSites(readCatalog());
async function get(url, userAgent = 'AdsBot-Google-Mobile') {
  const result = await fetch(url, {headers:{'User-Agent':userAgent}, redirect:'manual', signal:AbortSignal.timeout(20000)});
  return result;
}
async function page(url, agent) {
  const response = await get(url, agent);
  assert.equal(response.status,200,url + ' HTTP ' + response.status);
  assert.doesNotMatch(response.headers.get('X-Robots-Tag') || '', /noindex/i);
  return response.text();
}
async function verify(host, site) {
  const {publication:p, service:s, region:r, business:b} = site;
  const base = 'https://' + host + '/';
  const canonical = 'https://' + p.domain + '/';
  if (host !== p.domain) {
    const status = p.domain.endsWith('.rnxyardim.com') ? 301 : 308;
    for (const {path} of publicationPages(site)) {
      const redirect = await get(new URL(path + query, base));
      assert.equal(redirect.status,status,host + path);
      assert.equal(redirect.headers.get('Location'),new URL(path + query,path.startsWith('/rehber/') ? 'https://'+site.hubDomain+'/' : canonical).href);
      await redirect.body?.cancel();
    }
    return status + ' · yol ve reklam parametreleri korundu';
  }
  const [mobile, bot, robots] = await Promise.all([
    page(base+query), page(base,'Googlebot'), page(base+'robots.txt')
  ]);
  const name = expand(p.overrides?.title ?? s.headline, s, r);
  const location = regionName(r);
  for (const html of [mobile,bot]) {
    assert.ok(html.includes('<title>' + escape(name + ' | ' + location + ' · ' + (s.brand ?? b.name)) + '</title>'),'title');
    assert.ok(html.includes('<link rel="canonical" href="' + canonical + '">'),'canonical');
    assert.ok(html.includes('property="og:url" content="' + canonical + '"'),'og:url');
    assert.match(html, /name="description" content="[^"]+"/);
    const heading = html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1] || '';
    assert.ok(heading.includes(escape(location)) && heading.includes(escape(name)),'H1');
    const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] || '{}');
    assert.equal(data.areaServed?.name,location);
    assert.equal(data.brand?.name,s.brand ?? b.name);
    assert.equal(data.provider?.name,b.name);
    assert.ok(html.includes('href="tel:+' + digits(b.phone) + '"'),'telefon');
    const wa = new URL(html.match(/href="(https:\/\/wa\.me\/[^"]+)"/)?.[1]);
    assert.equal(wa.pathname,'/' + digits(b.whatsappPhone ?? b.phone));
    assert.equal(wa.searchParams.get('text'),expand(p.overrides?.whatsapp ?? s.whatsapp,s,r));
  }
  const primary = site.hubDomain === p.domain;
  const sitemapUrl = base + 'sitemap.xml';
  assert.ok(bot.includes(escape(p.fieldGuide.home)),'yerel içerik: '+canonical);
  assert.ok(robots.includes('Sitemap: ' + sitemapUrl), 'robots.txt');
  for (const html of [mobile,bot]) assert.equal(html.includes('noindex,follow'), false, 'ana sayfa robots');
  const sitemapResponse = await get(base+'sitemap.xml');
  assert.equal(sitemapResponse.status,200,sitemapUrl);
  const sitemap = await sitemapResponse.text();
  const pages = publicationPages(site);
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);
  assert.deepEqual(locs,pages.filter(item=>isIndexable(site,item)).map(item=>new URL(item.path,base).href));
  for (const item of pages.filter(page => page.path !== '/')) {
    const url = new URL(item.path,base).href;
    if (item.type === 'article' && !primary) {
      const target = 'https://'+site.hubDomain+item.path;
      const redirect = await get(url+query,'Googlebot');
      assert.equal(redirect.status,301,url);
      assert.equal(redirect.headers.get('location'),target+query,url);
      assert.ok(bot.includes('href="'+target+'"'),url);
      await redirect.body?.cancel();
      continue;
    }
    const html = await page(url+query,'Googlebot');
    if(['partner','transport','contact','quote','campaign'].includes(item.type)){
      assert.match(html,/<dialog[^>]+data-map-panel[\s\S]+id="map-query"[\s\S]+data-matches[\s\S]+id="route-map"[\s\S]+data-confirm-map disabled/,url);
      assert.ok(html.includes('Konumumu kullan')&&html.includes('Haritadan seç')&&html.includes('/rota/transport-ui.js'),url);
    }
    if (item.type === 'campaign') {
      const adsHtml = await page(url+query,'AdsBot-Google-Mobile');
      assert.equal(adsHtml,html,'tarayıcıya göre içerik farkı: '+url);
      assert.ok(bot.includes('href="'+item.path+'"'),url);
    }
    assert.ok(html.includes('rel="canonical" href="'+url+'"'),url);
    assert.equal(html.includes('noindex,follow'),!isIndexable(site,item),url);
    assert.ok(html.includes('property="og:url" content="'+url+'"'),url);
    if (item.type === 'coverage') {
      for (const loc of site.locations) assert.ok(html.includes('href="https://'+loc.domain+'/teklif-iste/"'),url);
    } else if (item.type === 'article') {
      assert.ok(html.includes(escape(expand(item.article.title,s,r))),url);
    } else if (item.type === 'partner') {
      assert.ok(html.includes('data-partner-form') && html.includes('/api/tasima/basvuru') && html.includes('data-partner-result'),url);
      if(item.channel)assert.ok(html.includes('data-channel="'+item.channel+'"'),url);
    } else if (item.type === 'transport') {
      assert.ok(bot.includes('class="route-entry" href="'+item.path+'"'),url);
      assert.ok(html.includes('data-transport-request') && html.includes('data-trip-complete') && !html.includes('data-inquiry'),url);
      assert.ok(html.includes('href="tel:+'+digits(b.phone)+'"') && html.includes('https://wa.me/'+digits(b.whatsappPhone ?? b.phone)),url);
    } else {
      const action = item.type === 'campaign' ? '/teklif-iste/?kaynak='+item.channel : item.path;
      assert.ok(html.includes('action="'+action+'" method="post"'),url);
      assert.ok(html.includes('href="tel:+'+digits(b.phone)+'"') && html.includes('https://wa.me/'+digits(b.whatsappPhone ?? b.phone)),url);
      if (item.channel) assert.ok(html.includes('name="kaynak" value="'+item.channel+'"'),url);
    }
  }
  const css = await get(base+'site.css');
  assert.equal(css.status,200);
  assert.match(css.headers.get('Content-Type') || '',/text\/css/);
  await css.body?.cancel();
  const image = await get(new URL(p.overrides?.image ?? s.image,base));
  assert.equal(image.status,200);
  assert.match(image.headers.get('Content-Type') || '',/^image\//);
  await image.body?.cancel();
  return '200 · ' + pages.length + ' sayfa, SEO, görsel ve iletişim doğrulandı';
}
const entries = [...sites];
const results = [];
for (let offset = 0; offset < entries.length; offset += 6) {
  const batch = entries.slice(offset,offset + 6);
  results.push(...await Promise.allSettled(batch.map(([host,site])=>verify(host,site))));
}
for (const [i,host] of [...sites.keys()].entries()) {
  const result=results[i];
  console.log(host, result.status === 'fulfilled' ? result.value : String(result.reason));
  if (result.status === 'rejected') process.exitCode = 1;
}
