# Dilsaz teknik hizmet siteleri

Tek Node.js uygulaması her istekte tam alan adını katalogda arar. İçerik hizmetten, konum bölgeden ve iletişim numarası işletme kaydından gelir. Yayındaki yedi ana adres Adana merkez içindir. Başlangıçtaki sekizinci adres, motosiklet yol yardımının yazım alternatifidir.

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
curl -sS -H 'Host: cekici.dilsaz.com' 'http://127.0.0.1:8080/?utm_source=google&gclid=ornek'
curl -I -H 'Host: motorsiklet-yol-yardim.dilsaz.com' 'http://127.0.0.1:8080/?utm_medium=cpc&fbclid=ornek'
curl -I -H 'Host: bilinmeyen.example.net' http://127.0.0.1:8080/
```

Sırasıyla HTML, doğru yazımlı HTTPS adresine sorguyu koruyan `308` ve `404` beklenir. Sunucu yalnız `Host` başlığını kullanır. Dışarıdan gelen `X-Forwarded-Host` değerleri yayın seçimini değiştiremez.

## Katalog

| Dosya | Düzenlenecek bilgiler |
| --- | --- |
| `catalog/business.json` | İşletmenin görünen adı ve ülke kodlu ortak telefon. |
| `catalog/services.json` | Hizmet kimliği, ad, başlık, açıklama, görsel ve alternatif metni, tema rengi, talep bilgileri, SSS ve WhatsApp şablonu. |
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

Ardından `publications.json` dizisine `{"id":"gider-adana","domain":"gider.dilsaz.com","service":"gider-acma","region":"adana-merkez","status":"draft"}` ekleyin. `npm run preview -- gider-adana` ile hizmete özel sayfayı görüntüleyin.

### Başka bir alan adı veya alternatif adres ekleme

Sahip olduğunuz ikinci ana alan adı için yayın kaydının `domain` değerini kullanın. Örneğin `tasima.example.net` yerine `example.net` yazmanız aynı yayın şablonunu kök alan adında çalıştırır. Aynı içeriğin yalnızca tek ana adresi varsa diğer adları `aliases` dizisine ekleyin. Örneğin `"aliases":["www.example.net","eski.example.net"]`. Her alternatif, yol ve tüm sorgu parametrelerini koruyarak ana adrese kalıcı yönlenir. Her adın ayrıca Komuta alan adı, DNS ve HTTPS kurulumu gerekir.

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

`business.json` içindeki `phone` değerini ülke koduyla güncelleyin. Örneğin `+90 542 531 88 56` değeri bütün yayınlarda `tel:+905425318856` ve `https://wa.me/905425318856` üretir. WhatsApp bağlantısına yayının hazır mesajı eklenir. İşletme adını aynı dosyanın `name` alanında değiştirebilirsiniz.

## Komuta üzerinde ilk yayın

1. Komuta'da **teknik-is** projesini elle oluşturun. Depo kökündeki `komuta.yaml` bu projeyi hedefler. Yayın planında bir web uygulaması, yedi ana alan adı ve bir alternatif bulunur.
2. Tek uygulamanın kaynağını **dilsaz-com/teknik-is**, dalını **main** seçin. Komuta Stack ile kuruyorsanız depodaki `komuta.yaml` dosyasını kullanın. Konsoldan elle kuruyorsanız aynı dosyadaki ayarları kullanın. İki yöntemden birini uygulayın.
3. Derleme bağlamı depo kökü, derleme dosyası `Dockerfile`, HTTP portu **8080**, erişim herkese açık, otomatik dağıtım `main` için açıktır. Seçilen paket **dz-dev**, 0,5 CPU ve 1 GiB RAM'dir. Hazırlık ve canlılık kontrolleri TCP 8080 kullanır. Konteynerin her derlemesinde katalog doğrulaması ve HTTP testleri çalışır.
4. Katalog ve görseller imajla birlikte yayımlanır. Form gönderimi, ziyaretçi veritabanı veya yazılabilir uygulama dizini yoktur. Bu sürüm Storage Volume istemez.
5. Derlemenin başarılı ve servisin hazır olduğunu kontrol edin. Alan adlarını aynı uygulamaya bağlayın ve her ad için Komuta'nın gösterdiği DNS hedefini ve varsa sahiplik doğrulama kaydını alın.

### Yeni bir yayını canlıya alma

| Aşama | İşlem ve doğrulama |
| --- | --- |
| Katalog | Taslağı yerelde önizleyin. Gerçek tam alan adını seçin, `status` alanını `active` yapın, `npm run validate` ve `npm test` çalıştırın. |
| Komuta | Yeni ana adı ve varsa alternatifleri `komuta.yaml` içindeki `domains` listesine `hostname` ile ekleyin. Her birinde `service: teknik-is` kullanın. Değişiklikleri `main` dalına kaydedin. Otomatik uygulama derlemesine ek olarak alan adlarını mevcut Stack revizyonuna uygulayın veya aynı uygulamanın alan adı ekranında tanımlayın. |
| Cloudflare DNS | İlgili ana alan adının bölgesini açın. Komuta'nın her ad için verdiği **gerçek kayıt türünü, adını ve hedefini** girin. Bir sahiplik kaydı gösteriliyorsa onu da aynen ekleyin. CNAME hedefinde protokol veya yol kullanmayın. İlk doğrulamada trafik kaydını **DNS only** tutun. Başka bir ana alan adı için o alanın kendi DNS bölgesinde işlem yapın. |
| HTTPS | Komuta'da alan adı doğrulamasını yenileyin, sertifikanın hazır olmasını bekleyin. Ana ve alternatif adları HTTPS üzerinden ayrı ayrı kontrol edin. Alternatif ad, HTTPS bağlantısı kurulduktan sonra yönlendirir ve kendi geçerli sertifikasına ihtiyaç duyar. |
| Reklam kontrolü | Parametreli ana sayfanın 200, alternatifin 308 verdiğini kontrol edin. Ana sayfanın başlık, bölge ve temiz canonical bilgisini, arama numarasını, hazır WhatsApp mesajını, `/robots.txt` ve `/sitemap.xml` çıktısını doğrulayın. |

```sh
curl -I 'https://cekici.dilsaz.com/?utm_source=google&gclid=ornek'
curl -I 'https://motorsiklet-yol-yardim.dilsaz.com/?utm_source=instagram&fbclid=ornek'
curl -fsS https://cekici.dilsaz.com/robots.txt
curl -fsS https://cekici.dilsaz.com/sitemap.xml
```

Telefon ve WhatsApp tıklamalarında tarayıcı `window.dataLayer` dizisine sırasıyla `phone_click` ve `whatsapp_click` gönderir. Her olayda `publication_id`, `service_id` ve `region_id` bulunur. Etiket yöneticisinde bu adları özel olay tetikleyicisi olarak kullanabilirsiniz. Başlangıç sürümünde üçüncü taraf ölçüm betiği yoktur.
