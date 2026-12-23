import {transportServices} from './locations.js';
import {transportForm,quoteLocations,serviceLocation,mapPanel,smsDialog} from './transport-form.js';
import {partnerCopy,partnerLink,partnerPage} from './partner-page.js';
import {googleTagHead, measurementScripts, preferenceButton, preferencePanel} from './measurement.js';
import {fieldTool, guideTools, toolIntro} from './field-guide.js';
import {quoteExample} from './quote-examples.js';
import {isIndexable,transportPage} from './pages.js';
import { contactLinks, digits, expand, regionName } from './catalog.js';

import {contactActions, contactBar, escape, icon,portalLogo,mainHost} from './ui.js';
export {escape} from './ui.js';

const quoteEntry = `<a class="quote-entry" href="/teklif-iste/" aria-labelledby="quote-title" aria-describedby="quote-benefits">
  <span id="quote-title">Yardım teklifi iste</span>
  <span class="quote-benefits" id="quote-benefits"><span>${icon('sparkles')}Yapay zekâ desteği</span><span>${icon('card')}Online ödeme</span></span>
  ${icon('arrow')}</a>`;

export function render(site, page = {type:'home', path:'/'}) {
  const { publication:p, service:s, region:r, business:b } = site;
  const transport = transportServices.has(s.id);
  const booking = transport && page.type==='transport';
  const partner = page.type==='partner';
  const motorcycle = s.id.startsWith('motosiklet-');
  const routeLink = transport ? `<a class="route-entry" href="${transportPage.path}">${icon('route')}<span>Fiyat al ve çekici çağır</span>${icon('arrow')}</a>` : '';
  const brandName = s.brand ?? b.name;
  const brand = p.domain.endsWith('.'+mainHost) ? portalLogo : `<a class="brand" href="/">${escape(brandName)}</a>`;
  const o = p.overrides ?? {}, region = regionName(r);
  const t = value => expand(value, s, r);
  const h = value => escape(t(value));
  const serviceTitle = t(o.title ?? s.headline);
  const article = page.article;
  const coverage = page.type === 'coverage';
  const guide = p.fieldGuide;
  const customer = guide?.customer;
  const network = site.locations?.length > 0;
  const sharedPage = network && (article || coverage);
  const hub = site.hubDomain !== p.domain && site.hubDomain ? 'https://' + site.hubDomain : '';
  const areaUrl = hub + '/bolgeler/';
  const cities = [...new Set((site.locations ?? []).map(item => item.city))];
  const coverageLabel = cities.join(' ve ');
  const channel = page.channel;
  const campaign = page.type === 'campaign';
  const campaignCopy = campaign ? s.campaigns[channel] : undefined;
  const locationNote = r.locationNote || 'Mahallenizi ve size ulaşmak için kullanılabilecek sokak veya kavşağı belirtin.';
  const localSection = r.locationNote ? `<section class="local-note wrap"><h2>${escape(region)} için talep bilgileri</h2><p>${escape(locationNote)}</p></section>` : '';
  const isForm = page.type === 'contact' || page.type === 'quote';
  const quote = page.type === 'quote' || campaign;
  const needsSms = transport && (quote || booking || partner);
  const needsMap = isForm || campaign || booking || partner;
  const access = r.accessNotes?.[s.accessType];
  let headline = serviceTitle, description = t(o.description ?? s.description);
  if (partner) {
    const copy=partnerCopy[channel||'site'];
    headline=copy.title;
    description=copy.intro;
  } else if (booking) {
    headline = motorcycle ? 'Motosiklet için çekici çağır' : 'Çekici çağır';
    description = s.name + ' için alış ve bırakış noktalarını seçin. Yol mesafesine göre fiyat alın, taşıma siparişi verin veya geri arama isteyin.';
  } else if (coverage) {
    headline = s.name + ' hizmet bölgeleri';
    description = coverageLabel + ' için ' + s.name.toLocaleLowerCase('tr') + ' talebinizi bölgenize iletin. ' + t(s.guide[0].text);
  } else if (campaign) {
    headline = guide && !campaignCopy?.label ? guideTools[channel].title : (campaignCopy?.title ?? s.name + ' için hizmet seçenekleri');
    if (customer && channel === 'google') headline = customer.question;
    if (customer && channel === 'landingpage') headline = guide.title;
    description = guide ? toolIntro(guide,channel) : (campaignCopy?.intro ?? description);
  } else if (article) {
    headline = t(article.title);
    description = t(article.intro);
  } else if (isForm) {
    headline = quote ? 'Teklif iste' : 'İletişim';
    description = quote ? s.name + ' için işin ayrıntılarını paylaşın. Teklif görüşmesinde kullanılacak bilgileri tek formda iletin.'
      : s.name + ' hakkında soru sormak veya talebinizi görüşmek için arayın, WhatsApp’tan yazın ya da mesaj bırakın.';
    if (guide) description = quote ? guide.quote : guide.contact;
  }
  const meta = sharedPage || partner ? description
    : campaign && guide ? region + ' ' + s.name.toLocaleLowerCase('tr') + ' · ' + guideTools[channel].label + '. ' + description
    : booking && guide ? region + ' · ' + s.name + ' · ' + guide.quote
    : region + ' · ' + description;
  const url = 'https://' + p.domain + page.path;
  const title = page.type === 'home' && guide ? region + ' ' + headline + ' | ' + brandName
    : (isForm || booking || (guide && campaign) ? s.name + ' – ' + headline : headline) + ' | ' + (sharedPage ? '' : partner?'Adana ve Mersin · ':region + ' · ') + brandName;
  const img = o.image ?? s.image, alt = o.imageAlt ?? s.imageAlt;
  const phone = digits(b.phone);
  const contact = contactLinks(site,sharedPage);
  const {tel, whatsapp} = contact;
  const displayPhone = /^90\d{10}$/.test(phone)
    ? phone.replace(/^90(\d{3})(\d{3})(\d{2})(\d{2})$/, '0 ($1) $2 $3 $4')
    : b.phone;
  const actions = contactActions(contact);
  const serviceData = {
    '@context':'https://schema.org', '@type':'Service', '@id':url+'#hizmet', url,
    name:headline, serviceType:s.name, description, image:new URL(img,url).href,
    areaServed:{'@type':'Place',name:region,address:{'@type':'PostalAddress',addressRegion:r.city,addressLocality:r.area && r.area!=='merkez' ? r.area : r.city,addressCountry:'TR'}},
    brand:{'@type':'Brand', name:brandName},
    provider:{'@type':'Organization', name:b.name, telephone:'+' + phone,
      ...(p.domain.endsWith('.'+mainHost)?{'@id':'https://'+mainHost+'/#kurum',url:'https://'+mainHost+'/',logo:'https://'+mainHost+'/rnx-yardim.svg'}:{})}
  };
  const website = {'@context':'https://schema.org','@type':'WebSite', name:brandName, url:'https://' + p.domain + '/', publisher:serviceData.provider};
  const structured = page.type === 'home' ? serviceData : {
    '@context':'https://schema.org', '@type':article ? 'Article' : page.type === 'contact' ? 'ContactPage' : 'WebPage',
    url, name:title, description:meta, inLanguage:'tr', about:s.name, isPartOf:{'@type':'WebSite', name:brandName, url:website.url},
    ...(article ? {headline, image:new URL(img,url).href, author:serviceData.provider} : {})
  };
  const links = (s.articles ?? []).filter(item => item !== article).map(item =>
    `<a class="story-card" href="${hub}/rehber/${item.slug}/"><span class="story-label">${h(item.label)}</span><h3>${h(item.title)}</h3>${article ? '' : '<p>' + h(item.intro) + '</p>'}<span class="story-link">Rehberi oku ${icon('arrow')}</span></a>`).join('');
  const stories = links ? `<section class="stories" id="rehber"><div class="wrap"><div class="section-label"><b></b> Hizmet rehberi</div><h2>${article ? 'İlgili rehberler' : h(s.name) + ' hakkında'}</h2><div class="story-grid">${links}</div></div></section>` : '';
  const breadcrumb = `<div class="crumb"><a href="/">${escape(s.name)}</a><span aria-hidden="true">/</span>${article ? h(article.label) : escape(headline)}</div>`;
  const contactStrip = `<section class="contact-strip"><div class="wrap"><div><span>${escape(region)}</span><h2>İşinizi tarif edin.</h2></div><a class="button" href="/teklif-iste/">Teklif iste ${icon('arrow')}</a><a href="/iletisim/">İletişim</a></div></section>`;
  const side = `<aside class="contact-side"><div class="section-label"><b></b> ${escape(b.name)} çağrı merkezi</div><h2>${escape(displayPhone)}</h2><p>${escape(s.name)} · ${escape(region)}</p><div class="actions">${actions}</div><hr>${guide && isForm ? `<h3>${escape(guide.title)}</h3><p>${escape(quote ? (customer?.agreement ?? guide.home) : guide.triage)}</p>${quote ? '<ul>'+guide.checklist.map(item=>'<li>'+escape(item)+'</li>').join('')+'</ul>' : ''}` : `<h3>${h(s.guideTitle)}</h3><ul>${s.guide.map(g=>'<li>'+h(g.text)+'</li>').join('')}</ul>`}</aside>`;
  const localHeading = `<h1 class="local-heading"><span class="location">${icon('pin')}${escape(region)} · ${escape(s.name)}</span>${escape(headline)}</h1>`;
  const formPage = () => `<div class="wrap inner-head">${breadcrumb}${localHeading}<p>${escape(description)}</p></div>
    ${routeLink ? '<div class="wrap route-shortcut">'+routeLink+'</div>' : ''}
    <section class="wrap inquiry-grid"><div class="contact-column">${side}${!quote && access ? `<div class="access-note"><h3>${escape(region)} için adres tarifi</h3><p>${escape(access)}</p></div>` : ''}
    ${quote && customer ? `<div class="access-note"><h3>Tekliften önce</h3><a class="text-link" href="/google/">${escape(customer.question)} ${icon('arrow')}</a></div>` : ''}</div>${inquiryForm()}</section>`;
  const inquiryForm = () => `<form class="inquiry" id="talep-formu" action="${campaign ? '/teklif-iste/?kaynak=' + channel : page.path}" method="post" data-inquiry>
    <h2>${quote ? 'Teklif talebiniz' : 'Mesaj bırakın'}</h2>
    <!--mail-availability--><fieldset data-mail-fields><legend class="sr-only">Talep bilgileri</legend>
    <div class="field-grid"><label>Adınız<input name="name" required maxlength="90" autocomplete="name"></label>
    <label>${transport && quote?'Cep telefonu':'Telefon'} <small>(zorunlu)</small><input type="tel" name="phone" required maxlength="24" autocomplete="tel" inputmode="tel" placeholder="05xx xxx xx xx" data-private data-hj-suppress data-clarity-mask="true"></label></div>
    <label>E-posta <small>(isteğe bağlı)</small><input type="email" name="email" autocomplete="email" inputmode="email" maxlength="254" placeholder="adiniz@ornek.com" autocapitalize="none" spellcheck="false" data-private data-hj-suppress data-clarity-mask="true"></label>
    ${transport && quote ? quoteLocations() : serviceLocation(region,quote)}
    ${quote ? '<div class="field-grid">'+(s.quoteFields ?? []).map((label,i)=>{
      if(s.id==='cekici' || (s.id==='yol-yardim' && i===1))return '';
      return `<label>${h(label)} <small>(isteğe bağlı)</small><input name="detail${i}" maxlength="160" placeholder="${escape(quoteExample(s.id,i))}"></label>`;
    }).join('')+'</div>' : ''}
    <label>${quote ? 'İhtiyacınızı anlatın' : 'Mesajınız'}<textarea name="message" rows="5" required minlength="10" maxlength="2400" placeholder="${escape(customer ? 'Örneğin: ' + customer.example : quote ? s.guide[0].text : 'Size hangi konuda yardımcı olabiliriz?')}"></textarea></label>
    <div data-attachment>
      <label class="media-pick">${icon('camera')}
        <span><b data-pick-title>Fotoğraf veya video ekle</b><small>İsteğe bağlı · 1 dosya · En fazla 4&nbsp;MB</small></span>${icon('plus')}
        <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" aria-describedby="media-help media-status">
      </label>
      <div class="media-selection"><span id="media-status" role="status" data-private data-hj-suppress data-clarity-mask="true"></span><button type="button" data-remove-file hidden>Kaldır</button></div>
      <p class="use-note" id="media-help">Kişisel bilgi içeren dosya yüklemeyin. Ekibimiz dosyaya 30 gün erişebilir.</p>
    </div>
    <div class="assistant-opt">
      <label class="ai-choice"><input type="checkbox" name="ai" value="2" aria-describedby="ai-info"> <span><b>RNX-Yardım-Agent</b> <span class="ai-recommendation">Önerilir</span><br>Ön değerlendirme almak için açıklamamın ve varsa fotoğrafımın yapay zekâ ile incelenmesine izin veriyorum.</span></label>
      <p id="ai-info" class="use-note">Yanıt hazır olunca SMS gelir. Teknik özeti RNX ve işi kabul eden ekip görebilir. Kişisel bilgi eklemeyin. Video incelenmez.</p>
    </div>
    <div class="extra-picks">
      <label><input type="checkbox" name="urgent" value="1"> Acil destek</label>
      <label><input type="checkbox" name="callback" value="1"> Beni arayın</label>
    </div>
    <details class="extras"><summary>Randevu veya indirim kodu</summary>
      <label>Tercih ettiğiniz gün ve saat <small>(isteğe bağlı)</small><input type="datetime-local" name="appointment" aria-describedby="appointment-hint"></label>
      <p class="use-note" id="appointment-hint">Örn. yarın saat 14.00 (Türkiye saati). Randevunuz ekibimiz teyit ettiğinde kesinleşir.</p>
      <label>Kampanya veya davet kodu <small>(isteğe bağlı)</small><input name="promo" maxlength="24" autocomplete="off" placeholder="Örn. RNX2026"></label>
      <p class="use-note">Kampanya uygunluğu hizmet onayında kontrol edilir.</p>
    </details>
    ${quote?'<div data-estimate hidden><label><span></span><input name="quantity" type="number" min="1" max="1000" value="1" disabled></label><output></output></div>':''}
    <div class="trap" aria-hidden="true"><label>Web sitesi<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p class="use-note">${transport && quote ? 'İlk talebinizde SMS kodu istenir. Seçtiğiniz konumlar, iletişim bilginiz ve mesajınız' : 'İletişim bilginiz, mesajınız ve varsa paylaştığınız adres veya konum'}, talebinizi yanıtlamak üzere ${escape(b.name)} ekibine iletilir.</p>
    <button class="button primary" type="submit">${quote ? 'Teklif talebini gönder' : 'Mesajı gönder'} ${icon('arrow')}</button></fieldset>
    <p class="form-result" role="status" aria-live="polite"></p></form>`;
  const requestOptions = () => s.requestOptions?.length ? `<section id="hizmet-kapsami" class="wrap local-note"><h2>Hangi hizmeti istemeliyim?</h2><div class="coverage-grid">${s.requestOptions.map(option => {
    const related = site.directory?.get(option.relatedService);
    return `<article><h3>${escape(option.title)}</h3><p>${escape(option.text)}</p>${related ? '<a class="text-link" href="https://' + related.domain + '/bolgeler/">' + escape(related.name) + ' için bölgenizi seçin</a>' : ''}</article>`;
  }).join('')}</div></section>` : '';
  const areaPage = () => `<div class="wrap inner-head">${breadcrumb}<h1>${escape(headline)}</h1><p>${escape(description)}</p></div>
    ${requestOptions()}<div class="wrap coverage"${s.requestOptions?.length ? '' : ' id="hizmet-kapsami"'}>${cities.map(city => `<section><h2>${escape(city)}</h2><div class="coverage-grid">${site.locations.filter(item => item.city === city).map(item =>
      `<article><h3><a href="https://${item.domain}/">${escape(item.label)}</a></h3>${item.topic ? '<strong>'+escape(item.topic)+'</strong>' : ''}<p>${escape(item.description)}</p>
      <a class="text-link" href="https://${item.domain}/teklif-iste/">${escape(item.label)} için teklif iste ${icon('arrow')}</a></article>`).join('')}</div></section>`).join('')}</div>`;
  const articleAction = sharedPage ? areaUrl : '/teklif-iste/';
  const articlePage = () => `<div class="wrap inner-head">${breadcrumb}<div class="section-label"><b></b>${h(article.label)}</div><h1>${escape(headline)}</h1><p>${escape(description)}</p></div>
    <div class="wrap reading-grid"><article class="reading">${article.sections.map(section=>`<section><h2>${h(section.heading)}</h2><p>${h(section.text)}</p></section>`).join('')}${article.example ? `<section class="example"><h2>Örnek talep mesajı</h2><blockquote>${h(article.example)}</blockquote><a class="text-link" href="${articleAction}">${sharedPage ? "Bölgenizi seçip talep yazın" : "Kendi talebinizi yazın"} ${icon('arrow')}</a></section>` : ''}</article>
    <aside class="reading-side"><img src="${escape(img)}" alt="${escape(alt)}" width="900" height="474" loading="lazy" decoding="async"><div><span class="section-label">${escape(sharedPage || partner ? coverageLabel : region)}</span><h2>${escape(s.name)}</h2><a class="button primary" href="${articleAction}">${sharedPage ? 'Hizmet bölgenizi seçin' : 'Teklif iste'} ${icon('arrow')}</a></div></aside></div>${sharedPage ? '' : localSection}${stories}`;
  const campaignPage = () => {
    const quoteLink = `<a class="button primary" href="#talep-formu">Teklif iste ${icon('arrow')}</a>`;
    const callLink = `<a class="button primary" data-contact="phone_click" href="${tel}">${icon('phone')} ${escape(displayPhone)}</a>`;
    const waLink = `<a class="button secondary" data-contact="whatsapp_click" href="${escape(whatsapp)}">${icon('chat')} WhatsApp’tan yaz</a>`;
    const ctas = channel === 'google' ? callLink + quoteLink : channel === 'instagram' ? waLink + quoteLink : quoteLink + callLink;
    if (guide) return `<section class="campaign-hero campaign-${channel}"><div class="wrap campaign-grid"><div class="campaign-copy">${localHeading}
      <p class="intro">${escape(description)}</p><div class="actions">${ctas}</div>${routeLink}</div><img src="${escape(img)}" alt="${escape(alt)}" width="1200" height="800" loading="eager" fetchpriority="high" decoding="async"></div></section>
      ${fieldTool(site,channel,region,displayPhone,escape)}<div class="wrap campaign-form">${inquiryForm()}</div>`;
    const example = s.articles?.[0]?.example;
    const next = channel === 'instagram' && example
      ? `<div class="campaign-example"><h2>Mesajı nasıl yazabilirim?</h2><blockquote>${h(example)}</blockquote>${waLink}</div>`
      : `<div class="campaign-example"><h2>${h(s.guideTitle)}</h2><ul>${s.guide.map(g=>'<li>'+h(g.text)+'</li>').join('')}</ul>${waLink}</div>`;
    return `<section class="campaign-hero campaign-${channel}"><div class="wrap campaign-grid"><div class="campaign-copy"><p class="location">${icon('pin')}${escape(region)} · ${escape(brandName)}</p><h1>${escape(headline)}</h1><p class="intro">${escape(description)}</p><div class="actions">${ctas}</div>${routeLink}</div><img src="${escape(img)}" alt="${escape(alt)}" width="1200" height="800" loading="eager" fetchpriority="high" decoding="async"></div></section>
      <section class="wrap campaign-details"><div><h2>${escape(region)} için iletişim</h2><p>${escape(locationNote)}</p>${channel !== 'landingpage' ? '<p>'+h(o.description ?? s.description)+'</p>' : ''}<a class="text-link" href="/iletisim/?kaynak=${channel}">İletişim seçenekleri ${icon('arrow')}</a></div>${next}</section><div class="wrap campaign-form">${inquiryForm()}</div>${requestOptions()}${stories}`;
  };
  const localHome = () => `<section class="wrap local-note service-profile"><div class="field-case"><div class="section-label"><b></b>${escape(region)} · ${escape(s.name)}</div>
    <h2>${escape(guide.title)}</h2><p>${escape(guide.home)}</p>
    ${guide.localTip ? `<p class="local-tip">${escape(guide.localTip)}</p>` : ''}
    ${customer ? `<a class="text-link" href="/google/">${escape(customer.question)} ${icon('arrow')}</a>` : ''}</div>
    <aside class="service-location"><h3>${escape(region)} için hizmet talebi</h3><p>${escape(guide.contact)}</p>
    <ul class="local-checklist">${guide.checklist.map(item=>'<li>'+escape(item)+'</li>').join('')}</ul>
    <a class="text-link" href="https://www.openstreetmap.org/search?query=${encodeURIComponent([r.area === 'merkez' ? '' : r.area,r.city,'Türkiye'].filter(Boolean).join(', '))}">Bölgeyi haritada aç ${icon('arrow')}</a></aside></section>
    <section class="wrap local-note"><h2>Talebinizi nasıl iletmek istersiniz?</h2><div class="resource-list">${Object.entries(guideTools).filter(([id])=>!customer || id!=='google').map(([id,tool])=>`<a href="/${id}/">${escape(s.campaigns?.[id]?.label ?? tool.label)} ${icon('arrow')}</a>`).join('')}</div></section>
    ${p.serviceHub ? `<section class="wrap local-note"><h2>Diğer hizmet bölgeleri</h2><a class="text-link" href="${areaUrl}">${escape(coverageLabel)} için bölgenizi seçin</a></section>` : ''}
    <details class="wrap local-note service-directory"><summary>${escape(region)} için diğer RNX Yardım hizmetleri</summary>
    <div class="resource-list">${site.regionalServices.filter(item=>item.id!==s.id).map(item=>`<a href="https://${item.domain}/">${escape(item.name)}</a>`).join('')}</div></details>
    <section class="wrap local-note" id="rehber"><h2>${escape(s.name)} rehberleri</h2><div class="resource-list">${(s.articles ?? []).map(item=>`<a href="${hub}/rehber/${item.slug}/">${h(item.title)} ${icon('arrow')}</a>`).join('')}</div></section>`;
  const schemaScript = data => '<script type="application/ld+json">' + JSON.stringify(data).replace(/</g,'\\u003c') + '</script>';
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8">${googleTagHead}<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${isIndexable(site,page) ? '' : '<meta name="robots" content="noindex,follow">'}<title>${escape(title)}</title><meta name="description" content="${escape(meta)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="${article ? 'article' : 'website'}"><meta property="og:locale" content="tr_TR"><meta property="og:site_name" content="${escape(brandName)}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(meta)}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${escape(new URL(img,url).href)}"><meta property="og:image:alt" content="${escape(alt)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(meta)}"><meta name="twitter:image" content="${escape(new URL(img,url).href)}">
<link rel="icon" href="/mark.svg" type="image/svg+xml"><link rel="stylesheet" href="/site.css?quote=1">
<link rel="preload" href="/fonts/DMSans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/BarlowCondensed-Bold.woff2" as="font" type="font/woff2" crossorigin>
${needsSms ? '<script defer src="/rota/sms.js"></script>' : ''}${needsMap ? '<link rel="stylesheet" href="/rota/transport.css"><script defer src="/rota/transport-ui.js"></script>' : ''}${partner ? '<link rel="stylesheet" href="/rota/partner.css"><script defer src="/rota/partner.js"></script>' : ''}
${schemaScript(structured)}${page.type === 'home' ? schemaScript(website) : ''}${measurementScripts}</head>
<body style="--accent:${s.color}" data-page-type="${page.type}" data-publication="${p.id}" data-service="${s.id}" data-region="${r.id}" data-channel="${channel ?? ''}">
<a class="skip" href="#icerik">İçeriğe geç</a>
${preferencePanel}
<header><div class="wrap top"><div class="masthead">${brand}${page.type!=='home'?'<a class="service-home" href="/">Hizmet ana sayfası</a>':''}</div>
${booking || partner ? '' : `<nav aria-label="Ana menü">${network ? '<a href="'+areaUrl+'">Bölgeler</a>' : ''}<a href="/#rehber">Hizmet rehberi</a><a href="${sharedPage ? tel : '/iletisim/'}" ${page.type==='contact'?'aria-current="page"':''}>${sharedPage ? 'Çağrı merkezi' : 'İletişim'}</a><a class="nav-quote" href="${sharedPage ? areaUrl : '/teklif-iste/'}" ${page.type==='quote'?'aria-current="page"':''}>Teklif iste ${icon('arrow')}</a></nav>`}
<a class="head-phone" data-contact="phone_click" href="${tel}">${icon('phone')}${escape(displayPhone)}</a></div></header>
<main id="icerik">${partner ? partnerPage(channel) : booking ? transportForm(region,headline,motorcycle,guide) : coverage ? areaPage() : campaign ? campaignPage() : isForm ? formPage() : article ? articlePage() : `<section class="hero"><div class="hero-grid wrap"><div class="hero-copy">
<h1><span class="location">${icon('pin')}${escape(region)}</span> <span class="headline">${escape(headline)}</span></h1>
<p class="intro">${escape(description)}</p>${transport ? routeLink : quoteEntry}<div class="actions">${actions}</div>
${transport ? partnerLink(site) : ''}</div>
<div class="visual"><img class="hero-photo" src="${escape(img)}" alt="${escape(alt)}" width="1200" height="827" loading="eager" fetchpriority="high" decoding="async"></div></div></section>
${guide ? localHome() : `${network && p.serviceHub ? `<section class="wrap local-note"><h2>Hangi bölgede hizmet gerekiyor?</h2><p>${escape(coverageLabel)} için ilçenizi seçerek ${escape(s.name.toLocaleLowerCase('tr'))} talebinizi iletebilirsiniz.</p><a class="text-link" href="${areaUrl}">Hizmet bölgelerini gör ${icon('arrow')}</a></section>` : localSection}${requestOptions()}${stories}<section class="guide wrap" id="hizmet"><div class="section-label"><b></b> Talep bilgileri</div><h2>${h(s.guideTitle)}</h2>
<div class="cards">${s.guide.map((g,i)=>`<article><span class="card-symbol">${icon(['pin','message','chat'][i%3])}</span><h3>${h(g.title)}</h3><p>${h(g.text)}</p></article>`).join('')}</div></section>
<section class="faq" id="sorular"><div class="wrap faq-grid"><h2>Sık sorulanlar</h2><div>${s.faq.map(f=>`<details><summary>${h(f.question)}${icon('plus')}</summary><p>${h(f.answer)}</p></details>`).join('')}</div></div></section>`}
${contactStrip}`}</main>${page.type==='home'?'<section class="wrap feedback-list" hidden></section>':''}
<div class="wrap account-links"><a href="https://rnxyardim.com/taleplerim/">Taleplerim ${icon('arrow')}</a><a href="https://rnxyardim.com/is-ortagi/">İş ortağı paneli ${icon('arrow')}</a></div>
<footer><div class="wrap foot">${brand}<span>${escape(sharedPage || partner ? coverageLabel : region)} · ${escape(s.name)}<br>Hizmet taleplerinizi ${escape(b.name)} alır.${network ? ' <a href="'+areaUrl+'">Tüm bölgeler</a>' : ''}</span><a href="${tel}" data-contact="phone_click">${icon('phone')}${escape(displayPhone)}</a>${preferenceButton}</div></footer>
${contactBar(contact)}
${needsMap ? mapPanel : ''}${needsSms ? smsDialog : ''}
</body></html>`;
}
