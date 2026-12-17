// Only public tag IDs and conversion labels may be exposed by this endpoint.
export const configPath = '/google-config.js';
export function googleConfigScript(env) {
  const valid = (name, pattern) => {
    const value = String(env[name] ?? '').trim();
    return pattern.test(value) ? value : '';
  };
  const ga4 = valid('GA4_MEASUREMENT_ID', /^G-[A-Z0-9]{4,32}$/);
  const ads = valid('GOOGLE_ADS_ID', /^AW-[0-9]{4,20}$/);
  const labels = {};
  if (ads) {
    for (const [event,key] of Object.entries({
      phone_click:'GOOGLE_ADS_PHONE_LABEL', whatsapp_click:'GOOGLE_ADS_WHATSAPP_LABEL', generate_lead:'GOOGLE_ADS_LEAD_LABEL',purchase:'GOOGLE_ADS_PURCHASE_LABEL'
    })) {
      const label = valid(key,/^[A-Za-z0-9_-]{1,100}$/);
      if (label) labels[event] = label;
    }
  }
  const meta=valid('META_PIXEL_ID',/^\d{5,25}$/);
  return 'window.rainixGoogleConfig=' + JSON.stringify({ga4,ads,labels,...(meta?{meta}:{})}) + ';\n' +
    (env.METRICS_DB ? 'window.rainixLocalMetrics=true;\n' : '');
}

// Template contents are inert until analytics consent. Never add a noscript tracking iframe.
export const googleTagHead = `<template id="rnx-gtm">
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-5W8WCR8K"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
</template>`;

export const measurementScripts = '<script defer src="'+configPath+'"></script><script defer src="/google-measurement.js"></script><script defer src="/site.js"></script>';

export const preferenceButton = '<button class="preference-button" type="button" data-open-preferences hidden>Çerez tercihleri</button>';
export const preferencePanel = `<section class="measurement-preferences" aria-label="Ölçüm tercihleri" hidden>
  <div class="measurement-strip">
    <button type="button" class="measurement-disclosure" aria-expanded="false" aria-controls="measurement-details">Ziyaret verileri Google’a iletilsin mi? <span>Ayrıntılar</span></button>
    <button type="button" data-choice="accept">Tamam</button>
    <button type="button" class="measurement-close" data-choice="close" aria-label="Google ile paylaşmadan kapat" title="Paylaşmadan kapat">×</button>
  </div>
  <div id="measurement-details" hidden>
    <p>RNX Yardım ziyaretleri, iletişim tıklamalarını ve iletilen formları anonim sayar. Tamam ile sayfa, kampanya ve etkileşim bilgileri Google Analytics ve Google Ads ile paylaşılır. Çarpı ile yalnızca anonim sayım sürer.</p>
    <div class="measurement-options">
      <label hidden><input type="checkbox" name="analytics">Google Analytics ile site kullanımını ölç</label>
      <label hidden><input type="checkbox" name="ads">Google Ads ile reklam dönüşümlerini ölç</label>
    </div>
    <div class="measurement-buttons"><button type="button" data-choice="reject">Paylaşmadan devam et</button>
      <button type="button" data-choice="save">Seçimimi kaydet</button></div>
  </div>
</section>`;
