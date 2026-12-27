import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Heart } from 'lucide-react';
import {
  fetchAllUsersForAdmin,
  fetchReportsByStudent,
  fetchStudentByUid,
  submitParentConfirmation,
} from '../lib/dataService';
import {
  KindnessReport,
  KindnessTheme,
  SchoolClass,
  SchoolSettings,
  UserProfile,
} from '../lib/types';
import {
  formatIndonesianDate,
  getTodayDateStr,
  getWeekdayNumber,
  LIMITS,
} from '../lib/validation';
import { KindnessTree } from './illustrations/KindnessTree';
import { ThemeIllustration } from './illustrations/ThemeIllustration';
import { StatusText } from './StatusText';

interface ParentViewProps {
  parent: UserProfile;
  isAdminPreview?: boolean;
  themes: KindnessTheme[];
  classes: SchoolClass[];
  settings: SchoolSettings | null;
}

export function ParentView({
  parent,
  isAdminPreview = false,
  themes,
  classes,
  settings,
}: ParentViewProps) {
  const [children, setChildren] = useState<UserProfile[]>([]);
  const [selectedChildUid, setSelectedChildUid] = useState('');
  const [reports, setReports] = useState<KindnessReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'beranda' | 'riwayat' | 'pohon'>('beranda');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const loadChildren = async () => {
      setLoading(true);
      try {
        if (isAdminPreview) {
          const all = await fetchAllUsersForAdmin();
          const stu = all.filter((u) => u.role === 'siswa');
          setChildren(stu);
          if (stu.length > 0) setSelectedChildUid(stu[0].uid);
        } else {
          const ids = parent.linkedStudentIds || [];
          const results = await Promise.all(ids.map((id) => fetchStudentByUid(id)));
          const valid = results.filter((x): x is UserProfile => Boolean(x));
          setChildren(valid);
          if (valid.length > 0) setSelectedChildUid(valid[0].uid);
        }
      } catch {
        setChildren([]);
      } finally {
        setLoading(false);
      }
    };
    loadChildren();
  }, [parent.uid, isAdminPreview, (parent.linkedStudentIds || []).join(',')]);

  useEffect(() => {
    if (!selectedChildUid) {
      setReports([]);
      return;
    }
    fetchReportsByStudent(selectedChildUid)
      .then((data) => {
        setReports(data.filter((r) => r.status !== 'draft'));
      })
      .catch(() => setReports([]));
  }, [selectedChildUid]);

  const selectedChild = children.find((c) => c.uid === selectedChildUid) || null;
  const approvedCount = reports.filter((r) => r.status === 'approved').length;
  const todayStr = getTodayDateStr();

  const todayTheme = useMemo(() => {
    const active = themes.filter((t) => {
      if (t.status === 'archived') return false;
      if (t.weekday === 6 && settings && !settings.saturdayActive) return false;
      return true;
    });
    const w = getWeekdayNumber(todayStr);
    return active.find((t) => t.weekday === w) || active[0] || null;
  }, [themes, settings, todayStr]);

  const handleConfirm = async (report: KindnessReport, confirmed: boolean) => {
    setSavingId(report.id);
    try {
      const note = (noteDrafts[report.id] ?? report.parentNote ?? '').trim();
      await submitParentConfirmation({
        report,
        parent,
        confirmed,
        note,
      });
      setReports((prev) =>
        prev.map((r) =>
          r.id === report.id ? { ...r, parentConfirmed: confirmed, parentNote: note } : r
        )
      );
      setToast('Terima kasih! Konfirmasi dan semangat Ayah/Bunda telah tersimpan.');
      window.setTimeout(() => setToast(null), 4500);
    } catch {
      setToast('Gagal menyimpan konfirmasi. Silakan coba kembali.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6">
      {toast && (
        <div
          role="status"
          className="mb-5 px-4 py-3 rounded-lg bg-[#EFF8F3] border border-[#B0DCC4] text-sm text-[#0F5132] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#E1E8E4] mb-6">
        <div>
          <p className="text-xs font-medium text-[#146C43]">Pendampingan Orang Tua</p>
          <h1 className="text-2xl font-bold text-[#14201B] mt-0.5">
            Selamat datang, {parent.fullName}
          </h1>
          {selectedChild && (
            <p className="text-sm text-[#506159] mt-0.5">
              Aktivitas kebaikan: <strong className="text-[#14201B]">{selectedChild.fullName}</strong>
              {selectedChild.className ? ` · Kelas ${selectedChild.className}` : ''}
              {(() => {
                const cls = classes.find((c) => c.id === selectedChild.classId);
                return cls?.teacherName ? ` · Wali Kelas: ${cls.teacherName}` : '';
              })()}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {children.length > 1 && (
            <select
              value={selectedChildUid}
              onChange={(e) => setSelectedChildUid(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#D4DFD9] text-sm bg-white focus:border-[#146C43] focus:outline-none"
            >
              {children.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.fullName}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 p-1 bg-[#EBF1EE] rounded-lg">
            {[
              { id: 'beranda' as const, label: 'Ringkasan' },
              { id: 'riwayat' as const, label: 'Riwayat Anak' },
              { id: 'pohon' as const, label: 'Pohon Kebaikan' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'bg-white text-[#0F5132] shadow-sm'
                    : 'text-[#506159]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="h-56 bg-white border border-[#E1E8E4] rounded-xl animate-pulse" />
      ) : children.length === 0 ? (
        <div className="bg-white border border-[#E1E8E4] rounded-xl p-10 text-center">
          <p className="text-base font-bold text-[#14201B]">
            Belum ada akun anak yang tertaut
          </p>
          <p className="text-sm text-[#506159] mt-1">
            Silakan hubungi Admin sekolah untuk menautkan akun siswa dengan akun Ayah/Bunda.
          </p>
        </div>
      ) : (
        <>
          {tab === 'beranda' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                {todayTheme && (
                  <section className="bg-white border border-[#E1E8E4] rounded-2xl p-6">
                    <p className="text-xs font-medium text-[#146C43] mb-3">
                      Tema Hari Ini · {todayTheme.weekdayLabel}
                    </p>
                    <ThemeIllustration
                      illustrationKey={todayTheme.illustrationKey}
                      className="w-full h-36 mb-4"
                    />
                    <h2 className="text-xl font-bold text-[#14201B]">
                      {todayTheme.themeName}
                    </h2>
                    <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                      {todayTheme.description}
                    </p>
                    <p className="text-xs text-[#506159] mt-4 pt-4 border-t border-[#E1E8E4]">
                      Konfirmasi orang tua bersifat pendamping untuk menyemangati ananda di rumah dan bukan syarat mutlak penilaian.
                    </p>
                  </section>
                )}
              </div>

              <div className="lg:col-span-7 space-y-5">
                <h2 className="text-lg font-bold text-[#14201B]">
                  Laporan Kebaikan Terbaru
                </h2>

                {reports.length === 0 ? (
                  <div className="bg-white border border-[#E1E8E4] rounded-2xl p-8 text-center text-sm text-[#506159]">
                    Ananda belum mengirim laporan kebaikan. Yuk, beri semangat bersama di rumah!
                  </div>
                ) : (
                  reports.slice(0, 3).map((rep) => (
                    <article
                      key={rep.id}
                      className="bg-white border border-[#E1E8E4] rounded-2xl p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-[#506159]">
                          {formatIndonesianDate(rep.activityDate)} · {rep.themeName}
                        </span>
                        <StatusText status={rep.status} />
                      </div>

                      <div>
                        <h3 className="text-base font-bold text-[#14201B]">
                          {rep.actionSummary || rep.themeName}
                        </h3>
                        <p className="text-sm text-[#506159] mt-1 leading-relaxed">
                          "{rep.story}"
                        </p>
                      </div>

                      <div className="pt-4 border-t border-[#E1E8E4] space-y-3">
                        <label className="block text-xs font-medium text-[#14201B]">
                          Tulis pesan semangat untuk {selectedChild?.fullName.split(' ')[0]}
                        </label>
                        <input
                          type="text"
                          value={noteDrafts[rep.id] ?? rep.parentNote ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({
                              ...prev,
                              [rep.id]: e.target.value.slice(0, LIMITS.PARENT_NOTE_MAX),
                            }))
                          }
                          placeholder="Contoh: Bangga sekali! Terima kasih sudah membantu dengan tulus."
                          className="w-full px-3.5 py-2 rounded-lg border border-[#D4DFD9] text-sm focus:border-[#146C43] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            disabled={savingId === rep.id}
                            onClick={() => handleConfirm(rep, true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#146C43] text-white text-xs font-semibold hover:bg-[#0F5132] disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {rep.parentConfirmed ? 'Perbarui Konfirmasi' : 'Konfirmasi Kegiatan'}
                          </button>
                          <button
                            disabled={savingId === rep.id}
                            onClick={() => handleConfirm(rep, rep.parentConfirmed)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#D4DFD9] text-xs font-medium text-[#14201B] hover:bg-[#F6F8F7] disabled:opacity-50 cursor-pointer"
                          >
                            <Heart className="w-3.5 h-3.5 text-[#D97706]" />
                            Kirim Semangat
                          </button>
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'riwayat' && (
            <div className="space-y-4">
              {reports.length === 0 ? (
                <div className="bg-white border border-[#E1E8E4] rounded-xl p-10 text-center text-sm text-[#506159]">
                  Belum ada riwayat laporan untuk ditampilkan.
                </div>
              ) : (
                reports.map((rep) => (
                  <article
                    key={rep.id}
                    className="bg-white border border-[#E1E8E4] rounded-xl p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs text-[#506159]">
                        {formatIndonesianDate(rep.activityDate)} · {rep.themeName}
                      </span>
                      <StatusText status={rep.status} />
                    </div>
                    <h3 className="text-base font-bold text-[#14201B]">
                      {rep.actionSummary || rep.themeName}
                    </h3>
                    <p className="text-sm text-[#506159] mt-1 leading-relaxed">{rep.story}</p>
                    {rep.latestTeacherNote && (
                      <p className="text-xs text-[#0F5132] mt-3 pt-3 border-t border-[#E1E8E4]">
                        Catatan guru: {rep.latestTeacherNote}
                      </p>
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {tab === 'pohon' && (
            <div className="max-w-lg mx-auto bg-white border border-[#E1E8E4] rounded-2xl p-8 flex flex-col items-center">
              <h2 className="text-xl font-bold text-[#14201B] mb-4">
                Pohon Kebaikan {selectedChild?.fullName}
              </h2>
              <KindnessTree approvedCount={approvedCount} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
