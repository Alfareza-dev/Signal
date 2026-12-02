'use client';

import React from 'react';
import { motion } from 'framer-motion';

export type PenguinMood = 'idle' | 'alert' | 'curious' | 'thinking' | 'ready';

interface AnimatedPenguinCharacterProps {
  mood?: PenguinMood;
  size?: number;
  className?: string;
  onClick?: () => void;
}

const CAP_DOTS: [number, number][] = [
  [18, 2], [22, 2], [26, 2],
  [10, 6], [14, 6], [18, 6], [22, 6], [26, 6], [30, 6], [34, 6],
  [6, 10], [10, 10], [14, 10], [18, 10], [22, 10], [26, 10], [30, 10], [34, 10], [38, 10],
];

const BODY_OUTLINE_DOTS: [number, number][] = [
  // Row y=14 (above eyes)
  [6, 14], [10, 14], [18, 14], [22, 14], [26, 14], [38, 14],
  // Row y=18 (cheeks + nose bridge)
  [2, 18], [6, 18], [22, 18], [38, 18], [42, 18],
  // Row y=22 (cheeks + nose bridge)
  [2, 22], [6, 22], [22, 22], [38, 22], [42, 22],
  // Row y=26 (cheeks + nose bridge)
  [2, 26], [6, 26], [22, 26], [38, 26], [42, 26],
  // Row y=30 (below eyes)
  [6, 30], [10, 30], [18, 30], [22, 30], [38, 30],
  // Row y=34
  [6, 34], [10, 34], [14, 34], [18, 34], [22, 34], [26, 34], [30, 34], [34, 34], [38, 34],
  // Row y=38
  [10, 38], [14, 38], [18, 38], [22, 38], [26, 38], [30, 38], [34, 38],
  // Row y=42
  [18, 42], [22, 42], [26, 42],
];

export function AnimatedPenguinCharacter({
  mood = 'idle',
  size = 52,
  className = '',
  onClick,
}: AnimatedPenguinCharacterProps) {
  // Subtle pupil offset toward the insight text on the right (or upward when thinking)
  const pupilDx = mood === 'thinking' ? 0.6 : mood === 'curious' ? 1.7 : 1.4;
  const pupilDy = mood === 'thinking' ? -1.1 : mood === 'alert' ? -0.3 : 0.1;

  return (
    <motion.div
      onClick={onClick}
      whileHover={onClick ? { scale: 1.06 } : undefined}
      whileTap={onClick ? { scale: 0.94 } : undefined}
      animate={{
        y: mood === 'thinking' ? [0, -2, 0] : 0,
      }}
      transition={{
        duration: 1.4,
        repeat: mood === 'thinking' ? Infinity : 0,
        ease: 'easeInOut',
      }}
      className={`inline-flex items-center justify-center shrink-0 ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`.trim()}
      title="Signal Mascot"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {CAP_DOTS.map(([cx, cy]) => (
          <circle key={`c-${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="#1A1AFF" />
        ))}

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
        <circle
          cx={13.8 + pupilDx}
          cy={23.2 + pupilDy}
          r="2.6"
          fill="#1A1AFF"
        />
        <circle
          cx={13.0 + pupilDx}
          cy={22.3 + pupilDy}
          r="0.8"
          fill="#FBF8F0"
        />

        {/* Right Eye */}
        <circle
          cx="30.2"
          cy="23.6"
          r="6.5"
          fill="#FBF8F0"
          stroke="#1A1AFF"
          strokeWidth="1.5"
        />
        <circle
          cx={30.2 + pupilDx}
          cy={23.6 + pupilDy}
          r="2.85"
          fill="#1A1AFF"
        />
        <circle
          cx={29.3 + pupilDx}
          cy={22.6 + pupilDy}
          r="0.9"
          fill="#FBF8F0"
        />
      </svg>
    </motion.div>
  );
}
