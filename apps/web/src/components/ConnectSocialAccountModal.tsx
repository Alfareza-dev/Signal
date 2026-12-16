'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MonitorPlay,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, DATA_MODE } from '@/lib/apiClient';
import {
  SocialConnectResponseDto,
  SocialPlatformKey,
  SocialScraperAccountDto,
  WorkspaceSettings,
} from '@/types/problemhub';
import { RemoteBrowserLoginPanel } from './RemoteBrowserLoginPanel';

export interface ConnectSocialAccountModalProps {
  isOpen: boolean;
  platform: SocialPlatformKey | null;
  targetAccount?: { id?: string; label?: string } | null;
  onClose: () => void;
  onConnected: (
    platform: SocialPlatformKey,
    cookieMarker: string,
    updatedSettings?: WorkspaceSettings,
    updatedAccounts?: SocialScraperAccountDto[]
  ) => void;
}

const PLATFORM_META: Record<
  SocialPlatformKey,
  {
    name: string;
    domain: string;
    loginUrl: string;
    usernameHint: string;
    cookieKey: string;
    cookiePlaceholder: string;
  }
> = {
  twitter: {
    name: 'X / Twitter',
    domain: 'x.com',
    loginUrl: 'https://x.com/i/flow/login',
    usernameHint: '@username atau alamat email akun X',
    cookieKey: 'auth_token',
    cookiePlaceholder: 'auth_token=0a1b2c3d...; ct0=9f8e7d...',
  },
  instagram: {
    name: 'Instagram',
    domain: 'instagram.com',
    loginUrl: 'https://www.instagram.com/accounts/login/',
    usernameHint: 'Username, nomor HP, atau email Instagram',
    cookieKey: 'sessionid',
    cookiePlaceholder: 'sessionid=123456789%3Aabcdef...',
  },
  tiktok: {
    name: 'TikTok',
    domain: 'tiktok.com',
    loginUrl: 'https://www.tiktok.com/login',
    usernameHint: 'Email atau username TikTok',
    cookieKey: 'sessionid',
    cookiePlaceholder: 'sessionid=89012345abcdef...; sid_tt=...',
  },
  threads: {
    name: 'Threads',
    domain: 'threads.net',
    loginUrl: 'https://www.threads.net/login',
    usernameHint: 'Username atau email akun Instagram/Threads',
    cookieKey: 'sessionid',
    cookiePlaceholder: 'sessionid=123456789%3Aabcdef...',
  },
  facebook: {
    name: 'Facebook',
    domain: 'facebook.com',
    loginUrl: 'https://www.facebook.com/login',
    usernameHint: 'Email atau nomor HP akun Facebook',
    cookieKey: 'c_user dan xs',
    cookiePlaceholder: 'c_user=100012345...; xs=42%3Aabcdef...',
  },
};

