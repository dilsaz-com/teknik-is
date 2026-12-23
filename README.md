# RNX Yardım teknik hizmet siteleri

[RNX Yardım](https://rnxyardim.com/) ana sayfası 13 hizmeti ve Adana ile Mersin’deki dokuz bölgeyi bir araya getirir. Ana sayfayı `src/portal.js`, etkileşimleri `public/portal.js` ve kartları `public/portal.css` yönetir. Tüm bölge bağlantıları HTML içinde yer alır. Katalogdaki 117 yayının her biri kendi alt alan adında bağımsız bir site haritası ve robots.txt sunar.

## Alan adı geçişi

Katalogdaki `aliases` listeleri 118 eski rainix.top hizmet adresini ve sekiz dilsaz.com hizmet adresini korur. Eski adreslerdeki GET ve HEAD istekleri yeni karşılıklarına HTTP 301 ile gider. Ortak rehberler doğrudan hizmet merkezine yönlenir. Reklam parametreleri korunur. Eski ödeme oturumlarına ait durum ve tamamlama çağrıları eski kayıtla eşleşir. Tarayıcı doğrulama çerezi ve yerel depolama yeni alan adına aktarılamaz.

DNS kayıtlarını, sertifikaları ve eski bağlantıları en az bir yıl, mümkünse süresiz koruyun. Search Console’da yeni alan adı mülkünü doğrulayıp alt alanların site haritalarını izleyin. Ana oyun alanı ile ödeme uygulaması bu taşımanın dışındadır. Reklamlarda `reklam-adresleri.csv` içindeki yeni nihai adresleri kullanın.

## Yerelde çalıştırma

Node.js 22 veya üzeri gerekir. Uygulamanın harici npm bağımlılığı yoktur. Depo kökünde çalıştırın.

```sh
npm run validate
npm test
npm run preview -- cekici-adana
```

Önizlemeyi `http://127.0.0.1:8080` adresinde açın. Port doluysa `PORT=3100 npm run preview -- cekici-adana` kullanın. Önizleme seçilen tek yayını gösterir, taslakları destekler ve arama motorlarına `noindex` gönderir. Canonical ve sosyal paylaşım adresleri her zaman yayının gerçek alan adını gösterir. Katalog değiştikten sonra süreci yeniden başlatın.

Üretim davranışını yerelde kontrol etmek için `npm start` çalıştırın. Başka bir terminalden gerçek `Host` başlığı ile deneyin.

```sh
curl -sS -H 'Host: cekici.rnxyardim.com' 'http://127.0.0.1:8080/?utm_source=google&gclid=ornek'
curl -I -H 'Host: motorsiklet-yol-yardim.dilsaz.com' 'http://127.0.0.1:8080/?utm_medium=cpc&fbclid=ornek'
curl -I -H 'Host: bilinmeyen.example.net' http://127.0.0.1:8080/
```

Sırasıyla HTML, doğru yazımlı HTTPS adresine sorguyu koruyan `301` ve `404` beklenir. Sunucu yalnız `Host` başlığını kullanır. Dışarıdan gelen `X-Forwarded-Host` değerleri yayın seçimini değiştiremez.

## Katalog

| Dosya | Düzenlenecek bilgiler |
| --- | --- |
| `catalog/business.json` | İşletmenin görünen adı, çağrı merkezi ve WhatsApp numaraları. |
| `catalog/services.json` | Hizmet kimliği, hizmet adı, hizmet markası (`brand`), başlık, açıklama, görsel ve alternatif metni, tema rengi, talep bilgileri, SSS ve WhatsApp şablonu. |
| `catalog/regions.json` | Benzersiz bölge kimliği, şehir ve isteğe bağlı ilçe veya bölge adı (`area`). |
| `catalog/publications.json` | Yayın kimliği, tam ana alan adı, hizmet ve bölge kimlikleri, `aliases`, `status` ve isteğe bağlı `overrides`. |

Alan adını küçük harflerle, protokol, port ve yol eklemeden girin. Uluslararası alan adları için ASCII/Punycode biçimini kullanın. `active` kayıtlar açılır. `draft` kayıtlar ve alternatifleri üretimde 404 döner. Doğrulama taslakların da alan adlarını ayırır. Çakışan ana/alternatif adlar, bulunamayan referanslar, eksik metinler veya görseller dağıtımı durdurur.

Görselleri `public/images/` altına ekleyin ve katalogda örneğin `/images/cekici.webp` kullanın. İlk yedi görsel hizmeti anlatmak için üretilmiş temsili görsellerdir. Metin şablonlarında `{service}` görünen hizmet adıyla, `{region}` şehir ve bölge adıyla değiştirilir. WhatsApp şablonlarında her ikisi de gereklidir.

### Aynı çekici hizmetini ikinci şehirde açma

Aşağıdaki kayıtlar doküman ve test örneğidir. `example.net` dokümantasyon alan adıdır. Gerçek yayına geçerken sahip olduğunuz tam alan adını yazın.

1. `regions.json` dizisine bu kaydı ekleyin.

   ```json
   {"id":"mersin-merkez","city":"Mersin","area":"merkez"}
   ```

2. `publications.json` dizisine bir taslak ekleyin.

   ```json
   {"id":"cekici-mersin","domain":"tasima.example.net","service":"cekici","region":"mersin-merkez","aliases":[],"status":"draft"}
   ```

3. `npm run validate` ve `npm run preview -- cekici-mersin` çalıştırın. Başlıkta ve WhatsApp mesajında Mersin merkez, canonical'da `https://tasima.example.net/` görünür. `test/sites.test.js` aynı hizmetin farklı ana alan adlarındaki Adana ve Mersin yayınlarını HTTP üzerinden karşılaştırır. İki arama düğmesi aynı işletme numarasını kullanır.

### Mevcut şehirde yeni bir hizmet ekleme

Örneğin gider açma hizmeti sunmaya başladığınızda `services.json` dizisine aşağıdaki kaydı ekleyin. Örnek mevcut tesisat görselini kullanır.

```json
{
  "id":"gider-acma",
  "name":"Gider açma",
  "headline":"Gider açma desteği",
  "description":"Tıkanan gideri ve suyun nasıl tahliye olduğunu tarif edin.",
  "image":"/images/sihhi-tesisat.webp",
  "imageAlt":"Lavabo su bağlantısını inceleyen tesisatçı",
  "color":"#08696e",
  "guideTitle":"Hangi giderde sorun var?",
  "guide":[{"title":"Giderin yeri","text":"Lavabo, duş veya mutfak giderinden hangisinin etkilendiğini yazın."}],
  "faq":[{"question":"Ne paylaşmalıyım?","answer":"Giderin yerini ve başka giderlerde de sorun olup olmadığını belirtin."}],
  "whatsapp":"Merhaba, {region} bölgesinde {service} talebim var. Etkilenen gider: …"
}
```

Ardından `publications.json` dizisine `{"id":"gider-adana","domain":"gider.rnxyardim.com","service":"gider-acma","region":"adana-merkez","status":"draft"}` ekleyin. `npm run preview -- gider-adana` ile hizmete özel sayfayı görüntüleyin.

### Başka bir alan adı veya alternatif adres ekleme

Sahip olduğunuz ikinci ana alan adı için yayın kaydının `domain` değerini kullanın. Örneğin `tasima.example.net` yerine `example.net` yazmanız aynı yayın şablonunu kök alan adında çalıştırır. Aynı içeriğin yalnızca tek ana adresi varsa diğer adları `aliases` dizisine ekleyin. Örneğin `"aliases":["www.example.net","eski.example.net"]`. Her alternatif, yol ve tüm sorgu parametrelerini koruyarak ana adrese kalıcı yönlenir. Her adı aynı Worker’a özel alan adı olarak bağlayın. Cloudflare ilgili DNS kaydını ve HTTPS sertifikasını yönetir.

### Bir yayının içeriğini özelleştirme

Sadece ilgili yayın kaydına ihtiyacınız olan alanlarla `overrides` ekleyin. Bu örnekte başlık, açıklama, görsel ve mesaj özelleştirilir.

```json
{
  "title":"Araç taşıma talebi",
  "description":"{region} için alınacak ve bırakılacak konumu paylaşın.",
  "image":"/images/cekici.webp",
  "imageAlt":"Platform üzerinde taşınan otomobil",
  "whatsapp":"Merhaba, {region} için {service} talebim var. Alım: … Teslim: …"
}
```

### Ortak numarayı değiştirme

`business.json` içinde `phone` çağrı merkezini, `whatsappPhone` WhatsApp hattını belirler. İki numarayı da ülke koduyla girin. Türkiye numaraları ziyaretçiye ulusal biçimde gösterilir. WhatsApp bağlantısı yayının hazır mesajını içerir ve `whatsappPhone` alanı yoksa `phone` değerini kullanır. İşletme adını aynı dosyanın `name` alanında değiştirebilirsiniz.

## Cloudflare üzerinde yayın

Üretim Worker’ı **teknik-is** adını taşır. Bölgesel yayınlar ve eski adresler **Custom Domains** veya tam alan adına tanımlı **Workers Routes** ile aynı Worker’a bağlanır. HTML, görseller, yazı tipleri, robots.txt ve sitemap.xml birlikte sürümlenir. Ziyaretçinin sayfayı açması için GitHub’a erişmesi gerekmez. Anonim günlük kullanım sayaçları D1 bağlantısında tutulur.

```sh
npm run build:cloudflare
npm run verify:live
```

İlk komut kataloğu doğrular, testleri çalıştırır, yayınların HTML’ini ve Worker giriş dosyasını `dist/` altında oluşturur. İkinci komut katalogda aktif olan **canlı HTTPS** adreslerine istek gönderir. Reklam parametreleri, Googlebot ve AdsBot kullanıcı aracıyla dönen HTML, hizmet ve bölge, canonical, yapılandırılmış veri, iletişim bağlantıları, görsel, robots.txt, sitemap.xml ve eski adreslerin 301 ve yazım alternatifinin 308 yanıtlarını denetler. Hata durumunda komut başarısız olur.

### Yeni bir yayını canlıya alma

1. **Katalog** — Taslağı `npm run preview -- yayın-kimliği` ile açın. Gerçek alan adını girin, `status` değerini `active` yapın. Katalog değişikliklerini ve varsa yeni görseli `main` dalına kaydedin.
2. **Dağıtım** — Workers Builds bağlıysa `main` güncellemesinin başarılı olmasını bekleyin. Elle dağıtmak için ortamda `CLOUDFLARE_ACCOUNT_ID` ve Workers Scripts Edit yetkili `CLOUDFLARE_API_TOKEN` tanımlıyken `npm run deploy:cloudflare` çalıştırın. Anahtarları Git’e eklemeyin.
3. **Alan adı ve DNS** — Cloudflare’da `rnxyardim.com/*` ve `*.rnxyardim.com/*` rotaları `teknik-is` Worker’ına bağlıdır. Ana alan adı, www ve her hizmet için Cloudflare proxy etkin AAAA kaydı (`100::`) bulunur. Yeni hizmetlerde katalogla birlikte tam ad için DNS kaydını da ekleyin. Katalog dışındaki alan adlarına Worker 404 yanıtı verir.
4. **HTTPS** — Sertifika etkinleştiğinde `npm run verify:live` ile ana ve alternatif adresleri doğrulayın. Reklamın nihai URL’sinde katalogdaki ana adresi kullanın.

### GitHub main dalından otomatik dağıtım

Cloudflare **Workers & Pages** GitHub uygulamasına `dilsaz-com/teknik-is` deposu için erişim verin. Worker’ın **Settings → Builds** bölümünde aynı depoyu bağlayın. Üretim dalı `main`, kök dizin depo kökü, derleme komutu `npm run build:cloudflare`, dağıtım komutu `node scripts/cloudflare.js` olmalıdır. Node.js 22 veya üzerini kullanın. Dağıtım komutu Cloudflare hesap kimliği ve dağıtım belirteci için yukarıdaki iki ortam değişkenini okur. Bağlantıyı başarılı bir üretim derlemesiyle doğrulayın.

### Komuta yapılandırması

`Dockerfile` ve `komuta.yaml` önceki Komuta kurulumu için depoda korunur. O yapılandırma mevcut `teknik-is` projesinde bir `dz-dev` servisine, HTTP 8080 portuna ve TCP sağlık kontrollerine göre düzenlenmiştir. Güncel reklam adreslerinin barındırması ve DNS bağlantıları Cloudflare Worker üzerindedir.

## Google Tag Manager, Google Ads ve GA4 kurulumu

`rnxyardim.com` ve 117 hizmet alt alanının herkese açık sayfalarında `GTM-5W8WCR8K` kodu HTML kaynağında, `<head>` içindeki bir `<template>` etiketinde bulunur. Tarayıcı, Analytics izni verildiğinde veya kayıtlı onay varsa bu kodu etkinleştirir. Çarpı ile kapatıldığında yerel anonim sayım sürer. Yönetim ve kişisel hesap ekranlarında bu kod bulunmaz. Yerel önizlemede üretim etiketleri çalışmaz.

GTM kurulurken kapsayıcının yayımlanan Analytics hedefi `G-GE05W5Y8SE` idi. Cloudflare’daki `GA4_MEASUREMENT_ID` ek bir akışa ölçüm göndermeyi sağlar. Yalnızca GTM ile devam etmek için bu değişken kaldırılabilir. Uygulama varsayılan Analytics grubuna tek bir `page_view` gönderir. GTM’de aynı olay için ikinci bir gönderim tanımlamayın. Yeni etiketlerde Analytics ve reklam izinlerini ayrı kontrol edin.

Cloudflare’da **Workers & Pages → teknik-is → Settings → Variables and Secrets** bölümünde gereken **Text** değerlerini ekleyip **Deploy** ile kaydedin. Ölçüm kodu kimlikleri çalışma anında okur.

| Cloudflare değişkeni | Google hesabından alınacak değer |
| --- | --- |
| `GA4_MEASUREMENT_ID` | GA4 → Yönetici → Veri akışları → Web akışı → `G-…` ölçüm kimliği |
| `GOOGLE_ADS_ID` | Google Ads → Hedefler → Dönüşümler → Web sitesi işlemi → Etiket kurulumu → `AW-…` dönüşüm kimliği |
| `GOOGLE_ADS_PHONE_LABEL` | Telefon düğmesine tıklama işleminin etiketi |
| `GOOGLE_ADS_WHATSAPP_LABEL` | İşletmeye WhatsApp’tan yazma işlemine ait etiket |
| `GOOGLE_ADS_LEAD_LABEL` | Başarıyla iletilen iletişim ve teklif formları için dönüşüm etiketi |

Ads etiket kurulumundaki `AW-…/etiket` değerinde eğik çizgiden sonraki bölüm, ilgili `LABEL` değişkenine girer. GA4 ve Ads ayrı ayrı etkinleştirilebilir. Google Ads’te otomatik etiketleme açıkken tıklama kimliklerini Google ekler. Yayındaki reklam hedefleri [reklam-adresleri.csv](reklam-adresleri.csv) dosyasındadır.

GA4 sayfa açılışını `page_view`, arama düğmesini `phone_click`, işletmenin WhatsApp düğmesini `whatsapp_click`, Resend’in kabul ettiği formu `generate_lead` olarak alır. Telefon ve WhatsApp olayları tıklama sayar. Kartı başka bir kişiye paylaşmak dönüşüm tetiklemez. Formdaki ad, telefon, e-posta ve mesaj ölçüm olaylarına eklenmez. Formun anonim işlem kimliği, yinelenen teslimlerin Ads’te ayırt edilmesini sağlar.

Hizmet ve bölge kırılımları için GA4’te olay kapsamlı `publication_id`, `service_id`, `region_id`, `page_type`, `campaign_channel`, `contact_placement` ve `form_type` özel boyutları tanımlanabilir. GA4’te `generate_lead` önemli etkinlik olarak işaretlenebilir. Aynı talep için Ads’e doğrudan dönüşüm ve GA4’ten içe aktarılan dönüşüm birlikte eklenirse teklif optimizasyonunda yalnız birini birincil seçin.

Ziyaretçi Analytics ve reklam ölçümüne ayrı izin verebilir. Onay, aynı tarayıcıda `rnxyardim.com` ve tüm hizmet alt alanlarında geçerlidir. `__Secure-rnx_consent` çerezi 180 gün süreyle yalnızca ölçüm kapsamını ve izin verilen kategorileri tutar. Eski siteye özel izinler ortak onaya dönüştürülmez. Ölçüm sağlayıcıları değişirse yeniden izin istenir.

Çarpı veya **Paylaşmadan devam et** seçimi ortak izni siler. Sonraki sayfada yeniden sorulur. Sayfanın altındaki **Çerez tercihleri** seçimi yeniden açar. İzin gelene kadar her iki kategori kapalıdır. Consent Mode v2 kullanılır, reklam kişiselleştirmesi kapalıdır. Çerezleri engelleyen tarayıcılarda seçim yalnızca geçerli sayfada uygulanır.


## Çok sayfalı hizmet siteleri ve e-posta talepleri

Teklif, iletişim, reklam, taşıma ve iş ortağı formları için telefon zorunludur. SMS doğrulaması veya yapay zekâ yanıtı gereken işlemler cep telefonu gerektirir. E-posta ayrı ve isteğe bağlıdır. Önceden açılmış formlardaki `contact` alanı yalnız telefon numarası içeriyorsa kabul edilir.

Yayından önce D1 üzerinde `migrations/0012-request-emails.sql` dosyasını uygulayın. Girilen e-posta yetkili yöneticiye ve işletme bildirimine eklenir. Bildirim yanıtları için `reply_to` olarak kullanılır. Bu alan SMS, hizmet ekibi, ödeme ve RNX-Yardım-Agent verilerine eklenmez.

Her aktif RNX Yardım alan adının kendi `robots.txt` ve `sitemap.xml` dosyası vardır. Ana sayfa, iletişim, teklif, ilk değerlendirme (`/google/`), fotoğraf hazırlığı (`/instagram/`), paylaşılabilir hizmet kartı (`/facebook/`) ve görüşme notları (`/landingpage/`) aynı alan adında dizine açıktır. Katalogdaki `fieldGuide` her hizmet ve bölge için örnek durumu, iletişim ve teklif kapsamını, kanal içeriklerini ve hazırlık sorularını belirler. Her hizmetin `serviceHub: true` olarak seçilen yayını ayrıca bölge dizinini ve özgün rehberleri kendi haritasında sunar. Eski bölgesel rehber URL’leri tek ana kaynağa 301 ile yönlenir. Yeni bir rehber eklemek için `catalog/services.json` içinde ilgili hizmetin `articles` dizisine benzersiz `slug`, `label`, `title`, `intro`, `sections` (her öğede `heading` ve `text`) ve isteğe bağlı `example` ekleyin. `quoteFields` aynı hizmetin teklif formundaki ek soruları belirler.

Formları etkinleştirmek için **Cloudflare → Workers & Pages → teknik-is → Settings → Variables and Secrets** altında üretim ortamına aşağıdaki değerleri ekleyin. Cloudflare değişikliği kaydederken **Deploy** sunuyorsa uygulayın.

| Değişken | Tür | Kullanım |
| --- | --- | --- |
| `RESEND_API_KEY` | Secret | Resend’de doğrulanmış gönderici alanı için e-posta gönderme yetkili anahtar. |
| `LEAD_TO_EMAIL` | Text | Mesajların ulaşacağı tek işletme posta kutusu. |
| `RESEND_FROM_EMAIL` | Text, isteğe bağlı | Resend’de doğrulanmış bir alanda gönderici adresi. Tanımsızsa `LEAD_TO_EMAIL` kullanılır. |

Anahtar veya alıcı eksikse sayfalar telefon ve WhatsApp seçeneklerini gösterir, form gönderimi kapalı olur. Başarılı gönderim yanıtı, Resend talebi kabul edip bir ileti kimliği döndürdüğünde verilir. Gelen kutusuna nihai teslim durumu Resend’in **Emails** ekranından görülebilir. Ziyaretçi bir e-posta adresi verdiyse yanıt adresi olarak eklenir. Mesaj içeriği ve iletişim bilgisi analitik olayına eklenmez. Aynı gönderim Resend’in idempotency süresince yinelenmez. Worker üzerinde aynı IP için dakikada beş gönderim sınırı uygulanır.

Yerel önizlemede gerçek e-posta gönderimi kapalıdır. Node sunucusundan gönderim denemek için aynı değişkenleri çalıştıran süreçte tanımlayıp `npm start` kullanın. Anahtarları depoya kaydetmeyin. Dağıtım betiği üretimdeki metin ve Secret bağlamalarını korur.

## Bölgesel reklam adresleri

[Reklam adresleri CSV dosyasında](reklam-adresleri.csv) her bölge ve hizmet için ana sayfa ile dört kampanya adresi bulunur. Google, Instagram ve Facebook sütunları UTM etiketlerini içerir. Kampanya sayfaları kendi kanalına uygun iletişim seçenekleri sunar. Teklif isteğine veya iletişim formuna geçildiğinde açılış sayfasının adı talep e-postasına eklenir. Ziyaretçiler açılış sayfasındaki teklif formunu doğrudan kullanabilir. Organik site haritası kampanya adreslerinin parametresiz sürümünü içerir.

### Anonim kullanım raporu

Üretim Worker’ı, D1 `METRICS_DB` bağlantısında Türkiye gününe, katalog alan adına, sayfa yoluna ve olay adına göre sayaç tutar. Tarayıcı görüntülemeleri, telefon ve WhatsApp tıklamaları, tercih düğmeleri ve Resend’in kabul ettiği formlar sayılır. Tarayıcıdaki sayaç uç noktası çerez, reklam parametresi, ziyaretçi kimliği veya form alanı göndermez. Tekrar iletilen formlar için sağlayıcı teslim kimliğinin özeti ayrı tutulur. İki gün geçtikten sonra sonraki başarılı teslimde temizlenir.

`https://cekici.rnxyardim.com/admin/` tüm hizmet sitelerinin toplu raporudur. Kullanıcı adı `admin`, parola doğrulaması Worker secret `METRICS_ADMIN_SHA256` ile yapılır. Parolayı değiştirmek için yeni, rastgele bir parolanın UTF-8 SHA-256 özetini (64 küçük onaltılık karakter) bu secret’a yazın. Veritabanı ilk kurulumunda `migrations/0001-measurement.sql` uygulanır. Site ve dönem yönetim ekranından seçilebilir. “Tamam” yapılandırılmış Google ölçümünü açar. Çarpı veya “Paylaşmadan devam et” yalnızca RNX Yardım sayaçlarını açık bırakır. Sayfanın altındaki çerez tercihleri bu seçimi yeniden açar.

### Araç taşıma tarifesi

Çekici, otomobil yol yardım, motosiklet yol yardım ve motosiklet teknik destek yayınlarında “Fiyat al ve çekici çağır” bağlantısı `/tasima/` sayfasını açar. Müşteri bu sayfada güzergâh seçer, teklifi görür ve sipariş verir. Eski `/teklif-iste/#tasima` bağlantısı aynı sitedeki yeni ekrana gider ve kampanya parametrelerini korur. Tarife yalnız araç taşımasına uygulanır. Yönetici `https://cekici.rnxyardim.com/admin/tasima/` ekranında iki dilimin üst kilometre sınırlarını ve TL tutarlarını düzenler. İkinci sınırı aşan veya yolu doğrulanamayan talepler müşterinin onayı ve telefonuyla fiyat belirtilmeden kaydedilir. Panelde kayıt anındaki fiyat, iki konum ve geri dönüş numarası görünür. Resend yapılandırıldığında ekibe bir bildirim de gönderilir.

İlk yayında D1 üzerinde `migrations/0002-transport.sql` uygulanır. Başlangıç tarifesi 20 km dahil 1.800 TL, 20 km üzeri ve 40 km dahil 3.900 TL’dir. Sonraki katalog yayınları tarifeyi sıfırlamaz. Node sürümü veriyi `TRANSPORT_DB_PATH` dosyasında (varsayılan `data/transport.sqlite`), yerel önizleme ise bellekte tutar. Kalıcı bir Node dağıtımında bu dosyayı kalıcı diske bağlayın.

Taşıma sitelerinin ayrı yazılı teklif ve kampanya formlarında alış noktası cihaz konumundan veya haritadan seçilir. Bırakış noktası isteğe bağlıdır. Teklif e-postasında seçilen her konumun harita bağlantısı bulunur.

Diğer hizmetlerde teklif ve kampanya formları için mahalle veya bölge yazmak ya da bir konum onaylamak yeterlidir. İletişim sayfalarında adres isteğe bağlıdır. Konum onaylanınca metin alanı ek adres tarifi için kullanılabilir. **Konumu kaldır** düğmesi işareti siler ve yazılı adresi korur. Talep e-postasında adres, varsa ek tarif ve işaretli noktayı açan harita bağlantıları bulunur.

İş ortağı başvuruları, iletişim, teklifler ve taşıma siparişleri aynı konum seçiciyi kullanır. Cihaz konumu yalnız **Konumumu kullan** seçeneğiyle istenir. Haritanın üstündeki arama alanı yazarken öneriler sunar. Öneri veya cihaz konumu seçilince harita ilgili noktaya yakınlaşır. İşareti sürükleyerek ya da başka bir noktaya dokunarak konumu düzeltebilirsiniz. Yalnızca **Konumu onayla** düğmesi adresi ve koordinatları forma aktarır. **Vazgeç** önceki seçimi korur. Alış ve bırakış noktaları ayrı ayrı onaylanır.

Adres araması müşterinin tarayıcısında yapılır. Yerel yol grafiği, kamuya açık araç yolları, tek yön ve dönüş kısıtlarıyla mesafeyi belirler. Yola yakın bir nokta bulunamadığında sabit fiyat gösterilmez. İki noktanın coğrafi uzaklığı bile ikinci sınırı kesin olarak geçiyorsa uzun mesafe için temsilciye yönlendirilir. Rota koordinatları ve telefon bilgisi analiz olaylarına eklenmez. Harita yalnız ziyaretçi açtığında OpenStreetMap karolarını yükler.

Yol ve adres verisini güncellemek için `osmium` Python paketiyle `python3 scripts/build-road-data.py mediterranean.osm.pbf TR.zip admin1CodesASCII.txt` çalıştırılır. Bölgesel OSM kaynağı ile GeoNames Türkiye yer adları ve il kodları kullanılır. Kaynak ve lisans bilgileri `public/rota/veri.txt` dosyasındadır.

Konumdan adres bulmak için kullanılan mahalle, ilçe ve il sınırları ile adlandırılmış yolları aynı kaynaktan `python3 scripts/build-locations.py mediterranean.osm.pbf` komutuyla güncelleyin. Tarayıcı konum seçildikten sonra ilgili bölgenin dosyasını yükler. Yol adları yakınlık bilgisi verir. Rota hesabı ve ekibe iletilen harita bağlantısı kullanıcının seçtiği noktayı esas alır.

### Hizmet seçenekleri ve telefon hesabı

`RNX_SERVICE_FEE=1` ve `RNX_FLEX_SERVICE=1` birlikte açıkken teklif, iletişim, kampanya ve taşıma ekranlarında aynı seçenekler kullanılır.

| Seçenek | Talep sırasında | Sonrasında |
|---|---|---|
| Garantili hizmet | RNX Payment, bir kez 1.000 TL kart ödemesini doğrular. | Tutar toplamdan düşer. 1.800 TL için kalan 800 TL’dir. Toplam henüz bilinmiyorsa asgari bedel 1.000 TL’dir. |
| Ücretsiz teklif | Ödeme ve otomatik ekip ataması yoktur. | Yönetici fiyatı Taleplerim’e iletebilir. Alternatif olarak müşteriyle ayrıca anlaşılan tutar kaydedilebilir. Bu tutar 1.000 TL’nin altında olabilir. |
| İş sonunda ödeme | Fiyatı belli hizmette müşteri %20 farkı içeren toplamı ayrıca onaylar. | Online fiyat 1.800 TL ise iş bitiminde 2.160 TL tahsil edilir. Sonradan tarife değişse de bu tutar korunur. |

Ödeme avantajı, tahsilat zamanına bağlıdır. Garanti kapsamında kart ödemesi doğrulanıp sipariş tutarından düşülür. Randevu ve varış zamanı ekip teyidi gerektirir. Randevu 90 gün içinde Türkiye saatiyle seçilebilir. Randevulu talepleri operatör yönlendirir. Kart sonucu belirsizken ikinci ödeme başlatılamaz. Tamamlanmış servis ücreti olan işlerde iptal için tam iade onayı gerekir.

**Ücretsiz tekliften garantili hizmete geçiş**

1. [Operasyon merkezinde](https://admin.rnxyardim.com/) **Talepler → İncele → Müşteriye fiyat teklifi** bölümüne toplam fiyatı, ekiple anlaştığınız RNX hizmet komisyonunu ve varsa kapsam notunu girin. Ücretsiz, doğrulanmış, henüz fiyatlandırılmamış ve ekip atanmamış Yeni veya Arandı durumundaki talepler uygundur. Online teklifte toplam 1.000–1.000.000 TL olabilir.
2. **Teklifi yayınla** ile teklif müşterinin hesabında görünür. Yeni veya güncellenen teklif için doğrulanmış telefona otomatik “Teklifiniz hazır” SMS’i gider. Yeni SMS’teki tek kullanımlık bağlantı yalnızca bu teklif sürümünü açar. Müşteri tekrar RNX kodu girmeden tutarı onaylayıp 1.000 TL ödeyebilir. Banka kart işlemi için kendi doğrulamasını isteyebilir. Takip numarası tek başına erişim sağlamaz. Paneldeki **Kopyala** ve **WhatsApp taslağı** seçenekleri normal giriş korumalı bağlantıyı paylaşır. Müşteri kabul edene kadar teklifi değiştirebilir veya geri çekebilirsiniz. Yeni sürüm eski onayı engeller.
3. Müşteri [Taleplerim](https://rnxyardim.com/taleplerim/) ekranında doğrulanmış numarasına ait teklifi reddedebilir veya toplamı onaylayıp kartla 1.000 TL ödeyebilir. Ödeme başlamışsa bedel sabitlenir. Bankada bekleyen tahsilat sonuçlanmadan yenisi açılamaz. Müşteri açık ödemeyi iptal ederse yeni teklif gerekir.
4. RNX Payment doğrulamasından sonra aynı takip numarasıyla garantili hizmete geçilir. 1.800 TL için bakiye 800 TL olur. Ekip payı ve komisyon 1.800 TL üzerinden hesaplanır. Bölgesel tarife yoksa panelde değiştirilebilir %15 önerilir. Bu örnekte RNX brüt komisyonu 270 TL, ekip payı 1.530 TL olur. Bayinin POS komisyon ayarları ayrıca korunur.

**Genel bakış** ve **Finans** raporlarında her talep bir kez sayılır. Net ön tahsilattan tamamlanan iadeler düşülür. Brüt komisyona yalnızca atanmış, tamamlanmış, tüm bedeli tahsil edilmiş ve iadesi olmayan işler dahildir. Banka, reklam ve diğer işletme giderleri bu hesaba girmez. Ödeme bildirimi gecikirse özel bağlantı üzerinden sorgulama tekrarlanır.

Teklif ayrıntısındaki **Teklif SMS’i** satırı, talep alındı bildiriminden ayrı tutulur. SMS sağlayıcısının kabulü telefona teslimi doğrulamaz. Her yeni teklif sürümü için gönderim bir kez başlatılır. Zamanlanmış görev yalnızca başlatılmamış güncel bildirimleri kurtarır. Belirsiz bir sonucu tekrar göndermez. Önceki tekliflere geriye dönük mesaj gitmez.

**Tek kullanımlık SMS bağlantısı**

- Bağlantı 24 saat geçerlidir. Bağlantıya sahip kişi ilk kullanımı yapabileceği için mesajı başkalarıyla paylaşmayın. Müşteriye not bölümüne kişisel bilgi eklemeyin.
- Her teklif için 24 rastgele bayt üretilir. Bağlantıdaki gizli değer URL’nin `#` bölümündedir. İlk sayfa isteği ve önizleme isteği teklifi açmaz. Görünür sayfa bu değeri adres çubuğundan kaldırıp aynı kaynaktaki sunucuya POST ile iletir. Veritabanı yalnızca özeti saklar. İlk başarılı kullanımda bu özet silinir ve yalnızca aynı teklif için 30 dakikalık ayrı bir tarayıcı oturumu açılır.
- Bu oturumla kişisel iletişim bilgileri, diğer talepler veya kayıtlı kartlar alınamaz. Ödeme ayrı kart girişiyle başlar. Teklif değişir veya geri çekilirse erişim kapanır. Süresi dolan, kullanılmış ve eski bağlantılar için müşteri **Taleplerim** ekranından giriş yapabilir.
- Panelde **Görüntülendi** rozeti, müşterinin doğrulanmış hesabında veya SMS oturumunda fiyat satırının ekrana geldiğini gösterir. İlk ve son görüntüleme saatleri teklif sürümüne aittir. Bu kayıt müşterinin teklifi okuduğunu veya kabul ettiğini kanıtlamaz. Önizleme, arka plan sekmesi ve sırf listenin yüklenmesi görüntüleme sayılmaz.
- **Talepler → İncele → SMS bağlantısını yeniden gönder** aynı fiyatı ve ödeme kaydını korur. Yeni bağlantı oluşturulduğunda önceki bilet ve teklif oturumu kapanır. Gönderimler arasında en az 60 saniye vardır. Ödeme ekranı açılmışsa önce RNX Payment’tan güncel durum alınır. Banka yanıtı beklenirken, incelemedeki işlemlerde ve ödenen veya kapanan tekliflerde yeni bağlantı gönderilmez.

Önce RNX Payment D1 geçişlerini 0023’e kadar, bu uygulamadaki geçişleri 0023’e kadar uygulayın. RNX Payment’ı ve ardından hizmet Worker’ını güncelleyin. Eski kart ödemeleri ve önceden başlamış taslaklar kendi şartlarıyla devam eder. Yalnızca `RNX_SERVICE_FEE=1` açıksa eski zorunlu ödeme modeli çalışır. Esnek seçimler ve doğrulanmış tarayıcılar varken her iki ayarı da açık tutun.

`rnx_identities.member_id` hizmetler arasında sabit müşteri kimliğidir. Telefon numarası değişikliği ve hesap birleştirme otomatik yapılmaz. RNX Payment tarafındaki `customerId` yalnız doğrulanmış telefona özel Worker bağlantısından alınır. Gelecekte üyelik tablolarını `member_id` ile ilişkilendirin. Mevcut SMS ve kasa anahtarları, kimlik eşleştirme için de kullanılır. Anahtar değişiminden önce kayıtları yeni anahtarla eşleştirin.

Hizmet siteleri 60 saniyelik tek kullanımlık bilet aracılığıyla portalda doğrulanmış numarayı tanır. Çerezler yalnız kendi alan adında geçerlidir. Biletler oturum açamaz ve ödeme başlatamaz. Bir yıllık tarayıcı tanıma süresi ve 8 saatlik kart doğrulama süresi ilk SMS zamanından hesaplanır. `/taleplerim/` ayrı bir SMS oturumuyla korunur. **Hesabım** son 20 bağlantılı servis ödemesini gösterir. **Tüm tarayıcıları unut** hizmet doğrulamalarını kaldırır. Hesaptan çıkış o hesap oturumunu ve o tarayıcının hizmet doğrulamasını sonlandırır.

Cloudflare yayını için `migrations/0003-transport-orders.sql` dosyasını taşıma D1 veritabanına uygulayın. `PAYMENTS` hizmet bağlantısı `rainix-payment` Worker’ının `TowPayments` giriş noktasını kullanır. Ödeme projesinin taşıma şemasını ve giriş noktasını önce yayımlayın.

### İsteğe bağlı taşıma sigortası

#### RNX üzerinden poliçe tesliminde ödeme

Önce D1 veritabanına `0010-transport-insurance.sql` ve `0011-transport-policy-orders.sql` dosyalarını sırayla uygulayın. Aşağıdaki ayarı `TRANSPORT_INSURANCE_CONFIG` olarak kaydedin. `TRANSPORT_INSURANCE_KEY` ile yönetici erişimi hazır olmalıdır.

```json
{"enabled":true,"mode":"on_delivery","services":["cekici","yol-yardim","motosiklet-yol-yardim","motosiklet-yardim"]}
```

1. Müşteri sabit fiyatlı taşıma teklifine 490 TL’lik sigorta seçeneğini ekler. Garantili hizmette 1.800 TL taşıma ile 490 TL sigorta toplam 2.290 TL eder. Karttan yalnızca 1.000 TL alınır. 800 TL taşıma bakiyesi ve 490 TL poliçe bedeli kalır. Poliçe tesliminde tahsil edilen bedel kalan tutardan düşer. Eski ödeme bağlantıları oluşturuldukları fiyatı korur. Sigorta seçimi teminat başlatmaz.
2. RNX [taşıma panelinde](https://cekici.rnxyardim.com/admin/tasima/) ilgili takip numarasının **Sigorta siparişi** bölümünü açar. Sigortacı, onaylı koşullar, teminat sınırları, istisnalar ve aydınlatma bağlantısı girilir. Bu aşamaya kadar sipariş beklemededir. Müşteriye koşulların hazır olduğunu RNX bildirir.
3. Müşteri doğrulanmış numarasıyla [Taleplerim](https://rnxyardim.com/taleplerim/) sayfasında teklifin güncel sürümünü inceler. Satın almak isterse araç sahibinin kimlik numarasını girip koşulları onaylar. Kimlik numarası yalnız bu aşamada alınır, şifrelenir ve yöneticiye ayrı işlemle gösterilir. Poliçe teslimine kadar müşteri sigorta kısmını iptal edebilir.
4. RNX, taşıma başlamadan poliçenin sigortacı tarafından düzenlenmesini ve müşteriye teslimini sağlar. Panelde teslimi teyit etmek kimlik kaydını siler. İptal de kaydı siler. Teslimi tamamlanmamış kimlik kaydına erişim yedi gün sonunda kapanır. Saatlik görev süresi dolmuş kayıtları temizler.
5. Sigorta bedelini teslimde RNX ayrı tahsil eder ve panelde tahsilatı işaretler. Bu işaretleme karttan çekim yapmaz. Poliçe tutarı taşıma hakedişine, çekici tahsilatına veya kart indirimine dahil edilmez.

#### Koşulları önceden tanımlı peşin ödeme seçeneği

Yayından önce D1 üzerinde `migrations/0010-transport-insurance.sql` dosyasını uygulayın. Worker için saatlik `17 * * * *` tetikleyicisini tanımlayın. İlk kurulumda yalnızca sabit fiyatlı güzergâhlarda **Yakında · 490 TL** duyurusu görünür. Kimlik alanı açılmaz ve sepete prim eklenmez. Duyuruyu ve satışı tamamen kapatmak için `TRANSPORT_INSURANCE_CONFIG` değerini `{"enabled":false}` yapın.

Satışı yalnız acente ile kapsam, satış yetkisi, poliçenin yolculuktan önce düzenlenip müşteriye ulaştırılması, veri aktarımı ve iptal/iade akışı netleşince açın. Bu uygulama kendisi poliçe düzenlemez. Yönetici erişimi için `METRICS_ADMIN_SHA256` ve yalnız bu amaçla üretilmiş 32 rastgele baytın standart Base64 biçimini içeren `TRANSPORT_INSURANCE_KEY` gizli değişkeni gerekir. Anahtarı kaynak koduna yazmayın. Açık taleplerin kimlik kayıtları silinmeden anahtarı değiştirmeyin.

`TRANSPORT_INSURANCE_CONFIG` bir JSON metnidir. `enabled` değeri `true` olmalıdır. `services` dizisine yalnızca sigortacının kabul ettiği hizmetleri ekleyin (`cekici`, `yol-yardim`, `motosiklet-yardim`, `motosiklet-yol-yardim`). `provider` şirket veya acente unvanıdır. `details` alanına teminat, limit, istisnalar ve başlangıç koşullarını içeren onaylı kısa metni girin. `termsUrl` ürün koşullarına, `privacyUrl` kimlik bilgilerinin işlenmesi ve aktarımına ilişkin aydınlatmaya açılan HTTPS adresleridir. Eksik ayarlar satışı kapalı tutar.

Kullanıcı seçimiyle toplam 490 TL artar. Kart indirimi, çekici hakedişi ve komisyon hesabı yalnız taşıma tutarına uygulanır. Araç sahibinin T.C. kimlik numarasının biçimi ve kontrol basamakları sınanır. Nüfus veya araç sahipliği sorgusu yapılmaz. Numara ödeme, SMS ve e-posta hizmetlerine iletilmez. Siparişe bağlı AES-GCM ile şifrelenir. [Taşıma panelinde](https://cekici.rnxyardim.com/admin/tasima/) kesinleşen taleplerde **Sigorta işlemleri** üzerinden gösterilebilir. Acente ile güvenli kanaldan işlem yapın. Poliçenin müşteriye iletildiğini doğruladıktan sonra kaydı tamamlayın. Bu işlem veya iptal şifreli numarayı siler. Tamamlanmayan ödeme için 24 saat, kesinleşmiş sipariş için 7 gün sonunda erişim kapanır. Saatlik görev süresi dolmuş kayıtları temizler ve açık kalan ödeme bağlantılarını kapatır.

### Taşıma için SMS doğrulaması

Taşıma sitelerinde teklif ve kampanya formları, geri arama talebi ve ödeme seçeneklerine geçiş için ilk doğrulama Türkiye cep numarasına gelen altı haneli kodla yapılır. Fiyat hesaplanırken ve genel iletişim formunda SMS gönderilmez. Aynı sipariş için sayfa yenileme, kartı tekrar deneme, ödeme yöntemini değiştirme ve banka sonucu kod gerektirmez.

Başarılı doğrulama sonrasında `__Host-rainix-mobile` çerezi yalnız o sitenin HTTPS adresinde kullanılır. Çerezde son geçerlilik zamanı, rastgele bir değer ve sunucu imzası bulunur. Telefon numarası ve kod çereze yazılmaz. Sunucu her yeni talepte imzayı site ve girilen numarayla yeniden doğrular. Çerez son başarılı kullanımdan itibaren 365 gün geçerlidir. Başka numara doğrulanırsa çerez yenilenir. Çerez silinir veya süresi dolarsa yeni talepte SMS gerekir. Çerez olmadan da mevcut siparişin güzergâh düzeltmesi aynı numarayla ilk ödeme adımından itibaren 10 dakika içinde yapılabilir.

### Taşıma teklifini değiştirme ve iptal

Önce ödeme projesinin `0006_tow_cancellations.sql` geçişini ve `cancel` işlemini, ardından `METRICS_DB` için `migrations/0005-transport-closed.sql` dosyasını ve site kodunu yayımlayın. Düzenleme, ödeme bağlantısını kapatır ve iki konumu korur. İptal bağlantıyı kapatıp alanları sıfırlar. Bankadan yanıt beklenirken sonuç kesinleşene kadar düzenleme ve iptal durur. Onaylı siparişler bu işlevlerle iptal edilemez. Sipariş alındığında form ve ödeme oturumu temizlenir, numara ile son tutar gösterilir.

Önce ödeme Worker’ında Organik gönderici başlığını, `ORGANIK_API_TOKEN` gizli değerini ve `TowPayments.sendCode` işlevini hazırlayın. `METRICS_DB` üzerinde `migrations/0004-transport-sms.sql` dosyasını uygulayın. `teknik-is` Worker’ına en az 32 rastgele bayttan üretilmiş ayrı bir `TRANSPORT_SMS_SECRET` gizli değeri ekleyin. Bu anahtar değiştiğinde bekleyen kodlar geçersiz olur.

Kod 5 dakika geçerlidir. En fazla 5 denemeye izin verilir. Aynı numaraya yeni kod için 60 saniye beklenir. Saatte numara başına 5, IP başına 15 ve tüm taşıma sitelerinde dakikada toplam 40 gönderim sınırı vardır. Geçici doğrulama tablosunda telefon, IP ve kodun yalnız anahtarlı özetleri tutulur. Bir saatten eski kayıtlar sonraki kod isteğinde temizlenir. Testler yerel veritabanı ve sahte SMS sağlayıcısı ile çalışır.

## Çekici iş ortaklığı

36 çekici ve yol yardım ana sayfası [başvuru formuna](https://cekici.rnxyardim.com/cekici-basvuru/) yönlendirir. Bölge bağlantılarındaki `bolge` yalnız haritanın ilk konumunu belirler. Başvuran hizmet noktasını kendisi seçer. Araç sahibi veya firma seçimi her sayfada değiştirilebilir.

| Reklam | Başlık | Önerilen metin |
| --- | --- | --- |
| [Instagram](https://cekici.rnxyardim.com/cekici-basvuru/instagram/) | Çekicinizle RNX Yardım’a katılın | Adana veya Mersin’de kendi çekicinizle mi çalışıyorsunuz? Hizmet noktanızı haritada seçin, telefonunuzu doğrulayın. İş ortaklığı koşullarını görüşmek için sizi arayalım. |
| [Facebook](https://cekici.rnxyardim.com/cekici-basvuru/facebook/) | Çekici firmanız için iş ortaklığı | Adana ve Mersin’de çalışan çekici firmalarını RNX Yardım’a davet ediyoruz. Firma adınızı ve hizmet noktanızı paylaşın. Filonuzun hizmet verdiği bölgeleri ve çalışma saatlerini telefonda görüşelim. |

Yeni kurulumda `METRICS_DB` için `migrations/0006-transport-partners.sql` dosyasını çalıştırın. Ödeme Worker’ındaki SMS hizmeti `basvuru` türünü desteklemelidir. Müşteri ve başvuru kodları birbirinin yerine kullanılamaz. Aynı tarayıcıda önceden doğrulanmış numara için mevcut doğrulama geçerlidir. Numara hangi biçimde girilirse girilsin tüm kanallarda tek kayıt açılır.

[Başvuru yönetimi](https://cekici.rnxyardim.com/admin/tasima/?basvurular=1) taşıma paneliyle aynı yönetici girişini kullanır. İletişim ve konum bilgileri yalnızca yetkili inceleme için kayıt altına alınır. Resend, bildirimi `LEAD_TO_EMAIL` adresine iletir. İletim onayı alınamayan kayıtları buradan tekrar gönderebilirsiniz. İşlem sonunda başvuru sahibi otomatik olarak hizmet sağlayıcısı yapılmaz. Takip durumu değişiklikleri arama ekibi içindir.

## RNX Yardım operasyon merkezi

Ana portalda konuma göre bölge önerisi, ihtiyaç metninden hizmet bulma ve uygulamayı ana ekrana ekleme seçenekleri bulunur. Konum izni tercih üzerine alınır. Varsayılan ihtiyaç eşleştirmesi tarayıcıda çalışır. Hizmet sayfalarındaki iletişim ve yazılı teklif formları aciliyet, telefonla geri arama, randevu tercihi ve isteğe bağlı bir dosyayı destekler. Randevu saatini ekip teyit eder. Yazılı taslak aynı sekmede 30 dakika kalır. Gönderim ve “Taslağı sil” bu kaydı temizler. Çevrimdışı ekranda yalnızca yardım hattı görünür.

| Adres | Kullanım |
|---|---|
| [Yönetim](https://admin.rnxyardim.com/) | Mevcut `admin` kullanıcısı ve sayaç parolası ile girilir. Yönetim parolasının SHA-256 özeti `METRICS_ADMIN_SHA256` Worker secret değeridir. |
| [Taleplerim](https://rnxyardim.com/taleplerim/) | SMS ile giriş, talep takibi, ekibin paylaştığı son konum, WhatsApp, tamamlanan işe tek değerlendirme ve arkadaş daveti |
| [İş ortağı](https://rnxyardim.com/is-ortagi/) | SMS ile başvuru, belge, müsaitlik, iş teklifi kabul veya ret, durum, canlı konum ve hakediş takibi |
| [Kilometre tarifesi](https://cekici.rnxyardim.com/admin/tasima/) | Taşıma satın alma ekranında uygulanan mevcut tarife |

### İş akışı

1. Yönetimde **Ekipler** bölümünden başvuru ve belgeyi inceleyin. Telefon teyidinin ardından ekibi onaylayın. Onaylı ekip kendi profilindeki müsaitliği sekiz saat için açar. Bir telefon aynı hizmete bir kez başvurabilir. Ekip bildirimleri panel açıkken çalışır. Arka planda sürekli bildirim gönderilmez.
2. **Tarifeler** bölümünde hizmet ve bölgeyi seçin. Yazılı teklif tahmini başlangıç bedeli ile miktar × birim bedelinin toplamıdır. Başlangıçta iki bedel de sıfırdır ve tahmin gösterilmez. Komisyon varsayılan olarak sıfırdır. Tarife güncellemeleri önceki işleri değiştirmez. İsteğe bağlı en yakın ekibe teklif özelliği başlangıçta kapalıdır. Açıldığında iş konumuna kuş uçuşu 40 km içinde, aynı hizmet için onaylı ve müsait bir ekibe teklif gider. Bu mesafe çekici güzergâh hesabını değiştirmez. Reddedilen teklif sıradaki uygun ekibe geçer.
3. **Talepler** bölümünde kaydı açıp görüşme notu ekleyin, fiyatı ve randevuyu teyit edin, ekibe iş iletin. Ekip kabul etmeden iletişim bilgisi ve tam konum göremez. Ekip konumunu izinle, açık ekrandan paylaşabilir. İki dakikadan eski veri haritada gösterilmez. İş adımlarını ekip günceller. Tamamlanma onayı yöneticidedir.
4. **Finans** tahsilat ve hakedişi izler. Ödendi işaretlemek banka transferi başlatmaz. Bir işin hakedişi atanmış, tamamlanmış ve tahsil edilmiş olması halinde işaretlenebilir. **Tarifeler** içinden ilk hizmet ve arkadaş daveti kuponları tanımlanabilir. İndirim doğrulanmış açık bir servis talebine yönetici tarafından uygulanır. Kartla ödenmiş veya ödeme yöntemi kesinleşmiş taşıma bedeline ek indirim uygulanmaz.
5. Müşteri hesabı doğrulanmış cep telefonu ile açılır. Giriş SMS’i sipariş doğrulamasından ayrıdır. Oturum sekiz saatlik güvenli HttpOnly çerez kullanır. Önceden doğrulanmamış taleplerin müşteriye açılması için ayrıca form sonunda verilen altı haneli takip numarası gerekir. Müşteri tamamlanmış hizmete puan verebilir. Yönetici onayladığında yorum isimsiz yayımlanır. Yayımdan önce kişisel bilgi kontrolü yapın.
6. **Reklam ve SEO** aylık kanal maliyetini, sipariş ve tahsilatları, yaklaşık 10 km hücrelerde talep yoğunluğunu, tarayıcı performans göstergelerini ve içerik benzerlik raporunu gösterir. Benzerlik taraması ana içerikteki beş kelimelik dizilerin Jaccard oranını karşılaştırır. %75 ve üstünde eşleşme raporlanır. Bu ölçüm Google dizin durumunu göstermez. Kimlikler bağlandıktan sonra yönetici Search Console’a site haritalarını gönderebilir, tek sayfa veya bütün sayfalar için denetim başlatabilir. Toplu işlem boyunca sekmeyi açık tutun.

### Kurulum ve sınırlar

Üretimde `migrations/0007-operations.sql` dosyasını önceki geçişlerin ardından `METRICS_DB` üzerinde uygulayın. Cloudflare’daki `admin.rnxyardim.com` için proxied DNS ve uygulamaya bağlı wildcard Worker rotası gerekir. `PAYMENTS` servisi `giris` SMS amacını desteklemelidir. Yeni iş ortağı başvuruları sistemin mevcut Resend ayarlarıyla bildirilir. Yönetim, müşteri ve iş ortağı ekranları dizine kapalıdır.

Dosyalar D1 içinde parçalar halinde saklanır. Talep için bir görsel veya kısa video, başvuru için bir PDF veya görsel kabul edilir. Dosya başına 4 MiB, UTC günü başına 24 MiB, toplam yükleme için 700 MiB sınırı vardır. Yönetici erişimi 30 günle sınırlıdır. Otomatik kalıcı silme görevi etkin değildir. Saklama ve silme takvimini işletmenin veri politikası ile ayrıca belirleyin. Kimlik ve banka bilgileri yüklenmemelidir. `AI` Workers AI bağlantısı izinli hizmet önerileri, fotoğraf değerlendirmesi ve RNX Asistan için kullanılır. Hizmet önerisi için günlük sınır 40 istektir. Görüşme özeti yerel olarak hazırlanır.

### Taleplerim ekranına giriş

Sipariş kodu ile hesap giriş kodunun 60 saniyelik yeniden gönderim süreleri ayrı işler. Numaraya saatte en fazla beş doğrulama SMS’i gönderilir. Kullanıcı aynı sekmeyi yenilediğinde sunucu, geçerli giriş kodunun kalan süresini şifreli bir anahtarla geri yükler. Anahtar en fazla beş dakika geçerlidir ve tek başına oturum açmaz. Giriş kodu tek kullanımlıktır. Eski taşıma kayıtları, telefon doğrulandıktan sonra tarih ve takip numarasıyla ayrı bir bölümde gösterilir.

### Takip numarası ve bilgilendirme SMS’i

Üretimde önce ödeme Worker’ının özel `TowPayments.sendReceipt` bağlantısını yayımlayın. Ardından `0007-operations.sql` sonrasında `migrations/0008-tracking.sql` dosyasını uygulayıp teknik hizmet Worker’ını yayımlayın. Geçiş, eski numaraları eşleştirme için korur ve önceki kayıtlara SMS göndermez.

Hizmet, iletişim, geri arama, taşıma siparişi ve iş ortaklığı kayıtları ortak bir havuzdan rastgele altı rakam alır. Ekranda, SMS ve e-postada takip numarası `RNX-123456` biçiminde gösterilir. Takip alanı aynı altı rakamı tek başına da kabul eder. Numara aynı kaydın tekrarında değişmez. Tek başına müşteri paneline giriş yetkisi vermez. Sipariş onayı kart ödemesi kesinleşince veya hizmet sonunda ödeme seçimi kaydedilince gönderilir. Sadece fiyat hesaplama, başarısız ödeme, iptal veya aynı kaydın yeniden açılması yeni bir onay SMS’i oluşturmaz.

Kayıt onayları mevcut Organik SMS gönderici başlığını kullanır. Geçerli Türkiye cep telefonu bulunmuyorsa ekranda ve işletmeye giden e-postada takip numarası yer alır. Bildirimler telefon başına saatte beş ve tüm sistemde dakikada kırk gönderim ile sınırlıdır. Yönetim ekranındaki sağlayıcı kabulü telefonun mesajı aldığı anlamına gelmez. Yanıt belirsiz kalırsa ikinci kez ücretli mesaj gönderilmez ve talep korunur.

### İsteğe bağlı bağlantılar

Cloudflare Worker değişkenlerini ve gizli anahtarlarını aşağıdaki adlarla tanımlayın. Yetki bilgilerini depoya kaydetmeyin.

| Bağlantı | Ayarlar |
|---|---|
| Google Ads | `GOOGLE_ADS_ID` ile `GOOGLE_ADS_PHONE_LABEL`, `GOOGLE_ADS_WHATSAPP_LABEL`, `GOOGLE_ADS_LEAD_LABEL` ve `GOOGLE_ADS_PURCHASE_LABEL` |
| Google Ads maliyeti | `ADS_CUSTOMER_ID`, `ADS_DEVELOPER_TOKEN`, `ADS_CAMPAIGN_IDS` (virgülle ayrılmış sayısal kampanya kimlikleri), gerektiğinde `ADS_MANAGER_ID` ve `ADS_API_VERSION`. OAuth için `ADS_CLIENT_ID`, `ADS_CLIENT_SECRET`, `ADS_REFRESH_TOKEN` veya geçici `ADS_ACCESS_TOKEN`. TRY hesapları desteklenir. Getirilen aylık tutarı yönetici kontrol edip kaydeder. Elle giriş her zaman mümkündür. |
| Meta | `META_PIXEL_ID` ve gizli `META_CAPI_TOKEN`. Reklam izni ile tarayıcı ve sunucu olayları aynı olay kimliğini kullanır. Meta’ya gönderilen dönüşümlerde IP ve tarayıcı bilgisi bulunur. |
| Search Console | `sc-domain:rnxyardim.com` mülküne yetkili `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET` ve `GSC_REFRESH_TOKEN` veya geçici `GSC_ACCESS_TOKEN`. Site haritası gönderimi için yazma izni gerekir. |

`npm run build:cloudflare` katalog ve testleri çalıştırır, Worker paketini ve yönetim raporunu üretir. `test/operations.test.js` dış servisleri taklit ederek giriş, müşteri ve iş ortağı yetkileri, atama, tahsilat, Google sorguları, dosya erişimi ve fotoğraf iznini sınar.

### RNX-Yardım-Agent ve üyelikler

Önce `METRICS_DB` üzerinde `migrations/0009-assistant.sql` dosyasını ve ödeme Worker’ında `assistant` türündeki sabit bildirim şablonunu yayımlayın. Mevcut AI, D1 ve PAYMENTS bağlantıları kullanılır. Eski fotoğraf izinleri yalnızca yönetici değerlendirmesi içindir. Geçmiş notlar müşteriye açılmaz.

- İletişim ve teklif formunda yeni izin veren müşteri cep telefonu kullanır. İlk analiz yalnızca açıklama ve seçili fotoğrafla yapılır. Video incelenmez. Taşıma siparişinde hizmet türü ve isteğe bağlı soru kullanılır. Sipariş kesinleşmeden veya geri arama talebi kaydedilmeden analiz başlamaz.
- Müşteri SMS ile giriş yapar. Henüz doğrulanmamış talebini takip numarasıyla hesabına ekler. SMS bağlantısındaki numara yalnızca talebi seçer. Tek başına erişim sağlamaz. Asistan yanıtı, teknik gözlem ve görüşme önerisi yönetici panelinde görüntülenir. Atanan ekip yalnızca kabul ettiği ve halen yürüttüğü işin teknik özetini alır.
- Sohbette mesaj başına bir fotoğraf veya en çok 30 saniyelik, 25 MB boyutunda bir video seçilebilir. Tarayıcı fotoğrafı veya videodan seçtiği üç kareyi en fazla 550.000 baytlık bir JPEG olarak gönderir. Sohbet videosu ve sesi yüklenmez. Sohbet fotoğrafları için erişim 30 gündür. Eski sohbet fotoğrafları bir sonraki fotoğraf yüklemesinde temizlenir. Metin geçmişi kayıtlı kalır. Son altı soru ve yanıt, yeni mesajla birlikte modele iletilir. İletişim ve konum alanları eklenmez.
- Günlük sunucu koruma sınırları ücretsiz kullanımda 100 metin ve yöneticiyle ortak 10 görsel, ücretli kullanımda ayrı olarak 2.000 metin ve 500 görseldir. Yanıt alınamayan işlemler üyelik hakkı tüketmez. Hazır yanıt için bir SMS gönderimi ayrılır. Numara başına saatlik sınır doğrulanmamış taleplerde 5, doğrulanmış taleplerde 20 bildirimdir. Belirsiz SMS sonuçları ücretli tekrarları önlemek için yeniden gönderilmez. SMS durumu yanıtın yanında yöneticiye gösterilir.
- Model yanıt veremezse hizmet talebi korunur. Müşteri sohbetten yeniden deneyebilir. SMS’e özel mesaj, fotoğraf veya erişim anahtarı eklenmez.

#### Kullanım ve ödeme akışı

Müşteri `/taleplerim/` ekranında kalan haklarını ve paketleri görür. Haklar doğrulanmış cep telefonu üzerinden tüm taleplerde ortaktır. Her yanıt için bir mesaj ve kullanıldıysa ilgili medya hakkı düşer. Sınırların biri dolduğunda yeni yapay zekâ mesajı için ek paket gerekir. Servis talebi, geçmiş ve takip erişimi devam eder.

| Paket | Dönem | Mesaj | Fotoğraf | Video |
| --- | --- | ---: | ---: | ---: |
| Ücretsiz | Hesap başına bir kez | 10 | 3 | 1 |
| Plus | 79 TL / ay | 60 | 15 | 4 |
| Plus+ | 149 TL / ay | 150 | 40 | 10 |
| Altın | 299 TL / ay | 400 | 100 | 25 |

1. RNX Payment veritabanına sırasıyla `0028_membership_provider.sql` dahil tüm geçişleri uygulayın. RNX Yardım’ın `METRICS_DB` veritabanında `0023-offer-followup.sql` sonrasında `PRAGMA table_info(ops_memberships)` ile sütunları kontrol edin. `renewal_provider` yoksa `migrations/0024-membership-provider.sql` dosyasını bir kez uygulayın. Önce RNX Payment’ı, sonra RNX Yardım’ı yayımlayın. Eski sohbetler geriye dönük sayılmaz. İlk ön değerlendirme de kotadan düşer. Doğrulanmamış bir form ücretli hak tüketemez.
2. Üyelik fiyatını hem `src/membership.js` hem de RNX Payment içindeki `src/memberships.js` denetler. RNX Payment, başlangıçta yalnızca bir aylık satın alıma izin verecek şekilde `RNX_SUBSCRIPTIONS=1` ile çalışır. Yalnız sağlayıcı doğrulamasından geçmiş ve tutarı eşleşen tahsilat hak tanımlar. Tarayıcıdan gelen ödeme durumu kabul edilmez.
3. Kart saklama ve otomatik yenileme için RNX Payment kurulum belgesindeki sağlayıcı yetkileri, kasa anahtarı ve ayrıca kullanıcı onayı gerekir. RNX Yardım tarafında kart numarası, güvenlik kodu veya kart belirteci tutulmaz. Otomatik yenileme kapatılınca doğrulanmış dönem geçerliliğini korur.
4. Dönem sonu Türkiye saatine göre bir takvim ayıdır. Tek seferlik ödeme açıksa ve paket hakkı tükenmişse daha yüksek pakete geçilebilir. Otomatik yenileme varsa önce kapatılır. Tam ücret, yeni dönem ve hakların devretmeyeceği ödeme öncesinde gösterilir. İptal edilen veya başarısız olan yükseltme önceki dönemi korur.

#### Ödeme ekranına geçiş

RNX Payment tarafında `0029_checkout_prefill.sql` geçişi ve özel `TowPayments.prefill` bağlantısı gerekir. Müşteri **Taleplerim** içinden ödeme ekranını ayrı sekmede açtığında doğrulanmış telefon ve varsa müşterinin talebindeki iletişim bilgileri ve adresi tek kullanımlık bir biletle aktarılır. Bilet POST ile iletilir. Ödeme sayfası yalnız eksik zorunlu bilgileri ister. E-posta yoksa ödeme için `info@rnxyardim.com` kullanılır. Bilet üretilemezse normal ödeme formu açılır. SMS ile açılan kısıtlı teklif ekranı müşteri profiline veya kayıtlı kartlara erişmez.

#### Kartı saklayan kuruluş ve yenileme onayı

Portal, özel `PAYMENTS.membership` bağlantısında `renewalProvider: "auto"` ile yeni talimatlar için sağlayıcıyı ve uygun paketleri sorar. RNX Payment’ın bildirdiği sağlayıcı destekleniyorsa ve paket koduyla kuruş tutarı eşleşiyorsa kullanıcı kart saklamayı ve aylık tahsilatı ayrıca onaylayabilir. Tek seferlik ödeme bağımsızdır. Sağlayıcı bilgisi eksik, eski veya desteklenmeyen bir yanıt otomatik yenilemeyi açamaz.

- **PayTR** için RNX Payment tarafında `RNX_MEMBERSHIP_PROVIDER=paytr` seçilir. Hesabın kart saklama ve tekrarlayan Non3D tahsilat yetkileri doğrulanıp RNX Payment kurulumu tamamlandığında ilk ödeme 3D Secure ile, sonraki uygun çekimler kayıtlı kartla yapılır. RNX Yardım’da `RNX_VAULT_ORIGIN` gerekmez.
- **RNX Payment kart kasası** için `RNX_MEMBERSHIP_PROVIDER=rnx` seçilir. Her iki sistemde `RNX_VAULT_ORIGIN` tam olarak `https://kasa.payment.rnxyardim.com` olmalıdır. Bankanın ilk ödemede kullanacağı HTTPS doğrulama adreslerini `RNX_VAULT_CHALLENGE_ORIGINS` ile sınırlayın.

Onay kutusu başlangıçta boştur. Ekranda görülen sağlayıcı onay sırasında değişirse paket yeniden seçilir. Portal, sağlayıcıyı siparişle birlikte kaydeder. Yalnızca otomatik talimatı başlatan özel istekte sağlayıcı kodu ile SMS oturumunda doğrulanmış telefon iletilir. Ağ kesintisinde aynı sipariş anahtarı ve aynı sağlayıcı kullanılır. Sağlayıcı kaydı bulunmayan eski otomatik talimatlarda yalnızca durum sorgulanabilir veya talimat iptal edilebilir.

Müşteri yenilemeyi **Taleplerim** üzerinden kapatabilir. Sonucu belirsiz tahsilat için ikinci bir sipariş açılmaz. Tek seferlik ödemeye geçmek için henüz işleme alınmamış ilk bağlantı iptal edilir ve yeni ödeme için onay alınır.

**Ödenmediyse yeniden dene** ilk üyelik ödemesini RNX Payment üzerinden sorgular. POS önceki işlemi kapattıysa paket yeniden seçilir. Ücret ve otomatik yenileme onayları yeni siparişe aktarılmaz. Ekranı kapatmak, bağlantının süresinin dolması veya bir ağ hatası yeni tahsilat için yeterli değildir. Yenileme dönemlerinde ayrı tahsilat takvimi korunur.

**Kartlarım** ekranında bağımsız RNX kasası yalnız özel bağlantı izin verdiğinde görünür. Doğrulanmış hesap, tek kullanımlık bileti POST ile kasanın ayrı sayfasına gönderir. Kart eklemek ödeme veya otomatik yenileme başlatmaz. Portal yalnız maskeli kart listesini ve silme için gereken kimlikleri alır.
