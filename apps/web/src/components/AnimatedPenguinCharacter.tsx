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

export function AnimatedPenguinCharacter({
  mood = 'idle',
  size = 52,
  className = '',
  onClick,
}: AnimatedPenguinCharacterProps) {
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
        <circle cx="18" cy="2" r="1.6" fill="#1A1AFF"></circle><circle cx="22" cy="2" r="1.6" fill="#1A1AFF"></circle><circle cx="26" cy="2" r="1.6" fill="#1A1AFF"></circle><circle cx="10" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="14" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="18" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="22" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="26" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="30" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="34" cy="6" r="1.6" fill="#1A1AFF"></circle><circle cx="6" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="10" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="14" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="18" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="22" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="26" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="30" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="34" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="38" cy="10" r="1.6" fill="#1A1AFF"></circle><circle cx="6" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="22" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="34" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="14" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="2" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="6" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="42" cy="18" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="2" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="6" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="42" cy="22" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="2" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="6" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="42" cy="26" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="6" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="22" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="30" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="6" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="22" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="26" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="30" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="34" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="38" cy="34" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="10" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="14" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="22" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="26" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="30" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="34" cy="38" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="18" cy="42" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="22" cy="42" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="26" cy="42" r="1.2" fill="none" stroke="#1A1AFF" strokeWidth="0.9"></circle><circle cx="28.4" cy="22.8" r="7.6" fill="#FBF8F0" stroke="#1A1AFF" strokeWidth="1.6"></circle><circle cx="31.6" cy="22.0" r="3.4" fill="#1A1AFF"></circle>
      </svg>
    </motion.div>
  );
}
