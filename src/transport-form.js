import {escape,icon} from './ui.js';

export const mapPanel=`<dialog class="route-map-panel" data-map-panel aria-labelledby="map-title">
  <div class="map-heading"><h2 id="map-title" tabindex="-1" autofocus>Konum seçin</h2>
    <button type="button" data-hide-map>Vazgeç</button></div>
  <div class="map-search">
    <div class="map-query">${icon('search')}<input id="map-query" aria-label="Adres veya yer ara" type="search" inputmode="search" enterkeyhint="search"
      maxlength="150" autocomplete="off" placeholder="Mahalle, cadde veya yer ara" aria-controls="map-matches">
      <button type="button" data-search>Ara</button></div>
    <div class="map-suggestions" hidden>
      <p data-search-status role="status"></p><ul id="map-matches" aria-label="Adres önerileri" data-matches></ul>
    </div>
  </div>
  <div class="map-canvas">
    <div id="route-map" aria-label="Konum seçme haritası"></div>
    <button type="button" data-center disabled>${icon('locate')}Merkezi işaretle</button>
  </div>
  <div class="map-decision">
    <div class="map-feedback">${icon('pin')}<div role="status"><strong data-map-address></strong><p data-map-prompt></p></div></div>
    <button type="button" data-confirm-map disabled>Konumu onayla ${icon('arrow')}</button>
  </div>
</dialog>`;

const areaExamples={
  'Adana merkez':'Yeşilevler, Seyhan',
  'Adana Ceyhan':'Namık Kemal Mahallesi',
  'Adana Seyhan':'Yeşilevler Mahallesi',
  'Adana Çukurova':'Güzelyalı Mahallesi',
  'Adana Yüreğir':'Kışla Mahallesi',
  'Mersin':'Pozcu, Yenişehir',
  'Mersin Mezitli':'Viranşehir Mahallesi',
  'Mersin Tarsus':'Şehitler Tepesi Mahallesi',
  'Mersin Tarsus Yenice':'Yenice, istasyon civarı'
};

export function serviceLocation(region,required) {
  return `<div class="quote-locations" data-service-location>
    <div class="quote-stop" data-quote-stop="service" role="group" aria-labelledby="service-address">
      <strong id="service-address">Hizmet adresi</strong>${required?'':' <small>(isteğe bağlı)</small>'}
      <input type="hidden" autocomplete="off" name="serviceCoords"><input type="hidden" autocomplete="off" name="serviceLabel">
      <div class="route-actions" hidden>
        <button type="button" data-quote-gps aria-haspopup="dialog">${icon('locate')}Konumumu kullan</button>
        <button type="button" data-quote-map aria-haspopup="dialog">${icon('map')}Haritadan seç</button>
      </div>
      <p data-selection role="status"></p>
      <button type="button" data-quote-clear hidden>Konumu kaldır</button>
      <label><span data-area-title>Mahalle veya bölge</span><input name="area" maxlength="120"${required?' required':''} placeholder="Örn. ${escape(areaExamples[region]||'Merkez Mahallesi')}"></label>
    </div>
  </div>`;
}

export function quoteLocations() {
  const row=(key,title,optional)=>`<div class="quote-stop" id="teklif-${key}" data-quote-stop="${key}" role="group" aria-label="${title}">
    <strong>${title}</strong>${optional?' <small>(isteğe bağlı)</small>':''}
    <input type="hidden" name="${key}Coords"><input type="hidden" name="${key}Label">
    <div class="route-actions"><button type="button" data-quote-gps>Konumumu kullan</button>
    <button type="button" data-quote-map>Haritadan seç</button>
    ${optional?'<button type="button" data-quote-clear hidden>Seçimi kaldır</button>':''}</div>
    <p data-selection></p><p role="status" data-quote-status></p></div>`;
  return `<div class="quote-locations" data-quote-location>
    ${row('pickup','Aracın bulunduğu yer',false)}${row('dropoff','Aracın bırakılacağı yer',true)}
    <noscript>Haritayı kullanmak için JavaScript’i açın veya çağrı merkezini arayın.</noscript></div>`;
}

