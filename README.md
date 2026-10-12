# Numberblocks for Deniz

Deniz (9) için hazırlanmış, Numberblocks’tan esinlenilmiş bir çocuk matematik oyunu.
Tablet / telefonda tarayıcıdan veya **Ana ekrana ekle** (PWA) ile oynanabilir.

## Oyun

1. Bir sayı seç (1–120).
2. Ekrana 10 kopya düşer.
3. Bir parçayı diğerinin üstüne sürükle → birleşir (`N + N = 2N`).
4. Zincirleme birleştirerek tek parça `10N` olana kadar devam et.
5. `10N` olduğunda konfeti + zafer ekranı.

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
index.html                 # UI: başlık, alt kontroller, zafer katmanı
src/
  main.ts                  # boot, sayı seçici, HUD, win, SW kaydı
  characters/NumberBlock.ts        # prosedürel bloklar + yüz + sayı rozeti
  characters/CharacterFactory.ts   # hibrit: resim varsa resim, yoksa prosedürel
  game/MergeGame.ts        # sürükle-bırak, birleştirme, konfeti
  audio/Sfx.ts             # Web Audio sentez (dosyasız SFX)
  scenes/Background.ts     # Numberland gökyüzü / tepeler / bulutlar
public/
  characters/*.png         # 0–120 işlenmiş karakter görselleri
  manifest.webmanifest     # PWA
  sw.js                    # service worker
numberblocks/              # kaynak görseller (webp + svg)
scripts/smoke-merge.mjs    # CDP ile sürükle-birleş testi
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
