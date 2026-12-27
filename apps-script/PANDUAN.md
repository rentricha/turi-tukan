# Panduan Memindahkan TURI TUKAN ke Google Apps Script + Google Sheets

Seluruh data aplikasi—termasuk **pengguna, kelas, tema harian, laporan kebaikan, verifikasi guru, konfirmasi orang tua, lencana, notifikasi, identitas sekolah, hingga semua tulisan/teks pada desain aplikasi**—tersimpan langsung di dalam Google Sheets.

## 1. Buat Google Sheets & Buka Apps Script
1. Buka [Google Sheets](https://sheets.google.com) dan buat spreadsheet baru (beri nama misal: **Database TURI TUKAN**).
2. Klik menu **Ekstensi** → **Apps Script**.

## 2. Salin Kode
1. Pada file `Code.gs` yang terbuka, hapus isi bawaan lalu tempel seluruh isi file `/apps-script/Code.gs`.
2. Klik ikon **+** di samping *Files* → pilih **HTML** → beri nama **`Index`** (huruf besar `I`, tanpa `.html`).
3. Hapus isi bawaan file `Index.html`, lalu tempel seluruh isi file `/apps-script/Index.html`.
4. Tekan **Ctrl + S** (Simpan).

## 3. Inisialisasi Database di Google Sheets
1. Di editor Apps Script, pilih fungsi **`setupTuriTukanDatabase`** pada dropdown di bagian atas, lalu klik **Jalankan (Run)**.
2. Saat muncul permintaan izin akses Google Sheets, klik **Review permissions** → pilih akun Google Anda → **Advanced** → **Go to ... (unsafe)** → **Allow**.
3. Kembali ke Google Sheets: 15 sheet otomatis terbuat lengkap dengan data contoh (`ui_texts`, `school_settings`, `users_admin_guru`, `users_siswa`, `users_orang_tua`, `classes`, `kindness_themes`, `kindness_reports`, `verifications`, `parent_confirmations`, `rewards`, `student_rewards`, `notifications`, `sessions`, `sync_logs`).
   - Data akun pengguna dipisahkan menjadi 3 sheet:
     - **`users_admin_guru`** — akun Admin & Guru
     - **`users_siswa`** — akun Siswa (termasuk kolom **`nisn`** dan **`birth_place_date`** / Tempat/Tgl. Lahir)
     - **`users_orang_tua`** — akun Orang Tua
   - Jika spreadsheet lama masih memakai satu sheet `users`, jalankan menu **`TURI TUKAN → Pisahkan Sheet User (Admin & Guru / Siswa / Orang Tua)`** untuk memindahkan data otomatis tanpa menghapus sheet `users` lama (disimpan sebagai cadangan).

## 4. Publikasikan sebagai Aplikasi Web
1. Di Apps Script, klik **Terapkan (Deploy)** → **Deployment baru (New deployment)**.
2. Klik ikon roda gigi di samping *Select type* → pilih **Aplikasi web (Web app)**.
3. Atur:
   - **Jalankan sebagai (Execute as)**: Saya (Me)
   - **Siapa yang memiliki akses (Who has access)**: Siapa saja (Anyone)
4. Klik **Terapkan (Deploy)** → salin **URL Aplikasi Web** yang muncul untuk dibagikan kepada Guru, Orang Tua, dan Siswa.

## 5. Akun Default Siap Pakai
| Peran | Username | Password Default | Keterangan |
|---|---|---|---|
| Admin Sekolah | `adm_admin` | `adm_123` | Kelola seluruh data & teks aplikasi |
| Guru (Kelas IV) | `gr_rahma` | `gr_123` | Otomatis melihat siswa kelas IV |
| Guru (Belum ditugaskan) | `gr_budi` | `gr_123` | Dapat ditugaskan ke kelas lain oleh Admin |
| Orang Tua (Aisyah) | `ot_siti` | `ot_123` | Otomatis terhubung ke laporan Aisyah |
| Orang Tua (Bima) | `ot_hendra` | `ot_123` | Otomatis terhubung ke laporan Bima |
| Siswa (Kelas IV) | `sw_aisyah` | `sw_123` | Anak Ibu Siti |
| Siswa (Kelas IV) | `sw_bima` | `sw_123` | Anak Pak Hendra |
| Siswa (Kelas IV) | `sw_citra` | `sw_123` | Siswa kelas IV |

> **Catatan keamanan & pemulihan akun Admin**: Password di sheet pengguna (`users_admin_guru`, `users_siswa`, `users_orang_tua`) disimpan dalam bentuk **hash SHA-256 + salt** (bukan teks biasa). Jika akun `adm_admin` belum bisa login atau terhapus, jalankan fungsi **`resetAdminAccount`** di editor Apps Script atau pilih menu **`TURI TUKAN → Perbaiki / Reset Akun Admin (adm_admin / adm_123)`** di Google Sheets, lalu buat **Deploy → Kelola deployment → Edit → Versi baru**. Untuk mengganti atau mereset semua password, gunakan form **Akun & Koneksi** di dashboard Admin atau menu `TURI TUKAN → Reset Password Semua ke Default`.

## 6. Mengubah Tulisan pada Desain Aplikasi
Anda punya dua cara:
- **Langsung di Google Sheets**: Buka sheet **`ui_texts`**, ubah isi kolom **`text_value`**, lalu refresh halaman aplikasi.
- **Dari Aplikasi**: Login sebagai `adm_admin` → tab **Teks Aplikasi** → ubah teks dan klik **Simpan**.

## 7. Sinkronisasi Dua Arah Firebase ↔ Google Sheets
1. Pastikan isi terbaru `Code.gs` dan `Index.html` sudah disalin ke Apps Script.
2. Klik **Terapkan (Deploy)** → **Kelola deployment** → ikon pensil (**Edit**) → pilih **Versi baru (New version)** → **Terapkan (Deploy)**. Pastikan akses disetel ke **Siapa saja (Anyone)**, lalu salin URL Web App berakhiran **`/exec`**.
3. Ambil **Token Sinkronisasi Rahasia** melalui menu Google Sheets **`TURI TUKAN → Pengaturan Sinkronisasi Firebase`** atau dari aplikasi Apps Script: login Admin → tab **Sinkronisasi Firebase**.
4. Buka aplikasi web Firebase sebagai **Admin** → masuk ke menu **Sinkronisasi Sheets**.
5. Tempel **URL Web App (`/exec`)** dan **Token Sinkronisasi**, klik **Simpan Pengaturan**, lalu klik **Uji Koneksi**.
6. Gunakan tombol:
   - **Sinkron Dua Arah**: menggabungkan perubahan terbaru dari Firebase dan Google Sheets.
   - **Kirim Firebase → Sheets**: mengirim data Firebase ke Spreadsheet (hash password di Sheets tetap aman).
   - **Tarik Sheets → Firebase**: mengambil data terbaru dari Spreadsheet ke Firestore.

> **Keamanan**: Hanya Admin yang dapat melihat/mengubah pengaturan sinkronisasi. Password akun (`password_hash`) dan token sesi tidak pernah diekspor dari Google Sheets.

