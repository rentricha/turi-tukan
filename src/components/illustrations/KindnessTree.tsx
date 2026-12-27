import { getTreeStage } from '../../lib/validation';

const LEAF_POSITIONS = [
  { x: 160, y: 112, r: -18, s: 1.0 },
  { x: 128, y: 130, r: -48, s: 0.95 },
  { x: 192, y: 128, r: 42, s: 0.95 },
  { x: 112, y: 102, r: -35, s: 0.9 },
  { x: 208, y: 102, r: 30, s: 0.9 },
  { x: 140, y: 86, r: -22, s: 0.95 },
  { x: 180, y: 86, r: 22, s: 0.95 },
  { x: 160, y: 66, r: 0, s: 1.05 },
  { x: 96, y: 124, r: -60, s: 0.85 },
  { x: 224, y: 122, r: 58, s: 0.85 },
  { x: 122, y: 74, r: -38, s: 0.85 },
  { x: 198, y: 74, r: 38, s: 0.85 },
  { x: 148, y: 116, r: -10, s: 0.88 },
  { x: 174, y: 114, r: 14, s: 0.88 },
  { x: 160, y: 48, r: 0, s: 0.88 },
];

const BLOSSOM_POSITIONS = [
  { x: 120, y: 92 },
  { x: 198, y: 90 },
  { x: 152, y: 72 },
  { x: 176, y: 118 },
];

const FRUIT_POSITIONS = [
  { x: 132, y: 112 },
  { x: 188, y: 108 },
  { x: 160, y: 92 },
];

export function KindnessTree({
  approvedCount,
  compact = false,
}: {
  approvedCount: number;
  compact?: boolean;
}) {
  const stageInfo = getTreeStage(approvedCount);
  const visibleLeaves = Math.min(approvedCount, LEAF_POSITIONS.length);
  const showBlossoms = stageInfo.stage >= 3;
  const showFruits = stageInfo.stage >= 4;

  const progressPercent = stageInfo.nextMilestone
    ? Math.min(100, Math.round((approvedCount / stageInfo.nextMilestone) * 100))
    : 100;

  return (
    <div className={compact ? 'flex items-center gap-4' : 'flex flex-col items-center'}>
      <div
        className={
          compact
            ? 'w-28 h-24 shrink-0 rounded-xl bg-[#EFF8F3] flex items-center justify-center overflow-hidden'
            : 'w-full max-w-[340px] h-64 rounded-2xl bg-[#EFF8F3] border border-[#D6EDE0] flex items-center justify-center overflow-hidden'
        }
      >
        <svg viewBox="0 0 320 230" className="w-full h-full" role="img" aria-label={`Pohon Kebaikan dengan ${approvedCount} daun`}>
          {/* Soft ground hill */}
          <ellipse cx="160" cy="212" rx="115" ry="18" fill="#D6EDE0" />
          <path d="M52 210H268" stroke="#B0DCC4" strokeWidth="2" strokeLinecap="round" />

          <g className="tree-sway">
            {/* Stage 0: Seed / sprout placeholder */}
            {stageInfo.stage === 0 ? (
              <g>
                <ellipse cx="160" cy="202" rx="12" ry="7" fill="#7C4A27" />
                <path
                  d="M160 198V180"
                  stroke="#146C43"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M160 182C151 178 148 171 151 166C157 167 161 174 160 182Z"
                  fill="#50A87A"
                />
              </g>
            ) : (
              <g>
                {/* Trunk */}
                <path
                  d="M150 206C152 182 152 156 154 134L166 134C168 156 168 182 170 206Z"
                  fill="#7C5233"
                />
                {/* Branches */}
                {stageInfo.stage >= 2 && (
                  <>
                    <path
                      d="M156 158L118 124"
                      stroke="#7C5233"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    <path
                      d="M164 156L202 122"
                      stroke="#7C5233"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                  </>
                )}
                {stageInfo.stage >= 3 && (
                  <>
                    <path
                      d="M156 138L130 92"
                      stroke="#7C5233"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M164 138L192 90"
                      stroke="#7C5233"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                  </>
                )}
                {/* Soft canopy base when mature */}
                {stageInfo.stage >= 2 && (
                  <g opacity="0.28">
                    <circle cx="160" cy="100" r="56" fill="#1B8553" />
                    <circle cx="118" cy="118" r="38" fill="#146C43" />
                    <circle cx="202" cy="116" r="38" fill="#146C43" />
                  </g>
                )}

                {/* Individual kindness leaves */}
                {LEAF_POSITIONS.slice(0, visibleLeaves).map((leaf, idx) => (
                  <g
                    key={idx}
                    transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.r}) scale(${leaf.s})`}
                    className="leaf-pop"
                  >
                    <path
                      d="M0 -18C11 -12 15 0 0 18C-15 0 -11 -12 0 -18Z"
                      fill={idx % 3 === 0 ? '#146C43' : idx % 3 === 1 ? '#1B8553' : '#2FA16A'}
                    />
                    <path d="M0 -12V13" stroke="#B0DCC4" strokeWidth="1.2" opacity="0.7" />
                  </g>
                ))}

                {/* Blossoms at stage 3+ */}
                {showBlossoms &&
                  BLOSSOM_POSITIONS.map((b, idx) => (
                    <g key={`b-${idx}`} transform={`translate(${b.x} ${b.y})`}>
                      <circle cx="0" cy="-5" r="4" fill="#FFFFFF" />
                      <circle cx="5" cy="0" r="4" fill="#FFFFFF" />
                      <circle cx="0" cy="5" r="4" fill="#FFFFFF" />
                      <circle cx="-5" cy="0" r="4" fill="#FFFFFF" />
                      <circle cx="0" cy="0" r="3" fill="#F59E0B" />
                    </g>
                  ))}

                {/* Fruits at stage 4 */}
                {showFruits &&
                  FRUIT_POSITIONS.map((f, idx) => (
                    <g key={`f-${idx}`} transform={`translate(${f.x} ${f.y})`}>
                      <circle cx="0" cy="0" r="6.5" fill="#D97706" />
                      <circle cx="-2" cy="-2" r="2" fill="#FDE68A" opacity="0.8" />
                    </g>
                  ))}
              </g>
            )}
          </g>
        </svg>
      </div>

      {compact ? (
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#506159]">Pohon Kebaikanku</p>
          <p className="text-lg font-bold text-[#14201B] tabular-nums">
            {approvedCount} Daun Kebaikan
          </p>
          <p className="text-xs text-[#146C43] mt-0.5">
            Tahap: {stageInfo.title}
          </p>
        </div>
      ) : (
        <div className="w-full max-w-[340px] mt-5 text-center">
          <h3 className="text-xl font-bold text-[#14201B]">{stageInfo.title}</h3>
          <p className="text-sm text-[#506159] mt-1 leading-relaxed">
            {stageInfo.description}
          </p>
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-[#506159] mb-1.5 tabular-nums">
              <span>{approvedCount} daun terkumpul</span>
              <span>
                {stageInfo.nextMilestone
                  ? `Menuju ${stageInfo.nextTitle} (${stageInfo.nextMilestone} daun)`
                  : 'Tahap tertinggi tercapai'}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#E1E8E4] overflow-hidden">
              <div
                className="h-full bg-[#146C43] rounded-full transition-all duration-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
