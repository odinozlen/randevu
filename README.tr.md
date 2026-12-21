# randevu

[![CI](https://github.com/odinozlen/randevu/actions/workflows/ci.yml/badge.svg)](https://github.com/odinozlen/randevu/actions/workflows/ci.yml)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/odinozlen/randevu)

**Google Takvim'in için kendi sunucunda çalışan bir randevu sayfası. Cloudflare Workers'ın ücretsiz planında çalışır, aylık ücreti yoktur.**

Ziyaretçi boş bir saat seçer, adını ve e-postasını yazar; ona Google Meet bağlantılı bir Google Takvim daveti gider. Etkinlik senin takvimine düşer, istersen sana bir e-posta da gelir. Kendi alan adında çalışan küçük bir Calendly gibi düşünebilirsin.

[English README](README.md)

<p align="center">
  <img src="docs/images/desktop.jpg" alt="Randevu sayfası: takvim ve boş saatler" width="68%">
  <img src="docs/images/mobile.jpg" alt="Telefonda onaylanmış randevu" width="26%">
</p>

## Özellikler

- Uygunluğunu gerçek Google Takvim'inden okur (yalnızca dolu/boş bilgisi; `MAX_PER_DAY` açıksa kendi oluşturduğu etkinlikleri de sayar)
- Etkinliği Google Meet bağlantısıyla oluşturur, davet ziyaretçiye gider
- Birden fazla görüşme süresi (örneğin 30 dakika ve 1 saat)
- Çalışma saatleri, çalışma günleri, en az ne kadar önceden ve en fazla kaç gün ileriye randevu alınabileceği
- Ziyaretçi saatleri kendi saat diliminde görür (ya da linkteki saat diliminde: `?tz=Europe/Istanbul`)
- İsteğe bağlı ek davetliler (onlara da davet gider)
- Görüşmeler arasında boşluk ve günlük en fazla görüşme sayısı
- Google Takvim'de silinen ya da iptal edilen görüşmelerin saati kendiliğinden yeniden açılır
- Herhangi bir siteye gömülebilir: sayfanın içinde ya da açılır pencere düğmesiyle; WordPress eklentisi dahil
- İsteğe bağlı: her yeni randevuda sana e-posta (ücretsiz, Cloudflare Email Routing ile)
- Aynı saati iki kişi, aynı saniyede denese bile alamaz
- Spam koruması: gizli tuzak alanı, IP başına hız sınırı, e-posta ya da IP başına günlük sınır
- Türkçe ve İngilizce arayüz; yeni bir dil eklemek tek bir metin bloğu
- Çatı (framework) yok, sayfa için derleme adımı yok, takip kodu yok, dışarıdan yazı tipi yüklenmez
- Deneme modu: Google bilgileri olmadan da çalışır, önce deneyebilirsin

## Gerekenler

- Bir Cloudflare hesabı (ücretsiz plan yeterli)
- Google Takvim'li bir Google hesabı
- Node.js 22.13 ya da daha yeni

## Kurulum

### Hızlı: tek tıkla

Yukarıdaki **Deploy to Cloudflare** düğmesine tıkla. Cloudflare projeyi senin GitHub hesabına kopyalar, veritabanını oluşturur ve sayfayı deneme modunda yayına alır. Sonra [Google Takvim'i bağla](#4-google-takvimi-bağla) ve yeni deponda `wrangler.jsonc` içindeki ayarları değiştir; her yüklemede sayfa yeniden yayına alınır.

### Elle

#### 1. Kodu indir ve yerelde dene

```bash
git clone https://github.com/odinozlen/randevu.git
cd randevu
npm install
npm run db:init:local
npm run dev
```

http://localhost:8787 adresini aç. Google bilgileri olmadan sayfa **deneme modunda** çalışır: her şey işler ama takvime bir şey yazılmaz. Arayüzü Türkçe görmek için `wrangler.jsonc` içinde `LANG` değerini `tr` yap.

#### 2. Ayarlar

`wrangler.jsonc` içindeki `vars` bölümünü düzenle. En önemlileri:

| Ayar | Örnek | Anlamı |
|---|---|---|
| `LANG` | `tr` | Arayüz dili: `en` ya da `tr` |
| `HOST_NAME` | `Ayşe Yılmaz` | Başlığın önünde görünür |
| `TIMEZONE` | `Europe/Istanbul` | Çalışma saatlerin bu saat dilimine göre |
| `WORK_START`, `WORK_END` | `09:00`, `17:00` | Görüşmeler bu saatler içinde başlar ve biter |
| `WORKDAYS` | `1,2,3,4,5` | 0 = Pazar … 6 = Cumartesi |
| `DURATIONS` | `30,60` | Dakika cinsinden görüşme süreleri |
| `BUFFER_MINUTES` | `15` | Diğer görüşmelerden önce ve sonra bırakılacak boşluk |
| `MAX_PER_DAY` | `4` | Sayfadan günde en fazla kaç görüşme alınabilir (0 = sınır yok) |
| `MIN_NOTICE_HOURS` | `3` | Görüşme en erken kaç saat sonra başlayabilir |
| `HORIZON_DAYS` | `14` | Kaç gün ileriye randevu alınabilir |
| `CALENDAR_ID` | `primary` | Hangi takvim kullanılacak |
| `CONTACT_EMAIL` | `ayse@example.com` | Sayfada görünür (isteğe bağlı) |
| `ACCENT_COLOR` | `#ff374a` | Düğme ve vurgu rengi |
| `EMBED_ORIGINS` | `https://example.com` | Sayfayı kendi içinde gösterebilecek siteler (aşağıya bak) |
| `BASE_PATH` | `/randevu` | Sayfa alan adının bir alt yolundaysa |

Her ayarın açıklaması `wrangler.jsonc` içinde yazıyor. Hatalı bir değer sayfayı bozmaz, varsayılana döner.

#### 3. Yayına al

```bash
npx wrangler login
npm run deploy
```

İlk yayın veritabanını ve tablolarını kendisi oluşturur. Sayfa artık `https://randevu.<alt-alan-adın>.workers.dev` adresinde. Kendi alan adını kullanmak için `wrangler.jsonc` içine bir `routes` satırı ekle (dosyada örneği var); sayfa `/randevu` gibi bir yolun altındaysa `BASE_PATH` ayarını da yap.

#### 4. Google Takvim'i bağla

**[docs/google-setup.tr.md](docs/google-setup.tr.md)** adımlarını izle (yaklaşık 10 dakika). Sonunda üç değerin olur. Bunları gizli değer olarak kaydet (ya da Cloudflare panelinde: Worker → Settings → Variables and Secrets):

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

Deneme modu yazısı kaybolur ve boş saatler artık takviminden gelir.

## Kendi sitene ekle

Her zaman sayfanın linkini paylaşabilirsin. Kendi sitenin içinde göstermek için:

1. `wrangler.jsonc` içinde sitene izin ver ve yeniden yayına al:
   ```jsonc
   "EMBED_ORIGINS": "https://example.com"
   ```
   (Birden fazla site için virgülle ayır. Bu ayar yapılmadan tarayıcılar sayfayı başka sitelerin içinde göstermez.)
2. Kodu bir kez ekle, sonra iki biçimden birini kullan:
   ```html
   <script src="https://RANDEVU-SAYFAN/embed.js" async></script>

   <!-- randevu sayfası senin sayfanın içinde; yüksekliği içeriğe göre ayarlanır -->
   <div data-randevu-inline></div>

   <!-- ya da açılır pencerede açan bir düğme (her öğe olabilir) -->
   <button data-randevu-popup>Randevu al</button>
   ```
   Aynı sitede birden fazla randevu sayfası: öğeye `data-randevu-url="https://diger-sayfa.example.com"` ekle.

Biri randevu aldığında sayfan bir `randevu:booked` olayı alır; örneğin istatistik için:

```js
document.addEventListener('randevu:booked', (e) => console.log(e.detail.start, e.detail.duration));
```

### WordPress

**Eklentiyle** (en kolayı):

1. [Son sürümden](https://github.com/odinozlen/randevu/releases/latest) `randevu-embed.zip` dosyasını indir ve **Eklentiler → Yeni Ekle → Eklenti Yükle** ile yükle.
2. **Ayarlar → Randevu**: randevu sayfanın adresini yaz.
3. WordPress adresini `EMBED_ORIGINS` ayarına ekle (yukarıdaki 1. adım) ve yeniden yayına al.
4. Herhangi bir yazı ya da sayfaya **Kısa kod** bloğu ekle:
   - `[randevu]`: randevu sayfası yazının içinde
   - `[randevu type="button" text="Randevu al"]`: açılır pencerede açan bir düğme

**Eklentisiz:** bir **Özel HTML** bloğu ekle ve yukarıdaki 2. adımdaki kodu yapıştır.

## Randevu bildirimi (isteğe bağlı)

Google, kendi oluşturduğun etkinlikler için sana e-posta göndermez. Bu yüzden sayfa her yeni randevuda sana kısa bir e-posta atabilir: kim, ne zaman, Meet bağlantısı, ek davetliler ve not. E-postayı yanıtlarsan cevap randevuyu alan kişiye gider.

Bu, Cloudflare Email Routing ile her planda ücretsizdir ama yalnızca doğruladığın bir adrese gönderebilir:

1. Cloudflare panelinde alan adını aç → **Email** → **Email Routing** ve etkinleştir.
2. **Destination addresses** altında kendi e-postanı ekle ve gelen doğrulama e-postasındaki bağlantıya tıkla.
3. `wrangler.jsonc` içinde `send_email` satırının başındaki `//` işaretini kaldır ve `destination_address` kısmına o adresi yaz.
4. `NOTIFY_TO` ayarına aynı adresi, `NOTIFY_FROM` ayarına alan adındaki herhangi bir adresi yaz (örneğin `randevu@example.com`).
5. `npm run deploy`

E-posta gönderilemezse randevu yine de alınır; hata Worker kayıtlarına yazılır.

## Nasıl çalışır?

```
Tarayıcı ── GET  /                  → sayfa (src/page.ts, public/app.js, public/app.css)
         ── GET  /api/availability  → boş saatler: çalışma saatleri − Google'daki dolu saatler − burada alınmış randevular
         ── POST /api/book          → saati tekrar kontrol eder, D1'de ayırır, Google etkinliğini oluşturur
```

Her randevu, Google etkinliği oluşturulmadan önce kapladığı her zaman dilimini D1 veritabanında ayırır. Veritabanının benzersiz anahtarları, aynı anda gelse bile çakışan ikinci randevuyu reddeder. Google etkinliği oluşturulamazsa ayırma geri alınır.

Asıl bilgi kaynağı Google Takvim'dir: bir randevu, saatini veritabanından yalnızca ilk 15 dakika boyunca kapatır (Google'ın dolu/boş bilgisi yeni bir etkinliğin birkaç saniye gerisinden gelebilir). Sonrasında yalnızca Google'a bakılır; takviminde bir görüşmeyi silersen ya da iptal edersen o saat kendiliğinden yeniden açılır.

## Gizlilik

Ziyaretçinin adı, e-postası, notu ve ek davetlileri Google Takvim etkinliğine yazılır. Veritabanında her randevunun zamanı, e-postası ve IP adresi tutulur; bunlar dolu saatleri kapatmak ve günlük sınırı uygulamak için kullanılır. Başka bir şey saklanmaz ve sayfa üçüncü taraflardan hiçbir şey yüklemez. Sayfayı yayınlarsan kendi gizlilik metnini `PRIVACY_URL` ile bağla.

Güvenlik önlemleri, bilinen sınırlar ve sorun bildirme yolu: [SECURITY.md](SECURITY.md).

## Geliştirme

Kurulumu bir yapay zekâ kodlama ajanına mı yaptıracaksın? Ona [AGENTS.md](AGENTS.md) dosyasını göster: adımları sırayla ve ajanın nerede durup seni beklemesi gerektiğini (girişler, Google onayı, gizli değerler) anlatır.

```bash
npm test          # birim testleri ve sahte Google API ile gerçek mod (etkinlik, geri alma, iptal, bildirim)
npm run test:e2e  # uçtan uca: yerel bir Worker başlatır; sayfaları, randevuyu, eşzamanlı istekleri, sınırları ve güvenlik başlıklarını dener
npm run check     # TypeScript denetimi
```

Bir deneme randevusunu veritabanından silmek için:

```bash
npx wrangler d1 execute DB --remote --command "DELETE FROM booking_blocks WHERE booking_start = '2027-01-04T09:00:00.000Z'; DELETE FROM bookings WHERE start_utc = '2027-01-04T09:00:00.000Z';"
```

Google Takvim'deki etkinliği de sil, yoksa o saat dolu görünmeye devam eder.

WordPress eklentisinin yeni sürümünü çıkarmak için `v1.1.0` gibi bir etiket (tag) yükle: otomatik testler her şeyi dener ve `randevu-embed.zip` dosyasını GitHub sürümüne ekler.

## Lisans

[MIT](LICENSE)