export function ConnectSocialAccountModal({
  isOpen,
  platform,
  targetAccount,
  onClose,
  onConnected,
}: ConnectSocialAccountModalProps) {
  const [activeTab, setActiveTab] = useState<
    'extension' | 'remote' | 'auto' | 'manual'
  >('extension');
  const [isRemoteBusy, setIsRemoteBusy] = useState(false);
  const [accountLabel, setAccountLabel] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [manualCookie, setManualCookie] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingSync, setIsCheckingSync] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'info' | 'success';
    message: string;
  } | null>(null);

  const sessionSeqRef = useRef(0);

  useEffect(() => {
    sessionSeqRef.current += 1;
    if (isOpen) {
      setActiveTab('extension');
      const initialLabel = targetAccount?.label?.trim() || '';
      setAccountLabel(
        initialLabel &&
          initialLabel.toLowerCase() !== 'akun utama' &&
          initialLabel.toLowerCase() !== 'akun terhubung'
          ? initialLabel
          : ''
      );
      setUsername('');
      setPassword('');
      setShowPassword(false);
      setVerificationCode('');
      setRequiresVerification(false);
      setManualCookie('');
      setIsSubmitting(false);
      setIsCheckingSync(false);
      setIsRemoteBusy(false);
      setFeedback(null);
    } else {
      setPassword('');
      setIsSubmitting(false);
      setIsCheckingSync(false);
    }
  }, [isOpen, platform]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // A live server-browser session ends only through its cancel button.
      if (e.key === 'Escape' && !isRemoteBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, isRemoteBusy]);

  const meta = platform ? PLATFORM_META[platform] : null;

  const handleAutoConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platform || !meta) return;
    if (!username.trim() || !password) {
      setFeedback({
        type: 'error',
        message: 'Username/email dan password wajib diisi.',
      });
      return;
    }

    if (requiresVerification && !verificationCode.trim()) {
      setFeedback({
        type: 'error',
        message: 'Masukkan kode verifikasi / OTP terlebih dahulu.',
      });
      return;
    }

    const seq = sessionSeqRef.current;
    setIsSubmitting(true);
    setFeedback(null);

    if (DATA_MODE === 'local') {
      setIsSubmitting(false);
      setFeedback({
        type: 'error',
        message:
          'Mode luring aktif. Gunakan tab "Koneksi Manual (Lanjutan)" atau hubungkan aplikasi ke server Signal.',
      });
      return;
    }

    try {
      const res = await apiFetch<SocialConnectResponseDto>(
        '/settings/social-connect',
        {
          method: 'POST',
          body: JSON.stringify({
            platform,
            mode: 'credentials',
            accountId: targetAccount?.id || undefined,
            label: accountLabel.trim() || undefined,
            username: username.trim(),
            password,
            verificationCode: verificationCode.trim() || undefined,
          }),
        }
      );

      if (res.status === 'connected') {
        onConnected(platform, '••••••••', res.settings, res.accounts);
        if (sessionSeqRef.current === seq) {
          setPassword('');
          onClose();
        }
        return;
      }

      if (sessionSeqRef.current !== seq) return;

      if (res.status === 'requires_verification') {
        setRequiresVerification(true);
        setFeedback({
          type: 'info',
          message: res.message,
        });
        return;
      }

      setFeedback({
        type: 'error',
        message: res.message,
      });
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : `Gagal menghubungkan akun ${meta.name}.`,
      });
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsSubmitting(false);
      }
    }
  };

  const handleManualConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platform || !meta) return;
    const cleaned = manualCookie.trim();
    if (!cleaned) {
      setFeedback({
        type: 'error',
        message: `Tempelkan token akses (${meta.cookieKey}) terlebih dahulu.`,
      });
      return;
    }

    if (DATA_MODE === 'local') {
      const formatted = cleaned.includes('=')
        ? cleaned
        : `${meta.cookieKey}=${cleaned}`;
      onConnected(platform, formatted);
      onClose();
      return;
    }

    const seq = sessionSeqRef.current;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const res = await apiFetch<SocialConnectResponseDto>(
        '/settings/social-connect',
        {
          method: 'POST',
          body: JSON.stringify({
            platform,
            mode: 'manual_cookie',
            accountId: targetAccount?.id || undefined,
            label: accountLabel.trim() || undefined,
            manualCookie: cleaned,
          }),
        }
      );

      if (res.status === 'connected') {
        onConnected(platform, '••••••••', res.settings, res.accounts);
        if (sessionSeqRef.current === seq) {
          onClose();
        }
        return;
      }

      if (sessionSeqRef.current !== seq) return;

      setFeedback({
        type: 'error',
        message: res.message,
      });
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan token akses ke server. Periksa koneksi lalu coba lagi.',
      });
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsSubmitting(false);
      }
    }
  };

  const handleCheckExtensionSync = async () => {
    if (!platform || !meta) return;
    if (DATA_MODE === 'local') {
      setFeedback({
        type: 'error',
        message:
          'Mode luring aktif. Jalankan server API Signal untuk menghubungkan sesi dari Ekstensi Chrome.',
      });
      return;
    }

    const seq = sessionSeqRef.current;
    setIsCheckingSync(true);
    setFeedback(null);
    try {
      const [latest, latestAccounts] = await Promise.all([
        apiFetch<WorkspaceSettings>('/settings'),
        apiFetch<SocialScraperAccountDto[]>('/settings/social-accounts').catch(
          () => []
        ),
      ]);
      const matchedTarget = targetAccount?.id
        ? latestAccounts.find((a) => a.id === targetAccount.id)
        : undefined;
      const hasToken = matchedTarget
        ? Boolean(matchedTarget.hasSession && matchedTarget.status === 'active')
        : Boolean(latest.sessionCookies?.[platform]?.trim());
      if (hasToken) {
        onConnected(
          platform,
          '••••••••',
          latest,
          latestAccounts.length > 0 ? latestAccounts : undefined
        );
        if (sessionSeqRef.current === seq) {
          onClose();
        }
        return;
      }
      if (sessionSeqRef.current !== seq) return;
      setFeedback({
        type: 'info',
        message: `Sesi ${meta.name} belum masuk ke server. Login di ${meta.domain}, buka Signal Connector di toolbar Chrome, lalu kirim sesi ke workspace.`,
      });
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memeriksa status sesi ke server Signal.',
      });
    } finally {
      if (sessionSeqRef.current === seq) {
        setIsCheckingSync(false);
      }
    }
  };

  return (
    <AnimatePresence>
      {isOpen && platform && meta && (
        <div
          onClick={() => {
            if (!isRemoteBusy) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121224]/35 backdrop-blur-[2px]"
        >
        <motion.div
          onClick={(e) => e.stopPropagation()}
          initial={{ opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 6 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className={`w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#F4EFE2] border border-[#DFD7C5] shadow-[0_16px_40px_rgba(18,18,36,0.14)] overflow-hidden`}
        >
          {/* Modal Header */}
          <div className="px-6 py-4 bg-[#EFE9DA] border-b border-[#DFD7C5] flex items-center justify-between gap-3">
            <div>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#5B5A6E]">
                Koneksi Akun Media Sosial
              </span>
              <h3 className="disp text-base font-bold text-[#121224] mt-0.5">
                {targetAccount?.id
                  ? `Hubungkan Ulang ${meta.name}`
                  : `Hubungkan ${meta.name}`}
              </h3>
              {targetAccount?.label && (
                <p className="text-[11px] font-medium text-[#5B5A6E] mt-0.5">
                  Akun target: <strong className="text-[#121224]">{targetAccount.label}</strong>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#F4EFE2] flex items-center justify-center text-[#121224] cursor-pointer transition-colors"
              aria-label="Tutup modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Connect mode tabs */}
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#EFE9DA] border border-[#DFD7C5]">
              <button
                type="button"
                disabled={isSubmitting || isCheckingSync || isRemoteBusy}
                onClick={() => {
                  setActiveTab('extension');
                  setFeedback(null);
                }}
                className={`min-h-9 py-2 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:cursor-not-allowed ${
                  activeTab === 'extension'
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#FCFBF7]/80'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>Ekstensi (1-Klik)</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting || isCheckingSync || isRemoteBusy}
                title="Login di Browser Server"
                onClick={() => {
                  setActiveTab('remote');
                  setFeedback(null);
                }}
                className={`min-h-9 py-2 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:cursor-not-allowed ${
                  activeTab === 'remote'
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#FCFBF7]/80'
                }`}
              >
                <MonitorPlay className="w-3.5 h-3.5 shrink-0" />
                <span>Browser Server</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting || isCheckingSync || isRemoteBusy}
                onClick={() => {
                  setActiveTab('auto');
                  setFeedback(null);
                }}
                className={`min-h-9 py-2 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:cursor-not-allowed ${
                  activeTab === 'auto'
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#FCFBF7]/80'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Login Password</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting || isCheckingSync || isRemoteBusy}
                onClick={() => {
                  setActiveTab('manual');
                  setFeedback(null);
                }}
                className={`min-h-9 py-2 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:cursor-not-allowed ${
                  activeTab === 'manual'
                    ? 'bg-[#1D28F2] text-white shadow-xs'
                    : 'text-[#4A4754] hover:text-[#121224] hover:bg-[#FCFBF7]/80'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Token Manual</span>
              </button>
            </div>
          </div>

          {/* Modal Body */}
          <div className="p-6 space-y-4 overflow-y-auto">
            {feedback && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 leading-relaxed ${
                  feedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : feedback.type === 'info'
                    ? 'bg-[#FDF6E7] border-[#E6C685] text-[#5C3B09]'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      feedback.type === 'error'
                        ? 'text-rose-600'
                        : 'text-[#B47814]'
                    }`}
                  />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            {activeTab === 'extension' ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-[#EEF0FF] border border-[#CFD6FF] text-xs text-[#121224] leading-relaxed">
                  <p className="font-bold text-[#1D28F2]">
                    Direkomendasikan untuk TikTok &amp; Instagram
                  </p>
                  <p className="text-[11.5px] text-[#4A4754] mt-1">
                    Masuk langsung di laman resmi <strong>{meta.domain}</strong> lewat Chrome (mendukung QR Code, Google SSO, dan CAPTCHA), lalu kirim sesi via ekstensi tanpa menyimpan password.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] space-y-3 text-xs">
                  <p className="text-[11.5px] text-[#4A4754] leading-relaxed">
                    Pasang <strong>Signal Connector</strong> lewat{' '}
                    <code className="font-mono text-[#121224]">chrome://extensions</code> (Load unpacked folder{' '}
                    <code className="font-mono text-[#121224]">extensions/signal-connector</code>), login di{' '}
                    <strong>{meta.name}</strong>, lalu klik <strong>Kirim Sesi</strong> pada ekstensi.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/signal-connector.zip"
                      download="signal-connector.zip"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE2] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-[11px] font-semibold text-[#121224] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-[#1D28F2]" />
                      <span>Download Ekstensi (.zip)</span>
                    </a>
                    <a
                      href={meta.loginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FCFBF7] hover:bg-[#F4EFE2] border border-[#DFD7C5] text-[11px] font-semibold text-[#1D28F2] transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Laman {meta.name}</span>
                    </a>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer transition-colors"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    onClick={handleCheckExtensionSync}
                    disabled={isCheckingSync}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isCheckingSync ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {isCheckingSync ? 'Memeriksa...' : 'Cek Status Koneksi'}
                    </span>
                  </button>
                </div>
              </div>
            ) : activeTab === 'remote' ? (
              <RemoteBrowserLoginPanel
                platform={platform}
                platformName={meta.name}
                accountId={targetAccount?.id || undefined}
                label={accountLabel.trim() || undefined}
                onBusyChange={setIsRemoteBusy}
                onClose={onClose}
                onConnected={(settings, accounts) => {
                  onConnected(
                    platform,
                    '••••••••',
                    settings,
                    accounts && accounts.length > 0 ? accounts : undefined
                  );
                  onClose();
                }}
              />
            ) : activeTab === 'auto' ? (
              <form onSubmit={handleAutoConnect} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#121224] mb-1.5">
                    Username Akun <span className="font-normal text-[#5B5A6E]">(opsional)</span>
                  </label>
                  <input
                    type="text"
                    disabled={isSubmitting}
                    value={accountLabel}
                    onChange={(e) => setAccountLabel(e.target.value)}
                    placeholder="Username Akun (contoh: @username)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#121224] mb-1.5">
                    Username atau Email
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    disabled={isSubmitting}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={meta.usernameHint}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#121224] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      disabled={isSubmitting}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password akun..."
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                      aria-label="Tampilkan password"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {requiresVerification && (
                  <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] space-y-1.5">
                    <label className="block text-xs font-bold text-[#121224]">
                      Kode Verifikasi / OTP
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isSubmitting}
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      placeholder="Masukkan kode 6 digit / konfirmasi akun..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                    />
                    <p className="text-[11px] text-[#5B5A6E]">
                      Cek SMS, email, atau aplikasi autentikator yang terhubung ke akun {meta.name}.
                    </p>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5] flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <p className="text-[11.5px] text-[#5B5A6E] leading-relaxed">
                    <strong className="text-[#121224]">Catatan Privasi:</strong>{' '}
                    Password hanya dipakai sekali untuk membuat sesi akses terenkripsi dan <strong>tidak pernah disimpan</strong> di sistem.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Menghubungkan ke {meta.name}...</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>
                          {requiresVerification
                            ? 'Verifikasi & Hubungkan'
                            : 'Login & Hubungkan'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleManualConnect} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#121224] mb-1.5">
                    Username Akun <span className="font-normal text-[#5B5A6E]">(opsional)</span>
                  </label>
                  <input
                    type="text"
                    disabled={isSubmitting}
                    value={accountLabel}
                    onChange={(e) => setAccountLabel(e.target.value)}
                    placeholder="Username Akun (contoh: @username)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#121224] mb-1">
                    Token Akses ({meta.cookieKey})
                  </label>
                  <p className="text-[11px] text-[#5B5A6E] mb-2">
                    Salin nilai cookie <code className="font-mono font-semibold text-[#121224]">{meta.cookieKey}</code> dari DevTools browser saat login di {meta.domain}.
                  </p>
                  <textarea
                    rows={3}
                    required
                    disabled={isSubmitting}
                    value={manualCookie}
                    onChange={(e) => setManualCookie(e.target.value)}
                    placeholder={meta.cookiePlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-mono text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-bold text-[#121224] cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-bold cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Menyimpan...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Simpan &amp; Hubungkan</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </motion.div>
      </div>
      )}
    </AnimatePresence>
  );
}
