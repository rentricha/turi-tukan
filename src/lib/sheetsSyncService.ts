import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  IllustrationKey,
  NotificationType,
  ReportStatus,
  RewardIconKey,
  SheetsSyncConfig,
  SyncCounts,
  ThemeStatus,
  UserRole,
} from './types';
import { emailToInviteId, isValidUsername, usernameToEmail } from './validation';

export interface SyncSnapshotPayload {
  schoolSettings?: Record<string, unknown>;
  classes?: Record<string, unknown>[];
  themes?: Record<string, unknown>[];
  rewards?: Record<string, unknown>[];
  users?: Record<string, unknown>[];
  reports?: Record<string, unknown>[];
  studentRewards?: Record<string, unknown>[];
  notifications?: Record<string, unknown>[];
}

export interface WebhookResponse {
  ok: boolean;
  action?: string;
  spreadsheetName?: string;
  serverTime?: string;
  counts?: SyncCounts;
  stats?: Record<string, { inserted?: number; updated?: number; skipped?: number }>;
  snapshot?: SyncSnapshotPayload | null;
  error?: string;
}

export interface SyncResultSummary {
  spreadsheetName: string;
  direction: 'push' | 'pull' | 'merge';
  summary: string;
  counts?: SyncCounts;
  warnings: string[];
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/.+$/;
const VALID_ILLUSTRATIONS: IllustrationKey[] = [
  'friends',
  'teacher',
  'nature',
  'help',
  'share',
  'family',
];
const VALID_THEME_STATUSES: ThemeStatus[] = ['active', 'conditional', 'archived'];
const VALID_REPORT_STATUSES: ReportStatus[] = ['draft', 'submitted', 'revision', 'approved'];
const VALID_REWARD_ICONS: RewardIconKey[] = ['sprout', 'leaf', 'flower', 'sun', 'heart', 'award'];
const VALID_ROLES: UserRole[] = ['siswa', 'guru', 'orang_tua', 'admin'];
const VALID_NOTIF_TYPES: NotificationType[] = ['info', 'approved', 'revision', 'reminder', 'parent'];

function normalizeImportedRole(
  rawRole: unknown,
  username: unknown,
  uid: string,
  fallbackRole?: UserRole
): UserRole {
  const r = String(rawRole ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const un = String(username ?? '').trim().toLowerCase();
  const id = String(uid || '').trim().toLowerCase();

  if (['orang_tua', 'orangtua', 'ortu', 'wali', 'wali_murid', 'parent', 'orang_tua_wali'].includes(r)) {
    return 'orang_tua';
  }
  if (['admin', 'administrator', 'adm', 'operator', 'admin_sekolah'].includes(r)) {
    return 'admin';
  }
  if (['guru', 'teacher', 'wali_kelas', 'pendidik'].includes(r)) {
    return 'guru';
  }

  if (!r || ['siswa', 'student', 'murid', 'peserta_didik'].includes(r)) {
    if (un.startsWith('ot_') || /^(demo_)?(orang_?tua|ortu)_/.test(id)) return 'orang_tua';
    if (un.startsWith('gr_') || /^(demo_)?guru_/.test(id)) return 'guru';
    if (un.startsWith('adm_') || /^(demo_)?adm(in)?_/.test(id)) return 'admin';
    if (r) return 'siswa';
  }

  if (VALID_ROLES.includes(r as UserRole)) return r as UserRole;
  return fallbackRole && VALID_ROLES.includes(fallbackRole) ? fallbackRole : 'siswa';
}

export function isValidAppsScriptWebAppUrl(url: string): boolean {
  const clean = url.trim();
  if (!clean) return true;
  return clean.length <= 500 && VALID_APPS_SCRIPT_URL_RE.test(clean);
}

function toSafeHttpsUrl(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (s.startsWith('https://') && s.length <= 500) return s;
  return '';
}

function clampStr(val: unknown, maxLen: number): string {
  const s = String(val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function toSafeDateStr(val: unknown, fallback = '2026-07-13'): string {
  const s = String(val ?? '').trim();
  return VALID_DATE_RE.test(s) ? s : fallback;
}

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) {
    try {
      return val.toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function parseTimeMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  const s = String(val).trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  const parsed = new Date(s).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function toFirestoreTimestampOrNull(val: unknown): Timestamp | null {
  const ms = parseTimeMs(val);
  if (!ms) return null;
  try {
    return Timestamp.fromMillis(ms);
  } catch {
    return null;
  }
}

function isValidId(id: string): boolean {
  return VALID_ID_RE.test(id);
}

function normalizeStringArray(val: unknown, maxLen: number): string[] {
  let raw: unknown[] = [];
  if (Array.isArray(val)) {
    raw = val;
  } else if (typeof val === 'string') {
    const cleaned = val.trim().replace(/^'+/, '');
    if (!cleaned) return [];
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
      try {
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed)) raw = parsed;
      } catch {
        // Fallback to delimiter split
      }
    }
    if (raw.length === 0) {
      raw = cleaned.split(/[,;|\r\n]+/);
    }
  } else {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const s = String(item ?? '').trim().replace(/^['"]+|['"]+$/g, '');
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

function normalizeNameKey(name: string): string {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolveIncomingParentChildLinks(users: Array<Record<string, unknown>>) {
  const studentsByUid = new Map<string, Record<string, unknown>>();
  const studentsByUn = new Map<string, Record<string, unknown>>();
  const parentsByUid = new Map<string, Record<string, unknown>>();
  const parentsByUn = new Map<string, Record<string, unknown>>();
  const parentsByName = new Map<string, Array<Record<string, unknown>>>();

  for (const u of users) {
    const uid = String(u.uid || u.id || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    const role = normalizeImportedRole(u.role, un, uid);
    if (role === 'siswa') {
      if (uid) studentsByUid.set(uid, u);
      if (un) studentsByUn.set(un, u);
    } else if (role === 'orang_tua') {
      if (uid) parentsByUid.set(uid, u);
      if (un) parentsByUn.set(un, u);
      const nk = normalizeNameKey(String(u.fullName || ''));
      if (nk) {
        const list = parentsByName.get(nk) || [];
        if (!list.some((p) => String(p.uid || p.id || '').trim() === uid && uid)) {
          list.push(u);
        }
        parentsByName.set(nk, list);
      }
    }
  }

  const parentKids = new Map<string, string[]>();
  const studentParent = new Map<string, { uid: string; name: string }>();

  const addLink = (parentUid: string, studentUid: string) => {
    if (!parentUid || !studentUid) return;
    const kids = parentKids.get(parentUid) || [];
    if (!kids.includes(studentUid)) kids.push(studentUid);
    parentKids.set(parentUid, kids);
    const pObj = parentsByUid.get(parentUid);
    if (pObj && !studentParent.has(studentUid)) {
      studentParent.set(studentUid, {
        uid: parentUid,
        name: String(pObj.fullName || '').trim(),
      });
    }
  };

  for (const u of users) {
    const uid = String(u.uid || u.id || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    const role = normalizeImportedRole(u.role, un, uid);
    if (role !== 'siswa' || !uid) continue;
    const rawRef = String(u.parentUid || '').trim();
    const refLower = rawRef.toLowerCase();
    let matched = rawRef ? parentsByUid.get(rawRef) || parentsByUn.get(refLower) || null : null;
    if (!matched) {
      const pNameKey = normalizeNameKey(String(u.parentName || ''));
      const candidates = pNameKey ? parentsByName.get(pNameKey) || [] : [];
      if (candidates.length === 1) {
        const c = candidates[0];
        const cUid = String(c.uid || c.id || '').trim();
        const cUn = String(c.username || '').trim().toLowerCase();
        if (!rawRef || rawRef === cUid || refLower === cUn) {
          matched = c;
        }
      }
    }
    if (matched) {
      addLink(String(matched.uid || matched.id || '').trim(), uid);
    }
  }

  for (const u of users) {
    const uid = String(u.uid || u.id || '').trim();
    const un = String(u.username || '').trim().toLowerCase();
    const role = normalizeImportedRole(u.role, un, uid);
    if (role !== 'orang_tua' || !uid) continue;
    const tokens = normalizeStringArray(u.linkedStudentIds, 20);
    for (const tok of tokens) {
      const sObj = studentsByUid.get(tok) || studentsByUn.get(tok.toLowerCase()) || null;
      if (sObj) {
        addLink(uid, String(sObj.uid || sObj.id || '').trim());
      }
    }
  }

  return { parentKids, studentParent };
}

interface WriteOpEntry {
  label: string;
  apply: (batch: ReturnType<typeof writeBatch>) => void;
  fallbackSingle: () => Promise<void>;
}

async function commitBatchedWrites(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  const CHUNK_SIZE = 320;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    slice.forEach((fn) => fn(batch));
    await batch.commit();
  }
}

async function commitIsolatedOps(
  sectionLabel: string,
  entries: WriteOpEntry[],
  warnings: string[]
): Promise<{ succeeded: number; failed: number }> {
  if (entries.length === 0) return { succeeded: 0, failed: 0 };
  const CHUNK_SIZE = 200;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const slice = entries.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      slice.forEach((e) => e.apply(batch));
      await batch.commit();
      succeeded += slice.length;
    } catch {
      // Fallback per dokumen agar satu dokumen bermasalah tidak memblokir seluruh kelas/user
      for (const entry of slice) {
        try {
          await entry.fallbackSingle();
          succeeded++;
        } catch (docErr) {
          failed++;
          const msg = docErr instanceof Error ? docErr.message : String(docErr);
          warnings.push(`${sectionLabel} "${entry.label}" gagal disimpan: ${msg}`);
        }
      }
    }
  }
  return { succeeded, failed };
}

function isTimestampLike(val: unknown): boolean {
  if (!val) return false;
  if (val instanceof Timestamp) return true;
  return typeof val === 'object' && val !== null && 'toMillis' in val;
}

// ============================================================================
// CONFIG STORAGE (Admin-only collection: /integrations/sheets_sync)
// ============================================================================

export async function fetchSheetsSyncConfig(): Promise<SheetsSyncConfig | null> {
  const snap = await getDoc(doc(db, 'integrations', 'sheets_sync'));
  if (!snap.exists()) return null;
  return snap.data() as SheetsSyncConfig;
}

export async function saveSheetsSyncConfig(
  adminUid: string,
  partial: Partial<Omit<SheetsSyncConfig, 'updatedAt' | 'updatedBy'>>
): Promise<SheetsSyncConfig> {
  const existing = await fetchSheetsSyncConfig();
  const webAppUrl = (partial.webAppUrl ?? existing?.webAppUrl ?? '').trim();
  if (!isValidAppsScriptWebAppUrl(webAppUrl)) {
    throw new Error(
      'URL Web App harus kosong atau diawali https://script.google.com/macros/s/'
    );
  }

  const syncSecret = clampStr(partial.syncSecret ?? existing?.syncSecret ?? '', 160);
  const autoSync = Boolean(partial.autoSync ?? existing?.autoSync ?? false);
  const payload: Record<string, unknown> = {
    webAppUrl,
    syncSecret,
    autoSync,
    updatedAt: serverTimestamp(),
    updatedBy: adminUid,
  };

  const spreadsheetName = clampStr(
    partial.spreadsheetName ?? existing?.spreadsheetName ?? '',
    160
  );
  if (spreadsheetName) payload.spreadsheetName = spreadsheetName;

  const lastDirection = partial.lastDirection ?? existing?.lastDirection;
  if (lastDirection) payload.lastDirection = lastDirection;

  const lastSummary = clampStr(partial.lastSummary ?? existing?.lastSummary ?? '', 400);
  if (lastSummary) payload.lastSummary = lastSummary;

  if (partial.lastSyncAt !== undefined) {
    payload.lastSyncAt = partial.lastSyncAt;
  } else if (existing?.lastSyncAt) {
    payload.lastSyncAt = existing.lastSyncAt;
  }

  await setDoc(doc(db, 'integrations', 'sheets_sync'), payload);
  return (await fetchSheetsSyncConfig()) as SheetsSyncConfig;
}

// ============================================================================
// WEBHOOK CLIENT (Uses text/plain to bypass CORS OPTIONS preflight on Apps Script)
// ============================================================================

export async function callSheetsWebhook(
  webAppUrl: string,
  syncSecret: string,
  body: Record<string, unknown>
): Promise<WebhookResponse> {
  const cleanUrl = webAppUrl.trim();
  const cleanSecret = syncSecret.trim();

  if (!cleanUrl || !isValidAppsScriptWebAppUrl(cleanUrl)) {
    throw new Error(
      'URL Web App Apps Script tidak valid. Pastikan diawali https://script.google.com/macros/s/ dan berakhiran /exec.'
    );
  }
  if (!cleanSecret) {
    throw new Error('Token sinkronisasi wajib diisi.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);

  let resp: Response;
  try {
    resp = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        ...body,
        secret: cleanSecret,
      }),
      redirect: 'follow',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Koneksi ke Google Apps Script melebihi batas waktu (45 detik). Coba lagi.');
    }
    throw new Error(
      'Gagal menghubungi Google Apps Script. Pastikan deployment disetel ke "Siapa saja (Anyone)" dan URL berakhiran /exec.'
    );
  } finally {
    window.clearTimeout(timer);
  }

  const text = await resp.text();
  let parsed: WebhookResponse;
  try {
    parsed = JSON.parse(text) as WebhookResponse;
  } catch {
    throw new Error(
      'Respons dari Apps Script bukan JSON valid. Pastikan Anda sudah Deploy versi baru dari Code.gs dengan fungsi doPost().'
    );
  }

  if (!parsed || parsed.ok !== true) {
    throw new Error(parsed?.error || 'Permintaan sinkronisasi ditolak oleh Google Sheets.');
  }
  return parsed;
}

// ============================================================================
// BUILD FIRESTORE SNAPSHOT (camelCase matching Code.gs)
// ============================================================================

export async function buildFirestoreSnapshot(): Promise<{
  snapshot: SyncSnapshotPayload;
  counts: SyncCounts;
}> {
  const [
    settingsSnap,
    classesSnap,
    themesSnap,
    rewardsSnap,
    usersSnap,
    reportsSnap,
    studentRewardsSnap,
    notificationsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'school_settings', 'main')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'kindness_themes')),
    getDocs(collection(db, 'rewards')),
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'kindness_reports')),
    getDocs(collection(db, 'student_rewards')),
    getDocs(collection(db, 'notifications')),
  ]);

