'use client';

import React from 'react';
import { motion } from 'framer-motion';

export type PenguinMode = 'outline' | 'filled' | 'morphing';

interface DotMatrixPenguinProps {
  mode?: PenguinMode;
  size?: number;
  className?: string;
}

/**
 * Precision Dot-Matrix Penguin Mascot (Image 1 Concept No. 3 & No. 41):
 * - outline (Style 41): Hollow #0000FF rings (Empty State, Raw / Idle, Strict 0% AI)
 * - filled (Style 3): Solid #0000FF circles (Active, Completed, AI Synthesis)
 * - morphing: Wave-like framer-motion transition from 41 -> 3 during processing
 */
const PENGUIN_GRID: string[] = [
  '......FFFF......',
  '....FFFFFFFF....',
  '...FFFFF.FFFF...',
  '...FFFFFFFFFFFF.',
  '...FFFFFFFFF....',
  '...FFFFFFF......',
  '..FFFFOOOFF.....',
  '..FFFOOOOFF.....',
  '.FFFFOOOOOFF....',
  '.FFFFOOOOOOF....',
  '.FFFFOOOOOOF....',
  '.FFFFOOOOOOF....',
  '.FFFFOOOOOOF....',
  '..FFFOOOOOFF....',
  '..FFFOOOOOFF....',
  '...FFOOOOFF.....',
  '...FFOOOOFF.....',
  '....FFFFFF......',
  '...FFF..FFF.....',
  '..FFFF..FFFF....',
];

export function DotMatrixPenguin({
  mode = 'filled',
  size = 180,
  className = '',
}: DotMatrixPenguinProps) {
  const cellSize = 11;
  const cols = PENGUIN_GRID[0].length;
  const rows = PENGUIN_GRID.length;
  const width = cols * cellSize;
  const height = rows * cellSize;
  const aspectHeight = Math.round((size * height) / width);

  return (
    <svg
      width={size}
      height={aspectHeight}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none shrink-0 ${className}`}
      aria-label="Signal Dot-Matrix Penguin"
    >
      {PENGUIN_GRID.map((row, rIdx) =>
        row.split('').map((cell, cIdx) => {
          if (cell === '.') return null;
          const cx = cIdx * cellSize + cellSize / 2;
          const cy = rIdx * cellSize + cellSize / 2;
          const isOuter = cell === 'F';

          if (mode === 'outline') {
            return (
              <circle
                key={`${rIdx}-${cIdx}`}
                cx={cx}
                cy={cy}
                r={3.7}
                fill="#FFFFFF"
                stroke="#0000FF"
                strokeWidth={1.35}
              />
            );
          }

          if (mode === 'morphing') {
            const delay = (rIdx * 0.04 + cIdx * 0.02) % 0.9;
            return (
              <motion.circle
                key={`${rIdx}-${cIdx}`}
                cx={cx}
                cy={cy}
                r={3.9}
                stroke="#0000FF"
                strokeWidth={1.35}
                animate={{
                  fill: ['#FFFFFF', '#0000FF', '#FFFFFF'],
                  scale: [0.92, 1.08, 0.92],
                }}
                transition={{
                  duration: 1.4,
                  repeat: Infinity,
                  delay,
                  ease: 'easeInOut',
                }}
              />
            );
          }

          // mode === 'filled': Style 3 outer + Style 41 inner contour
          return isOuter ? (
            <circle
              key={`${rIdx}-${cIdx}`}
              cx={cx}
              cy={cy}
              r={4.1}
              fill="#0000FF"
            />
          ) : (
            <circle
              key={`${rIdx}-${cIdx}`}
              cx={cx}
              cy={cy}
              r={3.6}
              fill="#FFFFFF"
              stroke="#0000FF"
              strokeWidth={1.35}
            />
          );
        })
      )}
    </svg>
  );
}
