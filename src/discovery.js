export function robots(domain) {
  return 'User-agent: *\nAllow: /\nSitemap: https://' + domain + '/sitemap.xml\n';
}

export function sitemap(domain, paths = ['/']) {
  const urls = paths.map(path => '<url><loc>https://' + domain + path + '</loc></url>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + '</urlset>';
}
