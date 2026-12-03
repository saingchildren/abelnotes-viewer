import { useId } from "react";
import type { CoverStyleKey, PaperTypeKey } from "../types/abelnote";
import { argbToCss } from "./color";

export interface CoverArtProps {
  title: string;
  coverColor: number;
  coverStyle: CoverStyleKey;
  paperType: PaperTypeKey;
  className?: string;
  /** Compact swatch mode (e.g. list rows) hides cover title text */
  compact?: boolean;
}

/**
 * Renders an authentic AbelNotes book cover with spine crease, coverColor,
 * CoverPatternPainter (pinstripe, diagonal, polka, gingham, waves, label,
 * two_tone, sheen) or default paper-type texture (lines, grid, dots, cornell).
 */
export function CoverArt({
  title,
  coverColor,
  coverStyle,
  paperType,
  className = "",
  compact = false,
}: CoverArtProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgCss = argbToCss(coverColor);
  const normalizedStyle = coverStyle || "default";

  return (
    <div
      className={`relative overflow-hidden select-none ${className}`}
      style={{ backgroundColor: bgCss }}
      aria-hidden={compact ? "true" : undefined}
    >
      {/* SVG Pattern / Texture Layer matching sync_badge.dart */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        preserveAspectRatio="none"
      >
        <defs>
          {normalizedStyle === "pinstripe" && (
            <pattern id={`pinstripe-${uid}`} width="8" height="8" patternUnits="userSpaceOnUse">
              <line x1="6" y1="0" x2="6" y2="8" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
            </pattern>
          )}
          {normalizedStyle === "diagonal" && (
            <pattern
              id={`diagonal-${uid}`}
              width="14"
              height="14"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect x="0" y="0" width="5" height="14" fill="rgba(255,255,255,0.12)" />
            </pattern>
          )}
          {normalizedStyle === "polka" && (
            <pattern id={`polka-${uid}`} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="8" cy="8" r="2.2" fill="rgba(255,255,255,0.22)" />
              <circle cx="20" cy="8" r="2.2" fill="rgba(255,255,255,0.22)" />
              <circle cx="14" cy="20" r="2.2" fill="rgba(255,255,255,0.22)" />
              <circle cx="2" cy="20" r="2.2" fill="rgba(255,255,255,0.22)" />
            </pattern>
          )}
          {normalizedStyle === "gingham" && (
            <pattern id={`gingham-${uid}`} width="16" height="16" patternUnits="userSpaceOnUse">
              <rect x="0" y="0" width="8" height="16" fill="rgba(255,255,255,0.10)" />
              <rect x="0" y="0" width="16" height="8" fill="rgba(255,255,255,0.10)" />
            </pattern>
          )}
          {normalizedStyle === "waves" && (
            <pattern id={`waves-${uid}`} width="12" height="12" patternUnits="userSpaceOnUse">
              <path
                d="M 0 8 Q 3 5 6 8 Q 9 11 12 8"
                fill="none"
                stroke="rgba(255,255,255,0.20)"
                strokeWidth="1.2"
              />
            </pattern>
          )}
          {normalizedStyle === "sheen" && (
            <linearGradient id={`sheen-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.20)" />
              <stop offset="50%" stopColor="rgba(255,255,255,0)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.15)" />
            </linearGradient>
          )}
        </defs>

        {normalizedStyle === "pinstripe" && (
          <rect width="100%" height="100%" fill={`url(#pinstripe-${uid})`} />
        )}
        {normalizedStyle === "diagonal" && (
          <rect width="100%" height="100%" fill={`url(#diagonal-${uid})`} />
        )}
        {normalizedStyle === "polka" && (
          <rect width="100%" height="100%" fill={`url(#polka-${uid})`} />
        )}
        {normalizedStyle === "gingham" && (
          <rect width="100%" height="100%" fill={`url(#gingham-${uid})`} />
        )}
        {normalizedStyle === "waves" && (
          <rect width="100%" height="100%" fill={`url(#waves-${uid})`} />
        )}
        {normalizedStyle === "sheen" && (
          <rect width="100%" height="100%" fill={`url(#sheen-${uid})`} />
        )}
        {normalizedStyle === "two_tone" && (
          <>
            <rect x="0" y="62%" width="100%" height="38%" fill="rgba(0,0,0,0.18)" />
            <line
              x1="0"
              y1="62%"
              x2="100%"
              y2="62%"
              stroke="rgba(255,255,255,0.25)"
              strokeWidth="1"
            />
          </>
        )}
        {normalizedStyle === "label" && (
          <g>
            <rect
              x="14%"
              y="18%"
              width="72%"
              height="20%"
              rx="4"
              fill="rgba(255,255,255,0.85)"
            />
            <line
              x1="20%"
              y1="25%"
              x2="80%"
              y2="25%"
              stroke="rgba(0,0,0,0.2)"
              strokeWidth="1"
            />
            <line
              x1="20%"
              y1="31%"
              x2="80%"
              y2="31%"
              stroke="rgba(0,0,0,0.2)"
              strokeWidth="1"
            />
          </g>
        )}

        {/* Default/auto paper-type subtle hint */}
        {normalizedStyle === "default" && <AutoPaperTexture paperType={paperType} />}
      </svg>

      {/* Subtle book spine crease on left */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-3"
        style={{
          background:
            "linear-gradient(90deg, rgba(0,0,0,0.22) 0%, rgba(255,255,255,0.14) 55%, rgba(0,0,0,0.06) 80%, transparent 100%)",
        }}
      />

      {/* Cover title at bottom-left like AbelNotes Library cards */}
      {!compact && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 pl-5">
          <p
            className="line-clamp-2 text-[14px] leading-snug font-semibold tracking-tight text-white/95"
            style={{ textShadow: "0 1px 3px rgba(0,0,0,0.38)" }}
          >
            {title}
          </p>
        </div>
      )}
    </div>
  );
}

function AutoPaperTexture({ paperType }: { paperType: PaperTypeKey }) {
  const stroke = "rgba(255,255,255,0.16)";
  if (paperType.startsWith("lined")) {
    return (
      <g stroke={stroke} strokeWidth="0.9">
        {[20, 35, 50, 65, 80].map((pct) => (
          <line key={pct} x1="0%" y1={`${pct}%`} x2="100%" y2={`${pct}%`} />
        ))}
      </g>
    );
  }
  if (paperType === "grid" || paperType === "isometric") {
    return (
      <g stroke={stroke} strokeWidth="0.85">
        {[20, 35, 50, 65, 80].map((pct) => (
          <line key={`h-${pct}`} x1="0%" y1={`${pct}%`} x2="100%" y2={`${pct}%`} />
        ))}
        {[20, 40, 60, 80].map((pct) => (
          <line key={`v-${pct}`} x1={`${pct}%`} y1="0%" x2={`${pct}%`} y2="100%" />
        ))}
      </g>
    );
  }
  if (paperType === "dotted") {
    return (
      <g fill="rgba(255,255,255,0.22)">
        {[20, 36, 52, 68, 84].flatMap((y) =>
          [20, 40, 60, 80].map((x) => <circle key={`${x}-${y}`} cx={`${x}%`} cy={`${y}%`} r="1.3" />),
        )}
      </g>
    );
  }
  if (paperType === "cornell") {
    return (
      <g stroke={stroke} strokeWidth="1">
        <line x1="30%" y1="0%" x2="30%" y2="82%" />
        <line x1="0%" y1="82%" x2="100%" y2="82%" />
      </g>
    );
  }
  return null;
}
