import { KindnessReport, ReportStatus, UserRole } from './types';

// Synchronized verbatim with firebase-blueprint.json and firestore.rules
export const PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  DATE: /^\d{4}-\d{2}-\d{2}$/,
  HTTPS_URL: /^https:\/\/.*/,
};

export const LIMITS = {
  ID_MAX: 128,
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 100,
  STORY_SUBMIT_MIN: 10,
  STORY_MAX: 1500,
  ACTION_SUMMARY_MAX: 160,
  PHOTO_URL_MAX: 500,
  TEACHER_NOTE_MIN_REVISION: 5,
  TEACHER_NOTE_MAX: 600,
  PARENT_NOTE_MAX: 400,
  THEME_NAME_MIN: 2,
  THEME_NAME_MAX: 80,
  THEME_DESC_MIN: 5,
  THEME_DESC_MAX: 400,
  EXAMPLE_ACTIONS_MAX: 6,
  CLASS_NAME_MAX: 40,
  ACADEMIC_YEAR_MAX: 20,
  REWARD_NAME_MAX: 80,
  REWARD_DESC_MAX: 240,
  SCHOOL_NAME_MAX: 100,
  NPSN_MAX: 20,
  ADDRESS_MAX: 200,
  CITY_MAX: 80,
  PROVINCE_MAX: 80,
  POSTAL_MAX: 12,
  PHONE_MAX: 30,
  EMAIL_MAX: 160,
  WEBSITE_MAX: 200,
  NIP_MAX: 40,
  MOTTO_MAX: 200,
  SPECIAL_NOTE_MAX: 200,
  NISN_MAX: 20,
  BIRTH_PLACE_DATE_MAX: 80,
};

export function emailToInviteId(email: string): string {
  return (
    'inv_' +
    email
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .slice(0, 120)
  );
}

export const AUTH_EMAIL_DOMAIN = 'turitukan.sch.id';

export const ROLE_PREFIXES: Record<UserRole, string> = {
  guru: 'gr_',
  orang_tua: 'ot_',
  siswa: 'sw_',
  admin: 'adm_',
};

export const DEFAULT_PASSWORDS: Record<UserRole, string> = {
  guru: 'gr_123',
  orang_tua: 'ot_123',
  siswa: 'sw_123',
  admin: 'adm_123',
};

const INDONESIAN_HONORIFICS = new Set([
  'ibu',
  'bu',
  'bapak',
  'pak',
  'bp',
  'drs',
  'dra',
  'h',
  'hj',
  'ust',
  'ustadz',
  'ustadzah',
  'sdr',
]);

export function generateUsername(fullName: string, role: UserRole): string {
  const prefix = ROLE_PREFIXES[role] || 'sw_';
  const parts = fullName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = parts.find((p) => !INDONESIAN_HONORIFICS.has(p)) || parts[0] || 'user';
  return `${prefix}${meaningful}`.slice(0, 50);
}

export function normalizeUsername(raw: string, role?: UserRole): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (!cleaned) return '';
  if (/^(gr|ot|sw|adm)_/.test(cleaned)) return cleaned.slice(0, 50);
  if (role) return `${ROLE_PREFIXES[role]}${cleaned}`.slice(0, 50);
  return cleaned.slice(0, 50);
}

export function isValidUsername(username: string): boolean {
  return /^(gr|ot|sw|adm)_[a-z0-9_]{1,45}$/.test(username.trim().toLowerCase());
}

export function usernameToEmail(username: string): string {
  const clean = username.trim().toLowerCase();
  return `${clean}@${AUTH_EMAIL_DOMAIN}`;
}

