# Performans Ölçüm Raporu

**Tarih:** 2026-12-19
**Yöntem:** Yerel Playwright mobil/desktop benzeri tarayıcı ölçümü; canlı Cloudflare URL’leri DNS nedeniyle ulaşılamadı.

## Sonuç

| URL | Ölçüm tipi | Cihaz/ağ | LCP | INP | CLS | HTML boyutu | Durum |
|---|---|---|---:|---:|---:|---:|---|
| `http://127.0.0.1:8080/` (Adana çekici önizleme) | Laboratuvar, local | Chromium | Ölçülmedi | Ölçülmedi | 0 (tespit edilen layout-shift API sonucu) | 17.173 byte transfer | Ön/sonra canlı karşılaştırması yok |

## Önce/sonra

Canlı `rnxyardim.com` DNS’ine bu oturumdan ulaşılamadığı için başlangıç Lighthouse, PageSpeed/CrUX, gerçek kullanıcı LCP/INP/CLS ve canlı TTFB ölçümleri alınamadı. Kod değişiklikleri ile kaynak boyutları arasında canlı bir before/after karşılaştırması uydurulmadı.

Yerel önizleme kaynakları:

- CSS: 32.497 byte
- DM Sans font: 72.096 byte
- Barlow Condensed font: 27.128 byte
- Google measurement script: 13.194 byte
- `site.js`: 20.202 byte
- Çekici WebP: 43.628 byte
- DOMContentLoaded: 66.9 ms
- Load: 73.6 ms

Bu değerler yerel laboratuvarıdır ve gerçek CrUX/Lighthouse sonucu değildir.

