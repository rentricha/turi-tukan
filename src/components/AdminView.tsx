import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Archive,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Building2,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  adminConsolidateDuplicateProfiles,
  adminDeleteUser,
  adminRepairInvitationForUser,
  adminSaveUser,
  adminToggleUserActive,
  deleteSchoolClass,
  fetchAllInvitationsForAdmin,
  fetchAllReportsForAdmin,
  fetchAllUsersForAdmin,
  getUserContactPrivate,
  saveReward,
  saveSchoolClass,
  saveTheme,
  seedInitialSchoolData,
  updateSchoolSettings,
} from '../lib/dataService';
import { provisionPasswordAccount } from '../lib/firebase';
import { deleteLocalPhoto, getLocalPhoto, saveLocalPhoto } from '../lib/localPhotoStore';
import {
  clearOperationalDataInFirebase,
  clearReportsAndQueuesInFirebase,
  fetchSheetsSyncConfig,
  isValidAppsScriptWebAppUrl,
  mirrorSheetsToFirebase,
  pullSheetsToFirebase,
  pushFirebaseToSheets,
  saveSheetsSyncConfig,
  syncBidirectional,
  testSheetsConnection,
} from '../lib/sheetsSyncService';
import {
  AccountInvitation,
  IllustrationKey,
  KindnessReport,
  KindnessTheme,
  Reward,
  RewardIconKey,
  SchoolClass,
  SchoolSettings,
  SheetsSyncConfig,
  SyncCounts,
  ThemeStatus,
  UserProfile,
  UserRole,
} from '../lib/types';
import {
  calculateSchoolCompleteness,
  DEFAULT_PASSWORDS,
  emailToInviteId,
  exportReportsToCsv,
  formatShortDate,
  generateUsername,
  isValidUsername,
  LIMITS,
  normalizeUsername,
  ROLE_LABELS,
  ROLE_PREFIXES,
  sanitizeIdSegment,
  usernameToEmail,
  WEEKDAY_OPTIONS,
} from '../lib/validation';
import { RewardIcon } from './RewardIcon';
import { SchoolLetterhead, SchoolSignatureBlock } from './SchoolLetterhead';
import { StatusText } from './StatusText';

type AdminTab = 'ringkasan' | 'tema' | 'pengguna' | 'kelas' | 'lencana' | 'identitas' | 'sinkron';

interface AdminViewProps {
  admin: UserProfile;
  themes: KindnessTheme[];
  classes: SchoolClass[];
  rewards: Reward[];
  settings: SchoolSettings | null;
  onRefreshGlobal: () => Promise<void>;
}

