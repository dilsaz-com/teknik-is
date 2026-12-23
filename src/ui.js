const chars = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
export const escape = value => String(value).replace(/[&<>"']/g, c => chars[c]);
const paths = {
  camera: '<path d="M3 7h3l2-3h8l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
  phone: '<path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-4.6-2-1.8 2a13.2 13.2 0 0 1-7.6-7.6l2-1.8L7 3Z"/>',
  chat: '<path d="M20.6 11.6a8.7 8.7 0 0 1-12.8 7.7L3 20.7l1.4-4.6a8.7 8.7 0 1 1 16.2-4.5Z"/><path d="M9 7.2c-.8.2-1 1.2-.6 2.5 1 3 3.3 5.2 6 5.4.9 0 1.4-.5 1.7-1.6l-2-1.1-.9.9c-1.4-.6-2.6-1.8-3.2-3.1l.8-.9-1-2.1Z" fill="currentColor" stroke-width=".6"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  sparkles: '<path d="M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8Z"/><path d="M19 2v6m-3-3h6m-3 11v4m-2-2h4"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20M6 15h4"/>',
  route: '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 6H18a3 3 0 0 1 0 6H6a3 3 0 0 0 0 6h10.5"/>',
  map: '<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6 3V5"/>',
  locate: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  tow: '<path d="M2 16h12V6h4l4 6v5h-2m-4 0H9m-4 0H2v-1m12-4h8M3 13l8-6v6M3 13v-3"/> <circle cx="7" cy="18" r="2.2"/><circle cx="18" cy="18" r="2.2"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  message: '<path d="M4 5h16v12H9l-5 4V5Z"/><path d="M8 9h8M8 13h5"/>'
};
export const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';

export function contactActions({tel, whatsapp}) {
  return '<a class="button primary" data-contact="phone_click" href="' + tel + '">' + icon('phone') + 'Hemen ara</a><a class="button secondary" data-contact="whatsapp_click" href="' + escape(whatsapp) + '">' + icon('chat') + 'WhatsApp’tan yaz</a>';
}

export function contactBar(links) {
  return `<aside class="dock" aria-label="Hızlı iletişim"><div class="dock-inner">${contactActions(links)}</div></aside>`;
}

export const mainHost='rnxyardim.com';
export const portalLogo=`<a class="rnx-logo" href="https://${mainHost}/" aria-label="RNX Yardım ana sayfa"><img width="244" height="52" src="/rnx-yardim.svg" alt="RNX Yardım"></a>`;
