import assert from 'node:assert/strict';
import {buildSites, digits, expand, readCatalog, regionName} from '../src/catalog.js';
import {escape} from '../src/render.js';
import {sitePages} from '../src/pages.js';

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
    const status = host.endsWith('.dilsaz.com') && p.domain.endsWith('.rainix.top') ? 301 : 308;
    for (const {path} of sitePages(s)) {
      const redirect = await get(new URL(path + query, base));
      assert.equal(redirect.status,status,host + path);
      assert.equal(redirect.headers.get('Location'),new URL(path + query,canonical).href);
      await redirect.body?.cancel();
    }
    return status + ' · yol ve reklam parametreleri korundu';
  }
  const [mobile, bot, robots, sitemap] = await Promise.all([
    page(base+query), page(base,'Googlebot'), page(base+'robots.txt'), page(base+'sitemap.xml')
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
  assert.ok(robots.includes('Sitemap: ' + canonical + 'sitemap.xml'),'robots.txt');
  assert.ok(sitemap.includes('<loc>' + canonical + '</loc>'),'sitemap.xml');
  const pages = sitePages(s);
  for (const item of pages.filter(page => page.path !== '/')) {
    const url = new URL(item.path,base).href;
    if (item.type === 'campaign') {
      const html = await page(url + query);
      assert.ok(html.includes('rel="canonical" href="'+url+'"') && html.includes('noindex,follow'),url);
      assert.ok(html.includes('/teklif-iste/?kaynak='+item.channel) && html.includes(escape(location)),url);
      assert.ok(html.includes('href="tel:+'+digits(b.phone)+'"') && html.includes('https://wa.me/'+digits(b.whatsappPhone ?? b.phone)),url);
      continue;
    }
    assert.ok(sitemap.includes('<loc>'+url+'</loc>'),'site haritasında eksik: '+url);
    assert.ok(bot.includes('href="'+item.path+'"'),'ana sayfada bağlantı eksik: '+url);
    const html = await page(url,'Googlebot');
    assert.ok(html.includes('rel="canonical" href="'+url+'"'),'canonical: '+url);
    assert.ok(html.includes('property="og:url" content="'+url+'"'),'og:url: '+url);
    assert.ok(html.includes('property="og:site_name" content="'+escape(s.brand ?? b.name)+'"'),'marka: '+url);
    if (item.article) assert.ok(html.includes(escape(expand(item.article.title,s,r))),'rehber başlığı');
    else assert.ok(html.includes('action="'+item.path+'" method="post"'),'talep formu');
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
