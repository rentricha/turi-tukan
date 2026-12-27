import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Home,
  Image as ImageIcon,
  MessageSquareHeart,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trees,
} from 'lucide-react';
import {
  fetchNotifications,
  fetchReportsByStudent,
  fetchStudentRewards,
  markNotificationRead,
  saveOrSubmitReport,
} from '../lib/dataService';
import { deleteLocalPhoto, getLocalPhoto, saveLocalPhoto } from '../lib/localPhotoStore';
import {
  KindnessReport,
  KindnessTheme,
  NotificationItem,
  Reward,
  SchoolClass,
  SchoolSettings,
  StudentReward,
  UserProfile,
} from '../lib/types';
import {
  formatIndonesianDate,
  formatShortDate,
  getTodayDateStr,
  getWeekdayNumber,
  INDONESIAN_MONTHS,
  LIMITS,
  validateReportInput,
} from '../lib/validation';
import { KindnessTree } from './illustrations/KindnessTree';
import { ThemeIllustration } from './illustrations/ThemeIllustration';
import { RewardIcon } from './RewardIcon';
import { StatusText } from './StatusText';

type StudentTab = 'beranda' | 'tantangan' | 'lapor' | 'riwayat' | 'pohon';

interface StudentViewProps {
  student: UserProfile;
  themes: KindnessTheme[];
  rewards: Reward[];
  classes: SchoolClass[];
  settings: SchoolSettings | null;
}

