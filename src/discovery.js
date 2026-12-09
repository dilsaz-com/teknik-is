export function robots(domain) {
  return 'User-agent: *\nAllow: /\nSitemap: https://' + domain + '/sitemap.xml\n';
}

export function sitemap(domain) {
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://' + domain + '/</loc></url></urlset>';
}
