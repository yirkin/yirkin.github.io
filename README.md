# Spor Defteri — nasıl çalışıyor, nasıl değişiklik yapılır

Bu not, `app.js`'i okuyarak çıkarıldı (Drive'daki eski tasarım notları değil, kodun kendisi — en güncel doğru kaynak budur). Canlı site: `yirkin.github.io` (GitHub Pages, `main` dalına push edince ~1-2 dk içinde yayına girer).

## Genel yapı

- **Veri saklama:** Tarayıcının `localStorage`'ında, `spor-defteri-v1` anahtarıyla. Cihaza/tarayıcıya özel — otomatik senkron yok.
- **5 program türü:** `TYPES = ['İtiş 1', 'Çekiş 1', 'Bacak', 'İtiş 2', 'Çekiş 2']`.
- **Her tür için birden çok "sürüm" (variant) saklanır:** `state.variantLibraries[tür] = {selectedId, variants:[{id, name, source, entries}]}`. Kullanıcı ayarlardan sürümler arasında geçiş yapabilir; `selectedId` şu an aktif/gösterilen sürümü belirler.
- **Her sürümün `entries`'i** o günün hareket listesi: `{id, name, target, targetSets, origin, referenceId, hidden}`.

## Yeni bir program sürümü eklemek (en sık yapılan iş)

Kod tabanı bunu **`NO_MACHINE_UPDATES`** dizisine (satır ~406) yeni bir obje eklemekle yapıyor — adı yanıltıcı, aslında "sonradan eklenen her program güncellemesi" burada. `initializePrograms()` içindeki döngü bu listeyi okuyup her girdiyi ilgili türün `variantLibraries`'ine ekliyor ve **otomatik olarak seçili/varsayılan** yapıyor (kullanıcı hiçbir şey yapmadan açılışta görür).

```js
{type:'İtiş 1', id:'variant-itis1-salon-2026-12-01', name:'İtiş 1 5.0 · spor salonu', entries:[
  ['Hareket Adı', 'set×tekrar hedefi', 'özel-id-veya-null', 'ayni-hareketin-eski-adi-veya-null'],
  ...
]}
```

Her satır `[name, target, id, sameAs]`:
- **`name`**: Ekranda görünen hareket adı.
- **`target`**: Bkz. "Hedef metni formatı" aşağıda.
- **`id`** (opsiyonel): Elle verilen sabit kimlik. Verilirse direkt kullanılır.
- **`sameAs`** (opsiyonel, id boşsa bakılır): Bu isim(ler)le eşleşen, **önceden var olan** bir hareketin kimliğini bulup kullanır (tek string ya da `[a,b]` dizisi olabilir). Hiçbiri bulunamazsa otomatik `${sürüm-id}-${sıraNo}` kimliği üretilir.

**Kimlik (id) neden önemli:** Bir hareketin geçmiş kiloları/setleri o hareketin `id`'sine bağlı tutuluyor. Aynı hareketi yeni bir sürümde de aynı `id` ile yazarsan, kullanıcı "geçen sefer" geçmişini görmeye devam eder. Farklı bir `id` verirsen (ya da hiç eşleşme bulunmazsa), o hareket sıfırdan bir geçmişle başlar. **Var olan bir hareketi değiştirmeden tekrar yazıyorsan, mutlaka eski `id`'sini bul ve kullan** (dosyada `grep` ile ara).

