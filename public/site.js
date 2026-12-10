window.dataLayer = window.dataLayer || [];
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-contact]');
  if (!link) return;
  const {publication, service, region} = document.body.dataset;
  window.dataLayer.push({ event: link.dataset.contact, publication_id: publication, service_id: service, region_id: region });
});
const buttons = document.getElementById('hero-actions');
if (buttons && 'IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle('show-dock', !entry.isIntersecting && entry.boundingClientRect.bottom < 0);
  }).observe(buttons);
} else {
  document.body.classList.add('show-dock');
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
      window.dataLayer.push({event:'generate_lead',publication_id:document.body.dataset.publication,
        service_id:document.body.dataset.service,region_id:document.body.dataset.region,form_type:location.pathname});
    }
  } catch {
    result.textContent = 'Gönderim onayı alınamadı. Mesajınız formda duruyor; tekrar deneyebilirsiniz.';
  } finally { button.disabled = false; }
});
