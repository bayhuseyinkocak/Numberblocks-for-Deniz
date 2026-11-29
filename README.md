# Numberblocks for Deniz

Deniz (9) için hazırlanmış, Numberblocks’tan esinlenilmiş bir çocuk matematik oyunu.
Tablet / telefonda tarayıcıdan veya **Ana ekrana ekle** (PWA) ile oynanabilir.

## Oyunlar

Soldaki oyun rayından oyunu seç — 8 oyun:

### 1. Birleştir
1. Bir sayı seç (1–120).
2. Ekrana 10 kopya düşer.
3. Bir parçayı diğerinin üstüne sürükle → birleşir (`N + N = 2N`).
4. Zincirleme birleştirerek tek parça `10N` olana kadar devam et.
5. `10N` olduğunda konfeti + zafer ekranı.

### 2. Ninja Böl
1. Bir sayı seç (2–60).
2. Parmağınla parçanın üzerinden kesme hareketi yap.
3. Sayı ikiye bölünür:
   - `20 → 10 + 10`
   - `10 → 5 + 5`
   - `5 → 2 + 3` (tam bölünmediği için)
   - `2 → 1 + 1`
4. `1` olanlara dokun (veya kes) → sağdaki toplama şeridine gider.
5. Şeritte **5 tane 1 → 5**, **5 + 5 → 10** olur.
6. Hepsi toplanınca konfeti + zafer ekranı.

### 3. Sayı Bağı
1. İşlem gösterilir: `? + ? = 15`
2. Altta 5 sayı seçeneği vardır.
3. Doğru **iki** sayıyı seç (ör. 7 ve 8).
4. 10 soru — doğru sayısı skorlanır.

### 4. Eksik Sayı
1. İşlem gösterilir: `12 + ? = 20` (veya `? + 7 = 15`, `15 - ? = 9`)
2. 5 seçenekten doğru rakamı seç.
3. 10 soru — doğru sayısı skorlanır.

### 5. Çarpım Arena
1. Bir kök sayı seç (2–12), örn. 3.
2. Karışık sayılar arasından **sadece 3'ün katlarını** seç: 3, 6, 9 … 30.
3. Yanlış seçim kırmızı yanar.
4. 10 katın hepsi bulununca zafer.

### 6. Piramit
1. En altta sayılar var (ör. 2, 3, 5, 4).
2. Üstteki her kutu = altındaki iki komşunun toplamı.
3. Alttaki çipleri boş kutulara yerleştir.
4. Piramit tamamlanınca zafer.

### 7. İki Daire
1. İki daire ve hedefleri var (ör. 18 ve 27).
2. Dışarıdaki sayıları sürükle-bırak ile dairelere koy.
3. Her iki dairenin toplamı hedefe eşit olunca kazanırsın.

### 8. Çarpım Tablosu
1. Bir kök sayı seç (2–12), örn. 4.
2. `4 × 1 = ?` … `4 × 10 = ?` satırları görünür.
3. Sağdaki numberblock cevaplarını doğru satıra sürükle.
4. Tablo dolunca zafer.

## Çalıştırma

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Yerel ağdan tablet için:

```bash
npm run build && npm run preview -- --host
# veya: npm run dev (vite.config.ts host 0.0.0.0:5173)
```

Tablet aynı Wi‑Fi’da olmalı. Tarayıcıdan aç → ⋮ → **Ana ekrana ekle**.

## Yapı

```
index.html                 # UI: başlık, oyun seçici, alt kontroller, zafer katmanı
src/
  main.ts                  # boot, oyun modu, sayı seçici, HUD, win, SW kaydı
  characters/NumberBlock.ts        # prosedürel bloklar + yüz + sayı rozeti
  characters/CharacterFactory.ts   # hibrit: resim varsa resim, yoksa prosedürel
  game/MergeGame.ts        # sürükle-bırak, birleştirme, konfeti
  game/SplitGame.ts        # ninja kesme, ikiye bölme, konfeti
  game/QuizGame.ts         # Sayı Bağı + Eksik Sayı (10 tur quiz)
  game/TimesArenaGame.ts   # çarpım katlarını seçmece
  game/PyramidGame.ts      # piramit toplamları
  game/TwoCirclesGame.ts   # iki daire sürükle-bırak
  game/TimesTableGame.ts   # çarpım tablosu sürükle-bırak
  game/ui.ts               # ortak chip / soru üretici / yardımcılar
  audio/Sfx.ts             # Web Audio sentez (dosyasız SFX)
  scenes/Background.ts     # Numberland gökyüzü / tepeler / bulutlar
public/
  characters/*.png         # 0–120 işlenmiş karakter görselleri
  manifest.webmanifest     # PWA
  sw.js                    # service worker
numberblocks/              # kaynak görseller (webp + svg)
scripts/smoke-merge.mjs    # CDP ile sürükle-birleş testi
scripts/smoke-split.mjs    # CDP ile ninja bölme testi
```

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu (LAN) |
| `npm run build` | `tsc && vite build` → `dist/` |
| `npm run preview` | Üretim derlemesini sunar |

## Telif notu

BBC **Numberblocks** karakter görselleri (`numberblocks/`, `public/characters/`)
yalnızca **kişisel / ev kullanımı** içindir. Ticari dağıtıma koymayın.
Prosedürel karakter stili özgün çalışmadır.

## Sonraki adım

Gerçek **APK** (Capacitor + Android Studio) — plan hazır, kurulum onayı bekliyor.
