export const campaignChannels = ['google','instagram','facebook','landingpage'];

export function sitePages(service) {
  return [
    {path:'/', type:'home'},
    ...(service.articles ?? []).map(article => ({path:'/rehber/' + article.slug + '/', type:'article', article})),
    {path:'/iletisim/', type:'contact'},
    {path:'/teklif-iste/', type:'quote'},
    ...(service.campaigns ? campaignChannels.map(channel => ({path:'/' + channel + '/', type:'campaign', channel})) : [])
  ];
}

export function publicationPages(site) {
  const pages = sitePages(site.service);
  if (site.publication.domain === site.hubDomain && site.locations.length)
    pages.push({path:'/bolgeler/', type:'coverage'});
  return pages;
}

export function isIndexable(site, page) {
  return site.publication.domain === site.hubDomain && ['home','article','coverage'].includes(page.type);
}

export function pageFile(path) {
  return path === '/' ? 'index.html' : path.slice(1) + 'index.html';
}
