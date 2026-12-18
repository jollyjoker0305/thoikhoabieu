# Thời khóa biểu lớp 6A01

Printable class timetable. Visitors can print A4 or A5 landscape. An admin can edit text, colors, font size, drag blocks into place, drag lessons between cells, and merge or split cells.

## Local

```bash
npm install
npm run dev
```

Open http://localhost:3000. Admin login defaults to `ad` / `6a01`.

While developing, **Lưu** writes `data/schedule.json` (gitignored). Without that file, the built-in timetable is shown.

## Editing

- Drag the class name, the banner, or the `⋮⋮` handle to move a block.
- Drag a lesson cell onto another cell to swap the text and colors. The merge shape stays put.
- Shift-click (or Shift-drag) several cells, then **Gộp ô**. A merged cell can span multiple periods, multiple days, or both.
- **Tách ô** restores each cell. Hidden text from before the merge comes back.
- The side panel edits the selected text, text color, background, font size, and block position.

## Print

**In A4 ngang** or **In A5 ngang**. In the print dialog, turn off headers and footers so the sheet fits on one page. Colors are part of the timetable, so leave background graphics enabled.

## Ôn tập cuối học kì I (`/on-tap`)

Includes 9 Grade 6 subjects extracted from `inputdata/`, optimized for mobile and desktop:
1. **Kiến thức trọng tâm**: short sentences with highlighted keywords, an active-recall **Che từ khóa** toggle, and one-tap **🔊 Nghe** audio playback.
2. **Đề minh họa**: exact sample exams from the review outline with essay grading and voice playback/dictation.
3. **Luyện đề mới**: randomized exam generator (`lib/exam-generator.ts`) matching the exact format and 10-point structure of each subject's sample exam, drawn from a ≥ 2× question pool with shuffled MCQ options and concise explanations.

### Device-Independent Voice Output (TTS) & Voice Input (STT)

- **Text-to-Speech (`/api/tts`)** works on every mobile & desktop browser (iOS Safari, Android Chrome, Zalo/Messenger WebView) with **zero API key required**. It synthesizes real `audio/mpeg` audio using Microsoft Edge Neural TTS (`vi-VN-HoaiMyNeural` / `en-US-JennyNeural`) with automatic fallback to chunked Google Translate TTS.
- **Speech-to-Text (`/api/stt`)** allows students on any mobile device to dictate essay answers via `MediaRecorder`. Configure either `GROQ_API_KEY` (Priority 1: Whisper `whisper-large-v3-turbo`) or `GEMINI_API_KEY` (Priority 2: Gemini multimodal audio transcription). If unset, the UI automatically falls back to browser Web Speech API when available.

### Optional Free AI Essay Grading & Voice STT

By default, essay questions are graded immediately using Vietnamese keyword & rubric comparison (zero API key needed). To upgrade essay grading and enable cross-device server-side voice input, set **any one** of these environment variables locally (`.env.local`) or in Vercel Project Settings → Environment Variables:

- `GEMINI_API_KEY` (Recommended for Vietnamese essay grading + Gemini audio STT — free at https://aistudio.google.com/apikey, no credit card needed. Essay grading batches all essay questions of an exam into **1 single AI request** and defaults to **Gemma 4 26B** with automatic fallback to Gemini Flash Lite/Flash to maximize free daily quota, while audio STT stays on audio-capable Gemini Flash models.)
- `GROQ_API_KEY` (Fastest Whisper `whisper-large-v3-turbo` STT + Llama essay grading — free at https://console.groq.com/keys)
- `OPENROUTER_API_KEY` (Essay grading only — free `:free` models at https://openrouter.ai/keys)

### Silent Automatic History Sync & Self-Hosted Review Portal (`sync-server/`)

- Every student device receives a persistent UUID (`lop-6a01-device-id-v1`) and silently syncs completed exam/practice history (`lib/study-sync.ts`) to `https://mc.versehub.io/api/study-sync` with automatic failover to `https://jolly.versehub.io/api/study-sync` (overrideable via `NEXT_PUBLIC_SYNC_ENDPOINTS` comma-separated URLs for local testing).
- If both servers are temporarily offline, changes stay queued (`dirty` flag in `localStorage`) and automatically retry silently on page visit, reconnect (`online`), tab focus (`visibilitychange`), and periodic checks—never interrupting the student UI.
- Run the self-hosted Node.js sync receiver and review portal in `sync-server/` on MC or Jolly (local history files under `sync-server/data/` are gitignored).

## Deploy on Vercel (Hobby)

1. Push this project to GitHub and import it in Vercel.
2. In the project, open **Storage** → **Create** → **Blob**. Connect the store to this project and enable it for Production. Vercel adds `BLOB_READ_WRITE_TOKEN` and `BLOB_STORE_ID`. Saves do not stick on Vercel without Blob, because the serverless disk is read-only.
3. Optional environment variables: `AUTH_SECRET` (long random string), `ADMIN_USER`, `ADMIN_PASSWORD`. If you omit the admin variables, the login stays `ad` / `6a01`.
   - For optional **Thu hộ** Zalo Bot Platform notifications when a student transitions from unpaid to paid, also add `ZALO_BOT_TOKEN` (and optionally `ZALO_GROUP_ID`, defaulting to `zgr-38b526009d6c74322d7d`).
4. This app saves with public blob access. Leave `BLOB_ACCESS` unset for a public store. Set `BLOB_ACCESS=private` only if the store itself is private.
5. Redeploy after the variables exist. An older deployment does not see variables added later.

## Cloudflare domain

Keep DNS at Cloudflare and point the records at Vercel. Use the exact values shown on the Vercel domain card if they differ.

1. Vercel → Project → **Settings** → **Domains** → add the domain (apex and `www` if you use both).
2. In Cloudflare DNS, set the records to **DNS only** (grey cloud) until Vercel shows the certificate as valid:
   - `A` `@` → `76.76.21.21`
   - `CNAME` `www` → the CNAME target from the Vercel domain card (often a host like `xxxx.vercel-dns-0.com`)
3. Leave the proxy off while the certificate is issued. An orange-cloud proxy hides the real records, so Vercel cannot verify the domain.

After the site is verified you can turn the proxy on if you want, then set SSL/TLS to **Full (strict)**.
