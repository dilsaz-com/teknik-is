import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const catalogDir = new URL('../catalog/', import.meta.url);
const hostname = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const filled = value => typeof value === 'string' && value.trim().length > 0;
export const digits = phone => phone.replace(/\D/g, '');
export const regionName = region => [region.city, region.area].filter(Boolean).join(' ');
export const expand = (template, service, region) => template.replace(/\{(region|service)\}/g, (_, key) =>
  key === 'region' ? regionName(region) : service.name);

export function readCatalog() {
  return Object.fromEntries(['business', 'services', 'regions', 'publications'].map(name => {
    try {
      return [name, JSON.parse(readFileSync(new URL(name + '.json', catalogDir), 'utf8'))];
    } catch (error) {
      throw new Error(name + '.json okunamadı: ' + error.message);
    }
  }));
}

export function validateCatalog(catalog) {
  const errors = [];
  const fail = (where, message) => errors.push(where + ': ' + message);
  const required = (obj, keys, where) => {
    for (const key of keys) if (!filled(obj[key])) fail(where, key + ' boş olamaz');
  };
  const checkImage = (path, where) => {
    if (!/^\/images\/[\w-]+\.(webp|png|jpg|jpeg)$/.test(path) || !existsSync(publicDir + path))
      fail(where, 'geçersiz veya bulunamayan görsel: ' + path);
  };
  const checkTemplate = (value, where, requireContext = false) => {
    if (!filled(value)) return;
    if (/[{}]/.test(value.replace(/\{(region|service)\}/g, ''))) fail(where, 'bilinmeyen şablon alanı');
    if (requireContext && !['{region}', '{service}'].every(key => value.includes(key)))
      fail(where, 'WhatsApp şablonu {region} ve {service} içermeli');
  };
  const index = (key) => {
    const map = new Map();
    if (!Array.isArray(catalog[key])) { fail(key, 'liste bekleniyor'); return map; }
    for (const [i, item] of catalog[key].entries()) {
      if (!item || typeof item.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id)) { fail(key + '[' + i + ']', 'geçersiz kimlik'); continue; }
      if (map.has(item.id)) fail(key, 'yinelenen kimlik: ' + item.id);
      map.set(item.id, item);
    }
    return map;
  };
  const business = catalog.business ?? {};
  required(business, ['name', 'phone'], 'business');
  for (const field of ['phone', 'whatsappPhone']) {
    const number = business[field];
    if (field === 'whatsappPhone' && number === undefined) continue;
    if (!filled(number) || !/^\+[1-9][\d ]+$/.test(number) || !/^\d{7,15}$/.test(digits(number)))
      fail('business.' + field, 'ülke kodlu telefon bekleniyor (+90 …)');
  }
  const services = index('services'), regions = index('regions'), publications = index('publications');
  for (const s of services.values()) {
    required(s, ['name','headline','description','image','imageAlt','color','guideTitle','whatsapp'], s.id);
    if (s.brand !== undefined && !filled(s.brand)) fail(s.id, 'brand dolu metin olmalı');
    if (s.campaigns !== undefined) {
      for (const channel of ['google','instagram','facebook']) required(s.campaigns[channel] ?? {}, ['title','intro'], s.id + '.' + channel);
    }
    if (s.requestOptions !== undefined) {
      if (!Array.isArray(s.requestOptions)) fail(s.id, 'requestOptions liste olmalı');
      else for (const option of s.requestOptions) {
        required(option ?? {}, ['title','text'], s.id + '.requestOptions');
        if (option?.relatedService && !services.has(option.relatedService)) fail(s.id, 'ilgili hizmet bulunamadı');
      }
    }
    checkImage(s.image, s.id);
    if (!/^#[0-9a-f]{6}$/i.test(s.color)) fail(s.id, 'renk #RRGGBB biçiminde olmalı');
    checkTemplate(s.whatsapp, s.id, true);
    for (const key of ['headline','description','guideTitle']) checkTemplate(s[key], s.id);
    const slugs = new Set();
    if (s.articles !== undefined && !Array.isArray(s.articles)) fail(s.id, 'articles liste olmalı');
    for (const article of Array.isArray(s.articles) ? s.articles : []) {
      required(article ?? {}, ['slug','title','label','intro'], s.id + '.articles');
      if (!article || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug) || slugs.has(article.slug))
        fail(s.id, 'geçersiz veya yinelenen rehber adresi');
      slugs.add(article?.slug);
      if (article?.example !== undefined && !filled(article.example)) fail(s.id, 'örnek mesaj metin olmalı');
      if (!Array.isArray(article?.sections) || !article.sections.length) fail(s.id, 'rehber içeriği eksik');
      else for (const section of article.sections) required(section ?? {}, ['heading','text'], s.id + '.' + article.slug);
    }
    if (s.quoteFields !== undefined && (!Array.isArray(s.quoteFields) || s.quoteFields.length > 5 || !s.quoteFields.every(filled)))
      fail(s.id, 'quoteFields en fazla beş alan başlığı içermeli');
    for (const [list, keys] of [['guide',['title','text']],['faq',['question','answer']]]) {
      if (!Array.isArray(s[list]) || !s[list].length) fail(s.id, list + ' en az bir kayıt içermeli');
      else s[list].forEach((row, i) => {
        required(row ?? {}, keys, s.id + '.' + list + '[' + i + ']');
        keys.forEach(k => checkTemplate(row?.[k], s.id));
      });
    }
  }
  for (const r of regions.values()) {
    required(r, ['city'], r.id);
    if (r.area != null && !filled(r.area)) fail(r.id, 'area dolu metin olmalı veya atlanmalı');
  }
  const domains = new Map();
  const hubs = new Set();
  for (const p of publications.values()) {
    if (p.serviceHub && p.status === 'active') {
      if (hubs.has(p.service)) fail(p.id, 'hizmet için birden fazla ana yayın');
      hubs.add(p.service);
    }
    if (!services.has(p.service)) fail(p.id, 'hizmet bulunamadı: ' + p.service);
    if (!regions.has(p.region)) fail(p.id, 'bölge bulunamadı: ' + p.region);
    if (!['active','draft'].includes(p.status)) fail(p.id, 'durum active veya draft olmalı');
    if (p.aliases !== undefined && !Array.isArray(p.aliases)) fail(p.id, 'aliases liste olmalı');
    for (const domain of [p.domain, ...(Array.isArray(p.aliases) ? p.aliases : [])]) {
      if (typeof domain !== 'string' || !hostname.test(domain)) fail(p.id, 'küçük harfli tam alan adı bekleniyor: ' + domain);
      if (domains.has(domain)) fail(p.id, 'alan adı çakışması: ' + domain + ' (' + domains.get(domain) + ')');
      domains.set(domain, p.id);
    }
    if (p.fieldGuide !== undefined) {
      const guide = p.fieldGuide ?? {};
      required(guide,['title','home','triage','photo','handoff','contact','quote'],p.id + '.fieldGuide');
      if (guide.localTip !== undefined && !filled(guide.localTip)) fail(p.id,'yerel hizmet notu boş olamaz');
      if (guide.customer !== undefined) required(guide.customer ?? {}, ['question','answer','example','agreement'],p.id + '.fieldGuide.customer');
      if (!Array.isArray(guide.checklist) || guide.checklist.length !== 3 || !guide.checklist.every(filled))
        fail(p.id,'hazırlık listesinde üç ayrı bilgi olmalı');
      if (!Array.isArray(guide.noteExamples) || guide.noteExamples.length !== 3 ||
          guide.noteExamples.some((example,i)=>['pickup','dropoff'].includes(guide.mapNotes?.[i]) ? example!==null : !filled(example)))
        fail(p.id,'her hazırlık notu için bir örnek, harita alanı için null olmalı');
    }
    if (p.overrides !== undefined && (p.overrides === null || typeof p.overrides !== 'object' || Array.isArray(p.overrides)))
      fail(p.id, 'overrides nesne olmalı');
    for (const [key, value] of Object.entries(p.overrides ?? {})) {
      if (!['title','description','image','imageAlt','whatsapp'].includes(key)) fail(p.id, 'bilinmeyen yayın ayarı: ' + key);
      if (!filled(value)) fail(p.id, key + ' boş olamaz');
      if (key === 'image') checkImage(value, p.id);
      else checkTemplate(value, p.id, key === 'whatsapp');
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  return catalog;
}

export function buildSites(raw, previewId) {
  const c = validateCatalog(raw);
  const sites = new Map();
  const active = c.publications.filter(p => p.status === 'active');
  const hubs = new Map(active.filter(p => p.serviceHub).map(p => [p.service, p.domain]));
  const directory = new Map(c.services.filter(s => hubs.has(s.id)).map(s => [s.id, {name:s.name, domain:hubs.get(s.id)}]));
  const coverage = new Map();
  const regionalServices = new Map();
  for (const p of active) {
    if (!hubs.has(p.service)) continue;
    const service = c.services.find(s => s.id === p.service);
    const region = c.regions.find(r => r.id === p.region);
    const inRegion = regionalServices.get(p.region) ?? [];
    inRegion.push({id:service.id,name:service.name,domain:p.domain});
    regionalServices.set(p.region,inRegion);
    const locations = coverage.get(p.service) ?? [];
    locations.push({domain:p.domain, city:region.city, label:regionName(region), topic:p.fieldGuide?.title,
      description:expand(p.fieldGuide?.home ?? p.overrides?.description ?? service.description, service, region)});
    coverage.set(p.service, locations);
  }
  for (const p of c.publications) {
    if (previewId ? p.id !== previewId : p.status !== 'active') continue;
    const service = c.services.find(s => s.id === p.service);
    const region = c.regions.find(r => r.id === p.region);
    const site = { publication: p, service, region, business: c.business,
      directory, regionalServices:regionalServices.get(p.region) ?? [], hubDomain:hubs.get(p.service) ?? p.domain, locations:coverage.get(p.service) ?? [] };
    for (const host of [p.domain, ...(p.aliases ?? [])]) sites.set(host, site);
  }
  return sites;
}

export function contactLinks(site, sharedPage = false) {
  const {publication, service, region, business} = site;
  const message = sharedPage ? 'Merhaba, ' + service.name + ' için bilgi almak istiyorum. Bulunduğum bölge: …'
    : expand(publication.overrides?.whatsapp ?? service.whatsapp,service,region);
  return {tel:'tel:+' + digits(business.phone),
    whatsapp:'https://wa.me/' + digits(business.whatsappPhone ?? business.phone) + '?text=' + encodeURIComponent(message)};
}

export function leadContext(site) {
  return {id:site.publication.id, domain:site.publication.domain, serviceId:site.service.id, regionId:site.region.id, contact:contactLinks(site), serviceName:site.service.name,
    regionName:regionName(site.region), quoteFields:(site.service.quoteFields ?? []).map(label=>expand(label,site.service,site.region))};
}
