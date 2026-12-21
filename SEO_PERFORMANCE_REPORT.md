# SEO ve Performans Raporu

**Tarih:** 2026-12-19

## Bulgular

- 117 aktif bölgesel yayın katalogda doğrulandı; otomatik denetimde 443 indekslenebilir sayfa bulundu.
- Canonical, robots, title, description veya H1 sorunu: 0.
- Yinelenen title: 0; yinelenen description: 0; benzer yüksek n-gram çifti: 0.
- Kampanya ve partner sayfa tipleri `isIndexable=false` olarak işaretlenmiş, sitemap dışı ve `noindex,follow` alıyor.
- Alternatif alan adları ve eski yol 301/308 ile korunuyor.
- `rnxyardim.com` bu çalışma oturumunun ağ çözümünde çözülemedi; Worker yayını Cloudflare'da başarılı olsa da canlı HTTPS yanıt doğrulaması yapılamadı.
- Cloudflare DNS API’siyle `rnxyardim.com` zone’u okunabildi. Apex `AAAA 100::` proxied kaydı ve `teknik-is` Worker’ın custom domain bağlantıları görüldü.
- MX, SPF, DMARC ve DKIM kayıtları bulunamadı; müşteri e-postası bu çalışma kapsamında değiştirilmemiştir.
- Search Console/GSC erişimi bulunmadığından performans, indeksleme, URL Inspection ve CWV raporları doğrulanamadı.

## Uygulanan kod değişiklikleri

- `src/pages.js`: Kampanya ve partner sayfalarını indekslenmez olarak ayarladı.
- `src/edge.js`: HTML için kontrollü CDN cache, robots/sitemap için ayrı TTL, statik dosyalar için uzun TTL ve immutable statik paket başlığı ekledi.
- `src/render.js`: Ana ve yan görseller için `width`, `height`, `decoding`, eager/lazy ve font preload değerlerini ekledi.
- `scripts/seo-audit.js`: 443 indekslenebilir sayfa için canonical, title, description, H1, robots ve benzerlik denetimi ekledi.
- `package.json`: `npm run seo:audit` komutunu ekledi.

## Öncelikler / kalan riskler

- Cloudflare Workers Build ile 30.4 MB/1218 asset paketi derlenip yüklendi; `981d74ca` sürümü production'da %100 trafiğe dağıtıldı.
- Build `main` dalına bağlandı ve otomatik production deploy açık. Preview deployments kapalı bırakıldı.
- Search Console/GSC ve CrUX verisi olmadan gerçek indeksleme ve CWV tespiti yapılamaz.
- Kampanya URL’leri noindex olsa da Analytics ve dönüştürme akışları mevcut testlerle korunuyor.
- Görsellerde responsive `srcset/sizes` henüz eklenmedi; mevcut tek kaynağın WebP olması korunuyor.
- Sabit URL kullanan statik dosyalar 5 dakika tarayıcı / 1 saat CDN süresiyle yeniden doğrulanır; yalnız gerçek hashli URL’lerde immutable cache kullanılabilir.

