'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
} from 'lucide-react';
import { UserProfileDto } from '@signal/shared';
import {
  getRememberedEmail,
  setRememberedEmail,
  STORAGE_KEY_REMEMBER,
} from '@/lib/apiClient';
import {
  extractApiErrorMessage,
  useForgotPasswordMutation,
  useLoginMutation,
  useResetPasswordWithCodeMutation,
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

  // Mode form: 'login' | 'forgot'
  const [viewMode, setViewMode] = useState<'login' | 'forgot'>('login');
  const [forgotStep, setForgotStep] = useState<'request' | 'verify' | 'done'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);

  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(
    null
  );
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [target, setTarget] = useState({ x: 660, y: 380 });

  const loginMutation = useLoginMutation();
  const forgotMutation = useForgotPasswordMutation();
  const resetPasswordMutation = useResetPasswordWithCodeMutation();

  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastMoveRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_REMEMBER);
      const isRemember = saved !== 'false';
      setRememberDevice(isRemember);
      if (isRemember) {
        const lastEmail = getRememberedEmail();
        if (lastEmail) setEmail(lastEmail);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleToggleRemember = () => {
    const next = !rememberDevice;
    setRememberDevice(next);
    try {
      localStorage.setItem(STORAGE_KEY_REMEMBER, String(next));
      if (!next) {
        setRememberedEmail(null);
      }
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
    try {
      const user = await loginMutation.mutateAsync({
        email: trimmedEmail,
        password,
        rememberDevice,
      });
      setRememberedEmail(rememberDevice ? trimmedEmail : null);
      onLogin(user, rememberDevice);
    } catch (err) {
      setAuthError(extractApiErrorMessage(err, 'Gagal masuk ke workspace.'));
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const targetEmail = (forgotEmail || email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(targetEmail)) {
      setAuthError('Format email tidak valid. Masukkan email kerja Anda yang terdaftar.');
      return;
    }
    try {
      const res = await forgotMutation.mutateAsync(targetEmail);
      setForgotEmail(targetEmail);
      setForgotSuccessMsg(res.message);
      setForgotStep('verify');
    } catch (err) {
      setAuthError(
        extractApiErrorMessage(err, 'Gagal mengirim kode verifikasi reset password.')
      );
    }
  };

  const handleResetConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const targetEmail = forgotEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(targetEmail)) {
      setAuthError('Format email tidak valid.');
      return;
    }
    if (!/^\d{6}$/.test(resetCode.trim())) {
      setAuthError('Masukkan kode verifikasi tepat 6 digit angka.');
      return;
    }
    if (newResetPassword.trim().length < 8) {
      setAuthError('Password baru minimal 8 karakter.');
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setAuthError('Konfirmasi password baru tidak cocok.');
      return;
    }
    try {
      const res = await resetPasswordMutation.mutateAsync({
        email: targetEmail,
        code: resetCode.trim(),
        newPassword: newResetPassword.trim(),
      });
      setForgotSuccessMsg(res.message);
      setForgotStep('done');
      setEmail(targetEmail);
      setPassword('');
    } catch (err) {
      setAuthError(
        extractApiErrorMessage(err, 'Gagal memverifikasi kode reset password.')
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
              Riset Produk &amp; UXR
            </span>
          </header>

          <h1 className="disp mt-5 mx-7 sm:mx-14 text-[clamp(34px,4.2vw,62px)] leading-[0.96] tracking-[-0.04em] font-bold max-w-[540px] text-[#FBF8F0]">
            Olah suara pengguna jadi prioritas produk.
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

      {/* Right Panel */}
      <section className="flex-[1_1_440px] min-w-0 flex flex-col justify-between items-center px-8 sm:px-10 py-8 relative">
        <div className="h-4 shrink-0" aria-hidden="true" />

        <AnimatePresence mode="wait">
          {viewMode === 'login' ? (
            <motion.form
              key="login-form"
              noValidate
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleFormSubmit}
              className="w-full max-w-[400px] flex flex-col gap-5 my-auto"
            >
              <div className="flex flex-col gap-2">
                <h2 className="disp text-[34px] leading-[1.1] font-bold tracking-[-0.02em] text-[#121224]">
                  Masuk ke Signal
                </h2>
                <p className="text-[15px] leading-[1.5] text-[#5B5A6E]">
                  Lanjutkan proyek riset, triage temuan, dan penyusunan
                  prioritas tim Anda.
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
                    placeholder="nama@perusahaan.com"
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
                    placeholder="Minimal 8 karakter"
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
                      : 'Sesi hanya berlaku selama tab/browser terbuka (12 jam)'
                  }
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
                  <span className="font-medium">
                    Ingat perangkat ini{' '}
                    <span className="text-[11px] text-[#5B5A6E]">
                      ({rememberDevice ? '30 hari' : 'sesi tab'})
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email);
                    setForgotStep('request');
                    setResetCode('');
                    setNewResetPassword('');
                    setConfirmResetPassword('');
                    setAuthError(null);
                    setForgotSuccessMsg(null);
                    setViewMode('forgot');
                  }}
                  className="font-medium text-[#5B5A6E] hover:text-[#1A1AFF] transition-colors cursor-pointer"
                >
                  Lupa password?
                </button>
              </div>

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
          ) : (
            <motion.form
              key="forgot-form"
              noValidate
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={
                forgotStep === 'request'
                  ? handleForgotSubmit
                  : handleResetConfirmSubmit
              }
              className="w-full max-w-[400px] flex flex-col gap-4 my-auto"
            >
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setForgotStep('request');
                  setViewMode('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B5A6E] hover:text-[#121224] w-fit cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke halaman masuk</span>
              </button>

              <div className="flex flex-col gap-1.5">
                <h2 className="disp text-[28px] leading-[1.1] font-bold tracking-[-0.02em] text-[#121224]">
                  Reset Password
                </h2>
                <p className="text-[13.5px] leading-[1.5] text-[#5B5A6E]">
                  {forgotStep === 'request'
                    ? 'Masukkan email akun Anda. Kami akan mengirim kode verifikasi 6 digit via email (atau meneruskan permintaan ke Super Admin jika SMTP belum aktif).'
                    : forgotStep === 'verify'
                    ? `Masukkan kode verifikasi 6 digit untuk ${forgotEmail} lalu atur password baru.`
                    : 'Password diperbarui. Silakan masuk dengan password baru.'}
                </p>
              </div>

              {forgotStep === 'request' && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="forgot-em"
                      className="font-semibold text-[13.5px] text-[#121224]"
                    >
                      Email Terdaftar
                    </label>
                    <div className="flex items-center gap-2.5 h-12 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 focus-within:border-[#0000FF] focus-within:ring-2 focus-within:ring-[#0000FF]/15 transition-all">
                      <Mail className="w-[18px] h-[18px] text-[#5B5A6E] shrink-0" />
                      <input
                        id="forgot-em"
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        onFocus={() => setFocusedField('email')}
                        onBlur={() => setFocusedField(null)}
                        placeholder="nama@perusahaan.com"
                        className="border-0 outline-0 bg-transparent text-[15px] font-medium leading-[1.3] text-[#121224] placeholder:text-[#5B5A6E] flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={forgotMutation.isPending}
                    className="inline-flex items-center justify-center gap-2 h-[50px] px-4 rounded-xl border-[1.5px] border-[#1A1AFF] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] font-semibold text-[14.5px] shadow-[3px_3px_0_#121224] cursor-pointer transition-colors disabled:opacity-60"
                  >
                    <span>
                      {forgotMutation.isPending
                        ? 'Memproses...'
                        : 'Kirim Kode Verifikasi'}
                    </span>
                    <ArrowRight className="w-[18px] h-[18px]" />
                  </button>
                </>
              )}

              {forgotStep === 'verify' && (
                <>
                  {forgotSuccessMsg && (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>Permintaan Reset Diproses</span>
                      </div>
                      <p className="leading-relaxed">{forgotSuccessMsg}</p>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="reset-code"
                      className="font-semibold text-[13px] text-[#121224]"
                    >
                      Kode Verifikasi (6 Digit)
                    </label>
                    <input
                      id="reset-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) =>
                        setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="123456"
                      className="h-11 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 font-mono text-base tracking-[0.3em] text-center font-bold text-[#121224] focus:outline-none focus:border-[#0000FF]"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="reset-new-pass"
                      className="font-semibold text-[13px] text-[#121224]"
                    >
                      Password Baru (min. 8 karakter)
                    </label>
                    <div className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 focus-within:border-[#0000FF]">
                      <Lock className="w-4 h-4 text-[#5B5A6E] shrink-0" />
                      <input
                        id="reset-new-pass"
                        type="password"
                        value={newResetPassword}
                        onChange={(e) => setNewResetPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="border-0 outline-0 bg-transparent text-sm font-medium text-[#121224] flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="reset-confirm-pass"
                      className="font-semibold text-[13px] text-[#121224]"
                    >
                      Ulangi Password Baru
                    </label>
                    <div className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl border border-[#D6D3CD] bg-white/90 focus-within:border-[#0000FF]">
                      <Lock className="w-4 h-4 text-[#5B5A6E] shrink-0" />
                      <input
                        id="reset-confirm-pass"
                        type="password"
                        value={confirmResetPassword}
                        onChange={(e) => setConfirmResetPassword(e.target.value)}
                        placeholder="Ketik ulang password baru"
                        className="border-0 outline-0 bg-transparent text-sm font-medium text-[#121224] flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setForgotStep('request');
                      }}
                      className="px-3.5 h-11 rounded-xl border border-[#121224]/30 bg-[#FBF8F0] hover:bg-[#EAE5D6] text-xs font-semibold text-[#121224] cursor-pointer shrink-0"
                    >
                      Kirim Ulang
                    </button>
                    <button
                      type="submit"
                      disabled={resetPasswordMutation.isPending}
                      className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border-[1.5px] border-[#1A1AFF] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] font-semibold text-sm shadow-[3px_3px_0_#121224] cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <span>
                        {resetPasswordMutation.isPending
                          ? 'Memverifikasi...'
                          : 'Simpan Password Baru'}
                      </span>
                    </button>
                  </div>
                </>
              )}

              {forgotStep === 'done' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Password Berhasil Diperbarui</span>
                    </div>
                    <p className="leading-relaxed">{forgotSuccessMsg}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setForgotStep('request');
                      setViewMode('login');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border-[1.5px] border-[#1A1AFF] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] font-semibold text-sm shadow-[3px_3px_0_#121224] cursor-pointer transition-colors"
                  >
                    <span>Lanjut Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {authError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {authError}
                </p>
              )}
            </motion.form>
          )}
        </AnimatePresence>

        <p className="text-[11px] text-[#5B5A6E]">
          Signal · Ruang Kerja Riset Produk &amp; UXR Tim
        </p>
      </section>
    </div>
  );
}
