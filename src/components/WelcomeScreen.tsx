import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { DEFAULT_THEMES_LAMPIRAN_A, inferRoleFromUsername, ROLE_LABELS } from '../lib/validation';
import { KindnessTree } from './illustrations/KindnessTree';
import { ThemeIllustration, TuriTukanMark } from './illustrations/ThemeIllustration';

interface WelcomeScreenProps {
  onSignIn: () => void;
  onUsernameSignIn: (username: string, password: string) => void;
  loading: boolean;
  errorMessage: string | null;
}

export function WelcomeScreen({
  onSignIn,
  onUsernameSignIn,
  loading,
  errorMessage,
}: WelcomeScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const detectedRole = inferRoleFromUsername(username);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .trim()
      .replace(/^'+/, '')
      .trim()
      .toLowerCase();
    const cleanPass = password
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .trim();
    if (!cleanUser || !cleanPass) return;
    onUsernameSignIn(cleanUser, cleanPass);
  };

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#14201B] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#E1E8E4]">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#beranda"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0F5132] whitespace-nowrap shrink-0"
          >
            <TuriTukanMark className="w-7 h-7 shrink-0" />
            TURI TUKAN
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#506159]">
            <a href="#tema-harian" className="hover:text-[#0F5132] transition-colors whitespace-nowrap shrink-0">
              Tema Harian
            </a>
            <a href="#alur-peran" className="hover:text-[#0F5132] transition-colors whitespace-nowrap shrink-0">
              Peran Pengguna
            </a>
            <a href="#prinsip" className="hover:text-[#0F5132] transition-colors whitespace-nowrap shrink-0">
              Prinsip Aman
            </a>
          </nav>

          <a
            href="#masuk-akun"
            className="px-4 py-2 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#0F5132] transition-colors whitespace-nowrap shrink-0"
          >
            Masuk
          </a>
        </div>
      </header>

      <main id="beranda" className="flex-1">
        {/* Hero Split with Username/Password Login */}
        <section id="masuk-akun" className="max-w-[1200px] mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#146C43] mb-3">
                Satu Hari Satu Kebaikan · Sekolah Dasar
              </p>
              <h1 className="text-[clamp(2rem,3.6vw,3.15rem)] leading-[1.12] font-bold tracking-tight text-[#14201B] max-w-xl">
                Menumbuhkan kebiasaan baik setiap hari bersama sekolah dan keluarga
              </h1>
              <p className="text-base text-[#506159] mt-4 leading-relaxed max-w-[56ch]">
                Ruang refleksi dan pembiasaan karakter positif untuk siswa Sekolah Dasar.
                Setiap kebaikan yang diverifikasi guru menumbuhkan satu daun baru pada
                Pohon Kebaikan — tanpa pemeringkatan publik dan tanpa label negatif.
              </p>

              <div className="mt-7 bg-white border border-[#E1E8E4] rounded-2xl p-6 max-w-md flex flex-col items-center">
                <KindnessTree approvedCount={8} />
                <p className="text-xs text-[#506159] mt-3 text-center">
                  Ilustrasi pertumbuhan Pohon Kebaikan dari 8 laporan disetujui
                </p>
              </div>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-6 flex flex-col justify-center">
              <div className="w-full max-w-md mx-auto lg:ml-auto lg:mr-0 bg-white border border-[#E1E8E4] rounded-2xl p-6 sm:p-7">
                <div className="flex items-center gap-2 text-xs font-medium text-[#146C43] mb-1">
                  <KeyRound className="w-4 h-4" />
                  Akses Akun TURI TUKAN
                </div>
                <h2 className="text-xl font-bold text-[#14201B]">
                  Masuk dengan Username & Password
                </h2>
                <p className="text-xs text-[#506159] mt-1 leading-relaxed">
                  Otomatis masuk ke halaman Guru, Orang Tua, atau Siswa sesuai kode username Anda.
                </p>

                {errorMessage && (
                  <div className="mt-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed">
                    {errorMessage}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="login-username" className="text-xs font-medium text-[#14201B]">
                        Username
                      </label>
                      {detectedRole && (
                        <span className="text-xs font-medium text-[#146C43]">
                          Peran: {ROLE_LABELS[detectedRole]}
                        </span>
                      )}
                    </div>
                    <input
                      id="login-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Contoh: gr_yekti, ot_paiman, sw_aminah"
                      className="w-full px-3.5 py-3 sm:py-2.5 rounded-lg border border-[#D4DFD9] text-base sm:text-sm text-[#14201B] focus:border-[#146C43] focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-[#14201B] mb-1"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder="Masukkan password akun"
                        className="w-full px-3.5 py-3 sm:py-2.5 pr-11 rounded-lg border border-[#D4DFD9] text-base sm:text-sm text-[#14201B] focus:border-[#146C43] focus:outline-none"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-[#506159] hover:text-[#0F5132] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !username.trim() || !password}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-semibold hover:bg-[#0F5132] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Memeriksa akun...' : 'Masuk Sekarang'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="mt-5 pt-4 border-t border-[#E1E8E4]">
                  <p className="text-xs font-medium text-[#14201B] mb-2">
                    Format username & password default:
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 text-xs text-[#506159]">
                    <div className="flex items-center justify-between">
                      <span>Guru (kode <code className="font-mono text-[#0F5132]">gr_</code>)</span>
                      <span className="font-mono text-[#14201B]">gr_123</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Orang Tua (kode <code className="font-mono text-[#0F5132]">ot_</code>)</span>
                      <span className="font-mono text-[#14201B]">ot_123</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Siswa (kode <code className="font-mono text-[#0F5132]">sw_</code>)</span>
                      <span className="font-mono text-[#14201B]">sw_123</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#E1E8E4] text-center">
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={loading}
                    className="text-xs font-medium text-[#506159] hover:text-[#0F5132] underline underline-offset-2 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Menghubungkan akun...' : 'Khusus Admin Sekolah: Masuk dengan Google'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6-Day Theme Schedule (Lampiran A) */}
        <section id="tema-harian" className="bg-white border-y border-[#E1E8E4] py-16">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl lg:text-3xl font-bold text-[#14201B]">
                Tema kebaikan harian Senin hingga Sabtu
              </h2>
              <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                Jadwal pembiasaan terarah yang dapat disesuaikan oleh Admin sekolah mengikuti kalender akademik.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {DEFAULT_THEMES_LAMPIRAN_A.map((theme) => (
                <article
                  key={theme.id}
                  className="bg-[#F6F8F7] border border-[#E1E8E4] rounded-xl p-5 flex flex-col"
                >
                  <ThemeIllustration illustrationKey={theme.illustrationKey} className="w-full h-36 mb-4" />
                  <p className="text-xs font-medium text-[#146C43]">
                    {theme.weekdayLabel}
                    {theme.status === 'conditional' ? ' · Kondisional' : ''}
                  </p>
                  <h3 className="text-lg font-bold text-[#14201B] mt-1">
                    {theme.themeName}
                  </h3>
                  <p className="text-sm text-[#506159] mt-2 leading-relaxed flex-1">
                    {theme.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4 Roles Section */}
        <section id="alur-peran" className="max-w-[1200px] mx-auto px-6 py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl lg:text-3xl font-bold text-[#14201B]">
              Kolaborasi empat peran dalam satu sistem
            </h2>
            <p className="text-sm text-[#506159] mt-2 leading-relaxed">
              Setiap pengguna hanya dapat melihat dan mengelola data sesuai kewenangannya.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
              <BookOpen className="w-5 h-5 text-[#146C43] mb-3" />
              <h3 className="text-base font-bold text-[#14201B]">Siswa</h3>
              <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                Membaca tantangan harian, menulis cerita kebaikan, menyimpan draf, dan merawat Pohon Kebaikan.
              </p>
            </div>
            <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
              <CheckCircle2 className="w-5 h-5 text-[#146C43] mb-3" />
              <h3 className="text-base font-bold text-[#14201B]">Guru</h3>
              <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                Memeriksa laporan kelas binaan, menyetujui atau meminta perbaikan dengan catatan ramah, serta mengunduh rekap.
              </p>
            </div>
            <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
              <HeartHandshake className="w-5 h-5 text-[#146C43] mb-3" />
              <h3 className="text-base font-bold text-[#14201B]">Orang Tua</h3>
              <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                Mendampingi kegiatan di rumah, memberi konfirmasi pendampingan, dan menuliskan pesan semangat.
              </p>
            </div>
            <div className="bg-white border border-[#E1E8E4] rounded-xl p-6">
              <Users className="w-5 h-5 text-[#146C43] mb-3" />
              <h3 className="text-base font-bold text-[#14201B]">Admin Sekolah</h3>
              <p className="text-sm text-[#506159] mt-2 leading-relaxed">
                Mengelola data kelas, pengguna, tema harian, arsip historis, lencana apresiasi, dan periode program.
              </p>
            </div>
          </div>
        </section>

        {/* Child Protection Principles */}
        <section id="prinsip" className="max-w-[1200px] mx-auto px-6 pb-20">
          <div className="bg-[#0F5132] text-white rounded-2xl p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-8">
              <div className="flex items-center gap-2 text-[#B0DCC4] text-xs font-medium mb-2">
                <ShieldCheck className="w-4 h-4" />
                Perlindungan Data & Pendidikan Karakter
              </div>
              <h2 className="text-2xl font-bold leading-snug">
                Setiap anak diberi kesempatan untuk bertumbuh
              </h2>
              <p className="text-sm text-[#E2F2E9] mt-3 leading-relaxed max-w-[65ch]">
                TURI TUKAN berfungsi sebagai alat bantu pembiasaan dan refleksi, bukan untuk
                memberi cap baik atau buruk kepada peserta didik. Data pribadi diminimalkan,
                laporan tidak ditampilkan ke publik, dan foto bersifat sukarela.
              </p>
            </div>
            <div className="lg:col-span-4 flex lg:justify-end">
              <a
                href="#masuk-akun"
                className="px-6 py-3 rounded-lg bg-white text-[#0F5132] text-sm font-semibold hover:bg-[#EFF8F3] transition-colors whitespace-nowrap shrink-0"
              >
                Masuk Sekarang
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E1E8E4] bg-white py-6">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#506159]">
          <span>TURI TUKAN · Satu Hari Satu Kebaikan</span>
          <span>Program Pembiasaan Karakter Positif Sekolah Dasar</span>
        </div>
      </footer>
    </div>
  );
}