  let schoolSettings: Record<string, unknown> | undefined;
  if (settingsSnap.exists()) {
    const s = settingsSnap.data();
    schoolSettings = {
      schoolName: s.schoolName || 'SDN Harapan Nusantara',
      npsn: s.npsn || '',
      schoolLevel: s.schoolLevel || 'SD Negeri',
      address: s.address || '',
      city: s.city || '',
      province: s.province || '',
      postalCode: s.postalCode || '',
      schoolPhone: s.schoolPhone || '',
      schoolEmail: s.schoolEmail || '',
      website: s.website || '',
      principalName: s.principalName || '',
      principalNip: s.principalNip || '',
      coordinatorName: s.coordinatorName || '',
      motto: s.motto || '',
      logoUrl: s.logoUrl || '',
      academicYear: s.academicYear || '2026/2027',
      semester: s.semester === 'Genap' ? 'Genap' : 'Ganjil',
      periodStart: s.periodStart || '2026-07-13',
      periodEnd: s.periodEnd || '2026-12-23',
      saturdayActive: Boolean(s.saturdayActive),
      specialThemeNote: s.specialThemeNote || '',
      updatedAt: toIsoString(s.updatedAt),
    };
  }

  const classes = classesSnap.docs.map((d) => {
    const c = d.data();
    return {
      id: d.id,
      name: c.name || '',
      gradeLevel: Number(c.gradeLevel || 4),
      academicYear: c.academicYear || '2026/2027',
      teacherUid: c.teacherUid || '',
      teacherName: c.teacherName || '',
      isActive: c.isActive !== false,
      createdAt: toIsoString(c.createdAt),
      updatedAt: toIsoString(c.updatedAt),
    };
  });

  const themes = themesSnap.docs.map((d) => {
    const t = d.data();
    return {
      id: d.id,
      themeName: t.themeName || '',
      weekday: Number(t.weekday || 1),
      weekdayLabel: t.weekdayLabel || 'Senin',
      description: t.description || '',
      exampleActions: Array.isArray(t.exampleActions) ? t.exampleActions : [],
      illustrationKey: t.illustrationKey || 'friends',
      status: t.status || 'active',
      createdAt: toIsoString(t.createdAt),
      updatedAt: toIsoString(t.updatedAt),
    };
  });

  const rewards = rewardsSnap.docs.map((d) => {
    const r = d.data();
    return {
      id: d.id,
      rewardName: r.rewardName || '',
      description: r.description || '',
      criteriaLeaves: Number(r.criteriaLeaves || 1),
      iconKey: r.iconKey || 'sprout',
      active: r.active !== false,
      createdAt: toIsoString(r.createdAt),
      updatedAt: toIsoString(r.updatedAt),
    };
  });

  // Read private contacts (email/phone) in small batches for admin export
  const userDocs = usersSnap.docs;
  const contactMap: Record<string, { email?: string; phone?: string }> = {};
  const CONTACT_BATCH = 20;
  for (let i = 0; i < userDocs.length; i += CONTACT_BATCH) {
    const chunk = userDocs.slice(i, i + CONTACT_BATCH);
    await Promise.all(
      chunk.map(async (uDoc) => {
        try {
          const cSnap = await getDoc(doc(db, 'users', uDoc.id, 'private', 'contact'));
          if (cSnap.exists()) {
            const cd = cSnap.data();
            contactMap[uDoc.id] = {
              email: cd.email || '',
              phone: cd.phone || '',
            };
          }
        } catch {
          // Ignore missing private contact doc
        }
      })
    );
  }

  // Deduplicate superseded pre-registered profile docs that were claimed by a live login account
  const claimedOrigUids = new Set<string>();
  for (const d of userDocs) {
    const linked = String(d.data().linkedProfileUid || '').trim();
    if (linked && linked !== d.id) claimedOrigUids.add(linked);
  }
  const seenRoleUsername = new Set<string>();
  const sortedUserDocs = [...userDocs].sort((a, b) => {
    const la = a.data().linkedProfileUid ? 1 : 0;
    const lb = b.data().linkedProfileUid ? 1 : 0;
    if (la !== lb) return lb - la;
    return parseTimeMs(b.data().updatedAt) - parseTimeMs(a.data().updatedAt);
  });
  const canonicalUserDocs = sortedUserDocs.filter((d) => {
    if (claimedOrigUids.has(d.id)) return false;
    const u = d.data();
    const un = String(u.username || '').trim().toLowerCase();
    if (un) {
      const key = `${u.role || 'siswa'}:${un}`;
      if (seenRoleUsername.has(key)) return false;
      seenRoleUsername.add(key);
    }
    return true;
  });

