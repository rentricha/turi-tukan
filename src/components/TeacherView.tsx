import { useEffect, useMemo, useState } from 'react';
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
  ArrowLeft,
  CheckCircle2,
  Download,
  MessageSquareHeart,
  Printer,
  Search,
} from 'lucide-react';
import {
  fetchAllReportsForAdmin,
  fetchAllUsersForAdmin,
  fetchReportsByClass,
  fetchStudentRewards,
  fetchStudentsByClass,
  fetchVerifications,
  verifyKindnessReport,
} from '../lib/dataService';
import { getLocalPhoto } from '../lib/localPhotoStore';
import {
  KindnessReport,
  Reward,
  SchoolClass,
  SchoolSettings,
  UserProfile,
  VerificationRecord,
} from '../lib/types';
import {
  exportReportsToCsv,
  formatIndonesianDate,
  formatShortDate,
  getTodayDateStr,
  LIMITS,
} from '../lib/validation';
import { StatusText } from './StatusText';
import { SchoolLetterhead, SchoolSignatureBlock } from './SchoolLetterhead';

type TeacherMenu = 'ringkasan' | 'verifikasi' | 'siswa' | 'rekap';

interface TeacherViewProps {
  teacher: UserProfile;
  isAdminPreview?: boolean;
  classes: SchoolClass[];
  rewards: Reward[];
  settings: SchoolSettings | null;
}