Bir hareketin bazı günlerde ayrı, bazı günlerde paylaşımlı geçmişi olabilir (örn. `itis1-tek-kol-kablo-lateral` vs `itis2-tek-kol-kablo-lateral` — Pazartesi ve Cuma ayrı izleniyor, ama Pazartesi'nin Cable Crossover'ı Cuma'yla ortak izleniyor). Hangi hareketin ayrı/ortak izlendiğini anlamak için dosyadaki yorum satırlarına ve `ID_PATCHES` dizisine bak.

**Tekrarlanan hareket blokları:** Kadir'in kol bloğu `KADIR_ARMS` (Salı) ve `KADIR_ARMS_CMT` (Cumartesi, otomatik türetilmiş) sabitlerinde tutuluyor; yeni bir sürüme eklemek için `...KADIR_ARMS` şeklinde yayıyorsun (spread), kopyala-yapıştır yapmana gerek yok.

## Hedef metni formatı (`target`)

`parseTarget()` fonksiyonu bunu parse ediyor. Kabul ettiği kalıp:

```
<sayı>x<tekrar>[ yoğunluk] [+ <sayı>x<tekrar>[ yoğunluk] ...] [ son set <yoğunluk>]
```

- `<tekrar>`: tek sayı (`8`), aralık (`6-8`, küçük-büyük sıralı olmalı) ya da `max`.
- Birden fazla blok `+` ile ayrılır (örn. piramit için: `1x15 + 1x12 + 1x10 son set failure`).
- **Önemli:** `15-12-10` gibi üç sayılı tek bir "aralık" YAZILAMAZ — regex sadece iki sayılı aralığı tanır. Piramit/azalan tekrar yazacaksan yukarıdaki gibi `+` ile ayrı bloklara böl.
- Toplam set sayısı (`totalSets`) 30'u geçemez.
- Format tanınmazsa `parseTarget` `null` döner ve `.totalSets` erişimi **uygulamayı tamamen kırar** (açılışta çöker). **Her yeni `target` stringini eklemeden önce Node'da test et:**

```bash
node -e "
$(sed -n '32,57p' app.js)
console.log(parseTarget('3x6-8 RIR 1'));
"
```

## Değişiklik yapma akışı

1. `git clone --depth 1 https://github.com/yirkin/yirkin.github.io`
2. `app.js`'te `NO_MACHINE_UPDATES` dizisinin sonuna yeni obje(ler) ekle (yukarıdaki formatta).
3. Yeni `target` stringlerini Node'da test et (yukarıdaki komut).
4. `node --check app.js` ile sözdizimi kontrolü.
5. **`sw.js`'teki `CACHE_NAME`'i mutlaka değiştir** (örn. `cat app.js styles.css index.html | sha256sum | cut -c1-10` ile yeni ek). Servis çalışanı `app.js`'i yalnız önbellekten verir; `sw.js` aynı kalırsa telefon eski sürümde kalır.
6. Commit + `git push origin main`. GitHub Pages otomatik yayınlar (~1-2 dk).
6. Kullanıcı uygulamayı açtığında/yenilediğinde migration otomatik çalışır, yeni sürüm seçili gelir. Eski sürümler listede kalır (silinmez), kullanıcı isterse geri dönebilir.

## Isınma setleri ve set düzeni satırı (6.0, 07.12.2026)

- Isınma bir hedef grubu olarak yazılır: `1x6-8 ısınma + 3x6-8`. İlk satırın sağında "6-8 · ısınma" görünür, satır sayısı 4 olur.
- Kartta hedefin altında `setPlanText()` bir satır daha yazar: `1 set ısınma + 3 set`, `1 set ısınma + 2 set tükeniş`, `3 set · son set tükeniş`. Düz `3x8-10` hedeflerde bu satır çıkmaz.
- "tükeniş" ve "failure" ikisi de tükeniş sayılır.

## Alternatife geçip geri dönmek

`useAlternative()` yeni satıra `altOf` (asıl hareketin kimliği) ve `altOfName` yazar. Böyle bir satırda kart "⇄ değiştir / geri dön" gösterir; pencere asıl hareketin listesini açar, en üstte "Asıl harekete dön" durur. Alternatif, asıl hareketin hedefini kullanır (`exerciseTarget`).

## Hareket rehberi: kas haritası ve kas kartları (6.1, 07.12.2026)

- Fotoğrafa ya da animasyona basınca `openExerciseGuide()` açılır. Animasyon yoksa (`EX_GUIDE` girdisinde `anim:null`) hareketin iki fotoğrafı görünür; Flow videosu varsa o.
- **Kas haritası** `muscleMapSVG(g, all)`: ön ve arka vücut, her kas `ANAT_SHAPES` içinde kendi yoluyla (yarım vücut çizilir, aynası alınır). Çalışan kaslar kırmızı (çok) / turuncu (az), adları kenarda çizgiyle kasa bağlanır (`ANAT_ANCHOR`, `ANAT_LBL`). `all=true` bütün kasların adını gösterir ("Bütün kasların yerini göster").
- **Kas kartları** `kasKartHTML()`: `MUSCLE_INFO[kod]` (Türkçe ad, bilimsel ad, nerede, ne işe yarar) ve `data/kas/<kod>.jpg` görseli. Görseller Wikimedia Commons'tan, kamu malı ya da CC BY-SA; her kartın altında yazar ve lisans yazar. Kaynak listesi `data/kas/KAYNAK.md`, kodda `KAS_GORSEL`.
- Yeni kas kodu eklersen: `MUSCLE_TR`, `MUSCLE_SHORT`, `MUSCLE_INFO`, `KAS_GORSEL` (+ görsel), haritada `ANAT_SHAPES` ve `ANAT_ANCHOR`, `ANAT_LBL`.

## Diğer notlar

- **`ORIGINAL_PROGRAM`**: Güray'ın orijinal, değiştirilemez (`deepFreeze`) referans tablosu. Buna dokunulmaz, sadece okunur.
- **Hareket alternatifleri/ipuçları** (makine doluysa ne yapılır vb.) dosyada ~740. satırdan sonra bir obje içinde (`alternatifler:[...]`), hareket adının küçük harfli/boşluksuz hali (`targetName()`) ile anahtarlanıyor. Buraya da eklenebilir ama zorunlu değil.
- **Hevy kimliği:** `HEVY_EXERCISE` (hareket adı küçük harfle → 8 haneli kimlik). Kimlikler Drive'daki `hevy-kimlikleri.tsv`'den (448 hareket); her harekette olmalı.
- **Görseller:** Flow görseli varsa (`FLOW_MEDIA`, `data/flow/<kimlik>.jpg/.mp4`) o gösterilir; yoksa `data/hareket/<kimlik>-0/1.jpg` fotoğrafı (free-exercise-db, 144×96). Yeni fotoğraf eklersen kimliği `HAREKET_FOTO` setine de ekle.
- **Hevy linki:** Bazı eski sürümlerde var (hareket id'siyle eşleşen Hevy kod), ama zorunlu alan değil — yoksa sorun olmaz.
