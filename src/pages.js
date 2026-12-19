import {transportServices,partnerHost,partnerPath} from './locations.js';

export const campaignChannels = ['google','instagram','facebook','landingpage'];
export const transportPage = {path:'/tasima/',type:'transport'};

export function sitePages(service) {
  return [
    {path:'/', type:'home'},
    ...(service.articles ?? []).map(article => ({path:'/rehber/' + article.slug + '/', type:'article', article})),
    {path:'/iletisim/', type:'contact'},
    {path:'/teklif-iste/', type:'quote'},
    ...(transportServices.has(service.id) ? [transportPage] : []),
    ...(service.campaigns ? campaignChannels.map(channel => ({path:'/' + channel + '/', type:'campaign', channel})) : [])
  ];
}

export function publicationPages(site) {
  const pages = sitePages(site.service);
  if(site.publication.domain===partnerHost){
    pages.push({path:partnerPath,type:'partner'});
    for(const channel of ['instagram','facebook'])pages.push({path:partnerPath+channel+'/',type:'partner',channel});
  }
  if (site.publication.domain === site.hubDomain && site.locations.length)
    pages.push({path:'/bolgeler/', type:'coverage'});
  return pages;
}

export function isIndexable(site, page) {
  if (page.type === 'article') return site.publication.domain === site.hubDomain;
  return !['campaign', 'partner'].includes(page.type);
}

export function pageFile(path) {
  return path === '/' ? 'index.html' : path.slice(1) + 'index.html';
}
