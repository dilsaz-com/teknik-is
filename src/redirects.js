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