export function transportForm(region,headline,motorcycle,guide) {
  const pickup=motorcycle?'Motosikletin alınacağı yer':'Aracın alınacağı yer';
  const dropoff=motorcycle?'Motosikletin bırakılacağı yer':'Aracın bırakılacağı yer';
  const point=(key,title)=>`<fieldset class="route-point" data-stop="${key}"><legend><span aria-hidden="true">${key==='from'?'A':'B'}</span>${title}</legend>
    <div class="route-actions"><button type="button" data-gps>${icon('locate')}Konumumu kullan</button>
    <button type="button" data-pick>${icon('map')}Haritadan seç</button><button type="button" data-search-toggle>${icon('search')}Adres ara</button></div>
    <p data-picked role="status"></p></fieldset>`;
  return `<section class="wrap transport" id="tasima" aria-labelledby="tasima-title"><div data-trip-editor>
    <div class="transport-heading">
      <div><span class="location">${icon('pin')}${escape(region)}</span><h1 id="tasima-title" tabindex="-1">${escape(headline)}</h1></div>
      <ol class="trip-steps" aria-label="Sipariş adımları">
        <li aria-current="step"><span>1</span>Güzergâh</li>
        <li><span>2</span>Teklif</li>
        <li><span>3</span><b data-last-step>Ödeme</b></li>
      </ol>
    </div>
    <div data-trip-inputs>
    <p class="route-intro">Taşıma fiyatını görmek için alış ve bırakış noktalarını seçin.</p>
    <div class="route-stops">${point('from',pickup)}${point('to',dropoff)}</div>
    <div class="route-contact"><div><label for="route-phone">Cep telefonunuz <small>(zorunlu)</small></label>
    <input type="tel" id="route-phone" name="phone" autocomplete="tel" inputmode="tel" maxlength="24" required placeholder="05xx xxx xx xx">
    </div><div><label for="route-email">E-posta adresiniz <small>(isteğe bağlı)</small></label>
    <input type="email" name="email" id="route-email" inputmode="email" autocomplete="email" maxlength="254" placeholder="adiniz@ornek.com"
      pattern="(?=[^@]{1,64}@)[^@.]+(?:[.][^@.]+)*@.+[.].+" spellcheck="false" autocapitalize="none" data-private data-hj-suppress data-clarity-mask="true">
    </div><button class="button primary" data-calculate type="button">En uygun fiyatı bul ${icon('arrow')}</button></div>
    <p data-route-status role="status"></p>
    <p class="use-note">Fiyatı görmek için SMS gerekmez. Talebinizi onayladığınızda telefonunuz, varsa e-posta adresiniz ve seçtiğiniz konumlar RNX Yardım’a iletilir.</p>
    ${guide?.customer?`<details class="trip-guide"><summary>${escape(guide.customer.question)}</summary>
      <p>${escape(guide.customer.answer)}</p><p>${escape(guide.contact)}</p>
      <p>${escape(guide.customer.agreement)}</p></details>`:''}
    </div>
    <div class="route-offer" data-offer hidden><div class="trip-toolbar">
    <h2 data-offer-title tabindex="-1"></h2>
    <div class="trip-controls" data-trip-controls hidden>
      <button type="button" data-edit-trip><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12 4 4-12 12H4zM13 7l4 4"/></svg>Düzenle</button>
      <button type="button" data-cancel-trip aria-expanded="false" aria-controls="trip-cancel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>İptal et</button>
    </div></div>
    <div class="trip-confirm" id="trip-cancel" hidden><p data-cancel-message></p>
      <div class="trip-controls"><button type="button" data-keep-trip>Vazgeç</button>
      <button type="button" data-confirm-cancel>Evet, iptal et</button></div></div>
    <p class="use-note" data-payment-lock hidden></p>
    <dl class="trip-summary"><dt>${pickup}</dt><dd data-trip-from></dd><dt>${dropoff}</dt><dd data-trip-to></dd></dl>
    <p data-offer-note></p><form data-transport-request>
      <div class="assistant-opt">
        <label class="ai-choice"><input type="checkbox" data-tow-ai> <span><b>RNX-Yardım-Agent</b> <span class="ai-recommendation">Önerilir</span><br>Hazırlık önerisi almak için hizmet türümün ve sorumun yapay zekâ ile incelenmesine izin veriyorum.</span></label>
        <div data-tow-question hidden><label>Asistana sorunuz (isteğe bağlı)<textarea maxlength="500" rows="2" placeholder="Örneğin, aracım çalışmıyor. Ekip gelene kadar ne hazırlamalıyım?"></textarea></label>
        <p class="use-note">Yanıt hazır olunca SMS gelir. Teknik özeti RNX ve işi kabul eden ekip görebilir. Adres, plaka veya kişisel bilgi yazmayın.</p></div>
      </div><p class="use-note" data-sms-note></p><button class="button primary" type="submit" data-buy>Hizmeti satın al</button></form>
    <section data-payment-options hidden aria-label="Ödeme seçenekleri"><h4>Nasıl ödemek istersiniz?</h4>
    <div class="payment-choices"><button type="button" data-card>Kartla şimdi öde <strong data-card-total></strong><small>%5 indirimli</small></button>
    <button type="button" data-later>Hizmet sonunda öde <strong data-later-total></strong><small>Taşıma tamamlandığında tahsil edilir</small></button></div>
    <div data-card-panel hidden><h4>Güvenli kart ödemesi</h4><iframe title="RNX Yardım güvenli kart ödeme formu" referrerpolicy="no-referrer" allow="payment"></iframe>
    <a data-bank-link target="_blank" rel="noopener noreferrer">Ödemeyi ayrı sekmede aç</a></div></section>
    <p data-request-status role="status"></p><button type="button" data-check hidden>Ödeme durumunu kontrol et</button></div>
    <noscript>Konum seçimi için JavaScript’i açabilir veya çağrı merkezini arayabilirsiniz.</noscript>
    <p class="route-credit">Harita ve yol verisi © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> · Yer adları <a href="https://www.geonames.org/">GeoNames</a> · <a href="/rota/veri.txt">Veri ve lisanslar</a></p></div>
    <div class="trip-complete" data-trip-complete hidden>
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24"/><path d="m13 24 7 7 15-15" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
      <div role="status" aria-atomic="true"><h2 id="trip-complete-title" tabindex="-1"></h2>
        <p class="trip-reference" data-trip-reference></p>
        <p class="trip-total"><span data-total-label></span> <strong data-total-value></strong></p>
      </div>
      <a class="text-link" href="https://rnxyardim.com/taleplerim/">Taleplerim</a><button type="button" data-new-trip>Yeni fiyat hesapla</button>
    </div></section>`;
}

export const smsDialog=`<dialog class="sms-dialog" aria-labelledby="sms-title" aria-describedby="sms-description">
  <form method="dialog">
    <h2 id="sms-title">Telefonunuzu doğrulayın</h2>
    <p id="sms-description"><strong data-sms-phone></strong> numarasına gelen 6 haneli kodu girin. Kod 5 dakika geçerlidir.</p>
    <p class="sms-remember">Bu numarayı aynı tarayıcıda bir yıl boyunca hatırlayacağız. Tarayıcı çerezlerini silerek doğrulamayı kaldırabilirsiniz.</p>
    <label for="sms-code">SMS doğrulama kodu</label>
    <input id="sms-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required aria-describedby="sms-status">
    <p id="sms-status" role="status"></p>
    <button class="button primary" type="submit">Doğrula</button>
    <div class="sms-actions"><button type="button" data-sms-cancel>Geri dön</button>
    <button type="button" data-sms-resend>Tekrar gönder</button></div>
  </form>
</dialog>`;