  const users = canonicalUserDocs.map((d) => {
    const u = d.data();
    const contact = contactMap[d.id] || {};
    return {
      uid: d.id,
      linkedProfileUid: String(u.linkedProfileUid || '').trim(),
      username: u.username || '',
      fullName: u.fullName || '',
      role: u.role || 'siswa',
      classId: u.classId || '',
      className: u.className || '',
      parentUid: u.parentUid || '',
      parentName: u.parentName || '',
      teacherClassIds: Array.isArray(u.teacherClassIds) ? u.teacherClassIds : [],
      linkedStudentIds: Array.isArray(u.linkedStudentIds) ? u.linkedStudentIds : [],
      studentNumber: u.studentNumber || '',
      nisn: u.nisn || '',
      birthPlaceDate: u.birthPlaceDate || '',
      employeeNo: u.employeeNo || '',
      phone: contact.phone || '',
      email: contact.email || '',
      isActive: u.isActive !== false,
      createdAt: toIsoString(u.createdAt),
      updatedAt: toIsoString(u.updatedAt),
    };
  });

  const reports = reportsSnap.docs.map((d) => {
    const r = d.data();
    return {
      id: d.id,
      studentUid: r.studentUid || '',
      studentName: r.studentName || '',
      classId: r.classId || '',
      className: r.className || '',
      themeId: r.themeId || '',
      themeName: r.themeName || '',
      activityDate: r.activityDate || '',
      actionSummary: r.actionSummary || '',
      story: r.story || '',
      photoUrl: r.photoUrl || '',
      status: r.status || 'draft',
      latestTeacherNote: r.latestTeacherNote || '',
      verifiedByUid: r.verifiedByUid || '',
      verifiedByName: r.verifiedByName || '',
      verifiedAt: toIsoString(r.verifiedAt),
      parentConfirmed: Boolean(r.parentConfirmed),
      parentNote: r.parentNote || '',
      createdAt: toIsoString(r.createdAt),
      updatedAt: toIsoString(r.updatedAt),
      submittedAt: toIsoString(r.submittedAt),
    };
  });

  const studentRewards = studentRewardsSnap.docs.map((d) => {
    const sr = d.data();
    return {
      id: d.id,
      studentUid: sr.studentUid || '',
      classId: sr.classId || '',
      rewardId: sr.rewardId || '',
      rewardName: sr.rewardName || '',
      iconKey: sr.iconKey || 'sprout',
      earnedAt: toIsoString(sr.earnedAt),
    };
  });

  const notifications = notificationsSnap.docs.map((d) => {
    const n = d.data();
    return {
      id: d.id,
      userId: n.userId || '',
      title: n.title || '',
      message: n.message || '',
      type: n.type || 'info',
      isRead: Boolean(n.isRead),
      relatedReportId: n.relatedReportId || '',
      createdAt: toIsoString(n.createdAt),
    };
  });

  const snapshot: SyncSnapshotPayload = {
    schoolSettings,
    classes,
    themes,
    rewards,
    users,
    reports,
    studentRewards,
    notifications,
  };

  return {
    snapshot,
    counts: {
      settings: schoolSettings ? 1 : 0,
      classes: classes.length,
      themes: themes.length,
      rewards: rewards.length,
      users: users.length,
      reports: reports.length,
      studentRewards: studentRewards.length,
      notifications: notifications.length,
    },
  };
}

// ============================================================================
// APPLY SHEETS SNAPSHOT TO FIRESTORE (Strictly obeying firestore.rules)
// ============================================================================

