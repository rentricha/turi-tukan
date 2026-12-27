/**
 * ============================================================================
 * TURI TUKAN — Satu Hari Satu Kebaikan
 * Backend Google Apps Script + Google Sheets Database (Full Version)
 * ============================================================================
 * Semua data tersimpan di Google Sheets, termasuk:
 *  - ui_texts             (SEMUA tulisan/teks pada desain aplikasi)
 *  - school_settings      (Identitas sekolah lengkap & periode program)
 *  - users_admin_guru     (Akun Admin & Guru; password di-hash SHA-256)
 *  - users_siswa          (Akun Siswa + NISN & Tempat/Tgl. Lahir)
 *  - users_orang_tua      (Akun Orang Tua & tautan anak)
 *  - classes              (Rombongan belajar & wali kelas)
 *  - kindness_themes      (Tema harian Lampiran A Senin–Sabtu)
 *  - kindness_reports     (Laporan harian siswa, 1 laporan/hari/siswa)
 *  - verifications        (Riwayat keputusan verifikasi guru)
 *  - parent_confirmations (Riwayat konfirmasi pendampingan orang tua)
 *  - rewards              (Master lencana apresiasi)
 *  - student_rewards      (Lencana yang diperoleh siswa)
 *  - notifications        (Notifikasi lintas peran)
 *  - sessions             (Token sesi login aman)
 *
 * Cara Setup Pertama Kali:
 *  1. Buka Google Sheets baru → Ekstensi → Apps Script.
 *  2. Salin file ini ke Code.gs, buat file HTML bernama Index lalu salin Index.html.
 *  3. Simpan (Ctrl+S), lalu jalankan fungsi `setupTuriTukanDatabase` sekali.
 *  4. Klik Terapkan (Deploy) → Deployment baru → Jenis: Aplikasi web.
 *     - Jalankan sebagai: Saya (Me)
 *     - Siapa yang memiliki akses: Siapa saja (Anyone)
 *  5. Buka URL aplikasi web yang muncul!
 */

// Jika script terpisah dari spreadsheet (standalone), isi ID spreadsheet di sini.
// Jika script dibuat lewat menu Ekstensi → Apps Script di dalam Sheet, biarkan kosong.
const SPREADSHEET_ID = '';
const SESSION_TTL_HOURS = 24 * 30; // 30 hari agar orang tua/siswa tidak perlu login berulang setiap hari

const SHEET_SCHEMAS = {
  ui_texts: ['key', 'section', 'label_info', 'text_value'],
  school_settings: ['key', 'value', 'description'],
  users_admin_guru: [
    'uid', 'username', 'password_hash', 'full_name', 'role',
    'teacher_class_ids', 'employee_no', 'phone', 'email',
    'is_active', 'created_at', 'updated_at',
  ],
  users_siswa: [
    'uid', 'username', 'password_hash', 'full_name', 'role',
    'class_id', 'class_name', 'parent_uid', 'parent_name',
    'student_number', 'nisn', 'birth_place_date',
    'phone', 'email', 'is_active', 'created_at', 'updated_at',
  ],
  users_orang_tua: [
    'uid', 'username', 'password_hash', 'full_name', 'role',
    'linked_student_ids', 'phone', 'email',
    'is_active', 'created_at', 'updated_at',
  ],
  classes: [
    'id', 'name', 'grade_level', 'academic_year',
    'teacher_uid', 'teacher_name', 'is_active', 'created_at', 'updated_at',
  ],
  kindness_themes: [
    'id', 'theme_name', 'weekday', 'weekday_label', 'description',
    'example_actions', 'illustration_key', 'status', 'created_at', 'updated_at',
  ],
  kindness_reports: [
    'id', 'student_uid', 'student_name', 'class_id', 'class_name',
    'theme_id', 'theme_name', 'activity_date', 'action_summary', 'story',
    'photo_url', 'status', 'latest_teacher_note', 'verified_by_uid',
    'verified_by_name', 'verified_at', 'parent_confirmed', 'parent_note',
    'created_at', 'updated_at', 'submitted_at',
  ],
  verifications: [
    'id', 'report_id', 'teacher_uid', 'teacher_name', 'decision', 'note', 'verified_at',
  ],
  parent_confirmations: [
    'id', 'report_id', 'parent_uid', 'parent_name', 'confirmed', 'note', 'created_at',
  ],
  rewards: [
    'id', 'reward_name', 'description', 'criteria_leaves', 'icon_key', 'active', 'created_at', 'updated_at',
  ],
  student_rewards: [
    'id', 'student_uid', 'class_id', 'reward_id', 'reward_name', 'icon_key', 'earned_at',
  ],
  notifications: [
    'id', 'user_id', 'title', 'message', 'type', 'is_read', 'related_report_id', 'created_at',
  ],
  sessions: ['token', 'uid', 'created_at', 'expires_at'],
  sync_logs: ['timestamp', 'direction', 'source', 'summary', 'status'],
};

const DEFAULT_PASSWORDS = {
  admin: 'adm_123',
  guru: 'gr_123',
  orang_tua: 'ot_123',
  siswa: 'sw_123',
};

// Semua tulisan pada desain aplikasi — bisa diedit langsung di sheet `ui_texts`!
const DEFAULT_UI_TEXTS = [
  // Brand & Header
  ['app_title', 'umum', 'Nama utama aplikasi', 'TURI TUKAN'],
  ['app_subtitle', 'umum', 'Subjudul program', 'Satu Hari Satu Kebaikan'],
  ['app_tagline_badge', 'landing', 'Label kecil di atas judul hero', 'Satu Hari Satu Kebaikan · Sekolah Dasar'],
  ['nav_themes', 'landing', 'Menu navigasi Tema Harian', 'Tema Harian'],
  ['nav_roles', 'landing', 'Menu navigasi Peran', 'Peran Pengguna'],
  ['nav_principles', 'landing', 'Menu navigasi Prinsip', 'Prinsip Aman'],
  ['nav_login_btn', 'landing', 'Tombol Masuk di header', 'Masuk'],
  ['btn_logout', 'umum', 'Tombol keluar aplikasi', 'Keluar'],
  ['footer_left', 'landing', 'Footer kiri', 'TURI TUKAN · Satu Hari Satu Kebaikan'],
  ['footer_right', 'landing', 'Footer kanan', 'Program Pembiasaan Karakter Positif Sekolah Dasar'],

  // Hero & Login
  ['hero_heading', 'landing', 'Judul utama halaman depan', 'Menumbuhkan kebiasaan baik setiap hari bersama sekolah dan keluarga'],
  ['hero_desc', 'landing', 'Deskripsi utama halaman depan', 'Ruang refleksi dan pembiasaan karakter positif untuk siswa Sekolah Dasar. Setiap kebaikan yang diverifikasi guru menumbuhkan satu daun baru pada Pohon Kebaikan — tanpa pemeringkatan publik dan tanpa label negatif.'],
  ['hero_tree_caption', 'landing', 'Keterangan di bawah ilustrasi pohon', 'Ilustrasi pertumbuhan Pohon Kebaikan dari 8 laporan disetujui'],
  ['login_kicker', 'login', 'Label kecil di atas form login', 'Akses Akun TURI TUKAN'],
  ['login_title', 'login', 'Judul kartu login', 'Masuk dengan Username & Password'],
  ['login_subtitle', 'login', 'Deskripsi di bawah judul login', 'Otomatis masuk ke halaman Admin, Guru, Orang Tua, atau Siswa sesuai akun Anda.'],
  ['login_username_label', 'login', 'Label input username', 'Username'],
  ['login_username_placeholder', 'login', 'Placeholder input username', 'Contoh: gr_rahma, ot_siti, sw_aisyah'],
  ['login_password_label', 'login', 'Label input password', 'Password'],
  ['login_password_placeholder', 'login', 'Placeholder input password', 'Masukkan password akun'],
  ['login_submit_btn', 'login', 'Teks tombol masuk', 'Masuk Sekarang'],
  ['login_hint_title', 'login', 'Judul panduan username & password default', 'Format username & password default:'],
  ['login_hint_admin', 'login', 'Baris contoh Admin', 'Admin (kode adm_)'],
  ['login_hint_guru', 'login', 'Baris contoh Guru', 'Guru (kode gr_)'],
  ['login_hint_ortu', 'login', 'Baris contoh Orang Tua', 'Orang Tua (kode ot_)'],
  ['login_hint_siswa', 'login', 'Baris contoh Siswa', 'Siswa (kode sw_)'],

  // Landing Sections
  ['themes_section_title', 'landing', 'Judul bagian jadwal tema', 'Tema kebaikan harian Senin hingga Sabtu'],
  ['themes_section_desc', 'landing', 'Deskripsi bagian jadwal tema', 'Jadwal pembiasaan terarah yang dapat disesuaikan oleh Admin sekolah langsung dari Google Sheets atau dashboard Admin.'],
  ['roles_section_title', 'landing', 'Judul bagian empat peran', 'Kolaborasi empat peran dalam satu sistem'],
  ['roles_section_desc', 'landing', 'Deskripsi bagian empat peran', 'Setiap pengguna hanya dapat melihat dan mengelola data sesuai kewenangannya.'],
  ['role_siswa_title', 'landing', 'Judul kartu peran Siswa', 'Siswa'],
  ['role_siswa_desc', 'landing', 'Deskripsi kartu peran Siswa', 'Membaca tantangan harian, menulis cerita kebaikan, menyimpan draf, dan merawat Pohon Kebaikan.'],
  ['role_guru_title', 'landing', 'Judul kartu peran Guru', 'Guru'],
  ['role_guru_desc', 'landing', 'Deskripsi kartu peran Guru', 'Memeriksa laporan kelas binaan, menyetujui atau meminta perbaikan dengan catatan ramah, serta mengunduh rekap.'],
  ['role_ortu_title', 'landing', 'Judul kartu peran Orang Tua', 'Orang Tua'],
  ['role_ortu_desc', 'landing', 'Deskripsi kartu peran Orang Tua', 'Mendampingi kegiatan di rumah, memberi konfirmasi pendampingan, dan menuliskan pesan semangat.'],
  ['role_admin_title', 'landing', 'Judul kartu peran Admin', 'Admin Sekolah'],
  ['role_admin_desc', 'landing', 'Deskripsi kartu peran Admin', 'Mengelola pengguna, kelas, tema, lencana, identitas sekolah, serta seluruh teks aplikasi.'],
  ['principle_kicker', 'landing', 'Label prinsip perlindungan anak', 'Perlindungan Data & Pendidikan Karakter'],
  ['principle_title', 'landing', 'Judul kotak prinsip', 'Setiap anak diberi kesempatan untuk bertumbuh'],
  ['principle_desc', 'landing', 'Isi kotak prinsip', 'TURI TUKAN berfungsi sebagai alat bantu pembiasaan dan refleksi, bukan untuk memberi cap baik atau buruk kepada peserta didik. Data pribadi diminimalkan, laporan tidak ditampilkan ke publik, dan foto bersifat sukarela.'],
  ['principle_cta', 'landing', 'Tombol kotak prinsip', 'Mulai Sekarang'],

  // Student View
  ['student_greeting_prefix', 'siswa', 'Sapaan awal siswa', 'Halo'],
  ['student_today_label', 'siswa', 'Label tema hari ini', 'Tema Kebaikan Hari Ini'],
  ['student_cta_report', 'siswa', 'Tombol mulai melapor', 'Ayo Berbuat Baik'],
  ['student_tree_title', 'siswa', 'Judul kartu Pohon Kebaikan', 'Pohon Kebaikanku'],
  ['student_tree_helper', 'siswa', 'Teks keterangan pohon', 'Daun tumbuh dari setiap laporan kebaikan yang telah disetujui guru.'],
  ['student_form_title', 'siswa', 'Judul formulir laporan', 'Laporkan Kebaikan'],
  ['student_action_label', 'siswa', 'Label ringkasan kegiatan', 'Apa kebaikan yang kamu lakukan?'],
  ['student_action_placeholder', 'siswa', 'Placeholder ringkasan', 'Contoh: Meminjamkan pensil kepada teman'],
  ['student_story_label', 'siswa', 'Label cerita pengalaman', 'Ceritakan pengalamanmu'],
  ['student_story_placeholder', 'siswa', 'Placeholder cerita', 'Hari ini saya membantu...'],
  ['student_photo_label', 'siswa', 'Label tautan foto opsional', 'Tautan Foto Dokumentasi (Opsional, HTTPS)'],
  ['student_photo_note', 'siswa', 'Pengingat privasi foto', 'Foto tidak wajib. Pastikan tidak memuat wajah atau data pribadi teman tanpa izin.'],
  ['student_btn_draft', 'siswa', 'Tombol simpan draf', 'Simpan Draf'],
  ['student_btn_submit', 'siswa', 'Tombol kirim laporan', 'Kirim Laporan'],
  ['student_msg_submitted', 'pesan', 'Pesan sukses kirim laporan', 'Laporanmu sudah terkirim. Terima kasih sudah berbuat baik!'],
  ['student_msg_draft', 'pesan', 'Pesan sukses simpan draf', 'Draf berhasil disimpan. Kamu masih bisa melengkapinya nanti.'],
  ['student_msg_story_short', 'pesan', 'Pesan cerita terlalu pendek', 'Ceritakan sedikit kebaikan yang sudah kamu lakukan, ya. (Minimal 10 karakter)'],
  ['student_msg_empty_today', 'pesan', 'Pesan positif belum melapor (BR-08)', 'Belum sempat melapor? Tidak apa-apa. Besok ada kesempatan berbuat baik lagi.'],

  // Teacher View
  ['teacher_title', 'guru', 'Judul dashboard guru', 'Dashboard Guru'],
  ['teacher_subtitle', 'guru', 'Subjudul dashboard guru', 'Periksa laporan kelas binaan dan berikan catatan ramah yang membangun.'],
  ['teacher_btn_approve', 'guru', 'Tombol setujui laporan', 'Setujui Laporan'],
  ['teacher_btn_revision', 'guru', 'Tombol kembalikan laporan', 'Perlu Perbaikan'],
  ['teacher_note_label', 'guru', 'Label catatan guru', 'Catatan Guru (wajib diisi jika perlu perbaikan)'],
  ['teacher_note_placeholder', 'guru', 'Placeholder catatan guru', 'Tuliskan apresiasi atau saran ramah untuk siswa...'],
  ['teacher_msg_note_required', 'pesan', 'Pesan catatan wajib (BR-06)', 'Mohon isi catatan ramah dan spesifik sebelum meminta perbaikan.'],
  ['teacher_btn_export_csv', 'guru', 'Tombol unduh CSV', 'Unduh CSV/Excel'],
  ['teacher_btn_print_pdf', 'guru', 'Tombol cetak PDF', 'Cetak / PDF'],

  // Parent View
  ['parent_title', 'orang_tua', 'Judul dashboard orang tua', 'Pendampingan Orang Tua'],
  ['parent_subtitle', 'orang_tua', 'Subjudul dashboard orang tua', 'Dampingi kebaikan ananda dan kirimkan pesan semangat dari rumah.'],
  ['parent_confirm_label', 'orang_tua', 'Label checkbox konfirmasi', 'Saya mengonfirmasi kegiatan kebaikan ini'],
  ['parent_note_placeholder', 'orang_tua', 'Placeholder pesan semangat orang tua', 'Tuliskan pesan semangat untuk ananda...'],
  ['parent_btn_confirm', 'orang_tua', 'Tombol simpan konfirmasi', 'Simpan Konfirmasi & Semangat'],
  ['parent_helper_note', 'orang_tua', 'Catatan kebijakan BR-09', 'Konfirmasi orang tua bersifat pendampingan untuk mempererat kolaborasi rumah dan sekolah.'],

  // Admin View
  ['admin_title', 'admin', 'Judul dashboard admin', 'Dashboard Admin Sekolah'],
  ['admin_subtitle', 'admin', 'Subjudul dashboard admin', 'Seluruh data tersimpan langsung di Google Sheets dan sinkron secara otomatis.'],
  ['admin_tab_overview', 'admin', 'Tab ringkasan', 'Ringkasan'],
  ['admin_tab_users', 'admin', 'Tab akun & koneksi', 'Akun & Koneksi'],
  ['admin_tab_classes', 'admin', 'Tab kelas', 'Kelas'],
  ['admin_tab_themes', 'admin', 'Tab tema harian', 'Tema Harian'],
  ['admin_tab_rewards', 'admin', 'Tab lencana', 'Lencana'],
  ['admin_tab_school', 'admin', 'Tab identitas sekolah', 'Identitas Sekolah'],
  ['admin_tab_texts', 'admin', 'Tab teks desain aplikasi', 'Teks Aplikasi'],
  ['admin_tab_sync', 'admin', 'Tab sinkronisasi Firebase', 'Sinkronisasi Firebase'],

  // Status Labels
  ['status_draft', 'status', 'Label status draf', 'Draf'],
  ['status_submitted', 'status', 'Label status menunggu', 'Menunggu Verifikasi'],
  ['status_revision', 'status', 'Label status perbaikan', 'Perlu Perbaikan'],
  ['status_approved', 'status', 'Label status disetujui', 'Disetujui'],

  // Letterhead
  ['letterhead_sign_left', 'cetak', 'Judul tanda tangan kiri', 'Kepala Sekolah'],
  ['letterhead_sign_right', 'cetak', 'Judul tanda tangan kanan', 'Guru Kelas / Koordinator'],
  ['letterhead_knowing', 'cetak', 'Teks mengetahui', 'Mengetahui,'],
];

const DEFAULT_SCHOOL_SETTINGS = [
  ['school_name', 'SDN Harapan Nusantara', 'Nama resmi sekolah'],
  ['npsn', '20104567', 'Nomor Pokok Sekolah Nasional'],
  ['school_level', 'SD Negeri', 'Status atau jenjang sekolah'],
  ['address', 'Jl. Pendidikan No. 12, Kelurahan Sukamaju', 'Alamat lengkap sekolah'],
  ['city', 'Kota Bandung', 'Kota / Kabupaten'],
  ['province', 'Jawa Barat', 'Provinsi'],
  ['postal_code', '40123', 'Kode Pos'],
  ['school_phone', '(022) 7201234', 'Telepon sekolah'],
  ['school_email', 'info@sdnharapannusantara.sch.id', 'Email resmi sekolah'],
  ['website', 'https://sdnharapannusantara.sch.id', 'Website sekolah (opsional)'],
  ['principal_name', 'Drs. Ahmad Hidayat, M.Pd.', 'Nama Kepala Sekolah'],
  ['principal_nip', '197003151996031002', 'NIP Kepala Sekolah'],
  ['coordinator_name', 'Ibu Rahma Hidayati, S.Pd.', 'Koordinator Program TURI TUKAN'],
  ['motto', 'Berakhlak Mulia, Peduli Sesama, Cinta Lingkungan', 'Motto / visi singkat sekolah'],
  ['logo_url', '', 'Tautan HTTPS logo sekolah (opsional)'],
  ['academic_year', '2026/2027', 'Tahun ajaran aktif'],
  ['semester', 'Ganjil', 'Semester aktif (Ganjil / Genap)'],
  ['period_start', '2026-07-13', 'Tanggal mulai periode (YYYY-MM-DD)'],
  ['period_end', '2026-12-23', 'Tanggal selesai periode (YYYY-MM-DD)'],
  ['saturday_active', 'true', 'Tema Sabtu aktif (true / false)'],
  ['special_theme_note', 'Minggu tenang & apresiasi karakter positif semester ganjil.', 'Catatan khusus / hari libur'],
];

// ============================================================================
// MENU & WEB APP ENTRYPOINT
// ============================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('TURI TUKAN')
    .addItem('Setup Database & Data Awal', 'setupTuriTukanDatabase')
    .addItem('Pisahkan & Rapikan Sheet User (Admin & Guru / Siswa / Orang Tua)', 'migrateUsersToRoleSheets')
    .addItem('Hapus Akun & Data Ganda', 'cleanupDuplicateRecords')
    .addItem('Hapus Data Ringkasan & Antrean Semua Kelas', 'clearReportsAndQueues')
    .addItem('Perbaiki / Reset Akun Admin (adm_admin / adm_123)', 'resetAdminAccount')
    .addItem('Cek Status Login Admin (Diagnostik)', 'diagnoseAdminLogin')
    .addItem('Perbaiki Login Akun Orang Tua (ot_123)', 'repairParentAccounts')
    .addItem('Cek Status Login Orang Tua (Diagnostik)', 'diagnoseParentLogin')
    .addItem('Sinkronkan Teks Aplikasi (ui_texts)', 'seedMissingUiTexts_')
    .addItem('Pengaturan Sinkronisasi Firebase', 'showSyncConfigDialog')
    .addItem('Reset Password Semua ke Default', 'resetAllPasswordsToDefault')
    .addToUi();
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('TURI TUKAN — Satu Hari Satu Kebaikan')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ============================================================================
// SPREADSHEET HELPERS
// ============================================================================

