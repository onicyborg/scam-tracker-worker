# Panduan agent ScamTracker

Panduan ini berlaku untuk pekerjaan di folder proyek dan di tiga repo ScamTracker.

| Repo | Tanggung jawab |
|---|---|
| [scam-tracker-fe](https://github.com/onicyborg/scam-tracker-fe) | Frontend Next.js. |
| [scam-tracker-be](https://github.com/onicyborg/scam-tracker-be) | API NestJS/Express, kontrak, dan migrasi Drizzle. Konfigurasi deployment bersama ada di `deploy/`. |
| [scam-tracker-worker](https://github.com/onicyborg/scam-tracker-worker) | Pemrosesan job BullMQ. |

## Branch, PR, dan deployment

1. Ambil perubahan terbaru dari remote, lalu buat setiap branch kerja dari `origin/main`. Aturan ini berlaku untuk fitur, perbaikan, dokumentasi, konfigurasi, dan hotfix. Jika branch belum tersedia pada repo baru, berhenti sebelum membuat branch kerja dan periksa status inisialisasi repo.
2. Commit dan push perubahan ke branch kerja. Gunakan `main` sebagai target pull request. Jalankan pemeriksaan yang relevan sebelum perubahan masuk ke `main`.
3. Hanya pemilik proyek yang melakukan merge `main` ke `development` secara manual. Agent dan workflow dilarang membuat commit, push, merge, cherry-pick, reset, atau mutasi lain pada `development`. Operasi baca untuk memeriksa status deployment diperbolehkan.
4. `development` adalah sumber deployment production. Setelah merge manual oleh pemilik proyek, workflow dapat membangun atau memakai artefak dari commit yang sudah dipromosikan ke `development`. Pemeriksaan branch kerja dan PR ke `main` hanya menjalankan validasi. Jalankan QA dan dry run di lokal atau CI yang terisolasi. Perubahan konfigurasi deployment dan rollback yang memerlukan perubahan Git mengikuti alur branch kerja ke `main`, lalu promosi manual.

Sertakan aturan ini di root setiap repo saat mulai menyiapkan checkout yang berdiri sendiri. Simpan salinannya sebagai `AGENTS.md` agar aturan terbaca saat agent bekerja dari repo tersebut.

File skill dan acuan produk berada di workspace utama ScamTracker. Saat membaca salinan panduan ini dari `repos/scam-tracker-*`, buka tautan skill dan acuan produk dari root workspace utama.

## Acuan kerja dan verifikasi

- Gunakan [Ponytail](.agents/skills/ponytail/SKILL.md) saat mengerjakan kode. Ikuti pendekatan terkecil yang memenuhi scope dan pengujian yang ditetapkan PRD serta SRS.
- Gunakan [NestJS Best Practices](.agents/skills/nestjs-best-practices/SKILL.md) untuk pola modul, dependency injection, penanganan error, keamanan, dan pengujian yang sesuai SRS. Backend memakai `ExpressAdapter` dari `@nestjs/platform-express`. Jalankan tes HTTP dengan Supertest pada aplikasi NestJS/Express yang memakai konfigurasi bootstrap dan middleware yang sama dengan aplikasi.
- Baca [Postgres Best Practices](.agents/skills/supabase-postgres-best-practices/SKILL.md) sebelum mengubah skema, migrasi, query, indeks, atau kebijakan akses PostgreSQL. Gunakan panduannya untuk PostgreSQL self-hosted dengan Drizzle sesuai SRS.
- Gunakan [Drizzle Best Practices](.agents/skills/drizzle-best-practices/SKILL.md) untuk skema, relasi, query, dan migrasi Drizzle. Cocokkan contoh dengan versi `drizzle-orm` dan `drizzle-kit` yang dipatok di repo backend. Ikuti SRS untuk pemilihan versi stabil, UUIDv7 internal, dan alur migrasi.
- Gunakan [Hallmark](.agents/skills/hallmark/SKILL.md) untuk merancang halaman baru dengan identitas visual ScamTracker sebagai acuan. Redesign halaman yang sudah ada memakai Hallmark jika pengguna memintanya secara eksplisit.
- Gunakan [Impeccable](.agents/skills/impeccable/SKILL.md) untuk meninjau dan memoles UI, termasuk hierarki, aksesibilitas, dan responsivitas. Gunakan identitas visual ScamTracker sebagai acuan dan verifikasi hasil di Chrome DevTools MCP.
- Gunakan [Taste Skill](.agents/skills/design-taste-frontend/SKILL.md) sebagai referensi art direction dan komposisi untuk landing page atau halaman produk. Terapkan aset, token, dan kebutuhan aksesibilitas ScamTracker saat mengambil referensi.
- Baca [effect-ui](.agents/skills/effect-ui/SKILL.md) sebelum membuat, mengubah, atau meninjau UI frontend. Gunakan skill ini sebagai acuan utama untuk animasi dan efek. Batasi efek dekoratif pada halaman pemasaran sesuai katalog, gunakan transisi fungsional pada alur aplikasi, dan hormati `prefers-reduced-motion`. Ikuti Project Brief, PRD, dan SRS sebagai acuan produk.
- Gunakan [PRD](docs/PRD.md) untuk perilaku produk, [SRS](docs/SRS.md) untuk kontrak teknis, dan [Brand Identity](brand-identity/BRAND_IDENTITY.md) untuk panduan UI. Gunakan [panduan GOWA](docs/GOWA_OTP_INTEGRATION.md) untuk OTP WhatsApp. Jika bekerja dari checkout terpisah, gunakan dokumen tersebut dari workspace desain atau lokasi yang disepakati di repo backend.
- Pertahankan kontrak OpenAPI dan job yang kompatibel saat repo dirilis terpisah. Tempatkan perubahan skema dan migrasi di backend. Uji versi frontend, backend, dan worker yang akan dirilis bersama.
- Jalankan QA browser interaktif melalui Chrome DevTools MCP. Jalankan tes otomatis dan pemeriksaan observabilitas lewat perintah repo, CI, atau API internal. Gunakan data sintetis untuk lokal dan CI, serta laporkan pemeriksaan yang belum bisa dijalankan.
- Simpan credential di secret manager, GitHub Actions Secrets, atau konfigurasi privat server. Jauhkan secret, OTP, dan data pribadi dari commit, log, serta artefak pengujian.

## Skill desain tambahan

Baca skill yang sesuai dengan tugas dan gunakan Brand Identity ScamTracker sebagai acuan visual. Untuk animasi dan efek frontend, ikuti effect-ui. Verifikasi UI lewat Chrome DevTools MCP.

| Skill | Kapan digunakan |
|---|---|
| [Brand](.agents/skills/brand/SKILL.md) | Menulis materi bermerek, menyelaraskan nada bahasa, atau memeriksa konsistensi identitas dan aset. |
| [Design](.agents/skills/design/SKILL.md) | Mengerjakan konsep desain visual lintas aset ketika tugas mencakup identitas, logo, ikon, atau materi kampanye. |
| [Design System](.agents/skills/design-system/SKILL.md) | Membuat dan memperbarui token desain, spesifikasi komponen, serta dokumentasi design system. |
| [UI Styling](.agents/skills/ui-styling/SKILL.md) | Mengimplementasikan tampilan dengan Tailwind CSS dan shadcn/ui, termasuk formulir, dialog, tabel, serta perilaku responsif. |
| [UI UX Pro Max](.agents/skills/ui-ux-pro-max/SKILL.md) | Merancang atau meninjau alur interaksi, hierarki, aksesibilitas, layout responsif, tipografi, dan visualisasi data. |
| [Banner Design](.agents/skills/banner-design/SKILL.md) | Membuat banner kampanye, materi sosial, iklan, atau aset hero saat diminta. |
| [Slides](.agents/skills/slides/SKILL.md) | Membuat presentasi HTML bermerek untuk demo, pembaruan proyek, atau materi lain yang diminta dalam format tersebut. |