export async function applySheetsSnapshotToFirestore(
  snapshot: SyncSnapshotPayload,
  adminUid: string,
  mode: 'merge' | 'overwrite' = 'merge'
): Promise<{
  summary: string;
  warnings: string[];
}> {
  const warnings: string[] = [];

  const [
    settingsSnap,
    classesSnap,
    themesSnap,
    rewardsSnap,
    usersSnap,
    reportsSnap,
    studentRewardsSnap,
    notificationsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'school_settings', 'main')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'kindness_themes')),
    getDocs(collection(db, 'rewards')),
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'kindness_reports')),
    getDocs(collection(db, 'student_rewards')),
    getDocs(collection(db, 'notifications')),
  ]);

  const existingClasses = new Map(classesSnap.docs.map((d) => [d.id, d.data()]));
  const existingThemes = new Map(themesSnap.docs.map((d) => [d.id, d.data()]));
  const existingRewards = new Map(rewardsSnap.docs.map((d) => [d.id, d.data()]));
  const existingUsers = new Map(usersSnap.docs.map((d) => [d.id, d.data()]));
  const existingReports = new Map(reportsSnap.docs.map((d) => [d.id, d.data()]));
  const existingStudentRewards = new Set(studentRewardsSnap.docs.map((d) => d.id));
  const existingNotifications = new Map(notificationsSnap.docs.map((d) => [d.id, d.data()]));

  const knownThemeIds = new Set(existingThemes.keys());
  const knownRewardIds = new Set(existingRewards.keys());

  const settingsOps: WriteOpEntry[] = [];
  const classOps: WriteOpEntry[] = [];
  const themeOps: WriteOpEntry[] = [];
  const rewardOps: WriteOpEntry[] = [];
  const userOps: WriteOpEntry[] = [];
  const contactOps: WriteOpEntry[] = [];
  const inviteOps: WriteOpEntry[] = [];
  const reportOps: WriteOpEntry[] = [];
  const studentRewardOps: WriteOpEntry[] = [];
  const notificationOps: WriteOpEntry[] = [];

  // 1. School settings
  if (snapshot.schoolSettings && typeof snapshot.schoolSettings === 'object') {
    const inc = snapshot.schoolSettings;
    const ex = settingsSnap.exists() ? settingsSnap.data() : null;
    const curMs = ex ? parseTimeMs(ex.updatedAt) : 0;
    const incMs = parseTimeMs(inc.updatedAt);

    if (mode === 'overwrite' || !ex || !curMs || !incMs || incMs >= curMs) {
      const schoolName = clampStr(inc.schoolName || ex?.schoolName || 'SDN Harapan Nusantara', 100);
      const academicYear = clampStr(inc.academicYear || ex?.academicYear || '2026/2027', 20);
      const payload: Record<string, unknown> = {
        schoolName: schoolName.length >= 2 ? schoolName : 'SDN Harapan Nusantara',
        academicYear: academicYear.length >= 4 ? academicYear : '2026/2027',
        periodStart: toSafeDateStr(inc.periodStart ?? ex?.periodStart, '2026-07-13'),
        periodEnd: toSafeDateStr(inc.periodEnd ?? ex?.periodEnd, '2026-12-23'),
        saturdayActive: Boolean(inc.saturdayActive ?? ex?.saturdayActive ?? true),
        npsn: clampStr(inc.npsn ?? ex?.npsn ?? '', 20),
        schoolLevel: clampStr(inc.schoolLevel ?? ex?.schoolLevel ?? 'SD Negeri', 40),
        address: clampStr(inc.address ?? ex?.address ?? '', 200),
        city: clampStr(inc.city ?? ex?.city ?? '', 80),
        province: clampStr(inc.province ?? ex?.province ?? '', 80),
        postalCode: clampStr(inc.postalCode ?? ex?.postalCode ?? '', 12),
        schoolPhone: clampStr(inc.schoolPhone ?? ex?.schoolPhone ?? '', 30),
        schoolEmail: clampStr(inc.schoolEmail ?? ex?.schoolEmail ?? '', 120),
        website: toSafeHttpsUrl(inc.website ?? ex?.website ?? ''),
        principalName: clampStr(inc.principalName ?? ex?.principalName ?? '', 100),
        principalNip: clampStr(inc.principalNip ?? ex?.principalNip ?? '', 40),
        coordinatorName: clampStr(inc.coordinatorName ?? ex?.coordinatorName ?? '', 100),
        motto: clampStr(inc.motto ?? ex?.motto ?? '', 200),
        logoUrl: toSafeHttpsUrl(inc.logoUrl ?? ex?.logoUrl ?? ''),
        semester: (inc.semester ?? ex?.semester) === 'Genap' ? 'Genap' : 'Ganjil',
        specialThemeNote: clampStr(inc.specialThemeNote ?? ex?.specialThemeNote ?? '', 200),
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      };
      if (ex?.hasLocalLogo !== undefined) payload.hasLocalLogo = Boolean(ex.hasLocalLogo);
      if (ex?.seededInitialData !== undefined) payload.seededInitialData = Boolean(ex.seededInitialData);

      const ref = doc(db, 'school_settings', 'main');
      settingsOps.push({
        label: 'main',
        apply: (batch) => batch.set(ref, payload),
        fallbackSingle: () => setDoc(ref, payload),
      });
    }
  }

  // Pre-build remap from Google Sheets user UIDs to existing live claimed Firebase Auth UIDs
  // so pulling/mirroring from Sheets updates live login accounts in place instead of creating duplicates.
  const claimedByTargetUid = new Map<string, { uid: string; data: Record<string, unknown> }>();
  const existingByRoleUn = new Map<string, { uid: string; data: Record<string, unknown> }>();
  for (const [docId, data] of existingUsers.entries()) {
    const linked = String(data.linkedProfileUid || '').trim();
    if (linked && linked !== docId) {
      claimedByTargetUid.set(linked, { uid: docId, data });
    }
    const un = String(data.username || '').trim().toLowerCase();
    const role = String(data.role || 'siswa').trim().toLowerCase();
    if (un) {
      const key = `${role}:${un}`;
      const cur = existingByRoleUn.get(key);
      // Always prefer a claimed live auth doc over an unclaimed initial profile doc
      if (!cur || (Boolean(data.linkedProfileUid) && !Boolean(cur.data.linkedProfileUid))) {
        existingByRoleUn.set(key, { uid: docId, data });
      }
    }
  }
  const sheetUidToTargetUid = new Map<string, string>();
  for (const u of snapshot.users || []) {
    const sheetUid = String(u.uid || u.id || '').trim();
    if (!sheetUid) continue;
    const un = String(u.username || '').trim().toLowerCase();
    const role = normalizeImportedRole(u.role, un, sheetUid);
    const liveMatch =
      claimedByTargetUid.get(sheetUid) ||
      (un ? existingByRoleUn.get(`${role}:${un}`) : undefined);
    if (liveMatch && liveMatch.uid !== adminUid && liveMatch.uid !== sheetUid && Boolean(liveMatch.data.linkedProfileUid)) {
      sheetUidToTargetUid.set(sheetUid, liveMatch.uid);
    } else {
      sheetUidToTargetUid.set(sheetUid, sheetUid);
    }
  }
  const resolveTargetUid = (rawUid: string): string => sheetUidToTargetUid.get(rawUid) || rawUid;

  // 2. Classes
  for (const c of snapshot.classes || []) {
    const id = String(c.id || '').trim();
    if (!isValidId(id)) {
      warnings.push(`Kelas dilewati karena ID tidak valid: ${id || '(kosong)'}`);
      continue;
    }
    const ex = existingClasses.get(id);
    if (mode === 'merge' && ex) {
      const curMs = parseTimeMs(ex.updatedAt);
      const incMs = parseTimeMs(c.updatedAt);
      if (curMs > 0 && incMs > 0 && incMs < curMs) continue;
    }
    if (ex && !isTimestampLike(ex.createdAt)) {
      warnings.push(
        `Kelas "${id}" dilewati karena data lama di Firebase tidak memiliki createdAt valid. Hapus sementara data Firebase lalu tarik ulang.`
      );
      continue;
    }
    const name = clampStr(c.name || ex?.name || '', 40);
    const gradeRaw = Number(c.gradeLevel ?? ex?.gradeLevel ?? 4);
    const gradeLevel = Number.isFinite(gradeRaw) ? Math.min(6, Math.max(1, Math.round(gradeRaw))) : 4;
    const rawYear = clampStr(c.academicYear || ex?.academicYear || '2026/2027', 20);
    const academicYear = rawYear.length >= 4 ? rawYear : '2026/2027';
    if (!name) {
      warnings.push(`Kelas "${id}" dilewati karena nama kelas kosong.`);
      continue;
    }

    const rawTeacherUid = clampStr(c.teacherUid ?? ex?.teacherUid ?? '', 128);
    const payload: Record<string, unknown> = {
      name,
      gradeLevel,
      academicYear,
      teacherUid: rawTeacherUid ? resolveTargetUid(rawTeacherUid) : '',
      teacherName: clampStr(c.teacherName ?? ex?.teacherName ?? '', 100),
      isActive: c.isActive !== false,
      createdAt: ex ? ex.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'classes', id);
    classOps.push({
      label: `${id} (${name})`,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
  }

  // 3. Kindness Themes
  for (const t of snapshot.themes || []) {
    const id = String(t.id || '').trim();
    if (!isValidId(id)) {
      warnings.push(`Tema dilewati karena ID tidak valid: ${id || '(kosong)'}`);
      continue;
    }
    const ex = existingThemes.get(id);
    if (mode === 'merge' && ex) {
      const curMs = parseTimeMs(ex.updatedAt);
      const incMs = parseTimeMs(t.updatedAt);
      if (curMs > 0 && incMs > 0 && incMs < curMs) {
        knownThemeIds.add(id);
        continue;
      }
    }
    if (ex && !isTimestampLike(ex.createdAt)) {
      warnings.push(`Tema "${id}" dilewati karena data lama di Firebase tidak memiliki createdAt valid.`);
      knownThemeIds.add(id);
      continue;
    }
    const themeName = clampStr(t.themeName || ex?.themeName || '', 80);
    const description = clampStr(t.description || ex?.description || '', 400);
    const weekdayRaw = Number(t.weekday ?? ex?.weekday ?? 1);
    const weekday = Number.isFinite(weekdayRaw) ? Math.min(6, Math.max(1, Math.round(weekdayRaw))) : 1;
    const weekdayLabel = clampStr(t.weekdayLabel || ex?.weekdayLabel || 'Senin', 20);
    const illustrationKey = VALID_ILLUSTRATIONS.includes(t.illustrationKey as IllustrationKey)
      ? (t.illustrationKey as IllustrationKey)
      : 'friends';
    const status = VALID_THEME_STATUSES.includes(t.status as ThemeStatus)
      ? (t.status as ThemeStatus)
      : 'active';
    if (themeName.length < 2 || description.length < 5 || weekdayLabel.length < 3) {
      warnings.push(`Tema "${id}" dilewati karena nama/deskripsi kurang lengkap.`);
      continue;
    }
    const payload: Record<string, unknown> = {
      themeName,
      weekday,
      weekdayLabel,
      description,
      exampleActions: normalizeStringArray(t.exampleActions, 6),
      illustrationKey,
      status,
      createdAt: ex ? ex.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'kindness_themes', id);
    themeOps.push({
      label: `${id} (${themeName})`,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
    knownThemeIds.add(id);
  }

  // 4. Rewards
  for (const r of snapshot.rewards || []) {
    const id = String(r.id || '').trim();
    if (!isValidId(id)) {
      warnings.push(`Lencana dilewati karena ID tidak valid: ${id || '(kosong)'}`);
      continue;
    }
    const ex = existingRewards.get(id);
    if (mode === 'merge' && ex) {
      const curMs = parseTimeMs(ex.updatedAt);
      const incMs = parseTimeMs(r.updatedAt);
      if (curMs > 0 && incMs > 0 && incMs < curMs) {
        knownRewardIds.add(id);
        continue;
      }
    }
    if (ex && !isTimestampLike(ex.createdAt)) {
      warnings.push(`Lencana "${id}" dilewati karena data lama di Firebase tidak memiliki createdAt valid.`);
      knownRewardIds.add(id);
      continue;
    }
    const rewardName = clampStr(r.rewardName || ex?.rewardName || '', 80);
    const description = clampStr(r.description || ex?.description || '', 240);
    const leavesRaw = Number(r.criteriaLeaves ?? ex?.criteriaLeaves ?? 1);
    const criteriaLeaves = Number.isFinite(leavesRaw)
      ? Math.min(365, Math.max(1, Math.round(leavesRaw)))
      : 1;
    const iconKey = VALID_REWARD_ICONS.includes(r.iconKey as RewardIconKey)
      ? (r.iconKey as RewardIconKey)
      : 'sprout';
    if (rewardName.length < 2 || description.length < 4) {
      warnings.push(`Lencana "${id}" dilewati karena nama/deskripsi kurang lengkap.`);
      continue;
    }
    const payload: Record<string, unknown> = {
      rewardName,
      description,
      criteriaLeaves,
      iconKey,
      active: r.active !== false,
      createdAt: ex ? ex.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'rewards', id);
    rewardOps.push({
      label: `${id} (${rewardName})`,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
    knownRewardIds.add(id);
  }

  // 5. Users (NEVER put email/phone inside /users/{uid}; route them to /users/{uid}/private/contact)
  const incomingUsers = snapshot.users || [];
  const resolvedLinks = resolveIncomingParentChildLinks(incomingUsers);
  for (const u of incomingUsers) {
    const rawUid = String(u.uid || u.id || '').trim();
    if (!isValidId(rawUid)) {
      warnings.push(`Akun dilewati karena UID tidak valid: ${rawUid || '(kosong)'}`);
      continue;
    }
    const uid = resolveTargetUid(rawUid);
    const ex = existingUsers.get(uid);
    if (mode === 'merge' && ex) {
      const curMs = parseTimeMs(ex.updatedAt);
      const incMs = parseTimeMs(u.updatedAt);
      if (curMs > 0 && incMs > 0 && incMs < curMs) continue;
    }
    if (ex && !isTimestampLike(ex.createdAt)) {
      warnings.push(
        `Akun "${uid}" dilewati karena data lama di Firebase tidak memiliki createdAt valid. Hapus sementara data Firebase lalu tarik ulang.`
      );
      continue;
    }
    if (ex && ex.uid && String(ex.uid) !== uid) {
      warnings.push(`Akun "${uid}" dilewati karena field uid lama (${String(ex.uid)}) tidak cocok.`);
      continue;
    }
    const fullName = clampStr(u.fullName || ex?.fullName || '', 100);
    const username = clampStr(
      String(u.username ?? ex?.username ?? '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\u00A0/g, ' ')
        .trim()
        .replace(/^'+/, '')
        .trim()
        .toLowerCase(),
      50
    );
    const role = normalizeImportedRole(u.role, username, rawUid, ex?.role as UserRole | undefined);
    if (fullName.length < 2) {
      warnings.push(`Akun "${uid}" dilewati karena nama terlalu pendek.`);
      continue;
    }

    const email = clampStr(String(u.email ?? '').toLowerCase(), 160);
    const phone = clampStr(u.phone ?? '', 30);
    const classId = clampStr(u.classId ?? ex?.classId ?? '', 128);
    const className = clampStr(u.className ?? ex?.className ?? '', 40);
    const resolvedParentForStudent = resolvedLinks.studentParent.get(rawUid);
    const rawParentUid = clampStr(resolvedParentForStudent?.uid || u.parentUid || ex?.parentUid || '', 128);
    const parentUid = rawParentUid ? resolveTargetUid(rawParentUid) : '';
    const parentName = clampStr(resolvedParentForStudent?.name || u.parentName || ex?.parentName || '', 100);
    const teacherClassIds = normalizeStringArray(u.teacherClassIds ?? ex?.teacherClassIds, 10);
    const rawLinkedIds = normalizeStringArray(u.linkedStudentIds ?? ex?.linkedStudentIds, 10);
    const resolvedKidsForParent = resolvedLinks.parentKids.get(rawUid) || [];
    const linkedStudentIds = Array.from(
      new Set([...resolvedKidsForParent, ...rawLinkedIds].map((kid) => resolveTargetUid(kid)))
    ).slice(0, 10);
    const studentNumber = clampStr(u.studentNumber ?? ex?.studentNumber ?? '', 30);
    const nisn = role === 'siswa' ? clampStr(u.nisn ?? ex?.nisn ?? '', 20) : '';
    const birthPlaceDate = role === 'siswa' ? clampStr(u.birthPlaceDate ?? ex?.birthPlaceDate ?? '', 80) : '';
    const employeeNo = clampStr(u.employeeNo ?? ex?.employeeNo ?? '', 30);

    const payload: Record<string, unknown> = {
      uid,
      username,
      fullName,
      role,
      classId: role === 'siswa' ? classId : '',
      className: role === 'siswa' ? className : '',
      parentUid: role === 'siswa' ? parentUid : '',
      parentName: role === 'siswa' ? parentName : '',
      teacherClassIds: role === 'guru' ? teacherClassIds : [],
      linkedStudentIds: role === 'orang_tua' ? linkedStudentIds : [],
      studentNumber: role === 'siswa' ? studentNumber : '',
      nisn,
      birthPlaceDate,
      employeeNo: role === 'guru' || role === 'admin' ? employeeNo : '',
      hasEmailAccount: Boolean(email || username || ex?.hasEmailAccount),
      isActive: u.isActive !== false,
      createdAt: ex ? ex.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const preservedLinked = String(ex?.linkedProfileUid || (uid !== rawUid ? rawUid : '')).trim();
    if (preservedLinked && preservedLinked !== uid) {
      payload.linkedProfileUid = preservedLinked.slice(0, 128);
    }

    const userRef = doc(db, 'users', uid);
    userOps.push({
      label: `${uid} (${fullName})`,
      apply: (batch) => batch.set(userRef, payload),
      fallbackSingle: () => setDoc(userRef, payload),
    });

    if (email || phone) {
      const contactRef = doc(db, 'users', uid, 'private', 'contact');
      const contactPayload = {
        email,
        phone,
        updatedAt: serverTimestamp(),
      };
      contactOps.push({
        label: uid,
        apply: (batch) => batch.set(contactRef, contactPayload),
        fallbackSingle: () => setDoc(contactRef, contactPayload),
      });
    }

    // Buat/perbarui account_invitations agar user dari Google Sheets bisa auto-terhubung saat login
    const baseInvite: Record<string, unknown> = {
      targetProfileUid: uid,
      fullName,
      role,
      classId: role === 'siswa' ? classId : '',
      className: role === 'siswa' ? className : '',
      parentUid: role === 'siswa' ? parentUid : '',
      parentName: role === 'siswa' ? parentName : '',
      teacherClassIds: role === 'guru' ? teacherClassIds : [],
      linkedStudentIds: role === 'orang_tua' ? linkedStudentIds : [],
      studentNumber: role === 'siswa' ? studentNumber : '',
      nisn,
      birthPlaceDate,
      employeeNo: role === 'guru' || role === 'admin' ? employeeNo : '',
      status: 'pending',
      updatedAt: serverTimestamp(),
    };
    if (username && isValidUsername(username)) {
      const synthEmail = usernameToEmail(username);
      const invId = emailToInviteId(synthEmail);
      if (isValidId(invId)) {
        const invRef = doc(db, 'account_invitations', invId);
        const invPayload = { email: synthEmail, username, ...baseInvite };
        inviteOps.push({
          label: invId,
          apply: (batch) => batch.set(invRef, invPayload),
          fallbackSingle: () => setDoc(invRef, invPayload),
        });
      }
    } else if (role !== 'admin' && username) {
      warnings.push(
        `Akun ${role === 'orang_tua' ? 'Orang Tua' : role} "${fullName}" memiliki username "${username}" yang belum valid sehingga tautan login otomatis tidak dibuat. Gunakan awalan gr_/ot_/sw_ tanpa spasi atau simbol.`
      );
    }
    if (email && email.includes('@') && email.length >= 3) {
      const invId = emailToInviteId(email);
      if (isValidId(invId)) {
        const invRef = doc(db, 'account_invitations', invId);
        const invPayload = {
          email,
          ...(username ? { username } : {}),
          ...baseInvite,
        };
        inviteOps.push({
          label: invId,
          apply: (batch) => batch.set(invRef, invPayload),
          fallbackSingle: () => setDoc(invRef, invPayload),
        });
      }
    }
  }

  // Commit Phase 1 per collection agar error pada 1 koleksi tidak menghalangi kelas & user
  const settingsRes = await commitIsolatedOps('Identitas Sekolah', settingsOps, warnings);
  const classesRes = await commitIsolatedOps('Kelas', classOps, warnings);
  const themesRes = await commitIsolatedOps('Tema', themeOps, warnings);
  const rewardsRes = await commitIsolatedOps('Lencana', rewardOps, warnings);
  const usersRes = await commitIsolatedOps('Akun', userOps, warnings);
  await commitIsolatedOps('Kontak Privat', contactOps, warnings);
  await commitIsolatedOps('Undangan Login', inviteOps, warnings);

  // 6. Kindness Reports
  for (const r of snapshot.reports || []) {
    const studentUid = String(r.studentUid || '').trim();
    const activityDate = String(r.activityDate || '').trim();
    const expectedId = `${studentUid}_${activityDate}`;
    const rawId = String(r.id || expectedId).trim();

    if (!isValidId(studentUid) || !VALID_DATE_RE.test(activityDate) || !isValidId(expectedId)) {
      warnings.push(`Laporan "${rawId}" dilewati karena studentUid/activityDate tidak valid.`);
      continue;
    }

    const reportId = rawId === expectedId ? rawId : expectedId;
    const ex = existingReports.get(reportId);
    if (mode === 'merge' && ex) {
      const curMs = parseTimeMs(ex.updatedAt);
      const incMs = parseTimeMs(r.updatedAt);
      if (curMs > 0 && incMs > 0 && incMs < curMs) continue;
    }
    if (ex && !isTimestampLike(ex.createdAt)) {
      warnings.push(`Laporan "${reportId}" dilewati karena data lama tidak memiliki createdAt valid.`);
      continue;
    }

    const themeId = String(r.themeId || ex?.themeId || '').trim();
    if (!isValidId(themeId) || !knownThemeIds.has(themeId)) {
      warnings.push(`Laporan "${reportId}" dilewati karena tema "${themeId}" belum ada.`);
      continue;
    }

    const classId = String(r.classId || ex?.classId || '').trim();
    if (!isValidId(classId)) {
      warnings.push(`Laporan "${reportId}" dilewati karena classId tidak valid.`);
      continue;
    }

    const studentName = clampStr(r.studentName || ex?.studentName || '', 100);
    const themeName = clampStr(r.themeName || ex?.themeName || '', 80);
    if (studentName.length < 2 || themeName.length < 2) continue;

    const story = clampStr(r.story ?? ex?.story ?? '', 1500);
    const latestTeacherNote = clampStr(r.latestTeacherNote ?? ex?.latestTeacherNote ?? '', 600);
    const rawStatus = String(r.status || '').trim().toLowerCase();
    let status: ReportStatus = VALID_REPORT_STATUSES.includes(rawStatus as ReportStatus)
      ? (rawStatus as ReportStatus)
      : 'draft';

    if (status === 'submitted' && story.length < 10) {
      status = 'draft';
      warnings.push(`Laporan "${reportId}" diubah ke draf karena cerita < 10 karakter.`);
    }
    if (status === 'revision' && latestTeacherNote.length < 5) {
      status = 'submitted';
      warnings.push(`Laporan "${reportId}" disesuaikan ke menunggu verifikasi karena catatan guru kosong.`);
    }

    const payload: Record<string, unknown> = {
      studentUid: ex ? String(ex.studentUid) : studentUid,
      studentName,
      classId,
      className: clampStr(r.className ?? ex?.className ?? '', 40),
      themeId,
      themeName,
      activityDate: ex ? String(ex.activityDate) : activityDate,
      actionSummary: clampStr(r.actionSummary ?? ex?.actionSummary ?? '', 160),
      story,
      photoUrl: toSafeHttpsUrl(r.photoUrl ?? ex?.photoUrl ?? ''),
      status,
      latestTeacherNote,
      verifiedByUid: clampStr(r.verifiedByUid ?? ex?.verifiedByUid ?? '', 128),
      verifiedByName: clampStr(r.verifiedByName ?? ex?.verifiedByName ?? '', 100),
      parentConfirmed: Boolean(r.parentConfirmed ?? ex?.parentConfirmed ?? false),
      parentNote: clampStr(r.parentNote ?? ex?.parentNote ?? '', 400),
      createdAt: ex ? ex.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const verifiedTs = toFirestoreTimestampOrNull(r.verifiedAt) || (ex?.verifiedAt as Timestamp | undefined);
    if (verifiedTs) payload.verifiedAt = verifiedTs;

    const submittedTs = toFirestoreTimestampOrNull(r.submittedAt) || (ex?.submittedAt as Timestamp | undefined);
    if (submittedTs) payload.submittedAt = submittedTs;

    if (ex?.photoConsent !== undefined) payload.photoConsent = Boolean(ex.photoConsent);
    if (ex?.hasLocalPhoto !== undefined) payload.hasLocalPhoto = Boolean(ex.hasLocalPhoto);

    const ref = doc(db, 'kindness_reports', reportId);
    reportOps.push({
      label: reportId,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
  }

  // 7. Student Rewards (firestore.rules: create-only, earnedAt == request.time)
  for (const sr of snapshot.studentRewards || []) {
    const id = String(sr.id || '').trim();
    if (!isValidId(id) || existingStudentRewards.has(id)) continue;

    const studentUid = String(sr.studentUid || '').trim();
    const classId = String(sr.classId || '').trim();
    const rewardId = String(sr.rewardId || '').trim();
    const rewardName = clampStr(sr.rewardName || '', 80);
    if (
      !isValidId(studentUid) ||
      !isValidId(classId) ||
      !isValidId(rewardId) ||
      !knownRewardIds.has(rewardId) ||
      rewardName.length < 2
    ) {
      continue;
    }

    const iconKey = VALID_REWARD_ICONS.includes(sr.iconKey as RewardIconKey)
      ? (sr.iconKey as RewardIconKey)
      : 'sprout';

    const ref = doc(db, 'student_rewards', id);
    const payload = {
      studentUid,
      classId,
      rewardId,
      rewardName,
      iconKey,
      earnedAt: serverTimestamp(),
    };
    studentRewardOps.push({
      label: id,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
    existingStudentRewards.add(id);
  }

  // 8. Notifications (createdAt immutable on update)
  for (const n of snapshot.notifications || []) {
    const id = String(n.id || '').trim();
    if (!isValidId(id)) continue;
    const ex = existingNotifications.get(id);
    if (ex && !isTimestampLike(ex.createdAt)) continue;
    const userId = ex ? String(ex.userId) : String(n.userId || '').trim();
    const title = clampStr(n.title || ex?.title || '', 100);
    const message = clampStr(n.message || ex?.message || '', 300);
    if (!isValidId(userId) || title.length < 2 || message.length < 2) continue;

    const type = VALID_NOTIF_TYPES.includes(n.type as NotificationType)
      ? (n.type as NotificationType)
      : ((ex?.type as NotificationType) || 'info');

    if (ex && mode === 'merge' && Boolean(ex.isRead) === Boolean(n.isRead)) {
      continue;
    }

    const payload: Record<string, unknown> = {
      userId,
      title,
      message,
      type,
      isRead: Boolean(n.isRead ?? ex?.isRead ?? false),
      relatedReportId: clampStr(n.relatedReportId ?? ex?.relatedReportId ?? '', 160),
      createdAt: ex ? ex.createdAt : serverTimestamp(),
    };
    const ref = doc(db, 'notifications', id);
    notificationOps.push({
      label: id,
      apply: (batch) => batch.set(ref, payload),
      fallbackSingle: () => setDoc(ref, payload),
    });
  }

  const reportsRes = await commitIsolatedOps('Laporan', reportOps, warnings);
  const studentRewardsRes = await commitIsolatedOps('Lencana Siswa', studentRewardOps, warnings);
  await commitIsolatedOps('Notifikasi', notificationOps, warnings);

  const summary = `Firebase diperbarui: ${usersRes.succeeded} akun, ${classesRes.succeeded} kelas, ${themesRes.succeeded} tema, ${rewardsRes.succeeded} lencana, ${reportsRes.succeeded} laporan, ${studentRewardsRes.succeeded} lencana siswa${settingsRes.succeeded ? ', identitas sekolah diperbarui' : ''}.`;
  return { summary, warnings };
}

// ============================================================================
// SAFE TEMPORARY RESET (Admin-only: keeps /admins, /integrations, /school_settings, & active admin)
// ============================================================================

export interface ClearFirebaseResult {
  summary: string;
  deleted: {
    reports: number;
    studentRewards: number;
    notifications: number;
    invitations: number;
    classes: number;
    users: number;
    themes: number;
    rewards: number;
  };
}

export async function clearOperationalDataInFirebase(
  adminUid: string,
  options: { includeThemesAndRewards?: boolean } = {}
): Promise<ClearFirebaseResult> {
  const includeMaster = Boolean(options.includeThemesAndRewards);
  const deleted = {
    reports: 0,
    studentRewards: 0,
    notifications: 0,
    invitations: 0,
    classes: 0,
    users: 0,
    themes: 0,
    rewards: 0,
  };

  const [
    reportsSnap,
    studentRewardsSnap,
    notificationsSnap,
    invitationsSnap,
    classesSnap,
    usersSnap,
    themesSnap,
    rewardsSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'kindness_reports')),
    getDocs(collection(db, 'student_rewards')),
    getDocs(collection(db, 'notifications')),
    getDocs(collection(db, 'account_invitations')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'users')),
    includeMaster ? getDocs(collection(db, 'kindness_themes')) : Promise.resolve(null),
    includeMaster ? getDocs(collection(db, 'rewards')) : Promise.resolve(null),
  ]);

  const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  // 1. Delete reports + subcollections (verifications, confirmations)
  for (const rDoc of reportsSnap.docs) {
    const [verSnap, confSnap] = await Promise.all([
      getDocs(collection(db, 'kindness_reports', rDoc.id, 'verifications')),
      getDocs(collection(db, 'kindness_reports', rDoc.id, 'confirmations')),
    ]);
    verSnap.docs.forEach((v) => deleteOps.push((batch) => batch.delete(v.ref)));
    confSnap.docs.forEach((c) => deleteOps.push((batch) => batch.delete(c.ref)));
    deleteOps.push((batch) => batch.delete(rDoc.ref));
    deleted.reports++;
  }

  // 2. Delete student_rewards, notifications, invitations, classes
  studentRewardsSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    deleted.studentRewards++;
  });
  notificationsSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    deleted.notifications++;
  });
  invitationsSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    deleted.invitations++;
  });
  classesSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    deleted.classes++;
  });

  // 3. Delete users EXCEPT the currently signed-in Admin account (+ their private/contact)
  usersSnap.docs.forEach((d) => {
    if (d.id === adminUid) return;
    deleteOps.push((batch) => batch.delete(doc(db, 'users', d.id, 'private', 'contact')));
    deleteOps.push((batch) => batch.delete(d.ref));
    deleted.users++;
  });

  // 4. Optional master data (themes & rewards)
  if (themesSnap) {
    themesSnap.docs.forEach((d) => {
      deleteOps.push((batch) => batch.delete(d.ref));
      deleted.themes++;
    });
  }
  if (rewardsSnap) {
    rewardsSnap.docs.forEach((d) => {
      deleteOps.push((batch) => batch.delete(d.ref));
      deleted.rewards++;
    });
  }

  if (deleteOps.length > 0) {
    try {
      await commitBatchedWrites(deleteOps);
    } catch {
      // Fallback deletion per document so one protected doc never blocks the rest
      const refsToDelete: Array<{ ref: ReturnType<typeof doc>; bucket?: keyof typeof deleted }> = [];
      for (const rDoc of reportsSnap.docs) {
        const [verSnap, confSnap] = await Promise.all([
          getDocs(collection(db, 'kindness_reports', rDoc.id, 'verifications')),
          getDocs(collection(db, 'kindness_reports', rDoc.id, 'confirmations')),
        ]);
        verSnap.docs.forEach((v) => refsToDelete.push({ ref: v.ref }));
        confSnap.docs.forEach((c) => refsToDelete.push({ ref: c.ref }));
        refsToDelete.push({ ref: rDoc.ref });
      }
      studentRewardsSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));
      notificationsSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));
      invitationsSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));
      classesSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));
      usersSnap.docs.forEach((d) => {
        if (d.id === adminUid) return;
        refsToDelete.push({ ref: doc(db, 'users', d.id, 'private', 'contact') });
        refsToDelete.push({ ref: d.ref });
      });
      if (themesSnap) themesSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));
      if (rewardsSnap) rewardsSnap.docs.forEach((d) => refsToDelete.push({ ref: d.ref }));

      for (const item of refsToDelete) {
        await deleteDoc(item.ref).catch(() => {});
      }
    }
  }

  const summary = `Data Firebase dibersihkan: ${deleted.users} akun, ${deleted.classes} kelas, ${deleted.reports} laporan, ${deleted.studentRewards} lencana siswa, ${deleted.notifications} notifikasi, ${deleted.invitations} undangan${includeMaster ? `, ${deleted.themes} tema, ${deleted.rewards} lencana` : ''}. Akun Admin aktif & pengaturan sinkronisasi tetap aman.`;
  return { summary, deleted };
}