export function TeacherView({
  teacher,
  isAdminPreview = false,
  classes,
  rewards,
  settings,
}: TeacherViewProps) {
  const [menu, setMenu] = useState<TeacherMenu>('ringkasan');
  const assignedClasses = useMemo(() => {
    if (isAdminPreview) return classes.filter((c) => c.isActive);
    const ids = (teacher.teacherClassIds || []).map((id) => String(id || '').trim().toLowerCase());
    const tUid = String(teacher.uid || '').trim().toLowerCase();
    const tLinked = String(teacher.linkedProfileUid || '').trim().toLowerCase();
    return classes.filter((c) => {
      const cId = String(c.id || '').trim().toLowerCase();
      const cTeacher = String(c.teacherUid || '').trim().toLowerCase();
      return (
        ids.includes(cId) ||
        (Boolean(tUid) && cTeacher === tUid) ||
        (Boolean(tLinked) && cTeacher === tLinked)
      );
    });
  }, [classes, teacher.teacherClassIds, teacher.uid, teacher.linkedProfileUid, isAdminPreview]);

  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [reports, setReports] = useState<KindnessReport[]>([]);
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<'harian' | 'mingguan' | 'bulanan' | 'semester'>('mingguan');

  // Verification detail state
  const [selectedReport, setSelectedReport] = useState<KindnessReport | null>(null);
  const [teacherNote, setTeacherNote] = useState('');
  const [verError, setVerError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [verHistory, setVerHistory] = useState<VerificationRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedClassId && assignedClasses.length > 0) {
      setSelectedClassId(assignedClasses[0].id);
    }
  }, [assignedClasses, selectedClassId]);

  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setLoadError(null);
    const dedupeActiveStudents = (list: UserProfile[]) => {
      const claimedTargets = new Set(
        list
          .map((u) => u.linkedProfileUid)
          .filter((id): id is string => Boolean(id))
      );
      const activeOnly = list.filter((u) => u.isActive !== false && !claimedTargets.has(u.uid));
      const activeIds = new Set<string>();
      for (const u of activeOnly) {
        activeIds.add(u.uid);
        if (u.linkedProfileUid) activeIds.add(u.linkedProfileUid);
      }
      return { activeOnly, activeIds };
    };
    try {
      if (isAdminPreview && !selectedClassId) {
        const [allReps, allUsers] = await Promise.all([
          fetchAllReportsForAdmin(),
          fetchAllUsersForAdmin(),
        ]);
        const { activeOnly, activeIds } = dedupeActiveStudents(
          allUsers.filter((u) => u.role === 'siswa')
        );
        setStudents(activeOnly);
        setReports(allReps.filter((r) => activeIds.has(r.studentUid)));
      } else if (selectedClassId) {
        const [repData, stuData] = await Promise.all([
          fetchReportsByClass(selectedClassId),
          fetchStudentsByClass(selectedClassId),
        ]);
        const { activeOnly, activeIds } = dedupeActiveStudents(stuData);
        setStudents(activeOnly);
        setReports(repData.filter((r) => activeIds.has(r.studentUid)));
      } else {
        setReports([]);
        setStudents([]);
      }
    } catch (err) {
      setReports([]);
      setStudents([]);
      const raw = err instanceof Error ? err.message : '';
      if (/permission|denied|missing or insufficient/i.test(raw)) {
        setLoadError(
          'Akses data kelas ditolak. Minta Admin membuka Kelola Pengguna untuk menggabungkan akun ganda atau memastikan kelas sudah ditugaskan ke akun login guru Anda.'
        );
      } else {
        setLoadError('Gagal memuat data laporan kelas. Coba muat ulang halaman.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedClassId, isAdminPreview]);

  useEffect(() => {
    if (selectedReport) {
      setTeacherNote(selectedReport.latestTeacherNote || '');
      setVerError(null);
      setLocalPhoto(null);
      if (selectedReport.hasLocalPhoto) {
        getLocalPhoto(selectedReport.id).then((url) => setLocalPhoto(url));
      }
      fetchVerifications(selectedReport.id)
        .then(setVerHistory)
        .catch(() => setVerHistory([]));
    }
  }, [selectedReport?.id]);

  const todayStr = getTodayDateStr();

  const normStatus = (s?: string) => String(s || '').trim().toLowerCase();

  const stats = useMemo(() => {
    const submittedToday = reports.filter(
      (r) => r.activityDate === todayStr && normStatus(r.status) !== 'draft'
    ).length;
    const pending = reports.filter((r) => normStatus(r.status) === 'submitted').length;
    const approved = reports.filter((r) => normStatus(r.status) === 'approved').length;
    return {
      students: students.length,
      submittedToday,
      pending,
      approved,
    };
  }, [reports, students, todayStr]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      const rs = normStatus(r.status);
      if (menu === 'verifikasi' && statusFilter === 'all' && rs !== 'submitted') {
        return false;
      }
      if (statusFilter !== 'all' && rs !== statusFilter) return false;
      if (dateFilter && r.activityDate !== dateFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !r.studentName.toLowerCase().includes(q) &&
          !r.themeName.toLowerCase().includes(q) &&
          !r.actionSummary.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [reports, menu, statusFilter, dateFilter, searchQuery]);

  // Period-filtered recap data
  const recapReports = useMemo(() => {
    const now = new Date();
    return reports.filter((r) => {
      if (r.status === 'draft') return false;
      const [y, m, d] = r.activityDate.split('-').map(Number);
      const rDate = new Date(y, m - 1, d);
      const diffDays = Math.floor((now.getTime() - rDate.getTime()) / (1000 * 60 * 60 * 24));
      if (periodFilter === 'harian') return r.activityDate === todayStr;
      if (periodFilter === 'mingguan') return diffDays <= 7;
      if (periodFilter === 'bulanan') return diffDays <= 31;
      return true;
    });
  }, [reports, periodFilter, todayStr]);

  const themeChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of recapReports) {
      map.set(r.themeName, (map.get(r.themeName) || 0) + 1);
    }
    return Array.from(map.entries()).map(([tema, jumlah]) => ({
      tema: tema.replace(/^Aku\s+/i, ''),
      jumlah,
    }));
  }, [recapReports]);

  const handleDecision = async (decision: 'approved' | 'revision') => {
    if (!selectedReport) return;
    if (decision === 'revision' && teacherNote.trim().length < LIMITS.TEACHER_NOTE_MIN_REVISION) {
      setVerError('Catatan ramah dan spesifik wajib diisi saat meminta perbaikan.');
      return;
    }

    setVerError(null);
    setVerifying(true);
    try {
      const stuObj = students.find(
        (s) => s.uid === selectedReport.studentUid || s.linkedProfileUid === selectedReport.studentUid
      );
      const stuIds = new Set<string>([selectedReport.studentUid]);
      if (stuObj) {
        stuIds.add(stuObj.uid);
        if (stuObj.linkedProfileUid) stuIds.add(stuObj.linkedProfileUid);
      }
      const existingApproved = reports.filter(
        (r) => stuIds.has(r.studentUid) && normStatus(r.status) === 'approved'
      ).length;
      let existingRewardIds: string[] = [];
      try {
        const studentRews = await fetchStudentRewards(
          selectedReport.studentUid,
          selectedReport.classId
        );
        existingRewardIds = studentRews.map((sr) => sr.rewardId);
      } catch {
        // Non-fatal: jangan blokir verifikasi jika pembacaan lencana lama gagal
      }
      const awarded = await verifyKindnessReport({
        report: selectedReport,
        teacher,
        decision,
        note: teacherNote,
        rewards,
        existingStudentApprovedCount: existingApproved,
        existingStudentRewardIds: existingRewardIds,
      });

      const msg =
        decision === 'approved'
          ? awarded.length > 0
            ? `Laporan disetujui! Lencana baru diberikan: ${awarded.join(', ')}.`
            : 'Laporan disetujui dan 1 daun kebaikan telah ditambahkan.'
          : 'Laporan dikembalikan dengan catatan ramah untuk diperbaiki siswa.';

      setToast(msg);
      window.setTimeout(() => setToast(null), 5000);
      setSelectedReport(null);
      await loadData();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      if (/permission|denied|missing or insufficient/i.test(raw)) {
        setVerError(
          'Akses ditolak saat memverifikasi laporan ini. Pastikan akun guru terhubung ke kelas siswa dan status laporan masih "Menunggu Verifikasi".'
        );
      } else {
        setVerError(
          raw
            ? `Gagal menyimpan keputusan verifikasi: ${raw}`
            : 'Gagal menyimpan keputusan verifikasi. Silakan coba lagi.'
        );
      }
    } finally {
      setVerifying(false);
    }
  };

  if (selectedReport) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <button
          onClick={() => setSelectedReport(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#506159] hover:text-[#0F5132] mb-5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Daftar Laporan
        </button>

        <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E1E8E4]">
            <div>
              <p className="text-xs font-medium text-[#146C43]">
                Detail Laporan Kebaikan
              </p>
              <h1 className="text-2xl font-bold text-[#14201B] mt-1">
                {selectedReport.studentName}
              </h1>
              <p className="text-sm text-[#506159] mt-0.5">
                Kelas {selectedReport.className} · {formatIndonesianDate(selectedReport.activityDate)} · {selectedReport.themeName}
              </p>
            </div>
            <StatusText status={selectedReport.status} />
          </div>

          <div>
            <h2 className="text-xs font-medium text-[#506159] mb-1">Kegiatan</h2>
            <p className="text-base font-semibold text-[#14201B]">
              {selectedReport.actionSummary || selectedReport.themeName}
            </p>
          </div>

          <div>
            <h2 className="text-xs font-medium text-[#506159] mb-1">Cerita Siswa</h2>
            <p className="text-sm text-[#14201B] leading-relaxed whitespace-pre-wrap bg-[#F6F8F7] border border-[#E1E8E4] rounded-xl p-4">
              {selectedReport.story}
            </p>
          </div>

          {(localPhoto || selectedReport.photoUrl) && (
            <div>
              <h2 className="text-xs font-medium text-[#506159] mb-2">Dokumentasi Opsional</h2>
              {localPhoto ? (
                <img
                  src={localPhoto}
                  alt="Lampiran lokal siswa"
                  className="max-h-72 rounded-xl border border-[#E1E8E4] object-cover"
                />
              ) : (
                <img
                  src={selectedReport.photoUrl}
                  referrerPolicy="no-referrer"
                  alt="Lampiran tautan siswa"
                  className="max-h-72 rounded-xl border border-[#E1E8E4] object-cover"
                />
              )}
            </div>
          )}

          {/* Companion Parent Confirmation Notice (BR-09) */}
          <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#E1E8E4] flex items-start gap-3">
            <MessageSquareHeart className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-[#14201B]">
                Status Pendampingan Orang Tua:{' '}
                <span className="font-normal text-[#506159]">
                  {selectedReport.parentConfirmed ? 'Sudah dikonfirmasi' : 'Belum ada konfirmasi'}
                </span>
              </p>
              {selectedReport.parentNote && (
                <p className="text-xs text-[#506159] mt-1">
                  "{selectedReport.parentNote}"
                </p>
              )}
              <p className="text-xs text-[#506159] mt-1">
                Konfirmasi orang tua bersifat pendamping dan bukan syarat mutlak verifikasi guru.
              </p>
            </div>
          </div>

          {normStatus(selectedReport.status) === 'submitted' ? (
            <div className="pt-4 border-t border-[#E1E8E4] space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="teacher-note" className="text-sm font-medium text-[#14201B]">
                    Catatan guru (wajib jika perlu perbaikan)
                  </label>
                  <span className="text-xs text-[#506159] tabular-nums">
                    {teacherNote.length}/{LIMITS.TEACHER_NOTE_MAX}
                  </span>
                </div>
                <textarea
                  id="teacher-note"
                  rows={3}
                  value={teacherNote}
                  onChange={(e) => setTeacherNote(e.target.value)}
                  maxLength={LIMITS.TEACHER_NOTE_MAX}
                  placeholder="Tuliskan apresiasi hangat atau saran spesifik yang mudah dipahami siswa..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DFD9] text-sm focus:border-[#146C43] focus:outline-none"
                />
              </div>

              {verError && (
                <p className="text-sm text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 rounded-lg">
                  {verError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => handleDecision('revision')}
                  className="px-5 py-2.5 rounded-lg border border-[#FECACA] bg-white text-sm font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Perlu Perbaikan
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => handleDecision('approved')}
                  className="px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {verifying ? 'Menyimpan...' : 'Setujui Laporan'}
                </button>
              </div>
            </div>
          ) : (
            <div className="pt-4 border-t border-[#E1E8E4] text-sm text-[#506159]">
              {selectedReport.latestTeacherNote && (
                <p>
                  <strong className="text-[#14201B]">Catatan terakhir:</strong>{' '}
                  {selectedReport.latestTeacherNote}
                </p>
              )}
              {selectedReport.verifiedByName && (
                <p className="text-xs mt-1">
                  Diperiksa oleh {selectedReport.verifiedByName}
                </p>
              )}
            </div>
          )}

          {verHistory.length > 0 && (
            <div className="pt-4 border-t border-[#E1E8E4]">
              <h3 className="text-xs font-semibold text-[#506159] mb-2">
                Riwayat Keputusan Verifikasi
              </h3>
              <ul className="space-y-2 text-xs text-[#506159]">
                {verHistory.map((v) => (
                  <li key={v.id} className="flex items-start justify-between gap-4">
                    <span>
                      <strong className="text-[#14201B]">{v.teacherName}</strong> ·{' '}
                      {v.decision === 'approved' ? 'Disetujui' : 'Perlu perbaikan'}
                      {v.note ? ` — "${v.note}"` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6">
      <SchoolLetterhead
        settings={settings}
        reportTitle={`Laporan Kegiatan Kebaikan — Kelas ${assignedClasses.find((c) => c.id === selectedClassId)?.name || ''}`}
        subtitle={`Wali Kelas: ${teacher.fullName} · Tahun Ajaran ${settings?.academicYear || '2026/2027'}`}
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
      {loadError && (
        <div
          role="alert"
          className="mb-5 px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] no-print"
        >
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sidebar Menu */}
        <aside className="lg:col-span-3 no-print">
          <div className="bg-white border border-[#E1E8E4] rounded-xl p-4 space-y-4">
            <div className="px-2 pb-3 border-b border-[#E1E8E4]">
              <p className="text-xs text-[#506159]">Dashboard Guru</p>
              <p className="text-sm font-bold text-[#14201B] mt-0.5 truncate">{teacher.fullName}</p>
              <p className="text-xs text-[#506159] mt-0.5">
                Tahun Ajaran {settings?.academicYear || '2026/2027'}
              </p>
            </div>

            {assignedClasses.length > 0 && (
              <div className="px-2">
                <label className="block text-xs font-medium text-[#506159] mb-1.5">
                  Pilih Kelas Binaan
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white focus:border-[#146C43] focus:outline-none"
                >
                  {assignedClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Kelas {cls.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <nav className="space-y-1">
              {[
                { id: 'ringkasan' as const, label: 'Ringkasan Kelas' },
                { id: 'verifikasi' as const, label: `Antrean Verifikasi (${stats.pending})` },
                { id: 'siswa' as const, label: 'Data Siswa Kelas' },
                { id: 'rekap' as const, label: 'Rekap & Unduh' },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setMenu(item.id);
                    if (item.id === 'verifikasi') setStatusFilter('all');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    menu === item.id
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

        {/* Main Content */}
        <section className="lg:col-span-9 space-y-6">
          {assignedClasses.length === 0 ? (
            <div className="bg-white border border-[#E1E8E4] rounded-xl p-10 text-center">
              <p className="text-base font-bold text-[#14201B]">
                Belum ada kelas yang ditugaskan
              </p>
              <p className="text-sm text-[#506159] mt-1">
                Hubungi Admin sekolah untuk menugaskan rombongan belajar ke akun guru Anda.
              </p>
            </div>
          ) : (
            <>
              {/* KPI Strip (Wireframe 7.6) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Siswa Aktif</p>
                  <p className="text-2xl font-bold text-[#14201B] mt-1 tabular-nums">
                    {stats.students}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Terkirim Hari Ini</p>
                  <p className="text-2xl font-bold text-[#14201B] mt-1 tabular-nums">
                    {stats.submittedToday}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Menunggu Verifikasi</p>
                  <p className="text-2xl font-bold text-[#B45309] mt-1 tabular-nums">
                    {stats.pending}
                  </p>
                </div>
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-5">
                  <p className="text-xs text-[#506159]">Laporan Disetujui</p>
                  <p className="text-2xl font-bold text-[#0F5132] mt-1 tabular-nums">
                    {stats.approved}
                  </p>
                </div>
              </div>

              {(menu === 'ringkasan' || menu === 'verifikasi') && (
                <div className="bg-white border border-[#E1E8E4] rounded-xl overflow-hidden">
                  <div className="p-5 border-b border-[#E1E8E4] space-y-4 no-print">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-lg font-bold text-[#14201B]">
                        {menu === 'verifikasi' ? 'Antrean Verifikasi Laporan' : 'Daftar Laporan Siswa'}
                      </h2>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => exportReportsToCsv(filteredReports, 'rekap_turi_tukan')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DFD9] text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Unduh Excel (CSV)
                        </button>
                        <button
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DFD9] text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Cetak PDF
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-4 h-4 text-[#506159] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari nama siswa atau tema..."
                          className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4DFD9] text-sm focus:border-[#146C43] focus:outline-none"
                        />
                      </div>
                      <input
                        type="date"
                        value={dateFilter}
                        onChange={(e) => setDateFilter(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm focus:border-[#146C43] focus:outline-none"
                      />
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white focus:border-[#146C43] focus:outline-none"
                      >
                        <option value="all">
                          {menu === 'verifikasi' ? 'Perlu Verifikasi' : 'Semua Status'}
                        </option>
                        <option value="submitted">Menunggu Verifikasi</option>
                        <option value="approved">Disetujui</option>
                        <option value="revision">Perlu Perbaikan</option>
                        <option value="draft">Draf</option>
                      </select>
                      {(dateFilter || searchQuery || statusFilter !== 'all') && (
                        <button
                          onClick={() => {
                            setDateFilter('');
                            setSearchQuery('');
                            setStatusFilter('all');
                          }}
                          className="text-xs font-medium text-[#146C43] hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  {loading ? (
                    <div className="p-8 text-center text-sm text-[#506159]">Memuat laporan...</div>
                  ) : filteredReports.length === 0 ? (
                    <div className="p-10 text-center text-sm text-[#506159]">
                      Tidak ada laporan yang sesuai dengan filter saat ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-[#F6F8F7] border-b border-[#E1E8E4] text-xs font-medium text-[#506159]">
                          <tr>
                            <th className="px-5 py-3">Siswa</th>
                            <th className="px-4 py-3">Tanggal</th>
                            <th className="px-4 py-3">Tema</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-5 py-3 text-right no-print">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E1E8E4]">
                          {filteredReports.map((rep) => (
                            <tr key={rep.id} className="hover:bg-[#F6F8F7]/70 transition-colors">
                              <td className="px-5 py-3.5 font-medium text-[#14201B]">
                                {rep.studentName}
                              </td>
                              <td className="px-4 py-3.5 text-[#506159] tabular-nums whitespace-nowrap">
                                {formatShortDate(rep.activityDate)}
                              </td>
                              <td className="px-4 py-3.5 text-[#14201B]">
                                {rep.themeName}
                              </td>
                              <td className="px-4 py-3.5">
                                <StatusText status={rep.status} />
                              </td>
                              <td className="px-5 py-3.5 text-right no-print">
                                <button
                                  onClick={() => setSelectedReport(rep)}
                                  className="text-xs font-semibold text-[#146C43] hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  {rep.status === 'submitted' ? 'Periksa' : 'Buka'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {menu === 'siswa' && (
                <div className="bg-white border border-[#E1E8E4] rounded-xl overflow-hidden">
                  <div className="p-5 border-b border-[#E1E8E4]">
                    <h2 className="text-lg font-bold text-[#14201B]">Data Siswa Kelas</h2>
                    <p className="text-xs text-[#506159] mt-1">
                      Menampilkan perkembangan tiap siswa tanpa pemeringkatan publik.
                    </p>
                  </div>
                  {students.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[#506159]">
                      Belum ada siswa terdaftar di kelas ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-[#F6F8F7] border-b border-[#E1E8E4] text-xs font-medium text-[#506159]">
                          <tr>
                            <th className="px-5 py-3">Nama Siswa</th>
                            <th className="px-4 py-3">NIS / NISN</th>
                            <th className="px-4 py-3">Tempat/Tgl. Lahir</th>
                            <th className="px-4 py-3">Orang Tua Terhubung</th>
                            <th className="px-4 py-3">Status Hari Ini</th>
                            <th className="px-5 py-3 text-right">Laporan Disetujui</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E1E8E4]">
                          {students.map((s) => {
                            const sReps = reports.filter((r) => r.studentUid === s.uid);
                            const todayRep = sReps.find((r) => r.activityDate === todayStr);
                            const appr = sReps.filter((r) => r.status === 'approved').length;
                            return (
                              <tr key={s.uid}>
                                <td className="px-5 py-3.5 font-medium text-[#14201B]">
                                  {s.fullName}
                                </td>
                                <td className="px-4 py-3.5 font-mono text-xs text-[#506159] tabular-nums">
                                  <div>{s.studentNumber || '-'}</div>
                                  {s.nisn && <div className="text-[11px] text-[#74877E]">NISN: {s.nisn}</div>}
                                </td>
                                <td className="px-4 py-3.5 text-xs text-[#506159]">
                                  {s.birthPlaceDate || '-'}
                                </td>
                                <td className="px-4 py-3.5 text-xs text-[#506159]">
                                  {s.parentName || 'Belum tertaut'}
                                </td>
                                <td className="px-4 py-3.5 text-xs text-[#506159]">
                                  {todayRep ? (
                                    <StatusText status={todayRep.status} />
                                  ) : (
                                    <span>Belum melapor hari ini</span>
                                  )}
                                </td>
                                <td className="px-5 py-3.5 text-right tabular-nums text-[#0F5132] font-medium">
                                  {appr} daun
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {menu === 'rekap' && (
                <div className="space-y-6">
                  <div className="bg-white border border-[#E1E8E4] rounded-xl p-6 print-clean">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                      <div>
                        <h2 className="text-lg font-bold text-[#14201B]">Rekap Kegiatan per Tema</h2>
                        <p className="text-xs text-[#506159] mt-0.5 tabular-nums">
                          {recapReports.length} laporan terkirim pada periode terpilih
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 no-print">
                        <div className="flex items-center gap-1 p-1 bg-[#EBF1EE] rounded-lg">
                          {(['harian', 'mingguan', 'bulanan', 'semester'] as const).map((p) => (
                            <button
                              key={p}
                              onClick={() => setPeriodFilter(p)}
                              className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${
                                periodFilter === p
                                  ? 'bg-white text-[#0F5132] shadow-sm'
                                  : 'text-[#506159]'
                              }`}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                        <button
                          onClick={() => exportReportsToCsv(recapReports, `rekap_${periodFilter}`)}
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
                          PDF
                        </button>
                      </div>
                    </div>

                    {themeChartData.length === 0 ? (
                      <div className="py-12 text-center text-sm text-[#506159]">
                        Belum ada data laporan pada periode ini.
                      </div>
                    ) : (
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={themeChartData} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E1E8E4" vertical={false} />
                            <XAxis dataKey="tema" tick={{ fontSize: 12, fill: '#506159' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#506159' }} />
                            <Tooltip
                              contentStyle={{
                                borderRadius: 8,
                                borderColor: '#E1E8E4',
                                fontSize: 12,
                              }}
                            />
                            <Bar dataKey="jumlah" name="Jumlah Laporan" fill="#146C43" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <SchoolSignatureBlock settings={settings} teacherName={teacher.fullName} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
