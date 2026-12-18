import {escape,icon} from './ui.js';
import {partnerHost,partnerPath} from './locations.js';

export const partnerCopy={
  site:{
    title:'RNX Yardım çekici ağına katılın',
    intro:'Çekicinizle hizmet veriyor veya bir çekici firması işletiyorsanız Adana ve Mersin’de çalıştığınız noktayı bize bildirin.',
    note:'Görüşmede aracınızın taşıma kapasitesini, hizmet verdiğiniz ilçeleri ve çalışma saatlerinizi konuşacağız.'
  },
  instagram:{
    title:'Çekicinizle RNX Yardım’a katılın',
    intro:'Kendi çekicinizle mi çalışıyorsunuz? Adana veya Mersin’de yola çıktığınız noktayı seçin, iş ortaklığı için sizi arayalım.',
    note:'Aracınızın hangi araçları taşıyabildiğini ve günün hangi saatlerinde çağrı alabileceğinizi telefonda anlatabilirsiniz.'
  },
  facebook:{
    title:'Çekici firmanız için iş ortaklığı',
    intro:'Adana ve Mersin’de araç taşıyan firmaları RNX Yardım’a davet ediyoruz. Firmanızın adını ve araçlarınızı yönlendirdiğiniz merkezi paylaşın.',
    note:'Görüşmede filonuzdaki araç tiplerini, ekibinizin çalıştığı bölgeleri ve talepleri kimin karşılayacağını netleştirelim.'
  }
};

export function partnerLink(site){
  const href=site.publication.domain===partnerHost?partnerPath:
    'https://'+partnerHost+partnerPath+'?bolge='+encodeURIComponent(site.region.id);
  return `<a href="${escape(href)}" class="partner-link">${icon('tow')}<span><strong>Çekiciniz veya firmanız mı var?</strong>
    <span>RNX Yardım’a iş ortağı olarak başvurun</span></span>${icon('arrow')}</a>`;
}

export function partnerPage(channel='site'){
  const copy=partnerCopy[channel],company=channel==='facebook';
  return `<section class="partner-wrap wrap" data-partner-screen>
    <div class="partner-intro">
      <div class="partner-photo"><img src="/images/cekici.webp" alt="Araç taşıyan bir çekici" fetchpriority="high"></div>
      <div class="partner-pitch">
        <span class="location">${icon('tow')} RNX Yardım iş ortaklığı</span>
        <h1>${copy.title}</h1><p>${copy.intro}</p>
        <p class="partner-note">${copy.note}</p>
      </div>
    </div>
    <form class="partner-form" data-partner-form method="post" action="/api/tasima/basvuru">
      <h2>Çekici başvurusu</h2>
      <fieldset class="partner-kinds"><legend>Başvuru türü</legend>
        <label><input type="radio" name="kind" value="arac" ${company?'':'checked'}>Araç sahibiyim</label>
        <label><input type="radio" name="kind" value="firma" ${company?'checked':''}>Firmayım</label>
      </fieldset>
      <label class="partner-field"><span data-name-label>${company?'Firma adı':'Adınız ve soyadınız'}</span>
        <input name="applicant" autocomplete="${company?'organization':'name'}" minlength="2" maxlength="120" required></label>
      <label class="partner-field">Cep telefonu (zorunlu)<input name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="05xx xxx xx xx" maxlength="24" required></label>
      <label class="partner-field">E-posta (isteğe bağlı)<input name="email" type="email" maxlength="254" autocomplete="email" placeholder="adiniz@ornek.com"></label>
      <div class="quote-locations" data-quote-location>
        <div class="quote-stop" data-quote-stop="pickup" role="group" aria-label="Hizmet noktası">
          <strong>Hizmet noktanız</strong><p>Çekicinin genellikle yola çıktığı yeri seçin.</p>
          <input type="hidden" name="pickupCoords"><input type="hidden" name="pickupLabel">
          <div class="route-actions">
            <button type="button" data-quote-gps>${icon('locate')}Konumumu kullan</button>
            <button type="button" data-quote-map>${icon('map')}Haritadan seç</button>
          </div>
          <p data-selection></p><p role="status" data-quote-status></p>
        </div>
      </div>
      <p class="use-note">Telefonunuzu ilk kez kullanıyorsanız SMS koduyla doğrulayın. RNX Yardım bu bilgileri başvurunuzu incelemek ve sizinle iletişime geçmek için kullanır.</p>
      <button class="button primary" type="submit">Başvurumu gönder ${icon('arrow')}</button>
      <p data-partner-status role="status"></p>
      <noscript>Başvuru için JavaScript’i açın veya çağrı merkezimizi arayın.</noscript>
    </form>
    <div data-partner-result class="partner-result" hidden role="status">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24"/><path d="m13 24 7 7 15-15" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
      <h2 tabindex="-1"></h2><p data-reference></p>
      <p>Başvurunuz incelendikten sonra size özel müşteri temsilciniz sizi telefonla arayacak.</p>
      <a class="button secondary" href="/">Ana sayfaya dön ${icon('arrow')}</a>
    </div>
  </section>
  <section class="wrap partner-info"><h2>Başvurudan sonra ne olur?</h2>
    <p>Ekibimiz bildirdiğiniz hizmet noktasını değerlendirir. Telefon görüşmesinde çalışma koşullarını birlikte ele alırız. Başvuru tek başına iş ortaklığını başlatmaz ve iş garantisi vermez.</p>
    <p>Birden fazla çekiciniz varsa tek başvuru yeterli. Araçlarınızı görüşmede bildirebilirsiniz.</p>
  </section>`;
}