/**
 * Menghapus seluruh data ringkasan & antrean semua kelas di Firebase
 * (kindness_reports beserta subkoleksi verifications & confirmations, student_rewards, notifications)
 * tanpa menyentuh akun user, kelas, tema, master lencana, undangan, atau identitas sekolah.
 */
export async function clearReportsAndQueuesInFirebase(): Promise<{
  summary: string;
  deleted: { reports: number; studentRewards: number; notifications: number };
}> {
  const deleted = {
    reports: 0,
    studentRewards: 0,
    notifications: 0,
  };

  const [reportsSnap, studentRewardsSnap, notificationsSnap] = await Promise.all([
    getDocs(collection(db, 'kindness_reports')),
    getDocs(collection(db, 'student_rewards')),
    getDocs(collection(db, 'notifications')),
  ]);

  const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const fallbackRefs: Array<ReturnType<typeof doc>> = [];

  for (const rDoc of reportsSnap.docs) {
    const [verSnap, confSnap] = await Promise.all([
      getDocs(collection(db, 'kindness_reports', rDoc.id, 'verifications')),
      getDocs(collection(db, 'kindness_reports', rDoc.id, 'confirmations')),
    ]);
    verSnap.docs.forEach((v) => {
      deleteOps.push((batch) => batch.delete(v.ref));
      fallbackRefs.push(v.ref);
    });
    confSnap.docs.forEach((c) => {
      deleteOps.push((batch) => batch.delete(c.ref));
      fallbackRefs.push(c.ref);
    });
    deleteOps.push((batch) => batch.delete(rDoc.ref));
    fallbackRefs.push(rDoc.ref);
    deleted.reports++;
  }

  studentRewardsSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    fallbackRefs.push(d.ref);
    deleted.studentRewards++;
  });
  notificationsSnap.docs.forEach((d) => {
    deleteOps.push((batch) => batch.delete(d.ref));
    fallbackRefs.push(d.ref);
    deleted.notifications++;
  });

  if (deleteOps.length > 0) {
    try {
      await commitBatchedWrites(deleteOps);
    } catch {
      for (const ref of fallbackRefs) {
        await deleteDoc(ref).catch(() => {});
      }
    }
  }

  const summary = `Data ringkasan & antrean semua kelas di Firebase dihapus: ${deleted.reports} laporan, ${deleted.studentRewards} lencana siswa, ${deleted.notifications} notifikasi. Akun user, kelas, tema, lencana, dan pengaturan sekolah tetap aman.`;
  return { summary, deleted };
}

