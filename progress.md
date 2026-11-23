# Progress — nanimeid-bot (Discord bot)

## 2026-11-23 — Setup lokal + sinkron hotfix prod

**Masalah:** repo GitHub tertinggal dari prod. Di VPS (`/home/mahesa/api/bot`, pm2 `bot-dc`) ada perubahan `index.js` yang belum di-commit.

**Perubahan:**
- Clone `MahesaRadithyaPriady/nanimeid-bot` ke `nanimeid-project/nanimeid-bot`.
- `.env` disalin dari prod (sudah di-`.gitignore`).
- `index.js` disamakan dengan prod: header `X-Bot-Secret` di `/discord/daily/preview` & `/discord/daily/claim`, server auth bind ke `127.0.0.1`.

**Teknis:** bot = 1 file `index.js` (discord.js v14 + express OAuth Google). Command: `/login`, `/check`, `/checkin` (+ tombol `check_status`, `daily_claim`).