function getSpreadsheet_() {
  let ss = null;
  if (SPREADSHEET_ID && SPREADSHEET_ID.trim() !== '') {
    ss = SpreadsheetApp.openById(SPREADSHEET_ID.trim());
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  if (!ss) {
    throw new Error(
      'Spreadsheet tidak ditemukan. Pastikan script dibuat dari menu Ekstensi → Apps Script di dalam Google Sheets, atau isi konstanta SPREADSHEET_ID di baris atas Code.gs.'
    );
  }
  return ss;
}

const ALL_USER_SHEETS = ['users_admin_guru', 'users_siswa', 'users_orang_tua'];

const SHEET_ALIASES = {
  users_admin_guru: [
    'users_admin_guru', 'users_adminguru', 'admin_guru', 'akun_admin_guru',
    'admin_dan_guru', 'users_admin_dan_guru', 'user_admin_guru',
  ],
  users_siswa: [
    'users_siswa', 'akun_siswa', 'user_siswa', 'siswa', 'murid',
    'peserta_didik', 'data_siswa',
  ],
  users_orang_tua: [
    'users_orang_tua', 'users_orangtua', 'users_ortu', 'akun_orang_tua',
    'akun_orangtua', 'akun_ortu', 'user_orang_tua', 'user_orangtua',
    'orang_tua', 'orangtua', 'ortu', 'wali', 'wali_murid', 'data_orang_tua',
  ],
};

const HEADER_KEY_ALIASES = {
  id: 'uid',
  user_id: 'uid',
  user_uid: 'uid',
  id_user: 'uid',
  id_akun: 'uid',
  nama_pengguna: 'username',
  user_name: 'username',
  nama_akun: 'username',
  password: 'password_hash',
  hash_password: 'password_hash',
  kata_sandi: 'password_hash',
  nama: 'full_name',
  nama_lengkap: 'full_name',
  nama_siswa: 'full_name',
  nama_guru: 'full_name',
  nama_orang_tua: 'full_name',
  peran: 'role',
  jabatan: 'role',
  hak_akses: 'role',
  group: 'role',
  kelompok: 'role',
  id_kelas: 'class_id',
  kelas_id: 'class_id',
  kelas: 'class_name',
  nama_kelas: 'class_name',
  id_orang_tua: 'parent_uid',
  orang_tua_uid: 'parent_uid',
  parent_id: 'parent_uid',
  orang_tua: 'parent_name',
  nama_ortu: 'parent_name',
  nama_wali: 'parent_name',
  kelas_binaan: 'teacher_class_ids',
  kelas_diampu: 'teacher_class_ids',
  id_kelas_guru: 'teacher_class_ids',
  anak_tertaut: 'linked_student_ids',
  id_anak: 'linked_student_ids',
  linked_students: 'linked_student_ids',
  student_ids: 'linked_student_ids',
  nis: 'student_number',
  no_induk: 'student_number',
  nomor_induk: 'student_number',
  ttl: 'birth_place_date',
  tempat_tgl_lahir: 'birth_place_date',
  tempat_tanggal_lahir: 'birth_place_date',
  tempat_lahir_tgl_lahir: 'birth_place_date',
  nip: 'employee_no',
  nuptk: 'employee_no',
  nip_nuptk: 'employee_no',
  telepon: 'phone',
  no_telepon: 'phone',
  no_hp: 'phone',
  hp: 'phone',
  wa: 'phone',
  whatsapp: 'phone',
  surel: 'email',
  aktif: 'is_active',
  status: 'is_active',
  status_aktif: 'is_active',
  dibuat_pada: 'created_at',
  diperbarui_pada: 'updated_at',
};

const TEXT_COLUMN_NAMES_BY_SHEET = {
  users_admin_guru: ['uid', 'username', 'password_hash', 'employee_no', 'phone', 'is_active'],
  users_siswa: ['uid', 'username', 'password_hash', 'student_number', 'nisn', 'birth_place_date', 'phone', 'is_active'],
  users_orang_tua: ['uid', 'username', 'password_hash', 'phone', 'is_active'],
  classes: ['is_active'],
  sessions: ['token', 'uid', 'created_at', 'expires_at'],
  school_settings: ['value'],
};

function normalizeTabKey_(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-&/]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function normalizeHeaderKey_(rawHeader, sheetName) {
  const norm = String(rawHeader || '')
    .trim()
    .toLowerCase()
    .replace(/[\s/.\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (!norm) return '';
  if (ALL_USER_SHEETS.indexOf(sheetName) !== -1 || sheetName === 'users') {
    return HEADER_KEY_ALIASES[norm] || norm;
  }
  return norm;
}

function findSheetByCanonicalName_(ss, canonicalName) {
  const exact = ss.getSheetByName(canonicalName);
  const aliases = SHEET_ALIASES[canonicalName];
  if (!aliases || !aliases.length) return exact;
  if (exact && exact.getLastRow() > 1) return exact;

  const normalizedAliases = aliases.map(normalizeTabKey_);
  const canonicalKey = normalizeTabKey_(canonicalName);
  if (normalizedAliases.indexOf(canonicalKey) === -1) {
    normalizedAliases.push(canonicalKey);
  }
  const allSheets = ss.getSheets();
  let firstEmptyMatch = exact || null;
  for (let i = 0; i < allSheets.length; i++) {
    const s = allSheets[i];
    const key = normalizeTabKey_(s.getName());
    if (normalizedAliases.indexOf(key) !== -1) {
      if (s.getLastRow() > 1) return s;
      if (!firstEmptyMatch) firstEmptyMatch = s;
    }
  }
  return firstEmptyMatch;
}

function findLegacyUsersSheet_(ss) {
  const exact = ss.getSheetByName('users');
  if (exact && exact.getLastRow() > 1) return exact;
  const legacyAliases = ['users', 'user', 'akun_users', 'data_users', 'users_lama', 'pengguna'];
  const allSheets = ss.getSheets();
  let firstEmpty = exact || null;
  for (let i = 0; i < allSheets.length; i++) {
    const s = allSheets[i];
    const key = normalizeTabKey_(s.getName());
    if (legacyAliases.indexOf(key) !== -1) {
      if (s.getLastRow() > 1) return s;
      if (!firstEmpty) firstEmpty = s;
    }
  }
  return firstEmpty;
}

function ensureSchemaColumns_(sheet, sheetName) {
  const schemaHeaders = SHEET_SCHEMAS[sheetName];
  if (!schemaHeaders || !schemaHeaders.length) return;
  if (sheet.getLastRow() < 1) return;
  const existingHeaders = getSheetHeaders_(sheet, sheetName);
  const existingKeys = {};
  existingHeaders.forEach((h) => {
    const key = normalizeHeaderKey_(h, sheetName);
    if (key) existingKeys[key] = true;
  });
  const missing = schemaHeaders.filter((h) => !existingKeys[h]);
  if (!missing.length) return;
  const startCol = Math.max(sheet.getLastColumn(), existingHeaders.length) + 1;
  const neededCols = startCol + missing.length - 1;
  if (typeof sheet.getMaxColumns === 'function' && typeof sheet.insertColumnsAfter === 'function') {
    const maxCols = sheet.getMaxColumns();
    if (neededCols > maxCols) {
      sheet.insertColumnsAfter(maxCols, neededCols - maxCols);
    }
  }
  sheet.getRange(1, startCol, 1, missing.length)
    .setValues([missing])
    .setBackground('#0F5132')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold');
}

function ensureTextFormat_(sheet, sheetName, rowStart, numRows) {
  const names = TEXT_COLUMN_NAMES_BY_SHEET[sheetName];
  if (!names || !names.length || numRows <= 0) return;
  const headers = getSheetHeaders_(sheet, sheetName).map((h) => normalizeHeaderKey_(h, sheetName));
  headers.forEach((canon, idx) => {
    if (canon && names.indexOf(canon) !== -1) {
      sheet.getRange(rowStart, idx + 1, numRows, 1).setNumberFormat('@');
    }
  });
}

function getOrCreateSheet_(name) {
  const ss = getSpreadsheet_();
  let sheet = findSheetByCanonicalName_(ss, name);
  const headers = SHEET_SCHEMAS[name];
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#0F5132')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    ensureTextFormat_(sheet, name, 2, Math.max(sheet.getMaxRows() - 1, 1));
  } else if (sheet.getLastRow() === 0 && headers && headers.length > 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    ensureTextFormat_(sheet, name, 2, Math.max(sheet.getMaxRows() - 1, 1));
  }
  return sheet;
}

function sanitizeCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) return "'" + str;
  return str;
}

function getSheetHeaders_(sheet, sheetName) {
  const fallback = SHEET_SCHEMAS[sheetName] || [];
  const lastCol = sheet.getLastColumn();
  if (sheet.getLastRow() >= 1 && lastCol > 0) {
    const rawHeader = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const clean = rawHeader.map((h) => String(h || '').trim());
    if (clean.some(Boolean)) return clean;
  }
  return fallback;
}

function readTable_(sheetName) {
  const sheet = getOrCreateSheet_(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  const schemaHeaders = SHEET_SCHEMAS[sheetName] || [];
  const sheetHeaders = getSheetHeaders_(sheet, sheetName);
  const canonicalHeaders = sheetHeaders.map((h) => normalizeHeaderKey_(h, sheetName));
  const exactFlags = sheetHeaders.map((rawH, col) => {
    const canon = canonicalHeaders[col];
    return Boolean(canon && normalizeTabKey_(rawH) === canon);
  });
  const colCount = Math.max(sheetHeaders.length, schemaHeaders.length);
  const values = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
  return values
    .map((row, idx) => {
      const obj = { _row: idx + 2 };
      const seenExact = {};
      schemaHeaders.forEach((h) => { obj[h] = ''; });
      canonicalHeaders.forEach((h, col) => {
        if (!h) return;
        const raw = row[col];
        let parsed = '';
        if (raw instanceof Date) {
          if (sheetName === 'sessions' && (h === 'created_at' || h === 'expires_at')) {
            parsed = String(raw.getTime());
          } else if (/_at$/.test(h) || h === 'timestamp') {
            parsed = Utilities.formatDate(raw, Session.getScriptTimeZone() || 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss");
          } else {
            parsed = formatIsoDate_(raw);
          }
        } else {
          parsed = String(raw === null || raw === undefined ? '' : raw);
        }
        const isExact = exactFlags[col];
        // Kolom asli (mis. `is_active`) selalu diprioritaskan di atas kolom alias (mis. `status`).
        // Kolom kosong tidak boleh menimpa nilai yang sudah terisi (terutama untuk flag boolean/status).
        if (isExact) {
          if (parsed.trim() !== '') {
            obj[h] = parsed;
            seenExact[h] = true;
          } else if (!seenExact[h] && String(obj[h] || '').trim() === '') {
            obj[h] = parsed;
            seenExact[h] = true;
          }
        } else if (!seenExact[h]) {
          if (String(obj[h] || '').trim() === '' || parsed.trim() !== '') {
            obj[h] = parsed;
          }
        }
      });
      return obj;
    })
    .filter((obj) => {
      // Lewati baris yang benar-benar kosong di Google Sheets
      return schemaHeaders.some((h) => String(obj[h] || '').trim() !== '');
    });
}

function appendRow_(sheetName, obj) {
  const sheet = getOrCreateSheet_(sheetName);
  ensureSchemaColumns_(sheet, sheetName);
  const headers = getSheetHeaders_(sheet, sheetName);
  const exactKeysPresent = {};
  headers.forEach((h) => {
    const k = normalizeHeaderKey_(h, sheetName);
    if (k && normalizeTabKey_(h) === k) exactKeysPresent[k] = true;
  });
  const row = headers.map((h) => {
    const key = normalizeHeaderKey_(h, sheetName);
    const isExact = key && normalizeTabKey_(h) === key;
    if (key && !isExact && exactKeysPresent[key]) return '';
    return sanitizeCell_(obj[key] !== undefined ? obj[key] : obj[h]);
  });
  const targetRow = sheet.getLastRow() + 1;
  if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }
  ensureTextFormat_(sheet, sheetName, targetRow, 1);
  sheet.getRange(targetRow, 1, 1, headers.length).setValues([row]);
  return targetRow;
}

function updateRow_(sheetName, rowNumber, obj) {
  const sheet = getOrCreateSheet_(sheetName);
  ensureSchemaColumns_(sheet, sheetName);
  const headers = getSheetHeaders_(sheet, sheetName);
  const exactKeysPresent = {};
  headers.forEach((h) => {
    const k = normalizeHeaderKey_(h, sheetName);
    if (k && normalizeTabKey_(h) === k) exactKeysPresent[k] = true;
  });
  let existingRowVals = null;
  const row = headers.map((h, col) => {
    const key = normalizeHeaderKey_(h, sheetName);
    const isExact = key && normalizeTabKey_(h) === key;
    if (key && !isExact && exactKeysPresent[key]) {
      if (!existingRowVals) {
        existingRowVals = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      }
      return existingRowVals[col];
    }
    return sanitizeCell_(obj[key] !== undefined ? obj[key] : obj[h]);
  });
  ensureTextFormat_(sheet, sheetName, rowNumber, 1);
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([row]);
}

// ============================================================================
// ROLE-BASED USER SHEET ROUTING & MIGRATION
// ============================================================================

const USER_COMMON_DEFAULTS = {
  uid: '', username: '', password_hash: '', full_name: '', role: 'siswa',
  class_id: '', class_name: '', parent_uid: '', parent_name: '',
  teacher_class_ids: '', linked_student_ids: '',
  student_number: '', nisn: '', birth_place_date: '',
  employee_no: '', phone: '', email: '',
  is_active: 'true', created_at: '', updated_at: '',
};

function normalizeRole_(rawRole, username, uid, sheetName) {
  const r = String(rawRole || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const un = String(username || '').trim().toLowerCase();
  const id = String(uid || '').trim().toLowerCase();

  const isParentPrefix = un.indexOf('ot_') === 0 || /^(demo_)?(orang_?tua|ortu)_/.test(id);
  const isTeacherPrefix = un.indexOf('gr_') === 0 || /^(demo_)?guru_/.test(id);
  const isAdminPrefix = un.indexOf('adm_') === 0 || /^(demo_)?adm(in)?_/.test(id);

  if (['orang_tua', 'orangtua', 'ortu', 'wali', 'wali_murid', 'parent', 'orang_tua_wali'].indexOf(r) !== -1) {
    return 'orang_tua';
  }
  if (['admin', 'administrator', 'adm', 'operator', 'admin_sekolah'].indexOf(r) !== -1) {
    return 'admin';
  }
  if (['guru', 'teacher', 'wali_kelas', 'pendidik'].indexOf(r) !== -1) {
    return 'guru';
  }

  // Jika role kosong, tidak dikenali, atau keliru tertulis "siswa",
  // deteksi dari awalan username / UID agar akun orang tua, guru, atau admin tidak tercampur ke siswa.
  if (!r || r === 'siswa' || r === 'student' || r === 'murid' || r === 'peserta_didik') {
    if (isParentPrefix) return 'orang_tua';
    if (isTeacherPrefix) return 'guru';
    if (isAdminPrefix) return 'admin';
  }

  if (['siswa', 'student', 'murid', 'peserta_didik'].indexOf(r) !== -1) {
    return 'siswa';
  }

  if (sheetName === 'users_orang_tua') return 'orang_tua';
  if (sheetName === 'users_admin_guru') return 'guru';
  if (sheetName === 'users_siswa') return 'siswa';
  return 'siswa';
}

function getUserSheetNameByRole_(role, username, uid) {
  const r = normalizeRole_(role, username, uid, '');
  if (r === 'admin' || r === 'guru') return 'users_admin_guru';
  if (r === 'orang_tua') return 'users_orang_tua';
  return 'users_siswa';
}

function normalizeUserRecord_(raw, sheetName) {
  const obj = Object.assign({}, USER_COMMON_DEFAULTS, raw || {});
  obj._rawRole = String(obj.role || '').trim();
  obj.role = normalizeRole_(obj.role, obj.username, obj.uid, sheetName);
  obj._sheet = sheetName || getUserSheetNameByRole_(obj.role, obj.username, obj.uid);
  // Jika sel is_active benar-benar kosong (mis. baris baru ditambah manual / migrasi),
  // perlakukan sebagai aktif ('true'). Nilai nonaktif eksplisit ('false', '0', 'nonaktif', 'tidak', 'salah') tetap nonaktif.
  if (String(obj.is_active === null || obj.is_active === undefined ? '' : obj.is_active).trim() === '') {
    obj.is_active = 'true';
  }
  return obj;
}

function readLegacyUsersSheet_() {
  const ss = getSpreadsheet_();
  const legacySheet = findLegacyUsersSheet_(ss);
  if (!legacySheet || legacySheet.getLastRow() <= 1) return [];
  const lastRow = legacySheet.getLastRow();
  const lastCol = Math.max(legacySheet.getLastColumn(), 1);
  const rawHeader = legacySheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => normalizeHeaderKey_(h, 'users'));
  const values = legacySheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  return values
    .map((row) => {
      const obj = Object.assign({}, USER_COMMON_DEFAULTS);
      rawHeader.forEach((h, col) => {
        if (!h) return;
        const raw = row[col];
        if (raw instanceof Date) {
          if (/_at$/.test(h)) {
            obj[h] = Utilities.formatDate(raw, Session.getScriptTimeZone() || 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss");
          } else {
            obj[h] = formatIsoDate_(raw);
          }
        } else {
          obj[h] = String(raw === null || raw === undefined ? '' : raw);
        }
      });
      obj.role = normalizeRole_(obj.role, obj.username, obj.uid, '');
      return obj;
    })
    .filter((u) => String(u.uid || '').trim() !== '' || String(u.username || '').trim() !== '');
}

function migrateLegacyUsersSheet_() {
  ALL_USER_SHEETS.forEach((name) => getOrCreateSheet_(name));
  const legacyRows = readLegacyUsersSheet_();
  if (legacyRows.length === 0) {
    return { migrated: 0, skipped: 0, foundLegacy: 0, bySheet: { users_admin_guru: 0, users_siswa: 0, users_orang_tua: 0 } };
  }
  const existing = readAllUsers_(true);
  const seenUid = {};
  const seenUsername = {};
  existing.forEach((u) => {
    const id = String(u.uid || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    if (id) seenUid[id] = true;
    if (un) seenUsername[un] = true;
  });

  let migrated = 0;
  let skipped = 0;
  const bySheet = { users_admin_guru: 0, users_siswa: 0, users_orang_tua: 0 };
  const now = nowIso_();

  legacyRows.forEach((row) => {
    const uid = String(row.uid || '').trim() || makeId_('user');
    const un = String(row.username || '').trim().toLowerCase();
    if ((uid && seenUid[uid]) || (un && seenUsername[un])) {
      skipped++;
      return;
    }
    row.uid = uid;
    row.role = normalizeRole_(row.role, un, uid, '');
    row.username = un;
    if (!row.created_at) row.created_at = now;
    if (!row.updated_at) row.updated_at = now;
    appendUserRow_(row);
    if (uid) seenUid[uid] = true;
    if (un) seenUsername[un] = true;
    bySheet[row._sheet] = (bySheet[row._sheet] || 0) + 1;
    migrated++;
  });

  SpreadsheetApp.flush();
  return { migrated: migrated, skipped: skipped, foundLegacy: legacyRows.length, bySheet: bySheet };
}

function reconcileUserRoleSheets_() {
  const mig = migrateLegacyUsersSheet_();
  const allUsers = readAllUsers_(true);

  const seenUidBySheet = {};
  const seenUnBySheet = {};
  ALL_USER_SHEETS.forEach((s) => {
    seenUidBySheet[s] = {};
    seenUnBySheet[s] = {};
  });
  allUsers.forEach((u) => {
    const uid = String(u.uid || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    if (uid) seenUidBySheet[u._sheet][uid] = true;
    if (un) seenUnBySheet[u._sheet][un] = true;
  });

  const toDeleteBySheet = {};
  ALL_USER_SHEETS.forEach((s) => { toDeleteBySheet[s] = []; });

  let moved = 0;
  let fixedRole = 0;
  let deduped = 0;
  const movedBySheet = { users_admin_guru: 0, users_siswa: 0, users_orang_tua: 0 };
  const now = nowIso_();

  allUsers.forEach((u) => {
    const uid = String(u.uid || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    const expectedSheet = getUserSheetNameByRole_(u.role, un, uid);
    const needsUid = !uid;
    const needsRoleFix = String(u._rawRole || '').trim().toLowerCase() !== u.role;

    if (expectedSheet !== u._sheet) {
      const nextUid = uid || makeId_('user');
      const alreadyInTarget =
        (nextUid && seenUidBySheet[expectedSheet][nextUid]) ||
        (un && seenUnBySheet[expectedSheet][un]);

      if (!alreadyInTarget) {
        const copy = Object.assign({}, u, {
          uid: nextUid,
          username: un,
          role: u.role,
          updated_at: u.updated_at || now,
        });
        appendRow_(expectedSheet, copy);
        seenUidBySheet[expectedSheet][nextUid] = true;
        if (un) seenUnBySheet[expectedSheet][un] = true;
        movedBySheet[expectedSheet] = (movedBySheet[expectedSheet] || 0) + 1;
        moved++;
      } else {
        deduped++;
      }
      if (u._row) {
        toDeleteBySheet[u._sheet].push(u._row);
      }
    } else if (needsRoleFix || needsUid) {
      if (needsUid) u.uid = makeId_('user');
      u.username = un;
      u.updated_at = now;
      updateRow_(u._sheet, u._row, u);
      fixedRole++;
    }
  });

  // Hapus baris yang dipindahkan dari bawah ke atas per sheet agar nomor baris tidak bergeser
  ALL_USER_SHEETS.forEach((sheetName) => {
    const uniqueRows = {};
    toDeleteBySheet[sheetName].forEach((r) => {
      if (r > 1) uniqueRows[r] = true;
    });
    const sorted = Object.keys(uniqueRows).map(Number).sort((a, b) => b - a);
    if (!sorted.length) return;
    const sheet = getOrCreateSheet_(sheetName);
    sorted.forEach((rowNum) => {
      sheet.deleteRow(rowNum);
    });
  });

  // Pastikan seluruh sheet user memiliki kolom skema lengkap & format teks untuk is_active
  ALL_USER_SHEETS.forEach((sheetName) => {
    const sheet = getOrCreateSheet_(sheetName);
    ensureSchemaColumns_(sheet, sheetName);
    const dataRows = Math.max(sheet.getLastRow() - 1, 1);
    ensureTextFormat_(sheet, sheetName, 2, dataRows);
  });

  // Sinkronkan tautan dua arah Orang Tua <-> Siswa (parent_uid / parent_name / linked_student_ids)
  const freshUsers = readAllUsers_(true);
  const linkFixes = syncParentChildLinks_(freshUsers, now);

  SpreadsheetApp.flush();

  const finalUsers = readAllUsers_(true);
  const sheetCounts = { users_admin_guru: 0, users_siswa: 0, users_orang_tua: 0 };
  const tabNames = {};
  ALL_USER_SHEETS.forEach((name) => {
    tabNames[name] = getOrCreateSheet_(name).getName();
  });
  finalUsers.forEach((u) => {
    sheetCounts[u._sheet] = (sheetCounts[u._sheet] || 0) + 1;
  });

  return {
    migrated: mig.migrated,
    skipped: mig.skipped,
    foundLegacy: mig.foundLegacy,
    bySheet: mig.bySheet,
    moved: moved,
    movedBySheet: movedBySheet,
    fixedRole: fixedRole,
    deduped: deduped,
    linkedParents: linkFixes.parentsUpdated,
    linkedStudents: linkFixes.studentsUpdated,
    sheetCounts: sheetCounts,
    tabNames: tabNames,
  };
}

function migrateUsersToRoleSheets() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const res = reconcileUserRoleSheets_();
    const lines = [
      'Pemisahan & perapian sheet user selesai!',
      '• Dimigrasikan dari sheet lama: ' + res.migrated + ' akun',
      '• Dipindahkan ke sheet peran yang benar: ' + res.moved + ' akun',
      '• Label peran diperbaiki di tempat: ' + res.fixedRole + ' akun',
    ];
    if (res.deduped > 0) {
      lines.push('• Baris ganda lintas sheet dibersihkan: ' + res.deduped + ' akun');
    }
    if ((res.linkedParents || 0) > 0 || (res.linkedStudents || 0) > 0) {
      lines.push('• Tautan Orang Tua ↔ Siswa diselaraskan: ' + (res.linkedParents || 0) + ' orang tua, ' + (res.linkedStudents || 0) + ' siswa');
    }
    lines.push(
      '',
      'Jumlah akun saat ini:',
      '  - ' + res.tabNames.users_admin_guru + ': ' + (res.sheetCounts.users_admin_guru || 0) + ' akun',
      '  - ' + res.tabNames.users_siswa + ': ' + (res.sheetCounts.users_siswa || 0) + ' akun',
      '  - ' + res.tabNames.users_orang_tua + ': ' + (res.sheetCounts.users_orang_tua || 0) + ' akun'
    );
    if (res.foundLegacy > 0) {
      lines.push('', 'Sheet lama "users" tetap disimpan utuh sebagai cadangan.');
    }
    const msg = lines.join('\n');
    Logger.log(msg);
    try {
      SpreadsheetApp.getUi().alert('Pisahkan & Rapikan Sheet User', msg, SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
    return res;
  } finally {
    lock.releaseLock();
  }
}

function adminReconcileUserSheets(token) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const res = reconcileUserRoleSheets_();
    return {
      result: res,
      workspace: loadWorkspaceData_(token),
    };
  } finally {
    lock.releaseLock();
  }
}

function readAllUsers_(skipAutoMigrate) {
  let result = [];
  ALL_USER_SHEETS.forEach((sheetName) => {
    const rows = readTable_(sheetName);
    rows.forEach((r) => {
      result.push(normalizeUserRecord_(r, sheetName));
    });
  });
  if (!skipAutoMigrate && result.length === 0) {
    const legacy = readLegacyUsersSheet_();
    if (legacy.length > 0) {
      migrateLegacyUsersSheet_();
      result = [];
      ALL_USER_SHEETS.forEach((sheetName) => {
        const rows = readTable_(sheetName);
        rows.forEach((r) => {
          result.push(normalizeUserRecord_(r, sheetName));
        });
      });
    }
  }
  return result;
}

function appendUserRow_(rowObj) {
  const targetSheet = getUserSheetNameByRole_(rowObj.role, rowObj.username, rowObj.uid);
  rowObj.role = normalizeRole_(rowObj.role, rowObj.username, rowObj.uid, targetSheet);
  const targetRow = appendRow_(targetSheet, rowObj);
  rowObj._sheet = targetSheet;
  rowObj._row = targetRow;
  return rowObj;
}

function deleteUserRow_(rowObj, allUsersCache) {
  if (!rowObj || !rowObj._sheet || !rowObj._row) return;
  const oldSheet = rowObj._sheet;
  const oldRow = rowObj._row;
  const sheet = getOrCreateSheet_(oldSheet);
  sheet.deleteRow(oldRow);
  if (Array.isArray(allUsersCache)) {
    allUsersCache.forEach((u) => {
      if (u && u !== rowObj && u._sheet === oldSheet && u._row > oldRow) {
        u._row -= 1;
      }
    });
  }
  rowObj._row = 0;
}

function updateUserRow_(rowObj, allUsersCache) {
  const targetSheet = getUserSheetNameByRole_(rowObj.role, rowObj.username, rowObj.uid);
  rowObj.role = normalizeRole_(rowObj.role, rowObj.username, rowObj.uid, targetSheet);
  if (!rowObj._sheet || !rowObj._row) {
    return appendUserRow_(rowObj);
  }
  if (rowObj._sheet !== targetSheet) {
    const oldRef = { _sheet: rowObj._sheet, _row: rowObj._row };
    const newRow = appendRow_(targetSheet, rowObj);
    rowObj._sheet = targetSheet;
    rowObj._row = newRow;
    deleteUserRow_(oldRef, allUsersCache);
    return rowObj;
  }
  updateRow_(targetSheet, rowObj._row, rowObj);
  return rowObj;
}

function nowIso_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss");
}

function formatIsoDate_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
}

function todayStr_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
}

