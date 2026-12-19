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

- GitHub yazma erişimi mevcut; PR açılabilir.
- Pull Request: https://github.com/dilsaz-com/teknik-is/pull/1
- Cloudflare shell deploy tokenı veya hesap kimliği oturumda yok.
- Cloudflare MCP okuma erişimi mevcut; DNS/Worker yapılandırması okunabildi.
- Canlı `rnxyardim.com` DNS çözümü bu oturumda başarısız olduğu için HTTPS/worker canlı doğrulama ve publish yapılamadı.
- Search Console erişimi bulunmadı.

## Rollback

1. PR’ı merge etmeyin veya hata oluşursa Worker/Asset sürümünü Cloudflare’da önceki sürüme alın.
2. GitHub’da önceki commit’e dönün: `git revert <commit>`.
3. Eski HTML sürümü cache’lerde kaldıysa Cloudflare cache purge işlemini uygulayın; müşteri formu, talep ve payment akışları veri kaybı olmadan test edilmelidir.
