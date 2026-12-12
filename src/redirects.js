// The catalog supplies the canonical host and its published page paths.
export function domainRedirect(host, domain, method, target, paths) {
  const migrated = host.endsWith('.dilsaz.com') && domain.endsWith('.rainix.top');
  const status = migrated && (method === 'GET' || method === 'HEAD') ? 301 : 308;
  if (migrated) {
    const path = target.split('?', 1)[0];
    if (paths.includes(path + '/')) target = path + '/' + target.slice(path.length);
  }
  return {status, location:'https://' + domain + target};
}

export function sharedDestination(domain, hub, target, paths) {
  if (!hub || domain === hub) return;
  const path = target.split('?', 1)[0];
  if (path === '/sitemap.xml') return 'https://' + hub + target;
  if (!path.startsWith('/rehber/')) return;
  const article = path.endsWith('/') ? path : path + '/';
  if (paths.includes(article)) return 'https://' + hub + article + target.slice(path.length);
}
