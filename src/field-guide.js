export const guideTools = {
  google: {label:'İlk değerlendirme', title:'İlk değerlendirme', field:'triage'},
  instagram: {label:'Fotoğraf hazırlığı', title:'Fotoğrafla talep hazırlığı', field:'photo'},
  facebook: {label:'Hizmet bilgisini paylaş', title:'Hizmet ve buluşma bilgisini paylaş', field:'handoff'},
  landingpage: {label:'Görüşme hazırlığı', title:'Görüşme öncesi notlar'}
};

export function toolIntro(guide, channel) {
  const field = guideTools[channel].field;
  if (field) return guide[field];
  return 'Görüşme için kısa bir not hazırlayın. Ele alınacak konular arasında ' +
    guide.checklist.map(item => item.toLocaleLowerCase('tr')).join(', ') + ' var.';
}

export function fieldTool(site, channel, region, displayPhone, escape) {
  const {publication,service} = site;
  const guide = publication.fieldGuide;
  const destination = 'https://' + publication.domain + '/';
  const tel = 'tel:' + site.business.phone.replace(/\s/g,'');
  const whatsapp = 'https://wa.me/' + (site.business.whatsappPhone ?? site.business.phone).replace(/\D/g,'');
  if (channel === 'google') {
    return `<section class="wrap field-tool"><h2>Hangi taleple ilerlemeli?</h2>
      <p>${escape(guide.title)} için son gözleminiz ile ihtiyacınız olan işi ayrı aktarabilirsiniz.</p>
      <div class="choice-list">${(service.requestOptions ?? []).map(option => {
        const related = site.directory.get(option.relatedService);
        return `<details><summary>${escape(option.title)}</summary><p>${escape(option.text)}</p>${related
          ? `<a class="text-link" href="https://${related.domain}/bolgeler/">${escape(related.name)} bölgeleri</a>`
          : '<a class="text-link" href="#talep-formu">Bu konuda talep bırak</a>'}</details>`;
      }).join('')}</div><a class="text-link" href="${tel}">${escape(displayPhone)} ile durumu görüş</a></section>`;
  }
  if (channel === 'instagram') {
    const caption = `${region} · ${service.name}\n${guide.title}\nGörüntünün çekildiği yer: …\nFotoğrafta dikkat edilecek nokta: …`;
    return `<section class="wrap field-tool"><h2>Görüntünün yanına ne yazmalı?</h2>
      <p>Yakın çekimde yerin anlaşılması güç olabilir. Fotoğrafın hangi noktayı gösterdiğini kısa bir notla belirtin.</p>
      <blockquote class="share-note">${escape(caption)}</blockquote>
      <a class="button secondary" data-contact="whatsapp_click" href="${whatsapp}?text=${encodeURIComponent(caption)}">Fotoğraf notunu WhatsApp’ta aç</a>
      <p class="use-note">Görseli açılan sohbete kendiniz eklersiniz. Güvenli bir noktadan görüntü alınamıyorsa yazılı tarif yeterli.</p></section>`;
  }
  if (channel === 'facebook') {
    const card = `${region} · ${service.brand ?? service.name}\n${service.name}\n${guide.handoff}\nRainix çağrı merkezi ${displayPhone}\n${destination}`;
    return `<section class="wrap field-tool"><h2>İletebileceğiniz hizmet kartı</h2>
      <p>Bu kartı işi yerinde karşılayacak kişiye iletebilirsiniz. Özel adresi ve kişisel numaraları birebir görüşmede paylaşın.</p>
      <blockquote class="share-note" data-share-card>${escape(card)}</blockquote>
      <div class="actions"><a class="button secondary" href="https://wa.me/?text=${encodeURIComponent(card)}">Kartı WhatsApp ile paylaş</a>
      <button class="button primary" type="button" data-copy-card hidden>Kartı kopyala</button></div><p role="status" data-copy-status></p></section>`;
  }
  return `<section class="wrap field-tool" data-preparation><h2>${escape(guide.title)} için hazırlık</h2>
    <p>Elinizde olan bilgileri not edin. Emin olmadığınız alanları boş bırakabilirsiniz.</p>
    <div class="prep-fields">${guide.checklist.map(item=>`<label>${escape(item)}<input data-note-label="${escape(item)}" maxlength="160" type="text"></label>`).join('')}</div>
    <button class="button secondary" type="button" data-transfer-notes hidden>Notlarımı teklif formuna ekle</button>
    <p role="status" data-note-status></p></section>`;
}
