import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = 'Terjadi kendala saat menampilkan halaman.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error?.includes('Quota exceeded')) {
        readable =
          'Batas kuota harian basis data tercapai. Kuota akan diperbarui kembali besok.';
      } else if (parsed?.error?.includes('permission') || parsed?.error?.includes('Missing or insufficient')) {
        readable = 'Akses ditolak oleh aturan keamanan untuk tindakan ini.';
      }
    } catch {
      if (error.message) readable = error.message;
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E1E8E4] rounded-xl p-8 text-center">
            <AlertCircle className="w-10 h-10 text-[#B45309] mx-auto mb-4" />
            <h1 className="text-xl font-bold text-[#14201B] mb-2">
              Halaman Tidak Dapat Dimuat
            </h1>
            <p className="text-sm text-[#506159] mb-6 leading-relaxed">
              {this.state.message}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#146C43] text-white text-sm font-medium hover:bg-[#0F5132] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
