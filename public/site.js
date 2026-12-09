window.dataLayer = window.dataLayer || [];
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-contact]');
  if (!link) return;
  const {publication, service, region} = document.body.dataset;
  window.dataLayer.push({ event: link.dataset.contact, publication_id: publication, service_id: service, region_id: region });
});
const buttons = document.getElementById('hero-actions');
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle('show-dock', !entry.isIntersecting && entry.boundingClientRect.bottom < 0);
  }).observe(buttons);
} else {
  document.body.classList.add('show-dock');
}
