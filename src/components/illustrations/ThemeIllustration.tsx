import { IllustrationKey } from '../../lib/types';

export function TuriTukanMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="9" fill="#146C43" />
      <path
        d="M18 26.5V15.5"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M18 16.5C14 16.5 11 13.8 11 10C14.8 10 17.5 12.6 18 16.5Z"
        fill="#B0DCC4"
      />
      <path
        d="M18 14.5C22 14.5 25 11.8 25 8C21.2 8 18.5 10.6 18 14.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M14.5 26.5H21.5"
        stroke="#B0DCC4"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ThemeIllustration({
  illustrationKey,
  className = 'w-full h-40',
}: {
  illustrationKey: IllustrationKey;
  className?: string;
}) {
  if (illustrationKey === 'friends') {
    return (
      <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
        <rect width="280" height="150" rx="12" fill="#EFF8F3" />
        <circle cx="230" cy="36" r="24" fill="#D6EDE0" />
        <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
        {/* Two children reading/sharing together */}
        <circle cx="110" cy="64" r="15" fill="#146C43" />
        <path d="M84 126C84 102 96 86 110 86C124 86 136 102 136 126" fill="#1B8553" />
        <circle cx="170" cy="68" r="14" fill="#0F5132" />
        <path d="M146 126C146 104 157 89 170 89C183 89 194 104 194 126" fill="#50A87A" />
        {/* Open book / shared pencil */}
        <rect x="121" y="96" width="38" height="24" rx="4" fill="#FFFFFF" stroke="#146C43" strokeWidth="2" />
        <path d="M140 96V120" stroke="#146C43" strokeWidth="1.8" />
        {/* Friendly heart leaf floating above */}
        <path
          d="M140 44C135 37 126 39 126 47C126 54 140 62 140 62C140 62 154 54 154 47C154 39 145 37 140 44Z"
          fill="#D97706"
          opacity="0.9"
        />
      </svg>
    );
  }

  if (illustrationKey === 'teacher') {
    return (
      <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
        <rect width="280" height="150" rx="12" fill="#EFF8F3" />
        <rect x="112" y="28" width="124" height="72" rx="8" fill="#FFFFFF" stroke="#B0DCC4" strokeWidth="2" />
        <path d="M128 48H206" stroke="#146C43" strokeWidth="3" strokeLinecap="round" />
        <path d="M128 62H188" stroke="#85C7A2" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M128 76H168" stroke="#B0DCC4" strokeWidth="2.5" strokeLinecap="round" />
        {/* Teacher figure */}
        <circle cx="80" cy="54" r="16" fill="#0F5132" />
        <path d="M52 128C52 98 64 78 80 78C96 78 108 98 108 128" fill="#146C43" />
        {/* Greeting ray */}
        <path d="M114 54L126 48M116 64L129 64" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  if (illustrationKey === 'nature') {
    return (
      <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
        <rect width="280" height="150" rx="12" fill="#EFF8F3" />
        <circle cx="218" cy="40" r="18" fill="#FDE68A" />
        <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
        {/* Plant pot & growing leaves */}
        <path d="M116 98H164L156 128H124L116 98Z" fill="#B45309" opacity="0.88" />
        <path d="M140 98V50" stroke="#0F5132" strokeWidth="4" strokeLinecap="round" />
        <path d="M140 76C116 76 102 60 102 42C122 42 138 56 140 76Z" fill="#146C43" />
        <path d="M140 66C164 66 178 50 178 32C158 32 142 46 140 66Z" fill="#1B8553" />
        <path d="M140 50C132 34 134 22 140 16C146 22 148 34 140 50Z" fill="#50A87A" />
        {/* Water drops */}
        <path d="M88 68C88 73 82 77 82 77C82 77 76 73 76 68C76 64.5 78.7 62 82 62C85.3 62 88 64.5 88 68Z" fill="#0284C7" opacity="0.7" />
        <path d="M98 84C98 87.5 94 90 94 90C94 90 90 87.5 90 84C90 81.5 91.8 80 94 80C96.2 80 98 81.5 98 84Z" fill="#0284C7" opacity="0.5" />
      </svg>
    );
  }

  if (illustrationKey === 'help') {
    return (
      <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
        <rect width="280" height="150" rx="12" fill="#EFF8F3" />
        <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
        {/* Stacked tidy books & helping hands motif */}
        <rect x="78" y="96" width="124" height="16" rx="4" fill="#146C43" />
        <rect x="88" y="78" width="104" height="16" rx="4" fill="#1B8553" />
        <rect x="98" y="60" width="84" height="16" rx="4" fill="#50A87A" />
        <rect x="108" y="42" width="64" height="16" rx="4" fill="#D97706" opacity="0.9" />
        <path d="M52 108C60 98 70 98 78 106" stroke="#0F5132" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M228 108C220 98 210 98 202 106" stroke="#0F5132" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="140" cy="28" r="5" fill="#146C43" />
      </svg>
    );
  }

  if (illustrationKey === 'share') {
    return (
      <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
        <rect width="280" height="150" rx="12" fill="#EFF8F3" />
        <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
        {/* Shared lunch box / fruit basket */}
        <path d="M90 88H190L178 126H102L90 88Z" fill="#FFFFFF" stroke="#146C43" strokeWidth="2.5" />
        <circle cx="122" cy="78" r="15" fill="#D97706" />
        <circle cx="152" cy="74" r="16" fill="#1B8553" />
        <circle cx="140" cy="56" r="11" fill="#E11D48" opacity="0.82" />
        <path d="M140 44C144 38 152 38 152 44" stroke="#0F5132" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M72 62L92 70M208 62L188 70" stroke="#85C7A2" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }

  // family
  return (
    <svg viewBox="0 0 280 150" className={className} aria-hidden="true">
      <rect width="280" height="150" rx="12" fill="#EFF8F3" />
      <path d="M24 128H256" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />
      {/* Warm home roof & heart */}
      <path d="M84 68L140 28L196 68" stroke="#0F5132" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="98" y="68" width="84" height="58" rx="4" fill="#FFFFFF" stroke="#146C43" strokeWidth="2.2" />
      <rect x="128" y="92" width="24" height="34" rx="3" fill="#B0DCC4" />
      <path
        d="M140 66C136 60 128 62 128 68C128 74 140 81 140 81C140 81 152 74 152 68C152 62 144 60 140 66Z"
        fill="#D97706"
        opacity="0.92"
      />
      <circle cx="64" cy="96" r="14" fill="#50A87A" />
      <path d="M64 110V128" stroke="#0F5132" strokeWidth="3" strokeLinecap="round" />
      <circle cx="216" cy="96" r="14" fill="#1B8553" />
      <path d="M216 110V128" stroke="#0F5132" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
