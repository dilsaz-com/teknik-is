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

export function pageFile(path) {
  return path === '/' ? 'index.html' : path.slice(1) + 'index.html';
}
