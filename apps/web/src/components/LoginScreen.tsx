'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { LoginFaceSvg } from './LoginFaceSvg';
import { useLoginMutation } from '@/lib/signalRepository';

interface LoginScreenProps {
  onLogin: (name: string, email: string) => void;
}

const STORAGE_KEY_REMEMBER = 'signal_uxr_remember_device_v1';

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [email, setEmail] = useState('researcher@signal.local');
  const [password, setPassword] = useState('signal-demo-2026');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [forgotNotice, setForgotNotice] = useState(false);

  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(
    null
  );
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [target, setTarget] = useState({ x: 660, y: 380 });
  const loginMutation = useLoginMutation();

  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastMoveRef = useRef<number>(0);
  const forgotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_REMEMBER);
      if (saved === 'false') setRememberDevice(false);
    } catch {
      // ignore
    }
    return () => {
      if (forgotTimerRef.current) clearTimeout(forgotTimerRef.current);
    };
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

  const handleForgotPassword = () => {
    setForgotNotice(true);
    if (forgotTimerRef.current) clearTimeout(forgotTimerRef.current);
    forgotTimerRef.current = setTimeout(() => {
      setForgotNotice(false);
    }, 5000);
  };

  const isPrivacyLookAway = focusedField === 'password' && !showPassword;

  // Gentle idle gaze toward the right form when user hasn't moved mouse recently
  useEffect(() => {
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
      // Look up and left away from the form to protect password privacy
      tx = cx - 450;
      ty = cy - 700;
    } else if (isSubmitHovered) {
      // Look enthusiastically toward the Masuk button
      tx = 730;
      ty = 470;
    } else if (focusedField === 'email' || (focusedField === 'password' && showPassword)) {
      // Look toward the form inputs on the right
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
    try {
      const user = await loginMutation.mutateAsync({
        email: email.trim() || 'researcher@signal.local',
        password,
      });
      onLogin(user.name, user.email);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Gagal masuk ke workspace.'
      );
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
              Riset Produk & UXR
            </span>
          </header>

          <h1 className="disp mt-5 mx-7 sm:mx-14 text-[clamp(34px,4.2vw,62px)] leading-[0.96] tracking-[-0.04em] font-bold max-w-[540px] text-[#FBF8F0]">
            Saring suara pengguna jadi prioritas produk.
          </h1>

          <p className="mt-4 mx-7 sm:mx-14 text-[14.5px] sm:text-[15.5px] leading-[1.55] max-w-[470px] text-[#FBF8F0]/85">
            Tarik keluhan dan ulasan dari Play Store, X, TikTok, Instagram,
            Threads, hingga jurnal riset, lalu petakan bukti nyata ke keputusan
            MoSCoW.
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

      {/* Right Panel: Opsi A (Pure Minimalist) */}
      <section className="flex-[1_1_440px] min-w-0 flex flex-col justify-between items-center px-8 sm:px-10 py-8 relative">
        <div className="h-4 shrink-0" aria-hidden="true" />

        <form
          onSubmit={handleFormSubmit}
          className="w-full max-w-[400px] flex flex-col gap-5 my-auto"
        >
          <div className="flex flex-col gap-2">
            <h2 className="disp text-[34px] leading-[1.1] font-bold tracking-[-0.02em] text-[#121224]">
              Masuk ke Signal
            </h2>
            <p className="text-[15px] leading-[1.5] text-[#5B5A6E]">
              Lanjutkan proyek riset, triage temuan, dan penyusunan prioritas
              tim Anda.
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
                placeholder="researcher@signal.local"
                autoComplete="username"
                className="border-0 outline-0 bg-transparent text-[15px] font-medium leading-[1.3] text-[#121224] placeholder:text-[#6E6C80] flex-1 min-w-0"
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
                placeholder="Minimal 8 karakter"
                autoComplete="current-password"
                className="border-0 outline-0 bg-transparent text-[15px] font-medium leading-[1.3] text-[#121224] placeholder:text-[#6E6C80] flex-1 min-w-0"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={
                  showPassword ? 'Sembunyikan password' : 'Tampilkan password'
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
              className="inline-flex items-center gap-2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer select-none"
            >
              <span
                className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                  rememberDevice
                    ? 'bg-[#1A1AFF] border-[#1A1AFF] text-white'
                    : 'bg-white/90 border-[#D6D3CD] text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[2.5]" />
              </span>
              <span className="font-medium">Ingat perangkat ini</span>
            </button>

            <button
              type="button"
              onClick={handleForgotPassword}
              className="font-medium text-[#5B5A6E] hover:text-[#1A1AFF] transition-colors cursor-pointer"
            >
              Lupa password?
            </button>
          </div>

          <AnimatePresence>
            {forgotNotice && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="rounded-xl border border-[#D6D3CD] bg-white/90 px-3.5 py-2.5 text-xs text-[#5B5A6E] leading-relaxed"
              >
                Hubungi admin workspace tim Anda untuk mereset password atau
                memperbarui akses akun.
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="submit"
            disabled={loginMutation.isPending}
            onMouseEnter={() => setIsSubmitHovered(true)}
            onMouseLeave={() => setIsSubmitHovered(false)}
            className="inline-flex items-center justify-center gap-2 h-[52px] px-4 rounded-xl border-[1.5px] border-[#1A1AFF] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] font-semibold text-[15px] shadow-[3px_3px_0_#121224] cursor-pointer transition-colors disabled:opacity-60"
          >
            <span>
              {loginMutation.isPending ? 'Memverifikasi akses...' : 'Masuk ke Workspace'}
            </span>
            <ArrowRight className="w-[18px] h-[18px]" />
          </button>

          {authError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}
        </form>

        <p className="text-[11px] text-zinc-400">
          Signal · Ruang Kerja Riset Produk & UXR Tim
        </p>
      </section>
    </div>
  );
}
