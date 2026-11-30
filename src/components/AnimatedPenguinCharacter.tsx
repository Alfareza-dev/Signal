'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';

export type PenguinMood = 'idle' | 'alert' | 'curious' | 'thinking' | 'ready';

interface AnimatedPenguinCharacterProps {
  mood?: PenguinMood;
  size?: number;
  className?: string;
  onClick?: () => void;
}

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

export function AnimatedPenguinCharacter({
  mood = 'idle',
  size = 52,
  className = '',
  onClick,
}: AnimatedPenguinCharacterProps) {
  const [tapCount, setTapCount] = useState(0);

  const cellSize = 11;
  const cols = PENGUIN_GRID[0].length;
  const rows = PENGUIN_GRID.length;
  const width = cols * cellSize;
  const height = rows * cellSize;
  const aspectHeight = Math.round((size * height) / width);

  const primaryColor =
    mood === 'idle'
      ? '#6C7CF5'
      : mood === 'alert'
      ? '#D97706'
      : mood === 'curious'
      ? '#3B49DF'
      : mood === 'ready'
      ? '#059669'
      : '#0000FF';

  return (
    <motion.button
      type="button"
      onClick={() => {
        setTapCount((c) => c + 1);
        onClick?.();
      }}
      title="Klik untuk melihat insight berikutnya"
      animate={{
        y: [0, -2, 0],
        rotate:
          tapCount > 0
            ? [0, -4, 3, 0]
            : mood === 'curious'
            ? -2
            : 0,
      }}
      transition={{
        y: { duration: 3, repeat: Infinity, ease: 'easeInOut' },
        rotate: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
      }}
      whileTap={{ scale: 0.94 }}
      className={`relative inline-flex items-center justify-center shrink-0 cursor-pointer focus:outline-none ${className}`}
      aria-label={`Signal Penguin Analyst (${mood})`}
    >
      <svg
        width={size}
        height={aspectHeight}
        viewBox={`0 0 ${width} ${height}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none overflow-visible"
      >
        {/* Ready mood: subtle Wildflowers-style emerald sparkle lines */}
        {mood === 'ready' && (
          <motion.g
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3 }}
          >
            <path
              d="M145 14 L154 6"
              stroke="#10B981"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M154 26 L166 24"
              stroke="#10B981"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M148 38 L158 44"
              stroke="#10B981"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </motion.g>
        )}

        {/* Alert mood: blinking mini exclamation signal at top-right */}
        {mood === 'alert' && (
          <motion.g
            animate={{ opacity: [1, 0.35, 1] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            <rect
              x="146"
              y="6"
              width="5"
              height="14"
              rx="2.5"
              fill="#E11D48"
            />
            <circle cx="148.5" cy="26" r="2.7" fill="#E11D48" />
          </motion.g>
        )}

        {PENGUIN_GRID.map((row, rIdx) =>
          row.split('').map((cell, cIdx) => {
            if (cell === '.') return null;
            const cx = cIdx * cellSize + cellSize / 2;
            const cy = rIdx * cellSize + cellSize / 2;
            const isOuter = cell === 'F';
            const isEye = rIdx === 2 && (cIdx === 9 || cIdx === 7);

            // Natural Eye Blink (~3.5s) + curious scan
            if (isEye && isOuter) {
              return (
                <motion.circle
                  key={`${rIdx}-${cIdx}`}
                  cx={cx}
                  cy={cy}
                  r={4.1}
                  fill={mood === 'idle' ? '#FFFFFF' : primaryColor}
                  stroke={mood === 'idle' ? primaryColor : 'none'}
                  strokeWidth={mood === 'idle' ? 1.35 : 0}
                  animate={{
                    scaleY: [1, 0.15, 1],
                    x: mood === 'curious' ? [0, 1.5, -1.5, 0] : 0,
                  }}
                  transition={{
                    scaleY: {
                      duration: 0.22,
                      repeat: Infinity,
                      repeatDelay: 3.3,
                      ease: 'easeInOut',
                    },
                    x: {
                      duration: 2.2,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    },
                  }}
                />
              );
            }

            if (mood === 'idle') {
              return (
                <circle
                  key={`${rIdx}-${cIdx}`}
                  cx={cx}
                  cy={cy}
                  r={3.7}
                  fill="#FFFFFF"
                  stroke={primaryColor}
                  strokeWidth={1.35}
                />
              );
            }

            if (mood === 'thinking') {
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

            // alert, curious, ready: filled outer + clean inner contour
            return isOuter ? (
              <circle
                key={`${rIdx}-${cIdx}`}
                cx={cx}
                cy={cy}
                r={4.1}
                fill={primaryColor}
              />
            ) : (
              <circle
                key={`${rIdx}-${cIdx}`}
                cx={cx}
                cy={cy}
                r={3.6}
                fill="#FFFFFF"
                stroke={primaryColor}
                strokeWidth={1.3}
              />
            );
          })
        )}
      </svg>
    </motion.button>
  );
}
