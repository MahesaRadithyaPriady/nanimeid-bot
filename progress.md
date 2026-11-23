# Progress — nanimeid-bot (Discord bot)

## 2026-11-23 — /profile: kartu profil bergambar (DEPLOYED)

**Perubahan:**
- Command baru `/profile [user]` → PNG 1200×660: banner (fallback gradasi aksen), avatar bulat + border aktif (fallback inisial), chip VIP, badge aktif, level + bar XP, statistik (jam nonton, followers, following, likes, komentar), "Member sejak". Warna aksen = `title_color` badge → warna VIP → `#4FC3F7`.
- Lihat profil member lain yang sudah link; belum link → ajakan `/login`. Cooldown 10 dtk/user, balasan publik (bukan ephemeral).
- `src/nanimeApi.js` (klien API, selalu kirim `X-Bot-Secret`), `src/profileCard.js` (renderer `@napi-rs/canvas@0.1.65`, font Poppins OFL di `assets/fonts`).

**Teknis:** data dari `POST discord/resolve` → `GET profile/:id` (endpoint publik app). Path relatif (badge `/static/...`) di-resolve terhadap `API_URL`. Karakter tak terlihat di nama (zero-width, filler Hangul) dibuang. Deploy: backup `~/deploy_backups/bot_20261123_135123`, `npm install --omit=dev` di VPS, `pm2 restart bot-dc`. Catatan: aset avatar/border user 1 memang 404 di CDN (bukan bug bot).

**Belum:** perbaikan celah linking & XP chat — lihat `design/2026-11-23-keamanan-dan-chat-xp*.md`.

## 2026-11-23 — Setup lokal + sinkron hotfix prod

**Masalah:** repo GitHub tertinggal dari prod. Di VPS (`/home/mahesa/api/bot`, pm2 `bot-dc`) ada perubahan `index.js` yang belum di-commit.

**Perubahan:**
- Clone `MahesaRadithyaPriady/nanimeid-bot` ke `nanimeid-project/nanimeid-bot`.
- `.env` disalin dari prod (sudah di-`.gitignore`).
- `index.js` disamakan dengan prod: header `X-Bot-Secret` di `/discord/daily/preview` & `/discord/daily/claim`, server auth bind ke `127.0.0.1`.

**Teknis:** bot = 1 file `index.js` (discord.js v14 + express OAuth Google). Command: `/login`, `/check`, `/checkin` (+ tombol `check_status`, `daily_claim`).