// ============================================================================
// HIGH-LEVEL SYNC ACTIONS
// ============================================================================

export async function testSheetsConnection(
  webAppUrl: string,
  syncSecret: string
): Promise<WebhookResponse> {
  return callSheetsWebhook(webAppUrl, syncSecret, { action: 'ping' });
}

export async function pushFirebaseToSheets(
  config: Pick<SheetsSyncConfig, 'webAppUrl' | 'syncSecret' | 'autoSync'>,
  adminUid: string,
  mode: 'merge' | 'overwrite' = 'merge'
): Promise<SyncResultSummary> {
  const { snapshot } = await buildFirestoreSnapshot();
  const res = await callSheetsWebhook(config.webAppUrl, config.syncSecret, {
    action: 'import',
    mode,
    data: snapshot,
  });

  const uIns = res.stats?.users?.inserted ?? 0;
  const uUpd = res.stats?.users?.updated ?? 0;
  const rIns = res.stats?.reports?.inserted ?? 0;
  const rUpd = res.stats?.reports?.updated ?? 0;
  const cIns = res.stats?.classes?.inserted ?? 0;
  const cUpd = res.stats?.classes?.updated ?? 0;

  const summary = `Kirim ke Sheets selesai: Akun +${uIns}/${uUpd}, Laporan +${rIns}/${rUpd}, Kelas +${cIns}/${cUpd}.`;
  await saveSheetsSyncConfig(adminUid, {
    webAppUrl: config.webAppUrl,
    syncSecret: config.syncSecret,
    autoSync: config.autoSync,
    spreadsheetName: res.spreadsheetName || '',
    lastDirection: 'push',
    lastSummary: summary,
    lastSyncAt: Timestamp.now(),
  });

  return {
    spreadsheetName: res.spreadsheetName || '',
    direction: 'push',
    summary,
    counts: res.counts,
    warnings: [],
  };
}

