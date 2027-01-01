import React, { useId } from "react";

interface BrandLogoProps {
  size?: number;
  withCard?: boolean;
  className?: string;
}

/** Drawn as strokes so the letter looks the same on every platform and font. */
const S_GLYPH =
  "M57.4 43.6C56.2 40.4 53.4 39 50 39C45.6 39 42.6 41.2 42.6 44.4C42.6 48 46.2 49.1 50 50C53.8 50.9 57.4 52 57.4 55.6C57.4 58.8 54.4 61 50 61C46.6 61 43.8 59.6 42.6 56.4";

/** Observatory `s` mark: two crossed diagonal orbital discs (-35° Gold & +35° Sky) around Indigo core. */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  withCard = false,
  className,
}) => {
  const uid = useId().replace(/:/g, "");
  const gradId = `dcosmos-core-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="sCosmos"
      style={{ flexShrink: 0, display: "block" }}
    >
      <defs>
        <radialGradient id={gradId} cx="46%" cy="42%" r="58%">
          <stop offset="0%" stopColor="#3730A3" />
          <stop offset="100%" stopColor="#141A29" />
        </radialGradient>
      </defs>

      {withCard && (
        <rect
          x={6}
          y={6}
          width={88}
          height={88}
          rx={22}
          fill="#121726"
          stroke="#6366F1"
          strokeOpacity={0.86}
          strokeWidth={2.2}
        />
      )}

      <g transform="rotate(-35 50 50)">
        <ellipse
          cx={50}
          cy={50}
          rx={withCard ? 38 : 43}
          ry={withCard ? 12.5 : 14}
          stroke="#FACC15"
          strokeWidth={withCard ? 3.8 : 4.5}
        />
      </g>

      <g transform="rotate(35 50 50)">
        <ellipse
          cx={50}
          cy={50}
          rx={withCard ? 38 : 43}
          ry={withCard ? 12.5 : 14}
          stroke="#38BDF8"
          strokeOpacity={0.92}
          strokeWidth={withCard ? 3.8 : 4.5}
        />
      </g>

      <circle
        cx={50}
        cy={50}
        r={withCard ? 22.5 : 27}
        fill={`url(#${gradId})`}
        stroke="#818CF8"
        strokeWidth={withCard ? 4.6 : 5.6}
      />

      <path
        d={S_GLYPH}
        transform={withCard ? undefined : "translate(50 50) scale(1.2) translate(-50 -50)"}
        stroke="#F0F9FF"
        strokeWidth={6.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx={withCard ? 80 : 84} cy={withCard ? 29 : 25} r={4.4} fill="#FACC15" fillOpacity={0.28} />
      <circle cx={withCard ? 80 : 84} cy={withCard ? 29 : 25} r={2.5} fill="#FACC15" />
      <circle cx={withCard ? 20 : 16} cy={withCard ? 29 : 25} r={4.0} fill="#38BDF8" fillOpacity={0.28} />
      <circle cx={withCard ? 20 : 16} cy={withCard ? 29 : 25} r={2.3} fill="#38BDF8" />
    </svg>
  );
};
