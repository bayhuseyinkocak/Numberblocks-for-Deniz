# Numberblocks for Deniz

Deniz (9) için hazırlanmış, Numberblocks’tan esinlenilmiş bir çocuk matematik oyunu.
Tablet / telefonda tarayıcıdan veya **Ana ekrana ekle** (PWA) ile oynanabilir.

## Oyunlar

Soldaki oyun rayından **Birleştir / Ninja Böl** düğmeleriyle oyunu seç.
Gelecek oyunlar bu rayda alt alta sıralanır.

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
