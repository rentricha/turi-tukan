import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TuriTukanMark } from './components/illustrations/ThemeIllustration';
import { ParentView } from './components/ParentView';
import { StudentView } from './components/StudentView';
import { TeacherView } from './components/TeacherView';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  ensureUserProfile,
  fetchAllUsersForAdmin,
  fetchClasses,
  fetchRewards,
  fetchSchoolSettings,
  fetchThemes,
} from './lib/dataService';
import {
  auth,
  googleProvider,
  signInWithUsernamePassword,
  testConnection,
} from './lib/firebase';
import {
  KindnessTheme,
  Reward,
  SchoolClass,
  SchoolSettings,
  UserProfile,
  UserRole,
} from './lib/types';
import { isValidUsername, ROLE_LABELS } from './lib/validation';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [viewRole, setViewRole] = useState<UserRole>('siswa');
  const [previewUserUid, setPreviewUserUid] = useState<string>('');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [themes, setThemes] = useState<KindnessTheme[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const prof = await ensureUserProfile({
            uid: user.uid,
            displayName: user.displayName,
            email: user.email,
            emailVerified: user.emailVerified,
          });
          setProfile(prof);
          setViewRole(prof.role);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('Quota exceeded')) {
            setAuthError('Batas pemakaian harian Firebase sedang tercapai. Silakan coba kembali setelah kuota direset.');
          } else if (msg.toLowerCase().includes('permission')) {
            setAuthError('Izin akses profil ditolak oleh aturan keamanan. Pastikan akun Anda aktif dan sudah terdaftar oleh Admin sekolah.');
          } else {
            setAuthError('Gagal memuat profil pengguna. Coba muat ulang halaman atau hubungi Admin sekolah.');
          }
        }
      } else {
        setProfile(null);
        setAllUsers([]);
        setPreviewUserUid('');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadGlobalData = async (isAdminRole: boolean) => {
    try {
      const [themeList, classList, rewardList, settingDoc] = await Promise.all([
        fetchThemes(isAdminRole),
        fetchClasses(isAdminRole),
        fetchRewards(isAdminRole),
        fetchSchoolSettings(),
      ]);
      setThemes(themeList);
      setClasses(classList);
      setRewards(rewardList);
      setSettings(settingDoc);

      if (isAdminRole) {
        const usersList = await fetchAllUsersForAdmin().catch(() => [] as UserProfile[]);
        setAllUsers(usersList);
      }
    } catch {
      // Handled silently on initial empty database
    }
  };

  useEffect(() => {
    if (authReady && profile) {
      loadGlobalData(profile.role === 'admin');
    }
  }, [authReady, profile?.uid, profile?.role]);

  const rolePreviewCandidates = useMemo(() => {
    if (profile?.role !== 'admin') return [];
    const roleUsers = allUsers.filter((u) => u.role === viewRole);
    // Hide superseded pre-registered profile docs that were already claimed by a live login account
    const claimedTargetUids = new Set(
      roleUsers
        .map((u) => u.linkedProfileUid)
        .filter((id): id is string => Boolean(id))
    );
    return roleUsers.filter((u) => !claimedTargetUids.has(u.uid));
  }, [allUsers, profile?.role, viewRole]);

  const duplicatePreviewNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of rolePreviewCandidates) {
      const key = u.fullName.trim().toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([key]) => key)
    );
  }, [rolePreviewCandidates]);

  // Keep previewUserUid synced to a valid account whenever role switches
  useEffect(() => {
    if (profile?.role === 'admin' && viewRole !== 'admin') {
      if (
        rolePreviewCandidates.length > 0 &&
        !rolePreviewCandidates.some((u) => u.uid === previewUserUid)
      ) {
        setPreviewUserUid(rolePreviewCandidates[0].uid);
      } else if (rolePreviewCandidates.length === 0) {
        setPreviewUserUid('');
      }
    }
  }, [viewRole, rolePreviewCandidates, previewUserUid, profile?.role]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('popup-closed-by-user')) {
        setAuthError('Proses masuk dibatalkan.');
      } else {
        setAuthError('Tidak dapat masuk saat ini. Pastikan popup browser tidak diblokir.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUsernameSignIn = async (rawUsername: string, password: string) => {
    const clean = rawUsername
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .trim()
      .replace(/^'+/, '')
      .trim()
      .toLowerCase();
    const cleanPassword = password
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .trim();
    if (!isValidUsername(clean)) {
      setAuthError(
        'Format username belum sesuai. Gunakan awalan gr_ (guru), ot_ (orang tua), atau sw_ (siswa), misalnya gr_yekti atau ot_paiman.'
      );
      return;
    }
    if (!cleanPassword) {
      setAuthError('Masukkan password akun Anda.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithUsernamePassword(clean, cleanPassword);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Login Username & Password belum diaktifkan di Firebase Console. Admin perlu mengaktifkan Email/Password pada menu Authentication → Sign-in method.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        const defaultHint = clean.startsWith('ot_')
          ? 'ot_123'
          : clean.startsWith('gr_')
          ? 'gr_123'
          : clean.startsWith('sw_')
          ? 'sw_123'
          : '';
        setAuthError(
          `Username "${clean}" atau password tidak sesuai, atau akun login belum diaktifkan oleh Admin sekolah.${defaultHint ? ` Password default untuk kode ini adalah "${defaultHint}".` : ''}`
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Terlalu banyak percobaan gagal. Silakan tunggu beberapa saat lalu coba lagi.');
      } else {
        setAuthError('Gagal masuk. Periksa kembali username dan password Anda.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setProfile(null);
    setThemes([]);
    setClasses([]);
    setRewards([]);
    setSettings(null);
    setAllUsers([]);
    setPreviewUserUid('');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
        <div className="text-center">
          <TuriTukanMark className="w-10 h-10 mx-auto mb-3 animate-pulse" />
          <p className="text-sm font-medium text-[#506159]">Memuat TURI TUKAN...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <WelcomeScreen
        onSignIn={handleSignIn}
        onUsernameSignIn={handleUsernameSignIn}
        loading={authLoading}
        errorMessage={authError}
      />
    );
  }

  if (!profile.isActive) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E1E8E4] rounded-xl p-8 text-center">
          <h1 className="text-xl font-bold text-[#14201B]">Akun Sedang Nonaktif</h1>
          <p className="text-sm text-[#506159] mt-2 mb-6">
            Akun Anda saat ini tidak aktif. Silakan hubungi Admin sekolah untuk informasi lebih lanjut.
          </p>
          <button
            onClick={handleSignOut}
            className="px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-medium cursor-pointer"
          >
            Keluar
          </button>
        </div>
      </div>
    );
  }

  const isActualAdmin = profile.role === 'admin';
  const activeRole = isActualAdmin ? viewRole : profile.role;

  const selectedPreviewAccount =
    isActualAdmin && viewRole !== 'admin'
      ? rolePreviewCandidates.find((u) => u.uid === previewUserUid) || null
      : null;

  const activeTeacherProfile = selectedPreviewAccount || profile;
  const activeParentProfile = selectedPreviewAccount || profile;
  const activeStudentProfile: UserProfile =
    selectedPreviewAccount ||
    (isActualAdmin && activeRole === 'siswa'
      ? {
          ...profile,
          fullName: profile.fullName,
          classId: classes[0]?.id || 'class_iv',
          className: classes[0]?.name || 'IV',
        }
      : profile);

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#14201B] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E1E8E4] no-print">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0F5132] whitespace-nowrap shrink-0">
            <TuriTukanMark className="w-7 h-7 shrink-0" />
            <span>{settings?.schoolName ? 'TURI TUKAN' : 'TURI TUKAN'}</span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-[#506159] truncate">
            <span>{settings?.schoolName || 'SDN Harapan Nusantara'}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedPreviewAccount ? selectedPreviewAccount.fullName : profile.fullName}</span>
            <span aria-hidden="true">·</span>
            <span>{ROLE_LABELS[activeRole]}</span>
          </div>

          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </header>

      {/* Admin-only Role + Specific Account Switcher to verify automatic user connections live */}
      {isActualAdmin && (
        <div className="bg-[#EFF8F3] border-b border-[#D6EDE0] no-print">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-[#0F5132]">
                Uji Coba Peran & Koneksi Akun
              </span>
              {viewRole !== 'admin' && rolePreviewCandidates.length > 0 && (
                <select
                  aria-label="Pilih akun untuk pratinjau"
                  value={previewUserUid}
                  onChange={(e) => setPreviewUserUid(e.target.value)}
                  className="px-2.5 py-1 rounded-md border border-[#B0DCC4] bg-white text-xs font-medium text-[#14201B] focus:border-[#146C43] focus:outline-none"
                >
                  {rolePreviewCandidates.map((u) => {
                    const showDisambiguator = duplicatePreviewNames.has(
                      u.fullName.trim().toLowerCase()
                    );
                    const tag = showDisambiguator
                      ? ` · ${u.username || u.uid.slice(0, 6)}`
                      : '';
                    return (
                      <option key={u.uid} value={u.uid}>
                        {u.fullName}
                        {tag}
                        {u.role === 'siswa' && u.className ? ` (Kelas ${u.className})` : ''}
                        {u.role === 'guru'
                          ? ` (${(u.teacherClassIds || []).length} kelas)`
                          : ''}
                        {u.role === 'orang_tua'
                          ? ` (${(u.linkedStudentIds || []).length} anak)`
                          : ''}
                        {!u.isActive ? ' · Nonaktif' : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-white/80 rounded-lg border border-[#D6EDE0]">
              {(['admin', 'guru', 'orang_tua', 'siswa'] as UserRole[]).map((role) => (
                <button
                  key={role}
                  onClick={() => setViewRole(role)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeRole === role
                      ? 'bg-[#146C43] text-white'
                      : 'text-[#506159] hover:text-[#0F5132]'
                  }`}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeRole === 'admin' && isActualAdmin && (
          <AdminView
            admin={profile}
            themes={themes}
            classes={classes}
            rewards={rewards}
            settings={settings}
            onRefreshGlobal={() => loadGlobalData(true)}
          />
        )}

        {activeRole === 'guru' && (
          <TeacherView
            key={activeTeacherProfile.uid}
            teacher={activeTeacherProfile}
            isAdminPreview={isActualAdmin && !selectedPreviewAccount}
            classes={classes}
            rewards={rewards}
            settings={settings}
          />
        )}

        {activeRole === 'orang_tua' && (
          <ParentView
            key={activeParentProfile.uid}
            parent={activeParentProfile}
            isAdminPreview={isActualAdmin && !selectedPreviewAccount}
            themes={themes}
            classes={classes}
            settings={settings}
          />
        )}

        {activeRole === 'siswa' && (
          <StudentView
            key={activeStudentProfile.uid}
            student={activeStudentProfile}
            themes={themes}
            rewards={rewards}
            classes={classes}
            settings={settings}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
