import { CheckCircle2, Clock, FileEdit, PenLine } from 'lucide-react';
import { ReportStatus } from '../lib/types';

// Zero-pill accessible status indicator: icon + clear Indonesian text (never hue-only)
export function StatusText({ status }: { status: ReportStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5132] whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Disetujui
      </span>
    );
  }
  if (status === 'submitted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap shrink-0">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        Menunggu Verifikasi
      </span>
    );
  }
  if (status === 'revision') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] whitespace-nowrap shrink-0">
        <PenLine className="w-3.5 h-3.5 shrink-0" />
        Perlu Perbaikan
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#506159] whitespace-nowrap shrink-0">
      <FileEdit className="w-3.5 h-3.5 shrink-0" />
      Draf
    </span>
  );
}
