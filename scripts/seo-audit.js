import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {buildSites, readCatalog} from '../src/catalog.js';
import {isIndexable, publicationPages} from '../src/pages.js';
import {render} from '../src/render.js';
import {sitemap} from '../src/discovery.js';

const normalize = value => value.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().toLocaleLowerCase('tr');
const words = value => normalize(value).match(/[\p{L}\p{N}]+/gu) ?? [];
const ngrams = value => {
  const list=words(value), set=new Set();
  for(let i=0;i+5<=list.length;i++)set.add(list.slice(i,i+5).join(' '));
  return set;
};
const metaValue = (html,name) => html.match(new RegExp(`<meta name="${name}" content="([^"]*)"`, 'i'))?.[1] ?? '';
const titleValue = html => html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? '';
const h1Value = html => html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';

const sites=buildSites(readCatalog());
const pages=[];
const issues=[];
for(const [host,site] of sites){
  if(host!==site.publication.domain)continue;
  const base='https://'+host;
  for(const page of publicationPages(site)){
    if(page.type==='article'&&host!==site.hubDomain)continue;
    const html=render(site,page);
    const url=base+page.path;
    const canonical=html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    const robots=html.match(/<meta name="robots" content="([^"]+)"/)?.[1] ?? '';
    const title=titleValue(html), description=metaValue(html,'description'), h1=h1Value(html);
    const main=html.split(/<main[^>]*>/)[1]?.split('</main>')[0] ?? '';
    const entry={url,title,description,h1,canonical,indexable:isIndexable(site,page),robots};
    pages.push({...entry,phrases:ngrams(main)});
    if(canonical!==url)issues.push({url,type:'canonical',expected:url,actual:canonical});
    if(!title)issues.push({url,type:'missing_title'});
    if(!description)issues.push({url,type:'missing_description'});
    if(!h1)issues.push({url,type:'missing_h1'});
    if(isIndexable(site,page)!==!robots.includes('noindex'))issues.push({url,type:'robots_indexability'});
  }
  const map=sitemap(host,publicationPages(site).filter(page=>isIndexable(site,page)).map(page=>page.path));
  for(const page of publicationPages(site).filter(page=>isIndexable(site,page))){
    if(!map.includes('https://'+host+page.path))issues.push({url:'https://'+host+page.path,type:'sitemap_missing'});
  }
}

const duplicateValues=(key)=>{
  const map=new Map();
  for(const page of pages){const value=page[key];if(value){const list=map.get(value)??[];list.push(page.url);map.set(value,list);}}
  return [...map].filter(([,urls])=>urls.length>1).map(([value,urls])=>({value,urls}));
};
const duplicateTitles=duplicateValues('title');
const duplicateDescriptions=duplicateValues('description');
const similar=[];
for(let i=0;i<pages.length;i++)for(let j=i+1;j<pages.length;j++){
  const a=pages[i],b=pages[j];
  if(!a.indexable||!b.indexable||a.phrases.size===0||b.phrases.size===0)continue;
  const small=Math.min(a.phrases.size,b.phrases.size),large=Math.max(a.phrases.size,b.phrases.size);
  if(small/large<0.75)continue;
  let common=0;
  for(const phrase of a.phrases)if(b.phrases.has(phrase))common++;
  const score=common/(small+large-common);
  if(score>=0.75)similar.push({first:a.url,second:b.url,score:Number(score.toFixed(4))});
}
const result={
  generatedAt:new Date().toISOString(),
  activePublications:[...sites.values()].filter((site,index,array)=>array.findIndex(item=>item.publication.id===site.publication.id)===index).length,
  indexablePages:pages.filter(page=>page.indexable).length,
  issues,
  duplicateTitles,
  duplicateDescriptions,
  similar
};
mkdirSync('dist',{recursive:true});
writeFileSync('dist/seo-audit.json',JSON.stringify({...result,pages:pages.map(({phrases,...page})=>page)},null,2)+'\n');
console.log(JSON.stringify({indexablePages:result.indexablePages,issues:result.issues.length,duplicateTitles:result.duplicateTitles.length,duplicateDescriptions:result.duplicateDescriptions.length,similar:result.similar.length},null,2));
