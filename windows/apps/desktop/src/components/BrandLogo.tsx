import React, { useId } from "react";

interface BrandLogoProps {
  size?: number;
  withCard?: boolean;
  className?: string;
}

/** Observatory `d` mark: two crossed diagonal orbital discs (-35° Gold & +35° Sky) around Indigo core. */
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
      aria-label="dCosmos"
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

      <text
        x={50}
        y={61}
        textAnchor="middle"
        fill="#F0F9FF"
        fontSize={withCard ? 35 : 42}
        fontWeight={800}
        fontFamily="Inter, Segoe UI, system-ui, sans-serif"
      >
        d
      </text>

      <circle cx={withCard ? 80 : 84} cy={withCard ? 29 : 25} r={4.4} fill="#FACC15" fillOpacity={0.28} />
      <circle cx={withCard ? 80 : 84} cy={withCard ? 29 : 25} r={2.5} fill="#FACC15" />
      <circle cx={withCard ? 20 : 16} cy={withCard ? 29 : 25} r={4.0} fill="#38BDF8" fillOpacity={0.28} />
      <circle cx={withCard ? 20 : 16} cy={withCard ? 29 : 25} r={2.3} fill="#38BDF8" />
    </svg>
  );
};