function offsetDateStr_(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return formatIsoDate_(d);
}

function splitCsv_(str) {
  if (!str) return [];
  let items = [];
  if (Array.isArray(str)) {
    items = str;
  } else {
    const cleaned = String(str).trim().replace(/^'+/, '');
    if (!cleaned) return [];
    if (cleaned.charAt(0) === '[' && cleaned.charAt(cleaned.length - 1) === ']') {
      try {
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed)) items = parsed;
      } catch (e) {}
    }
    if (!items.length) {
      items = cleaned.split(/[,;|\r\n]+/);
    }
  }
  const seen = {};
  const out = [];
  items.forEach((s) => {
    const val = String(s === null || s === undefined ? '' : s).trim().replace(/^['"]+|['"]+$/g, '');
    if (val && !seen[val]) {
      seen[val] = true;
      out.push(val);
    }
  });
  return out;
}

function joinCsv_(arr) {
  if (!Array.isArray(arr)) return splitCsv_(arr).join(',');
  return splitCsv_(arr).join(',');
}

function normalizePersonNameKey_(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function cleanSheetId_(val) {
  return String(val === null || val === undefined ? '' : val).trim().replace(/^'+/, '');
}

function normalizeReportStatus_(val) {
  const s = cleanSheetId_(val).toLowerCase();
  if (s === 'approved' || s === 'disetujui') return 'approved';
  if (s === 'submitted' || s === 'menunggu' || s === 'menunggu_verifikasi' || s === 'terkirim') return 'submitted';
  if (s === 'revision' || s === 'perlu_perbaikan' || s === 'revisi') return 'revision';
  if (s === 'draft' || s === 'draf') return 'draft';
  return s || 'draft';
}

function normalizeClassKey_(val) {
  return cleanSheetId_(val)
    .toLowerCase()
    .replace(/^kelas[\s_\-]+/i, '')
    .replace(/[\s\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function isLegacyClassIvAlias_(val) {
  const k = normalizeClassKey_(val);
  return k === 'class_iv' || k === 'class_iv_a' || k === 'class_iv_b' || k === 'iv' || k === 'iv_a' || k === 'iv_b' || k === '4' || k === '4a' || k === '4b';
}

function resolveTeacherClassIds_(teacherObj, classesList) {
  if (!teacherObj) return [];
  const classes = Array.isArray(classesList) ? classesList : [];
  const tUid = cleanSheetId_(teacherObj.uid);
  const tUidLower = tUid.toLowerCase();
  const tUn = cleanSheetId_(teacherObj.username).toLowerCase();
  const tNameKey = normalizePersonNameKey_(teacherObj.full_name || teacherObj.fullName);

  const byKey = {};
  classes.forEach((c) => {
    const cid = cleanSheetId_(c.id);
    if (!cid) return;
    const keys = [
      cid.toLowerCase(),
      normalizeClassKey_(cid),
      normalizeClassKey_(c.name),
      'class_' + normalizeClassKey_(c.name),
    ];
    keys.forEach((k) => {
      if (k && !byKey[k]) byKey[k] = cid;
    });
  });

  const out = [];
  const seen = {};
  const addId = (rawId) => {
    const cleaned = cleanSheetId_(rawId);
    if (!cleaned) return;
    const key = normalizeClassKey_(cleaned);
    let canonical = byKey[cleaned.toLowerCase()] || byKey[key] || byKey['class_' + key] || '';
    if (!canonical && isLegacyClassIvAlias_(cleaned) && byKey['class_iv']) {
      canonical = byKey['class_iv'];
    }
    const finalId = canonical || cleaned;
    const norm = finalId.toLowerCase();
    if (!seen[norm]) {
      seen[norm] = true;
      out.push(finalId);
    }
  };

  // 1) Dari kolom teacher_class_ids pada sheet users_admin_guru
  splitCsv_(teacherObj.teacher_class_ids !== undefined ? teacherObj.teacher_class_ids : teacherObj.teacherClassIds).forEach(addId);

  // 2) Dari sheet classes (teacher_uid / username / nama unik wali kelas)
  classes.forEach((c) => {
    const cTeacherUid = cleanSheetId_(c.teacher_uid !== undefined ? c.teacher_uid : c.teacherUid);
    const cTeacherUidLower = cTeacherUid.toLowerCase();
    const cTeacherNameKey = normalizePersonNameKey_(c.teacher_name !== undefined ? c.teacher_name : c.teacherName);
    const uidMatched = Boolean(cTeacherUid && ((tUid && cTeacherUidLower === tUidLower) || (tUn && cTeacherUidLower === tUn)));
    const nameMatched = Boolean(!cTeacherUid && tNameKey && cTeacherNameKey && cTeacherNameKey === tNameKey);
    if (uidMatched || nameMatched) {
      addId(c.id);
    }
  });

  return out;
}

function isClassIdAllowedForTeacher_(allowedClassIds, targetClassId, targetClassName, classesList) {
  const allowed = Array.isArray(allowedClassIds) ? allowedClassIds : [];
  if (!allowed.length) return false;
  const targetIdClean = cleanSheetId_(targetClassId);
  const targetIdKey = normalizeClassKey_(targetIdClean);
  const targetNameKey = normalizeClassKey_(targetClassName);
  const hasIv = allowed.some((aid) => isLegacyClassIvAlias_(aid));

  for (let i = 0; i < allowed.length; i++) {
    const aidClean = cleanSheetId_(allowed[i]);
    if (!aidClean) continue;
    const aidKey = normalizeClassKey_(aidClean);
    if (targetIdClean && (aidClean.toLowerCase() === targetIdClean.toLowerCase() || (aidKey && aidKey === targetIdKey))) {
      return true;
    }
    if (targetNameKey && (aidKey === targetNameKey || aidKey === 'class_' + targetNameKey)) {
      return true;
    }
  }

  // Dukungan alias kelas IV lama (class_iv_a / class_iv_b -> class_iv)
  if (hasIv && (isLegacyClassIvAlias_(targetIdClean) || isLegacyClassIvAlias_(targetClassName))) {
    return true;
  }

  // Pencocokan melalui nama kelas di tabel classes
  if (Array.isArray(classesList) && targetIdClean) {
    const cls = classesList.find((c) => {
      const ck = normalizeClassKey_(c.id);
      return ck && ck === targetIdKey;
    });
    if (cls) {
      const clsNameKey = normalizeClassKey_(cls.name);
      return allowed.some((aid) => {
        const ak = normalizeClassKey_(aid);
        return ak === clsNameKey || ak === 'class_' + clsNameKey;
      });
    }
  }
  return false;
}

/**
 * Menyelesaikan seluruh relasi Orang Tua <-> Siswa dari berbagai sumber agar orang tua
 * dengan 2+ anak selalu terdeteksi lengkap meskipun data sheet hanya terisi satu sisi,
 * memakai pemisah ; / | / baris baru, memakai username, atau memiliki baris duplikat.
 */
function resolveParentChildLinks_(users) {
  const list = Array.isArray(users) ? users : [];
  const studentsByUid = {};
  const studentsByUn = {};
  const parentsByUid = {};
  const parentsByUn = {};
  const parentsByName = {};

  list.forEach((u) => {
    if (!u) return;
    const uid = String(u.uid || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    if (u.role === 'siswa') {
      if (uid) studentsByUid[uid] = u;
      if (un) studentsByUn[un] = u;
    } else if (u.role === 'orang_tua') {
      if (uid) parentsByUid[uid] = u;
      if (un) parentsByUn[un] = u;
      const nk = normalizePersonNameKey_(u.full_name);
      if (nk) {
        if (!parentsByName[nk]) parentsByName[nk] = [];
        const dup = parentsByName[nk].some((p) => String(p.uid || '').trim() === uid && uid !== '');
        if (!dup) parentsByName[nk].push(u);
      }
    }
  });

  const parentKidsMap = {}; // parentUid -> [studentUid, ...]
  const studentParentMap = {}; // studentUid -> { uid, name }

  const addLink = (parentUid, studentUid) => {
    if (!parentUid || !studentUid) return;
    if (!parentKidsMap[parentUid]) parentKidsMap[parentUid] = [];
    if (parentKidsMap[parentUid].indexOf(studentUid) === -1) {
      parentKidsMap[parentUid].push(studentUid);
    }
    const pObj = parentsByUid[parentUid];
    if (pObj && !studentParentMap[studentUid]) {
      studentParentMap[studentUid] = { uid: parentUid, name: String(pObj.full_name || '').trim() };
    }
  };

  // Pass 1: dari siswa -> orang tua (parent_uid atau username atau nama unik orang tua)
  list.forEach((s) => {
    if (!s || s.role !== 'siswa') return;
    const sUid = String(s.uid || '').trim();
    if (!sUid) return;
    const rawParentRef = String(s.parent_uid || '').trim();
    const refLower = rawParentRef.toLowerCase();
    let matchedParent = null;

    if (rawParentRef) {
      matchedParent = parentsByUid[rawParentRef] || parentsByUn[refLower] || null;
    }
    if (!matchedParent) {
      const pNameKey = normalizePersonNameKey_(s.parent_name);
      if (pNameKey && parentsByName[pNameKey] && parentsByName[pNameKey].length === 1) {
        const candidate = parentsByName[pNameKey][0];
        // Cocokkan lewat nama hanya bila parent_uid kosong atau memang menunjuk ke orang tua tersebut
        if (!rawParentRef || rawParentRef === candidate.uid || refLower === String(candidate.username || '').trim().toLowerCase()) {
          matchedParent = candidate;
        }
      }
    }
    if (matchedParent && matchedParent.uid) {
      addLink(String(matchedParent.uid).trim(), sUid);
    }
  });

  // Pass 2: dari orang tua -> siswa (linked_student_ids: mendukung UID maupun username siswa)
  list.forEach((p) => {
    if (!p || p.role !== 'orang_tua') return;
    const pUid = String(p.uid || '').trim();
    if (!pUid) return;
    const tokens = splitCsv_(p.linked_student_ids);
    tokens.forEach((tok) => {
      const sObj = studentsByUid[tok] || studentsByUn[tok.toLowerCase()] || null;
      if (sObj && sObj.uid) {
        addLink(pUid, String(sObj.uid).trim());
      }
    });
  });

  // Pass 3: pastikan setiap baris duplikat orang tua (username sama) juga tergabung daftar anaknya
  const kidsByParentUn = {};
  list.forEach((p) => {
    if (!p || p.role !== 'orang_tua') return;
    const pUid = String(p.uid || '').trim();
    const pUn = String(p.username || '').trim().toLowerCase();
    if (!pUn || !pUid) return;
    if (!kidsByParentUn[pUn]) kidsByParentUn[pUn] = [];
    (parentKidsMap[pUid] || []).forEach((kidUid) => {
      if (kidsByParentUn[pUn].indexOf(kidUid) === -1) kidsByParentUn[pUn].push(kidUid);
    });
  });
  list.forEach((p) => {
    if (!p || p.role !== 'orang_tua') return;
    const pUid = String(p.uid || '').trim();
    const pUn = String(p.username || '').trim().toLowerCase();
    if (!pUn || !pUid) return;
    (kidsByParentUn[pUn] || []).forEach((kidUid) => {
      addLink(pUid, kidUid);
    });
  });

  return {
    parentKidsMap: parentKidsMap,
    studentParentMap: studentParentMap,
    parentsByUid: parentsByUid,
    studentsByUid: studentsByUid,
    parentsByUn: parentsByUn,
  };
}

function applyEffectiveParentChildLinks_(rawUsers) {
  const list = Array.isArray(rawUsers) ? rawUsers : [];
  const resolved = resolveParentChildLinks_(list);
  return list.map((u) => {
    const clone = Object.assign({}, u);
    const uid = String(clone.uid || '').trim();
    if (clone.role === 'orang_tua' && uid) {
      const resolvedKids = resolved.parentKidsMap[uid] || [];
      const existingRaw = splitCsv_(clone.linked_student_ids).filter((tok) => {
        // Pertahankan ID tak dikenal hanya jika belum tergantikan oleh username siswa valid
        return !resolved.studentsByUid[tok] && resolved.parentKidsMap[uid] && !list.some((s) => s.role === 'siswa' && String(s.username || '').trim().toLowerCase() === tok.toLowerCase());
      });
      clone.linked_student_ids = joinCsv_(resolvedKids.concat(existingRaw));
    } else if (clone.role === 'siswa' && uid && resolved.studentParentMap[uid]) {
      clone.parent_uid = resolved.studentParentMap[uid].uid;
      if (resolved.studentParentMap[uid].name) {
        clone.parent_name = resolved.studentParentMap[uid].name;
      }
    }
    return clone;
  });
}

function syncParentChildLinks_(users, now) {
  const list = Array.isArray(users) ? users : [];
  const resolved = resolveParentChildLinks_(list);
  const ts = now || nowIso_();
  let parentsUpdated = 0;
  let studentsUpdated = 0;

  list.forEach((u) => {
    if (!u || !u._sheet || !u._row) return;
    const uid = String(u.uid || '').trim();
    if (u.role === 'orang_tua' && uid) {
      const resolvedKids = resolved.parentKidsMap[uid] || [];
      if (resolvedKids.length > 0) {
        const nextCsv = joinCsv_(resolvedKids);
        const curCsv = joinCsv_(splitCsv_(u.linked_student_ids));
        if (nextCsv !== curCsv) {
          u.linked_student_ids = nextCsv;
          u.updated_at = ts;
          updateUserRow_(u, list);
          parentsUpdated++;
        }
      }
    } else if (u.role === 'siswa' && uid && resolved.studentParentMap[uid]) {
      const target = resolved.studentParentMap[uid];
      if (u.parent_uid !== target.uid || (target.name && u.parent_name !== target.name)) {
        u.parent_uid = target.uid;
        if (target.name) u.parent_name = target.name;
        u.updated_at = ts;
        updateUserRow_(u, list);
        studentsUpdated++;
      }
    }
  });

  return { parentsUpdated: parentsUpdated, studentsUpdated: studentsUpdated };
}

function toBool_(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v === null || v === undefined) return false;
  const s = String(v).trim().replace(/^'+/, '').toLowerCase();
  return (
    s === 'true' ||
    s === '1' ||
    s === 'yes' ||
    s === 'ya' ||
    s === 'y' ||
    s === 'aktif' ||
    s === 'active' ||
    s === 'on' ||
    s === 'benar' ||
    s === 'checked' ||
    s === '✓' ||
    s === '✔'
  );
}

function makeId_(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
}

// ============================================================================
// SECURITY: HASHING & SESSIONS
// ============================================================================

function getHashSalt_() {
  const props = PropertiesService.getScriptProperties();
  let salt = props.getProperty('TURI_TUKAN_SALT');
  if (!salt) {
    salt = Utilities.getUuid();
    props.setProperty('TURI_TUKAN_SALT', salt);
  }
  return salt;
}

function hashPasswordRaw_(plain) {
  const salt = getHashSalt_();
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + String(plain),
    Utilities.Charset.UTF_8
  );
  return digest.map((b) => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function hashPassword_(plain) {
  return 'sha256$' + hashPasswordRaw_(plain);
}

function cleanLoginUsername_(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .replace(/^'+/, '')
    .trim()
    .toLowerCase();
}

function cleanPasswordInput_(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function isValidPasswordHash_(storedHash) {
  const stored = String(storedHash === null || storedHash === undefined ? '' : storedHash)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/^'+/, '');
  if (!stored) return false;
  if (/^sha256\$[a-f0-9]{64}$/i.test(stored)) return true;
  if (/^[a-f0-9]{64}$/i.test(stored)) return true;
  return false;
}

function verifyPassword_(plain, storedHash) {
  const stored = String(storedHash === null || storedHash === undefined ? '' : storedHash)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/^'+/, '');
  if (!stored) return false;
  const rawHex = hashPasswordRaw_(plain);
  if (stored.indexOf('sha256$') === 0) {
    return safeEqual_(stored.toLowerCase(), 'sha256$' + rawHex.toLowerCase());
  }
  // Kompatibilitas mundur untuk hash hex lama tanpa awalan sha256$
  return safeEqual_(stored.toLowerCase(), rawHex.toLowerCase());
}

function safeEqual_(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1.length !== s2.length) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function parseTimestampMs_(val) {
  const s = String(val || '').trim();
  if (!s) return NaN;
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(s + 'T23:59:59').getTime();
  }
  return new Date(s).getTime();
}

function createSession_(uid) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const createdMs = Date.now();
  const expiresMs = createdMs + SESSION_TTL_HOURS * 3600 * 1000;
  appendRow_('sessions', {
    token: token,
    uid: uid,
    created_at: String(createdMs),
    expires_at: String(expiresMs),
  });
  SpreadsheetApp.flush();
  return token;
}

function requireUser_(token, allowedRoles) {
  if (!token) throw new Error('Sesi berakhir. Silakan login kembali.');
  const sessions = readTable_('sessions');
  const s = sessions.find((x) => x.token === token);
  if (!s) throw new Error('Sesi tidak valid. Silakan login kembali.');
  const expMs = parseTimestampMs_(s.expires_at);
  if (!expMs || isNaN(expMs) || expMs < Date.now()) {
    throw new Error('Sesi telah berakhir. Silakan login kembali.');
  }
  const users = readAllUsers_();
  const user = users.find((u) => u.uid === s.uid);
  if (!user || !toBool_(user.is_active)) {
    throw new Error('Akun tidak aktif atau tidak ditemukan.');
  }
  if (allowedRoles && allowedRoles.length > 0 && allowedRoles.indexOf(user.role) === -1) {
    throw new Error('Anda tidak memiliki izin untuk tindakan ini.');
  }
  return formatPublicUser_(user);
}

function formatPublicUser_(u) {
  return {
    uid: u.uid,
    username: u.username,
    fullName: u.full_name,
    role: u.role,
    classId: u.class_id || '',
    className: u.class_name || '',
    parentUid: u.parent_uid || '',
    parentName: u.parent_name || '',
    teacherClassIds: splitCsv_(u.teacher_class_ids),
    linkedStudentIds: splitCsv_(u.linked_student_ids),
    studentNumber: u.student_number || '',
    nisn: u.nisn || '',
    birthPlaceDate: u.birth_place_date || '',
    employeeNo: u.employee_no || '',
    phone: u.phone || '',
    email: u.email || '',
    isActive: toBool_(u.is_active),
  };
}

function formatSettingsMap_() {
  const rows = readTable_('school_settings');
  const map = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });
  return map;
}

function formatUiTextsMap_() {
  const rows = readTable_('ui_texts');
  const map = {};
  rows.forEach((r) => {
    map[r.key] = r.text_value;
  });
  return map;
}

// ============================================================================
// INITIAL DATABASE SEED
// ============================================================================

function setupTuriTukanDatabase() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    Object.keys(SHEET_SCHEMAS).forEach((name) => getOrCreateSheet_(name));
    seedMissingUiTexts_();

    const existingSettings = readTable_('school_settings');
    const existingSettingKeys = {};
    existingSettings.forEach((r) => { existingSettingKeys[r.key] = true; });
    DEFAULT_SCHOOL_SETTINGS.forEach((pair) => {
      if (!existingSettingKeys[pair[0]]) {
        appendRow_('school_settings', { key: pair[0], value: pair[1], description: pair[2] });
      }
    });

    const now = nowIso_();

    // Classes (cek per id agar tidak pernah ganda)
    const existingClasses = readTable_('classes');
    const existingClassIds = {};
    existingClasses.forEach((c) => { existingClassIds[c.id] = true; });
    if (existingClasses.length === 0) {
      appendRow_('classes', {
        id: 'class_iv', name: 'IV', grade_level: '4', academic_year: '2026/2027',
        teacher_uid: 'demo_guru_rahma', teacher_name: 'Ibu Rahma Hidayati', is_active: 'true',
        created_at: now, updated_at: now,
      });
    }

    // Themes (Lampiran A Senin–Sabtu)
    if (readTable_('kindness_themes').length === 0) {
      const themes = [
        ['theme_senin_peduli', 'Aku Peduli Teman', '1', 'Senin',
          'Hari ini, bantulah teman yang mengalami kesulitan belajar atau pinjamkan alat tulismu dengan ramah.',
          'Menjelaskan tugas kepada teman|Meminjamkan pensil atau penghapus|Menemani teman yang sedang sendiri', 'friends', 'active'],
        ['theme_selasa_hormat', 'Aku Hormat kepada Guru', '2', 'Selasa',
          'Tunjukkan rasa hormat dengan mengucapkan salam, menyapa hangat, dan berbicara sopan kepada guru.',
          'Mengucapkan salam saat bertemu guru|Mendengarkan penjelasan dengan baik|Berbicara santun dan mengucapkan terima kasih', 'teacher', 'active'],
        ['theme_rabu_lingkungan', 'Aku Cinta Lingkungan', '3', 'Rabu',
          'Rawat bumi kita mulai dari sekolah dengan menjaga kebersihan dan menyiram tanaman di sekitar kelas.',
          'Memungut sampah dan membuang pada tempatnya|Menyiram tanaman sekolah|Mematikan keran air dan lampu setelah digunakan', 'nature', 'active'],
        ['theme_kamis_menolong', 'Aku Suka Menolong', '4', 'Kamis',
          'Bantu teman atau guru merapikan kelas, membawa perlengkapan, dan bekerja sama saat piket.',
          'Membantu merapikan meja dan kursi kelas|Membantu membawakan buku atau perlengkapan|Menjalankan piket kelas bersama', 'help', 'active'],
        ['theme_jumat_berbagi', 'Aku Senang Berbagi', '5', 'Jumat',
          'Berbagi kebahagiaan dengan teman melalui makanan, ilmu, atau perhatian tulus kepada yang membutuhkan.',
          'Berbagi bekal dengan teman|Meminjamkan buku bacaan|Menyisihkan sedikit uang jajan untuk kebaikan', 'share', 'active'],
        ['theme_sabtu_keluarga', 'Aku Sayang Keluarga', '6', 'Sabtu',
          'Bantu orang tua di rumah, rapikan tempat tidur, dan ucapkan terima kasih kepada anggota keluarga.',
          'Merapikan tempat tidur sendiri|Membantu membersihkan rumah atau meja makan|Menyapa dan mendoakan orang tua', 'family', 'conditional'],
      ];
      themes.forEach((t) => {
        appendRow_('kindness_themes', {
          id: t[0], theme_name: t[1], weekday: t[2], weekday_label: t[3],
          description: t[4], example_actions: t[5], illustration_key: t[6],
          status: t[7], created_at: now, updated_at: now,
        });
      });
    }

    // Rewards
    if (readTable_('rewards').length === 0) {
      const rewards = [
        ['reward_tunas', 'Tunas Kebaikan', 'Berhasil menyelesaikan laporan kebaikan pertama yang disetujui guru.', '1', 'sprout', 'true'],
        ['reward_daun', 'Sahabat Konsisten', 'Berhasil mengumpulkan 3 daun kebaikan dari kegiatan harian.', '3', 'leaf', 'true'],
        ['reward_bunga', 'Pohon Berbunga', 'Berhasil mengumpulkan 5 daun kebaikan dan terus menebar semangat positif.', '5', 'flower', 'true'],
        ['reward_penebar', 'Penebar Kebaikan', 'Berhasil mengumpulkan 10 daun kebaikan yang menginspirasi lingkungan.', '10', 'award', 'true'],
      ];
      rewards.forEach((r) => {
        appendRow_('rewards', {
          id: r[0], reward_name: r[1], description: r[2], criteria_leaves: r[3],
          icon_key: r[4], active: r[5], created_at: now, updated_at: now,
        });
      });
    }

    // Users: migrasi & rapikan otomatis dari sheet lama / baris salah tempat, lalu seed jika kosong
    reconcileUserRoleSheets_();
    const existingUsers = readAllUsers_(true);
    if (existingUsers.length === 0) {
      const seedUsers = [
        { uid: 'adm_sekolah', username: 'adm_admin', pass: 'adm_123', full_name: 'Admin Sekolah', role: 'admin', email: 'rentricha@gmail.com' },
        { uid: 'demo_guru_rahma', username: 'gr_rahma', pass: 'gr_123', full_name: 'Ibu Rahma Hidayati', role: 'guru', teacher_class_ids: 'class_iv', employee_no: '198804122015012003' },
        { uid: 'demo_guru_budi', username: 'gr_budi', pass: 'gr_123', full_name: 'Pak Budi Santoso', role: 'guru', teacher_class_ids: '', employee_no: '198509202014021001' },
        { uid: 'demo_orangtua_aisyah', username: 'ot_siti', pass: 'ot_123', full_name: 'Ibu Siti Aminah', role: 'orang_tua', linked_student_ids: 'demo_siswa_aisyah' },
        { uid: 'demo_orangtua_bima', username: 'ot_hendra', pass: 'ot_123', full_name: 'Pak Hendra Wijaya', role: 'orang_tua', linked_student_ids: 'demo_siswa_bima' },
        { uid: 'demo_siswa_aisyah', username: 'sw_aisyah', pass: 'sw_123', full_name: 'Aisyah Putri', role: 'siswa', class_id: 'class_iv', class_name: 'IV', parent_uid: 'demo_orangtua_aisyah', parent_name: 'Ibu Siti Aminah', student_number: '2026-041', nisn: '0154829101', birth_place_date: 'Bandung, 14 Mei 2016' },
        { uid: 'demo_siswa_bima', username: 'sw_bima', pass: 'sw_123', full_name: 'Bima Pratama', role: 'siswa', class_id: 'class_iv', class_name: 'IV', parent_uid: 'demo_orangtua_bima', parent_name: 'Pak Hendra Wijaya', student_number: '2026-042', nisn: '0154829102', birth_place_date: 'Bandung, 02 Agustus 2016' },
        { uid: 'demo_siswa_citra', username: 'sw_citra', pass: 'sw_123', full_name: 'Citra Lestari', role: 'siswa', class_id: 'class_iv', class_name: 'IV', student_number: '2026-043', nisn: '0154829103', birth_place_date: 'Cimahi, 21 November 2016' },
      ];
      seedUsers.forEach((u) => {
        appendUserRow_({
          uid: u.uid,
          username: u.username,
          password_hash: hashPassword_(u.pass),
          full_name: u.full_name,
          role: u.role,
          class_id: u.class_id || '',
          class_name: u.class_name || '',
          parent_uid: u.parent_uid || '',
          parent_name: u.parent_name || '',
          teacher_class_ids: u.teacher_class_ids || '',
          linked_student_ids: u.linked_student_ids || '',
          student_number: u.student_number || '',
          nisn: u.nisn || '',
          birth_place_date: u.birth_place_date || '',
          employee_no: u.employee_no || '',
          phone: u.phone || '',
          email: u.email || '',
          is_active: 'true',
          created_at: now,
          updated_at: now,
        });
      });
    } else {
      // Pastikan selalu ada minimal 1 akun admin aktif
      const hasAdmin = existingUsers.some(
        (u) => String(u.role || '').trim().toLowerCase() === 'admin'
      );
      if (!hasAdmin) {
        appendUserRow_({
          uid: 'adm_sekolah',
          username: 'adm_admin',
          password_hash: hashPassword_(DEFAULT_PASSWORDS.admin),
          full_name: 'Admin Sekolah',
          role: 'admin',
          teacher_class_ids: '',
          employee_no: '',
          phone: '',
          email: '',
          is_active: 'true',
          created_at: now,
          updated_at: now,
        });
      }
    }

  // Sample Kindness Reports (hanya saat setup awal database kosong tanpa user)
  if (existingUsers.length === 0 && readTable_('kindness_reports').length === 0) {
    const d0 = offsetDateStr_(0);
    const d1 = offsetDateStr_(1);
    const d2 = offsetDateStr_(2);
    const d3 = offsetDateStr_(3);

    appendRow_('kindness_reports', {
      id: 'demo_siswa_aisyah_' + d3,
      student_uid: 'demo_siswa_aisyah', student_name: 'Aisyah Putri', class_id: 'class_iv', class_name: 'IV',
      theme_id: 'theme_rabu_lingkungan', theme_name: 'Aku Cinta Lingkungan', activity_date: d3,
      action_summary: 'Menyiram tanaman di taman kelas',
      story: 'Pagi sebelum bel masuk, saya menyiram tanaman di depan kelas dan memungut daun kering agar halaman tetap bersih dan segar.',
      photo_url: '', status: 'approved',
      latest_teacher_note: 'Hebat sekali Aisyah! Terima kasih sudah ikut merawat taman kelas kita.',
      verified_by_uid: 'demo_guru_rahma', verified_by_name: 'Ibu Rahma Hidayati', verified_at: now,
      parent_confirmed: 'true', parent_note: 'Bangga dengan Aisyah, di rumah juga rajin menyiram bunga.',
      created_at: now, updated_at: now, submitted_at: now,
    });
    appendRow_('kindness_reports', {
      id: 'demo_siswa_aisyah_' + d2,
      student_uid: 'demo_siswa_aisyah', student_name: 'Aisyah Putri', class_id: 'class_iv', class_name: 'IV',
      theme_id: 'theme_kamis_menolong', theme_name: 'Aku Suka Menolong', activity_date: d2,
      action_summary: 'Membantu teman merapikan buku perpustakaan',
      story: 'Setelah jam istirahat, saya membantu merapikan rak buku sudut baca kelas bersama teman-teman supaya mudah ditemukan kembali.',
      photo_url: '', status: 'approved',
      latest_teacher_note: 'Kerja sama yang baik, Aisyah! Sudut baca jadi rapi sekali.',
      verified_by_uid: 'demo_guru_rahma', verified_by_name: 'Ibu Rahma Hidayati', verified_at: now,
      parent_confirmed: 'false', parent_note: '',
      created_at: now, updated_at: now, submitted_at: now,
    });
    appendRow_('kindness_reports', {
      id: 'demo_siswa_aisyah_' + d1,
      student_uid: 'demo_siswa_aisyah', student_name: 'Aisyah Putri', class_id: 'class_iv', class_name: 'IV',
      theme_id: 'theme_senin_peduli', theme_name: 'Aku Peduli Teman', activity_date: d1,
      action_summary: 'Meminjamkan pensil kepada teman sebangku',
      story: 'Saat pelajaran menggambar, teman saya lupa membawa pensil warna. Saya meminjamkan alat tulis saya supaya kami bisa belajar bersama.',
      photo_url: '', status: 'submitted',
      latest_teacher_note: '', verified_by_uid: '', verified_by_name: '', verified_at: '',
      parent_confirmed: 'false', parent_note: '',
      created_at: now, updated_at: now, submitted_at: now,
    });
    appendRow_('kindness_reports', {
      id: 'demo_siswa_bima_' + d0,
      student_uid: 'demo_siswa_bima', student_name: 'Bima Pratama', class_id: 'class_iv', class_name: 'IV',
      theme_id: 'theme_selasa_hormat', theme_name: 'Aku Hormat kepada Guru', activity_date: d0,
      action_summary: 'Mengucapkan salam dan membantu membawakan buku',
      story: 'Ketika bertemu guru di lorong sekolah, saya mengucapkan salam dengan sopan lalu membantu membawakan tumpukan buku latihan ke ruang kelas.',
      photo_url: '', status: 'submitted',
      latest_teacher_note: '', verified_by_uid: '', verified_by_name: '', verified_at: '',
      parent_confirmed: 'false', parent_note: '',
      created_at: now, updated_at: now, submitted_at: now,
    });
    appendRow_('kindness_reports', {
      id: 'demo_siswa_citra_' + d1,
      student_uid: 'demo_siswa_citra', student_name: 'Citra Lestari', class_id: 'class_iv', class_name: 'IV',
      theme_id: 'theme_jumat_berbagi', theme_name: 'Aku Senang Berbagi', activity_date: d1,
      action_summary: 'Berbagi bekal buah dengan teman',
      story: 'Saya membawa potongan buah lebih banyak dan membagikannya kepada teman di dekat bangku saat waktu istirahat siang.',
      photo_url: '', status: 'approved',
      latest_teacher_note: 'Indah sekali semangat berbaginya, Citra. Terus pertahankan!',
      verified_by_uid: 'demo_guru_rahma', verified_by_name: 'Ibu Rahma Hidayati', verified_at: now,
      parent_confirmed: 'true', parent_note: 'Terima kasih sudah selalu rendah hati dan peduli teman.',
      created_at: now, updated_at: now, submitted_at: now,
    });
  }

  // Student Rewards (hanya saat setup awal database kosong tanpa user)
  if (existingUsers.length === 0 && readTable_('student_rewards').length === 0) {
    appendRow_('student_rewards', {
      id: 'demo_siswa_aisyah_reward_tunas',
      student_uid: 'demo_siswa_aisyah', class_id: 'class_iv',
      reward_id: 'reward_tunas', reward_name: 'Tunas Kebaikan', icon_key: 'sprout', earned_at: now,
    });
  }

  // Notification (hanya saat setup awal database kosong tanpa user)
  if (existingUsers.length === 0 && readTable_('notifications').length === 0) {
    appendRow_('notifications', {
      id: 'notif_aisyah_welcome',
      user_id: 'demo_siswa_aisyah',
      title: 'Daun Kebaikan Bertambah',
      message: 'Laporanmu disetujui guru! Kamu kini memiliki 2 daun kebaikan di pohonmu.',
      type: 'approved', is_read: 'false', related_report_id: '', created_at: now,
    });
  }
  SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function dedupeSheetByKey_(sheetName, keyFn, scoreFn) {
  const sheet = getOrCreateSheet_(sheetName);
  const rows = readTable_(sheetName);
  const groups = {};
  rows.forEach((row) => {
    const key = String(keyFn(row) || '').trim().toLowerCase();
    if (!key) return;
    if (!groups[key]) groups[key] = [];
    groups[key].push(row);
  });
  const rowsToDelete = [];
  Object.keys(groups).forEach((key) => {
    const list = groups[key];
    if (list.length <= 1) return;
    list.sort((a, b) => (scoreFn ? scoreFn(b) - scoreFn(a) : 0));
    for (let i = 1; i < list.length; i++) {
      rowsToDelete.push(list[i]._row);
    }
  });
  // Hapus dari bawah ke atas agar nomor baris tidak bergeser
  rowsToDelete.sort((a, b) => b - a).forEach((rowNum) => {
    sheet.deleteRow(rowNum);
  });
  return rowsToDelete.length;
}

function dedupeUsersAcrossRoleSheets_(keyFn, scoreFn) {
  const allUsers = readAllUsers_(true);
  const groups = {};
  allUsers.forEach((u) => {
    const key = String(keyFn(u) || '').trim().toLowerCase();
    if (!key) return;
    if (!groups[key]) groups[key] = [];
    groups[key].push(u);
  });
  const toDeleteBySheet = {};
  ALL_USER_SHEETS.forEach((s) => { toDeleteBySheet[s] = []; });
  Object.keys(groups).forEach((key) => {
    const list = groups[key];
    if (list.length <= 1) return;
    list.sort((a, b) => (scoreFn ? scoreFn(b) - scoreFn(a) : 0));
    const winner = list[0];
    let mergedKids = splitCsv_(winner.linked_student_ids);
    let mergedClasses = splitCsv_(winner.teacher_class_ids);
    let changedWinner = false;
    for (let i = 1; i < list.length; i++) {
      const target = list[i];
      // Gabungkan tautan anak & kelas dari baris duplikat sebelum dihapus agar tidak ada anak yang hilang
      const extraKids = splitCsv_(target.linked_student_ids);
      extraKids.forEach((kid) => {
        if (mergedKids.indexOf(kid) === -1) {
          mergedKids.push(kid);
          changedWinner = true;
        }
      });
      const extraClasses = splitCsv_(target.teacher_class_ids);
      extraClasses.forEach((cid) => {
        if (mergedClasses.indexOf(cid) === -1) {
          mergedClasses.push(cid);
          changedWinner = true;
        }
      });
      if (!winner.parent_uid && target.parent_uid) {
        winner.parent_uid = target.parent_uid;
        winner.parent_name = target.parent_name || winner.parent_name;
        changedWinner = true;
      }
      if (target._sheet && target._row) {
        toDeleteBySheet[target._sheet].push(target._row);
      }
    }
    if (changedWinner && winner._sheet && winner._row) {
      winner.linked_student_ids = joinCsv_(mergedKids);
      winner.teacher_class_ids = joinCsv_(mergedClasses);
      updateRow_(winner._sheet, winner._row, winner);
    }
  });
  let total = 0;
  ALL_USER_SHEETS.forEach((sheetName) => {
    const rows = toDeleteBySheet[sheetName];
    if (!rows.length) return;
    const sheet = getOrCreateSheet_(sheetName);
    rows.sort((a, b) => b - a).forEach((rowNum) => {
      sheet.deleteRow(rowNum);
      total++;
    });
  });
  return total;
}

function cleanupDuplicateRecords() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const scoreUser = (u) => {
      let s = 0;
      if (toBool_(u.is_active)) s += 10;
      if (String(u.username || '').trim().toLowerCase() === 'adm_admin') s += 5;
      if (String(u.password_hash || '').indexOf('sha256$') === 0) s += 3;
      if (u.updated_at) s += parseTimestampMs_(u.updated_at) / 1e15 || 0;
      return s;
    };
    const deletedUsersByUid = dedupeUsersAcrossRoleSheets_((u) => u.uid, scoreUser);
    const deletedUsersByName = dedupeUsersAcrossRoleSheets_((u) => u.username, scoreUser);
    const summary = {
      users: deletedUsersByUid + deletedUsersByName,
      classes: dedupeSheetByKey_('classes', (r) => r.id),
      themes: dedupeSheetByKey_('kindness_themes', (r) => r.id),
      rewards: dedupeSheetByKey_('rewards', (r) => r.id),
      settings: dedupeSheetByKey_('school_settings', (r) => r.key),
      uiTexts: dedupeSheetByKey_('ui_texts', (r) => r.key),
      reports: dedupeSheetByKey_('kindness_reports', (r) => r.id),
      studentRewards: dedupeSheetByKey_('student_rewards', (r) => r.id),
      notifications: dedupeSheetByKey_('notifications', (r) => r.id),
    };
    SpreadsheetApp.flush();
    const total = Object.keys(summary).reduce((acc, k) => acc + summary[k], 0);
    const msg = 'Pembersihan selesai! Total baris ganda dihapus: ' + total +
      ' (akun users: ' + summary.users +
      ', kelas: ' + summary.classes +
      ', tema: ' + summary.themes +
      ', laporan: ' + summary.reports +
      ', teks UI: ' + summary.uiTexts + ').';
    Logger.log(msg);
    try {
      SpreadsheetApp.getUi().alert('Hapus Data Ganda', msg, SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
    return { total: total, summary: summary, message: msg };
  } finally {
    lock.releaseLock();
  }
}

function adminCleanupDuplicates(token) {
  requireUser_(token, ['admin']);
  cleanupDuplicateRecords();
  return loadWorkspaceData_(token);
}

/**
 * Menghapus seluruh baris data (mempertahankan baris header 1) pada sebuah sheet.
 */
function clearSheetDataRows_(sheetName) {
  const sheet = getOrCreateSheet_(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  const count = lastRow - 1;
  const lastCol = Math.max(sheet.getLastColumn(), (SHEET_SCHEMAS[sheetName] || []).length, 1);
  if (typeof sheet.getRange === 'function') {
    const rng = sheet.getRange(2, 1, count, lastCol);
    if (rng && typeof rng.clearContent === 'function') {
      rng.clearContent();
    }
  }
  if (typeof sheet.deleteRows === 'function') {
    try {
      sheet.deleteRows(2, count);
    } catch (e) {
      // Pada Google Sheets dengan header beku, menghapus seluruh baris non-beku dapat melempar error;
      // isi sel sudah dikosongkan sehingga readTable_ akan membacanya sebagai kosong.
    }
  } else if (typeof sheet.deleteRow === 'function') {
    for (let r = lastRow; r >= 2; r--) {
      try {
        sheet.deleteRow(r);
      } catch (e) {}
    }
  }
  return count;
}

/**
 * Menghapus seluruh data ringkasan & antrean semua kelas
 * (laporan kebaikan, riwayat verifikasi guru, konfirmasi orang tua, lencana siswa, notifikasi)
 * tanpa menyentuh akun user, kelas, tema, master lencana, pengaturan sekolah, teks UI, atau sesi.
 */
function clearReportsAndQueues_() {
  const summary = {
    reports: clearSheetDataRows_('kindness_reports'),
    verifications: clearSheetDataRows_('verifications'),
    parentConfirmations: clearSheetDataRows_('parent_confirmations'),
    studentRewards: clearSheetDataRows_('student_rewards'),
    notifications: clearSheetDataRows_('notifications'),
  };
  SpreadsheetApp.flush();
  const total =
    summary.reports +
    summary.verifications +
    summary.parentConfirmations +
    summary.studentRewards +
    summary.notifications;
  const msg =
    'Data ringkasan & antrean semua kelas telah dikosongkan! ' +
    'Dihapus: ' + summary.reports + ' laporan, ' +
    summary.verifications + ' verifikasi guru, ' +
    summary.parentConfirmations + ' konfirmasi orang tua, ' +
    summary.studentRewards + ' lencana siswa, ' +
    summary.notifications + ' notifikasi. ' +
    'Data akun, kelas, tema, lencana, dan pengaturan sekolah tetap aman.';
  return { total: total, summary: summary, message: msg };
}

function clearReportsAndQueues() {
  let ui = null;
  try {
    ui = SpreadsheetApp.getUi();
  } catch (e) {}
  if (ui) {
    const resp = ui.alert(
      'Hapus Data Ringkasan & Antrean Semua Kelas',
      'Tindakan ini akan menghapus seluruh baris di sheet kindness_reports, verifications, parent_confirmations, student_rewards, dan notifications (header tetap dipertahankan).\n\nData akun user, kelas, tema, master lencana, dan identitas sekolah TIDAK dihapus.\n\nLanjutkan?',
      ui.ButtonSet.YES_NO
    );
    if (resp !== ui.Button.YES) {
      return { cancelled: true, total: 0, message: 'Dibatalkan oleh pengguna.' };
    }
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const res = clearReportsAndQueues_();
    appendSyncLog_('clear_reports', 'sheets_menu', res.message, 'ok');
    Logger.log(res.message);
    if (ui) {
      ui.alert('Hapus Data Ringkasan & Antrean', res.message, ui.ButtonSet.OK);
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

function adminClearReportsAndQueues(token) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const res = clearReportsAndQueues_();
    appendSyncLog_('clear_reports', 'admin_ui', res.message, 'ok');
    return {
      total: res.total,
      summary: res.summary,
      message: res.message,
      workspace: loadWorkspaceData_(token),
    };
  } finally {
    lock.releaseLock();
  }
}

function seedMissingUiTexts_() {
  const existing = readTable_('ui_texts');
  const existingKeys = {};
  existing.forEach((r) => { existingKeys[r.key] = true; });
  DEFAULT_UI_TEXTS.forEach((row) => {
    if (!existingKeys[row[0]]) {
      appendRow_('ui_texts', { key: row[0], section: row[1], label_info: row[2], text_value: row[3] });
    }
  });
}

function resetAdminAccount() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ALL_USER_SHEETS.forEach((name) => getOrCreateSheet_(name));
    getOrCreateSheet_('sessions');
    const now = nowIso_();
    const users = readAllUsers_();
    const matches = users.filter(
      (u) => String(u.username || '').trim().toLowerCase() === 'adm_admin' || u.uid === 'adm_sekolah'
    );
    const newHash = hashPassword_(DEFAULT_PASSWORDS.admin);
    if (matches.length > 0) {
      // Perbarui semua baris adm_admin / adm_sekolah agar tidak ada duplikat lama yang menghalangi login
      matches.forEach((existing, idx) => {
        existing.username = idx === 0 ? 'adm_admin' : 'adm_admin_' + (idx + 1);
        existing.password_hash = newHash;
        existing.role = 'admin';
        existing.is_active = idx === 0 ? 'true' : 'false';
        existing.updated_at = now;
        updateUserRow_(existing, users);
      });
    } else {
      appendUserRow_({
        uid: 'adm_sekolah',
        username: 'adm_admin',
        password_hash: newHash,
        full_name: 'Admin Sekolah',
        role: 'admin',
        teacher_class_ids: '',
        employee_no: '',
        phone: '',
        email: '',
        is_active: 'true',
        created_at: now,
        updated_at: now,
      });
    }
    SpreadsheetApp.flush();
    return { ok: true, username: 'adm_admin', password: DEFAULT_PASSWORDS.admin };
  } finally {
    lock.releaseLock();
  }
}

function diagnoseAdminLogin() {
  const ss = getSpreadsheet_();
  const users = readAllUsers_();
  const adminGuruCount = users.filter((u) => u._sheet === 'users_admin_guru').length;
  const siswaCount = users.filter((u) => u._sheet === 'users_siswa').length;
  const ortuCount = users.filter((u) => u._sheet === 'users_orang_tua').length;
  const misplacedCount = users.filter((u) => u._sheet !== getUserSheetNameByRole_(u.role, u.username, u.uid)).length;
  const matches = users.filter((u) => String(u.username || '').trim().toLowerCase() === 'adm_admin');
  const lines = [
    'Spreadsheet: ' + ss.getName(),
    'Total akun di 3 sheet user: ' + users.length,
    '  - ' + getOrCreateSheet_('users_admin_guru').getName() + ': ' + adminGuruCount,
    '  - ' + getOrCreateSheet_('users_siswa').getName() + ': ' + siswaCount,
    '  - ' + getOrCreateSheet_('users_orang_tua').getName() + ': ' + ortuCount,
    'Baris akun salah sheet (perlu dirapikan): ' + misplacedCount,
    'Jumlah akun adm_admin: ' + matches.length,
  ];
  if (matches.length === 0) {
    lines.push('Status: Akun adm_admin TIDAK ditemukan. Jalankan menu Perbaiki / Reset Akun Admin.');
  } else {
    matches.forEach((m, i) => {
      const h = String(m.password_hash || '').trim().replace(/^'+/, '');
      const fmt = h.indexOf('sha256$') === 0 ? 'sha256$' : /^[a-f0-9]{64}$/i.test(h) ? 'hex-lama' : 'tidak-valid';
      const matchPass = verifyPassword_(DEFAULT_PASSWORDS.admin, h);
      lines.push(
        '[' + m._sheet + '] Baris ' + m._row + ' (#' + (i + 1) + '): role=' + m.role +
        ', is_active=' + m.is_active +
        ', format_hash=' + fmt +
        ', cocok_adm_123=' + matchPass
      );
    });
  }
  const report = lines.join('\n');
  Logger.log(report);
  try {
    SpreadsheetApp.getUi().alert('Diagnostik Login Admin', report, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) {
    // Dipanggil dari editor Apps Script (tanpa UI aktif)
  }
  return report;
}

function repairParentAccounts() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ALL_USER_SHEETS.forEach((name) => getOrCreateSheet_(name));
    const users = readAllUsers_();
    const now = nowIso_();
    const defaultHash = hashPassword_(DEFAULT_PASSWORDS.orang_tua || 'ot_123');
    let fixedPassword = 0;
    let fixedUsername = 0;
    let fixedActive = 0;
    let totalParents = 0;

    users.forEach((u) => {
      if (u.role !== 'orang_tua') return;
      totalParents++;
      let dirty = false;

      const cleanedUn = cleanLoginUsername_(u.username);
      if (cleanedUn && cleanedUn !== String(u.username || '')) {
        u.username = cleanedUn;
        fixedUsername++;
        dirty = true;
      }

      if (!isValidPasswordHash_(u.password_hash)) {
        u.password_hash = defaultHash;
        fixedPassword++;
        dirty = true;
      }

      const rawActive = String(u.is_active === null || u.is_active === undefined ? '' : u.is_active).trim();
      if (rawActive === '') {
        u.is_active = 'true';
        fixedActive++;
        dirty = true;
      }

      if (dirty) {
        u.role = 'orang_tua';
        u.updated_at = now;
        updateUserRow_(u, users);
      }
    });

    const reconciled = reconcileUserRoleSheets_();
    SpreadsheetApp.flush();

    const lines = [
      'Perbaikan akun Orang Tua selesai!',
      '• Total akun Orang Tua diperiksa: ' + totalParents,
      '• Password kosong/tidak valid diperbaiki ke ot_123: ' + fixedPassword,
      '• Username dirapikan (spasi/tanda petik/huruf besar): ' + fixedUsername,
      '• Status is_active kosong diubah ke aktif: ' + fixedActive,
      '• Baris dipindahkan ke sheet users_orang_tua: ' + (reconciled.moved || 0),
    ];
    if ((reconciled.linkedParents || 0) > 0 || (reconciled.linkedStudents || 0) > 0) {
      lines.push('• Tautan Orang Tua ↔ Siswa diselaraskan: ' + (reconciled.linkedParents || 0) + ' orang tua, ' + (reconciled.linkedStudents || 0) + ' siswa');
    }
    const msg = lines.join('\n');
    Logger.log(msg);
    try {
      SpreadsheetApp.getUi().alert('Perbaiki Akun Orang Tua', msg, SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
    return {
      ok: true,
      totalParents: totalParents,
      fixedPassword: fixedPassword,
      fixedUsername: fixedUsername,
      fixedActive: fixedActive,
      moved: reconciled.moved || 0,
      defaultPassword: DEFAULT_PASSWORDS.orang_tua || 'ot_123',
    };
  } finally {
    lock.releaseLock();
  }
}

function diagnoseParentLogin() {
  const users = readAllUsers_();
  const parents = users.filter((u) => u.role === 'orang_tua');
  let activeCount = 0;
  let inactiveCount = 0;
  let emptyHashCount = 0;
  let invalidHashCount = 0;
  let matchDefaultCount = 0;
  let badUsernameCount = 0;
  let misplacedCount = 0;
  const sampleIssues = [];

  parents.forEach((p) => {
    const isAct = toBool_(p.is_active);
    if (isAct) activeCount++;
    else inactiveCount++;

    const rawUn = String(p.username || '');
    const cleanUn = cleanLoginUsername_(rawUn);
    if (!cleanUn || !/^ot_[a-z0-9_]+$/.test(cleanUn) || rawUn !== cleanUn) {
      badUsernameCount++;
      if (sampleIssues.length < 8) {
        sampleIssues.push('[' + p._sheet + ' baris ' + p._row + '] ' + (p.full_name || '(tanpa nama)') + ': username="' + rawUn + '"');
      }
    }

    if (p._sheet !== 'users_orang_tua') {
      misplacedCount++;
    }

    const h = String(p.password_hash || '').trim().replace(/^'+/, '');
    if (!h) {
      emptyHashCount++;
      if (sampleIssues.length < 8) {
        sampleIssues.push('[' + p._sheet + ' baris ' + p._row + '] ' + (cleanUn || p.full_name) + ': password_hash kosong');
      }
    } else if (!isValidPasswordHash_(h)) {
      invalidHashCount++;
      if (sampleIssues.length < 8) {
        sampleIssues.push('[' + p._sheet + ' baris ' + p._row + '] ' + (cleanUn || p.full_name) + ': password_hash bukan hash SHA-256');
      }
    } else if (verifyPassword_(DEFAULT_PASSWORDS.orang_tua || 'ot_123', h)) {
      matchDefaultCount++;
    }
  });

  const lines = [
    'Total akun Orang Tua terdeteksi: ' + parents.length,
    '• Aktif: ' + activeCount + ' | Nonaktif: ' + inactiveCount,
    '• Cocok password default (ot_123): ' + matchDefaultCount,
    '• password_hash kosong: ' + emptyHashCount,
    '• password_hash tidak valid/plaintext: ' + invalidHashCount,
    '• Username perlu dirapikan: ' + badUsernameCount,
    '• Salah sheet (bukan di users_orang_tua): ' + misplacedCount,
  ];
  if (sampleIssues.length > 0) {
    lines.push('', 'Contoh temuan:', ...sampleIssues.map((s) => '- ' + s));
    lines.push('', 'Jalankan menu TURI TUKAN → Perbaiki Login Akun Orang Tua (ot_123).');
  }
  const report = lines.join('\n');
  Logger.log(report);
  try {
    SpreadsheetApp.getUi().alert('Diagnostik Login Orang Tua', report, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) {}
  return report;
}

function resetAllPasswordsToDefault() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const users = readAllUsers_();
    users.forEach((u) => {
      const def = DEFAULT_PASSWORDS[u.role] || 'sw_123';
      u.password_hash = hashPassword_(def);
      u.updated_at = nowIso_();
      updateUserRow_(u, users);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// PUBLIC API (Dipanggil dari Index.html lewat google.script.run)
// ============================================================================

function getPublicBootstrap() {
  try {
    if (readTable_('ui_texts').length === 0 || readAllUsers_().length === 0) {
      setupTuriTukanDatabase();
    }
  } catch (e) {
    // Jika akses tulis belum diizinkan, tetap kirim nilai default dari script
  }

  const defaultTextsMap = {};
  DEFAULT_UI_TEXTS.forEach((row) => {
    defaultTextsMap[row[0]] = row[3];
  });
  const sheetTextsMap = formatUiTextsMap_();
  const mergedTexts = {};
  Object.keys(defaultTextsMap).forEach((k) => {
    mergedTexts[k] = sheetTextsMap[k] !== undefined && sheetTextsMap[k] !== ''
      ? sheetTextsMap[k]
      : defaultTextsMap[k];
  });
  Object.keys(sheetTextsMap).forEach((k) => {
    if (mergedTexts[k] === undefined) mergedTexts[k] = sheetTextsMap[k];
  });

  const themes = readTable_('kindness_themes')
    .filter((t) => t.status !== 'archived')
    .sort((a, b) => Number(a.weekday) - Number(b.weekday))
    .map((t) => ({
      id: t.id,
      themeName: t.theme_name,
      weekday: Number(t.weekday),
      weekdayLabel: t.weekday_label,
      description: t.description,
      exampleActions: String(t.example_actions || '').split('|').filter(Boolean),
      illustrationKey: t.illustration_key,
      status: t.status,
    }));

  const defaultSettingsMap = {};
  DEFAULT_SCHOOL_SETTINGS.forEach((row) => {
    defaultSettingsMap[row[0]] = row[1];
  });
  const sheetSettings = formatSettingsMap_();
  const mergedSettings = {};
  Object.keys(defaultSettingsMap).forEach((k) => {
    mergedSettings[k] = sheetSettings[k] !== undefined && sheetSettings[k] !== ''
      ? sheetSettings[k]
      : defaultSettingsMap[k];
  });
  Object.keys(sheetSettings).forEach((k) => {
    if (mergedSettings[k] === undefined) mergedSettings[k] = sheetSettings[k];
  });

  return {
    uiTexts: mergedTexts,
    settings: mergedSettings,
    themes: themes,
  };
}

function loginUser(username, password) {
  const cleanUser = cleanLoginUsername_(username);
  const cleanPass = cleanPasswordInput_(password);
  if (!cleanUser || !cleanPass) {
    throw new Error('Masukkan username dan password.');
  }

  let users = readAllUsers_();
  if (users.length === 0) {
    setupTuriTukanDatabase();
    users = readAllUsers_(true);
  }

  const matches = users.filter((u) => cleanLoginUsername_(u.username) === cleanUser);
  if (matches.length === 0) {
    if (cleanUser === 'adm_admin') {
      throw new Error(
        'Akun admin (adm_admin) belum ada di sheet users_admin_guru. Jalankan fungsi resetAdminAccount() di editor Apps Script atau menu TURI TUKAN → Perbaiki / Reset Akun Admin, lalu Deploy Versi baru.'
      );
    }
    throw new Error('Username "' + cleanUser + '" tidak ditemukan di sheet pengguna (users_admin_guru / users_siswa / users_orang_tua).');
  }

  // Jika ada duplikat baris username, prioritaskan akun aktif yang cocok passwordnya
  const found = matches.find((u) => toBool_(u.is_active) && verifyPassword_(cleanPass, u.password_hash))
    || matches.find((u) => toBool_(u.is_active))
    || matches[0];

  if (!toBool_(found.is_active)) {
    if (cleanUser === 'adm_admin') {
      throw new Error(
        'Akun adm_admin sedang nonaktif (kolom is_active bukan true). Jalankan menu TURI TUKAN → Perbaiki / Reset Akun Admin.'
      );
    }
    throw new Error('Akun sedang nonaktif. Hubungi Admin sekolah.');
  }
  if (!verifyPassword_(cleanPass, found.password_hash)) {
    if (cleanUser === 'adm_admin') {
      throw new Error(
        'Password adm_admin tidak cocok dengan hash di Google Sheets. Jalankan fungsi resetAdminAccount() (menu TURI TUKAN → Perbaiki / Reset Akun Admin) lalu Deploy Versi baru.'
      );
    }
    if (!isValidPasswordHash_(found.password_hash)) {
      if (found.role === 'orang_tua') {
        throw new Error(
          'Password akun orang tua "' + cleanUser + '" di Google Sheets masih kosong atau belum terenkripsi. Admin perlu menjalankan menu TURI TUKAN → Perbaiki Login Akun Orang Tua (ot_123).'
        );
      }
      throw new Error(
        'Password akun "' + cleanUser + '" di Google Sheets masih kosong atau belum terenkripsi. Admin perlu menjalankan menu TURI TUKAN → Reset Password Semua ke Default atau menyimpan ulang password akun ini.'
      );
    }
    throw new Error('Password tidak sesuai untuk username "' + cleanUser + '".');
  }

  const effectiveUsers = applyEffectiveParentChildLinks_(users);
  const effectiveFound = effectiveUsers.find((u) => u.uid === found.uid) || found;
  const publicUser = formatPublicUser_(effectiveFound);
  const token = createSession_(found.uid);
  return {
    token: token,
    user: publicUser,
    workspace: loadWorkspaceData_(token, publicUser),
  };
}

function logoutUser(token) {
  if (!token) return true;
  const sheet = getOrCreateSheet_('sessions');
  const sessions = readTable_('sessions');
  const found = sessions.find((s) => s.token === token);
  if (found) sheet.deleteRow(found._row);
  return true;
}

function getWorkspace(token) {
  return loadWorkspaceData_(token);
}

function loadWorkspaceData_(token, authenticatedUser) {
  const user = authenticatedUser || requireUser_(token);
  const rawAllUsers = applyEffectiveParentChildLinks_(readAllUsers_());
  const rawClasses = readTable_('classes');
  const allClasses = rawClasses.map((c) => ({
    id: cleanSheetId_(c.id), name: String(c.name || '').trim(), gradeLevel: Number(c.grade_level || 4),
    academicYear: c.academic_year, teacherUid: cleanSheetId_(c.teacher_uid),
    teacherName: String(c.teacher_name || '').trim(), isActive: toBool_(c.is_active),
  }));
  const allUsers = rawAllUsers.map((u) => {
    const pub = formatPublicUser_(u);
    if (pub.role === 'guru') {
      pub.teacherClassIds = resolveTeacherClassIds_(u, rawClasses);
    }
    return pub;
  });
  const effectiveUser = allUsers.find((u) => u.uid === user.uid) || user;
  const allThemes = readTable_('kindness_themes')
    .sort((a, b) => Number(a.weekday) - Number(b.weekday))
    .map((t) => ({
      id: t.id, themeName: t.theme_name, weekday: Number(t.weekday),
      weekdayLabel: t.weekday_label, description: t.description,
      exampleActions: String(t.example_actions || '').split('|').filter(Boolean),
      illustrationKey: t.illustration_key, status: t.status,
    }));
  const allRewards = readTable_('rewards')
    .sort((a, b) => Number(a.criteria_leaves) - Number(b.criteria_leaves))
    .map((r) => ({
      id: r.id, rewardName: r.reward_name, description: r.description,
      criteriaLeaves: Number(r.criteria_leaves), iconKey: r.icon_key, active: toBool_(r.active),
    }));
  const allReports = readTable_('kindness_reports')
    .sort((a, b) => String(b.activity_date).localeCompare(String(a.activity_date)))
    .map(formatReport_);
  const allStudentRewards = readTable_('student_rewards').map((sr) => ({
    id: sr.id, studentUid: cleanSheetId_(sr.student_uid), classId: cleanSheetId_(sr.class_id),
    rewardId: cleanSheetId_(sr.reward_id), rewardName: sr.reward_name, iconKey: sr.icon_key, earnedAt: sr.earned_at,
  }));
  const myNotifications = readTable_('notifications')
    .filter((n) => cleanSheetId_(n.user_id) === cleanSheetId_(user.uid))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 30)
    .map((n) => ({
      id: n.id, userId: n.user_id, title: n.title, message: n.message,
      type: n.type, isRead: toBool_(n.is_read), relatedReportId: n.related_report_id, createdAt: n.created_at,
    }));

  const activeStudentUidMap = {};
  const studentByUidMap = {};
  allUsers.forEach((u) => {
    if (u.role === 'siswa') {
      studentByUidMap[cleanSheetId_(u.uid)] = u;
      if (u.isActive) {
        activeStudentUidMap[cleanSheetId_(u.uid)] = true;
      }
    }
  });

  // Role-scoped data (RBAC ketat di sisi server!)
  let visibleReports = [];
  let visibleStudents = [];
  let visibleRewardsEarned = [];
  let adminUsers = [];
  let uiTextRows = [];

  if (user.role === 'siswa') {
    visibleReports = allReports.filter((r) => cleanSheetId_(r.studentUid) === cleanSheetId_(user.uid));
    visibleRewardsEarned = allStudentRewards.filter((sr) => sr.studentUid === cleanSheetId_(user.uid));
    visibleStudents = [effectiveUser];
  } else if (user.role === 'guru') {
    const allowedClasses = effectiveUser.teacherClassIds || resolveTeacherClassIds_(user, rawClasses);
    visibleStudents = allUsers.filter((u) => u.role === 'siswa' && u.isActive && isClassIdAllowedForTeacher_(allowedClasses, u.classId, u.className, rawClasses));
    const visibleStudentUidMap = {};
    visibleStudents.forEach((s) => { visibleStudentUidMap[cleanSheetId_(s.uid)] = true; });
    visibleReports = allReports.filter((r) => {
      const sUid = cleanSheetId_(r.studentUid);
      if (!activeStudentUidMap[sUid]) return false;
      return isClassIdAllowedForTeacher_(allowedClasses, r.classId, r.className, rawClasses) || Boolean(visibleStudentUidMap[sUid]);
    });
    visibleRewardsEarned = allStudentRewards.filter((sr) => {
      if (!activeStudentUidMap[sr.studentUid]) return false;
      return isClassIdAllowedForTeacher_(allowedClasses, sr.classId, '', rawClasses) || Boolean(visibleStudentUidMap[sr.studentUid]);
    });
  } else if (user.role === 'orang_tua') {
    const allowedKids = effectiveUser.linkedStudentIds || [];
    visibleStudents = allUsers.filter((u) => u.role === 'siswa' && u.isActive && allowedKids.indexOf(u.uid) !== -1);
    visibleReports = allReports.filter((r) => allowedKids.indexOf(r.studentUid) !== -1 && Boolean(activeStudentUidMap[r.studentUid]));
    visibleRewardsEarned = allStudentRewards.filter((sr) => allowedKids.indexOf(sr.studentUid) !== -1 && Boolean(activeStudentUidMap[sr.studentUid]));
  } else if (user.role === 'admin') {
    visibleStudents = allUsers.filter((u) => u.role === 'siswa' && u.isActive);
    visibleReports = allReports;
    visibleRewardsEarned = allStudentRewards;
    adminUsers = rawAllUsers.map((u) => {
      const pub = formatPublicUser_(u);
      if (pub.role === 'guru') {
        pub.teacherClassIds = resolveTeacherClassIds_(u, rawClasses);
      }
      pub.sheetName = u._sheet || '';
      pub.expectedSheet = getUserSheetNameByRole_(u.role, u.username, u.uid);
      return pub;
    });
    uiTextRows = readTable_('ui_texts').map((r) => ({
      key: r.key, section: r.section, labelInfo: r.label_info, textValue: r.text_value,
    }));
  }

  return {
    user: effectiveUser,
    today: todayStr_(),
    settings: formatSettingsMap_(),
    uiTexts: formatUiTextsMap_(),
    uiTextRows: uiTextRows,
    classes: user.role === 'admin' ? allClasses : allClasses.filter((c) => c.isActive),
    themes: user.role === 'admin' ? allThemes : allThemes.filter((t) => t.status !== 'archived'),
    rewards: user.role === 'admin' ? allRewards : allRewards.filter((r) => r.active),
    students: visibleStudents,
    reports: visibleReports,
    studentRewards: visibleRewardsEarned,
    notifications: myNotifications,
    adminUsers: adminUsers,
  };
}

function formatReport_(r) {
  return {
    id: cleanSheetId_(r.id),
    studentUid: cleanSheetId_(r.student_uid),
    studentName: String(r.student_name || '').trim(),
    classId: cleanSheetId_(r.class_id),
    className: String(r.class_name || '').trim(),
    themeId: cleanSheetId_(r.theme_id),
    themeName: String(r.theme_name || '').trim(),
    activityDate: cleanSheetId_(r.activity_date),
    actionSummary: String(r.action_summary || ''),
    story: String(r.story || ''),
    photoUrl: String(r.photo_url || '').trim(),
    status: normalizeReportStatus_(r.status),
    latestTeacherNote: String(r.latest_teacher_note || ''),
    verifiedByUid: cleanSheetId_(r.verified_by_uid),
    verifiedByName: String(r.verified_by_name || '').trim(),
    verifiedAt: String(r.verified_at || ''),
    parentConfirmed: toBool_(r.parent_confirmed),
    parentNote: String(r.parent_note || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    submittedAt: String(r.submitted_at || ''),
  };
}

// ============================================================================
// STUDENT ACTIONS
// ============================================================================

function saveOrSubmitReport(token, payload) {
  const user = requireUser_(token, ['siswa']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const activityDate = String(payload.activityDate || todayStr_()).trim();
    const mode = payload.mode === 'submitted' ? 'submitted' : 'draft';
    const story = String(payload.story || '').trim();
    const actionSummary = String(payload.actionSummary || '').trim().slice(0, 160);
    const photoUrl = String(payload.photoUrl || '').trim().slice(0, 500);

    if (mode === 'submitted' && story.length < 10) {
      throw new Error('Ceritakan sedikit kebaikan yang sudah kamu lakukan, ya. (Minimal 10 karakter)');
    }
    if (photoUrl && !/^https:\/\/.*/.test(photoUrl)) {
      throw new Error('Tautan foto harus diawali dengan https://');
    }

    const reportId = cleanSheetId_(user.uid) + '_' + activityDate;
    const reports = readTable_('kindness_reports');
    const cleanUserUid = cleanSheetId_(user.uid);
    const existing = reports.find((r) =>
      cleanSheetId_(r.id) === reportId ||
      (cleanSheetId_(r.student_uid) === cleanUserUid && String(r.activity_date || '').trim() === activityDate)
    );
    const now = nowIso_();

    if (existing && existing.status !== 'draft' && existing.status !== 'revision') {
      throw new Error('Laporan utama untuk tanggal ini sudah terkirim atau disetujui.');
    }

    if (existing) {
      existing.theme_id = payload.themeId || existing.theme_id;
      existing.theme_name = payload.themeName || existing.theme_name;
      existing.action_summary = actionSummary;
      existing.story = story.slice(0, 1500);
      existing.photo_url = photoUrl;
      existing.status = mode;
      existing.updated_at = now;
      if (mode === 'submitted') existing.submitted_at = now;
      updateRow_('kindness_reports', existing._row, existing);
    } else {
      appendRow_('kindness_reports', {
        id: reportId,
        student_uid: user.uid,
        student_name: user.fullName,
        class_id: user.classId,
        class_name: user.className,
        theme_id: payload.themeId || '',
        theme_name: payload.themeName || '',
        activity_date: activityDate,
        action_summary: actionSummary,
        story: story.slice(0, 1500),
        photo_url: photoUrl,
        status: mode,
        latest_teacher_note: '',
        verified_by_uid: '',
        verified_by_name: '',
        verified_at: '',
        parent_confirmed: 'false',
        parent_note: '',
        created_at: now,
        updated_at: now,
        submitted_at: mode === 'submitted' ? now : '',
      });
    }

    // Auto-notify Guru Kelas & Orang Tua when submitted
    if (mode === 'submitted') {
      const classes = readTable_('classes');
      const cls = classes.find((c) => c.id === user.classId);
      if (cls && cls.teacher_uid) {
        appendRow_('notifications', {
          id: makeId_('notif_g'),
          user_id: cls.teacher_uid,
          title: 'Laporan Baru Masuk',
          message: user.fullName + ' mengirim laporan kebaikan "' + (payload.themeName || '') + '".',
          type: 'info', is_read: 'false', related_report_id: reportId, created_at: now,
        });
      }
      if (user.parentUid) {
        appendRow_('notifications', {
          id: makeId_('notif_o'),
          user_id: user.parentUid,
          title: 'Laporan Kebaikan Ananda',
          message: user.fullName + ' baru saja melaporkan kebaikan "' + (payload.themeName || '') + '". Yuk beri semangat!',
          type: 'parent', is_read: 'false', related_report_id: reportId, created_at: now,
        });
      }
    }

    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function markNotificationRead(token, notifId) {
  const user = requireUser_(token);
  const notifs = readTable_('notifications');
  const found = notifs.find((n) => n.id === notifId && n.user_id === user.uid);
  if (found) {
    found.is_read = 'true';
    updateRow_('notifications', found._row, found);
  }
  return loadWorkspaceData_(token);
}

// ============================================================================
// TEACHER ACTIONS
// ============================================================================

function verifyReport(token, payload) {
  const teacher = requireUser_(token, ['guru', 'admin']);
  const lock = LockService.getScriptLock();
  let acquired = false;
  try {
    lock.waitLock(15000);
    acquired = true;
  } catch (lockErr) {
    throw new Error('Server sedang memproses verifikasi lain. Mohon coba kembali beberapa detik lagi.');
  }
  try {
    const req = payload || {};
    const decision = String(req.decision || '').trim().toLowerCase() === 'approved' ? 'approved' : 'revision';
    const note = String(req.note || '').trim().slice(0, 600);
    if (decision === 'revision' && note.length < 5) {
      throw new Error('Mohon isi catatan ramah dan spesifik minimal 5 karakter sebelum meminta perbaikan.');
    }

    const cleanReportId = cleanSheetId_(req.reportId);
    if (!cleanReportId) throw new Error('ID laporan tidak valid.');

    const reports = readTable_('kindness_reports');
    const report = reports.find((r) => cleanSheetId_(r.id) === cleanReportId);
    if (!report) throw new Error('Laporan tidak ditemukan. Silakan muat ulang halaman.');

    const cleanStudentUid = cleanSheetId_(report.student_uid);
    const rawClasses = readTable_('classes');
    if (teacher.role === 'guru') {
      const allowedClasses = resolveTeacherClassIds_(teacher, rawClasses);
      let allowed = isClassIdAllowedForTeacher_(allowedClasses, report.class_id, report.class_name, rawClasses);
      if (!allowed && cleanStudentUid) {
        const studentRow = readAllUsers_().find((u) => cleanSheetId_(u.uid) === cleanStudentUid);
        if (studentRow) {
          allowed = isClassIdAllowedForTeacher_(allowedClasses, studentRow.class_id, studentRow.class_name, rawClasses);
        }
      }
      if (!allowed) {
        throw new Error('Anda hanya dapat memverifikasi laporan siswa di kelas binaan Anda. Hubungi Admin bila kelas binaan belum terhubung.');
      }
    }

    const now = nowIso_();
    const reportIdCanonical = cleanSheetId_(report.id);
    report.status = decision;
    report.latest_teacher_note = note;
    report.verified_by_uid = teacher.uid;
    report.verified_by_name = teacher.fullName;
    report.verified_at = now;
    report.updated_at = now;
    updateRow_('kindness_reports', report._row, report);

    try {
      appendRow_('verifications', {
        id: makeId_('ver'),
        report_id: reportIdCanonical,
        teacher_uid: teacher.uid,
        teacher_name: teacher.fullName,
        decision: decision,
        note: note,
        verified_at: now,
      });
    } catch (verErr) {
      Logger.log('Gagal mencatat riwayat verifikasi: ' + verErr.message);
    }

    try {
      appendRow_('notifications', {
        id: makeId_('notif_s'),
        user_id: cleanStudentUid,
        title: decision === 'approved' ? 'Laporan Disetujui' : 'Laporan Perlu Perbaikan',
        message: decision === 'approved'
          ? (note || 'Hebat! Laporan kebaikanmu disetujui dan menumbuhkan 1 daun baru.')
          : ('Guru memberikan saran: "' + note + '" Yuk, perbaiki ceritamu.'),
        type: decision === 'approved' ? 'approved' : 'revision',
        is_read: 'false', related_report_id: reportIdCanonical, created_at: now,
      });
    } catch (notifErr) {
      Logger.log('Gagal mengirim notifikasi verifikasi: ' + notifErr.message);
    }

    // Auto-award appreciation badges when approved (hindari duplikat & jangan gagalkan verifikasi utama)
    if (decision === 'approved' && cleanStudentUid) {
      try {
        const approvedCount = reports.filter(
          (r) => cleanSheetId_(r.student_uid) === cleanStudentUid && normalizeReportStatus_(r.status) === 'approved'
        ).length;
        const earnedSet = {};
        readTable_('student_rewards').forEach((sr) => {
          if (cleanSheetId_(sr.student_uid) === cleanStudentUid) {
            const rwId = cleanSheetId_(sr.reward_id);
            if (rwId) earnedSet[rwId] = true;
          }
        });
        const rewards = readTable_('rewards').filter((rw) => toBool_(rw.active));
        rewards.forEach((rw) => {
          const rwId = cleanSheetId_(rw.id);
          const needed = Number(rw.criteria_leaves || 0);
          if (rwId && needed > 0 && approvedCount >= needed && !earnedSet[rwId]) {
            appendRow_('student_rewards', {
              id: cleanStudentUid + '_' + rwId,
              student_uid: cleanStudentUid,
              class_id: cleanSheetId_(report.class_id),
              reward_id: rwId,
              reward_name: rw.reward_name,
              icon_key: rw.icon_key,
              earned_at: now,
            });
            earnedSet[rwId] = true;
          }
        });
      } catch (rwErr) {
        Logger.log('Gagal memproses lencana otomatis: ' + rwErr.message);
      }
    }

    SpreadsheetApp.flush();
    return loadWorkspaceData_(token, teacher);
  } finally {
    if (acquired) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// ============================================================================
// PARENT ACTIONS
// ============================================================================

function confirmReportByParent(token, payload) {
  const parent = requireUser_(token, ['orang_tua', 'admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const reports = readTable_('kindness_reports');
    const report = reports.find((r) => r.id === payload.reportId);
    if (!report) throw new Error('Laporan tidak ditemukan.');
    if (parent.role === 'orang_tua') {
      const resolved = resolveParentChildLinks_(readAllUsers_());
      const allowedKids = resolved.parentKidsMap[parent.uid] || parent.linkedStudentIds || [];
      if (allowedKids.indexOf(report.student_uid) === -1) {
        throw new Error('Anda hanya dapat mengonfirmasi laporan anak yang tertaut.');
      }
    }

    const now = nowIso_();
    const note = String(payload.note || '').trim().slice(0, 400);
    const confirmed = Boolean(payload.confirmed);

    report.parent_confirmed = confirmed ? 'true' : 'false';
    report.parent_note = note;
    report.updated_at = now;
    updateRow_('kindness_reports', report._row, report);

    appendRow_('parent_confirmations', {
      id: makeId_('conf'),
      report_id: report.id,
      parent_uid: parent.uid,
      parent_name: parent.fullName,
      confirmed: confirmed ? 'true' : 'false',
      note: note,
      created_at: now,
    });

    if (confirmed || note) {
      appendRow_('notifications', {
        id: makeId_('notif_p'),
        user_id: report.student_uid,
        title: 'Semangat dari Orang Tua',
        message: note || (parent.fullName + ' mengonfirmasi kegiatan baikmu. Terus semangat!'),
        type: 'parent', is_read: 'false', related_report_id: report.id, created_at: now,
      });
    }

    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// ADMIN ACTIONS (Bidirectional Sync + School Identity + UI Texts Editor)
// ============================================================================

function revokeUserSessions_(uid) {
  const sheet = getOrCreateSheet_('sessions');
  const sessions = readTable_('sessions');
  const rowsToDelete = sessions
    .filter((s) => s.uid === uid)
    .map((s) => s._row)
    .sort((a, b) => b - a);
  rowsToDelete.forEach((rowNum) => sheet.deleteRow(rowNum));
}

function cleanupUserConnections_(targetUser, users, classes, now) {
  if (!targetUser) return;
  const uid = targetUser.uid;
  // Lepaskan dari daftar anak di semua akun orang tua
  users.forEach((u) => {
    if (u.uid === uid) return;
    const kids = splitCsv_(u.linked_student_ids);
    if (kids.indexOf(uid) !== -1) {
      u.linked_student_ids = joinCsv_(kids.filter((id) => id !== uid));
      u.updated_at = now;
      updateUserRow_(u, users);
    }
    // Lepaskan referensi orang tua pada semua akun siswa
    if (u.parent_uid === uid) {
      u.parent_uid = '';
      u.parent_name = '';
      u.updated_at = now;
      updateUserRow_(u, users);
    }
  });
  // Lepaskan penugasan wali kelas pada semua rombongan belajar
  classes.forEach((cls) => {
    if (cls.teacher_uid === uid) {
      cls.teacher_uid = '';
      cls.teacher_name = '';
      cls.updated_at = now;
      updateRow_('classes', cls._row, cls);
    }
  });
}

function adminSaveUser(token, payload) {
  const actor = requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = nowIso_();
    const fullName = String(payload.fullName || '').trim();
    const rawRoleInput = String(payload.role || 'siswa').trim().toLowerCase().replace(/[\s\-/]+/g, '_');
    const roleMap = {
      admin: 'admin', administrator: 'admin',
      guru: 'guru', teacher: 'guru',
      siswa: 'siswa', student: 'siswa', murid: 'siswa',
      orang_tua: 'orang_tua', orangtua: 'orang_tua', ortu: 'orang_tua', wali: 'orang_tua', parent: 'orang_tua',
    };
    const role = roleMap[rawRoleInput] || '';
    const username = String(payload.username || '').trim().toLowerCase();
    const password = String(payload.password || '').trim();

    if (fullName.length < 2) throw new Error('Nama lengkap minimal 2 karakter.');
    if (!role) {
      throw new Error('Peran pengguna tidak valid.');
    }
    if (!/^(gr|ot|sw|adm)_[a-z0-9_]+$/.test(username)) {
      throw new Error('Username harus diawali gr_, ot_, sw_, atau adm_ (huruf kecil/angka/garis bawah).');
    }
    if (password && password.length < 6) {
      throw new Error('Password minimal 6 karakter.');
    }

    const users = readAllUsers_();
    const classes = readTable_('classes');
    const existing = payload.uid ? users.find((u) => u.uid === payload.uid) : null;

    // Duplicate username check
    const dup = users.find((u) => u.username === username && (!existing || u.uid !== existing.uid));
    if (dup) throw new Error('Username "' + username + '" sudah dipakai oleh akun lain.');

    const nextActive = payload.isActive === undefined ? true : toBool_(payload.isActive);
    if (existing && existing.uid === actor.uid) {
      if (!nextActive) throw new Error('Anda tidak dapat menonaktifkan akun Admin yang sedang digunakan.');
      if (role !== 'admin') throw new Error('Anda tidak dapat mengubah peran akun Admin yang sedang digunakan.');
    }
    if (existing && existing.role === 'admin' && toBool_(existing.is_active) && (!nextActive || role !== 'admin')) {
      const otherActiveAdmins = users.filter(
        (u) => u.uid !== existing.uid && u.role === 'admin' && toBool_(u.is_active)
      );
      if (otherActiveAdmins.length === 0) {
        throw new Error('Harus tersisa minimal 1 akun Admin aktif.');
      }
    }

    const uid = existing ? existing.uid : makeId_('user');
    const classObj = classes.find((c) => c.id === payload.classId);
    const rawParentRef = String(payload.parentUid || '').trim();
    const parentObj = rawParentRef
      ? users.find((u) => u.uid === rawParentRef || String(u.username || '').trim().toLowerCase() === rawParentRef.toLowerCase())
      : null;
    const teacherClassIds = role === 'guru' ? splitCsv_(payload.teacherClassIds || []) : [];
    const linkedStudentIds = role === 'orang_tua' ? splitCsv_(payload.linkedStudentIds || []) : [];

    // Bersihkan koneksi lama jika peran akun berubah
    if (existing && existing.role !== role) {
      cleanupUserConnections_(existing, users, classes, now);
    }

    const nisn = role === 'siswa' ? String(payload.nisn || '').trim().slice(0, 20) : '';
    const birthPlaceDate = role === 'siswa' ? String(payload.birthPlaceDate || '').trim().slice(0, 80) : '';

    const rowObj = {
      uid: uid,
      username: username,
      password_hash: password
        ? hashPassword_(password)
        : existing
        ? existing.password_hash
        : hashPassword_(DEFAULT_PASSWORDS[role] || 'sw_123'),
      full_name: fullName,
      role: role,
      class_id: role === 'siswa' ? (payload.classId || '') : '',
      class_name: role === 'siswa' ? (classObj ? classObj.name : '') : '',
      parent_uid: role === 'siswa' ? (parentObj ? parentObj.uid : rawParentRef) : '',
      parent_name: role === 'siswa' ? (parentObj ? parentObj.full_name : '') : '',
      teacher_class_ids: joinCsv_(teacherClassIds),
      linked_student_ids: joinCsv_(linkedStudentIds),
      student_number: role === 'siswa' ? String(payload.studentNumber || '').trim() : '',
      nisn: nisn,
      birth_place_date: birthPlaceDate,
      employee_no: (role === 'guru' || role === 'admin') ? String(payload.employeeNo || '').trim() : '',
      phone: String(payload.phone || '').trim(),
      email: String(payload.email || '').trim(),
      is_active: nextActive ? 'true' : 'false',
      created_at: existing ? existing.created_at : now,
      updated_at: now,
    };

    if (existing) {
      rowObj._sheet = existing._sheet;
      rowObj._row = existing._row;
      updateUserRow_(rowObj, users);
      existing._sheet = rowObj._sheet;
      existing._row = rowObj._row;
      existing.is_active = rowObj.is_active;
      existing.role = rowObj.role;
      existing.username = rowObj.username;
      existing.full_name = rowObj.full_name;
      existing.linked_student_ids = rowObj.linked_student_ids;
      existing.parent_uid = rowObj.parent_uid;
      existing.parent_name = rowObj.parent_name;
      existing.updated_at = now;
      // Sinkronkan juga baris duplikat jika ada akun ganda dengan UID yang sama
      users.forEach((u) => {
        if (u !== existing && u.uid === uid) {
          u.is_active = rowObj.is_active;
          u.role = rowObj.role;
          u.username = rowObj.username;
          u.full_name = rowObj.full_name;
          u.linked_student_ids = rowObj.linked_student_ids;
          u.parent_uid = rowObj.parent_uid;
          u.parent_name = rowObj.parent_name;
          u.updated_at = now;
          updateUserRow_(u, users);
        }
      });
      if (!nextActive) revokeUserSessions_(uid);
    } else {
      appendUserRow_(rowObj);
      users.push(rowObj);
    }

    // Bidirectional Sync 1: Siswa <-> Orang Tua
    if (role === 'siswa') {
      const oldParentUid = existing && existing.role === 'siswa' ? existing.parent_uid : '';
      const newParentUid = rowObj.parent_uid;
      if (oldParentUid && oldParentUid !== newParentUid) {
        users
          .filter((u) => u.uid === oldParentUid)
          .forEach((oldP) => {
            oldP.linked_student_ids = joinCsv_(splitCsv_(oldP.linked_student_ids).filter((id) => id !== uid));
            oldP.updated_at = now;
            updateUserRow_(oldP, users);
          });
      }
      if (newParentUid) {
        users
          .filter((u) => u.uid === newParentUid)
          .forEach((newP) => {
            const kids = splitCsv_(newP.linked_student_ids);
            if (kids.indexOf(uid) === -1) kids.push(uid);
            newP.linked_student_ids = joinCsv_(kids);
            newP.updated_at = now;
            updateUserRow_(newP, users);
          });
      }
    }

    // Bidirectional Sync 2: Orang Tua <-> Siswa
    if (role === 'orang_tua') {
      const oldKids = existing && existing.role === 'orang_tua' ? splitCsv_(existing.linked_student_ids) : [];
      oldKids.forEach((kidUid) => {
        if (linkedStudentIds.indexOf(kidUid) === -1) {
          users
            .filter((u) => u.uid === kidUid && u.parent_uid === uid)
            .forEach((kid) => {
              kid.parent_uid = '';
              kid.parent_name = '';
              kid.updated_at = now;
              updateUserRow_(kid, users);
            });
        }
      });
      linkedStudentIds.forEach((kidUid) => {
        users
          .filter((u) => u.uid === kidUid)
          .forEach((kid) => {
            kid.parent_uid = uid;
            kid.parent_name = fullName;
            kid.updated_at = now;
            updateUserRow_(kid, users);
          });
      });
    }

    // Bidirectional Sync 3: Guru <-> Kelas
    if (role === 'guru') {
      classes.forEach((cls) => {
        if (teacherClassIds.indexOf(cls.id) !== -1) {
          cls.teacher_uid = uid;
          cls.teacher_name = fullName;
          cls.updated_at = now;
          updateRow_('classes', cls._row, cls);
        } else if (cls.teacher_uid === uid) {
          cls.teacher_uid = '';
          cls.teacher_name = '';
          cls.updated_at = now;
          updateRow_('classes', cls._row, cls);
        }
      });
    }

    SpreadsheetApp.flush();
    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteUser(token, uid) {
  const actor = requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) throw new Error('ID akun tidak valid.');
    if (cleanUid === actor.uid) {
      throw new Error('Anda tidak dapat menghapus akun Admin yang sedang digunakan.');
    }

    const users = readAllUsers_();
    const classes = readTable_('classes');
    const target = users.find((u) => u.uid === cleanUid);
    if (!target) throw new Error('Akun pengguna tidak ditemukan.');

    if (target.role === 'admin' && toBool_(target.is_active)) {
      const otherActiveAdmins = users.filter(
        (u) => u.uid !== cleanUid && u.role === 'admin' && toBool_(u.is_active)
      );
      if (otherActiveAdmins.length === 0) {
        throw new Error('Tidak dapat menghapus akun Admin aktif terakhir.');
      }
    }

    const now = nowIso_();
    cleanupUserConnections_(target, users, classes, now);
    revokeUserSessions_(cleanUid);

    deleteUserRow_(target, users);
    SpreadsheetApp.flush();
    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminToggleUserActive(token, uid, isActive) {
  const actor = requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cleanUid = String(uid || '').trim();
    const nextActive = toBool_(isActive);
    const users = readAllUsers_();
    const matches = users.filter((u) => u.uid === cleanUid);
    if (!matches.length) throw new Error('Akun pengguna tidak ditemukan.');
    const target = matches[0];
    const targetUn = String(target.username || '').trim().toLowerCase();
    // Sertakan baris duplikat yang memiliki username sama persis & peran sama (mis. akibat migrasi lama)
    if (targetUn) {
      users.forEach((u) => {
        if (
          u.uid !== cleanUid &&
          u.role === target.role &&
          String(u.username || '').trim().toLowerCase() === targetUn &&
          matches.indexOf(u) === -1
        ) {
          matches.push(u);
        }
      });
    }

    if (cleanUid === actor.uid && !nextActive) {
      throw new Error('Anda tidak dapat menonaktifkan akun Admin yang sedang digunakan.');
    }
    if (target.role === 'admin' && toBool_(target.is_active) && !nextActive) {
      const otherActiveAdmins = users.filter(
        (u) => matches.indexOf(u) === -1 && u.role === 'admin' && toBool_(u.is_active)
      );
      if (otherActiveAdmins.length === 0) {
        throw new Error('Harus tersisa minimal 1 akun Admin aktif.');
      }
    }

    const now = nowIso_();
    matches.forEach((m) => {
      m.is_active = nextActive ? 'true' : 'false';
      m.updated_at = now;
      updateUserRow_(m, users);
    });
    if (!nextActive) {
      const revokedUids = {};
      matches.forEach((m) => {
        if (m.uid && !revokedUids[m.uid]) {
          revokeUserSessions_(m.uid);
          revokedUids[m.uid] = true;
        }
      });
    }

    SpreadsheetApp.flush();
    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminResetUserPassword(token, uid) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cleanUid = String(uid || '').trim();
    const users = readAllUsers_();
    const target = users.find((u) => u.uid === cleanUid);
    if (!target) throw new Error('Akun pengguna tidak ditemukan.');

    const defaultPass = DEFAULT_PASSWORDS[target.role] || 'sw_123';
    target.password_hash = hashPassword_(defaultPass);
    target.updated_at = nowIso_();
    updateUserRow_(target, users);
    revokeUserSessions_(cleanUid);

    SpreadsheetApp.flush();
    return {
      username: target.username,
      defaultPassword: defaultPass,
      workspace: loadWorkspaceData_(token),
    };
  } finally {
    lock.releaseLock();
  }
}


function adminSaveClass(token, payload) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = nowIso_();
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('Nama kelas wajib diisi.');

    const classes = readTable_('classes');
    const users = readAllUsers_();
    const existing = payload.id ? classes.find((c) => c.id === payload.id) : null;
    const oldTeacherUid = existing ? existing.teacher_uid : '';
    const newTeacherUid = String(payload.teacherUid || '');
    const teacherObj = users.find((u) => u.uid === newTeacherUid);

    const id = existing ? existing.id : 'class_' + name.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const rowObj = {
      id: id,
      name: name,
      grade_level: String(payload.gradeLevel || 4),
      academic_year: String(payload.academicYear || '2026/2027'),
      teacher_uid: newTeacherUid,
      teacher_name: teacherObj ? teacherObj.full_name : '',
      is_active: payload.isActive === false ? 'false' : 'true',
      created_at: existing ? existing.created_at : now,
      updated_at: now,
    };

    if (existing) updateRow_('classes', existing._row, rowObj);
    else appendRow_('classes', rowObj);

    if (oldTeacherUid && oldTeacherUid !== newTeacherUid) {
      const oldT = users.find((u) => u.uid === oldTeacherUid);
      if (oldT) {
        oldT.teacher_class_ids = joinCsv_(splitCsv_(oldT.teacher_class_ids).filter((cid) => cid !== id));
        oldT.updated_at = now;
        updateUserRow_(oldT, users);
      }
    }
    if (teacherObj) {
      const ids = splitCsv_(teacherObj.teacher_class_ids);
      if (ids.indexOf(id) === -1) ids.push(id);
      teacherObj.teacher_class_ids = joinCsv_(ids);
      teacherObj.updated_at = now;
      updateUserRow_(teacherObj, users);
    }

    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminSaveTheme(token, payload) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = nowIso_();
    const themes = readTable_('kindness_themes');
    const existing = payload.id ? themes.find((t) => t.id === payload.id) : null;
    const weekdayNames = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const wd = Number(payload.weekday || 1);
    const id = existing ? existing.id : makeId_('theme');

    const rowObj = {
      id: id,
      theme_name: String(payload.themeName || '').trim(),
      weekday: String(wd),
      weekday_label: weekdayNames[wd] || 'Senin',
      description: String(payload.description || '').trim(),
      example_actions: Array.isArray(payload.exampleActions)
        ? payload.exampleActions.join('|')
        : String(payload.exampleActions || '').split('\n').map((s) => s.trim()).filter(Boolean).join('|'),
      illustration_key: String(payload.illustrationKey || 'friends'),
      status: String(payload.status || 'active'),
      created_at: existing ? existing.created_at : now,
      updated_at: now,
    };

    if (existing) updateRow_('kindness_themes', existing._row, rowObj);
    else appendRow_('kindness_themes', rowObj);

    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminSaveReward(token, payload) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = nowIso_();
    const rewards = readTable_('rewards');
    const existing = payload.id ? rewards.find((r) => r.id === payload.id) : null;
    const id = existing ? existing.id : makeId_('reward');
    const rowObj = {
      id: id,
      reward_name: String(payload.rewardName || '').trim(),
      description: String(payload.description || '').trim(),
      criteria_leaves: String(payload.criteriaLeaves || 1),
      icon_key: String(payload.iconKey || 'sprout'),
      active: payload.active === false ? 'false' : 'true',
      created_at: existing ? existing.created_at : now,
      updated_at: now,
    };
    if (existing) updateRow_('rewards', existing._row, rowObj);
    else appendRow_('rewards', rowObj);

    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminSaveSchoolSettings(token, settingsObj) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rows = readTable_('school_settings');
    Object.keys(settingsObj || {}).forEach((k) => {
      const existing = rows.find((r) => r.key === k);
      if (existing) {
        existing.value = String(settingsObj[k] === undefined || settingsObj[k] === null ? '' : settingsObj[k]);
        updateRow_('school_settings', existing._row, existing);
      } else {
        appendRow_('school_settings', { key: k, value: String(settingsObj[k] || ''), description: '' });
      }
    });
    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

function adminSaveUiText(token, key, textValue) {
  requireUser_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rows = readTable_('ui_texts');
    const existing = rows.find((r) => r.key === key);
    if (!existing) throw new Error('Kunci teks tidak ditemukan.');
    existing.text_value = String(textValue || '');
    updateRow_('ui_texts', existing._row, existing);
    return loadWorkspaceData_(token);
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// BIDIRECTIONAL SYNC ENGINE: FIREBASE FIRESTORE <-> GOOGLE SHEETS
// ============================================================================

const FIREBASE_PROJECT_ID = 'infra-bucksaw-4nn32';
const FIREBASE_DATABASE_ID = 'ai-studio-16e32805-dae8-48c3-b7b7-3aaf04832523';

const SCHOOL_SETTING_KEY_MAP = [
  ['school_name', 'schoolName'],
  ['npsn', 'npsn'],
  ['school_level', 'schoolLevel'],
  ['address', 'address'],
  ['city', 'city'],
  ['province', 'province'],
  ['postal_code', 'postalCode'],
  ['school_phone', 'schoolPhone'],
  ['school_email', 'schoolEmail'],
  ['website', 'website'],
  ['principal_name', 'principalName'],
  ['principal_nip', 'principalNip'],
  ['coordinator_name', 'coordinatorName'],
  ['motto', 'motto'],
  ['logo_url', 'logoUrl'],
  ['academic_year', 'academicYear'],
  ['semester', 'semester'],
  ['period_start', 'periodStart'],
  ['period_end', 'periodEnd'],
  ['saturday_active', 'saturdayActive'],
  ['special_theme_note', 'specialThemeNote'],
];

function getSyncSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('TURI_TUKAN_SYNC_SECRET');
  if (!secret) {
    secret = 'tt_' + Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('TURI_TUKAN_SYNC_SECRET', secret);
  }
  return secret;
}

function rotateSyncSecret_() {
  const props = PropertiesService.getScriptProperties();
  const next = 'tt_' + Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  props.setProperty('TURI_TUKAN_SYNC_SECRET', next);
  return next;
}

function getWebAppUrlSafe_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (e) {
    return '';
  }
}

function appendSyncLog_(direction, source, summary, status) {
  try {
    appendRow_('sync_logs', {
      timestamp: nowIso_(),
      direction: String(direction || ''),
      source: String(source || ''),
      summary: String(summary || '').slice(0, 400),
      status: String(status || 'ok'),
    });
  } catch (e) {}
}

function getSyncLogsRecent_(limitCount) {
  try {
    const rows = readTable_('sync_logs');
    return rows.slice(-(limitCount || 15)).reverse().map((r) => ({
      timestamp: r.timestamp || '',
      direction: r.direction || '',
      source: r.source || '',
      summary: r.summary || '',
      status: r.status || '',
    }));
  } catch (e) {
    return [];
  }
}

function getSyncConfig(token) {
  requireUser_(token, ['admin']);
  return {
    syncSecret: getSyncSecret_(),
    webAppUrl: getWebAppUrlSafe_(),
    firebaseProjectId: FIREBASE_PROJECT_ID,
    firebaseDatabaseId: FIREBASE_DATABASE_ID,
    spreadsheetName: getSpreadsheet_().getName(),
    counts: getSyncCounts_(),
    logs: getSyncLogsRecent_(12),
  };
}

function regenerateSyncSecret(token) {
  requireUser_(token, ['admin']);
  rotateSyncSecret_();
  appendSyncLog_('security', 'apps-script', 'Token sinkronisasi diperbarui oleh Admin.', 'ok');
  return getSyncConfig(token);
}

function showSyncConfigDialog() {
  const secret = getSyncSecret_();
  const url = getWebAppUrlSafe_() || '(Deploy dulu sebagai Aplikasi web untuk mendapat URL /exec)';
  const msg =
    'URL Web App Apps Script:\n' + url +
    '\n\nToken Sinkronisasi (Rahasia — tempel di Admin Firebase):\n' + secret +
    '\n\nFirebase Project ID: ' + FIREBASE_PROJECT_ID +
    '\nDatabase ID: ' + FIREBASE_DATABASE_ID +
    '\n\nGunakan kedua nilai di atas pada menu Admin → Sinkronisasi Sheets di aplikasi Firebase.';
  Logger.log(msg);
  try {
    SpreadsheetApp.getUi().alert('Pengaturan Sinkronisasi Firebase ↔ Sheets', msg, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) {}
  return msg;
}

function getSyncCounts_() {
  const allUsers = readAllUsers_(true);
  const adminGuruCount = allUsers.filter((u) => u._sheet === 'users_admin_guru').length;
  const siswaCount = allUsers.filter((u) => u._sheet === 'users_siswa').length;
  const ortuCount = allUsers.filter((u) => u._sheet === 'users_orang_tua').length;
  const misplacedCount = allUsers.filter(
    (u) => u._sheet !== getUserSheetNameByRole_(u.role, u.username, u.uid)
  ).length;
  return {
    settings: readTable_('school_settings').length,
    classes: readTable_('classes').length,
    themes: readTable_('kindness_themes').length,
    rewards: readTable_('rewards').length,
    users: adminGuruCount + siswaCount + ortuCount,
    usersAdminGuru: adminGuruCount,
    usersSiswa: siswaCount,
    usersOrangTua: ortuCount,
    usersMisplaced: misplacedCount,
    reports: readTable_('kindness_reports').length,
    studentRewards: readTable_('student_rewards').length,
    notifications: readTable_('notifications').length,
  };
}

function parseSyncTimeMs_(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  const s = String(val).trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const t = new Date(s).getTime();
  return isNaN(t) ? 0 : t;
}

function buildSyncSnapshot_() {
  const settingsMap = formatSettingsMap_();
  const schoolSettings = {
    schoolName: settingsMap.school_name || 'SDN Harapan Nusantara',
    npsn: settingsMap.npsn || '',
    schoolLevel: settingsMap.school_level || 'SD Negeri',
    address: settingsMap.address || '',
    city: settingsMap.city || '',
    province: settingsMap.province || '',
    postalCode: settingsMap.postal_code || '',
    schoolPhone: settingsMap.school_phone || '',
    schoolEmail: settingsMap.school_email || '',
    website: settingsMap.website || '',
    principalName: settingsMap.principal_name || '',
    principalNip: settingsMap.principal_nip || '',
    coordinatorName: settingsMap.coordinator_name || '',
    motto: settingsMap.motto || '',
    logoUrl: settingsMap.logo_url || '',
    academicYear: settingsMap.academic_year || '2026/2027',
    semester: settingsMap.semester === 'Genap' ? 'Genap' : 'Ganjil',
    periodStart: settingsMap.period_start || '2026-07-13',
    periodEnd: settingsMap.period_end || '2026-12-23',
    saturdayActive: toBool_(settingsMap.saturday_active),
    specialThemeNote: settingsMap.special_theme_note || '',
    updatedAt: settingsMap.updated_at || nowIso_(),
  };

  const classes = readTable_('classes').map((c) => ({
    id: c.id,
    name: c.name,
    gradeLevel: Number(c.grade_level || 4),
    academicYear: c.academic_year || '2026/2027',
    teacherUid: c.teacher_uid || '',
    teacherName: c.teacher_name || '',
    isActive: toBool_(c.is_active),
    createdAt: c.created_at || nowIso_(),
    updatedAt: c.updated_at || c.created_at || nowIso_(),
  }));

  const themes = readTable_('kindness_themes').map((t) => ({
    id: t.id,
    themeName: t.theme_name,
    weekday: Number(t.weekday || 1),
    weekdayLabel: t.weekday_label || 'Senin',
    description: t.description || '',
    exampleActions: String(t.example_actions || '').split('|').map((s) => s.trim()).filter(Boolean),
    illustrationKey: t.illustration_key || 'friends',
    status: t.status || 'active',
    createdAt: t.created_at || nowIso_(),
    updatedAt: t.updated_at || t.created_at || nowIso_(),
  }));

  const rewards = readTable_('rewards').map((r) => ({
    id: r.id,
    rewardName: r.reward_name,
    description: r.description || '',
    criteriaLeaves: Number(r.criteria_leaves || 1),
    iconKey: r.icon_key || 'sprout',
    active: toBool_(r.active),
    createdAt: r.created_at || nowIso_(),
    updatedAt: r.updated_at || r.created_at || nowIso_(),
  }));

  const rawClassesForExport = readTable_('classes');
  // PENTING: password_hash TIDAK PERNAH diekspor demi keamanan!
  const users = applyEffectiveParentChildLinks_(readAllUsers_()).map((u) => ({
    uid: u.uid,
    username: u.username || '',
    fullName: u.full_name,
    role: u.role,
    classId: u.class_id || '',
    className: u.class_name || '',
    parentUid: u.parent_uid || '',
    parentName: u.parent_name || '',
    teacherClassIds: u.role === 'guru' ? resolveTeacherClassIds_(u, rawClassesForExport) : splitCsv_(u.teacher_class_ids),
    linkedStudentIds: splitCsv_(u.linked_student_ids),
    studentNumber: u.student_number || '',
    nisn: u.nisn || '',
    birthPlaceDate: u.birth_place_date || '',
    employeeNo: u.employee_no || '',
    phone: u.phone || '',
    email: u.email || '',
    isActive: toBool_(u.is_active),
    createdAt: u.created_at || nowIso_(),
    updatedAt: u.updated_at || u.created_at || nowIso_(),
  }));

  const reports = readTable_('kindness_reports').map((r) => ({
    id: r.id,
    studentUid: r.student_uid,
    studentName: r.student_name,
    classId: r.class_id,
    className: r.class_name || '',
    themeId: r.theme_id,
    themeName: r.theme_name,
    activityDate: r.activity_date,
    actionSummary: r.action_summary || '',
    story: r.story || '',
    photoUrl: r.photo_url || '',
    status: r.status || 'draft',
    latestTeacherNote: r.latest_teacher_note || '',
    verifiedByUid: r.verified_by_uid || '',
    verifiedByName: r.verified_by_name || '',
    verifiedAt: r.verified_at || '',
    parentConfirmed: toBool_(r.parent_confirmed),
    parentNote: r.parent_note || '',
    createdAt: r.created_at || nowIso_(),
    updatedAt: r.updated_at || r.created_at || nowIso_(),
    submittedAt: r.submitted_at || '',
  }));

  const studentRewards = readTable_('student_rewards').map((sr) => ({
    id: sr.id,
    studentUid: sr.student_uid,
    classId: sr.class_id,
    rewardId: sr.reward_id,
    rewardName: sr.reward_name,
    iconKey: sr.icon_key || 'sprout',
    earnedAt: sr.earned_at || nowIso_(),
  }));

  const notifications = readTable_('notifications').map((n) => ({
    id: n.id,
    userId: n.user_id,
    title: n.title,
    message: n.message,
    type: n.type || 'info',
    isRead: toBool_(n.is_read),
    relatedReportId: n.related_report_id || '',
    createdAt: n.created_at || nowIso_(),
  }));

  return {
    schoolSettings: schoolSettings,
    classes: classes,
    themes: themes,
    rewards: rewards,
    users: users,
    reports: reports,
    studentRewards: studentRewards,
    notifications: notifications,
  };
}

function upsertSheetById_(sheetName, idKey, incomingRows, mergeMode, toRowObjFn) {
  const existingRows = readTable_(sheetName);
  const byKey = {};
  existingRows.forEach((r) => {
    const k = String(r[idKey] || '').trim();
    if (k) byKey[k] = r;
  });

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  const sheet = getOrCreateSheet_(sheetName);
  (incomingRows || []).forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const rawId = item[idKey === 'uid' ? 'uid' : 'id'] || item.id || item.uid || '';
    const key = String(rawId).trim();
    if (!key) return;
    const existing = byKey[key];
    if (!existing) {
      const newObj = toRowObjFn(item, null);
      const assignedRow = sheet.getLastRow() + 1;
      appendRow_(sheetName, newObj);
      newObj._row = assignedRow;
      byKey[key] = newObj;
      inserted++;
    } else {
      if (mergeMode === 'merge') {
        const incMs = parseSyncTimeMs_(item.updatedAt || item.earnedAt || item.createdAt);
        const curMs = parseSyncTimeMs_(existing.updated_at || existing.earned_at || existing.created_at);
        if (curMs > 0 && incMs > 0 && incMs < curMs) {
          skipped++;
          return;
        }
      }
      const nextObj = toRowObjFn(item, existing);
      nextObj._row = existing._row;
      if (existing._row) {
        updateRow_(sheetName, existing._row, nextObj);
      } else {
        nextObj._row = sheet.getLastRow() + 1;
        appendRow_(sheetName, nextObj);
      }
      byKey[key] = nextObj;
      updated++;
    }
  });

  return { inserted: inserted, updated: updated, skipped: skipped };
}

function upsertAllUsersToRoleSheets_(incomingUsers, mergeMode, now) {
  ALL_USER_SHEETS.forEach((name) => getOrCreateSheet_(name));
  const allUsers = readAllUsers_(false);
  const byUid = {};
  const byUsername = {};
  allUsers.forEach((u) => {
    const uid = String(u.uid || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    if (uid) byUid[uid] = u;
    if (un) byUsername[un] = u;
  });

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  (incomingUsers || []).forEach((u) => {
    if (!u || typeof u !== 'object') return;
    const incomingUid = cleanSheetId_(u.uid);
    if (!incomingUid) return;
    const incomingUn = String(u.username || '').trim().toLowerCase();
    const linkedUid = cleanSheetId_(u.linkedProfileUid || '');

    // Match existing row by UID, then linkedProfileUid, then username (prevents duplicate rows after first login)
    const ex =
      byUid[incomingUid] ||
      (linkedUid ? byUid[linkedUid] : null) ||
      (incomingUn ? byUsername[incomingUn] : null) ||
      null;

    const uid = ex ? (cleanSheetId_(ex.uid) || incomingUid) : incomingUid;
    if (ex && mergeMode === 'merge') {
      const incMs = parseSyncTimeMs_(u.updatedAt || u.createdAt);
      const curMs = parseSyncTimeMs_(ex.updated_at || ex.created_at);
      if (curMs > 0 && incMs > 0 && incMs < curMs) {
        skipped++;
        return;
      }
    }

    const role = normalizeRole_(
      u.role !== undefined && String(u.role).trim() !== '' ? u.role : (ex ? ex.role : ''),
      u.username || (ex ? ex.username : ''),
      uid,
      ''
    );
    const cleanUn = String(u.username || (ex ? ex.username : '')).trim().toLowerCase();
    let finalUn = cleanUn;
    if (finalUn && byUsername[finalUn] && cleanSheetId_(byUsername[finalUn].uid) !== uid) {
      finalUn = (ex && ex.username) ? String(ex.username).trim().toLowerCase() : '';
    }
    if (ex && ex.username && String(ex.username).trim().toLowerCase() !== finalUn) {
      delete byUsername[String(ex.username).trim().toLowerCase()];
    }

    const rowObj = {
      uid: uid,
      username: finalUn,
      password_hash: isValidPasswordHash_(ex && ex.password_hash) ? ex.password_hash : hashPassword_(DEFAULT_PASSWORDS[role] || 'sw_123'),
      full_name: String(u.fullName || (ex ? ex.full_name : '')).trim(),
      role: role,
      class_id: role === 'siswa' ? String(u.classId || (ex ? ex.class_id : '')).trim() : '',
      class_name: role === 'siswa' ? String(u.className || (ex ? ex.class_name : '')).trim() : '',
      parent_uid: role === 'siswa' ? String(u.parentUid || (ex ? ex.parent_uid : '')).trim() : '',
      parent_name: role === 'siswa' ? String(u.parentName || (ex ? ex.parent_name : '')).trim() : '',
      teacher_class_ids: role === 'guru' ? joinCsv_(Array.isArray(u.teacherClassIds) ? u.teacherClassIds : splitCsv_(u.teacherClassIds)) : '',
      linked_student_ids: role === 'orang_tua' ? joinCsv_(Array.isArray(u.linkedStudentIds) ? u.linkedStudentIds : splitCsv_(u.linkedStudentIds)) : '',
      student_number: role === 'siswa' ? String(u.studentNumber || (ex ? ex.student_number : '')).trim() : '',
      nisn: role === 'siswa' ? (u.nisn !== undefined ? String(u.nisn || '').trim().slice(0, 20) : (ex ? ex.nisn : '')) : '',
      birth_place_date: role === 'siswa' ? (u.birthPlaceDate !== undefined ? String(u.birthPlaceDate || '').trim().slice(0, 80) : (ex ? ex.birth_place_date : '')) : '',
      employee_no: (role === 'guru' || role === 'admin') ? String(u.employeeNo || (ex ? ex.employee_no : '')).trim() : '',
      phone: u.phone !== undefined ? String(u.phone || '').trim() : (ex ? ex.phone : ''),
      email: u.email !== undefined ? String(u.email || '').trim() : (ex ? ex.email : ''),
      is_active: u.isActive === false ? 'false' : 'true',
      created_at: (ex && ex.created_at) ? ex.created_at : (u.createdAt || now),
      updated_at: u.updatedAt || now,
    };

    if (!ex) {
      appendUserRow_(rowObj);
      allUsers.push(rowObj);
      byUid[uid] = rowObj;
      if (finalUn) byUsername[finalUn] = rowObj;
      inserted++;
    } else {
      Object.assign(ex, rowObj);
      updateUserRow_(ex, allUsers);
      byUid[uid] = ex;
      if (incomingUid && incomingUid !== uid) byUid[incomingUid] = ex;
      if (finalUn) byUsername[finalUn] = ex;
      updated++;
    }
  });

  // Pastikan relasi dua arah Orang Tua <-> Siswa ikut sinkron setelah impor/gabung
  syncParentChildLinks_(allUsers, now);

  return { inserted: inserted, updated: updated, skipped: skipped };
}

function applyIncomingSnapshotToSheets_(data, mode) {
  const mergeMode = mode === 'overwrite' ? 'overwrite' : 'merge';
  const now = nowIso_();
  const stats = {};

  // 1. School settings
  if (data.schoolSettings && typeof data.schoolSettings === 'object') {
    const inc = data.schoolSettings;
    const rows = readTable_('school_settings');
    const byKey = {};
    rows.forEach((r) => { byKey[r.key] = r; });
    const curMs = parseSyncTimeMs_(byKey.updated_at ? byKey.updated_at.value : '');
    const incMs = parseSyncTimeMs_(inc.updatedAt);
    let sUpdated = 0;
    if (mergeMode === 'overwrite' || !curMs || !incMs || incMs >= curMs) {
      SCHOOL_SETTING_KEY_MAP.forEach((pair) => {
        const sheetKey = pair[0];
        const fbKey = pair[1];
        if (inc[fbKey] === undefined) return;
        const valStr = typeof inc[fbKey] === 'boolean' ? String(inc[fbKey]) : String(inc[fbKey] || '');
        if (byKey[sheetKey]) {
          byKey[sheetKey].value = valStr;
          updateRow_('school_settings', byKey[sheetKey]._row, byKey[sheetKey]);
        } else {
          appendRow_('school_settings', { key: sheetKey, value: valStr, description: '' });
        }
        sUpdated++;
      });
      if (byKey.updated_at) {
        byKey.updated_at.value = inc.updatedAt || now;
        updateRow_('school_settings', byKey.updated_at._row, byKey.updated_at);
      } else {
        appendRow_('school_settings', { key: 'updated_at', value: inc.updatedAt || now, description: 'Waktu pembaruan terakhir' });
      }
    }
    stats.schoolSettings = { updated: sUpdated };
  }

  // 2. Classes
  if (Array.isArray(data.classes)) {
    stats.classes = upsertSheetById_('classes', 'id', data.classes, mergeMode, (c, ex) => ({
      id: String(c.id),
      name: String(c.name || (ex ? ex.name : '')),
      grade_level: String(c.gradeLevel || (ex ? ex.grade_level : 4)),
      academic_year: String(c.academicYear || (ex ? ex.academic_year : '2026/2027')),
      teacher_uid: String(c.teacherUid || ''),
      teacher_name: String(c.teacherName || ''),
      is_active: c.isActive === false ? 'false' : 'true',
      created_at: c.createdAt || (ex ? ex.created_at : now),
      updated_at: c.updatedAt || now,
    }));
  }

  // 3. Themes
  if (Array.isArray(data.themes)) {
    stats.themes = upsertSheetById_('kindness_themes', 'id', data.themes, mergeMode, (t, ex) => ({
      id: String(t.id),
      theme_name: String(t.themeName || (ex ? ex.theme_name : '')),
      weekday: String(t.weekday || (ex ? ex.weekday : 1)),
      weekday_label: String(t.weekdayLabel || (ex ? ex.weekday_label : 'Senin')),
      description: String(t.description || ''),
      example_actions: Array.isArray(t.exampleActions) ? t.exampleActions.join('|') : String(t.exampleActions || ''),
      illustration_key: String(t.illustrationKey || 'friends'),
      status: String(t.status || 'active'),
      created_at: t.createdAt || (ex ? ex.created_at : now),
      updated_at: t.updatedAt || now,
    }));
  }

  // 4. Rewards
  if (Array.isArray(data.rewards)) {
    stats.rewards = upsertSheetById_('rewards', 'id', data.rewards, mergeMode, (r, ex) => ({
      id: String(r.id),
      reward_name: String(r.rewardName || (ex ? ex.reward_name : '')),
      description: String(r.description || ''),
      criteria_leaves: String(r.criteriaLeaves || 1),
      icon_key: String(r.iconKey || 'sprout'),
      active: r.active === false ? 'false' : 'true',
      created_at: r.createdAt || (ex ? ex.created_at : now),
      updated_at: r.updatedAt || now,
    }));
  }

  // 5. Users didistribusikan ke 3 sheet (users_admin_guru, users_siswa, users_orang_tua)
  if (Array.isArray(data.users)) {
    stats.users = upsertAllUsersToRoleSheets_(data.users, mergeMode, now);
  }

  // 6. Kindness Reports
  if (Array.isArray(data.reports)) {
    stats.reports = upsertSheetById_('kindness_reports', 'id', data.reports, mergeMode, (r, ex) => ({
      id: String(r.id),
      student_uid: String(r.studentUid || (ex ? ex.student_uid : '')),
      student_name: String(r.studentName || (ex ? ex.student_name : '')),
      class_id: String(r.classId || (ex ? ex.class_id : '')),
      class_name: String(r.className || (ex ? ex.class_name : '')),
      theme_id: String(r.themeId || (ex ? ex.theme_id : '')),
      theme_name: String(r.themeName || (ex ? ex.theme_name : '')),
      activity_date: String(r.activityDate || (ex ? ex.activity_date : '')),
      action_summary: String(r.actionSummary || ''),
      story: String(r.story || ''),
      photo_url: String(r.photoUrl || ''),
      status: String(r.status || 'draft'),
      latest_teacher_note: String(r.latestTeacherNote || ''),
      verified_by_uid: String(r.verifiedByUid || ''),
      verified_by_name: String(r.verifiedByName || ''),
      verified_at: String(r.verifiedAt || ''),
      parent_confirmed: r.parentConfirmed ? 'true' : 'false',
      parent_note: String(r.parentNote || ''),
      created_at: r.createdAt || (ex ? ex.created_at : now),
      updated_at: r.updatedAt || now,
      submitted_at: String(r.submittedAt || ''),
    }));
  }

  // 7. Student Rewards
  if (Array.isArray(data.studentRewards)) {
    stats.studentRewards = upsertSheetById_('student_rewards', 'id', data.studentRewards, mergeMode, (sr, ex) => ({
      id: String(sr.id),
      student_uid: String(sr.studentUid || (ex ? ex.student_uid : '')),
      class_id: String(sr.classId || (ex ? ex.class_id : '')),
      reward_id: String(sr.rewardId || (ex ? ex.reward_id : '')),
      reward_name: String(sr.rewardName || (ex ? ex.reward_name : '')),
      icon_key: String(sr.iconKey || 'sprout'),
      earned_at: sr.earnedAt || (ex ? ex.earned_at : now),
    }));
  }

  // 8. Notifications
  if (Array.isArray(data.notifications)) {
    stats.notifications = upsertSheetById_('notifications', 'id', data.notifications, mergeMode, (n, ex) => ({
      id: String(n.id),
      user_id: String(n.userId || (ex ? ex.user_id : '')),
      title: String(n.title || ''),
      message: String(n.message || ''),
      type: String(n.type || 'info'),
      is_read: n.isRead ? 'true' : 'false',
      related_report_id: String(n.relatedReportId || ''),
      created_at: n.createdAt || (ex ? ex.created_at : now),
    }));
  }

  SpreadsheetApp.flush();
  return stats;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Webhook REST API untuk sinkronisasi dua arah dengan aplikasi Firebase TURI TUKAN.
 * Menerima POST dengan body JSON (disarankan Content-Type: text/plain agar bebas CORS preflight).
 * Actions: 'ping' | 'export' | 'import' | 'sync'
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Payload kosong.' });
    }
    let body = null;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'Format JSON tidak valid.' });
    }

    const expectedSecret = getSyncSecret_();
    const providedSecret = String(body.secret || '').trim();
    if (!providedSecret || !safeEqual_(providedSecret, expectedSecret)) {
      return jsonResponse_({ ok: false, error: 'Token sinkronisasi tidak valid atau salah.' });
    }

    const action = String(body.action || 'ping').trim().toLowerCase();
    const ssName = getSpreadsheet_().getName();

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        action: 'ping',
        spreadsheetName: ssName,
        serverTime: nowIso_(),
        counts: getSyncCounts_(),
      });
    }

    if (action === 'export') {
      const snapshot = buildSyncSnapshot_();
      const counts = getSyncCounts_();
      appendSyncLog_('export (Sheet → Firebase)', 'firebase-app', 'Mengirim ' + counts.users + ' akun, ' + counts.reports + ' laporan, ' + counts.classes + ' kelas.', 'ok');
      return jsonResponse_({
        ok: true,
        action: 'export',
        spreadsheetName: ssName,
        serverTime: nowIso_(),
        counts: counts,
        snapshot: snapshot,
      });
    }

    if (action === 'import' || action === 'sync') {
      lock.waitLock(15000);
      try {
        const mode = action === 'import' ? (body.mode === 'overwrite' ? 'overwrite' : 'merge') : 'merge';
        const stats = applyIncomingSnapshotToSheets_(body.data || {}, mode);
        const snapshot = action === 'sync' ? buildSyncSnapshot_() : null;
        const counts = getSyncCounts_();
        const dirLabel = action === 'sync' ? 'merge (2 arah)' : 'import (Firebase → Sheet)';
        const summary = 'Pengguna +' + ((stats.users && stats.users.inserted) || 0) + '/' + ((stats.users && stats.users.updated) || 0) +
          ', Laporan +' + ((stats.reports && stats.reports.inserted) || 0) + '/' + ((stats.reports && stats.reports.updated) || 0) +
          ', Kelas +' + ((stats.classes && stats.classes.inserted) || 0) + '/' + ((stats.classes && stats.classes.updated) || 0);
        appendSyncLog_(dirLabel, 'firebase-app', summary, 'ok');
        return jsonResponse_({
          ok: true,
          action: action,
          spreadsheetName: ssName,
          serverTime: nowIso_(),
          counts: counts,
          stats: stats,
          snapshot: snapshot,
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonResponse_({ ok: false, error: 'Aksi sinkronisasi tidak dikenali: ' + action });
  } catch (err) {
    appendSyncLog_('error', 'webhook', String(err && err.message ? err.message : err), 'error');
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
