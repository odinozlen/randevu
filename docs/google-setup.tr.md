# Google Takvim'i bağlama

Bunu bir kez yaparsın, yaklaşık 10 dakika sürer. Kimseyle şifre paylaşılmaz: yalnızca senin Worker'ının kullandığı küçük bir Google "uygulaması" oluşturursun.

Sonunda elinde üç değer olur: **istemci kimliği** (client ID), **istemci gizli anahtarı** (client secret) ve **yenileme anahtarı** (refresh token).

[English](google-setup.md)

## 1. Google Cloud projesi oluştur

1. https://console.cloud.google.com adresini aç ve takvimini kullanmak istediğin Google hesabıyla giriş yap.
2. Üstteki proje seçicisine tıkla → **Yeni proje**. İstediğin adı verebilirsin, örneğin `randevu`. **Oluştur** de ve yeni projeyi seç.
3. **API'ler ve Hizmetler → Kitaplık** aç, `Google Calendar API` ara, aç ve **Etkinleştir** de.

## 2. İzin ekranını ayarla

1. **Google Auth Platform** (eski adı: OAuth izin ekranı) aç ve **Başlayın** de.
   - Uygulama adı: örneğin `Randevu sayfası`. Destek e-postası: kendi adresin.
   - Hedef kitle: **Harici**. İletişim e-postası: kendi adresin. **Oluştur** de.
2. **Veri Erişimi** bölümünde **Kapsam ekle veya kaldır** de ve şu ikisini ekle:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.freebusy`

   **Güncelle**, sonra **Kaydet** de.
3. **Kitle** bölümünde **Uygulamayı yayınla** de ve onayla.
   Bu önemli: uygulama "Test" durumundayken Google yenileme anahtarını 7 gün sonra geçersiz kılar ve sayfa çalışmayı bırakır. Yayınlamak hiçbir şeyi herkese açmaz, yalnızca bu sınırı kaldırır. (4. adımda "doğrulanmamış uygulama" uyarısı görebilirsin; kişisel bir uygulama için bu normal.)

## 3. İstemci oluştur

1. **İstemciler** bölümünde **İstemci oluştur** de. Uygulama türü: **Web uygulaması**. Ad: istediğin bir ad.
2. **Yetkilendirilmiş yönlendirme URI'leri** kısmına `https://developers.google.com/oauthplayground` ekle.
3. **Oluştur** de; **İstemci Kimliği** ve **İstemci Gizli Anahtarı** değerlerini güvenli bir yere kopyala.

## 4. Yenileme anahtarını al

1. Yeni sekmede https://developers.google.com/oauthplayground adresini aç.
2. Sağ üstteki dişli simgesine tıkla, **Use your own OAuth credentials** kutusunu işaretle, istemci kimliğini ve gizli anahtarı yapıştır.
3. Sol alttaki **Input your own scopes** kutusuna şunu yapıştır:

   ```
   https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy
   ```

   **Authorize APIs** de ve Google hesabını seç. "Google bu uygulamayı doğrulamadı" uyarısı çıkarsa **Gelişmiş → (uygulama adın) sitesine git** de ve izin ver.
4. **Exchange authorization code for tokens** düğmesine bas ve **Refresh token** değerini kopyala.

## 5. Üç değeri Cloudflare'e kaydet

Bunları asla `wrangler.jsonc` dosyasına ya da depoya yazma. Gizli değer (secret) olarak kaydet:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

Gerçek takviminle yerelde denemek için bunları `.dev.vars` dosyasına yaz (git'e girmez):

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REFRESH_TOKEN=...
```

Bu kadar. Sayfayı yenile: deneme modu yazısı kaybolur ve boş saatler artık takviminden gelir.

## Sorun giderme

- **"Uygun saatler şu an alınamıyor"**: Worker kayıtlarına bak (`npx wrangler tail`). `invalid_grant` yenileme anahtarının süresinin dolduğu ya da iptal edildiği anlamına gelir: uygulamanın yayında olduğundan emin ol (2.3. adım) ve 4. adımı tekrarla.
- **Başka bir takvim kullanmak**: `CALENDAR_ID` ayarına o takvimin kimliğini yaz (Google Takvim → takvim ayarları → *Takvimi entegre et*). Hesabının o takvimi düzenleme izni olmalı.