export async function pullSheetsToFirebase(
  config: Pick<SheetsSyncConfig, 'webAppUrl' | 'syncSecret' | 'autoSync'>,
  adminUid: string,
  mode: 'merge' | 'overwrite' = 'merge'
): Promise<SyncResultSummary> {
  const res = await callSheetsWebhook(config.webAppUrl, config.syncSecret, {
    action: 'export',
  });

  const applied = await applySheetsSnapshotToFirestore(res.snapshot || {}, adminUid, mode);
  const summary = `Tarik dari Sheets selesai. ${applied.summary}`;

  await saveSheetsSyncConfig(adminUid, {
    webAppUrl: config.webAppUrl,
    syncSecret: config.syncSecret,
    autoSync: config.autoSync,
    spreadsheetName: res.spreadsheetName || '',
    lastDirection: 'pull',
    lastSummary: summary,
    lastSyncAt: Timestamp.now(),
  });

  return {
    spreadsheetName: res.spreadsheetName || '',
    direction: 'pull',
    summary,
    counts: res.counts,
    warnings: applied.warnings,
  };
}

/**
 * Menyesuaikan penuh data Firebase agar sama persis dengan Google Sheets (Google Sheets = data benar).
 * 1. Menimpa data yang ada di Firebase dengan versi terbaru dari Google Sheets (abaikan timestamp Firebase).
 * 2. Memperbaiki dokumen lama yang rusak (mis. createdAt/uid tidak valid) agar tidak dilewati.
 * 3. Menghapus data berlebih/lama di Firebase yang sudah tidak ada di Google Sheets.
 * Akun Admin aktif, /admins, /integrations, dan /school_settings/main selalu aman.
 */
