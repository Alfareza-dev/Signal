'use client';

import React from 'react';

export type PenguinMode = 'outline' | 'filled' | 'morphing';

interface DotMatrixPenguinProps {
  mode?: PenguinMode;
  size?: number;
  className?: string;
}

const CAP_DOTS: [number, number][] = [
  [18, 2], [22, 2], [26, 2],
  [10, 6], [14, 6], [18, 6], [22, 6], [26, 6], [30, 6], [34, 6],
  [6, 10], [10, 10], [14, 10], [18, 10], [22, 10], [26, 10], [30, 10], [34, 10], [38, 10],
];

const BODY_OUTLINE_DOTS: [number, number][] = [
  [6, 14], [10, 14], [18, 14], [22, 14], [26, 14], [38, 14],
  [2, 18], [6, 18], [22, 18], [38, 18], [42, 18],
  [2, 22], [6, 22], [22, 22], [38, 22], [42, 22],
  [2, 26], [6, 26], [22, 26], [38, 26], [42, 26],
  [6, 30], [10, 30], [18, 30], [22, 30], [38, 30],
  [6, 34], [10, 34], [14, 34], [18, 34], [22, 34], [26, 34], [30, 34], [34, 34], [38, 34],
  [10, 38], [14, 38], [18, 38], [22, 38], [26, 38], [30, 38], [34, 38],
  [18, 42], [22, 42], [26, 42],
];

export function DotMatrixPenguin({
  mode = 'filled',
  size = 38,
  className = '',
}: DotMatrixPenguinProps) {
  const isOutlineOnly = mode === 'outline';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${mode === 'morphing' ? 'animate-pulse' : ''} ${className}`.trim()}
      aria-hidden="true"
    >
      {CAP_DOTS.map(([cx, cy]) =>
        isOutlineOnly ? (
          <circle
            key={`c-${cx}-${cy}`}
            cx={cx}
            cy={cy}
            r="1.35"
            fill="none"
            stroke="#1A1AFF"
            strokeWidth="1"
          />
        ) : (
          <circle key={`c-${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="#1A1AFF" />
        )
      )}

      {BODY_OUTLINE_DOTS.map(([cx, cy]) => (
        <circle
          key={`b-${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r="1.2"
          fill="none"
          stroke="#1A1AFF"
          strokeWidth="0.9"
        />
      ))}

      {/* Left Eye */}
      <circle
        cx="13.8"
        cy="23.2"
        r="6.0"
        fill="#FBF8F0"
        stroke="#1A1AFF"
        strokeWidth="1.5"
      />
      <circle cx="15.2" cy="23.2" r="2.6" fill="#1A1AFF" />
      <circle cx="14.3" cy="22.3" r="0.8" fill="#FBF8F0" />

      {/* Right Eye */}
      <circle
        cx="30.2"
        cy="23.6"
        r="6.5"
        fill="#FBF8F0"
        stroke="#1A1AFF"
        strokeWidth="1.5"
      />
      <circle cx="31.6" cy="23.6" r="2.85" fill="#1A1AFF" />
      <circle cx="30.7" cy="22.6" r="0.9" fill="#FBF8F0" />
    </svg>
  );
}
