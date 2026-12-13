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
      phone_click:'GOOGLE_ADS_PHONE_LABEL', whatsapp_click:'GOOGLE_ADS_WHATSAPP_LABEL', generate_lead:'GOOGLE_ADS_LEAD_LABEL'
    })) {
      const label = valid(key,/^[A-Za-z0-9_-]{1,100}$/);
      if (label) labels[event] = label;
    }
  }
  return 'window.rainixGoogleConfig=' + JSON.stringify({ga4,ads,labels}) + ';\n';
}

export const measurementScripts = '<script defer src="'+configPath+'"></script><script defer src="/google-measurement.js"></script><script defer src="/site.js"></script>';

export const preferenceButton = '<button class="preference-button" type="button" data-open-preferences hidden>Çerez tercihleri</button>';
export const preferencePanel = `<section class="measurement-preferences" aria-labelledby="measurement-title" hidden>
  <h2 id="measurement-title" tabindex="-1">Ölçüm tercihleri</h2>
  <p>Rainix, izninizle bu sitedeki kullanımı ve reklamdan gelen talepleri Google ile ölçer. Tercihlerinizi daha sonra sayfanın altından değiştirebilirsiniz.</p>
  <div class="measurement-options">
    <label hidden><input type="checkbox" name="analytics">Google Analytics ile site kullanımını ölç</label>
    <label hidden><input type="checkbox" name="ads">Google Ads ile reklam dönüşümlerini ölç</label>
  </div>
  <div class="measurement-buttons"><button type="button" data-choice="reject">Tümünü reddet</button>
  <button type="button" data-choice="save">Seçimimi kaydet</button><button type="button" data-choice="accept">Tümünü kabul et</button></div>
</section>`;
