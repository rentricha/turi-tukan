import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  AccountInvitation,
  KindnessReport,
  KindnessTheme,
  NotificationItem,
  ParentConfirmation,
  Reward,
  SchoolClass,
  SchoolSettings,
  StudentReward,
  ThemeStatus,
  UserContactPrivate,
  UserProfile,
  UserRole,
  VerificationRecord,
} from './types';
import {
  DEFAULT_REWARDS,
  DEFAULT_THEMES_LAMPIRAN_A,
  emailToInviteId,
  emailToUsername,
  getDateOffsetStr,
  isSyntheticSchoolEmail,
  LIMITS,
  makeReportId,
  sanitizeIdSegment,
  usernameToEmail,
} from './validation';

// ---------- Auth Profile Bootstrap (with Automatic Email Invitation Claim) ----------
export async function ensureUserProfile(firebaseUser: {
  uid: string;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      const existingProfile = snap.data() as UserProfile;
      const normalizedEmail = (firebaseUser.email || '').trim().toLowerCase();
      const isSchoolPasswordUser = isSyntheticSchoolEmail(normalizedEmail);
      // Self-heal stale non-admin profiles from admin-issued / Sheets-synced invitations
      if (
        existingProfile.role !== 'admin' &&
        (firebaseUser.emailVerified || isSchoolPasswordUser) &&
        normalizedEmail
      ) {
        try {
          const invId = emailToInviteId(normalizedEmail);
          const invSnap = await getDoc(doc(db, 'account_invitations', invId));
          if (invSnap.exists()) {
            const inv = invSnap.data() as Omit<AccountInvitation, 'id'>;
            const canUseInvite =
              (inv.email || '').trim().toLowerCase() === normalizedEmail &&
              inv.role !== 'admin' &&
              (inv.status === 'pending' ||
                (inv.status === 'claimed' && inv.claimedByUid === firebaseUser.uid));
            if (canUseInvite) {
              const arraysEqual = (a?: string[], b?: string[]) => {
                const sa = [...(a || [])].filter(Boolean).sort();
                const sb = [...(b || [])].filter(Boolean).sort();
                return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
              };
              const updates: Record<string, unknown> = {};
              if (inv.role !== existingProfile.role) updates.role = inv.role;
              if (inv.username && inv.username !== (existingProfile.username || '')) {
                updates.username = inv.username.slice(0, 50);
              }
              if (inv.fullName && inv.fullName.length >= 2 && inv.fullName !== existingProfile.fullName) {
                updates.fullName = inv.fullName.slice(0, LIMITS.FULL_NAME_MAX);
              }
              if (inv.classId !== undefined && inv.classId !== (existingProfile.classId || '')) {
                updates.classId = inv.classId;
              }
              if (inv.className !== undefined && inv.className !== (existingProfile.className || '')) {
                updates.className = inv.className;
              }
              if (
                inv.teacherClassIds !== undefined &&
                !arraysEqual(inv.teacherClassIds, existingProfile.teacherClassIds)
              ) {
                updates.teacherClassIds = inv.teacherClassIds;
              }
              if (
                inv.linkedStudentIds !== undefined &&
                !arraysEqual(inv.linkedStudentIds, existingProfile.linkedStudentIds)
              ) {
                updates.linkedStudentIds = inv.linkedStudentIds;
              }
              if (
                inv.targetProfileUid &&
                inv.targetProfileUid !== firebaseUser.uid &&
                !existingProfile.linkedProfileUid
              ) {
                updates.linkedProfileUid = inv.targetProfileUid;
              }
              if (inv.parentUid !== undefined && inv.parentUid !== (existingProfile.parentUid || '')) {
                updates.parentUid = inv.parentUid;
              }
              if (inv.parentName !== undefined && inv.parentName !== (existingProfile.parentName || '')) {
                updates.parentName = inv.parentName;
              }
              if (inv.studentNumber !== undefined && inv.studentNumber !== (existingProfile.studentNumber || '')) {
                updates.studentNumber = inv.studentNumber;
              }
              if (inv.nisn !== undefined && inv.nisn !== (existingProfile.nisn || '')) {
                updates.nisn = inv.nisn;
              }
              if (
                inv.birthPlaceDate !== undefined &&
                inv.birthPlaceDate !== (existingProfile.birthPlaceDate || '')
              ) {
                updates.birthPlaceDate = inv.birthPlaceDate;
              }
              if (inv.employeeNo !== undefined && inv.employeeNo !== (existingProfile.employeeNo || '')) {
                updates.employeeNo = inv.employeeNo;
              }

              if (Object.keys(updates).length > 0) {
                updates.updatedAt = serverTimestamp();
                await updateDoc(doc(db, 'users', firebaseUser.uid), updates);
                if (inv.status === 'pending') {
                  await updateDoc(doc(db, 'account_invitations', invId), {
                    status: 'claimed',
                    claimedByUid: firebaseUser.uid,
                    updatedAt: serverTimestamp(),
                  }).catch(() => {});
                }
                const refreshed = await getDoc(doc(db, 'users', firebaseUser.uid));
                if (refreshed.exists()) return refreshed.data() as UserProfile;
              }
            }
          }
        } catch {
          // Non-fatal: keep returning existing profile
        }
      }
      return existingProfile;
    }

    const normalizedEmail = (firebaseUser.email || '').trim().toLowerCase();
    const isSchoolPasswordUser = isSyntheticSchoolEmail(normalizedEmail);
    const derivedUsername = emailToUsername(normalizedEmail);
    const isBootAdmin =
      firebaseUser.emailVerified &&
      normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    // Check if Admin pre-registered this email or username with role, class, teacher, or parent links
    let matchedInvite: (AccountInvitation & { id: string }) | null = null;
    if (!isBootAdmin && (firebaseUser.emailVerified || isSchoolPasswordUser) && normalizedEmail) {
      const invId = emailToInviteId(normalizedEmail);
      try {
        const invSnap = await getDoc(doc(db, 'account_invitations', invId));
        if (invSnap.exists()) {
          const invData = invSnap.data() as Omit<AccountInvitation, 'id'>;
          if (
            invData.status === 'pending' &&
            (invData.email || '').trim().toLowerCase() === normalizedEmail
          ) {
            matchedInvite = { id: invId, ...invData };
          }
        }
      } catch {
        // No invite found or not accessible
      }
    }

    const safeName = (
      matchedInvite?.fullName ||
      firebaseUser.displayName ||
      derivedUsername ||
      'Pengguna Baru'
    )
      .trim()
      .slice(0, LIMITS.FULL_NAME_MAX);

    const resolvedRole = isBootAdmin ? 'admin' : matchedInvite ? matchedInvite.role : 'siswa';
    const newProfile: Record<string, unknown> = {
      uid: firebaseUser.uid,
      fullName: safeName.length >= 2 ? safeName : 'Pengguna Baru',
      role: resolvedRole,
      classId:
        resolvedRole === 'siswa' ? matchedInvite?.classId ?? 'class_iv' : '',
      className:
        resolvedRole === 'siswa' ? matchedInvite?.className ?? 'IV' : '',
      hasEmailAccount: Boolean(normalizedEmail),
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const resolvedUsername = matchedInvite?.username || derivedUsername;
    if (resolvedUsername) {
      newProfile.username = resolvedUsername.slice(0, 50);
    }

    if (matchedInvite) {
      newProfile.linkedProfileUid = matchedInvite.targetProfileUid;
      if (matchedInvite.parentUid) newProfile.parentUid = matchedInvite.parentUid;
      if (matchedInvite.parentName) newProfile.parentName = matchedInvite.parentName;
      if (matchedInvite.studentNumber) newProfile.studentNumber = matchedInvite.studentNumber;
      if (matchedInvite.nisn) newProfile.nisn = matchedInvite.nisn;
      if (matchedInvite.birthPlaceDate) newProfile.birthPlaceDate = matchedInvite.birthPlaceDate;
      if (matchedInvite.employeeNo) newProfile.employeeNo = matchedInvite.employeeNo;
      if (matchedInvite.teacherClassIds) newProfile.teacherClassIds = matchedInvite.teacherClassIds;
      if (matchedInvite.linkedStudentIds) newProfile.linkedStudentIds = matchedInvite.linkedStudentIds;
    }

    if (isBootAdmin) {
      newProfile.teacherClassIds = [];
      newProfile.linkedStudentIds = [];
    }

    await setDoc(doc(db, 'users', firebaseUser.uid), newProfile);

    // Mark invitation as claimed
    if (matchedInvite) {
      await updateDoc(doc(db, 'account_invitations', matchedInvite.id), {
        status: 'claimed',
        claimedByUid: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-fatal
      });
    }

    // Store PII email strictly in isolated private subcollection
    await setDoc(doc(db, 'users', firebaseUser.uid, 'private', 'contact'), {
      email: normalizedEmail.slice(0, LIMITS.EMAIL_MAX),
      updatedAt: serverTimestamp(),
    });

    const createdSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
    return createdSnap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getUserContactPrivate(uid: string): Promise<UserContactPrivate | null> {
  const path = `users/${uid}/private/contact`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'contact'));
    return snap.exists() ? (snap.data() as UserContactPrivate) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAllInvitationsForAdmin(): Promise<AccountInvitation[]> {
  const path = 'account_invitations';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AccountInvitation, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateOwnDisplayName(uid: string, fullName: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      fullName: fullName.trim().slice(0, LIMITS.FULL_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Initial School Data Seed (Explicit Admin Action Only) ----------
export async function seedInitialSchoolData(adminUid: string): Promise<void> {
  const path = 'school_settings/main';
  try {
    const batch = writeBatch(db);

    // 1. Complete School Identity & Settings
    batch.set(
      doc(db, 'school_settings', 'main'),
      {
        schoolName: 'SDN Harapan Nusantara',
        npsn: '20104567',
        schoolLevel: 'SD Negeri',
        address: 'Jl. Pendidikan No. 12, Kelurahan Sukamaju',
        city: 'Kota Bandung',
        province: 'Jawa Barat',
        postalCode: '40123',
        schoolPhone: '(022) 7201234',
        schoolEmail: 'info@sdnharapannusantara.sch.id',
        website: 'https://sdnharapannusantara.sch.id',
        principalName: 'Drs. Ahmad Hidayat, M.Pd.',
        principalNip: '197003151996031002',
        coordinatorName: 'Ibu Rahma Hidayati, S.Pd.',
        motto: 'Berakhlak Mulia, Peduli Sesama, Cinta Lingkungan',
        logoUrl: '',
        hasLocalLogo: false,
        academicYear: '2026/2027',
        semester: 'Ganjil',
        periodStart: '2026-07-13',
        periodEnd: '2026-12-23',
        saturdayActive: true,
        specialThemeNote: 'Minggu tenang & apresiasi karakter positif semester ganjil.',
        seededInitialData: true,
        updatedAt: serverTimestamp(),
        updatedBy: adminUid,
      },
      { merge: false }
    );

    // 2. Single Class IV (connected teacher)
    batch.set(doc(db, 'classes', 'class_iv'), {
      name: 'IV',
      gradeLevel: 4,
      academicYear: '2026/2027',
      teacherUid: 'demo_guru_rahma',
      teacherName: 'Ibu Rahma Hidayati',
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3. Themes (Lampiran A — Senin s.d. Sabtu)
    for (const theme of DEFAULT_THEMES_LAMPIRAN_A) {
      batch.set(doc(db, 'kindness_themes', theme.id), {
        themeName: theme.themeName,
        weekday: theme.weekday,
        weekdayLabel: theme.weekdayLabel,
        description: theme.description,
        exampleActions: theme.exampleActions,
        illustrationKey: theme.illustrationKey,
        status: theme.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Rewards (non-competitive)
    for (const reward of DEFAULT_REWARDS) {
      batch.set(doc(db, 'rewards', reward.id), {
        rewardName: reward.rewardName,
        description: reward.description,
        criteriaLeaves: reward.criteriaLeaves,
        iconKey: reward.iconKey,
        active: reward.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    // Second small batch: connected accounts across all 4 roles
    const sampleBatch = writeBatch(db);

    const seededUsers = [
      {
        uid: 'demo_siswa_aisyah',
        username: 'sw_aisyah',
        fullName: 'Aisyah Putri',
        role: 'siswa' as UserRole,
        classId: 'class_iv',
        className: 'IV',
        parentUid: 'demo_orangtua_aisyah',
        parentName: 'Ibu Siti Aminah',
        studentNumber: '2026-041',
        nisn: '0154829101',
        birthPlaceDate: 'Bandung, 14 Mei 2016',
        employeeNo: '',
        teacherClassIds: [] as string[],
        linkedStudentIds: [] as string[],
      },
      {
        uid: 'demo_siswa_bima',
        username: 'sw_bima',
        fullName: 'Bima Pratama',
        role: 'siswa' as UserRole,
        classId: 'class_iv',
        className: 'IV',
        parentUid: 'demo_orangtua_bima',
        parentName: 'Pak Hendra Wijaya',
        studentNumber: '2026-042',
        nisn: '0154829102',
        birthPlaceDate: 'Bandung, 02 Agustus 2016',
        employeeNo: '',
        teacherClassIds: [] as string[],
        linkedStudentIds: [] as string[],
      },
      {
        uid: 'demo_siswa_citra',
        username: 'sw_citra',
        fullName: 'Citra Lestari',
        role: 'siswa' as UserRole,
        classId: 'class_iv',
        className: 'IV',
        parentUid: '',
        parentName: '',
        studentNumber: '2026-043',
        nisn: '0154829103',
        birthPlaceDate: 'Cimahi, 21 November 2016',
        employeeNo: '',
        teacherClassIds: [] as string[],
        linkedStudentIds: [] as string[],
      },
      {
        uid: 'demo_guru_rahma',
        username: 'gr_rahma',
        fullName: 'Ibu Rahma Hidayati',
        role: 'guru' as UserRole,
        classId: '',
        className: '',
        parentUid: '',
        parentName: '',
        studentNumber: '',
        employeeNo: '198804122015012003',
        teacherClassIds: ['class_iv'],
        linkedStudentIds: [] as string[],
      },
      {
        uid: 'demo_guru_budi',
        username: 'gr_budi',
        fullName: 'Pak Budi Santoso',
        role: 'guru' as UserRole,
        classId: '',
        className: '',
        parentUid: '',
        parentName: '',
        studentNumber: '',
        employeeNo: '198509202014021001',
        teacherClassIds: [] as string[],
        linkedStudentIds: [] as string[],
      },
      {
        uid: 'demo_orangtua_aisyah',
        username: 'ot_siti',
        fullName: 'Ibu Siti Aminah',
        role: 'orang_tua' as UserRole,
        classId: '',
        className: '',
        parentUid: '',
        parentName: '',
        studentNumber: '',
        employeeNo: '',
        teacherClassIds: [] as string[],
        linkedStudentIds: ['demo_siswa_aisyah'],
      },
      {
        uid: 'demo_orangtua_bima',
        username: 'ot_hendra',
        fullName: 'Pak Hendra Wijaya',
        role: 'orang_tua' as UserRole,
        classId: '',
        className: '',
        parentUid: '',
        parentName: '',
        studentNumber: '',
        employeeNo: '',
        teacherClassIds: [] as string[],
        linkedStudentIds: ['demo_siswa_bima'],
      },
    ];

    for (const u of seededUsers) {
      sampleBatch.set(doc(db, 'users', u.uid), {
        uid: u.uid,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        classId: u.classId,
        className: u.className,
        parentUid: u.parentUid,
        parentName: u.parentName,
        teacherClassIds: u.teacherClassIds,
        linkedStudentIds: u.linkedStudentIds,
        studentNumber: u.studentNumber,
        nisn: 'nisn' in u ? u.nisn : '',
        birthPlaceDate: 'birthPlaceDate' in u ? u.birthPlaceDate : '',
        employeeNo: u.employeeNo,
        hasEmailAccount: true,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const synthEmail = usernameToEmail(u.username);
      const invId = emailToInviteId(synthEmail);
      sampleBatch.set(doc(db, 'account_invitations', invId), {
        email: synthEmail,
        username: u.username,
        targetProfileUid: u.uid,
        fullName: u.fullName,
        role: u.role,
        classId: u.classId,
        className: u.className,
        parentUid: u.parentUid,
        parentName: u.parentName,
        teacherClassIds: u.teacherClassIds,
        linkedStudentIds: u.linkedStudentIds,
        studentNumber: u.studentNumber,
        nisn: 'nisn' in u ? u.nisn : '',
        birthPlaceDate: 'birthPlaceDate' in u ? u.birthPlaceDate : '',
        employeeNo: u.employeeNo,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    }

    const d0 = getDateOffsetStr(0);
    const d1 = getDateOffsetStr(1);
    const d2 = getDateOffsetStr(2);
    const d3 = getDateOffsetStr(3);

    sampleBatch.set(doc(db, 'kindness_reports', makeReportId('demo_siswa_aisyah', d3)), {
      studentUid: 'demo_siswa_aisyah',
      studentName: 'Aisyah Putri',
      classId: 'class_iv',
      className: 'IV',
      themeId: 'theme_rabu_lingkungan',
      themeName: 'Aku Cinta Lingkungan',
      activityDate: d3,
      actionSummary: 'Menyiram tanaman di taman kelas',
      story:
        'Pagi sebelum bel masuk, saya menyiram tanaman di depan kelas dan memungut daun kering agar halaman tetap bersih dan segar.',
      photoUrl: '',
      photoConsent: false,
      hasLocalPhoto: false,
      status: 'approved',
      latestTeacherNote: 'Hebat sekali Aisyah! Terima kasih sudah ikut merawat taman kelas kita.',
      verifiedByUid: 'demo_guru_rahma',
      verifiedByName: 'Ibu Rahma Hidayati',
      verifiedAt: serverTimestamp(),
      parentConfirmed: true,
      parentNote: 'Bangga dengan Aisyah, di rumah juga rajin menyiram bunga.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'kindness_reports', makeReportId('demo_siswa_aisyah', d2)), {
      studentUid: 'demo_siswa_aisyah',
      studentName: 'Aisyah Putri',
      classId: 'class_iv',
      className: 'IV',
      themeId: 'theme_kamis_menolong',
      themeName: 'Aku Suka Menolong',
      activityDate: d2,
      actionSummary: 'Membantu teman merapikan buku perpustakaan',
      story:
        'Setelah jam istirahat, saya membantu merapikan rak buku sudut baca kelas bersama teman-teman supaya mudah ditemukan kembali.',
      photoUrl: '',
      photoConsent: false,
      hasLocalPhoto: false,
      status: 'approved',
      latestTeacherNote: 'Kerja sama yang baik, Aisyah! Sudut baca jadi rapi sekali.',
      verifiedByUid: 'demo_guru_rahma',
      verifiedByName: 'Ibu Rahma Hidayati',
      verifiedAt: serverTimestamp(),
      parentConfirmed: false,
      parentNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'kindness_reports', makeReportId('demo_siswa_aisyah', d1)), {
      studentUid: 'demo_siswa_aisyah',
      studentName: 'Aisyah Putri',
      classId: 'class_iv',
      className: 'IV',
      themeId: 'theme_senin_peduli',
      themeName: 'Aku Peduli Teman',
      activityDate: d1,
      actionSummary: 'Meminjamkan pensil kepada teman sebangku',
      story:
        'Saat pelajaran menggambar, teman saya lupa membawa pensil warna. Saya meminjamkan alat tulis saya supaya kami bisa belajar bersama dengan senang.',
      photoUrl: '',
      photoConsent: false,
      hasLocalPhoto: false,
      status: 'submitted',
      parentConfirmed: false,
      parentNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'kindness_reports', makeReportId('demo_siswa_bima', d0)), {
      studentUid: 'demo_siswa_bima',
      studentName: 'Bima Pratama',
      classId: 'class_iv',
      className: 'IV',
      themeId: 'theme_selasa_hormat',
      themeName: 'Aku Hormat kepada Guru',
      activityDate: d0,
      actionSummary: 'Mengucapkan salam dan membantu membawakan buku',
      story:
        'Ketika bertemu guru di lorong sekolah, saya mengucapkan salam dengan sopan lalu membantu membawakan tumpukan buku latihan menuju ruang kelas.',
      photoUrl: '',
      photoConsent: false,
      hasLocalPhoto: false,
      status: 'submitted',
      parentConfirmed: false,
      parentNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'kindness_reports', makeReportId('demo_siswa_citra', d1)), {
      studentUid: 'demo_siswa_citra',
      studentName: 'Citra Lestari',
      classId: 'class_iv',
      className: 'IV',
      themeId: 'theme_jumat_berbagi',
      themeName: 'Aku Senang Berbagi',
      activityDate: d1,
      actionSummary: 'Berbagi bekal buah dengan teman',
      story:
        'Saya membawa potongan buah lebih banyak dan membagikannya kepada teman di dekat bangku saat waktu istirahat siang.',
      photoUrl: '',
      photoConsent: false,
      hasLocalPhoto: false,
      status: 'approved',
      latestTeacherNote: 'Indah sekali semangat berbaginya, Citra. Terus pertahankan!',
      verifiedByUid: 'demo_guru_rahma',
      verifiedByName: 'Ibu Rahma Hidayati',
      verifiedAt: serverTimestamp(),
      parentConfirmed: true,
      parentNote: 'Terima kasih sudah selalu rendah hati dan peduli teman.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      submittedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'student_rewards', 'demo_siswa_aisyah_reward_tunas'), {
      studentUid: 'demo_siswa_aisyah',
      classId: 'class_iv',
      rewardId: 'reward_tunas',
      rewardName: 'Tunas Kebaikan',
      iconKey: 'sprout',
      earnedAt: serverTimestamp(),
    });

    sampleBatch.set(doc(db, 'notifications', 'notif_aisyah_welcome'), {
      userId: 'demo_siswa_aisyah',
      title: 'Daun Kebaikan Bertambah',
      message: 'Laporanmu disetujui guru! Kamu kini memiliki 2 daun kebaikan di pohonmu.',
      type: 'approved',
      isRead: false,
      relatedReportId: makeReportId('demo_siswa_aisyah', d2),
      createdAt: serverTimestamp(),
    });

    await sampleBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Read Operations ----------
export async function fetchSchoolSettings(): Promise<SchoolSettings | null> {
  const path = 'school_settings/main';
  try {
    const snap = await getDoc(doc(db, 'school_settings', 'main'));
    return snap.exists() ? (snap.data() as SchoolSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchClasses(includeArchived = false): Promise<SchoolClass[]> {
  const path = 'classes';
  try {
    const q = includeArchived
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('isActive', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchThemes(includeArchived = false): Promise<KindnessTheme[]> {
  const path = 'kindness_themes';
  try {
    const q = includeArchived
      ? query(collection(db, path), limit(40))
      : query(collection(db, path), where('status', 'in', ['active', 'conditional']), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<KindnessTheme, 'id'>) }))
      .sort((a, b) => a.weekday - b.weekday);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchRewards(includeInactive = false): Promise<Reward[]> {
  const path = 'rewards';
  try {
    const q = includeInactive
      ? query(collection(db, path), limit(40))
      : query(collection(db, path), where('active', '==', true), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Reward, 'id'>) }))
      .sort((a, b) => a.criteriaLeaves - b.criteriaLeaves);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllUsersForAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStudentsByClass(classId: string): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, path),
      where('role', '==', 'siswa'),
      where('classId', '==', classId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStudentByUid(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchReportsByStudent(studentUid: string): Promise<KindnessReport[]> {
  const path = 'kindness_reports';
  try {
    const q = query(
      collection(db, path),
      where('studentUid', '==', studentUid),
      orderBy('activityDate', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<KindnessReport, 'id'>),
    }));
  } catch {
    try {
      const qFallback = query(
        collection(db, path),
        where('studentUid', '==', studentUid),
        limit(100)
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<KindnessReport, 'id'>) }))
        .sort((a, b) => b.activityDate.localeCompare(a.activityDate));
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr, OperationType.LIST, path);
    }
  }
}

export async function fetchReportsByClass(classId: string): Promise<KindnessReport[]> {
  const path = 'kindness_reports';
  try {
    const q = query(
      collection(db, path),
      where('classId', '==', classId),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<KindnessReport, 'id'>) }))
      .sort((a, b) => b.activityDate.localeCompare(a.activityDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllReportsForAdmin(): Promise<KindnessReport[]> {
  const path = 'kindness_reports';
  try {
    const q = query(collection(db, path), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<KindnessReport, 'id'>) }))
      .sort((a, b) => b.activityDate.localeCompare(a.activityDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStudentRewards(
  studentUid: string,
  classId?: string
): Promise<StudentReward[]> {
  const path = 'student_rewards';
  try {
    const constraints = [where('studentUid', '==', studentUid)];
    if (classId) {
      constraints.push(where('classId', '==', classId));
    }
    const q = query(collection(db, path), ...constraints, limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StudentReward, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchNotifications(userId: string): Promise<NotificationItem[]> {
  const path = 'notifications';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchVerifications(reportId: string): Promise<VerificationRecord[]> {
  const path = `kindness_reports/${reportId}/verifications`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(20)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<VerificationRecord, 'id'>) }))
      .sort((a, b) => (b.verifiedAt?.toMillis?.() ?? 0) - (a.verifiedAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchConfirmations(reportId: string): Promise<ParentConfirmation[]> {
  const path = `kindness_reports/${reportId}/confirmations`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(20)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ParentConfirmation, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Student Write Actions ----------
export async function saveOrSubmitReport(params: {
  student: UserProfile;
  theme: KindnessTheme;
  activityDate: string;
  actionSummary: string;
  story: string;
  photoUrl: string;
  photoConsent: boolean;
  hasLocalPhoto: boolean;
  mode: 'draft' | 'submitted';
  existingReport?: KindnessReport | null;
  notifyTeacherUid?: string;
  notifyParentUid?: string;
}): Promise<string> {
  const reportId = makeReportId(params.student.uid, params.activityDate);
  const path = `kindness_reports/${reportId}`;
  try {
    const safeClassId = params.student.classId || 'class_iv';
    const safeClassName = params.student.className || 'IV';
    const cleanAction = params.actionSummary.trim().slice(0, LIMITS.ACTION_SUMMARY_MAX);
    const cleanStory = params.story.trim().slice(0, LIMITS.STORY_MAX);
    const cleanUrl = params.photoUrl.trim().slice(0, LIMITS.PHOTO_URL_MAX);

    if (params.existingReport) {
      const updates: Record<string, unknown> = {
        themeId: params.theme.id,
        themeName: params.theme.themeName.slice(0, LIMITS.THEME_NAME_MAX),
        actionSummary: cleanAction,
        story: cleanStory,
        photoUrl: cleanUrl,
        photoConsent: params.photoConsent,
        hasLocalPhoto: params.hasLocalPhoto,
        status: params.mode,
        updatedAt: serverTimestamp(),
      };
      if (params.mode === 'submitted') {
        updates.submittedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'kindness_reports', reportId), updates);
    } else {
      const payload: Record<string, unknown> = {
        studentUid: params.student.uid,
        studentName: params.student.fullName.slice(0, LIMITS.FULL_NAME_MAX),
        classId: safeClassId,
        className: safeClassName.slice(0, LIMITS.CLASS_NAME_MAX),
        themeId: params.theme.id,
        themeName: params.theme.themeName.slice(0, LIMITS.THEME_NAME_MAX),
        activityDate: params.activityDate,
        actionSummary: cleanAction,
        story: cleanStory,
        photoUrl: cleanUrl,
        photoConsent: params.photoConsent,
        hasLocalPhoto: params.hasLocalPhoto,
        status: params.mode,
        parentConfirmed: false,
        parentNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.mode === 'submitted') {
        payload.submittedAt = serverTimestamp();
      }
      await setDoc(doc(db, 'kindness_reports', reportId), payload);
    }

    // Auto-notify connected Teacher AND connected Parent when submitted
    if (params.mode === 'submitted') {
      const ts = Date.now();
      if (params.notifyTeacherUid) {
        await setDoc(doc(db, 'notifications', `notif_guru_${ts}`), {
          userId: params.notifyTeacherUid,
          title: 'Laporan Baru Masuk',
          message: `${params.student.fullName} mengirim laporan kebaikan "${params.theme.themeName}".`,
          type: 'info',
          isRead: false,
          relatedReportId: reportId,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      if (params.notifyParentUid) {
        await setDoc(doc(db, 'notifications', `notif_ortu_${ts}`), {
          userId: params.notifyParentUid,
          title: 'Laporan Kebaikan Ananda',
          message: `${params.student.fullName} baru saja melaporkan kebaikan "${params.theme.themeName}". Yuk beri semangat!`,
          type: 'parent',
          isRead: false,
          relatedReportId: reportId,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  const path = `notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Teacher Verification Action ----------
export async function verifyKindnessReport(params: {
  report: KindnessReport;
  teacher: UserProfile;
  decision: 'approved' | 'revision';
  note: string;
  rewards: Reward[];
  existingStudentApprovedCount: number;
  existingStudentRewardIds: string[];
}): Promise<string[]> {
  const path = `kindness_reports/${params.report.id}`;
  try {
    const batch = writeBatch(db);
    const cleanNote = params.note.trim().slice(0, LIMITS.TEACHER_NOTE_MAX);

    batch.update(doc(db, 'kindness_reports', params.report.id), {
      status: params.decision,
      latestTeacherNote: cleanNote,
      verifiedByUid: params.teacher.uid,
      verifiedByName: params.teacher.fullName.slice(0, LIMITS.FULL_NAME_MAX),
      verifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const verifyId = `ver_${Date.now()}`;
    batch.set(doc(db, 'kindness_reports', params.report.id, 'verifications', verifyId), {
      teacherUid: params.teacher.uid,
      teacherName: params.teacher.fullName.slice(0, LIMITS.FULL_NAME_MAX),
      decision: params.decision,
      note: cleanNote,
      verifiedAt: serverTimestamp(),
    });

    const notifId = `notif_${Date.now()}`;
    const message =
      params.decision === 'approved'
        ? cleanNote || 'Hebat! Laporan kebaikanmu disetujui dan menumbuhkan 1 daun baru.'
        : `Guru memberikan saran: "${cleanNote}" Yuk, perbaiki ceritamu.`;

    batch.set(doc(db, 'notifications', notifId), {
      userId: params.report.studentUid,
      title:
        params.decision === 'approved'
          ? 'Laporan Disetujui'
          : 'Laporan Perlu Perbaikan',
      message: message.slice(0, 300),
      type: params.decision === 'approved' ? 'approved' : 'revision',
      isRead: false,
      relatedReportId: params.report.id,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    // Award badges separately so an already-existing student_rewards doc (allow update: if false)
    // can never roll back the teacher's core verification decision.
    const newlyAwardedNames: string[] = [];
    if (params.decision === 'approved') {
      const nextCount = params.existingStudentApprovedCount + 1;
      for (const reward of params.rewards) {
        if (
          reward.active &&
          nextCount >= reward.criteriaLeaves &&
          !params.existingStudentRewardIds.includes(reward.id)
        ) {
          const srId = `${params.report.studentUid}_${reward.id}`;
          try {
            const srRef = doc(db, 'student_rewards', srId);
            const existingSr = await getDoc(srRef);
            if (!existingSr.exists()) {
              await setDoc(srRef, {
                studentUid: params.report.studentUid,
                classId: params.report.classId,
                rewardId: reward.id,
                rewardName: reward.rewardName.slice(0, LIMITS.REWARD_NAME_MAX),
                iconKey: reward.iconKey,
                earnedAt: serverTimestamp(),
              });
              newlyAwardedNames.push(reward.rewardName);
            }
          } catch {
            // Non-fatal: report approval already succeeded
          }
        }
      }
    }

    return newlyAwardedNames;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Parent Confirmation Action ----------
export async function submitParentConfirmation(params: {
  report: KindnessReport;
  parent: UserProfile;
  confirmed: boolean;
  note: string;
}): Promise<void> {
  const path = `kindness_reports/${params.report.id}`;
  try {
    const cleanNote = params.note.trim().slice(0, LIMITS.PARENT_NOTE_MAX);
    const batch = writeBatch(db);

    batch.update(doc(db, 'kindness_reports', params.report.id), {
      parentConfirmed: params.confirmed,
      parentNote: cleanNote,
      updatedAt: serverTimestamp(),
    });

    const confirmId = `conf_${Date.now()}`;
    batch.set(doc(db, 'kindness_reports', params.report.id, 'confirmations', confirmId), {
      parentUid: params.parent.uid,
      parentName: params.parent.fullName.slice(0, LIMITS.FULL_NAME_MAX),
      confirmed: params.confirmed,
      note: cleanNote,
      createdAt: serverTimestamp(),
    });

    if (cleanNote || params.confirmed) {
      batch.set(doc(db, 'notifications', `notif_${Date.now()}`), {
        userId: params.report.studentUid,
        title: 'Semangat dari Orang Tua',
        message: (
          cleanNote || `${params.parent.fullName} mengonfirmasi kegiatan baikmu. Terus semangat!`
        ).slice(0, 300),
        type: 'parent',
        isRead: false,
        relatedReportId: params.report.id,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Admin Write Actions ----------
export async function saveTheme(params: {
  id?: string;
  themeName: string;
  weekday: number;
  weekdayLabel: string;
  description: string;
  exampleActions: string[];
  illustrationKey: KindnessTheme['illustrationKey'];
  status: ThemeStatus;
}): Promise<void> {
  const themeId =
    params.id || `theme_${sanitizeIdSegment(params.weekdayLabel)}_${Date.now().toString().slice(-4)}`;
  const path = `kindness_themes/${themeId}`;
  try {
    const cleanExamples = params.exampleActions
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, LIMITS.EXAMPLE_ACTIONS_MAX);

    if (params.id) {
      await updateDoc(doc(db, 'kindness_themes', themeId), {
        themeName: params.themeName.trim().slice(0, LIMITS.THEME_NAME_MAX),
        weekday: params.weekday,
        weekdayLabel: params.weekdayLabel,
        description: params.description.trim().slice(0, LIMITS.THEME_DESC_MAX),
        exampleActions: cleanExamples,
        illustrationKey: params.illustrationKey,
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'kindness_themes', themeId), {
        themeName: params.themeName.trim().slice(0, LIMITS.THEME_NAME_MAX),
        weekday: params.weekday,
        weekdayLabel: params.weekdayLabel,
        description: params.description.trim().slice(0, LIMITS.THEME_DESC_MAX),
        exampleActions: cleanExamples,
        illustrationKey: params.illustrationKey,
        status: params.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Saves a class AND automatically updates the assigned teacher's `teacherClassIds`
 * so the teacher immediately sees every student in this class!
 */
export async function saveSchoolClass(params: {
  id?: string;
  name: string;
  gradeLevel: number;
  academicYear: string;
  teacherUid?: string;
  teacherName?: string;
  isActive: boolean;
  allUsers?: UserProfile[];
  previousTeacherUid?: string;
}): Promise<void> {
  const classId = params.id || `class_${sanitizeIdSegment(params.name)}`;
  const path = `classes/${classId}`;
  try {
    const batch = writeBatch(db);
    if (params.id) {
      batch.update(doc(db, 'classes', classId), {
        name: params.name.trim().slice(0, LIMITS.CLASS_NAME_MAX),
        gradeLevel: params.gradeLevel,
        academicYear: params.academicYear.trim().slice(0, LIMITS.ACADEMIC_YEAR_MAX),
        teacherUid: params.teacherUid || '',
        teacherName: params.teacherName || '',
        isActive: params.isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'classes', classId), {
        name: params.name.trim().slice(0, LIMITS.CLASS_NAME_MAX),
        gradeLevel: params.gradeLevel,
        academicYear: params.academicYear.trim().slice(0, LIMITS.ACADEMIC_YEAR_MAX),
        teacherUid: params.teacherUid || '',
        teacherName: params.teacherName || '',
        isActive: params.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Bidirectional sync: remove classId from previous teacher (and any linked login counterpart)
    if (params.allUsers && params.previousTeacherUid && params.previousTeacherUid !== params.teacherUid) {
      const oldMatches = params.allUsers.filter(
        (u) =>
          u.uid === params.previousTeacherUid ||
          u.linkedProfileUid === params.previousTeacherUid ||
          (params.allUsers || []).some(
            (x) => x.uid === params.previousTeacherUid && x.linkedProfileUid === u.uid
          )
      );
      const seenOld = new Set<string>();
      for (const oldTeacher of oldMatches) {
        if (seenOld.has(oldTeacher.uid)) continue;
        seenOld.add(oldTeacher.uid);
        const nextIds = (oldTeacher.teacherClassIds || []).filter((id) => id !== classId);
        batch.update(doc(db, 'users', oldTeacher.uid), {
          teacherClassIds: nextIds,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Bidirectional sync: add classId to newly assigned teacher (and any linked login counterpart)
    if (params.allUsers && params.teacherUid) {
      const newMatches = params.allUsers.filter(
        (u) =>
          u.uid === params.teacherUid ||
          u.linkedProfileUid === params.teacherUid ||
          (params.allUsers || []).some(
            (x) => x.uid === params.teacherUid && x.linkedProfileUid === u.uid
          )
      );
      const seenNew = new Set<string>();
      for (const newTeacher of newMatches) {
        if (seenNew.has(newTeacher.uid)) continue;
        seenNew.add(newTeacher.uid);
        const setIds = new Set(newTeacher.teacherClassIds || []);
        setIds.add(classId);
        batch.update(doc(db, 'users', newTeacher.uid), {
          teacherClassIds: Array.from(setIds).slice(0, 10),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Deletes a class safely while unlinking homeroom teacher(s) and optionally
 * migrating affected students, pending invitations, and reports to another class.
 */
export async function deleteSchoolClass(params: {
  classId: string;
  migrateToClassId?: string;
  allUsers: UserProfile[];
  allClasses: SchoolClass[];
  allInvitations?: AccountInvitation[];
  allReports?: KindnessReport[];
}): Promise<{ migratedStudents: number; unlinkedTeachers: number; migratedReports: number }> {
  const path = `classes/${params.classId}`;
  const targetClass =
    params.migrateToClassId && params.migrateToClassId !== params.classId
      ? params.allClasses.find((c) => c.id === params.migrateToClassId)
      : undefined;

  let migratedStudents = 0;
  let unlinkedTeachers = 0;
  let migratedReports = 0;

  try {
    type Op = (batch: ReturnType<typeof writeBatch>) => void;
    const ops: Op[] = [];

    ops.push((batch) => batch.delete(doc(db, 'classes', params.classId)));

    for (const user of params.allUsers) {
      if (user.role === 'guru' && (user.teacherClassIds || []).includes(params.classId)) {
        const nextIds = (user.teacherClassIds || []).filter((id) => id !== params.classId);
        unlinkedTeachers++;
        ops.push((batch) =>
          batch.update(doc(db, 'users', user.uid), {
            teacherClassIds: nextIds,
            updatedAt: serverTimestamp(),
          })
        );
      } else if (user.role === 'siswa' && user.classId === params.classId) {
        migratedStudents++;
        ops.push((batch) =>
          batch.update(doc(db, 'users', user.uid), {
            classId: targetClass ? targetClass.id : '',
            className: targetClass ? targetClass.name.slice(0, LIMITS.CLASS_NAME_MAX) : '',
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    for (const inv of params.allInvitations || []) {
      const invUpdates: Record<string, unknown> = {};
      if (inv.classId === params.classId) {
        invUpdates.classId = targetClass ? targetClass.id : '';
        invUpdates.className = targetClass ? targetClass.name.slice(0, LIMITS.CLASS_NAME_MAX) : '';
      }
      if ((inv.teacherClassIds || []).includes(params.classId)) {
        invUpdates.teacherClassIds = (inv.teacherClassIds || []).filter((id) => id !== params.classId);
      }
      if (Object.keys(invUpdates).length > 0) {
        invUpdates.updatedAt = serverTimestamp();
        ops.push((batch) => batch.update(doc(db, 'account_invitations', inv.id), invUpdates));
      }
    }

    if (targetClass) {
      for (const report of params.allReports || []) {
        if (report.classId === params.classId) {
          migratedReports++;
          ops.push((batch) =>
            batch.update(doc(db, 'kindness_reports', report.id), {
              classId: targetClass.id,
              className: targetClass.name.slice(0, LIMITS.CLASS_NAME_MAX),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
    }

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK).forEach((fn) => fn(batch));
      await batch.commit();
    }

    return { migratedStudents, unlinkedTeachers, migratedReports };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveReward(params: {
  id?: string;
  rewardName: string;
  description: string;
  criteriaLeaves: number;
  iconKey: Reward['iconKey'];
  active: boolean;
}): Promise<void> {
  const rewardId =
    params.id || `reward_${sanitizeIdSegment(params.rewardName)}_${Date.now().toString().slice(-3)}`;
  const path = `rewards/${rewardId}`;
  try {
    if (params.id) {
      await updateDoc(doc(db, 'rewards', rewardId), {
        rewardName: params.rewardName.trim().slice(0, LIMITS.REWARD_NAME_MAX),
        description: params.description.trim().slice(0, LIMITS.REWARD_DESC_MAX),
        criteriaLeaves: params.criteriaLeaves,
        iconKey: params.iconKey,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'rewards', rewardId), {
        rewardName: params.rewardName.trim().slice(0, LIMITS.REWARD_NAME_MAX),
        description: params.description.trim().slice(0, LIMITS.REWARD_DESC_MAX),
        criteriaLeaves: params.criteriaLeaves,
        iconKey: params.iconKey,
        active: params.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateSchoolSettings(params: {
  adminUid: string;
  schoolName: string;
  npsn: string;
  schoolLevel: string;
  address: string;
  city: string;
  province: string;
  postalCode: string;
  schoolPhone: string;
  schoolEmail: string;
  website: string;
  principalName: string;
  principalNip: string;
  coordinatorName: string;
  motto: string;
  logoUrl: string;
  hasLocalLogo: boolean;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  periodStart: string;
  periodEnd: string;
  saturdayActive: boolean;
  specialThemeNote: string;
  seededInitialData?: boolean;
}): Promise<void> {
  const path = 'school_settings/main';
  try {
    await setDoc(
      doc(db, 'school_settings', 'main'),
      {
        schoolName: params.schoolName.trim().slice(0, LIMITS.SCHOOL_NAME_MAX),
        npsn: params.npsn.trim().slice(0, LIMITS.NPSN_MAX),
        schoolLevel: params.schoolLevel.trim().slice(0, 40),
        address: params.address.trim().slice(0, LIMITS.ADDRESS_MAX),
        city: params.city.trim().slice(0, LIMITS.CITY_MAX),
        province: params.province.trim().slice(0, LIMITS.PROVINCE_MAX),
        postalCode: params.postalCode.trim().slice(0, LIMITS.POSTAL_MAX),
        schoolPhone: params.schoolPhone.trim().slice(0, LIMITS.PHONE_MAX),
        schoolEmail: params.schoolEmail.trim().slice(0, 120),
        website: params.website.trim().slice(0, LIMITS.WEBSITE_MAX),
        principalName: params.principalName.trim().slice(0, LIMITS.FULL_NAME_MAX),
        principalNip: params.principalNip.trim().slice(0, LIMITS.NIP_MAX),
        coordinatorName: params.coordinatorName.trim().slice(0, LIMITS.FULL_NAME_MAX),
        motto: params.motto.trim().slice(0, LIMITS.MOTTO_MAX),
        logoUrl: params.logoUrl.trim().slice(0, LIMITS.PHOTO_URL_MAX),
        hasLocalLogo: Boolean(params.hasLocalLogo),
        academicYear: params.academicYear.trim().slice(0, LIMITS.ACADEMIC_YEAR_MAX),
        semester: params.semester,
        periodStart: params.periodStart,
        periodEnd: params.periodEnd,
        saturdayActive: params.saturdayActive,
        specialThemeNote: params.specialThemeNote.trim().slice(0, LIMITS.SPECIAL_NOTE_MAX),
        seededInitialData: Boolean(params.seededInitialData),
        updatedAt: serverTimestamp(),
        updatedBy: params.adminUid,
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Saves a user account AND maintains BIDIRECTIONAL relationships automatically:
 * - Siswa <-> Orang Tua (`student.parentUid` <-> `parent.linkedStudentIds`)
 * - Guru <-> Kelas (`teacher.teacherClassIds` <-> `class.teacherUid`)
 * - Optional Google email -> `account_invitations` for automatic claim on first login
 * - Private contact (`email`, `phone`) -> `users/{uid}/private/contact`
 */
export async function adminSaveUser(params: {
  uid: string;
  username?: string;
  fullName: string;
  role: UserRole;
  classId?: string;
  className?: string;
  parentUid?: string;
  parentName?: string;
  teacherClassIds?: string[];
  linkedStudentIds?: string[];
  studentNumber?: string;
  nisn?: string;
  birthPlaceDate?: string;
  employeeNo?: string;
  email?: string;
  phone?: string;
  isActive: boolean;
  isNew: boolean;
  allUsers: UserProfile[];
  allClasses: SchoolClass[];
}): Promise<void> {
  const path = `users/${params.uid}`;
  try {
    const batch = writeBatch(db);
    const cleanEmail = (params.email || '').trim().toLowerCase().slice(0, LIMITS.EMAIL_MAX);
    const cleanUsername = (params.username || '').trim().toLowerCase().slice(0, 50);
    const cleanPhone = (params.phone || '').trim().slice(0, LIMITS.PHONE_MAX);
    const cleanNisn =
      params.role === 'siswa' ? (params.nisn || '').trim().slice(0, LIMITS.NISN_MAX) : '';
    const cleanBirthPlaceDate =
      params.role === 'siswa'
        ? (params.birthPlaceDate || '').trim().slice(0, LIMITS.BIRTH_PLACE_DATE_MAX)
        : '';
    const prevUser = params.allUsers.find((u) => u.uid === params.uid);

    const userData: Record<string, unknown> = {
      uid: params.uid,
      ...(cleanUsername ? { username: cleanUsername } : {}),
      fullName: params.fullName.trim().slice(0, LIMITS.FULL_NAME_MAX),
      role: params.role,
      classId: params.role === 'siswa' ? params.classId || '' : '',
      className: params.role === 'siswa' ? params.className || '' : '',
      parentUid: params.role === 'siswa' ? params.parentUid || '' : '',
      parentName: params.role === 'siswa' ? params.parentName || '' : '',
      teacherClassIds: params.role === 'guru' ? (params.teacherClassIds || []).slice(0, 10) : [],
      linkedStudentIds: params.role === 'orang_tua' ? (params.linkedStudentIds || []).slice(0, 10) : [],
      studentNumber: params.role === 'siswa' ? (params.studentNumber || '').slice(0, 30) : '',
      nisn: cleanNisn,
      birthPlaceDate: cleanBirthPlaceDate,
      employeeNo: params.role === 'guru' || params.role === 'admin' ? (params.employeeNo || '').slice(0, 30) : '',
      hasEmailAccount: Boolean(cleanEmail || cleanUsername || prevUser?.hasEmailAccount),
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    };

    if (params.isNew) {
      userData.createdAt = serverTimestamp();
      batch.set(doc(db, 'users', params.uid), userData);
    } else {
      batch.update(doc(db, 'users', params.uid), userData);
      // Keep any linked/claimed counterpart document in sync so permissions never drift
      const counterparts = params.allUsers.filter(
        (u) =>
          u.uid !== params.uid &&
          (u.linkedProfileUid === params.uid ||
            (prevUser?.linkedProfileUid && u.uid === prevUser.linkedProfileUid))
      );
      for (const cp of counterparts) {
        batch.update(doc(db, 'users', cp.uid), {
          ...userData,
          uid: cp.uid,
        });
      }
    }

    // Bersihkan koneksi lama apabila peran akun berubah
    if (prevUser && prevUser.role !== params.role) {
      if (prevUser.role === 'siswa' && prevUser.parentUid) {
        const oldParent = params.allUsers.find((u) => u.uid === prevUser.parentUid);
        if (oldParent) {
          batch.update(doc(db, 'users', oldParent.uid), {
            linkedStudentIds: (oldParent.linkedStudentIds || []).filter((id) => id !== params.uid),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (prevUser.role === 'orang_tua') {
        for (const kidUid of prevUser.linkedStudentIds || []) {
          const kid = params.allUsers.find((u) => u.uid === kidUid);
          if (kid && kid.parentUid === params.uid) {
            batch.update(doc(db, 'users', kid.uid), {
              parentUid: '',
              parentName: '',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      if (prevUser.role === 'guru') {
        for (const cls of params.allClasses) {
          if (cls.teacherUid === params.uid) {
            batch.update(doc(db, 'classes', cls.id), {
              teacherUid: '',
              teacherName: '',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    // Bidirectional Sync 1: Siswa <-> Orang Tua
    if (params.role === 'siswa') {
      const oldParentUid = prevUser?.parentUid || '';
      const newParentUid = params.parentUid || '';

      if (oldParentUid && oldParentUid !== newParentUid) {
        const oldParent = params.allUsers.find((u) => u.uid === oldParentUid);
        if (oldParent) {
          batch.update(doc(db, 'users', oldParent.uid), {
            linkedStudentIds: (oldParent.linkedStudentIds || []).filter((id) => id !== params.uid),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (newParentUid) {
        const newParent = params.allUsers.find((u) => u.uid === newParentUid);
        if (newParent) {
          const setKids = new Set(newParent.linkedStudentIds || []);
          setKids.add(params.uid);
          batch.update(doc(db, 'users', newParent.uid), {
            linkedStudentIds: Array.from(setKids).slice(0, 10),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    // Bidirectional Sync 2: Orang Tua <-> Siswa
    if (params.role === 'orang_tua') {
      const oldKids = new Set(prevUser?.linkedStudentIds || []);
      const newKids = new Set(params.linkedStudentIds || []);

      // Removed children
      for (const kidUid of oldKids) {
        if (!newKids.has(kidUid)) {
          const kid = params.allUsers.find((u) => u.uid === kidUid);
          if (kid && kid.parentUid === params.uid) {
            batch.update(doc(db, 'users', kid.uid), {
              parentUid: '',
              parentName: '',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      // Added/kept children
      for (const kidUid of newKids) {
        const kid = params.allUsers.find((u) => u.uid === kidUid);
        if (kid) {
          batch.update(doc(db, 'users', kid.uid), {
            parentUid: params.uid,
            parentName: params.fullName.trim().slice(0, LIMITS.FULL_NAME_MAX),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    // Bidirectional Sync 3: Guru <-> Kelas
    if (params.role === 'guru') {
      const newClassSet = new Set(params.teacherClassIds || []);
      for (const cls of params.allClasses) {
        if (newClassSet.has(cls.id)) {
          batch.update(doc(db, 'classes', cls.id), {
            teacherUid: params.uid,
            teacherName: params.fullName.trim().slice(0, LIMITS.FULL_NAME_MAX),
            updatedAt: serverTimestamp(),
          });
        } else if (cls.teacherUid === params.uid) {
          batch.update(doc(db, 'classes', cls.id), {
            teacherUid: '',
            teacherName: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    // Store private contact info if provided
    if (cleanEmail || cleanPhone) {
      batch.set(
        doc(db, 'users', params.uid, 'private', 'contact'),
        {
          ...(cleanEmail ? { email: cleanEmail } : {}),
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    // Create/Update Email Invitation so user auto-connects when logging in with Google
    const baseInvitePayload = {
      ...(cleanUsername ? { username: cleanUsername } : {}),
      targetProfileUid: params.uid,
      fullName: params.fullName.trim().slice(0, LIMITS.FULL_NAME_MAX),
      role: params.role,
      classId: params.role === 'siswa' ? params.classId || '' : '',
      className: params.role === 'siswa' ? params.className || '' : '',
      parentUid: params.role === 'siswa' ? params.parentUid || '' : '',
      parentName: params.role === 'siswa' ? params.parentName || '' : '',
      teacherClassIds: params.role === 'guru' ? (params.teacherClassIds || []).slice(0, 10) : [],
      linkedStudentIds: params.role === 'orang_tua' ? (params.linkedStudentIds || []).slice(0, 10) : [],
      studentNumber: params.role === 'siswa' ? (params.studentNumber || '').slice(0, 30) : '',
      nisn: cleanNisn,
      birthPlaceDate: cleanBirthPlaceDate,
      employeeNo: params.role === 'guru' || params.role === 'admin' ? (params.employeeNo || '').slice(0, 30) : '',
      status: 'pending',
      updatedAt: serverTimestamp(),
    };

    if (cleanEmail) {
      const invId = emailToInviteId(cleanEmail);
      batch.set(
        doc(db, 'account_invitations', invId),
        {
          email: cleanEmail,
          ...baseInvitePayload,
        },
        { merge: true }
      );
    }

    // Create/Update Username Invitation so user auto-connects when logging in with Username + Password
    if (cleanUsername) {
      const synthEmail = usernameToEmail(cleanUsername);
      if (synthEmail !== cleanEmail) {
        const invId = emailToInviteId(synthEmail);
        batch.set(
          doc(db, 'account_invitations', invId),
          {
            email: synthEmail,
            ...baseInvitePayload,
          },
          { merge: true }
        );
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminToggleUserActive(params: {
  uid: string;
  adminUid: string;
  isActive: boolean;
  allUsers: UserProfile[];
}): Promise<void> {
  if (params.uid === params.adminUid && !params.isActive) {
    throw new Error('Anda tidak dapat menonaktifkan akun Admin yang sedang digunakan.');
  }
  const target = params.allUsers.find((u) => u.uid === params.uid);
  if (!target) throw new Error('Akun pengguna tidak ditemukan.');
  if (target.role === 'admin' && target.isActive && !params.isActive) {
    const otherActiveAdmins = params.allUsers.filter(
      (u) => u.uid !== params.uid && u.role === 'admin' && u.isActive
    );
    if (otherActiveAdmins.length === 0) {
      throw new Error('Harus tersisa minimal 1 akun Admin aktif.');
    }
  }
  const path = `users/${params.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', params.uid), {
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    });
    const counterparts = params.allUsers.filter(
      (u) =>
        u.uid !== params.uid &&
        (u.linkedProfileUid === params.uid ||
          (target.linkedProfileUid && u.uid === target.linkedProfileUid))
    );
    for (const cp of counterparts) {
      if (cp.uid === params.adminUid) continue;
      batch.update(doc(db, 'users', cp.uid), {
        isActive: params.isActive,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteUser(params: {
  uid: string;
  adminUid: string;
  allUsers: UserProfile[];
  allClasses: SchoolClass[];
  allInvitations?: AccountInvitation[];
}): Promise<void> {
  if (params.uid === params.adminUid) {
    throw new Error('Anda tidak dapat menghapus akun Admin yang sedang digunakan.');
  }
  const target = params.allUsers.find((u) => u.uid === params.uid);
  if (!target) throw new Error('Akun pengguna tidak ditemukan.');
  if (target.role === 'admin' && target.isActive) {
    const otherActiveAdmins = params.allUsers.filter(
      (u) => u.uid !== params.uid && u.role === 'admin' && u.isActive
    );
    if (otherActiveAdmins.length === 0) {
      throw new Error('Tidak dapat menghapus akun Admin aktif terakhir.');
    }
  }

  const path = `users/${params.uid}`;
  try {
    const batch = writeBatch(db);

    // Lepaskan semua tautan anak/orang tua pada dokumen user lain
    for (const u of params.allUsers) {
      if (u.uid === params.uid) continue;
      const updates: Record<string, unknown> = {};
      if ((u.linkedStudentIds || []).includes(params.uid)) {
        updates.linkedStudentIds = (u.linkedStudentIds || []).filter((id) => id !== params.uid);
      }
      if (u.parentUid === params.uid) {
        updates.parentUid = '';
        updates.parentName = '';
      }
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = serverTimestamp();
        batch.update(doc(db, 'users', u.uid), updates);
      }
    }

    // Lepaskan penugasan wali kelas pada semua rombongan belajar
    for (const cls of params.allClasses) {
      if (cls.teacherUid === params.uid) {
        batch.update(doc(db, 'classes', cls.id), {
          teacherUid: '',
          teacherName: '',
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Hapus undangan akun terkait agar username/email bisa dipakai ulang jika perlu
    for (const inv of params.allInvitations || []) {
      if (inv.targetProfileUid === params.uid) {
        batch.delete(doc(db, 'account_invitations', inv.id));
      }
    }

    // Hapus kontak privat & profil user
    batch.delete(doc(db, 'users', params.uid, 'private', 'contact'));
    batch.delete(doc(db, 'users', params.uid));

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Menggabungkan dokumen profil awal yang sudah diklaim ke dokumen akun login aktif,
 * memindahkan tautan kelas/orang tua/undangan, lalu menghapus dokumen duplikatnya.
 * Field `linkedProfileUid` dipertahankan agar laporan lama tetap terhubung ke siswa yang sama.
 */
export async function adminConsolidateDuplicateProfiles(params: {
  adminUid: string;
  allUsers: UserProfile[];
  allClasses: SchoolClass[];
  allInvitations: AccountInvitation[];
}): Promise<{ mergedPairs: number; deletedDocs: number }> {
  const userByUid = new Map(params.allUsers.map((u) => [u.uid, u]));
  const pairs: Array<{ live: UserProfile; dup: UserProfile }> = [];
  const pairedDupUids = new Set<string>();

  // 1. Explicit linkedProfileUid pairs (created on first login)
  for (const u of params.allUsers) {
    if (!u.linkedProfileUid || u.linkedProfileUid === u.uid) continue;
    const orig = userByUid.get(u.linkedProfileUid);
    if (!orig || orig.uid === params.adminUid || pairedDupUids.has(orig.uid)) continue;
    if (orig.role === 'admin') continue;
    pairs.push({ live: u, dup: orig });
    pairedDupUids.add(orig.uid);
  }

  // 2. Same role + non-empty username pairs not yet linked
  const byRoleUsername = new Map<string, UserProfile[]>();
  for (const u of params.allUsers) {
    if (pairedDupUids.has(u.uid) || u.role === 'admin') continue;
    const un = (u.username || '').trim().toLowerCase();
    if (!un) continue;
    const key = `${u.role}:${un}`;
    const list = byRoleUsername.get(key) || [];
    list.push(u);
    byRoleUsername.set(key, list);
  }
  for (const list of byRoleUsername.values()) {
    if (list.length <= 1) continue;
    // Prefer account with linkedProfileUid or most recently updated
    const sorted = [...list].sort((a, b) => {
      const la = a.linkedProfileUid ? 1 : 0;
      const lb = b.linkedProfileUid ? 1 : 0;
      if (la !== lb) return lb - la;
      const ta = a.updatedAt?.toMillis?.() ?? 0;
      const tb = b.updatedAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    const winner = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      const dup = sorted[i];
      if (dup.uid === params.adminUid || pairedDupUids.has(dup.uid)) continue;
      pairs.push({ live: winner, dup });
      pairedDupUids.add(dup.uid);
    }
  }

  if (pairs.length === 0) {
    return { mergedPairs: 0, deletedDocs: 0 };
  }

  const remap = new Map<string, string>();
  for (const p of pairs) {
    remap.set(p.dup.uid, p.live.uid);
  }

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const { live, dup } of pairs) {
    const mergedTeacherClasses = Array.from(
      new Set([...(live.teacherClassIds || []), ...(dup.teacherClassIds || [])])
    ).slice(0, 10);
    const mergedKids = Array.from(
      new Set([
        ...(live.linkedStudentIds || []),
        ...(dup.linkedStudentIds || []),
      ])
    )
      .map((id) => remap.get(id) || id)
      .slice(0, 10);

    const liveUpdates: Record<string, unknown> = {
      fullName: (live.fullName || dup.fullName || 'Pengguna').slice(0, LIMITS.FULL_NAME_MAX),
      username: (live.username || dup.username || '').slice(0, 50),
      classId: live.classId || dup.classId || '',
      className: live.className || dup.className || '',
      parentUid: remap.get(live.parentUid || dup.parentUid || '') || live.parentUid || dup.parentUid || '',
      parentName: live.parentName || dup.parentName || '',
      teacherClassIds: live.role === 'guru' ? mergedTeacherClasses : [],
      linkedStudentIds: live.role === 'orang_tua' ? mergedKids : [],
      studentNumber: live.studentNumber || dup.studentNumber || '',
      nisn: live.nisn || dup.nisn || '',
      birthPlaceDate: live.birthPlaceDate || dup.birthPlaceDate || '',
      employeeNo: live.employeeNo || dup.employeeNo || '',
      linkedProfileUid: live.linkedProfileUid || dup.uid,
      updatedAt: serverTimestamp(),
    };

    ops.push((batch) => batch.update(doc(db, 'users', live.uid), liveUpdates));
  }

  // Re-link classes pointing to duplicate teacher UID
  for (const cls of params.allClasses) {
    const nextTeacherUid = cls.teacherUid ? remap.get(cls.teacherUid) : undefined;
    if (nextTeacherUid) {
      ops.push((batch) =>
        batch.update(doc(db, 'classes', cls.id), {
          teacherUid: nextTeacherUid,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Re-link remaining non-deleted users pointing to duplicate parent or student UID
  for (const u of params.allUsers) {
    if (pairedDupUids.has(u.uid)) continue;
    const isAlreadyUpdatedLive = pairs.some((p) => p.live.uid === u.uid);
    if (isAlreadyUpdatedLive) continue;
    const nextParent = u.parentUid ? remap.get(u.parentUid) : undefined;
    const curKids = u.linkedStudentIds || [];
    const nextKids = Array.from(new Set(curKids.map((id) => remap.get(id) || id))).slice(0, 10);
    const kidsChanged =
      nextKids.length !== curKids.length || nextKids.some((id, idx) => id !== curKids[idx]);
    if (nextParent || kidsChanged) {
      const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (nextParent) updates.parentUid = nextParent;
      if (kidsChanged) updates.linkedStudentIds = nextKids;
      ops.push((batch) => batch.update(doc(db, 'users', u.uid), updates));
    }
  }

  // Re-link invitations pointing to duplicate UID
  for (const inv of params.allInvitations) {
    const nextTarget = remap.get(inv.targetProfileUid);
    if (nextTarget) {
      ops.push((batch) =>
        batch.update(doc(db, 'account_invitations', inv.id), {
          targetProfileUid: nextTarget,
          claimedByUid: nextTarget,
          status: 'claimed',
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Delete redundant duplicate user docs + contact docs
  for (const { dup } of pairs) {
    ops.push((batch) => batch.delete(doc(db, 'users', dup.uid, 'private', 'contact')));
    ops.push((batch) => batch.delete(doc(db, 'users', dup.uid)));
  }

  // Commit in chunks of 400 to stay safely within Firestore batch limit (500)
  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + CHUNK)) {
      op(batch);
    }
    await batch.commit();
  }

  return { mergedPairs: pairs.length, deletedDocs: pairs.length };
}

/**
 * Ensures a valid pending `account_invitations` document exists for a user profile
 * so first-time Username & Password login always maps to the right role & links.
 */
export async function adminRepairInvitationForUser(params: {
  user: UserProfile;
  username: string;
}): Promise<void> {
  const cleanUsername = params.username.trim().toLowerCase().slice(0, 50);
  if (!cleanUsername) return;
  const synthEmail = usernameToEmail(cleanUsername);
  const invId = emailToInviteId(synthEmail);
  const path = `account_invitations/${invId}`;
  try {
    const safeName = (params.user.fullName || cleanUsername).trim().slice(0, LIMITS.FULL_NAME_MAX);
    const payload: Record<string, unknown> = {
      email: synthEmail,
      username: cleanUsername,
      targetProfileUid: params.user.uid,
      fullName: safeName.length >= 2 ? safeName : 'Pengguna',
      role: params.user.role,
      classId: params.user.role === 'siswa' ? (params.user.classId || '') : '',
      className: params.user.role === 'siswa' ? (params.user.className || '') : '',
      parentUid: params.user.role === 'siswa' ? (params.user.parentUid || '') : '',
      parentName: params.user.role === 'siswa' ? (params.user.parentName || '') : '',
      teacherClassIds: params.user.role === 'guru' ? (params.user.teacherClassIds || []).slice(0, 10) : [],
      linkedStudentIds: params.user.role === 'orang_tua' ? (params.user.linkedStudentIds || []).slice(0, 10) : [],
      studentNumber: params.user.role === 'siswa' ? (params.user.studentNumber || '').slice(0, 30) : '',
      nisn: params.user.role === 'siswa' ? (params.user.nisn || '').slice(0, 20) : '',
      birthPlaceDate: params.user.role === 'siswa' ? (params.user.birthPlaceDate || '').slice(0, 80) : '',
      employeeNo:
        params.user.role === 'guru' || params.user.role === 'admin'
          ? (params.user.employeeNo || '').slice(0, 30)
          : '',
      status: 'pending',
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'account_invitations', invId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
