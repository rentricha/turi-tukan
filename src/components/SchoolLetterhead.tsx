import { useEffect, useState } from 'react';
import { getLocalPhoto } from '../lib/localPhotoStore';
import { SchoolSettings } from '../lib/types';
import { TuriTukanMark } from './illustrations/ThemeIllustration';

interface SchoolLetterheadProps {
  settings: SchoolSettings | null;
  reportTitle?: string;
  subtitle?: string;
  printOnly?: boolean;
}

export function SchoolLetterhead({
  settings,
  reportTitle,
  subtitle,
  printOnly = false,
}: SchoolLetterheadProps) {
  const [localLogo, setLocalLogo] = useState<string | null>(null);

  useEffect(() => {
    if (settings?.hasLocalLogo) {
      getLocalPhoto('school_logo_main').then((url) => setLocalLogo(url));
    } else {
      setLocalLogo(null);
    }
  }, [settings?.hasLocalLogo, settings?.logoUrl]);

  const logoSrc = localLogo || (settings?.logoUrl?.startsWith('https://') ? settings.logoUrl : '');

  const addressParts = [
    settings?.address,
    settings?.city,
    settings?.province,
    settings?.postalCode,
  ]
    .filter(Boolean)
    .join(', ');

  const contactParts = [
    settings?.npsn ? `NPSN: ${settings.npsn}` : '',
    settings?.schoolPhone ? `Telp. ${settings.schoolPhone}` : '',
    settings?.schoolEmail || '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={printOnly ? 'hidden print-only mb-6' : ''}>
      <div className="flex items-center gap-4 pb-4 border-b-2 border-[#14201B]">
        {logoSrc ? (
          <img
            src={logoSrc}
            referrerPolicy="no-referrer"
            alt={`Logo ${settings?.schoolName || 'Sekolah'}`}
            className="w-16 h-16 rounded-lg object-contain border border-[#E1E8E4] bg-white p-1 shrink-0"
          />
        ) : (
          <TuriTukanMark className="w-14 h-14 shrink-0" />
        )}
        <div className="flex-1 text-center pr-12">
          <p className="text-[11px] font-medium text-[#506159]">
            {settings?.schoolLevel || 'Sekolah Dasar'} · Program TURI TUKAN
          </p>
          <h2 className="text-xl font-bold text-[#14201B] leading-tight mt-0.5">
            {settings?.schoolName || 'SDN Harapan Nusantara'}
          </h2>
          {addressParts && (
            <p className="text-xs text-[#506159] mt-0.5">{addressParts}</p>
          )}
          {contactParts && (
            <p className="text-[11px] text-[#506159] mt-0.5">{contactParts}</p>
          )}
        </div>
      </div>
      {(reportTitle || subtitle) && (
        <div className="text-center mt-4">
          {reportTitle && (
            <h3 className="text-base font-bold text-[#14201B]">{reportTitle}</h3>
          )}
          {subtitle && (
            <p className="text-xs text-[#506159] mt-0.5">{subtitle}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function SchoolSignatureBlock({
  settings,
  teacherName,
}: {
  settings: SchoolSettings | null;
  teacherName?: string;
}) {
  return (
    <div className="hidden print-only mt-10 pt-4">
      <div className="grid grid-cols-2 gap-10 text-xs text-[#14201B]">
        <div>
          <p className="text-[#506159]">Mengetahui,</p>
          <p className="font-medium mt-0.5">Kepala Sekolah</p>
          <div className="h-16" />
          <p className="font-bold underline">{settings?.principalName || '.........................'}</p>
          {settings?.principalNip && <p className="text-[#506159] mt-0.5">NIP. {settings.principalNip}</p>}
        </div>
        <div className="text-right">
          <p className="text-[#506159]">{settings?.city || '................'},</p>
          <p className="font-medium mt-0.5">Guru Kelas / Koordinator</p>
          <div className="h-16" />
          <p className="font-bold underline">
            {teacherName || settings?.coordinatorName || '.........................'}
          </p>
        </div>
      </div>
    </div>
  );
}