export function StudentView({
  student,
  themes,
  rewards,
  classes,
  settings,
}: StudentViewProps) {
  const [tab, setTab] = useState<StudentTab>('beranda');
  const [reports, setReports] = useState<KindnessReport[]>([]);
  const [studentRewards, setStudentRewards] = useState<StudentReward[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Report Form state
  const todayStr = getTodayDateStr();
  const [actionSummary, setActionSummary] = useState('');
  const [story, setStory] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoConsent, setPhotoConsent] = useState(false);
  const [localPhotoPreview, setLocalPhotoPreview] = useState<string | null>(null);
  const [hasLocalPhoto, setHasLocalPhoto] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Calendar month state
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedHistoryTab, setSelectedHistoryTab] = useState<'daftar' | 'kalender'>('daftar');

  const activeThemes = useMemo(
    () =>
      themes.filter((t) => {
        if (t.status === 'archived') return false;
        if (t.weekday === 6 && settings && !settings.saturdayActive) return false;
        return true;
      }),
    [themes, settings]
  );

  const todayTheme = useMemo(() => {
    const w = getWeekdayNumber(todayStr);
    const exact = activeThemes.find((t) => t.weekday === w);
    if (exact) return exact;
    return activeThemes[0] || themes[0] || null;
  }, [activeThemes, themes, todayStr]);

  const todayReport = useMemo(
    () => reports.find((r) => r.activityDate === todayStr) || null,
    [reports, todayStr]
  );

  const approvedCount = useMemo(
    () => reports.filter((r) => r.status === 'approved').length,
    [reports]
  );

  const loadData = async () => {
    setLoading(true);
    try {
      const [repData, rewData, notifData] = await Promise.all([
        fetchReportsByStudent(student.uid),
        fetchStudentRewards(student.uid),
        fetchNotifications(student.uid),
      ]);
      setReports(repData);
      setStudentRewards(rewData);
      setNotifications(notifData);
    } catch {
      setToast({ type: 'error', text: 'Gagal memuat data kebaikan. Coba muat ulang.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [student.uid]);

  // Populate report form when opening Lapor tab or todayReport changes
  useEffect(() => {
    if (todayReport) {
      setActionSummary(todayReport.actionSummary || '');
      setStory(todayReport.story || '');
      setPhotoUrl(todayReport.photoUrl || '');
      setPhotoConsent(Boolean(todayReport.photoConsent));
      setHasLocalPhoto(Boolean(todayReport.hasLocalPhoto));
      if (todayReport.hasLocalPhoto) {
        getLocalPhoto(todayReport.id).then((url) => setLocalPhotoPreview(url));
      } else {
        setLocalPhotoPreview(null);
      }
    } else {
      setActionSummary('');
      setStory('');
      setPhotoUrl('');
      setPhotoConsent(false);
      setHasLocalPhoto(false);
      setLocalPhotoPreview(null);
    }
  }, [todayReport?.id, todayReport?.status]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  };

  const canEditToday = !todayReport || todayReport.status === 'draft' || todayReport.status === 'revision';

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('Pilih berkas gambar (JPG atau PNG).');
      return;
    }
    try {
      const reportId = `${student.uid}_${todayStr}`;
      const preview = await saveLocalPhoto(reportId, file);
      setLocalPhotoPreview(preview);
      setHasLocalPhoto(true);
      setFormError(null);
    } catch {
      setFormError('Gagal memproses foto. Laporan tetap bisa dikirim tanpa foto.');
    }
  };

  const handleRemoveLocalPhoto = async () => {
    const reportId = `${student.uid}_${todayStr}`;
    await deleteLocalPhoto(reportId);
    setLocalPhotoPreview(null);
    setHasLocalPhoto(false);
  };

  const handleSubmitForm = async (mode: 'draft' | 'submitted') => {
    if (!todayTheme) {
      setFormError('Tema harian belum tersedia. Hubungi guru atau admin sekolah.');
      return;
    }
    const err = validateReportInput({
      story,
      actionSummary,
      photoUrl,
      isSubmitting: mode === 'submitted',
    });
    if (err) {
      setFormError(err);
      return;
    }
    if (!canEditToday) {
      setFormError('Laporan hari ini sudah dikirim dan sedang ditinjau atau sudah disetujui.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const assignedClass = classes.find((c) => c.id === (student.classId || 'class_iv'));
      await saveOrSubmitReport({
        student,
        theme: todayTheme,
        activityDate: todayStr,
        actionSummary: actionSummary.trim() || todayTheme.exampleActions[0] || todayTheme.themeName,
        story,
        photoUrl,
        photoConsent,
        hasLocalPhoto,
        mode,
        existingReport: todayReport,
        notifyTeacherUid: assignedClass?.teacherUid,
        notifyParentUid: student.parentUid || undefined,
      });

      if (mode === 'submitted') {
        showToast('success', 'Laporanmu sudah terkirim. Terima kasih sudah berbuat baik!');
      } else {
        showToast('success', 'Draf berhasil disimpan. Kamu bisa melanjutkannya kapan saja.');
      }
      await loadData();
      setTab('riwayat');
    } catch {
      setFormError('Gagal menyimpan laporan. Periksa koneksi internet lalu coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkRead = async (notifId: string) => {
    try {
      await markNotificationRead(notifId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n))
      );
    } catch {
      // ignore
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // Build calendar cells
  const calendarDays = useMemo(() => {
    const first = new Date(calMonth.year, calMonth.month, 1);
    const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Senin = 0
    const cells: Array<{ day: number | null; dateStr: string | null; report?: KindnessReport }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, dateStr: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(calMonth.month + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      const dateStr = `${calMonth.year}-${mStr}-${dStr}`;
      const report = reports.find((r) => r.activityDate === dateStr);
      cells.push({ day: d, dateStr, report });
    }
    return cells;
  }, [calMonth, reports]);

  const earnedRewardIds = new Set(studentRewards.map((sr) => sr.rewardId));

  return (
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
      {toast && (
        <div
          role="status"
          className={`mb-5 px-4 py-3 rounded-lg border text-sm flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-[#EFF8F3] border-[#B0DCC4] text-[#0F5132]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.text}</span>
        </div>
      )}

      {/* Workspace sub-navigation (Desktop) */}
      <div className="hidden md:flex items-center justify-between gap-4 border-b border-[#E1E8E4] pb-3 mb-6">
        <div className="flex items-center gap-1 p-1 bg-[#EBF1EE] rounded-lg">
          {[
            { id: 'beranda' as const, label: 'Beranda' },
            { id: 'tantangan' as const, label: 'Tantangan' },
            { id: 'lapor' as const, label: 'Lapor Kebaikan' },
            { id: 'riwayat' as const, label: 'Riwayat & Kalender' },
            { id: 'pohon' as const, label: 'Pohon & Lencana' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-[#0F5132] shadow-sm'
                  : 'text-[#506159] hover:text-[#14201B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#506159] whitespace-nowrap">
          Kelas {student.className || 'IV'} · {formatIndonesianDate(todayStr)}
        </span>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
          <div className="lg:col-span-7 h-72 bg-white border border-[#E1E8E4] rounded-xl" />
          <div className="lg:col-span-5 h-72 bg-white border border-[#E1E8E4] rounded-xl" />
        </div>
      ) : (
        <>
          {/* ---------- BERANDA ---------- */}
          {tab === 'beranda' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-6">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#14201B]">
                    Halo, {student.fullName.split(' ')[0]}!
                  </h1>
                  <p className="text-sm text-[#506159] mt-1">
                    {formatIndonesianDate(todayStr)}
                    {student.className ? ` · Kelas ${student.className}` : ''}
                  </p>
                  <p className="text-xs text-[#506159] mt-1">
                    Wali Kelas: {classes.find((c) => c.id === (student.classId || 'class_iv'))?.teacherName || 'Belum ditentukan'}
                    {student.parentName ? ` · Orang Tua: ${student.parentName}` : ''}
                  </p>
                </div>

                {/* Today's Theme Hero Card */}
                {todayTheme ? (
                  <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6">
                    <div className="flex items-center justify-between gap-4 mb-4">
                      <span className="text-xs font-medium text-[#146C43]">
                        Tema Kebaikan Hari Ini · {todayTheme.weekdayLabel}
                      </span>
                      {todayReport && <StatusText status={todayReport.status} />}
                    </div>

                    <ThemeIllustration
                      illustrationKey={todayTheme.illustrationKey}
                      className="w-full h-44 mb-5"
                    />

                    <h2 className="text-2xl font-bold text-[#14201B]">
                      {todayTheme.themeName}
                    </h2>
                    <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                      {todayTheme.description}
                    </p>

                    {settings?.specialThemeNote && (
                      <p className="mt-3 text-xs text-[#506159] pt-3 border-t border-[#E1E8E4]">
                        Catatan sekolah: {settings.specialThemeNote}
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      {canEditToday ? (
                        <button
                          onClick={() => setTab('tantangan')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] transition-colors cursor-pointer"
                        >
                          {todayReport?.status === 'revision'
                            ? 'Perbaiki Ceritaku'
                            : todayReport?.status === 'draft'
                            ? 'Lanjutkan Draf'
                            : 'Ayo Berbuat Baik'}
                        </button>
                      ) : (
                        <button
                          onClick={() => setTab('riwayat')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#EFF8F3] text-[#0F5132] text-sm font-semibold hover:bg-[#D6EDE0] transition-colors cursor-pointer"
                        >
                          Lihat Status Laporan
                        </button>
                      )}
                      <button
                        onClick={() => setTab('lapor')}
                        className="px-4 py-2.5 rounded-lg text-sm font-medium text-[#146C43] hover:bg-[#EFF8F3] transition-colors cursor-pointer"
                      >
                        {todayReport ? 'Lihat Laporan Hari Ini' : 'Langsung Lapor'}
                      </button>
                    </div>
                  </section>
                ) : (
                  <div className="bg-white border border-[#E1E8E4] rounded-2xl p-8 text-center">
                    <p className="text-sm text-[#506159]">
                      Tema harian belum diatur oleh admin sekolah.
                    </p>
                  </div>
                )}

                {/* Reminder in positive language (BR-08) */}
                {!todayReport && (
                  <p className="text-sm text-[#506159] px-1">
                    Belum sempat melapor hari ini? Tidak apa-apa. Setiap hari selalu ada kesempatan untuk berbuat baik.
                  </p>
                )}
              </div>

              <div className="lg:col-span-5 space-y-6">
                {/* Mini Kindness Tree */}
                <button
                  onClick={() => setTab('pohon')}
                  className="w-full text-left bg-white border border-[#E1E8E4] rounded-2xl p-6 hover:border-[#B0DCC4] transition-colors cursor-pointer"
                >
                  <KindnessTree approvedCount={approvedCount} compact />
                  <div className="mt-4 pt-4 border-t border-[#E1E8E4] flex items-center justify-between text-xs text-[#506159]">
                    <span className="tabular-nums">
                      {studentRewards.length} lencana diperoleh
                    </span>
                    <span className="text-[#146C43] font-medium">Buka pohon →</span>
                  </div>
                </button>

                {/* Notifications */}
                <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-bold text-[#14201B] flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#146C43]" />
                      Pesan & Notifikasi
                    </h3>
                    {unreadCount > 0 && (
                      <span className="text-xs font-medium text-[#146C43] tabular-nums">
                        {unreadCount} baru
                      </span>
                    )}
                  </div>

                  {notifications.length === 0 ? (
                    <p className="text-sm text-[#506159]">
                      Belum ada pesan baru. Kirim laporan pertamamu untuk mendapatkan apresiasi guru.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E1E8E4]">
                      {notifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className={`text-sm ${n.isRead ? 'text-[#506159]' : 'font-semibold text-[#14201B]'}`}>
                              {n.title}
                            </p>
                            <p className="text-xs text-[#506159] mt-0.5 leading-relaxed">
                              {n.message}
                            </p>
                          </div>
                          {!n.isRead && (
                            <button
                              onClick={() => handleMarkRead(n.id)}
                              className="text-xs font-medium text-[#146C43] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Tandai dibaca
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ---------- TANTANGAN KEBAIKAN (Wireframe 7.2) ---------- */}
          {tab === 'tantangan' && todayTheme && (
            <div className="max-w-2xl mx-auto">
              <button
                onClick={() => setTab('beranda')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#506159] hover:text-[#0F5132] mb-5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali ke Beranda
              </button>

              <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-8">
                <p className="text-xs font-medium text-[#146C43] mb-3">
                  Tantangan Kebaikan · {todayTheme.weekdayLabel}
                </p>
                <ThemeIllustration
                  illustrationKey={todayTheme.illustrationKey}
                  className="w-full h-48 mb-6"
                />
                <h1 className="text-2xl sm:text-3xl font-bold text-[#14201B]">
                  {todayTheme.themeName}
                </h1>
                <p className="text-base text-[#506159] mt-3 leading-relaxed">
                  {todayTheme.description}
                </p>

                <div className="mt-6 pt-6 border-t border-[#E1E8E4]">
                  <h2 className="text-sm font-semibold text-[#14201B] mb-3">
                    Contoh kebaikan yang bisa kamu lakukan
                  </h2>
                  <ul className="space-y-2.5">
                    {todayTheme.exampleActions.map((example, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-sm text-[#14201B]">
                        <Check className="w-4 h-4 text-[#146C43] shrink-0 mt-0.5" />
                        <span>{example}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="mt-6 p-4 rounded-xl bg-[#EFF8F3] text-sm text-[#0F5132]">
                  Ingat: lakukan kebaikan dengan tulus, dan hargai perasaan orang di sekitarmu.
                </p>

                <button
                  onClick={() => setTab('lapor')}
                  className="mt-6 w-full py-3 px-5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] transition-colors cursor-pointer"
                >
                  Saya Sudah Melakukan
                </button>
              </section>
            </div>
          )}

          {/* ---------- FORMULIR LAPORAN (Wireframe 7.3) ---------- */}
          {tab === 'lapor' && todayTheme && (
            <div className="max-w-2xl mx-auto">
              <button
                onClick={() => setTab('beranda')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#506159] hover:text-[#0F5132] mb-5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali ke Beranda
              </button>

              <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[#E1E8E4]">
                  <div>
                    <h1 className="text-2xl font-bold text-[#14201B]">Laporkan Kebaikan</h1>
                    <p className="text-sm text-[#506159] mt-1">
                      {todayTheme.themeName} · {formatIndonesianDate(todayStr)}
                    </p>
                  </div>
                  {todayReport && <StatusText status={todayReport.status} />}
                </div>

                {todayReport?.status === 'revision' && todayReport.latestTeacherNote && (
                  <div className="mt-5 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA]">
                    <p className="text-xs font-semibold text-[#991B1B]">
                      Catatan dari {todayReport.verifiedByName || 'Guru'}
                    </p>
                    <p className="text-sm text-[#7F1D1D] mt-1 leading-relaxed">
                      {todayReport.latestTeacherNote}
                    </p>
                    <p className="text-xs text-[#991B1B] mt-2">
                      Yuk, baca catatannya lalu perbaiki ceritamu dan kirim kembali.
                    </p>
                  </div>
                )}

                {!canEditToday && (
                  <div className="mt-5 p-4 rounded-xl bg-[#EFF8F3] border border-[#B0DCC4] text-sm text-[#0F5132]">
                    {todayReport?.status === 'approved'
                      ? 'Laporan hari ini sudah disetujui guru dan menumbuhkan 1 daun kebaikan. Sampai jumpa di tantangan besok!'
                      : 'Laporan hari ini sudah terkirim dan sedang menunggu verifikasi guru.'}
                  </div>
                )}

                <div className="mt-6 space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-[#14201B] mb-2">
                      Apa kebaikan yang kamu lakukan?
                    </label>
                    <div className="flex flex-wrap gap-2 mb-2.5">
                      {todayTheme.exampleActions.map((act) => (
                        <button
                          key={act}
                          type="button"
                          disabled={!canEditToday}
                          onClick={() => setActionSummary(act)}
                          className={`text-xs px-3 py-1.5 rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                            actionSummary === act
                              ? 'bg-[#EFF8F3] border-[#146C43] text-[#0F5132] font-medium'
                              : 'bg-white border-[#E1E8E4] text-[#506159] hover:border-[#B0DCC4]'
                          }`}
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={actionSummary}
                      onChange={(e) => setActionSummary(e.target.value)}
                      disabled={!canEditToday}
                      maxLength={LIMITS.ACTION_SUMMARY_MAX}
                      placeholder="Pilih contoh di atas atau tulis kegiatanmu..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DFD9] text-sm bg-white disabled:bg-[#F6F8F7] focus:border-[#146C43] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="story-input" className="text-sm font-medium text-[#14201B]">
                        Ceritakan pengalamanmu <span className="text-[#B91C1C]">*</span>
                      </label>
                      <span className="text-xs text-[#506159] tabular-nums">
                        {story.length}/{LIMITS.STORY_MAX}
                      </span>
                    </div>
                    <textarea
                      id="story-input"
                      rows={5}
                      value={story}
                      onChange={(e) => setStory(e.target.value)}
                      disabled={!canEditToday}
                      maxLength={LIMITS.STORY_MAX}
                      placeholder="Hari ini saya membantu... Rasanya sangat..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DFD9] text-sm leading-relaxed bg-white disabled:bg-[#F6F8F7] focus:border-[#146C43] focus:outline-none"
                    />
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#506159]">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#146C43]" />
                      <span>
                        Demi keamananmu, jangan tuliskan alamat rumah, nomor telepon, atau identitas lengkap teman di dalam cerita.
                      </span>
                    </p>
                  </div>

                  {/* Optional photo (BR-03) */}
                  <div className="pt-4 border-t border-[#E1E8E4]">
                    <p className="text-sm font-medium text-[#14201B] mb-1">
                      Foto dokumentasi (tidak wajib)
                    </p>
                    <p className="text-xs text-[#506159] mb-3">
                      Laporan tetap bisa dikirim tanpa foto. Jangan mengunggah foto orang lain tanpa izin.
                    </p>

                    {canEditToday && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm font-medium text-[#14201B] hover:bg-[#F6F8F7] cursor-pointer">
                            <ImageIcon className="w-4 h-4 text-[#146C43]" />
                            Pilih Foto dari Perangkat
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handlePhotoFileChange}
                              className="hidden"
                            />
                          </label>
                          <span className="text-xs text-[#506159]">
                            Tersimpan lokal di perangkat demi privasi anak
                          </span>
                        </div>

                        <input
                          type="url"
                          value={photoUrl}
                          onChange={(e) => setPhotoUrl(e.target.value)}
                          maxLength={LIMITS.PHOTO_URL_MAX}
                          placeholder="Atau tempel tautan foto aman https://... (opsional)"
                          className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white focus:border-[#146C43] focus:outline-none"
                        />

                        {(photoUrl.trim() || hasLocalPhoto) && (
                          <label className="flex items-start gap-2 text-xs text-[#506159] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={photoConsent}
                              onChange={(e) => setPhotoConsent(e.target.checked)}
                              className="mt-0.5 accent-[#146C43]"
                            />
                            <span>
                              Saya sudah meminta izin apabila ada wajah orang lain di dalam foto ini.
                            </span>
                          </label>
                        )}
                      </div>
                    )}

                    {localPhotoPreview && (
                      <div className="mt-3 relative inline-block">
                        <img
                          src={localPhotoPreview}
                          alt="Pratinjau lampiran kebaikan"
                          className="h-36 rounded-lg border border-[#E1E8E4] object-cover"
                        />
                        {canEditToday && (
                          <button
                            type="button"
                            onClick={handleRemoveLocalPhoto}
                            aria-label="Hapus foto"
                            className="absolute top-2 right-2 p-1.5 rounded-md bg-white/90 text-[#B91C1C] border border-[#E1E8E4] hover:bg-white cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {!localPhotoPreview && photoUrl.trim().startsWith('https://') && (
                      <img
                        src={photoUrl.trim()}
                        referrerPolicy="no-referrer"
                        alt="Dokumentasi kebaikan"
                        className="mt-3 h-36 rounded-lg border border-[#E1E8E4] object-cover"
                      />
                    )}
                  </div>

                  {formError && (
                    <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]">
                      {formError}
                    </div>
                  )}

                  {canEditToday && (
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitForm('draft')}
                        className="px-5 py-2.5 rounded-lg border border-[#D4DFD9] bg-white text-sm font-medium text-[#14201B] hover:bg-[#F6F8F7] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        Simpan Draf
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitForm('submitted')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {submitting ? 'Mengirim...' : 'Kirim Laporan'}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* ---------- RIWAYAT & KALENDER (Wireframe 7.4) ---------- */}
          {tab === 'riwayat' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#14201B]">Riwayat Kebaikanku</h1>
                  <p className="text-sm text-[#506159] mt-0.5 tabular-nums">
                    {reports.length} laporan tercatat · {approvedCount} daun disetujui
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#EBF1EE] rounded-lg">
                  <button
                    onClick={() => setSelectedHistoryTab('daftar')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      selectedHistoryTab === 'daftar'
                        ? 'bg-white text-[#0F5132] shadow-sm'
                        : 'text-[#506159]'
                    }`}
                  >
                    Daftar Laporan
                  </button>
                  <button
                    onClick={() => setSelectedHistoryTab('kalender')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      selectedHistoryTab === 'kalender'
                        ? 'bg-white text-[#0F5132] shadow-sm'
                        : 'text-[#506159]'
                    }`}
                  >
                    Kalender Kebaikan
                  </button>
                </div>
              </div>

              {selectedHistoryTab === 'daftar' ? (
                reports.length === 0 ? (
                  <div className="bg-white border border-[#E1E8E4] rounded-2xl p-10 text-center">
                    <p className="text-base font-semibold text-[#14201B]">
                      Belum ada laporan kebaikan
                    </p>
                    <p className="text-sm text-[#506159] mt-1 mb-5">
                      Yuk, mulai perjalanan kebaikanmu hari ini!
                    </p>
                    <button
                      onClick={() => setTab('tantangan')}
                      className="px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] cursor-pointer"
                    >
                      Lihat Tantangan Hari Ini
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {reports.map((rep) => (
                      <article
                        key={rep.id}
                        className="bg-white border border-[#E1E8E4] rounded-xl p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <p className="text-xs text-[#506159] tabular-nums">
                            {formatIndonesianDate(rep.activityDate)} · {rep.themeName}
                          </p>
                          <StatusText status={rep.status} />
                        </div>
                        <h3 className="text-base font-bold text-[#14201B]">
                          {rep.actionSummary || rep.themeName}
                        </h3>
                        <p className="text-sm text-[#506159] mt-1.5 leading-relaxed">
                          {rep.story || '(Draf belum dilengkapi cerita)'}
                        </p>

                        {rep.latestTeacherNote && (
                          <div className="mt-3 pt-3 border-t border-[#E1E8E4] text-sm">
                            <span className="font-medium text-[#0F5132]">
                              Catatan {rep.verifiedByName || 'Guru'}:
                            </span>{' '}
                            <span className="text-[#14201B]">{rep.latestTeacherNote}</span>
                          </div>
                        )}

                        {(rep.parentConfirmed || rep.parentNote) && (
                          <div className="mt-2 flex items-start gap-2 text-xs text-[#506159]">
                            <MessageSquareHeart className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                            <span>
                              Orang tua {rep.parentConfirmed ? 'mengonfirmasi kegiatan' : 'memberi semangat'}
                              {rep.parentNote ? `: "${rep.parentNote}"` : ''}
                            </span>
                          </div>
                        )}

                        {rep.activityDate === todayStr && (rep.status === 'draft' || rep.status === 'revision') && (
                          <button
                            onClick={() => setTab('lapor')}
                            className="mt-3 text-xs font-semibold text-[#146C43] hover:underline cursor-pointer"
                          >
                            {rep.status === 'revision' ? 'Perbaiki laporan sekarang →' : 'Lanjutkan draf →'}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )
              ) : (
                <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-5">
                    <button
                      onClick={() =>
                        setCalMonth((prev) =>
                          prev.month === 0
                            ? { year: prev.year - 1, month: 11 }
                            : { year: prev.year, month: prev.month - 1 }
                        )
                      }
                      className="p-2 rounded-lg border border-[#E1E8E4] hover:bg-[#F6F8F7] cursor-pointer"
                      aria-label="Bulan sebelumnya"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <h2 className="text-base font-bold text-[#14201B]">
                      {INDONESIAN_MONTHS[calMonth.month]} {calMonth.year}
                    </h2>
                    <button
                      onClick={() =>
                        setCalMonth((prev) =>
                          prev.month === 11
                            ? { year: prev.year + 1, month: 0 }
                            : { year: prev.year, month: prev.month + 1 }
                        )
                      }
                      className="p-2 rounded-lg border border-[#E1E8E4] hover:bg-[#F6F8F7] cursor-pointer"
                      aria-label="Bulan berikutnya"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-2 text-center text-xs font-medium text-[#506159] mb-2">
                    {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-2">
                    {calendarDays.map((cell, idx) => {
                      if (!cell.day) return <div key={idx} className="h-14" />;
                      const isToday = cell.dateStr === todayStr;
                      const st = cell.report?.status;
                      const bg =
                        st === 'approved'
                          ? 'bg-[#D6EDE0] border-[#146C43] text-[#0F5132]'
                          : st === 'submitted'
                          ? 'bg-[#FEF3C7] border-[#D97706] text-[#92400E]'
                          : st === 'revision'
                          ? 'bg-[#FEE2E2] border-[#B91C1C] text-[#991B1B]'
                          : st === 'draft'
                          ? 'bg-[#F1F5F9] border-[#94A3B8] text-[#334155]'
                          : isToday
                          ? 'bg-white border-[#146C43] text-[#14201B]'
                          : 'bg-[#F6F8F7] border-[#E1E8E4] text-[#506159]';

                      return (
                        <div
                          key={cell.dateStr}
                          title={cell.report ? `${formatShortDate(cell.dateStr!)}: ${cell.report.themeName}` : cell.dateStr!}
                          className={`h-14 rounded-lg border p-1.5 flex flex-col justify-between text-xs tabular-nums ${bg}`}
                        >
                          <span className={isToday ? 'font-bold' : 'font-medium'}>{cell.day}</span>
                          {st === 'approved' && <span className="text-[10px] font-medium">Daun</span>}
                          {st === 'submitted' && <span className="text-[10px]">Menunggu</span>}
                          {st === 'revision' && <span className="text-[10px]">Perbaiki</span>}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-5 pt-4 border-t border-[#E1E8E4] flex flex-wrap gap-4 text-xs text-[#506159]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-[#D6EDE0] border border-[#146C43]" />
                      Disetujui
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-[#FEF3C7] border border-[#D97706]" />
                      Menunggu verifikasi
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-[#FEE2E2] border border-[#B91C1C]" />
                      Perlu perbaikan
                    </span>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* ---------- POHON KEBAIKAN & LENCANA (Wireframe 7.5) ---------- */}
          {tab === 'pohon' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-6 bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center">
                <h1 className="text-xl font-bold text-[#14201B] mb-4">Pohon Kebaikanku</h1>
                <KindnessTree approvedCount={approvedCount} />
                <p className="text-xs text-[#506159] mt-5 text-center max-w-sm leading-relaxed">
                  Daun tumbuh dari setiap laporan kebaikan yang telah disetujui guru.
                  Setiap anak memiliki ritme bertumbuh masing-masing.
                </p>
              </section>

              <section className="lg:col-span-6 bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-8">
                <h2 className="text-xl font-bold text-[#14201B] mb-1">Lencana Apresiasi</h2>
                <p className="text-sm text-[#506159] mb-5">
                  Apresiasi untuk menyemangati kebiasaan baikmu, bukan untuk saling bersaing.
                </p>

                <div className="space-y-3">
                  {rewards.map((rew) => {
                    const earned = earnedRewardIds.has(rew.id) || approvedCount >= rew.criteriaLeaves;
                    return (
                      <div
                        key={rew.id}
                        className={`p-4 rounded-xl border flex items-start gap-4 ${
                          earned
                            ? 'bg-[#EFF8F3] border-[#B0DCC4]'
                            : 'bg-[#F6F8F7] border-[#E1E8E4]'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                            earned
                              ? 'bg-[#146C43] text-white'
                              : 'bg-white border border-[#E1E8E4] text-[#94A3B8]'
                          }`}
                        >
                          <RewardIcon iconKey={rew.iconKey} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className={`text-sm font-bold ${earned ? 'text-[#0F5132]' : 'text-[#506159]'}`}>
                              {rew.rewardName}
                            </h3>
                            <span className="text-xs text-[#506159] tabular-nums whitespace-nowrap">
                              {earned ? 'Tercapai' : `${rew.criteriaLeaves} daun`}
                            </span>
                          </div>
                          <p className="text-xs text-[#506159] mt-1 leading-relaxed">
                            {rew.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* Mobile Bottom Navigation (within 15% sticky cap) */}
      <nav
        aria-label="Navigasi Siswa"
        className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-[#E1E8E4] px-2 py-1.5 flex items-center justify-around"
      >
        {[
          { id: 'beranda' as const, label: 'Beranda', icon: Home },
          { id: 'lapor' as const, label: 'Lapor', icon: Sparkles },
          { id: 'riwayat' as const, label: 'Riwayat', icon: CalendarIcon },
          { id: 'pohon' as const, label: 'Pohon', icon: Trees },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center px-3 py-1.5 rounded-lg min-h-[44px] text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#0F5132]' : 'text-[#506159]'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
