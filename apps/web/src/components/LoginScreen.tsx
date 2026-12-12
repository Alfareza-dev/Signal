'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Info,
  Lock,
  Mail,
} from 'lucide-react';
import { UserProfileDto } from '@signal/shared';
import {
  setRememberedEmail,
  STORAGE_KEY_REMEMBER,
} from '@/lib/apiClient';
import {
  extractApiErrorMessage,
  useLoginMutation,
} from '@/lib/signalRepository';
import { LoginFaceSvg } from './LoginFaceSvg';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface LoginScreenProps {
  onLogin: (user: UserProfileDto, rememberDevice: boolean) => void;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [showForgotInfo, setShowForgotInfo] = useState(false);

  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(
    null
  );
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [target, setTarget] = useState({ x: 660, y: 380 });

  const loginMutation = useLoginMutation();

  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastMoveRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_REMEMBER);
      setRememberDevice(saved !== 'false');
      // Bersihkan sisa email tersimpan agar kolom email selalu kosong di layar login publik
      setRememberedEmail(null);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleRemember = () => {
    const next = !rememberDevice;
    setRememberDevice(next);
    try {
      localStorage.setItem(STORAGE_KEY_REMEMBER, String(next));
    } catch {
      // ignore
    }
  };

  const isPrivacyLookAway = focusedField === 'password' && !showPassword;

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = setInterval(() => {
      if (
        Date.now() - lastMoveRef.current > 2800 &&
        focusedField === null &&
        !isSubmitHovered
      ) {
        setTarget({
          x: 620 + Math.random() * 110,
          y: 340 + Math.random() * 120,
        });
      }
    }, 2400);
    return () => clearInterval(timer);
  }, [focusedField, isSubmitHovered]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (focusedField !== null || isSubmitHovered) return;
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    lastMoveRef.current = Date.now();
    setTarget({
      x: ((e.clientX - rect.left) * 744) / rect.width,
      y: ((e.clientY - rect.top) * 744) / rect.height,
    });
  };

  const look = (cx: number, cy: number, maxOffset: number) => {
    let tx = target.x;
    let ty = target.y;

    if (isPrivacyLookAway) {
      tx = cx - 450;
      ty = cy - 700;
    } else if (isSubmitHovered) {
      tx = 730;
      ty = 470;
    } else if (
      focusedField === 'email' ||
      (focusedField === 'password' && showPassword)
    ) {
      tx = 720;
      ty = 380;
    }

    const dx = tx - cx;
    const dy = ty - cy;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(maxOffset, d * 0.22) / d;
    return { x: cx + dx * k, y: cy + dy * k };
  };

  const leftEye = look(218.4, 420.0, 51.9);
  const rightEye = look(549.6, 429.6, 60.2);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setAuthError('Format email tidak valid.');
      return;
    }
    if (!password) {
      setAuthError('Password wajib diisi.');
      return;
    }
    try {
      const user = await loginMutation.mutateAsync({
        email: trimmedEmail,
        password,
        rememberDevice,
      });
      setRememberedEmail(null);
      onLogin(user, rememberDevice);
    } catch (err) {
      setAuthError(extractApiErrorMessage(err, 'Gagal masuk ke workspace.'));
    }
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      className="min-h-screen w-full flex flex-wrap bg-[#F4EFE2] text-[#121224] select-none"
    >
      {/* Left Panel: Cobalt Blue (#1A1AFF) + Reactive Dot-Matrix Character */}
      <section className="flex-[1_1_640px] min-w-0 bg-[#1A1AFF] text-[#FBF8F0] relative overflow-hidden flex flex-col justify-between min-h-[540px] lg:h-screen">
        <div className="relative z-10 shrink-0">
          <header className="flex items-center justify-between gap-4 flex-wrap px-7 pt-7 sm:px-14 sm:pt-9">
            <span className="disp text-[28px] font-bold tracking-[-0.02em] text-[#FBF8F0]">
              Signal
            </span>
            <span className="inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-full border-[1.2px] border-[#FBF8F0] font-mono text-xs font-medium text-[#FBF8F0] whitespace-nowrap">
              Riset Produk &amp; UXR
            </span>
          </header>

          <h1 className="disp mt-5 mx-7 sm:mx-14 text-[clamp(34px,4.2vw,62px)] leading-[0.96] tracking-[-0.04em] font-bold max-w-[540px] text-[#FBF8F0]">
            Olah suara pengguna jadi prioritas produk.
          </h1>

          <p className="mt-4 mx-7 sm:mx-14 text-[14.5px] sm:text-[15.5px] leading-[1.55] max-w-[470px] text-[#FBF8F0]/85">
            Tarik keluhan dan ulasan dari Play Store, X, TikTok, Instagram,
            Threads, Facebook, hingga jurnal riset, lalu petakan bukti nyata ke
            prioritas rencana produk.
          </p>
        </div>

        {/* Mascot Stage */}
        <div className="relative flex-1 flex items-end justify-center overflow-hidden pt-8 min-h-[260px]">
          <div className="relative w-[min(430px,74%)] xl:w-[min(520px,78%)] -mb-[13%] z-[1]">
            <LoginFaceSvg
              svgRef={svgRef}
              p1x={leftEye.x}
              p1y={leftEye.y}
              p2x={rightEye.x}
              p2y={rightEye.y}
              h1x={leftEye.x - 16.5}
              h1y={leftEye.y - 16.5}
              h2x={rightEye.x - 18.8}
              h2y={rightEye.y - 18.8}
            />
          </div>
        </div>
      </section>

      {/* Right Panel */}
      <section className="flex-[1_1_440px] min-w-0 flex flex-col justify-between items-center px-8 sm:px-10 py-8 relative">
        <div className="h-4 shrink-0" aria-hidden="true" />

        <motion.form
          noValidate
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          onSubmit={handleFormSubmit}
          className="w-full max-w-[400px] flex flex-col gap-5 my-auto"
        >
          <div className="flex flex-col gap-2">
            <h2 className="disp text-[34px] leading-[1.1] font-bold tracking-[-0.02em] text-[#121224]">
              Masuk ke Signal
            </h2>
            <p className="text-[15px] leading-[1.5] text-[#5B5A6E]">
              Lanjutkan project riset, triage temuan, dan penyusunan
              prioritas tim.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label
              htmlFor="em"
              className="font-semibold text-[14px] text-[#121224]"
            >
              Email
            </label>
            <div className="flex items-center gap-2.5 h-12 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 focus-within:border-[#0000FF] focus-within:ring-2 focus-within:ring-[#0000FF]/15 transition-all">
              <Mail className="w-[18px] h-[18px] text-[#5B5A6E] shrink-0" />
              <input
                id="em"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                placeholder="nama@domain.com"
                autoComplete="username"
                className="border-0 outline-0 bg-transparent text-[15px] font-medium leading-[1.3] text-[#121224] placeholder:text-[#5B5A6E] flex-1 min-w-0"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label
              htmlFor="pw"
              className="font-semibold text-[14px] text-[#121224]"
            >
              Password
            </label>
            <div className="flex items-center gap-2.5 h-12 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 focus-within:border-[#0000FF] focus-within:ring-2 focus-within:ring-[#0000FF]/15 transition-all">
              <Lock className="w-[18px] h-[18px] text-[#5B5A6E] shrink-0" />
              <input
                id="pw"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                placeholder="Masukkan password"
                autoComplete="current-password"
                className="border-0 outline-0 bg-transparent text-[15px] font-medium leading-[1.3] text-[#121224] placeholder:text-[#5B5A6E] flex-1 min-w-0"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={
                  showPassword
                    ? 'Sembunyikan password'
                    : 'Tampilkan password'
                }
                className="border-0 bg-transparent p-0 w-8 h-8 grid place-items-center text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-[18px] h-[18px]" />
                ) : (
                  <Eye className="w-[18px] h-[18px]" />
                )}
              </button>
            </div>
          </div>

          {/* Auth Control Row: Ingat perangkat ini & Lupa password? */}
          <div className="flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={handleToggleRemember}
              title={
                rememberDevice
                  ? 'Sesi tetap tersimpan hingga 30 hari di perangkat ini'
                  : 'Sesi hanya berlaku selama sesi browser/tab terbuka'
              }
              className="inline-flex items-center gap-2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer select-none"
            >
              <span
                className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                  rememberDevice
                    ? 'bg-[#1D28F2] border-[#1D28F2] text-white'
                    : 'bg-white/90 border-[#D6D3CD] text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[2.5]" />
              </span>
              <span className="font-medium">
                Ingat perangkat ini (30 hari)
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowForgotInfo((prev) => !prev)}
              aria-expanded={showForgotInfo}
              className="font-medium text-[#5B5A6E] hover:text-[#1D28F2] transition-colors cursor-pointer"
            >
              Lupa password?
            </button>
          </div>

          {showForgotInfo && (
            <div
              role="note"
              className="rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] px-3.5 py-3 text-xs text-[#121224] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#121224]">
                  <Info className="w-3.5 h-3.5 text-[#1D28F2] shrink-0" />
                  Reset Password Internal
                </span>
                <button
                  type="button"
                  onClick={() => setShowForgotInfo(false)}
                  className="text-[11px] font-semibold text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              <p className="leading-relaxed text-[#5B5A6E]">
                Reset password dikelola secara internal oleh{' '}
                <strong className="font-semibold text-[#121224]">
                  Super Admin
                </strong>{' '}
                melalui menu{' '}
                <strong className="font-semibold text-[#121224]">
                  Kelola User
                </strong>
                , karena workspace Signal berjalan mandiri tanpa pengiriman
                email otomatis.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={loginMutation.isPending}
            onMouseEnter={() => setIsSubmitHovered(true)}
            onMouseLeave={() => setIsSubmitHovered(false)}
            className="inline-flex items-center justify-center gap-2 h-[52px] px-4 rounded-xl border-[1.5px] border-[#1A1AFF] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] font-semibold text-[15px] shadow-[3px_3px_0_#121224] cursor-pointer transition-colors disabled:opacity-60"
          >
            <span>
              {loginMutation.isPending
                ? 'Memverifikasi akses...'
                : 'Masuk ke Workspace'}
            </span>
            <ArrowRight className="w-[18px] h-[18px]" />
          </button>

          {authError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}
        </motion.form>

        <p className="text-[11px] text-[#5B5A6E]">
          Signal · Ruang Kerja Riset Produk &amp; UXR Tim
        </p>
      </section>
    </div>
  );
}