export async function mirrorSheetsToFirebase(
  config: Pick<SheetsSyncConfig, 'webAppUrl' | 'syncSecret' | 'autoSync'>,
  adminUid: string
): Promise<SyncResultSummary> {
  const res = await callSheetsWebhook(config.webAppUrl, config.syncSecret, {
    action: 'export',
  });

  const snapshot = res.snapshot || {};
  const sheetUsers = Array.isArray(snapshot.users) ? snapshot.users : [];
  const sheetClasses = Array.isArray(snapshot.classes) ? snapshot.classes : [];
  const sheetThemes = Array.isArray(snapshot.themes) ? snapshot.themes : [];
  const sheetRewards = Array.isArray(snapshot.rewards) ? snapshot.rewards : [];
  const sheetReports = Array.isArray(snapshot.reports) ? snapshot.reports : [];
  const sheetStudentRewards = Array.isArray(snapshot.studentRewards) ? snapshot.studentRewards : [];
  const sheetNotifications = Array.isArray(snapshot.notifications) ? snapshot.notifications : [];

  if (sheetUsers.length === 0 && sheetClasses.length === 0) {
    throw new Error(
      'Data dari Google Sheets kosong atau belum terbaca. Firebase tidak diubah demi keamanan data.'
    );
  }

  // Bangun daftar ID valid yang harus ada sesuai Google Sheets
  const keepClassIds = new Set<string>();
  for (const c of sheetClasses) {
    const id = String(c.id || '').trim();
    const name = clampStr(c.name || '', 40);
    if (isValidId(id) && name) keepClassIds.add(id);
  }

  const keepThemeIds = new Set<string>();
  for (const t of sheetThemes) {
    const id = String(t.id || '').trim();
    const themeName = clampStr(t.themeName || '', 80);
    const description = clampStr(t.description || '', 400);
    const weekdayLabel = clampStr(t.weekdayLabel || 'Senin', 20);
    if (isValidId(id) && themeName.length >= 2 && description.length >= 5 && weekdayLabel.length >= 3) {
      keepThemeIds.add(id);
    }
  }
  const pruneThemes = keepThemeIds.size > 0;

  const keepRewardIds = new Set<string>();
  for (const r of sheetRewards) {
    const id = String(r.id || '').trim();
    const rewardName = clampStr(r.rewardName || '', 80);
    const description = clampStr(r.description || '', 240);
    if (isValidId(id) && rewardName.length >= 2 && description.length >= 4) {
      keepRewardIds.add(id);
    }
  }
  const pruneRewards = keepRewardIds.size > 0;

  const keepUserIds = new Set<string>([adminUid]);
  const keepInviteIds = new Set<string>();
  for (const u of sheetUsers) {
    const uid = String(u.uid || u.id || '').trim();
    const fullName = clampStr(u.fullName || '', 100);
    if (!isValidId(uid) || fullName.length < 2) continue;
    keepUserIds.add(uid);

    const username = clampStr(
      String(u.username ?? '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\u00A0/g, ' ')
        .trim()
        .replace(/^'+/, '')
        .trim()
        .toLowerCase(),
      50
    );
    const email = clampStr(String(u.email ?? '').toLowerCase(), 160);
    if (username && isValidUsername(username)) {
      const invId = emailToInviteId(usernameToEmail(username));
      if (isValidId(invId)) keepInviteIds.add(invId);
    }
    if (email && email.includes('@') && email.length >= 3) {
      const invId = emailToInviteId(email);
      if (isValidId(invId)) keepInviteIds.add(invId);
    }
  }

  const keepReportIds = new Set<string>();
  for (const r of sheetReports) {
    const studentUid = String(r.studentUid || '').trim();
    const activityDate = String(r.activityDate || '').trim();
    const expectedId = `${studentUid}_${activityDate}`;
    const themeId = String(r.themeId || '').trim();
    const classId = String(r.classId || '').trim();
    const studentName = clampStr(r.studentName || '', 100);
    const themeName = clampStr(r.themeName || '', 80);
    if (
      isValidId(studentUid) &&
      VALID_DATE_RE.test(activityDate) &&
      isValidId(expectedId) &&
      isValidId(themeId) &&
      isValidId(classId) &&
      studentName.length >= 2 &&
      themeName.length >= 2 &&
      (!pruneThemes || keepThemeIds.has(themeId))
    ) {
      keepReportIds.add(expectedId);
    }
  }

  const keepStudentRewardIds = new Set<string>();
  for (const sr of sheetStudentRewards) {
    const id = String(sr.id || '').trim();
    const studentUid = String(sr.studentUid || '').trim();
    const classId = String(sr.classId || '').trim();
    const rewardId = String(sr.rewardId || '').trim();
    const rewardName = clampStr(sr.rewardName || '', 80);
    if (
      isValidId(id) &&
      isValidId(studentUid) &&
      isValidId(classId) &&
      isValidId(rewardId) &&
      rewardName.length >= 2 &&
      (!pruneRewards || keepRewardIds.has(rewardId))
    ) {
      keepStudentRewardIds.add(id);
    }
  }

  const keepNotificationIds = new Set<string>();
  for (const n of sheetNotifications) {
    const id = String(n.id || '').trim();
    const userId = String(n.userId || '').trim();
    const title = clampStr(n.title || '', 100);
    const message = clampStr(n.message || '', 300);
    if (isValidId(id) && isValidId(userId) && title.length >= 2 && message.length >= 2) {
      keepNotificationIds.add(id);
    }
  }

  // Langkah 1: Bersihkan dokumen lama yang strukturnya rusak agar penimpaan dari Sheets berhasil
  const [
    preClassesSnap,
    preThemesSnap,
    preRewardsSnap,
    preUsersSnap,
    preReportsSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'classes')),
    pruneThemes ? getDocs(collection(db, 'kindness_themes')) : Promise.resolve(null),
    pruneRewards ? getDocs(collection(db, 'rewards')) : Promise.resolve(null),
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'kindness_reports')),
  ]);

  const malformedDeletes: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  preClassesSnap.docs.forEach((d) => {
    if (keepClassIds.has(d.id) && !isTimestampLike(d.data().createdAt)) {
      malformedDeletes.push((batch) => batch.delete(d.ref));
    }
  });
  if (preThemesSnap) {
    preThemesSnap.docs.forEach((d) => {
      if (keepThemeIds.has(d.id) && !isTimestampLike(d.data().createdAt)) {
        malformedDeletes.push((batch) => batch.delete(d.ref));
      }
    });
  }
  if (preRewardsSnap) {
    preRewardsSnap.docs.forEach((d) => {
      if (keepRewardIds.has(d.id) && !isTimestampLike(d.data().createdAt)) {
        malformedDeletes.push((batch) => batch.delete(d.ref));
      }
    });
  }
  // Preserve live claimed Firebase Auth login accounts so mirroring updates them in place
  // and removes only superseded duplicate initial profile docs.
  const sheetRoleUsernames = new Set<string>();
  for (const u of sheetUsers) {
    const uid = String(u.uid || u.id || '').trim();
    const un = clampStr(String(u.username ?? '').toLowerCase(), 50);
    if (un) {
      const role = normalizeImportedRole(u.role, un, uid);
      sheetRoleUsernames.add(`${role}:${un}`);
    }
  }
  const supersededByLive = new Set<string>();
  preUsersSnap.docs.forEach((d) => {
    if (d.id === adminUid) return;
    const data = d.data();
    const linked = String(data.linkedProfileUid || '').trim();
    const un = clampStr(String(data.username ?? '').toLowerCase(), 50);
    const role = String(data.role || 'siswa').trim().toLowerCase();
    const matchesSheetTarget = Boolean(linked && keepUserIds.has(linked));
    const matchesSheetUsername = Boolean(un && sheetRoleUsernames.has(`${role}:${un}`));
    if (linked && (matchesSheetTarget || matchesSheetUsername)) {
      keepUserIds.add(d.id);
      if (linked !== adminUid && linked !== d.id) {
        supersededByLive.add(linked);
      }
    }
  });
  for (const oldUid of supersededByLive) {
    keepUserIds.delete(oldUid);
  }

  preUsersSnap.docs.forEach((d) => {
    if (d.id === adminUid) return;
    const data = d.data();
    if (keepUserIds.has(d.id) && (!isTimestampLike(data.createdAt) || (data.uid && String(data.uid) !== d.id))) {
      malformedDeletes.push((batch) => batch.delete(d.ref));
    }
  });
  preReportsSnap.docs.forEach((d) => {
    if (keepReportIds.has(d.id) && !isTimestampLike(d.data().createdAt)) {
      malformedDeletes.push((batch) => batch.delete(d.ref));
    }
  });
  if (malformedDeletes.length > 0) {
    await commitBatchedWrites(malformedDeletes).catch(() => {});
  }

  // Langkah 2: Timpa semua data dari Google Sheets ke Firebase (Google Sheets selalu menang)
  const applied = await applySheetsSnapshotToFirestore(snapshot, adminUid, 'overwrite');

  // Langkah 3: Hapus data berlebih/lama di Firebase yang sudah tidak ada di Google Sheets
  const [
    classesSnap,
    usersSnap,
    invitesSnap,
    reportsSnap,
    studentRewardsSnap,
    notificationsSnap,
    themesSnap,
    rewardsSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'account_invitations')),
    getDocs(collection(db, 'kindness_reports')),
    getDocs(collection(db, 'student_rewards')),
    getDocs(collection(db, 'notifications')),
    pruneThemes ? getDocs(collection(db, 'kindness_themes')) : Promise.resolve(null),
    pruneRewards ? getDocs(collection(db, 'rewards')) : Promise.resolve(null),
  ]);

  const removed = {
    users: 0,
    classes: 0,
    reports: 0,
    studentRewards: 0,
    notifications: 0,
    invitations: 0,
    themes: 0,
    rewards: 0,
  };
  const staleRefs: Array<ReturnType<typeof doc>> = [];

  classesSnap.docs.forEach((d) => {
    if (!keepClassIds.has(d.id)) {
      staleRefs.push(d.ref);
      removed.classes++;
    }
  });
  usersSnap.docs.forEach((d) => {
    if (!keepUserIds.has(d.id)) {
      staleRefs.push(doc(db, 'users', d.id, 'private', 'contact'));
      staleRefs.push(d.ref);
      removed.users++;
    }
  });
  invitesSnap.docs.forEach((d) => {
    if (!keepInviteIds.has(d.id)) {
      staleRefs.push(d.ref);
      removed.invitations++;
    }
  });
  for (const rDoc of reportsSnap.docs) {
    if (!keepReportIds.has(rDoc.id)) {
      const [verSnap, confSnap] = await Promise.all([
        getDocs(collection(db, 'kindness_reports', rDoc.id, 'verifications')),
        getDocs(collection(db, 'kindness_reports', rDoc.id, 'confirmations')),
      ]);
      verSnap.docs.forEach((v) => staleRefs.push(v.ref));
      confSnap.docs.forEach((c) => staleRefs.push(c.ref));
      staleRefs.push(rDoc.ref);
      removed.reports++;
    }
  }
  studentRewardsSnap.docs.forEach((d) => {
    if (!keepStudentRewardIds.has(d.id)) {
      staleRefs.push(d.ref);
      removed.studentRewards++;
    }
  });
  notificationsSnap.docs.forEach((d) => {
    if (!keepNotificationIds.has(d.id)) {
      staleRefs.push(d.ref);
      removed.notifications++;
    }
  });
  if (themesSnap) {
    themesSnap.docs.forEach((d) => {
      if (!keepThemeIds.has(d.id)) {
        staleRefs.push(d.ref);
        removed.themes++;
      }
    });
  }
  if (rewardsSnap) {
    rewardsSnap.docs.forEach((d) => {
      if (!keepRewardIds.has(d.id)) {
        staleRefs.push(d.ref);
        removed.rewards++;
      }
    });
  }

  if (staleRefs.length > 0) {
    const ops = staleRefs.map((ref) => (batch: ReturnType<typeof writeBatch>) => batch.delete(ref));
    try {
      await commitBatchedWrites(ops);
    } catch {
      for (const ref of staleRefs) {
        await deleteDoc(ref).catch(() => {});
      }
    }
  }

  const removedParts: string[] = [];
  if (removed.users > 0) removedParts.push(`${removed.users} akun`);
  if (removed.classes > 0) removedParts.push(`${removed.classes} kelas`);
  if (removed.reports > 0) removedParts.push(`${removed.reports} laporan`);
  if (removed.studentRewards > 0) removedParts.push(`${removed.studentRewards} lencana siswa`);
  if (removed.notifications > 0) removedParts.push(`${removed.notifications} notifikasi`);
  if (removed.themes > 0) removedParts.push(`${removed.themes} tema`);
  if (removed.rewards > 0) removedParts.push(`${removed.rewards} lencana`);

  const removedSummary =
    removedParts.length > 0
      ? ` Data lama yang tidak ada di Sheets dihapus: ${removedParts.join(', ')}.`
      : ' Tidak ada data lama berlebih di Firebase.';

  const summary = `Firebase disamakan penuh dengan Google Sheets. ${applied.summary}${removedSummary}`;

  await saveSheetsSyncConfig(adminUid, {
    webAppUrl: config.webAppUrl,
    syncSecret: config.syncSecret,
    autoSync: config.autoSync,
    spreadsheetName: res.spreadsheetName || '',
    lastDirection: 'pull',
    lastSummary: summary,
    lastSyncAt: Timestamp.now(),
  });

  return {
    spreadsheetName: res.spreadsheetName || '',
    direction: 'pull',
    summary,
    counts: res.counts,
    warnings: applied.warnings,
  };
}

export async function syncBidirectional(
  config: Pick<SheetsSyncConfig, 'webAppUrl' | 'syncSecret' | 'autoSync'>,
  adminUid: string
): Promise<SyncResultSummary> {
  const { snapshot: localSnapshot } = await buildFirestoreSnapshot();
  const res = await callSheetsWebhook(config.webAppUrl, config.syncSecret, {
    action: 'sync',
    data: localSnapshot,
  });

  const applied = await applySheetsSnapshotToFirestore(res.snapshot || {}, adminUid, 'merge');
  const uIns = res.stats?.users?.inserted ?? 0;
  const uUpd = res.stats?.users?.updated ?? 0;
  const rIns = res.stats?.reports?.inserted ?? 0;
  const rUpd = res.stats?.reports?.updated ?? 0;

  const summary = `Sinkron dua arah selesai: ke Sheets (Akun +${uIns}/${uUpd}, Laporan +${rIns}/${rUpd}). ${applied.summary}`;

  await saveSheetsSyncConfig(adminUid, {
    webAppUrl: config.webAppUrl,
    syncSecret: config.syncSecret,
    autoSync: config.autoSync,
    spreadsheetName: res.spreadsheetName || '',
    lastDirection: 'merge',
    lastSummary: summary,
    lastSyncAt: Timestamp.now(),
  });

  return {
    spreadsheetName: res.spreadsheetName || '',
    direction: 'merge',
    summary,
    counts: res.counts,
    warnings: applied.warnings,
  };
}
