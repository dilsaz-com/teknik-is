# Dağıtım Raporu

**Dal:** `seo-performance-optimization`
**Depo:** `dilsaz-com/teknik-is`
**Tarih:** 2026-12-19

## Testler

- `npm run validate`: Geçti; 13 hizmet, 9 bölge, 117 aktif yayın.
- `npm run seo:audit`: Geçti; 443 indekslenebilir sayfa, 0 sorun, 0 yinelenen title/description, 0 benzer içerik çifti.
- `npm test`: Geçti; 169 test.
- `npm run build:cloudflare`: Geçti; 245 alan adı ve 1218 dosya.

## Dağıtım durumu

- Pull Request #1 main'e merge edildi: https://github.com/dilsaz-com/teknik-is/pull/1
- Cloudflare eklentisiyle zone, Worker, DNS ve deployment geçmişi okunabildi; Cloudflare API üzerinden asset-upload-session oluşturma yetkisi de doğrulandı.
- Cloudflare Workers Builds yapılandırması bulunamadı; shell ortamında deploy tokenı yok. Üretim asset paketi (30.4 MB, 1218 asset) Cloudflare API'ye yüklenmedi.
- Son canlı Worker deployment'ı hâlâ `8f68d4c6` sürümünde; yeni kod production'a yayımlanmadı.
- Bu makineden `rnxyardim.com` DNS çözümü başarısız olduğundan canlı HTTPS doğrulaması yapılamadı. Cloudflare'daki apex proxied `AAAA 100::` kaydı ve Worker domain bağlantısı mevcut.
- Search Console erişimi bulunmadı.

## Rollback

1. Hata oluşursa Cloudflare Workers → `teknik-is` → Deployments içinden bir önceki Worker sürümünü yeniden dağıtın.
2. Kaynak kodu geri almak için ilgili merge commit'ini `git revert <commit>` ile geri alın ve yeni Worker sürümünü yayımlayın.
3. Eski HTML sürümü cache'lerde kaldıysa Cloudflare cache purge işlemini uygulayın; müşteri formu, talep ve payment akışları veri kaybı olmadan test edilmelidir.