export function AdminView({
  admin,
  themes,
  classes,
  rewards,
  settings,
  onRefreshGlobal,
}: AdminViewProps) {
  const [tab, setTab] = useState<AdminTab>('ringkasan');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invitations, setInvitations] = useState<AccountInvitation[]>([]);
  const [reports, setReports] = useState<KindnessReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [detailUser, setDetailUser] = useState<UserProfile | null>(null);
  const [detailContact, setDetailContact] = useState<{ email?: string; phone?: string } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserProfile | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);
  const [consolidatingDuplicates, setConsolidatingDuplicates] = useState(false);

  // Theme editor state
  const [editingTheme, setEditingTheme] = useState<{
    id?: string;
    themeName: string;
    weekday: number;
    description: string;
    exampleText: string;
    illustrationKey: IllustrationKey;
    status: ThemeStatus;
  } | null>(null);

  // Class editor state
  const [editingClass, setEditingClass] = useState<{
    id?: string;
    name: string;
    gradeLevel: number;
    academicYear: string;
    teacherUid: string;
    previousTeacherUid: string;
    isActive: boolean;
  } | null>(null);
  const [confirmDeleteClass, setConfirmDeleteClass] = useState<SchoolClass | null>(null);
  const [migrateTargetClassId, setMigrateTargetClassId] = useState<string>('');
  const [deletingClass, setDeletingClass] = useState(false);

  // User editor state (with username, default password, optional email, phone, and bidirectional relations)
  const [editingUser, setEditingUser] = useState<{
    uid: string;
    username: string;
    password: string;
    fullName: string;
    role: UserRole;
    email: string;
    phone: string;
    classId: string;
    parentUid: string;
    teacherClassIds: string[];
    linkedStudentIds: string[];
    studentNumber: string;
    nisn: string;
    birthPlaceDate: string;
    employeeNo: string;
    isActive: boolean;
    isNew: boolean;
  } | null>(null);
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [provisioningBatch, setProvisioningBatch] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Reward editor state
  const [editingReward, setEditingReward] = useState<{
    id?: string;
    rewardName: string;
    description: string;
    criteriaLeaves: number;
    iconKey: RewardIconKey;
    active: boolean;
  } | null>(null);

  // School Identity & Period Form
  const [settingsForm, setSettingsForm] = useState({
    schoolName: settings?.schoolName || 'SDN Harapan Nusantara',
    npsn: settings?.npsn || '',
    schoolLevel: settings?.schoolLevel || 'SD Negeri',
    address: settings?.address || '',
    city: settings?.city || '',
    province: settings?.province || '',
    postalCode: settings?.postalCode || '',
    schoolPhone: settings?.schoolPhone || '',
    schoolEmail: settings?.schoolEmail || '',
    website: settings?.website || '',
    principalName: settings?.principalName || '',
    principalNip: settings?.principalNip || '',
    coordinatorName: settings?.coordinatorName || '',
    motto: settings?.motto || '',
    logoUrl: settings?.logoUrl || '',
    hasLocalLogo: Boolean(settings?.hasLocalLogo),
    academicYear: settings?.academicYear || '2026/2027',
    semester: (settings?.semester || 'Ganjil') as 'Ganjil' | 'Genap',
    periodStart: settings?.periodStart || '2026-07-13',
    periodEnd: settings?.periodEnd || '2026-12-23',
    saturdayActive: settings?.saturdayActive ?? true,
    specialThemeNote: settings?.specialThemeNote || '',
  });
  const [localLogoPreview, setLocalLogoPreview] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Google Sheets bidirectional sync state (Admin-only /integrations/sheets_sync)
  const [syncConfig, setSyncConfig] = useState<SheetsSyncConfig | null>(null);
  const [syncForm, setSyncForm] = useState({
    webAppUrl: '',
    syncSecret: '',
    autoSync: false,
  });
  const [showSyncSecret, setShowSyncSecret] = useState(false);
  const [syncBusy, setSyncBusy] = useState<'none' | 'save' | 'ping' | 'push' | 'pull' | 'mirror' | 'merge' | 'clear'>('none');
  const [syncResultMsg, setSyncResultMsg] = useState<string | null>(null);
  const [syncWarnings, setSyncWarnings] = useState<string[]>([]);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);
  const [remoteSheetCounts, setRemoteSheetCounts] = useState<SyncCounts | null>(null);
  const [confirmClearFirebase, setConfirmClearFirebase] = useState(false);
  const [confirmClearReports, setConfirmClearReports] = useState(false);
  const [clearingReports, setClearingReports] = useState(false);
  const [confirmMirrorSheets, setConfirmMirrorSheets] = useState(false);
  const [clearIncludeMaster, setClearIncludeMaster] = useState(false);
  const autoSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (settings) {
      setSettingsForm({
        schoolName: settings.schoolName || '',
        npsn: settings.npsn || '',
        schoolLevel: settings.schoolLevel || 'SD Negeri',
        address: settings.address || '',
        city: settings.city || '',
        province: settings.province || '',
        postalCode: settings.postalCode || '',
        schoolPhone: settings.schoolPhone || '',
        schoolEmail: settings.schoolEmail || '',
        website: settings.website || '',
        principalName: settings.principalName || '',
        principalNip: settings.principalNip || '',
        coordinatorName: settings.coordinatorName || '',
        motto: settings.motto || '',
        logoUrl: settings.logoUrl || '',
        hasLocalLogo: Boolean(settings.hasLocalLogo),
        academicYear: settings.academicYear || '2026/2027',
        semester: settings.semester || 'Ganjil',
        periodStart: settings.periodStart || '2026-07-13',
        periodEnd: settings.periodEnd || '2026-12-23',
        saturdayActive: settings.saturdayActive ?? true,
        specialThemeNote: settings.specialThemeNote || '',
      });
      if (settings.hasLocalLogo) {
        getLocalPhoto('school_logo_main').then((url) => setLocalLogoPreview(url));
      } else {
        setLocalLogoPreview(null);
      }
    }
  }, [settings]);

  const showToast = (msg: string) => {
    setToast(msg);
    setErrorMsg(null);
    window.setTimeout(() => setToast(null), 5000);
  };

  const loadAdminData = async () => {
    setLoading(true);
    try {
      const [allUsers, allReports, allInvites, savedSync] = await Promise.all([
        fetchAllUsersForAdmin(),
        fetchAllReportsForAdmin(),
        fetchAllInvitationsForAdmin().catch(() => [] as AccountInvitation[]),
        fetchSheetsSyncConfig().catch(() => null),
      ]);
      setUsers(allUsers);
      setReports(allReports);
      setInvitations(allInvites);
      if (savedSync) {
        setSyncConfig(savedSync);
        setSyncForm({
          webAppUrl: savedSync.webAppUrl || '',
          syncSecret: savedSync.syncSecret || '',
          autoSync: Boolean(savedSync.autoSync),
        });
      }
    } catch {
      setErrorMsg('Gagal memuat data monitoring sekolah.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData();
    return () => {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
      }
    };
  }, []);

  const scheduleAutoPushToSheets = () => {
    if (!syncConfig?.autoSync || !syncConfig.webAppUrl || !syncConfig.syncSecret) return;
    if (autoSyncTimerRef.current) window.clearTimeout(autoSyncTimerRef.current);
    const activeCfg = {
      webAppUrl: syncConfig.webAppUrl,
      syncSecret: syncConfig.syncSecret,
      autoSync: syncConfig.autoSync,
    };
    autoSyncTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await pushFirebaseToSheets(activeCfg, admin.uid, 'merge');
        setSyncResultMsg(res.summary);
        if (res.counts) setRemoteSheetCounts(res.counts);
        const refreshed = await fetchSheetsSyncConfig().catch(() => null);
        if (refreshed) setSyncConfig(refreshed);
      } catch {
        // Silent background fallback; Admin can trigger manually in Sinkronisasi Sheets tab
      }
    }, 1200);
  };

  const handleSeed = async () => {
    setSeeding(true);
    setErrorMsg(null);
    try {
      await seedInitialSchoolData(admin.uid);
      await onRefreshGlobal();
      await loadAdminData();
      showToast('Data awal sekolah beserta koneksi guru–siswa–orang tua berhasil dibuat!');
    } catch {
      setErrorMsg('Gagal mengisi data awal. Pastikan Anda masuk sebagai admin.');
    } finally {
      setSeeding(false);
    }
  };

  const openEditUser = async (u: UserProfile) => {
    let email = '';
    let phone = '';
    try {
      const contact = await getUserContactPrivate(u.uid);
      if (contact) {
        email = contact.email || '';
        phone = contact.phone || '';
      }
    } catch {
      // No private contact doc yet
    }
    setShowUserPassword(false);
    setEditingUser({
      uid: u.uid,
      username: u.username || generateUsername(u.fullName, u.role),
      password: DEFAULT_PASSWORDS[u.role],
      fullName: u.fullName,
      role: u.role,
      email,
      phone,
      classId: u.classId || '',
      parentUid: u.parentUid || '',
      teacherClassIds: u.teacherClassIds || [],
      linkedStudentIds:
        u.role === 'orang_tua'
          ? getEffectiveParentKids(u).map((k) => k.uid)
          : u.linkedStudentIds || [],
      studentNumber: u.studentNumber || '',
      nisn: u.nisn || '',
      birthPlaceDate: u.birthPlaceDate || '',
      employeeNo: u.employeeNo || '',
      isActive: u.isActive,
      isNew: false,
    });
  };

  const getEffectiveParentKids = (parentUser: UserProfile) => {
    if (parentUser.role !== 'orang_tua') return [];
    const pUid = String(parentUser.uid || '').trim();
    const pUn = String(parentUser.username || '').trim().toLowerCase();
    const pName = String(parentUser.fullName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const nameIsUnique =
      Boolean(pName) &&
      users.filter(
        (p) =>
          p.role === 'orang_tua' &&
          String(p.fullName || '').trim().toLowerCase().replace(/\s+/g, ' ') === pName
      ).length === 1;
    const linkedSet = new Set(
      (parentUser.linkedStudentIds || []).map((id) => String(id).trim()).filter(Boolean)
    );
    const linkedLower = new Set(Array.from(linkedSet).map((id) => id.toLowerCase()));
    return canonicalUsers.filter((s) => {
      if (s.role !== 'siswa') return false;
      const sUid = String(s.uid || '').trim();
      const sLinked = String(s.linkedProfileUid || '').trim();
      const sUn = String(s.username || '').trim().toLowerCase();
      const spUid = String(s.parentUid || '').trim();
      const spName = String(s.parentName || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (sUid && linkedSet.has(sUid)) return true;
      if (sLinked && linkedSet.has(sLinked)) return true;
      if (sUn && linkedLower.has(sUn)) return true;
      if (
        spUid &&
        (spUid === pUid ||
          (parentUser.linkedProfileUid && spUid === parentUser.linkedProfileUid) ||
          (pUn && spUid.toLowerCase() === pUn))
      )
        return true;
      if (!spUid && nameIsUnique && spName && spName === pName) return true;
      return false;
    });
  };

  const handleSaveTheme = async () => {
    if (!editingTheme || editingTheme.themeName.trim().length < 2) {
      setErrorMsg('Nama tema minimal 2 karakter.');
      return;
    }
    try {
      const dayLabel =
        WEEKDAY_OPTIONS.find((w) => w.value === editingTheme.weekday)?.label || 'Senin';
      const examples = editingTheme.exampleText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, LIMITS.EXAMPLE_ACTIONS_MAX);

      await saveTheme({
        id: editingTheme.id,
        themeName: editingTheme.themeName,
        weekday: editingTheme.weekday,
        weekdayLabel: dayLabel,
        description: editingTheme.description,
        exampleActions: examples.length > 0 ? examples : ['Melakukan satu kebaikan hari ini'],
        illustrationKey: editingTheme.illustrationKey,
        status: editingTheme.status,
      });
      setEditingTheme(null);
      await onRefreshGlobal();
      showToast('Tema kebaikan berhasil disimpan.');
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menyimpan tema kebaikan.');
    }
  };

  const handleToggleArchiveTheme = async (theme: KindnessTheme) => {
    const nextStatus: ThemeStatus = theme.status === 'archived' ? 'active' : 'archived';
    try {
      await saveTheme({
        id: theme.id,
        themeName: theme.themeName,
        weekday: theme.weekday,
        weekdayLabel: theme.weekdayLabel,
        description: theme.description,
        exampleActions: theme.exampleActions,
        illustrationKey: theme.illustrationKey,
        status: nextStatus,
      });
      await onRefreshGlobal();
      showToast(
        nextStatus === 'archived'
          ? 'Tema diarsipkan. Riwayat laporan historis tetap aman.'
          : 'Tema diaktifkan kembali.'
      );
    } catch {
      setErrorMsg('Gagal mengubah status tema.');
    }
  };

  const handleSaveClass = async () => {
    if (!editingClass || !editingClass.name.trim()) {
      setErrorMsg('Nama kelas wajib diisi.');
      return;
    }
    try {
      const teacherObj = users.find((u) => u.uid === editingClass.teacherUid);
      await saveSchoolClass({
        id: editingClass.id,
        name: editingClass.name,
        gradeLevel: editingClass.gradeLevel,
        academicYear: editingClass.academicYear,
        teacherUid: editingClass.teacherUid,
        teacherName: teacherObj?.fullName || '',
        isActive: editingClass.isActive,
        allUsers: users,
        previousTeacherUid: editingClass.previousTeacherUid,
      });
      setEditingClass(null);
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast('Kelas dan penugasan guru kelas berhasil disinkronkan secara otomatis.');
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menyimpan data kelas.');
    }
  };

  const openConfirmDeleteClass = (cls: SchoolClass) => {
    setErrorMsg(null);
    setConfirmDeleteClass(cls);
    const sameNameOrGrade = classes.find(
      (other) =>
        other.id !== cls.id &&
        (other.name.trim().toLowerCase() === cls.name.trim().toLowerCase() ||
          other.gradeLevel === cls.gradeLevel)
    );
    setMigrateTargetClassId(sameNameOrGrade?.id || '');
  };

  const handleConfirmDeleteClass = async () => {
    if (!confirmDeleteClass) return;
    setDeletingClass(true);
    setErrorMsg(null);
    try {
      const result = await deleteSchoolClass({
        classId: confirmDeleteClass.id,
        migrateToClassId: migrateTargetClassId || undefined,
        allUsers: users,
        allClasses: classes,
        allInvitations: invitations,
        allReports: reports,
      });
      const targetName = migrateTargetClassId
        ? classes.find((c) => c.id === migrateTargetClassId)?.name || ''
        : '';
      if (editingClass?.id === confirmDeleteClass.id) setEditingClass(null);
      setConfirmDeleteClass(null);
      setMigrateTargetClassId('');
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      const parts = [`Kelas ${confirmDeleteClass.name} (${confirmDeleteClass.id}) berhasil dihapus.`];
      if (result.migratedStudents > 0) {
        parts.push(
          targetName
            ? `${result.migratedStudents} siswa dipindahkan ke Kelas ${targetName}.`
            : `${result.migratedStudents} siswa dilepaskan dari kelas lama.`
        );
      }
      if (result.migratedReports > 0 && targetName) {
        parts.push(`${result.migratedReports} laporan ikut dipindahkan.`);
      }
      if (result.unlinkedTeachers > 0) {
        parts.push(`${result.unlinkedTeachers} penugasan guru diperbarui.`);
      }
      showToast(parts.join(' '));
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menghapus kelas. Pastikan Anda masuk sebagai Admin lalu coba lagi.');
    } finally {
      setDeletingClass(false);
    }
  };

  const handleSaveUser = async () => {
    if (!editingUser || editingUser.fullName.trim().length < 2) {
      setErrorMsg('Nama lengkap minimal 2 karakter.');
      return;
    }
    const cleanUsername = normalizeUsername(
      editingUser.username || generateUsername(editingUser.fullName, editingUser.role),
      editingUser.role
    );
    if (!isValidUsername(cleanUsername)) {
      setErrorMsg(
        `Format username belum valid. Gunakan awalan ${ROLE_PREFIXES[editingUser.role]} diikuti huruf/angka (contoh: ${ROLE_PREFIXES[editingUser.role]}yekti).`
      );
      return;
    }
    const cleanPassword = editingUser.password.trim();
    if (cleanPassword && cleanPassword.length < 6) {
      setErrorMsg('Password minimal 6 karakter (misal: gr_123, ot_123, atau sw_123).');
      return;
    }
    if (editingUser.email.trim() && !editingUser.email.includes('@')) {
      setErrorMsg('Format email akun Google belum valid.');
      return;
    }

    setSavingUser(true);
    setErrorMsg(null);
    try {
      const uid =
        editingUser.uid ||
        `user_${sanitizeIdSegment(editingUser.fullName)}_${Date.now().toString().slice(-4)}`;
      const clsObj = classes.find((c) => c.id === editingUser.classId);
      const parentObj = users.find((u) => u.uid === editingUser.parentUid);

      await adminSaveUser({
        uid,
        username: cleanUsername,
        fullName: editingUser.fullName,
        role: editingUser.role,
        classId: editingUser.role === 'siswa' ? editingUser.classId : '',
        className: editingUser.role === 'siswa' ? clsObj?.name || '' : '',
        parentUid: editingUser.role === 'siswa' ? editingUser.parentUid : '',
        parentName: editingUser.role === 'siswa' ? parentObj?.fullName || '' : '',
        teacherClassIds: editingUser.role === 'guru' ? editingUser.teacherClassIds : [],
        linkedStudentIds: editingUser.role === 'orang_tua' ? editingUser.linkedStudentIds : [],
        studentNumber: editingUser.role === 'siswa' ? editingUser.studentNumber : '',
        nisn: editingUser.role === 'siswa' ? editingUser.nisn : '',
        birthPlaceDate: editingUser.role === 'siswa' ? editingUser.birthPlaceDate : '',
        employeeNo: editingUser.employeeNo,
        email: editingUser.email,
        phone: editingUser.phone,
        isActive: editingUser.isActive,
        isNew: editingUser.isNew,
        allUsers: users,
        allClasses: classes,
      });

      let authSummary = '';
      if (cleanPassword) {
        const res = await provisionPasswordAccount(cleanUsername, cleanPassword);
        if (res.status === 'created') {
          setAuthNotice(null);
          authSummary = ` Akun login ${cleanUsername} siap dipakai dengan password ${cleanPassword}.`;
        } else if (res.status === 'already_exists') {
          authSummary = ` Akun login ${cleanUsername} sudah aktif sebelumnya.`;
        } else if (res.status === 'disabled') {
          setAuthNotice(
            'Data & koneksi pengguna berhasil disimpan, tetapi metode login Email/Password belum diaktifkan di Firebase Console (project: infra-bucksaw-4nn32). Buka Authentication → Sign-in method → Email/Password → Enable → Save, lalu tekan tombol "Aktifkan Login Semua User".'
          );
          authSummary = ' Data tersimpan (aktifkan Email/Password di Firebase Console untuk mulai login).';
        } else {
          authSummary = ` Catatan Auth: ${res.message}`;
        }
      }

      setEditingUser(null);
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast(`Akun berhasil disimpan & koneksi disinkronkan.${authSummary}`);
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menyimpan akun pengguna.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleProvisionUsers = async (scope: 'all' | 'orang_tua' | 'guru' | 'siswa' = 'all') => {
    const rolePriority: Record<UserRole, number> = {
      orang_tua: 0,
      guru: 1,
      siswa: 2,
      admin: 3,
    };
    const targets = canonicalUsers
      .filter((u) => u.role !== 'admin' && u.isActive && (scope === 'all' || u.role === scope))
      .sort((a, b) => rolePriority[a.role] - rolePriority[b.role]);
    if (targets.length === 0) {
      setErrorMsg(
        scope === 'orang_tua'
          ? 'Belum ada akun orang tua aktif untuk diaktifkan.'
          : 'Belum ada akun guru, orang tua, atau siswa aktif untuk diaktifkan.'
      );
      return;
    }
    setProvisioningBatch(true);
    setErrorMsg(null);
    let created = 0;
    let existingCount = 0;
    let repairedInvites = 0;
    let failed = 0;
    let rateLimited = false;
    const failureDetails: string[] = [];

    const inviteById = new Map(invitations.map((inv) => [inv.id, inv]));
    const liveUidSet = new Set(users.map((x) => x.uid));

    try {
      for (const u of targets) {
        const cleanedExisting = (u.username || '')
          .replace(/[\u200B-\u200D\uFEFF]/g, '')
          .replace(/\u00A0/g, ' ')
          .trim()
          .replace(/^'+/, '')
          .trim()
          .toLowerCase();
        const resolvedUsername = cleanedExisting || generateUsername(u.fullName, u.role);
        const defaultPass = DEFAULT_PASSWORDS[u.role];

        if (!isValidUsername(resolvedUsername)) {
          failed++;
          if (failureDetails.length < 8) {
            failureDetails.push(
              `${u.fullName} (${resolvedUsername || 'kosong'}): format username tidak valid — harus diawali gr_/ot_/sw_ (huruf kecil, angka, garis bawah)`
            );
          }
          continue;
        }

        if (!u.username || u.username !== resolvedUsername) {
          await adminSaveUser({
            uid: u.uid,
            username: resolvedUsername,
            fullName: u.fullName,
            role: u.role,
            classId: u.classId,
            className: u.className,
            parentUid: u.parentUid,
            parentName: u.parentName,
            teacherClassIds: u.teacherClassIds,
            linkedStudentIds: u.linkedStudentIds,
            studentNumber: u.studentNumber,
            nisn: u.nisn,
            birthPlaceDate: u.birthPlaceDate,
            employeeNo: u.employeeNo,
            isActive: u.isActive,
            isNew: false,
            allUsers: users,
            allClasses: classes,
          }).catch(() => {});
        } else {
          // Ensure a valid invitation exists (repair missing or orphaned claimed invitations so first login gets the right role & links)
          const invId = emailToInviteId(usernameToEmail(resolvedUsername));
          const inv = inviteById.get(invId);
          const invIsOrphanedClaim =
            Boolean(inv && inv.status === 'claimed' && inv.claimedByUid && !liveUidSet.has(inv.claimedByUid));
          const invRoleDrifted = Boolean(inv && inv.role !== u.role);
          const invMissing = !inv;
          if (invMissing || invIsOrphanedClaim || invRoleDrifted) {
            await adminRepairInvitationForUser({ user: u, username: resolvedUsername })
              .then(() => {
                repairedInvites++;
              })
              .catch(() => {});
          }
        }

        const res = await provisionPasswordAccount(resolvedUsername, defaultPass);
        if (res.status === 'disabled') {
          setAuthNotice(
            'Metode login Email/Password belum diaktifkan di Firebase Console (project: infra-bucksaw-4nn32). Buka Authentication → Sign-in method → Email/Password → Enable → Save, lalu klik kembali tombol ini.'
          );
          return;
        }
        if (res.status === 'created') {
          created++;
          // Jeda singkat agar tidak terkena batas rate-limit Firebase Auth saat aktivasi massal
          await new Promise((resolve) => setTimeout(resolve, 120));
        } else if (res.status === 'already_exists') {
          existingCount++;
        } else {
          failed++;
          if (failureDetails.length < 8) {
            failureDetails.push(`${resolvedUsername}: ${res.message}`);
          }
          if (res.code === 'auth/too-many-requests') {
            rateLimited = true;
            break;
          }
        }
      }

      if (rateLimited) {
        setAuthNotice(
          `Firebase Auth membatasi sementara pembuatan akun massal. ${created} akun baru sudah aktif, ${existingCount} sudah aktif sebelumnya. Tunggu 1–2 menit lalu klik kembali tombol aktivasi (disarankan klik "Aktifkan Login Orang Tua" agar langsung fokus ke akun orang tua).`
        );
      } else if (failureDetails.length > 0) {
        setAuthNotice(
          `Sebagian akun gagal diaktifkan (${failed} gagal): ${failureDetails.join(' | ')}${failed > failureDetails.length ? ` (+${failed - failureDetails.length} lainnya)` : ''}`
        );
      } else if (scope === 'orang_tua' && existingCount > 0 && created === 0) {
        setAuthNotice(
          `Semua ${existingCount} akun login orang tua sudah terdaftar di Firebase Auth${repairedInvites > 0 ? ` (${repairedInvites} tautan login otomatis diperbaiki)` : ''}. Jika ada orang tua yang tetap ditolak dengan pesan password salah, hapus akun email orang tua tersebut di Firebase Console (Authentication → Users) lalu klik kembali "Aktifkan Login Orang Tua" agar password kembali ke ot_123.`
        );
      } else {
        setAuthNotice(null);
      }

      await loadAdminData();
      const invitePart = repairedInvites > 0 ? `, ${repairedInvites} tautan login diperbaiki` : '';
      showToast(
        `Selesai: ${created} akun login baru diaktifkan, ${existingCount} sudah aktif${invitePart}${failed > 0 ? `, ${failed} gagal` : ''}.`
      );
    } catch {
      setErrorMsg('Terjadi kendala saat mengaktifkan akun login.');
    } finally {
      setProvisioningBatch(false);
    }
  };

  const handleProvisionAllUsers = () => handleProvisionUsers('all');

  const handleSaveReward = async () => {
    if (!editingReward || editingReward.rewardName.trim().length < 2) {
      setErrorMsg('Nama lencana minimal 2 karakter.');
      return;
    }
    try {
      await saveReward(editingReward);
      setEditingReward(null);
      await onRefreshGlobal();
      showToast('Lencana apresiasi berhasil disimpan.');
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menyimpan lencana.');
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const preview = await saveLocalPhoto('school_logo_main', file);
      setLocalLogoPreview(preview);
      setSettingsForm((prev) => ({ ...prev, hasLocalLogo: true }));
      showToast('Logo sekolah dimuat. Tekan "Simpan Identitas Sekolah" untuk menerapkan.');
    } catch {
      setErrorMsg('Gagal memproses berkas logo.');
    }
  };

  const handleRemoveLogo = async () => {
    await deleteLocalPhoto('school_logo_main');
    setLocalLogoPreview(null);
    setSettingsForm((prev) => ({ ...prev, hasLocalLogo: false, logoUrl: '' }));
  };

  const handleSaveSettings = async () => {
    if (settingsForm.schoolName.trim().length < 2) {
      setErrorMsg('Nama sekolah wajib diisi minimal 2 karakter.');
      return;
    }
    if (settingsForm.website.trim() && !settingsForm.website.trim().startsWith('https://')) {
      setErrorMsg('Website sekolah harus diawali https:// (atau kosongkan).');
      return;
    }
    if (settingsForm.logoUrl.trim() && !settingsForm.logoUrl.trim().startsWith('https://')) {
      setErrorMsg('Tautan logo sekolah harus diawali https:// (atau kosongkan).');
      return;
    }
    setSavingSettings(true);
    try {
      await updateSchoolSettings({
        adminUid: admin.uid,
        ...settingsForm,
        seededInitialData: settings?.seededInitialData,
      });
      await onRefreshGlobal();
      showToast('Identitas lengkap sekolah dan periode program berhasil disimpan.');
      scheduleAutoPushToSheets();
    } catch {
      setErrorMsg('Gagal menyimpan identitas sekolah.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSyncSettings = async () => {
    setSyncErrorMsg(null);
    setSyncResultMsg(null);
    setSyncWarnings([]);
    const cleanUrl = syncForm.webAppUrl.trim();
    if (!isValidAppsScriptWebAppUrl(cleanUrl)) {
      setSyncErrorMsg(
        'URL Web App harus kosong atau diawali https://script.google.com/macros/s/ dan berakhiran /exec.'
      );
      return;
    }
    setSyncBusy('save');
    try {
      const saved = await saveSheetsSyncConfig(admin.uid, {
        webAppUrl: cleanUrl,
        syncSecret: syncForm.syncSecret.trim(),
        autoSync: syncForm.autoSync,
      });
      setSyncConfig(saved);
      setSyncForm({
        webAppUrl: saved.webAppUrl,
        syncSecret: saved.syncSecret,
        autoSync: saved.autoSync,
      });
      showToast('Pengaturan sinkronisasi Google Sheets berhasil disimpan.');
    } catch (err) {
      setSyncErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan sinkronisasi.'
      );
    } finally {
      setSyncBusy('none');
    }
  };

  const handleTestSyncConnection = async () => {
    setSyncErrorMsg(null);
    setSyncResultMsg(null);
    setSyncWarnings([]);
    setSyncBusy('ping');
    try {
      const res = await testSheetsConnection(syncForm.webAppUrl, syncForm.syncSecret);
      if (res.counts) setRemoteSheetCounts(res.counts);
      const saved = await saveSheetsSyncConfig(admin.uid, {
        webAppUrl: syncForm.webAppUrl.trim(),
        syncSecret: syncForm.syncSecret.trim(),
        autoSync: syncForm.autoSync,
        spreadsheetName: res.spreadsheetName || '',
      });
      setSyncConfig(saved);
      setSyncResultMsg(
        `Terhubung ke Spreadsheet "${res.spreadsheetName || 'Google Sheets'}". Siap melakukan sinkronisasi dua arah.`
      );
    } catch (err) {
      setSyncErrorMsg(err instanceof Error ? err.message : 'Gagal terhubung ke Google Sheets.');
    } finally {
      setSyncBusy('none');
    }
  };

  const handleRunSyncAction = async (action: 'push' | 'pull' | 'mirror' | 'merge') => {
    setSyncErrorMsg(null);
    setSyncResultMsg(null);
    setSyncWarnings([]);
    setConfirmMirrorSheets(false);
    setSyncBusy(action);
    try {
      const cfg = {
        webAppUrl: syncForm.webAppUrl.trim(),
        syncSecret: syncForm.syncSecret.trim(),
        autoSync: syncForm.autoSync,
      };
      const result =
        action === 'push'
          ? await pushFirebaseToSheets(cfg, admin.uid, 'merge')
          : action === 'mirror'
            ? await mirrorSheetsToFirebase(cfg, admin.uid)
            : action === 'pull'
              ? await pullSheetsToFirebase(cfg, admin.uid, 'merge')
              : await syncBidirectional(cfg, admin.uid);

      if (result.counts) setRemoteSheetCounts(result.counts);
      setSyncResultMsg(result.summary);
      setSyncWarnings(result.warnings || []);

      const saved = await fetchSheetsSyncConfig().catch(() => null);
      if (saved) setSyncConfig(saved);

      if (action === 'pull' || action === 'mirror' || action === 'merge') {
        await Promise.all([onRefreshGlobal(), loadAdminData()]);
      }
      showToast(result.summary);
    } catch (err) {
      setSyncErrorMsg(
        err instanceof Error ? err.message : 'Sinkronisasi gagal dijalankan. Periksa URL dan token.'
      );
    } finally {
      setSyncBusy('none');
    }
  };

  const handleClearFirebaseData = async () => {
    setSyncErrorMsg(null);
    setSyncResultMsg(null);
    setSyncWarnings([]);
    setSyncBusy('clear');
    try {
      const res = await clearOperationalDataInFirebase(admin.uid, {
        includeThemesAndRewards: clearIncludeMaster,
      });
      setConfirmClearFirebase(false);
      setSyncResultMsg(res.summary);
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast(res.summary);
    } catch (err) {
      setSyncErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus sementara data di Firebase. Pastikan aturan Firestore terbaru sudah aktif.'
      );
    } finally {
      setSyncBusy('none');
    }
  };

  const handleClearReportsAndQueues = async () => {
    setErrorMsg(null);
    setClearingReports(true);
    try {
      const res = await clearReportsAndQueuesInFirebase();
      setConfirmClearReports(false);
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast(res.summary);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus data ringkasan & antrean di Firebase.'
      );
    } finally {
      setClearingReports(false);
    }
  };

  const claimedTargetUids = useMemo(
    () =>
      new Set(
        users
          .map((u) => u.linkedProfileUid)
          .filter((id): id is string => Boolean(id))
      ),
    [users]
  );

  // One canonical account per person: hide superseded pre-registered profile docs
  // once claimed by a live login account so counts, dropdowns, and tables never double.
  const canonicalUsers = useMemo(() => {
    const sorted = [...users].sort((a, b) => {
      const la = a.linkedProfileUid ? 1 : 0;
      const lb = b.linkedProfileUid ? 1 : 0;
      if (la !== lb) return lb - la;
      return (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0);
    });
    const seenRoleUsername = new Set<string>();
    return sorted.filter((u) => {
      if (claimedTargetUids.has(u.uid) && u.uid !== admin.uid) return false;
      const un = (u.username || '').trim().toLowerCase();
      if (un) {
        const key = `${u.role}:${un}`;
        if (seenRoleUsername.has(key)) return false;
        seenRoleUsername.add(key);
      }
      return true;
    });
  }, [users, claimedTargetUids, admin.uid]);

  const duplicateProfileCount = users.length - canonicalUsers.length;

  const teachersList = useMemo(() => canonicalUsers.filter((u) => u.role === 'guru'), [canonicalUsers]);
  const studentsList = useMemo(() => canonicalUsers.filter((u) => u.role === 'siswa'), [canonicalUsers]);
  const activeStudentsList = useMemo(
    () => studentsList.filter((u) => u.isActive !== false),
    [studentsList]
  );
  const activeStudentUids = useMemo(() => {
    const set = new Set<string>();
    for (const u of activeStudentsList) {
      set.add(u.uid);
      if (u.linkedProfileUid) set.add(u.linkedProfileUid);
    }
    return set;
  }, [activeStudentsList]);
  const activeReports = useMemo(
    () => reports.filter((r) => activeStudentUids.has(r.studentUid)),
    [reports, activeStudentUids]
  );
  const inactiveReportCount = reports.length - activeReports.length;
  const parentsList = useMemo(() => canonicalUsers.filter((u) => u.role === 'orang_tua'), [canonicalUsers]);

  const inviteByTargetUid = useMemo(() => {
    const map = new Map<string, AccountInvitation>();
    for (const inv of invitations) {
      map.set(inv.targetProfileUid, inv);
    }
    return map;
  }, [invitations]);

  const handleOpenUserDetail = async (u: UserProfile) => {
    setEditingUser(null);
    setConfirmDeleteUser(null);
    if (detailUser?.uid === u.uid) {
      setDetailUser(null);
      setDetailContact(null);
      return;
    }
    setDetailUser(u);
    setDetailContact(null);
    const contact = await getUserContactPrivate(u.uid).catch(() => null);
    setDetailContact(contact);
  };

  const handleToggleUserActive = async (u: UserProfile) => {
    setErrorMsg(null);
    try {
      await adminToggleUserActive({
        uid: u.uid,
        adminUid: admin.uid,
        isActive: !u.isActive,
        allUsers: users,
      });
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      if (detailUser?.uid === u.uid) {
        setDetailUser({ ...u, isActive: !u.isActive });
      }
      showToast(
        !u.isActive
          ? `Akun ${u.fullName} berhasil diaktifkan kembali.`
          : `Akun ${u.fullName} dinonaktifkan.`
      );
      scheduleAutoPushToSheets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    }
  };

  const handleConfirmDeleteUser = async (target: UserProfile) => {
    setDeletingUser(true);
    setErrorMsg(null);
    try {
      await adminDeleteUser({
        uid: target.uid,
        adminUid: admin.uid,
        allUsers: users,
        allClasses: classes,
        allInvitations: invitations,
      });
      setConfirmDeleteUser(null);
      if (detailUser?.uid === target.uid) {
        setDetailUser(null);
        setDetailContact(null);
      }
      if (editingUser?.uid === target.uid) {
        setEditingUser(null);
      }
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast(`Akun ${target.fullName} berhasil dihapus dan semua koneksinya dilepaskan.`);
      scheduleAutoPushToSheets();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun pengguna.');
    } finally {
      setDeletingUser(false);
    }
  };

  const handleConsolidateDuplicates = async () => {
    setConsolidatingDuplicates(true);
    setErrorMsg(null);
    try {
      const res = await adminConsolidateDuplicateProfiles({
        adminUid: admin.uid,
        allUsers: users,
        allClasses: classes,
        allInvitations: invitations,
      });
      await Promise.all([onRefreshGlobal(), loadAdminData()]);
      showToast(
        res.deletedDocs > 0
          ? `Berhasil menggabungkan ${res.mergedPairs} akun dan menghapus ${res.deletedDocs} dokumen duplikat di Firebase.`
          : 'Tidak ada dokumen akun duplikat yang perlu digabungkan.'
      );
      scheduleAutoPushToSheets();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menggabungkan dokumen akun duplikat.'
      );
    } finally {
      setConsolidatingDuplicates(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return canonicalUsers.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userStatusFilter === 'active' && !u.isActive) return false;
      if (userStatusFilter === 'inactive' && u.isActive) return false;
      if (q) {
        const hay = [
          u.fullName,
          u.username || '',
          u.className || '',
          u.parentName || '',
          u.studentNumber || '',
          u.nisn || '',
          u.birthPlaceDate || '',
          u.employeeNo || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [canonicalUsers, userRoleFilter, userStatusFilter, userSearch]);

  const filteredReports = useMemo(() => {
    return activeReports.filter((r) => {
      if (classFilter !== 'all' && r.classId !== classFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      return true;
    });
  }, [activeReports, classFilter, statusFilter]);

  const chartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of filteredReports) {
      if (r.status === 'draft') continue;
      map.set(r.themeName, (map.get(r.themeName) || 0) + 1);
    }
    return Array.from(map.entries()).map(([tema, jumlah]) => ({
      tema: tema.replace(/^Aku\s+/i, ''),
      jumlah,
    }));
  }, [filteredReports]);

  const completeness = calculateSchoolCompleteness(settingsForm);
  const approvedTotal = activeReports.filter((r) => r.status === 'approved').length;
  const submittedTotal = activeReports.filter((r) => r.status !== 'draft').length;
  const verifyRate = submittedTotal > 0 ? Math.round((approvedTotal / submittedTotal) * 100) : 0;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6">
      <SchoolLetterhead
        settings={settings}
        reportTitle="Rekapitulasi Program TURI TUKAN (Satu Hari Satu Kebaikan)"
        subtitle={`Tahun Ajaran ${settings?.academicYear || '2026/2027'} · Semester ${settings?.semester || 'Ganjil'}`}
        printOnly
      />

      {toast && (
        <div
          role="status"
          className="mb-5 px-4 py-3 rounded-lg bg-[#EFF8F3] border border-[#B0DCC4] text-sm text-[#0F5132] flex items-center gap-2 no-print"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mb-5 px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] no-print">
          {errorMsg}
        </div>
      )}

      {themes.length === 0 && (
        <div className="mb-6 bg-white border border-[#B0DCC4] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <h2 className="text-base font-bold text-[#0F5132]">
              Siapkan Data Awal Program TURI TUKAN
            </h2>
            <p className="text-sm text-[#506159] mt-1">
              Tambahkan identitas sekolah, 6 tema harian (Senin–Sabtu), 2 kelas, akun guru, siswa, dan orang tua yang sudah saling terkoneksi otomatis.
            </p>
          </div>
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Menyiapkan...' : 'Isi Data Awal Sekolah'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 no-print">
          <div className="bg-white border border-[#E1E8E4] rounded-xl p-4 space-y-4">
            <div className="px-2 pb-3 border-b border-[#E1E8E4]">
              <p className="text-xs text-[#506159]">Admin Sekolah</p>
              <p className="text-sm font-bold text-[#14201B] mt-0.5 truncate">
                {settings?.schoolName || 'SDN Harapan Nusantara'}
              </p>
              <p className="text-xs text-[#506159] mt-0.5">
                {settings?.npsn ? `NPSN ${settings.npsn} · ` : ''}
                {settings?.academicYear || '2026/2027'}
              </p>
            </div>

            <nav className="space-y-1">
              {[
                { id: 'ringkasan' as const, label: 'Monitoring & Rekap' },
                { id: 'pengguna' as const, label: 'Akun & Koneksi User' },
                { id: 'kelas' as const, label: 'Rombongan Belajar' },
                { id: 'tema' as const, label: 'Tema & Jadwal' },
                { id: 'lencana' as const, label: 'Lencana Apresiasi' },
                { id: 'identitas' as const, label: `Identitas Sekolah (${completeness.percent}%)` },
                { id: 'sinkron' as const, label: 'Sinkronisasi Sheets' },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#EFF8F3] text-[#0F5132]'
                      : 'text-[#506159] hover:bg-[#F6F8F7] hover:text-[#14201B]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>
        </aside>

        <section className="lg:col-span-9 space-y-6">
          {/* ---------- RINGKASAN & REKAP ---------- */}
          {tab === 'ringkasan' && (
            <div className="space-y-6">
              {inactiveReportCount > 0 && (
                <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap items-center justify-between gap-3 no-print">
                  <p className="text-xs text-[#92400E] leading-relaxed">
                    Ditemukan <strong>{inactiveReportCount}</strong> data laporan/antrean dari siswa yang sudah tidak aktif atau terhapus. Data tersebut disembunyikan dari ringkasan &amp; antrean kelas, dan dapat dihapus permanen dari Firebase.
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfirmClearReports(true)}
                    disabled={clearingReports}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FECACA] bg-white text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Ringkasan &amp; Antrean
                  </button>
                </div>
              )}

              {confirmClearReports && (
                <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-3 no-print">
                  <p className="text-xs text-[#991B1B] font-medium leading-relaxed max-w-2xl">
                    Yakin ingin menghapus seluruh data ringkasan &amp; antrean <strong>semua kelas</strong> di Firebase ({reports.length} laporan beserta riwayat verifikasi guru, konfirmasi orang tua, lencana siswa, dan notifikasi)? Data akun user, kelas, tema, master lencana, dan identitas sekolah <strong>tetap aman</strong>.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClearReports(false)}
                      disabled={clearingReports}
                      className="px-3.5 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={handleClearReportsAndQueues}
                      disabled={clearingReports}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#991B1B] text-white text-xs font-semibold hover:bg-[#7F1D1D] disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {clearingReports ? 'Menghapus...' : 'Ya, Hapus Semua'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Siswa Aktif</p>
                  <p className="text-2xl font-bold text-[#14201B] mt-1 tabular-nums">
                    {activeStudentsList.length}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Kelas Aktif</p>
                  <p className="text-2xl font-bold text-[#14201B] mt-1 tabular-nums">
                    {classes.filter((c) => c.isActive).length}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Total Laporan Masuk</p>
                  <p className="text-2xl font-bold text-[#14201B] mt-1 tabular-nums">
                    {submittedTotal}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Terverifikasi</p>
                  <p className="text-2xl font-bold text-[#0F5132] mt-1 tabular-nums">
                    {verifyRate}%
                  </p>
                </div>
              </div>

              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6 print-clean">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#14201B]">Sebaran Laporan per Tema</h2>
                    <p className="text-xs text-[#506159] mt-0.5">
                      Evaluasi program tanpa pemeringkatan publik antarsiswa.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <select
                      value={classFilter}
                      onChange={(e) => setClassFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-[#D4DFD9] text-xs bg-white"
                    >
                      <option value="all">Semua Kelas</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          Kelas {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-[#D4DFD9] text-xs bg-white"
                    >
                      <option value="all">Semua Status</option>
                      <option value="submitted">Menunggu Verifikasi</option>
                      <option value="approved">Disetujui</option>
                      <option value="revision">Perlu Perbaikan</option>
                    </select>
                    <button
                      onClick={() => exportReportsToCsv(filteredReports, 'rekap_sekolah_turi_tukan')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#146C43] text-white text-xs font-medium hover:bg-[#0F5132] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Excel (CSV)
                    </button>
                    <button
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DFD9] text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Cetak PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearReports(true)}
                      disabled={clearingReports}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus Ringkasan &amp; Antrean
                    </button>
                  </div>
                </div>

                {chartData.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#506159]">
                    Belum ada laporan untuk divisualisasikan.
                  </div>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E1E8E4" vertical={false} />
                        <XAxis dataKey="tema" tick={{ fontSize: 12, fill: '#506159' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#506159' }} />
                        <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E1E8E4', fontSize: 12 }} />
                        <Bar dataKey="jumlah" name="Laporan" fill="#146C43" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#E1E8E4] rounded-xl overflow-hidden print-clean">
                <div className="px-5 py-4 border-b border-[#E1E8E4]">
                  <h3 className="text-base font-bold text-[#14201B]">Rekap Laporan Lintas Kelas</h3>
                </div>
                {loading ? (
                  <div className="p-8 text-center text-sm text-[#506159]">Memuat rekap...</div>
                ) : filteredReports.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#506159]">
                    Belum ada laporan pada filter terpilih.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#F6F8F7] border-b border-[#E1E8E4] text-xs font-medium text-[#506159]">
                        <tr>
                          <th className="px-5 py-3">Tanggal</th>
                          <th className="px-4 py-3">Siswa</th>
                          <th className="px-4 py-3">Kelas</th>
                          <th className="px-4 py-3">Tema</th>
                          <th className="px-5 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E1E8E4]">
                        {filteredReports.slice(0, 30).map((r) => (
                          <tr key={r.id}>
                            <td className="px-5 py-3 text-[#506159] tabular-nums whitespace-nowrap">
                              {formatShortDate(r.activityDate)}
                            </td>
                            <td className="px-4 py-3 font-medium text-[#14201B]">{r.studentName}</td>
                            <td className="px-4 py-3 text-[#506159]">{r.className}</td>
                            <td className="px-4 py-3 text-[#14201B]">{r.themeName}</td>
                            <td className="px-5 py-3">
                              <StatusText status={r.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <SchoolSignatureBlock settings={settings} />
            </div>
          )}

          {/* ---------- AKUN & KONEKSI OTOMATIS ---------- */}
          {tab === 'pengguna' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#14201B]">
                    Akun Pengguna & Koneksi Otomatis
                  </h2>
                  <p className="text-xs text-[#506159] mt-0.5 max-w-2xl leading-relaxed">
                    Gunakan awalan username <code className="font-mono text-[#0F5132]">gr_</code> (guru),{' '}
                    <code className="font-mono text-[#0F5132]">ot_</code> (orang tua), dan{' '}
                    <code className="font-mono text-[#0F5132]">sw_</code> (siswa) dengan password default{' '}
                    <code className="font-mono text-[#0F5132]">gr_123</code>,{' '}
                    <code className="font-mono text-[#0F5132]">ot_123</code>, dan{' '}
                    <code className="font-mono text-[#0F5132]">sw_123</code>. Saat pengguna login, peran dan koneksi kelas/anak otomatis aktif.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleProvisionUsers('orang_tua')}
                    disabled={provisioningBatch}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#B0DCC4] bg-[#EFF8F3] text-[#0F5132] text-xs font-semibold hover:bg-[#D6EDE0] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4" />
                    {provisioningBatch ? 'Mengaktifkan...' : 'Aktifkan Login Orang Tua'}
                  </button>
                  <button
                    onClick={handleProvisionAllUsers}
                    disabled={provisioningBatch}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4DFD9] bg-white text-[#14201B] text-xs font-semibold hover:bg-[#F6F8F7] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4" />
                    {provisioningBatch ? 'Mengaktifkan...' : 'Aktifkan Semua User'}
                  </button>
                  <button
                    onClick={() => {
                      setShowUserPassword(false);
                      setEditingUser({
                        uid: '',
                        username: '',
                        password: DEFAULT_PASSWORDS.siswa,
                        fullName: '',
                        role: 'siswa',
                        email: '',
                        phone: '',
                        classId: classes[0]?.id || 'class_iv',
                        parentUid: '',
                        teacherClassIds: [],
                        linkedStudentIds: [],
                        studentNumber: '',
                        nisn: '',
                        birthPlaceDate: '',
                        employeeNo: '',
                        isActive: true,
                        isNew: true,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Akun User
                  </button>
                </div>
              </div>

              {authNotice && (
                <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
                  {authNotice}
                </div>
              )}

              {confirmDeleteUser && (
                <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#991B1B] leading-relaxed">
                    Yakin ingin menghapus akun <strong>{confirmDeleteUser.fullName}</strong> (
                    <span className="font-mono">{confirmDeleteUser.username || confirmDeleteUser.uid}</span>
                    )? Semua tautan kelas, guru, dan orang tua akan otomatis dilepaskan.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUser(null)}
                      disabled={deletingUser}
                      className="px-3 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmDeleteUser(confirmDeleteUser)}
                      disabled={deletingUser}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#991B1B] text-white text-xs font-semibold hover:bg-[#7F1D1D] disabled:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deletingUser ? 'Menghapus...' : 'Ya, Hapus Permanen'}
                    </button>
                  </div>
                </div>
              )}

              {(() => {
                const nameCounts = new Map<string, { label: string; count: number }>();
                for (const u of canonicalUsers) {
                  const key = `${u.role}:${u.fullName.trim().toLowerCase()}`;
                  const prev = nameCounts.get(key);
                  if (prev) prev.count += 1;
                  else nameCounts.set(key, { label: u.fullName.trim(), count: 1 });
                }
                const manualDuplicates = Array.from(nameCounts.values()).filter((x) => x.count > 1);
                if (duplicateProfileCount === 0 && manualDuplicates.length === 0) return null;
                return (
                  <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-[240px]">
                      {duplicateProfileCount > 0 && (
                        <p>
                          <strong>Terdeteksi {duplicateProfileCount} dokumen profil lama ganda di Firebase.</strong>{' '}
                          Di tabel ini sudah otomatis disatukan menjadi 1 akun per orang. Klik tombol di samping untuk menggabungkan tautan kelas/orang tua dan menghapus dokumen ganda lama di Firebase secara permanen.
                        </p>
                      )}
                      {manualDuplicates.length > 0 && (
                        <p>
                          <strong>Terdeteksi nama akun sama:</strong>{' '}
                          {manualDuplicates.map((d) => `${d.label} (${d.count})`).join(', ')}. Periksa username/UID pada tabel di bawah bila berbeda orang.
                        </p>
                      )}
                    </div>
                    {duplicateProfileCount > 0 && (
                      <button
                        type="button"
                        disabled={consolidatingDuplicates}
                        onClick={handleConsolidateDuplicates}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#92400E] text-white text-xs font-semibold hover:bg-[#78350F] disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${consolidatingDuplicates ? 'animate-spin' : ''}`} />
                        {consolidatingDuplicates ? 'Menggabungkan...' : 'Gabungkan & Hapus Duplikat'}
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Search, Role & Status Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-4 h-4 text-[#506159] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Cari nama, username, NIS, NIP, kelas..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4DFD9] bg-white text-xs"
                    />
                  </div>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                    className="px-3 py-2 rounded-lg border border-[#D4DFD9] bg-white text-xs text-[#14201B]"
                  >
                    <option value="all">Semua Status</option>
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EBF1EE] rounded-lg w-fit">
                  {[
                    { id: 'all' as const, label: `Semua (${canonicalUsers.length})` },
                    { id: 'siswa' as const, label: `Siswa (${studentsList.length})` },
                    { id: 'guru' as const, label: `Guru (${teachersList.length})` },
                    { id: 'orang_tua' as const, label: `Orang Tua (${parentsList.length})` },
                    { id: 'admin' as const, label: 'Admin' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setUserRoleFilter(f.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        userRoleFilter === f.id
                          ? 'bg-white text-[#0F5132] shadow-sm'
                          : 'text-[#506159]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {detailUser && (() => {
                const detailReports = reports.filter(
                  (r) =>
                    r.studentUid === detailUser.uid ||
                    (Boolean(detailUser.linkedProfileUid) &&
                      r.studentUid === detailUser.linkedProfileUid)
                );
                const detailClass = classes.find((c) => c.id === detailUser.classId);
                const guruClassNames = classes
                  .filter((c) => (detailUser.teacherClassIds || []).includes(c.id))
                  .map((c) => `Kelas ${c.name}`);
                const guruStudentCount = studentsList.filter((s) =>
                  (detailUser.teacherClassIds || []).includes(s.classId || '')
                ).length;
                const parentKids = getEffectiveParentKids(detailUser).map(
                  (s) => `${s.fullName} (Kelas ${s.className || '-'})`
                );
                const isSelf = detailUser.uid === admin.uid;

                return (
                  <div className="bg-[#EFF8F3] border border-[#B0DCC4] rounded-xl p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#146C43]">
                          Detail Akun · {ROLE_LABELS[detailUser.role]}
                        </p>
                        <h3 className="text-base font-bold text-[#14201B] mt-0.5">
                          {detailUser.fullName}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailUser(null);
                          setDetailContact(null);
                        }}
                        className="px-3 py-1 rounded-lg border border-[#B0DCC4] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                      >
                        Tutup
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#506159]">
                      <div>
                        Username:{' '}
                        <strong className="font-mono text-[#14201B]">
                          {detailUser.username || generateUsername(detailUser.fullName, detailUser.role)}
                        </strong>
                      </div>
                      <div>
                        Status:{' '}
                        <strong className={detailUser.isActive ? 'text-[#0F5132]' : 'text-[#991B1B]'}>
                          {detailUser.isActive ? 'Aktif' : 'Nonaktif'}
                        </strong>
                      </div>
                      <div>Email: <span className="text-[#14201B]">{detailContact?.email || '-'}</span></div>
                      <div>Telepon: <span className="text-[#14201B]">{detailContact?.phone || '-'}</span></div>
                      {detailUser.role === 'siswa' && (
                        <>
                          <div>NIS: <span className="text-[#14201B]">{detailUser.studentNumber || '-'}</span></div>
                          <div>NISN: <span className="text-[#14201B] font-mono">{detailUser.nisn || '-'}</span></div>
                          <div className="sm:col-span-2">
                            Tempat/Tgl. Lahir:{' '}
                            <span className="text-[#14201B]">{detailUser.birthPlaceDate || '-'}</span>
                          </div>
                          <div>
                            Kelas: <span className="text-[#14201B]">Kelas {detailUser.className || '-'}</span>
                            {' '}(Wali: {detailClass?.teacherName || 'Belum ada'})
                          </div>
                          <div>Orang Tua: <span className="text-[#14201B]">{detailUser.parentName || 'Belum tertaut'}</span></div>
                          <div>
                            Laporan: <strong className="text-[#14201B]">{detailReports.length}</strong> (
                            {detailReports.filter((r) => r.status === 'approved').length} disetujui)
                          </div>
                        </>
                      )}
                      {detailUser.role === 'guru' && (
                        <>
                          <div>NIP / NUPTK: <span className="text-[#14201B]">{detailUser.employeeNo || '-'}</span></div>
                          <div>
                            Kelas Diampu: <span className="text-[#14201B]">{guruClassNames.join(', ') || 'Belum ditugaskan'}</span> ({guruStudentCount} siswa)
                          </div>
                        </>
                      )}
                      {detailUser.role === 'orang_tua' && (
                        <div className="sm:col-span-2">
                          Anak Tertaut: <span className="text-[#14201B]">{parentKids.join(', ') || 'Belum tertaut'}</span>
                        </div>
                      )}
                      <div>UID: <span className="font-mono text-[#14201B]">{detailUser.uid}</span></div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#D6EDE0]">
                      <button
                        type="button"
                        onClick={() => openEditUser(detailUser)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleUserActive(detailUser)}
                            className="px-3 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                          >
                            {detailUser.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(detailUser)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#991B1B] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Hapus
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {editingUser && (
                <div className="bg-white border border-[#B0DCC4] rounded-xl p-6 space-y-5">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E1E8E4]">
                    <h3 className="text-base font-bold text-[#14201B]">
                      {editingUser.isNew
                        ? 'Buat Akun Pengguna Baru'
                        : `Kelola Akun: ${editingUser.fullName}`}
                    </h3>
                    <span className="text-xs text-[#146C43] inline-flex items-center gap-1">
                      <Link2 className="w-3.5 h-3.5" />
                      Sinkronisasi Otomatis Aktif
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Lengkap <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        type="text"
                        value={editingUser.fullName}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setEditingUser({
                            ...editingUser,
                            fullName: nextName,
                            username: editingUser.isNew
                              ? nextName.trim()
                                ? generateUsername(nextName, editingUser.role)
                                : ''
                              : editingUser.username,
                          });
                        }}
                        maxLength={LIMITS.FULL_NAME_MAX}
                        placeholder="Misal: Ahmad Fajar"
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Peran Akun
                      </label>
                      <select
                        value={editingUser.role}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          setEditingUser({
                            ...editingUser,
                            role: nextRole,
                            username: editingUser.fullName.trim()
                              ? generateUsername(editingUser.fullName, nextRole)
                              : ROLE_PREFIXES[nextRole],
                            password: DEFAULT_PASSWORDS[nextRole],
                          });
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="siswa">Siswa (kode sw_)</option>
                        <option value="guru">Guru (kode gr_)</option>
                        <option value="orang_tua">Orang Tua / Wali (kode ot_)</option>
                        <option value="admin">Admin Sekolah (kode adm_)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Username Login (awalan {ROLE_PREFIXES[editingUser.role]})
                      </label>
                      <input
                        type="text"
                        value={editingUser.username}
                        onChange={(e) =>
                          setEditingUser({ ...editingUser, username: e.target.value })
                        }
                        maxLength={50}
                        placeholder={`Contoh: ${ROLE_PREFIXES[editingUser.role]}nama`}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Password Login (default: {DEFAULT_PASSWORDS[editingUser.role]})
                      </label>
                      <div className="relative">
                        <input
                          type={showUserPassword ? 'text' : 'password'}
                          value={editingUser.password}
                          onChange={(e) =>
                            setEditingUser({ ...editingUser, password: e.target.value })
                          }
                          placeholder={DEFAULT_PASSWORDS[editingUser.role]}
                          className="w-full px-3 py-2 pr-10 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowUserPassword((prev) => !prev)}
                          aria-label={showUserPassword ? 'Sembunyikan password' : 'Lihat password'}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-[#506159] hover:text-[#0F5132] cursor-pointer"
                        >
                          {showUserPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Email Akun Google (opsional)
                      </label>
                      <input
                        type="email"
                        value={editingUser.email}
                        onChange={(e) =>
                          setEditingUser({ ...editingUser, email: e.target.value })
                        }
                        maxLength={LIMITS.EMAIL_MAX}
                        placeholder="nama@gmail.com"
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        No. Telepon / WhatsApp (privat)
                      </label>
                      <input
                        type="tel"
                        value={editingUser.phone}
                        onChange={(e) =>
                          setEditingUser({ ...editingUser, phone: e.target.value })
                        }
                        maxLength={LIMITS.PHONE_MAX}
                        placeholder="08xxxxxxxxxx"
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>

                    {editingUser.role === 'siswa' && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            Kelas (otomatis terhubung ke Wali Kelas)
                          </label>
                          <select
                            value={editingUser.classId}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, classId: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                          >
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                Kelas {c.name} — Guru: {c.teacherName || 'Belum ditugaskan'}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            Orang Tua / Wali (otomatis tertaut dua arah)
                          </label>
                          <select
                            value={editingUser.parentUid}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, parentUid: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                          >
                            <option value="">-- Belum ditautkan --</option>
                            {parentsList.map((p) => (
                              <option key={p.uid} value={p.uid}>
                                {p.fullName}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            Nomor Induk Siswa (NIS)
                          </label>
                          <input
                            type="text"
                            value={editingUser.studentNumber}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, studentNumber: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            NISN
                          </label>
                          <input
                            type="text"
                            maxLength={20}
                            value={editingUser.nisn}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, nisn: e.target.value })
                            }
                            placeholder="Contoh: 0154829101"
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            Tempat/Tgl. Lahir
                          </label>
                          <input
                            type="text"
                            maxLength={80}
                            value={editingUser.birthPlaceDate}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, birthPlaceDate: e.target.value })
                            }
                            placeholder="Contoh: Bandung, 14 Mei 2016"
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                          />
                        </div>
                      </>
                    )}

                    {editingUser.role === 'guru' && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-[#506159] mb-1">
                            NIP / NUPTK
                          </label>
                          <input
                            type="text"
                            value={editingUser.employeeNo}
                            onChange={(e) =>
                              setEditingUser({ ...editingUser, employeeNo: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-[#506159] mb-2">
                            Kelas yang Diampu (seluruh siswa di kelas otomatis masuk ke daftar guru ini)
                          </label>
                          <div className="flex flex-wrap gap-4 p-3 rounded-lg bg-[#F6F8F7] border border-[#E1E8E4]">
                            {classes.map((c) => {
                              const checked = editingUser.teacherClassIds.includes(c.id);
                              const countKids = studentsList.filter((s) => s.classId === c.id).length;
                              return (
                                <label key={c.id} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? editingUser.teacherClassIds.filter((id) => id !== c.id)
                                        : [...editingUser.teacherClassIds, c.id];
                                      setEditingUser({ ...editingUser, teacherClassIds: next });
                                    }}
                                    className="accent-[#146C43]"
                                  />
                                  Kelas {c.name} ({countKids} siswa)
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {editingUser.role === 'orang_tua' && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#506159] mb-2">
                          Tautkan Anak (Siswa) — saat orang tua login, laporan anak ini otomatis tampil untuk dikonfirmasi
                        </label>
                        <div className="flex flex-wrap gap-4 p-3 rounded-lg bg-[#F6F8F7] border border-[#E1E8E4]">
                          {studentsList.length === 0 ? (
                            <span className="text-xs text-[#506159]">Belum ada data siswa.</span>
                          ) : (
                            studentsList.map((s) => {
                              const checked = editingUser.linkedStudentIds.includes(s.uid);
                              return (
                                <label key={s.uid} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? editingUser.linkedStudentIds.filter((id) => id !== s.uid)
                                        : [...editingUser.linkedStudentIds, s.uid];
                                      setEditingUser({ ...editingUser, linkedStudentIds: next });
                                    }}
                                    className="accent-[#146C43]"
                                  />
                                  {s.fullName} (Kelas {s.className || '-'})
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-sm cursor-pointer sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={editingUser.isActive}
                        onChange={(e) =>
                          setEditingUser({ ...editingUser, isActive: e.target.checked })
                        }
                        className="accent-[#146C43]"
                      />
                      Akun aktif
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setEditingUser(null)}
                      className="px-4 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      onClick={handleSaveUser}
                      disabled={savingUser}
                      className="px-5 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] disabled:opacity-60 cursor-pointer"
                    >
                      {savingUser ? 'Menyimpan...' : 'Simpan & Sinkronkan Koneksi'}
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E1E8E4] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F6F8F7] border-b border-[#E1E8E4] text-xs font-medium text-[#506159]">
                      <tr>
                        <th className="px-5 py-3">Nama & Akun</th>
                        <th className="px-4 py-3">Peran</th>
                        <th className="px-4 py-3">Koneksi Otomatis</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E8E4]">
                      {filteredUsers.map((u) => {
                        const invite = inviteByTargetUid.get(u.uid);
                        const studentClass = classes.find((c) => c.id === u.classId);
                        const guruClasses = classes.filter((c) =>
                          (u.teacherClassIds || []).includes(c.id)
                        );
                        const guruStudentCount = studentsList.filter((s) =>
                          (u.teacherClassIds || []).includes(s.classId || '')
                        ).length;
                        const parentKids = getEffectiveParentKids(u);

                        return (
                          <tr key={u.uid} className={!u.isActive ? 'opacity-60' : ''}>
                            <td className="px-5 py-3.5">
                              <p className="font-medium text-[#14201B]">
                                {u.fullName}
                                {u.linkedProfileUid && (
                                  <span className="ml-2 text-[11px] font-medium text-[#0F5132] bg-[#EFF8F3] border border-[#B0DCC4] rounded px-1.5 py-0.5 align-middle">
                                    Akun Login
                                  </span>
                                )}
                                {users.some((other) => other.linkedProfileUid === u.uid) && (
                                  <span className="ml-2 text-[11px] font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded px-1.5 py-0.5 align-middle">
                                    Profil Awal (Sudah Diklaim)
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-[#506159] mt-0.5 font-mono">
                                {u.username || generateUsername(u.fullName, u.role)}
                                <span className="font-sans text-[#708279]">
                                  {' · pass default: '}
                                  <span className="font-mono">{DEFAULT_PASSWORDS[u.role]}</span>
                                  {invite ? (invite.status === 'claimed' ? ' · Sudah login' : ' · Siap login') : ''}
                                </span>
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-[#506159] whitespace-nowrap">
                              {ROLE_LABELS[u.role]}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-[#506159] leading-relaxed">
                              {u.role === 'siswa' && (
                                <span>
                                  Kelas {u.className || '-'} · Guru:{' '}
                                  <strong className="text-[#14201B] font-medium">
                                    {studentClass?.teacherName || 'Belum ada'}
                                  </strong>
                                  <br />
                                  Ortu:{' '}
                                  <strong className="text-[#14201B] font-medium">
                                    {u.parentName || 'Belum tertaut'}
                                  </strong>
                                </span>
                              )}
                              {u.role === 'guru' && (
                                <span>
                                  Kelas:{' '}
                                  <strong className="text-[#14201B] font-medium">
                                    {guruClasses.map((c) => c.name).join(', ') || 'Belum ditugaskan'}
                                  </strong>
                                  <br />
                                  <span className="tabular-nums">{guruStudentCount} siswa otomatis terhubung</span>
                                </span>
                              )}
                              {u.role === 'orang_tua' && (
                                <span>
                                  Anak:{' '}
                                  <strong className="text-[#14201B] font-medium">
                                    {parentKids.map((k) => `${k.fullName} (${k.className || '-'})`).join(', ') ||
                                      'Belum tertaut'}
                                  </strong>
                                </span>
                              )}
                              {u.role === 'admin' && <span>Akses penuh seluruh sekolah</span>}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-[#506159] whitespace-nowrap">
                              {u.isActive ? 'Aktif' : 'Nonaktif'}
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenUserDetail(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Detail
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditUser(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#B0DCC4] bg-[#EFF8F3] text-xs font-medium text-[#0F5132] hover:bg-[#D6EDE0] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" /> Edit
                                </button>
                                {u.uid !== admin.uid && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUser(u)}
                                    aria-label={`Hapus ${u.fullName}`}
                                    className="inline-flex items-center p-1.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredUsers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-xs text-[#506159]">
                            Tidak ada akun yang cocok dengan pencarian atau filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ---------- KELAS ---------- */}
          {tab === 'kelas' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-bold text-[#14201B]">Rombongan Belajar</h2>
                  <p className="text-xs text-[#506159] mt-0.5">
                    Menugaskan wali kelas otomatis menghubungkan seluruh siswa kelas tersebut ke akun guru.
                  </p>
                </div>
                <button
                  onClick={() =>
                    setEditingClass({
                      name: '',
                      gradeLevel: 4,
                      academicYear: settings?.academicYear || '2026/2027',
                      teacherUid: '',
                      previousTeacherUid: '',
                      isActive: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Kelas
                </button>
              </div>

              {editingClass && (
                <div className="bg-white border border-[#B0DCC4] rounded-xl p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Kelas
                      </label>
                      <input
                        type="text"
                        value={editingClass.name}
                        onChange={(e) => setEditingClass({ ...editingClass, name: e.target.value })}
                        placeholder="Misal: V A"
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Tingkat (1–6)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={editingClass.gradeLevel}
                        onChange={(e) =>
                          setEditingClass({ ...editingClass, gradeLevel: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Tahun Ajaran
                      </label>
                      <input
                        type="text"
                        value={editingClass.academicYear}
                        onChange={(e) =>
                          setEditingClass({ ...editingClass, academicYear: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Wali Kelas (sinkron otomatis)
                      </label>
                      <select
                        value={editingClass.teacherUid}
                        onChange={(e) =>
                          setEditingClass({ ...editingClass, teacherUid: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="">-- Pilih Guru --</option>
                        {teachersList.map((g) => (
                          <option key={g.uid} value={g.uid}>
                            {g.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setEditingClass(null)}
                      className="px-4 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      onClick={handleSaveClass}
                      className="px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold cursor-pointer"
                    >
                      Simpan & Hubungkan Guru
                    </button>
                  </div>
                </div>
              )}

              {(() => {
                const nameCounts = new Map<string, { label: string; count: number }>();
                for (const c of classes) {
                  const key = c.name.trim().toLowerCase();
                  const prev = nameCounts.get(key);
                  if (prev) prev.count += 1;
                  else nameCounts.set(key, { label: c.name.trim(), count: 1 });
                }
                const duplicates = Array.from(nameCounts.values()).filter((x) => x.count > 1);
                if (duplicates.length === 0) return null;
                return (
                  <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
                    <strong>Terdeteksi nama kelas ganda:</strong>{' '}
                    {duplicates.map((d) => `Kelas ${d.label} (${d.count})`).join(', ')}. Hapus kartu lama atau duplikat (misalnya <span className="font-mono">class_iv_a</span> / <span className="font-mono">class_iv_b</span>) agar jumlah kelas sama dengan Google Sheets. Siswa dapat langsung dipindahkan ke kelas aktif yang tepat saat menghapus.
                  </div>
                );
              })()}

              {confirmDeleteClass && (() => {
                const affectedStudents = studentsList.filter((s) => s.classId === confirmDeleteClass.id);
                const affectedReports = reports.filter((r) => r.classId === confirmDeleteClass.id);
                const targetOptions = classes.filter((c) => c.id !== confirmDeleteClass.id);
                return (
                  <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-3">
                    <p className="text-xs text-[#991B1B] leading-relaxed">
                      Yakin ingin menghapus <strong>Kelas {confirmDeleteClass.name}</strong> (
                      <span className="font-mono">{confirmDeleteClass.id}</span>)?
                      {affectedStudents.length > 0 || affectedReports.length > 0 ? (
                        <>
                          {' '}Kelas ini memiliki <strong>{affectedStudents.length} siswa</strong> dan{' '}
                          <strong>{affectedReports.length} laporan</strong>.
                        </>
                      ) : (
                        ' Tidak ada siswa terdaftar di kelas ini.'
                      )}
                    </p>
                    {(affectedStudents.length > 0 || affectedReports.length > 0) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor="migrate-class-select"
                          className="text-xs font-medium text-[#7F1D1D]"
                        >
                          Pindahkan siswa &amp; laporan ke:
                        </label>
                        <select
                          id="migrate-class-select"
                          value={migrateTargetClassId}
                          onChange={(e) => setMigrateTargetClassId(e.target.value)}
                          disabled={deletingClass}
                          className="px-3 py-1.5 rounded-lg border border-[#FECACA] bg-white text-xs text-[#14201B]"
                        >
                          <option value="">Kosongkan kelas siswa (tanpa pindah)</option>
                          {targetOptions.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              Kelas {opt.name} ({opt.id}) — {opt.teacherName || 'Tanpa wali'}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteClass(null);
                          setMigrateTargetClassId('');
                        }}
                        disabled={deletingClass}
                        className="px-3 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmDeleteClass}
                        disabled={deletingClass}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#991B1B] text-white text-xs font-semibold hover:bg-[#7F1D1D] disabled:opacity-60 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {deletingClass ? 'Menghapus...' : 'Ya, Hapus Kelas'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {classes.map((c) => {
                  const classKids = studentsList.filter((s) => s.classId === c.id);
                  const isLegacyClassId = c.id === 'class_iv_a' || c.id === 'class_iv_b';
                  return (
                    <div
                      key={c.id}
                      className={`bg-white border rounded-xl p-5 flex items-start justify-between gap-4 ${
                        isLegacyClassId ? 'border-[#FDE68A]' : 'border-[#E1E8E4]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-bold text-[#14201B]">Kelas {c.name}</h3>
                          <span className="text-[11px] font-mono text-[#506159] bg-[#F6F8F7] border border-[#E1E8E4] rounded px-1.5 py-0.5">
                            {c.id}
                          </span>
                        </div>
                        <p className="text-xs text-[#506159] mt-1">
                          Tingkat {c.gradeLevel} · {c.academicYear}
                        </p>
                        <p className="text-xs text-[#506159] mt-1">
                          Wali: <strong className="text-[#14201B]">{c.teacherName || 'Belum ditentukan'}</strong>
                        </p>
                        <p className="text-xs text-[#146C43] mt-1 tabular-nums">
                          {classKids.length} siswa terdaftar
                          {classKids.length > 0 ? `: ${classKids.map((k) => k.fullName.split(' ')[0]).join(', ')}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingClass({
                              id: c.id,
                              name: c.name,
                              gradeLevel: c.gradeLevel,
                              academicYear: c.academicYear,
                              teacherUid: c.teacherUid || '',
                              previousTeacherUid: c.teacherUid || '',
                              isActive: c.isActive,
                            })
                          }
                          className="text-xs font-medium text-[#146C43] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openConfirmDeleteClass(c)}
                          className="text-xs font-medium text-[#991B1B] hover:underline cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ---------- TEMA & JADWAL ---------- */}
          {tab === 'tema' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#14201B]">Pengaturan Tema Harian</h2>
                  <p className="text-xs text-[#506159] mt-0.5">
                    Tema yang sudah digunakan tidak dihapus permanen; gunakan Arsip agar riwayat tetap utuh.
                  </p>
                </div>
                <button
                  onClick={() =>
                    setEditingTheme({
                      themeName: '',
                      weekday: 1,
                      description: '',
                      exampleText: '',
                      illustrationKey: 'friends',
                      status: 'active',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Tema
                </button>
              </div>

              {editingTheme && (
                <div className="bg-white border border-[#B0DCC4] rounded-xl p-6 space-y-4">
                  <h3 className="text-base font-bold text-[#14201B]">
                    {editingTheme.id ? 'Ubah Tema Kebaikan' : 'Tambah Tema Baru'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Tema
                      </label>
                      <input
                        type="text"
                        value={editingTheme.themeName}
                        onChange={(e) =>
                          setEditingTheme({ ...editingTheme, themeName: e.target.value })
                        }
                        maxLength={LIMITS.THEME_NAME_MAX}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">Hari</label>
                      <select
                        value={editingTheme.weekday}
                        onChange={(e) =>
                          setEditingTheme({ ...editingTheme, weekday: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        {WEEKDAY_OPTIONS.map((w) => (
                          <option key={w.value} value={w.value}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Ilustrasi
                      </label>
                      <select
                        value={editingTheme.illustrationKey}
                        onChange={(e) =>
                          setEditingTheme({
                            ...editingTheme,
                            illustrationKey: e.target.value as IllustrationKey,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="friends">Peduli Teman</option>
                        <option value="teacher">Hormat Guru</option>
                        <option value="nature">Cinta Lingkungan</option>
                        <option value="help">Suka Menolong</option>
                        <option value="share">Senang Berbagi</option>
                        <option value="family">Sayang Keluarga</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">Status</label>
                      <select
                        value={editingTheme.status}
                        onChange={(e) =>
                          setEditingTheme({
                            ...editingTheme,
                            status: e.target.value as ThemeStatus,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="active">Aktif</option>
                        <option value="conditional">Kondisional</option>
                        <option value="archived">Arsip</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#506159] mb-1">
                      Deskripsi Tantangan
                    </label>
                    <textarea
                      rows={2}
                      value={editingTheme.description}
                      onChange={(e) =>
                        setEditingTheme({ ...editingTheme, description: e.target.value })
                      }
                      maxLength={LIMITS.THEME_DESC_MAX}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#506159] mb-1">
                      Contoh Kegiatan (satu per baris, maks. 6)
                    </label>
                    <textarea
                      rows={3}
                      value={editingTheme.exampleText}
                      onChange={(e) =>
                        setEditingTheme({ ...editingTheme, exampleText: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setEditingTheme(null)}
                      className="px-4 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      onClick={handleSaveTheme}
                      className="px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold cursor-pointer"
                    >
                      Simpan Tema
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E1E8E4] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F6F8F7] border-b border-[#E1E8E4] text-xs font-medium text-[#506159]">
                      <tr>
                        <th className="px-5 py-3">Hari</th>
                        <th className="px-4 py-3">Tema</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E8E4]">
                      {themes.map((t) => (
                        <tr key={t.id} className={t.status === 'archived' ? 'opacity-60' : ''}>
                          <td className="px-5 py-3.5 text-[#506159]">{t.weekdayLabel}</td>
                          <td className="px-4 py-3.5">
                            <p className="font-medium text-[#14201B]">{t.themeName}</p>
                            <p className="text-xs text-[#506159] mt-0.5 line-clamp-1">
                              {t.description}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#506159]">
                            {t.status === 'active'
                              ? 'Aktif'
                              : t.status === 'conditional'
                              ? 'Kondisional'
                              : 'Arsip'}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                            <button
                              onClick={() =>
                                setEditingTheme({
                                  id: t.id,
                                  themeName: t.themeName,
                                  weekday: t.weekday,
                                  description: t.description,
                                  exampleText: t.exampleActions.join('\n'),
                                  illustrationKey: t.illustrationKey,
                                  status: t.status,
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#146C43] hover:underline cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </button>
                            <button
                              onClick={() => handleToggleArchiveTheme(t)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#506159] hover:text-[#14201B] cursor-pointer"
                            >
                              {t.status === 'archived' ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Aktifkan
                                </>
                              ) : (
                                <>
                                  <Archive className="w-3.5 h-3.5" />
                                  Arsip
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ---------- LENCANA ---------- */}
          {tab === 'lencana' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-[#14201B]">Master Lencana Apresiasi</h2>
                <button
                  onClick={() =>
                    setEditingReward({
                      rewardName: '',
                      description: '',
                      criteriaLeaves: 3,
                      iconKey: 'leaf',
                      active: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Lencana
                </button>
              </div>

              {editingReward && (
                <div className="bg-white border border-[#B0DCC4] rounded-xl p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Lencana
                      </label>
                      <input
                        type="text"
                        value={editingReward.rewardName}
                        onChange={(e) =>
                          setEditingReward({ ...editingReward, rewardName: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Target Daun Disetujui
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={editingReward.criteriaLeaves}
                        onChange={(e) =>
                          setEditingReward({
                            ...editingReward,
                            criteriaLeaves: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">Ikon</label>
                      <select
                        value={editingReward.iconKey}
                        onChange={(e) =>
                          setEditingReward({
                            ...editingReward,
                            iconKey: e.target.value as RewardIconKey,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="sprout">Tunas</option>
                        <option value="leaf">Daun</option>
                        <option value="flower">Bunga</option>
                        <option value="sun">Matahari</option>
                        <option value="heart">Hati</option>
                        <option value="award">Medali</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#506159] mb-1">
                      Deskripsi Apresiasi
                    </label>
                    <input
                      type="text"
                      value={editingReward.description}
                      onChange={(e) =>
                        setEditingReward({ ...editingReward, description: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setEditingReward(null)}
                      className="px-4 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      onClick={handleSaveReward}
                      className="px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold cursor-pointer"
                    >
                      Simpan Lencana
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {rewards.map((rew) => (
                  <div
                    key={rew.id}
                    className="bg-white border border-[#E1E8E4] rounded-xl p-5 flex items-start gap-4"
                  >
                    <div className="w-10 h-10 rounded-lg bg-[#EFF8F3] text-[#146C43] flex items-center justify-center shrink-0">
                      <RewardIcon iconKey={rew.iconKey} className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#14201B]">{rew.rewardName}</h3>
                        <button
                          onClick={() =>
                            setEditingReward({
                              id: rew.id,
                              rewardName: rew.rewardName,
                              description: rew.description,
                              criteriaLeaves: rew.criteriaLeaves,
                              iconKey: rew.iconKey,
                              active: rew.active,
                            })
                          }
                          className="text-xs text-[#146C43] font-medium hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <p className="text-xs text-[#506159] mt-1">{rew.description}</p>
                      <p className="text-xs text-[#146C43] mt-1.5 tabular-nums">
                        Kriteria: {rew.criteriaLeaves} daun disetujui
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ---------- IDENTITAS & KELENGKAPAN SEKOLAH ---------- */}
          {tab === 'identitas' && (
            <div className="space-y-6">
              {/* Completeness Summary */}
              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
                  <div className="flex items-center gap-2.5">
                    <Building2 className="w-5 h-5 text-[#146C43]" />
                    <div>
                      <h2 className="text-lg font-bold text-[#14201B]">
                        Identitas & Kelengkapan Sekolah
                      </h2>
                      <p className="text-xs text-[#506159]">
                        Data ini otomatis digunakan sebagai Kop Surat resmi pada laporan cetak/PDF.
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-[#0F5132] tabular-nums">
                    {completeness.filled}/{completeness.total} lengkap ({completeness.percent}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E1E8E4] overflow-hidden">
                  <div
                    className="h-full bg-[#146C43] rounded-full transition-all duration-300"
                    style={{ width: `${completeness.percent}%` }}
                  />
                </div>
                {completeness.missing.length > 0 && (
                  <p className="text-xs text-[#B45309] mt-2">
                    Belum dilengkapi: {completeness.missing.join(', ')}
                  </p>
                )}
              </div>

              {/* Live Letterhead Preview */}
              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
                <p className="text-xs font-medium text-[#506159] mb-4">
                  Pratinjau Kop Surat Laporan Cetak / PDF
                </p>
                <SchoolLetterhead
                  settings={{
                    ...settingsForm,
                    updatedBy: admin.uid,
                  }}
                />
              </div>

              {/* Identity Form */}
              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6 space-y-6">
                <div>
                  <h3 className="text-base font-bold text-[#14201B] mb-4">1. Profil Resmi Sekolah</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Sekolah <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        type="text"
                        value={settingsForm.schoolName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, schoolName: e.target.value })
                        }
                        maxLength={LIMITS.SCHOOL_NAME_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">NPSN</label>
                      <input
                        type="text"
                        value={settingsForm.npsn}
                        onChange={(e) => setSettingsForm({ ...settingsForm, npsn: e.target.value })}
                        maxLength={LIMITS.NPSN_MAX}
                        placeholder="8 digit NPSN"
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Jenjang / Status
                      </label>
                      <select
                        value={settingsForm.schoolLevel}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, schoolLevel: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="SD Negeri">SD Negeri</option>
                        <option value="SD Swasta">SD Swasta</option>
                        <option value="MI Negeri">MI Negeri</option>
                        <option value="MI Swasta">MI Swasta</option>
                        <option value="SD Islam Terpadu">SD Islam Terpadu</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Alamat Lengkap
                      </label>
                      <input
                        type="text"
                        value={settingsForm.address}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, address: e.target.value })
                        }
                        maxLength={LIMITS.ADDRESS_MAX}
                        placeholder="Jl. Pendidikan No. 12, Kelurahan ..."
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Kota / Kabupaten
                      </label>
                      <input
                        type="text"
                        value={settingsForm.city}
                        onChange={(e) => setSettingsForm({ ...settingsForm, city: e.target.value })}
                        maxLength={LIMITS.CITY_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#506159] mb-1">
                          Provinsi
                        </label>
                        <input
                          type="text"
                          value={settingsForm.province}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, province: e.target.value })
                          }
                          maxLength={LIMITS.PROVINCE_MAX}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#506159] mb-1">
                          Kode Pos
                        </label>
                        <input
                          type="text"
                          value={settingsForm.postalCode}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, postalCode: e.target.value })
                          }
                          maxLength={LIMITS.POSTAL_MAX}
                          className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Telepon Sekolah
                      </label>
                      <input
                        type="text"
                        value={settingsForm.schoolPhone}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, schoolPhone: e.target.value })
                        }
                        maxLength={LIMITS.PHONE_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Email Resmi Sekolah
                      </label>
                      <input
                        type="email"
                        value={settingsForm.schoolEmail}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, schoolEmail: e.target.value })
                        }
                        maxLength={120}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Website Sekolah (opsional, diawali https://)
                      </label>
                      <input
                        type="url"
                        value={settingsForm.website}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, website: e.target.value })
                        }
                        maxLength={LIMITS.WEBSITE_MAX}
                        placeholder="https://sekolah.sch.id"
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Leadership */}
                <div className="pt-5 border-t border-[#E1E8E4]">
                  <h3 className="text-base font-bold text-[#14201B] mb-4">
                    2. Pimpinan & Penanggung Jawab Program
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Nama Kepala Sekolah
                      </label>
                      <input
                        type="text"
                        value={settingsForm.principalName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, principalName: e.target.value })
                        }
                        maxLength={LIMITS.FULL_NAME_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        NIP Kepala Sekolah
                      </label>
                      <input
                        type="text"
                        value={settingsForm.principalNip}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, principalNip: e.target.value })
                        }
                        maxLength={LIMITS.NIP_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Koordinator TURI TUKAN
                      </label>
                      <input
                        type="text"
                        value={settingsForm.coordinatorName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, coordinatorName: e.target.value })
                        }
                        maxLength={LIMITS.FULL_NAME_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Moto / Visi Singkat Sekolah
                      </label>
                      <input
                        type="text"
                        value={settingsForm.motto}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, motto: e.target.value })
                        }
                        maxLength={LIMITS.MOTTO_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* School Logo */}
                <div className="pt-5 border-t border-[#E1E8E4]">
                  <h3 className="text-base font-bold text-[#14201B] mb-3">3. Logo Sekolah</h3>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D4DFD9] text-sm font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer">
                      <ImageIcon className="w-4 h-4 text-[#146C43]" />
                      Unggah Logo dari Perangkat
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoFileChange}
                        className="hidden"
                      />
                    </label>
                    {(localLogoPreview || settingsForm.logoUrl) && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus Logo
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={settingsForm.logoUrl}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, logoUrl: e.target.value })
                    }
                    maxLength={LIMITS.PHOTO_URL_MAX}
                    placeholder="Atau tempel tautan logo https://... (opsional)"
                    className="mt-3 w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                  />
                </div>

                {/* Academic Period */}
                <div className="pt-5 border-t border-[#E1E8E4]">
                  <h3 className="text-base font-bold text-[#14201B] mb-4">
                    4. Periode Program & Kalender Akademik
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Tahun Ajaran
                      </label>
                      <input
                        type="text"
                        value={settingsForm.academicYear}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, academicYear: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Semester
                      </label>
                      <select
                        value={settingsForm.semester}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            semester: e.target.value as 'Ganjil' | 'Genap',
                          })
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white"
                      >
                        <option value="Ganjil">Ganjil</option>
                        <option value="Genap">Genap</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Tanggal Mulai Periode
                      </label>
                      <input
                        type="date"
                        value={settingsForm.periodStart}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, periodStart: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Tanggal Akhir Periode
                      </label>
                      <input
                        type="date"
                        value={settingsForm.periodEnd}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, periodEnd: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                    <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-[#14201B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsForm.saturdayActive}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, saturdayActive: e.target.checked })
                        }
                        className="accent-[#146C43]"
                      />
                      Aktifkan tema hari Sabtu (Aku Sayang Keluarga)
                    </label>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#506159] mb-1">
                        Catatan Libur / Tema Khusus (opsional)
                      </label>
                      <input
                        type="text"
                        value={settingsForm.specialThemeNote}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, specialThemeNote: e.target.value })
                        }
                        maxLength={LIMITS.SPECIAL_NOTE_MAX}
                        className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    onClick={handleSaveSettings}
                    disabled={savingSettings}
                    className="px-6 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-60 cursor-pointer"
                  >
                    {savingSettings ? 'Menyimpan...' : 'Simpan Identitas Sekolah'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ---------- SINKRONISASI GOOGLE SHEETS ---------- */}
          {tab === 'sinkron' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E1E8E4] pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#14201B]">
                      Sinkronisasi Dua Arah Firebase ↔ Google Sheets
                    </h2>
                    <p className="text-sm text-[#506159] mt-0.5">
                      Hubungkan aplikasi Firebase ini dengan Spreadsheet Apps Script Anda agar data akun, kelas, tema, lencana, laporan, dan identitas sekolah selalu selaras.
                    </p>
                  </div>
                  {syncConfig?.lastSyncAt && (
                    <div className="text-right text-xs text-[#506159]">
                      <p className="font-medium text-[#0F5132]">
                        Terakhir sinkron:{' '}
                        {syncConfig.lastDirection === 'push'
                          ? 'Firebase → Sheets'
                          : syncConfig.lastDirection === 'pull'
                            ? 'Sheets → Firebase'
                            : syncConfig.lastDirection === 'merge'
                              ? 'Dua Arah'
                              : '-'}
                      </p>
                      <p className="mt-0.5">
                        {syncConfig.lastSyncAt.toDate().toLocaleString('id-ID')}
                      </p>
                    </div>
                  )}
                </div>

                {syncErrorMsg && (
                  <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]">
                    {syncErrorMsg}
                  </div>
                )}

                {syncResultMsg && (
                  <div className="p-3.5 rounded-lg bg-[#EFF8F3] border border-[#B0DCC4] text-sm text-[#0F5132]">
                    <p className="font-medium">{syncResultMsg}</p>
                    {syncWarnings.length > 0 && (
                      <ul className="mt-2 list-disc list-inside text-xs space-y-0.5 text-[#506159]">
                        {syncWarnings.slice(0, 15).map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                        {syncWarnings.length > 15 && (
                          <li className="italic">...dan {syncWarnings.length - 15} catatan lainnya.</li>
                        )}
                      </ul>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#506159] mb-1">
                      URL Web App Google Apps Script (berakhiran /exec)
                    </label>
                    <input
                      type="url"
                      value={syncForm.webAppUrl}
                      onChange={(e) => setSyncForm({ ...syncForm, webAppUrl: e.target.value })}
                      placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#506159] mb-1">
                      Token Sinkronisasi Rahasia (diambil dari menu Apps Script)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type={showSyncSecret ? 'text' : 'password'}
                        value={syncForm.syncSecret}
                        onChange={(e) => setSyncForm({ ...syncForm, syncSecret: e.target.value })}
                        placeholder="Tempel token rahasia dari Admin Apps Script → Sinkronisasi Firebase"
                        className="flex-1 px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSyncSecret((v) => !v)}
                        className="px-3 py-2 rounded-lg border border-[#D4DFD9] text-[#506159] hover:bg-[#F6F8F7] cursor-pointer"
                        aria-label="Tampilkan atau sembunyikan token"
                      >
                        {showSyncSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm text-[#14201B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncForm.autoSync}
                      onChange={(e) => setSyncForm({ ...syncForm, autoSync: e.target.checked })}
                      className="accent-[#146C43]"
                    />
                    Otomatis kirim pembaruan ke Google Sheets saat Admin menyimpan data (tema, kelas, akun, lencana, atau identitas sekolah)
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveSyncSettings}
                    disabled={syncBusy !== 'none'}
                    className="px-5 py-2 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-60 cursor-pointer"
                  >
                    {syncBusy === 'save' ? 'Menyimpan...' : 'Simpan Pengaturan'}
                  </button>
                  <button
                    type="button"
                    onClick={handleTestSyncConnection}
                    disabled={syncBusy !== 'none' || !syncForm.webAppUrl.trim() || !syncForm.syncSecret.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D4DFD9] bg-white text-sm font-medium text-[#14201B] hover:bg-[#F6F8F7] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncBusy === 'ping' ? 'animate-spin' : ''}`} />
                    {syncBusy === 'ping' ? 'Menguji...' : 'Uji Koneksi'}
                  </button>
                  {syncConfig?.spreadsheetName && (
                    <span className="text-xs text-[#506159]">
                      Spreadsheet terhubung:{' '}
                      <strong className="text-[#14201B]">{syncConfig.spreadsheetName}</strong>
                    </span>
                  )}
                </div>
              </div>

              {/* Action cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-[#B0DCC4] rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="w-9 h-9 rounded-lg bg-[#EFF8F3] text-[#146C43] flex items-center justify-center mb-3">
                      <ArrowLeftRight className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-[#14201B]">Sinkron Dua Arah</h3>
                    <p className="text-xs text-[#506159] mt-1 leading-relaxed">
                      Menggabungkan perubahan terbaru dari Firebase dan Google Sheets secara otomatis (data terbaru yang menang).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunSyncAction('merge')}
                    disabled={syncBusy !== 'none' || !syncForm.webAppUrl.trim() || !syncForm.syncSecret.trim()}
                    className="w-full px-4 py-2 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-50 cursor-pointer"
                  >
                    {syncBusy === 'merge' ? 'Menyinkronkan...' : 'Sinkron Dua Arah'}
                  </button>
                </div>

                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="w-9 h-9 rounded-lg bg-[#F6F8F7] text-[#14201B] flex items-center justify-center mb-3">
                      <ArrowUpFromLine className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-[#14201B]">Kirim Firebase → Sheets</h3>
                    <p className="text-xs text-[#506159] mt-1 leading-relaxed">
                      Mengirim seluruh data dari Firebase ke Google Sheets. Password yang sudah tersimpan di Sheets tetap aman.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunSyncAction('push')}
                    disabled={syncBusy !== 'none' || !syncForm.webAppUrl.trim() || !syncForm.syncSecret.trim()}
                    className="w-full px-4 py-2 rounded-lg border border-[#D4DFD9] bg-white text-[#14201B] text-sm font-semibold hover:bg-[#F6F8F7] disabled:opacity-50 cursor-pointer"
                  >
                    {syncBusy === 'push' ? 'Mengirim...' : 'Kirim ke Sheets'}
                  </button>
                </div>

                <div className="bg-white border border-[#B0DCC4] rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="w-9 h-9 rounded-lg bg-[#EFF8F3] text-[#146C43] flex items-center justify-center mb-3">
                      <ArrowDownToLine className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-[#14201B]">Samakan dari Google Sheets</h3>
                    <p className="text-xs text-[#506159] mt-1 leading-relaxed">
                      Jadikan Google Sheets sebagai data benar: menimpa data Firebase &amp; menghapus data lama yang sudah tidak ada di Sheets (akun Admin aktif tetap aman).
                    </p>
                  </div>
                  <div className="space-y-2">
                    {!confirmMirrorSheets ? (
                      <button
                        type="button"
                        onClick={() => setConfirmMirrorSheets(true)}
                        disabled={syncBusy !== 'none' || !syncForm.webAppUrl.trim() || !syncForm.syncSecret.trim()}
                        className="w-full px-4 py-2 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-50 cursor-pointer"
                      >
                        {syncBusy === 'mirror' ? 'Menyamakan...' : 'Samakan dengan Sheets'}
                      </button>
                    ) : (
                      <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] space-y-2">
                        <p className="text-xs text-[#92400E] leading-relaxed">
                          Seluruh akun, kelas, tema, lencana, dan laporan di Firebase akan disamakan persis dengan Google Sheets. Data lama yang tidak ada di Sheets akan dihapus. Lanjutkan?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmMirrorSheets(false)}
                            disabled={syncBusy === 'mirror'}
                            className="flex-1 px-3 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRunSyncAction('mirror')}
                            disabled={syncBusy !== 'none'}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] disabled:opacity-60 cursor-pointer"
                          >
                            {syncBusy === 'mirror' ? 'Proses...' : 'Ya, Samakan'}
                          </button>
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRunSyncAction('pull')}
                      disabled={syncBusy !== 'none' || !syncForm.webAppUrl.trim() || !syncForm.syncSecret.trim()}
                      className="w-full px-4 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-[#506159] text-xs font-medium hover:bg-[#F6F8F7] disabled:opacity-50 cursor-pointer"
                    >
                      {syncBusy === 'pull' ? 'Menarik...' : 'Tarik & Gabungkan Saja'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Comparison counts */}
              <div className="bg-white border border-[#E1E8E4] rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-[#14201B]">
                  Perbandingan Jumlah Data (Firebase vs Google Sheets)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-[#E1E8E4] text-xs text-[#506159]">
                        <th className="py-2 pr-4 font-medium">Data</th>
                        <th className="py-2 px-4 font-medium">Firebase (Aktif)</th>
                        <th className="py-2 pl-4 font-medium">Google Sheets (Terakhir Cek)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E8E4]">
                      {[
                        { label: 'Akun Pengguna (Total)', fb: users.length, gs: remoteSheetCounts?.users },
                        {
                          label: '  • Sheet: users_admin_guru',
                          fb: users.filter((u) => u.role === 'admin' || u.role === 'guru').length,
                          gs: remoteSheetCounts?.usersAdminGuru,
                        },
                        {
                          label: '  • Sheet: users_siswa',
                          fb: users.filter((u) => u.role === 'siswa').length,
                          gs: remoteSheetCounts?.usersSiswa,
                        },
                        {
                          label: '  • Sheet: users_orang_tua',
                          fb: users.filter((u) => u.role === 'orang_tua').length,
                          gs: remoteSheetCounts?.usersOrangTua,
                        },
                        { label: 'Rombongan Belajar', fb: classes.length, gs: remoteSheetCounts?.classes },
                        { label: 'Tema Kebaikan', fb: themes.length, gs: remoteSheetCounts?.themes },
                        { label: 'Master Lencana', fb: rewards.length, gs: remoteSheetCounts?.rewards },
                        { label: 'Laporan Kebaikan', fb: reports.length, gs: remoteSheetCounts?.reports },
                        { label: 'Identitas Sekolah', fb: settings ? 1 : 0, gs: remoteSheetCounts?.settings },
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="py-2.5 pr-4 font-medium text-[#14201B] whitespace-pre">{row.label}</td>
                          <td className="py-2.5 px-4 tabular-nums text-[#14201B]">{row.fb}</td>
                          <td className="py-2.5 pl-4 tabular-nums text-[#506159]">
                            {row.gs !== undefined ? row.gs : 'Klik "Uji Koneksi"'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-[#506159]">
                  Di Google Sheets, data akun dipisahkan ke tiga sheet: <span className="font-mono">users_admin_guru</span>,{' '}
                  <span className="font-mono">users_siswa</span> (dengan kolom <span className="font-mono">nisn</span> &amp;{' '}
                  <span className="font-mono">birth_place_date</span>), dan{' '}
                  <span className="font-mono">users_orang_tua</span>. Di Firebase tetap tersimpan dalam satu koleksi{' '}
                  <span className="font-mono">users</span> dan dipetakan otomatis saat sinkronisasi.
                </p>
                {syncConfig?.lastSummary && (
                  <p className="text-xs text-[#506159] pt-2 border-t border-[#E1E8E4]">
                    Ringkasan terakhir: {syncConfig.lastSummary}
                  </p>
                )}
              </div>

              {/* Safe temporary reset */}
              <div className="bg-white border border-[#FECACA] rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#991B1B]">
                      Hapus Sementara Data di Firebase (Reset Uji Coba)
                    </h3>
                    <p className="text-xs text-[#506159] mt-1 leading-relaxed max-w-2xl">
                      Mengosongkan data akun (selain Admin aktif), kelas, undangan login, laporan kebaikan, lencana siswa, dan notifikasi di Firebase agar Anda dapat menguji tarik/sinkron ulang dari Google Sheets dengan bersih. Identitas sekolah, akun Admin aktif, dan pengaturan sinkronisasi <strong>tidak dihapus</strong>.
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#14201B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearIncludeMaster}
                    onChange={(e) => setClearIncludeMaster(e.target.checked)}
                    disabled={syncBusy !== 'none'}
                    className="accent-[#991B1B]"
                  />
                  Ikut hapus data Tema Kebaikan & Master Lencana (opsional)
                </label>

                {!confirmClearFirebase ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => setConfirmClearFirebase(true)}
                      disabled={syncBusy !== 'none'}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      Hapus Sementara Data Firebase
                    </button>
                  </div>
                ) : (
                  <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#991B1B] font-medium leading-relaxed">
                      Yakin ingin menghapus sementara {users.filter((u) => u.uid !== admin.uid).length} akun, {classes.length} kelas, dan {reports.length} laporan dari Firebase
                      {clearIncludeMaster ? ` beserta ${themes.length} tema & ${rewards.length} master lencana` : ''}? Data di Google Sheets tetap aman.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearFirebase(false)}
                        disabled={syncBusy === 'clear'}
                        className="px-3.5 py-1.5 rounded-lg border border-[#D4DFD9] bg-white text-xs font-medium text-[#14201B] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleClearFirebaseData}
                        disabled={syncBusy === 'clear'}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#991B1B] text-white text-xs font-semibold hover:bg-[#7F1D1D] disabled:opacity-60 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {syncBusy === 'clear' ? 'Menghapus...' : 'Ya, Hapus Sekarang'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Setup guide */}
              <div className="bg-[#F6F8F7] border border-[#E1E8E4] rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-bold text-[#14201B]">Cara Pengaturan di Google Apps Script</h3>
                <ol className="list-decimal list-inside text-xs text-[#506159] space-y-1 leading-relaxed">
                  <li>Salin kode terbaru <span className="font-mono text-[#14201B]">Code.gs</span> dan <span className="font-mono text-[#14201B]">Index.html</span> ke editor Google Apps Script.</li>
                  <li>Klik <strong>Deploy → Kelola deployment → Edit → Versi baru → Deploy</strong> (akses: <strong>Siapa saja / Anyone</strong>), lalu salin URL berakhiran <span className="font-mono text-[#14201B]">/exec</span>.</li>
                  <li>Buka menu <strong>TURI TUKAN → Pengaturan Sinkronisasi Firebase</strong> di Google Sheets (atau tab <strong>Admin → Sinkronisasi Firebase</strong> di aplikasi Apps Script) untuk menyalin <strong>Token Sinkronisasi</strong>.</li>
                  <li>Tempel kedua nilai tersebut di formulir atas, klik <strong>Simpan Pengaturan</strong>, lalu klik <strong>Uji Koneksi</strong>.</li>
                </ol>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
