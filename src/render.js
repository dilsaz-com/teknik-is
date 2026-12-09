import { digits, expand, regionName } from './catalog.js';

const chars = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
export const escape = value => String(value).replace(/[&<>"']/g, c => chars[c]);
const paths = {
  phone: '<path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-4.6-2-1.8 2a13.2 13.2 0 0 1-7.6-7.6l2-1.8L7 3Z"/>',
  chat: '<path d="M20.6 11.6a8.7 8.7 0 0 1-12.8 7.7L3 20.7l1.4-4.6a8.7 8.7 0 1 1 16.2-4.5Z"/><path d="M9 7.2c-.8.2-1 1.2-.6 2.5 1 3 3.3 5.2 6 5.4.9 0 1.4-.5 1.7-1.6l-2-1.1-.9.9c-1.4-.6-2.6-1.8-3.2-3.1l.8-.9-1-2.1Z" fill="currentColor" stroke-width=".6"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  message: '<path d="M4 5h16v12H9l-5 4V5Z"/><path d="M8 9h8M8 13h5"/>'
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const brand = name => '<a class="brand" href="/" aria-label="' + escape(name) + ' ana sayfa"><span class="brand-icon" aria-hidden="true"></span><span>' + escape(name) + '</span></a>';

export function render(site) {
  const { publication:p, service:s, region:r, business:b } = site;
  const o = p.overrides ?? {}, region = regionName(r);
  const t = value => expand(value, s, r);
  const h = value => escape(t(value));
  const headline = t(o.title ?? s.headline);
  const description = t(o.description ?? s.description);
  const meta = region + ' · ' + description;
  const url = 'https://' + p.domain + '/';
  const title = headline + ' | ' + region + ' · ' + b.name;
  const img = o.image ?? s.image, alt = o.imageAlt ?? s.imageAlt;
  const phone = digits(b.phone), tel = 'tel:+' + phone;
  const whatsapp = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(t(o.whatsapp ?? s.whatsapp));
  const actions = '<a class="button primary" data-contact="phone_click" href="' + tel + '">' + icon('phone') + 'Hemen ara</a><a class="button secondary" data-contact="whatsapp_click" href="' + escape(whatsapp) + '">' + icon('chat') + 'WhatsApp’tan yaz</a>';
  const structured = {
    '@context':'https://schema.org', '@type':'Service', '@id':url+'#hizmet', url,
    name:headline, serviceType:s.name, description, image:new URL(img,url).href,
    areaServed:{'@type':'Place',name:region,address:{'@type':'PostalAddress',addressLocality:r.city}},
    provider:{'@type':'Organization', name:b.name, telephone:'+' + phone}
  };
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(meta)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:locale" content="tr_TR"><meta property="og:site_name" content="${escape(b.name)}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(meta)}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${escape(new URL(img,url).href)}"><meta property="og:image:alt" content="${escape(alt)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(meta)}"><meta name="twitter:image" content="${escape(new URL(img,url).href)}">
<link rel="icon" href="/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="/site.css"><noscript><style>.dock{display:block}</style></noscript>
<link rel="preload" href="/fonts/BarlowCondensed-Bold.woff2" as="font" type="font/woff2" crossorigin>
<script type="application/ld+json">${JSON.stringify(structured).replace(/</g,'\\u003c')}</script><script defer src="/site.js"></script></head>
<body style="--accent:${s.color}" data-publication="${p.id}" data-service="${s.id}" data-region="${r.id}">
<a class="skip" href="#icerik">İçeriğe geç</a>
<header><div class="wrap top">${brand(b.name)}<nav aria-label="Sayfa menüsü"><a href="#hizmet">Hizmet hakkında</a><a href="#sorular">Sık sorulanlar</a></nav><a class="head-phone" data-contact="phone_click" href="${tel}">${icon('phone')}${escape(b.phone)}</a></div></header>
<main id="icerik"><section class="hero"><div class="hero-grid wrap"><div class="hero-copy">
<h1><span class="location">${icon('pin')}${escape(region)}</span> <span class="headline">${escape(headline)}</span></h1>
<p class="intro">${escape(description)}</p><div class="actions" id="hero-actions">${actions}</div>
<a class="jump" href="#hizmet"><span>↓</span> Hizmet hakkında</a></div>
<div class="visual"><img class="hero-photo" src="${escape(img)}" alt="${escape(alt)}" fetchpriority="high"><div class="visual-foot" aria-hidden="true"><i></i><i></i><i></i></div></div></div></section>
<section class="guide wrap" id="hizmet"><div class="section-label"><b></b> Talep bilgileri</div><h2>${h(s.guideTitle)}</h2>
<div class="cards">${s.guide.map((g,i)=>`<article><span class="card-symbol">${icon(['pin','message','chat'][i%3])}</span><h3>${h(g.title)}</h3><p>${h(g.text)}</p></article>`).join('')}</div></section>
<section class="faq" id="sorular"><div class="wrap faq-grid"><h2>Sık sorulanlar</h2><div>${s.faq.map(f=>`<details><summary>${h(f.question)}${icon('plus')}</summary><p>${h(f.answer)}</p></details>`).join('')}</div></div></section>
</main><footer><div class="wrap foot">${brand(b.name)}<span>${escape(region)} · ${escape(s.name)}</span><a href="${tel}" data-contact="phone_click">${icon('phone')}${escape(b.phone)}</a></div></footer>
<aside class="dock" aria-label="Hızlı iletişim"><div class="wrap dock-inner"><span>${escape(s.name)} <small>${escape(region)}</small></span><div class="actions">${actions}</div></div></aside>
</body></html>`;
}
