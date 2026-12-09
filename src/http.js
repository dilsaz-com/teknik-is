import {createServer} from 'node:http';
import {readdirSync, readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {publicDir} from './catalog.js';
import {render} from './render.js';

const types = {'.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.woff2':'font/woff2'};
function loadAssets() {
  const assets = new Map();
  for (const name of readdirSync(publicDir, {recursive:true})) {
    const type = types[extname(name)];
    if (type) assets.set('/' + name, {type, body:readFileSync(publicDir + name)});
  }
  return assets;
}

export function makeServer(sites, previewDomain) {
  const assets = loadAssets();
  return createServer((req, res) => {
    const send = (status, body, type='text/plain; charset=utf-8', extra={}) => {
      res.writeHead(status, {'Content-Type':type, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-cache', ...extra});
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const rawHost = req.headers.host || '';
    if (!/^[a-z0-9.-]+(?::[0-9]{1,5})?$/i.test(rawHost)) return send(404, 'Yayın bulunamadı.');
    const host = rawHost.toLowerCase().split(':')[0].replace(/\.$/,'');
    const localPreview = previewDomain && ['localhost','127.0.0.1'].includes(host);
    const site = sites.get(localPreview ? previewDomain : host);
    if (!site) return send(404, 'Yayın bulunamadı.');
    if (!['GET','HEAD'].includes(req.method)) return send(405, 'Yöntem desteklenmiyor.', undefined, {Allow:'GET, HEAD'});
    const target = req.url || '/';
    if (!target.startsWith('/') || target.startsWith('//') || /[\\\s#]/.test(target)) return send(400, 'Geçersiz istek.');
    const url = 'https://' + site.publication.domain;
    if (!localPreview && host !== site.publication.domain) return send(308, '', undefined, {Location:url + target});
    const path = target.split('?')[0];
    if (previewDomain) res.setHeader('X-Robots-Tag','noindex, nofollow');
    if (path === '/') return send(200, render(site), 'text/html; charset=utf-8');
    if (path === '/robots.txt') return send(200, previewDomain ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nAllow: /\nSitemap: ' + url + '/sitemap.xml\n');
    if (path === '/sitemap.xml') return send(200, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + url + '/</loc></url></urlset>', 'application/xml; charset=utf-8');
    const asset = assets.get(path);
    if (asset) return send(200, asset.body, asset.type);
    return send(404, 'Sayfa bulunamadı.');
  });
}
