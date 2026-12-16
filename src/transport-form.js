import {escape} from './ui.js';

export function transportForm(region) {
  const point=(key,title)=>`<fieldset class="route-point" data-stop="${key}"><legend>${title}</legend>
    <label for="address-${key}">Adres veya yer adı</label><div class="route-search">
    <input id="address-${key}" type="search" maxlength="150" autocomplete="off" placeholder="Örn. cadde, mahalle veya servis">
    <button type="button" data-search>Ara</button></div><ul data-matches></ul>
    <div class="route-actions">${key==='from'?'<button type="button" data-gps>Konumumu kullan</button>':''}
    <button type="button" data-pick>Haritadan seç</button></div><p data-picked role="status"></p></fieldset>`;
  return `<section class="wrap transport" id="tasima" aria-labelledby="tasima-title"><div class="transport-heading"><div>
    <span class="location">${escape(region)}</span><h2 id="tasima-title">Araç taşıma fiyatını hesapla</h2>
    <p>Aracınız nereden alınacak, nereye bırakılacak? İki noktayı seçerek taşıma ücretini görebilirsiniz.</p></div>
    <div class="route-rates" aria-live="polite" data-rates>Güncel tarife yükleniyor…</div></div>
    <div class="route-stops">${point('from','Aracın alınacağı yer')}${point('to','Aracın bırakılacağı yer')}</div>
    <div class="route-map-panel" data-map-panel hidden><p data-map-prompt></p><div id="route-map" aria-label="Alış ve bırakış noktası seçme haritası"></div>
    <div class="route-actions"><button type="button" data-center>Haritanın ortasını seç</button><button type="button" data-hide-map>Haritayı kapat</button></div></div>
    <button class="button primary" data-calculate type="button">Taşıma fiyatını hesapla</button><p data-route-status role="status"></p>
    <div class="route-offer" data-offer hidden><h3 data-offer-title></h3><p data-offer-note></p>
    <form data-transport-request><label for="route-phone">Size ulaşabileceğimiz telefon</label><input type="tel" id="route-phone" autocomplete="tel" maxlength="24" required placeholder="05xx xxx xx xx">
    <p class="use-note">Talebi gönderdiğinizde Rainix, seçtiğiniz iki noktayı ve telefonunuzu taşıma görüşmesi için kaydeder.</p>
    <button class="button primary" type="submit">Taşıma talebi oluştur</button></form><p data-request-status role="status"></p></div>
    <noscript>Konum seçimi için JavaScript’i açabilir veya aşağıdaki formdan iki adresi yazarak teklif isteyebilirsiniz.</noscript>
    <p class="route-credit">Harita ve yol verisi © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> · Yer adları <a href="https://www.geonames.org/">GeoNames</a> · <a href="/rota/veri.txt">Veri ve lisanslar</a></p></section>`;
}
