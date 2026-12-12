window.dataLayer = window.dataLayer || [];
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-contact]');
  if (!link) return;
  const {publication, service, region} = document.body.dataset;
  window.dataLayer.push({ event: link.dataset.contact, campaign_channel: channel || undefined, publication_id: publication, service_id: service, region_id: region });
});
const buttons = document.getElementById('hero-actions');
if (buttons && 'IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle('show-dock', !entry.isIntersecting && entry.boundingClientRect.bottom < 0);
  }).observe(buttons);
} else {
  document.body.classList.add('show-dock');
}

const incoming = new URLSearchParams(location.search);
const channel = document.body.dataset.channel || incoming.get('kaynak');
if (['google','instagram','facebook','landingpage'].includes(channel)) {
  for (const link of document.querySelectorAll('a[href^="/"]')) {
    const url = new URL(link.href);
    if (url.origin !== location.origin) continue;
    url.searchParams.set('kaynak',channel);
    for (const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','gclid','gbraid','wbraid','fbclid']) {
      if (incoming.has(key)) url.searchParams.set(key,incoming.get(key));
    }
    link.href = url.href;
  }
}

const inquiry = document.querySelector('[data-inquiry]');
if (inquiry) inquiry.addEventListener('submit', async event => {
  event.preventDefault();
  const button = inquiry.querySelector('button[type=submit]');
  if (button.disabled) return;
  const result = inquiry.querySelector('.form-result');
  const body = new URLSearchParams(new FormData(inquiry));
  button.disabled = true;
  result.textContent = 'Gönderiliyor…';
  try {
    const response = await fetch(inquiry.action, {method:'POST',headers:{Accept:'application/json'},body});
    const data = await response.json();
    result.textContent = data.message;
    if (response.ok && data.ok) {
      inquiry.reset();
      window.dataLayer.push({event:'generate_lead',campaign_channel:channel || undefined,publication_id:document.body.dataset.publication,
        service_id:document.body.dataset.service,region_id:document.body.dataset.region,form_type:new URL(inquiry.action).pathname});
    }
  } catch {
    result.textContent = 'Gönderim onayı alınamadı. Mesajınız formda duruyor; tekrar deneyebilirsiniz.';
  } finally { button.disabled = false; }
});

const copyCard = document.querySelector('[data-copy-card]');
if (copyCard && navigator.clipboard?.writeText) {
  copyCard.hidden = false;
  copyCard.addEventListener('click',async () => {
    const status = document.querySelector('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(document.querySelector('[data-share-card]').textContent);
      status.textContent = 'Hizmet kartı kopyalandı.';
    } catch {
      status.textContent = 'Kartın metnini seçerek kopyalayabilirsiniz.';
    }
  });
}
const transfer = document.querySelector('[data-transfer-notes]');
if (transfer && inquiry) {
  const message = inquiry.elements.namedItem('message');
  if (!message.matches(':disabled')) {
    transfer.hidden = false;
    transfer.addEventListener('click',() => {
      const status = document.querySelector('[data-note-status]');
      const lines = [...document.querySelectorAll('[data-note-label]')]
        .filter(field => field.value.trim())
        .map(field => field.dataset.noteLabel + ' — ' + field.value.trim());
      const addition = lines.filter(line => !message.value.split('\n').includes(line)).join('\n');
      if (!lines.length) { status.textContent = 'Aktarmak için en az bir not yazın.'; return; }
      const draft = [message.value,addition].filter(Boolean).join('\n');
      if (draft.length > message.maxLength) { status.textContent = 'Formdaki metni kısaltıp yeniden deneyin.'; return; }
      message.value = draft;
      status.textContent = 'Notlarınız teklif formunda. Göndermeden önce düzenleyebilirsiniz.';
      message.focus();
    });
  }
}
