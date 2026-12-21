# Dağıtım Raporu

**Dal:** `seo-performance-optimization` → `main`
**Depo:** `dilsaz-com/teknik-is`
**Tarih:** 2026-12-21

## Testler

- `npm run validate`: Geçti; 13 hizmet, 9 bölge, 117 aktif yayın.
- `npm run seo:audit`: Geçti; 443 indekslenebilir sayfa, 0 sorun, 0 yinelenen title/description, 0 benzer içerik çifti.
- Cloudflare Workers Build `6d626f37-9d7e-4b86-8f2d-cad626c2f8de`: başarılı; 169/169 test, 245 alan adı ve 1218 dosya.

## Dağıtım durumu

- Pull Request #1 main'e merge edildi: https://github.com/dilsaz-com/teknik-is/pull/1
- Cloudflare Workers Builds GitHub bağlantısı `dilsaz-com/teknik-is` deposuna ve `main` dalına kuruldu. `npm run build:cloudflare` ardından `node scripts/cloudflare.js` çalışır; otomatik build açıktır, Preview kapalıdır.
- Canlı Worker deployment `69256186-0767-48dd-8569-153e4f3d05c3`, sürüm `981d74ca-5d53-4e20-bd0b-f670195b77a1`; trafik payı %100.
- Build ve asset yükleme Cloudflare üzerinde tamamlandı; deployment eski `8f68d4c6` sürümünün yerini aldı.
- Cloudflare zone'da apex proxied `AAAA 100::` kaydı ve Worker custom domain bağlantıları mevcut. Bu ortamın DNS çözümlemesi `rnxyardim.com` için başarısız olduğundan canlı HTTPS/HTTP yanıt başlıkları sonradan doğrulanamadı.
- Search Console erişimi bulunmadı.

## Rollback

1. Hata oluşursa Cloudflare Workers → `teknik-is` → Deployments içinden önceki `8f68d4c6` sürümünü yeniden dağıtın.
2. Kaynak kodu geri almak için ilgili merge commit'ini `git revert <commit>` ile geri alın ve yeni Worker sürümünü yayımlayın.
3. Eski HTML sürümü cache'lerde kaldıysa Cloudflare cache purge işlemini uygulayın; müşteri formu, talep ve payment akışları veri kaybı olmadan test edilmelidir.
