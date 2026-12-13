window.dataLayer = window.dataLayer || [];
const incoming = new URLSearchParams(location.search);
const source = document.body.dataset.channel || incoming.get('kaynak');
const channel = ['google','instagram','facebook','landingpage'].includes(source) ? source : undefined;
const attributionKeys = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','gclid','gbraid','wbraid','dclid','gad_campaignid','gad_source','fbclid'];
if (channel || attributionKeys.some(key=>incoming.has(key))) {
  for (const link of document.querySelectorAll('a[href^="/"]')) {
    const url = new URL(link.href);
    if (url.origin !== location.origin) continue;
    if (channel) url.searchParams.set('kaynak',channel);
    for (const key of attributionKeys) {
      const value = incoming.get(key);
      if (value && value.length <= 180) url.searchParams.set(key,value);
    }
    link.href = url.href;
  }
}

function measure(event,details,receipt) {
  const {publication,service,region,pageType} = document.body.dataset;
  const params = {publication_id:publication,service_id:service,region_id:region,
    page_type:pageType,campaign_channel:channel,...details};
  window.dataLayer.push({event,...params});
  window.rainixGoogleEvent?.(event,params,receipt);
}
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]');
  if (!link) return;
  const name = link.protocol === 'tel:' ? 'phone_click' : link.dataset.contact;
  if (!['phone_click','whatsapp_click'].includes(name)) return;
  const section = link.closest('.dock,header,footer,main');
  const placement = section?.classList.contains('dock') ? 'bottom_bar' : section?.tagName.toLowerCase();
  measure(name,{contact_placement:placement});
});
if (document.body.dataset.receipt)
  measure('generate_lead',{form_type:location.pathname},document.body.dataset.receipt);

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
      measure('generate_lead',{form_type:new URL(inquiry.action).pathname},data.receipt);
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
