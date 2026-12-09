// routes and publicPaths are compiled from the validated publication catalog and public directory.
export function createWorker(routes, publicPaths) {
  const documents = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/robots.txt', ['robots.txt', 'text/plain; charset=utf-8']],
    ['/sitemap.xml', ['sitemap.xml', 'application/xml; charset=utf-8']]
  ]);
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const host = url.hostname.toLowerCase().replace(/\.$/, '');
      const site = routes.get(host);
      if (!site) return new Response('Yayın bulunamadı.', {status:404});
      if (!['GET','HEAD'].includes(request.method))
        return new Response(null, {status:405, headers:{Allow:'GET, HEAD'}});
      if (url.protocol !== 'https:' || host !== site.domain) {
        url.protocol = 'https:';
        url.host = site.domain;
        url.port = '';
        return Response.redirect(url.href, 308);
      }
      const document = documents.get(url.pathname);
      if (!document && !publicPaths.has(url.pathname))
        return new Response('Sayfa bulunamadı.', {status:404});
      if (document) url.pathname = '/_sites/' + site.id + '/' + document[0];
      url.search = '';
      const asset = await env.ASSETS.fetch(new Request(url, {method:request.method, headers:request.headers}));
      const headers = new Headers(asset.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      if (document && asset.ok) {
        headers.set('Content-Type', document[1]);
        headers.set('Cache-Control', 'no-cache');
      }
      return new Response(asset.body, {status:asset.status, headers});
    }
  };
}
