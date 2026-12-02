'use client';

import React from 'react';

interface WildflowerAccentsProps {
  variant?: 'meadow' | 'corner';
  className?: string;
}

/**
 * Hand-drawn marker-ink Wildflower line accents (Image 3)
 * rendered along edges/headers without obstructing data readability.
 */
export function WildflowerAccents({
  variant = 'meadow',
  className = '',
}: WildflowerAccentsProps) {
  if (variant === 'corner') {
    return (
      <svg
        viewBox="0 0 180 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`pointer-events-none select-none ${className}`}
        aria-hidden="true"
      >
        <path
          d="M16 64 C18 42, 14 26, 22 14"
          stroke="#FF5A1F"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="22" cy="11" r="4.5" stroke="#FF5A1F" strokeWidth="2" />
        <path
          d="M44 64 C46 46, 52 34, 48 18"
          stroke="#0000FF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M48 18 L41 12 L47 10 L49 3 L53 10 L59 9 L54 15 L57 21 L50 18 Z"
          stroke="#0000FF"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M76 64 C74 48, 80 36, 84 26 C89 38, 86 52, 76 64 Z"
          stroke="#16A34A"
          strokeWidth="2"
        />
        <path
          d="M106 64 C104 46, 110 34, 114 24"
          stroke="#EAB308"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="114" cy="20" r="5" stroke="#EAB308" strokeWidth="2" />
        <path
          d="M142 64 C140 50, 146 40, 150 32"
          stroke="#EC6FA8"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="150" cy="28" r="4.5" stroke="#EC6FA8" strokeWidth="2" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 1200 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMax meet"
      className={`pointer-events-none select-none ${className}`}
      aria-hidden="true"
    >
      {/* Left Orange Tulip */}
      <path
        d="M48 130 C52 95, 44 65, 58 38"
        stroke="#FF5A1F"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M58 38 C46 28, 46 14, 56 10 C62 18, 62 28, 58 38 C66 28, 70 18, 68 10 C76 16, 74 30, 58 38 Z"
        stroke="#FF5A1F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Left Cobalt Lily */}
      <path
        d="M128 130 C134 95, 122 70, 134 40"
        stroke="#0000FF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M134 40 C116 34, 112 22, 122 16 C128 22, 132 32, 134 40 Z"
        stroke="#0000FF"
        strokeWidth="2.2"
      />
      <path
        d="M134 40 C146 30, 160 30, 164 38 C154 44, 142 42, 134 40 Z"
        stroke="#0000FF"
        strokeWidth="2.2"
      />
      {/* Green Leaves */}
      <path
        d="M210 130 C205 100, 215 76, 228 56 C238 78, 232 104, 210 130 Z"
        stroke="#16A34A"
        strokeWidth="2.2"
      />
      {/* Yellow Daisy */}
      <path
        d="M298 130 C304 98, 294 74, 308 46"
        stroke="#EAB308"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="308" cy="36" r="11" stroke="#EAB308" strokeWidth="2.2" strokeDasharray="4 3" />
      {/* Pink Wildflower */}
      <path
        d="M386 130 C382 106, 392 90, 398 72"
        stroke="#EC6FA8"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="398" cy="66" r="7" stroke="#EC6FA8" strokeWidth="2.1" />
      {/* Center Meadow */}
      <path
        d="M520 130 C524 106, 518 92, 528 76"
        stroke="#16A34A"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="528" cy="70" r="6" stroke="#E62E2D" strokeWidth="2" />
      <path
        d="M675 130 C670 104, 682 90, 676 70"
        stroke="#0000FF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="676" cy="62" r="8" stroke="#0000FF" strokeWidth="2" />
      {/* Right Cobalt Starflower */}
      <path
        d="M915 130 C910 94, 926 64, 938 34"
        stroke="#0000FF"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M938 34 L924 24 L936 20 L942 8 L950 20 L964 18 L954 28 L960 40 L946 34 L936 44 Z"
        stroke="#0000FF"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      {/* Right Orange & Green */}
      <path
        d="M1028 130 C1034 94, 1022 68, 1038 42"
        stroke="#FF5A1F"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="1038" cy="34" r="8" stroke="#FF5A1F" strokeWidth="2.2" />
      <path
        d="M1120 130 C1114 98, 1126 72, 1138 48 C1148 72, 1142 102, 1120 130 Z"
        stroke="#16A34A"
        strokeWidth="2.2"
      />
      <path
        d="M1160 130 C1156 108, 1166 92, 1172 80"
        stroke="#EC6FA8"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="1172" cy="74" r="6" stroke="#EC6FA8" strokeWidth="2.1" />
    </svg>
  );
}
