export const guideTools = {
  google: {label:'İlk değerlendirme', title:'İlk değerlendirme'},
  instagram: {label:'Fotoğraf hazırlığı', title:'Fotoğrafla talep hazırlığı'},
  facebook: {label:'Hizmet bilgisini paylaş', title:'Hizmet bilgisini paylaş'},
  landingpage: {label:'Görüşme hazırlığı', title:'Görüşme öncesi notlar'}
};

export function toolIntro(guide, channel) {
  switch (channel) {
    case 'google': return guide.customer?.answer ?? guide.triage;
    case 'instagram': return guide.photo;
    case 'facebook': return guide.handoff;
    default: return guide.customer?.agreement ?? guide.quote;
  }
}

export function fieldTool(site, channel, region, displayPhone, escape) {
  const {publication,service} = site;
  const guide = publication.fieldGuide;
  const customer = guide.customer;
  const whatsapp = 'https://wa.me/' + (site.business.whatsappPhone ?? site.business.phone).replace(/\D/g,'');
  const area = (site.hubDomain === publication.domain ? '' : 'https://' + site.hubDomain) + '/bolgeler/';
  if (channel === 'google') {
    const otherServices = [...new Set((service.requestOptions ?? []).map(option => option.relatedService))]
      .map(id => site.directory?.get(id)).filter(Boolean);
    return `<section class="wrap field-tool"><h2>${escape(guide.title)}</h2>
      ${customer ? `<p>${escape(guide.triage)}</p>` : ''}
      <ul class="case-facts">${guide.checklist.map(item => '<li>' + escape(item) + '</li>').join('')}</ul>
      ${site.locations?.length ? `<a class="text-link" href="${area}#hizmet-kapsami">${escape(service.name)} kapsamında hangi işler var?</a>` : ''}
      ${otherServices.length ? `<div class="related-services"><span>İlgili hizmetler</span>${otherServices.map(item =>
        `<a href="https://${item.domain}/bolgeler/">${escape(item.name)}</a>`).join('')}</div>` : ''}</section>`;
  }
  if (channel === 'instagram') {
    const caption = [region + ' · ' + service.name, ...guide.checklist.map(label => label + ': …')].join('\n');
    return `<section class="wrap field-tool"><h2>${escape(guide.title)}</h2>
      ${customer ? `<figure class="message-example"><figcaption>Örnek mesaj</figcaption><blockquote>${escape(customer.example)}</blockquote></figure>` : ''}
      <a class="button secondary" data-contact="whatsapp_click" href="${whatsapp}?text=${encodeURIComponent(caption)}">Kendi mesajımı WhatsApp’ta hazırla</a>
      <p class="use-note">Varsa fotoğrafı sohbete ekleyebilirsiniz.</p></section>`;
  }
  if (channel === 'facebook') {
    const access = site.region.accessNotes?.[service.accessType];
    const card = [region + ' · ' + (service.brand ?? service.name), guide.title, ...guide.checklist.map(label => '• ' + label),
      'RNX Yardım çağrı merkezi ' + displayPhone, 'https://' + publication.domain + '/'].join('\n');
    return `<section class="wrap field-tool"><h2>Paylaşılacak hizmet kartı</h2>
      <blockquote class="share-note" data-share-card>${escape(card)}</blockquote>
      <div class="actions"><a class="button secondary" href="https://wa.me/?text=${encodeURIComponent(card)}">WhatsApp ile paylaş</a>
      <button class="button primary" type="button" data-copy-card hidden>Kartı kopyala</button></div><p role="status" data-copy-status></p>
      ${access ? `<aside class="access-note"><h3>Buluşma yerini özelden iletirken</h3><p>${escape(access)}</p></aside>` : ''}</section>`;
  }
  return `<section class="wrap field-tool" data-preparation><h2>Görüşme notlarınız</h2>
    <p>${escape(guide.quote)}</p>
    <div class="prep-fields">${guide.checklist.map((item,i)=>{
      const target=guide.mapNotes?.[i];
      if(target==='pickup'||target==='dropoff')return `<div class="prep-location"><strong>${escape(item)}</strong><a class="text-link" data-prep-map="${target}" href="#teklif-${target}">Haritadan seç</a></div>`;
      return `<label>${escape(item)}<input data-note-label="${escape(item)}" maxlength="160" type="text" placeholder="Örn. ${escape(guide.noteExamples[i])}"></label>`;
    }).join('')}</div>
    <button class="button secondary" type="button" data-transfer-notes hidden>Notlarımı teklif formuna ekle</button>
    <p role="status" data-note-status></p></section>`;
}