export function isSyntheticSchoolEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${AUTH_EMAIL_DOMAIN}`);
}

export function emailToUsername(email: string | null | undefined): string {
  if (!isSyntheticSchoolEmail(email)) return '';
  return (email || '').trim().toLowerCase().replace(`@${AUTH_EMAIL_DOMAIN}`, '');
}

export function inferRoleFromUsername(username: string): UserRole | null {
  const clean = username.trim().toLowerCase();
  if (clean.startsWith('gr_')) return 'guru';
  if (clean.startsWith('ot_')) return 'orang_tua';
  if (clean.startsWith('sw_')) return 'siswa';
  if (clean.startsWith('adm_')) return 'admin';
  return null;
}

export function calculateSchoolCompleteness(settings: {
  schoolName?: string;
  npsn?: string;
  schoolLevel?: string;
  address?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  schoolPhone?: string;
  schoolEmail?: string;
  principalName?: string;
  principalNip?: string;
  coordinatorName?: string;
}): { filled: number; total: number; percent: number; missing: string[] } {
  const fields: Array<[string, string | undefined]> = [
    ['Nama Sekolah', settings.schoolName],
    ['NPSN', settings.npsn],
    ['Status/Jenjang', settings.schoolLevel],
    ['Alamat', settings.address],
    ['Kota/Kabupaten', settings.city],
    ['Provinsi', settings.province],
    ['Kode Pos', settings.postalCode],
    ['Telepon', settings.schoolPhone],
    ['Email Sekolah', settings.schoolEmail],
    ['Kepala Sekolah', settings.principalName],
    ['NIP Kepala Sekolah', settings.principalNip],
    ['Koordinator Program', settings.coordinatorName],
  ];
  const missing = fields.filter(([, val]) => !val || !val.trim()).map(([label]) => label);
  const total = fields.length;
  const filled = total - missing.length;
  return { filled, total, percent: Math.round((filled / total) * 100), missing };
}

export const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  siswa: 'Siswa',
  guru: 'Guru',
  orang_tua: 'Orang Tua',
  admin: 'Admin Sekolah',
};

export const STATUS_LABELS: Record<ReportStatus, string> = {
  draft: 'Draf',
  submitted: 'Menunggu Verifikasi',
  revision: 'Perlu Perbaikan',
  approved: 'Disetujui',
};

export const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const INDONESIAN_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateOffsetStr(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns 1..6 (Senin..Sabtu). On Minggu (0), falls back to 1 (Senin) or returns 7.
 */
export function getWeekdayNumber(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  const day = date.getDay(); // 0=Min, 1=Sen .. 6=Sab
  return day === 0 ? 7 : day;
}

export function formatIndonesianDate(dateStr: string, includeDay = true): string {
  if (!PATTERNS.DATE.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const monthName = INDONESIAN_MONTHS[m - 1] || '';
  if (!includeDay) return `${d} ${monthName} ${y}`;
  const dayName = INDONESIAN_DAYS[date.getDay()] || '';
  return `${dayName}, ${d} ${monthName} ${y}`;
}

export function formatShortDate(dateStr: string): string {
  if (!PATTERNS.DATE.test(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-').map(Number);
  const monthName = (INDONESIAN_MONTHS[m - 1] || '').slice(0, 3);
  return `${d} ${monthName}`;
}

export function makeReportId(studentUid: string, activityDate: string): string {
  return `${studentUid}_${activityDate}`;
}

export function sanitizeIdSegment(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
}

export function getTreeStage(approvedCount: number): {
  stage: number;
  title: string;
  description: string;
  nextMilestone: number | null;
  nextTitle: string | null;
} {
  if (approvedCount === 0) {
    return {
      stage: 0,
      title: 'Bibit Kebaikan',
      description: 'Setiap kebaikan kecil akan menumbuhkan daun pertamamu.',
      nextMilestone: 1,
      nextTitle: 'Tunas Muda',
    };
  }
  if (approvedCount <= 4) {
    return {
      stage: 1,
      title: 'Tunas Muda',
      description: 'Langkah awal yang indah! Terus sirami pohonmu dengan kebaikan.',
      nextMilestone: 5,
      nextTitle: 'Pohon Rimbun',
    };
  }
  if (approvedCount <= 9) {
    return {
      stage: 2,
      title: 'Pohon Rimbun',
      description: 'Daun kebaikanmu makin rimbun dan menyejukkan sekitar.',
      nextMilestone: 10,
      nextTitle: 'Pohon Berbunga',
    };
  }
  if (approvedCount <= 14) {
    return {
      stage: 3,
      title: 'Pohon Berbunga',
      description: 'Kebaikanmu mulai mekar menjadi bunga yang menginspirasi.',
      nextMilestone: 15,
      nextTitle: 'Pohon Berbuah',
    };
  }
  return {
    stage: 4,
    title: 'Pohon Berbuah',
    description: 'Luar biasa! Kebiasaan baikmu sudah berbuah manis setiap hari.',
    nextMilestone: null,
    nextTitle: null,
  };
}

export function validateReportInput(params: {
  story: string;
  actionSummary: string;
  photoUrl: string;
  isSubmitting: boolean;
}): string | null {
  const storyTrimmed = params.story.trim();
  const urlTrimmed = params.photoUrl.trim();

  if (params.isSubmitting && storyTrimmed.length < LIMITS.STORY_SUBMIT_MIN) {
    return 'Ceritakan sedikit kebaikan yang sudah kamu lakukan, ya. (Minimal 10 karakter)';
  }
  if (storyTrimmed.length > LIMITS.STORY_MAX) {
    return `Cerita terlalu panjang. Maksimal ${LIMITS.STORY_MAX} karakter.`;
  }
  if (params.actionSummary.trim().length > LIMITS.ACTION_SUMMARY_MAX) {
    return `Ringkasan kegiatan maksimal ${LIMITS.ACTION_SUMMARY_MAX} karakter.`;
  }
  if (urlTrimmed !== '') {
    if (urlTrimmed.length > LIMITS.PHOTO_URL_MAX) {
      return `Tautan foto maksimal ${LIMITS.PHOTO_URL_MAX} karakter.`;
    }
    if (!PATTERNS.HTTPS_URL.test(urlTrimmed)) {
      return 'Tautan foto harus diawali dengan https://';
    }
  }
  return null;
}

export function exportReportsToCsv(reports: KindnessReport[], filenamePrefix: string): void {
  const headers = [
    'Tanggal',
    'Nama Siswa',
    'Kelas',
    'Tema Kebaikan',
    'Ringkasan Kegiatan',
    'Cerita Kebaikan',
    'Status',
    'Catatan Guru',
    'Verifikator',
    'Konfirmasi Orang Tua',
    'Catatan Orang Tua',
  ];

  const escapeCsv = (val: string) => {
    const clean = (val || '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
    return `"${clean}"`;
  };

  const rows = reports.map((r) => [
    r.activityDate,
    r.studentName,
    r.className,
    r.themeName,
    r.actionSummary,
    r.story,
    STATUS_LABELS[r.status] || r.status,
    r.latestTeacherNote || '',
    r.verifiedByName || '',
    r.parentConfirmed ? 'Terkonfirmasi' : 'Belum dikonfirmasi',
    r.parentNote || '',
  ]);

  // UTF-8 BOM ensures Excel opens Indonesian text cleanly
  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filenamePrefix}_${getTodayDateStr()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const DEFAULT_THEMES_LAMPIRAN_A = [
  {
    id: 'theme_senin_peduli',
    themeName: 'Aku Peduli Teman',
    weekday: 1,
    weekdayLabel: 'Senin',
    description:
      'Hari ini, bantulah teman yang mengalami kesulitan belajar atau pinjamkan alat tulismu dengan ramah.',
    exampleActions: [
      'Menjelaskan tugas kepada teman',
      'Meminjamkan pensil atau penghapus',
      'Menemani teman yang sedang sendiri',
    ],
    illustrationKey: 'friends' as const,
    status: 'active' as const,
  },
  {
    id: 'theme_selasa_hormat',
    themeName: 'Aku Hormat kepada Guru',
    weekday: 2,
    weekdayLabel: 'Selasa',
    description:
      'Tunjukkan rasa hormat dengan mengucapkan salam, menyapa hangat, dan berbicara sopan kepada guru.',
    exampleActions: [
      'Mengucapkan salam saat bertemu guru',
      'Mendengarkan penjelasan dengan baik',
      'Berbicara santun dan mengucapkan terima kasih',
    ],
    illustrationKey: 'teacher' as const,
    status: 'active' as const,
  },
  {
    id: 'theme_rabu_lingkungan',
    themeName: 'Aku Cinta Lingkungan',
    weekday: 3,
    weekdayLabel: 'Rabu',
    description:
      'Rawat bumi kita mulai dari sekolah dengan menjaga kebersihan dan menyiram tanaman di sekitar kelas.',
    exampleActions: [
      'Memungut sampah dan membuang pada tempatnya',
      'Menyiram tanaman sekolah',
      'Mematikan keran air dan lampu setelah digunakan',
    ],
    illustrationKey: 'nature' as const,
    status: 'active' as const,
  },
  {
    id: 'theme_kamis_menolong',
    themeName: 'Aku Suka Menolong',
    weekday: 4,
    weekdayLabel: 'Kamis',
    description:
      'Bantu teman atau guru merapikan kelas, membawa perlengkapan, dan bekerja sama saat piket.',
    exampleActions: [
      'Membantu merapikan meja dan kursi kelas',
      'Membantu membawakan buku atau perlengkapan',
      'Menjalankan piket kelas bersama',
    ],
    illustrationKey: 'help' as const,
    status: 'active' as const,
  },
  {
    id: 'theme_jumat_berbagi',
    themeName: 'Aku Senang Berbagi',
    weekday: 5,
    weekdayLabel: 'Jumat',
    description:
      'Berbagi kebahagiaan dengan teman melalui makanan, ilmu, atau perhatian tulus kepada yang membutuhkan.',
    exampleActions: [
      'Berbagi bekal dengan teman',
      'Meminjamkan buku bacaan',
      'Menyisihkan sedikit uang jajan untuk kebaikan',
    ],
    illustrationKey: 'share' as const,
    status: 'active' as const,
  },
  {
    id: 'theme_sabtu_keluarga',
    themeName: 'Aku Sayang Keluarga',
    weekday: 6,
    weekdayLabel: 'Sabtu',
    description:
      'Bantu orang tua di rumah, rapikan tempat tidur, dan ucapkan terima kasih kepada anggota keluarga.',
    exampleActions: [
      'Merapikan tempat tidur sendiri',
      'Membantu membersihkan rumah atau meja makan',
      'Menyapa dan mendoakan orang tua',
    ],
    illustrationKey: 'family' as const,
    status: 'conditional' as const,
  },
];

export const DEFAULT_REWARDS = [
  {
    id: 'reward_tunas',
    rewardName: 'Tunas Kebaikan',
    description: 'Berhasil menyelesaikan laporan kebaikan pertama yang disetujui guru.',
    criteriaLeaves: 1,
    iconKey: 'sprout' as const,
    active: true,
  },
  {
    id: 'reward_daun',
    rewardName: 'Sahabat Konsisten',
    description: 'Berhasil mengumpulkan 3 daun kebaikan dari kegiatan harian.',
    criteriaLeaves: 3,
    iconKey: 'leaf' as const,
    active: true,
  },
  {
    id: 'reward_bunga',
    rewardName: 'Pohon Berbunga',
    description: 'Berhasil mengumpulkan 5 daun kebaikan dan terus menebar semangat positif.',
    criteriaLeaves: 5,
    iconKey: 'flower' as const,
    active: true,
  },
  {
    id: 'reward_penebar',
    rewardName: 'Penebar Kebaikan',
    description: 'Berhasil mengumpulkan 10 daun kebaikan yang menginspirasi lingkungan.',
    criteriaLeaves: 10,
    iconKey: 'award' as const,
    active: true,
  },
];
