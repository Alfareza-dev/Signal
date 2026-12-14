'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Save,
  Shield,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { UserProfileDto, UserRole } from '@signal/shared';
import {
  extractApiErrorMessage,
  useChangePasswordMutation,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
  useUpdateProfileMutation,
  useUserSessionsQuery,
} from '@/lib/signalRepository';

interface ProfilePageProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    mustChangePassword?: boolean;
    createdAt?: string;
  };
  onProfileUpdated: (updated: UserProfileDto) => void;
}

function formatRelativeActivity(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatSessionLoginDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '-';
  const datePart = dt.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

export function ProfilePage({ user, onProfileUpdated }: ProfilePageProps) {
  const updateProfileMutation = useUpdateProfileMutation();
  const changePasswordMutation = useChangePasswordMutation();
  const sessionsQuery = useUserSessionsQuery(true, user.id);
  const revokeSessionMutation = useRevokeSessionMutation();
  const revokeOtherSessionsMutation = useRevokeOtherSessionsMutation();

  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(
    null
  );
  const [sessionFeedback, setSessionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [displayName, setDisplayName] = useState(user.name);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setDisplayName(user.name);
  }, [user.name]);

  const trimmedName = displayName.trim().replace(/\s+/g, ' ');
  const isProfileDirty = trimmedName !== user.name.trim();
  const isProfileReady =
    isProfileDirty && trimmedName.length >= 2 && trimmedName.length <= 80;

  const isNewPwLengthValid = newPassword.trim().length >= 8;
  const isConfirmPwMatch =
    confirmPassword.length > 0 && confirmPassword === newPassword;
  const isPasswordReady =
    Boolean(currentPassword) && isNewPwLengthValid && isConfirmPwMatch;

  const initials = (trimmedName || user.name || 'UX')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const joinedDate = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

    if (trimmedName.length < 2) {
      setProfileFeedback({
        type: 'error',
        message: 'Username minimal 2 karakter.',
      });
      return;
    }
    if (trimmedName.length > 80) {
      setProfileFeedback({
        type: 'error',
        message: 'Username maksimal 80 karakter.',
      });
      return;
    }

    try {
      const updated = await updateProfileMutation.mutateAsync({
        name: trimmedName,
        email: user.email,
      });
      setDisplayName(updated.name);
      onProfileUpdated(updated);
      setProfileFeedback({
        type: 'success',
        message: 'Profil berhasil diperbarui.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'error',
        message: extractApiErrorMessage(err, 'Gagal memperbarui profil.'),
      });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({
        type: 'error',
        message: 'Password saat ini wajib diisi.',
      });
      return;
    }
    if (!isNewPwLengthValid) {
      setPasswordFeedback({
        type: 'error',
        message: 'Password baru minimal 8 karakter.',
      });
      return;
    }
    if (!isConfirmPwMatch) {
      setPasswordFeedback({
        type: 'error',
        message: 'Konfirmasi password baru tidak sesuai.',
      });
      return;
    }

    try {
      const updated = await changePasswordMutation.mutateAsync({
        currentPassword,
        newPassword,
        confirmPassword,
        email: user.email,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onProfileUpdated(updated);
      setPasswordFeedback({
        type: 'success',
        message: 'Password berhasil diperbarui.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'error',
        message: extractApiErrorMessage(
          err,
          'Gagal memperbarui password. Periksa kembali password saat ini.'
        ),
      });
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6 bg-[#F4EFE2]">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        {/* Header Bar sejajar dengan halaman Kelola User & Pengaturan */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1D28F2]">
              <User className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Akun User</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Profil &amp; Keamanan Akun
            </h1>
            <p className="text-xs text-[#5B5A6E]">
              Kelola username dan perbarui password login akun.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 items-stretch gap-6">
          {/* Kartu 1: Informasi Profil */}
          <form
            onSubmit={handleSaveProfile}
            className="h-full bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 flex flex-col justify-between gap-5"
          >
            <div className="space-y-5">
              <div className="border-b border-[#DFD7C5] pb-3.5">
                <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                  <User className="w-4 h-4 text-[#1D28F2]" aria-hidden="true" />
                  <span>Informasi Profil</span>
                </h2>
                <p className="text-xs text-[#5B5A6E] mt-0.5">
                  Username tampil pada sidebar dan riwayat aktivitas.
                </p>
              </div>

              {/* Kartu Identitas Ringkas */}
              <div className="flex items-center gap-3.5 p-4 rounded-xl bg-[#F4EFE2] border border-[#DFD7C5]">
                <div className="w-12 h-12 rounded-full bg-[#1D28F2]/12 text-[#1D28F2] border border-[#1D28F2]/25 font-mono text-sm font-bold flex items-center justify-center shrink-0">
                  {initials || 'UX'}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[#121224] truncate">
                      {trimmedName || user.name || 'User'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border shrink-0 ${
                        user.role === 'super_admin'
                          ? 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF] font-semibold'
                          : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#D5CCB8]'
                      }`}
                    >
                      <Shield className="w-2.5 h-2.5" aria-hidden="true" />
                      {user.role === 'super_admin' ? 'Super Admin' : 'User'}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-[#5B5A6E] truncate">
                    {user.email}
                  </p>
                </div>
              </div>

              {/* Field Username Tunggal */}
              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-semibold text-[#121224] mb-1.5"
                >
                  Username
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  disabled={updateProfileMutation.isPending}
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    if (profileFeedback) setProfileFeedback(null);
                  }}
                  placeholder="Masukkan username"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs font-medium text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                />
              </div>

              {/* Status Akun & Tanggal Dibuat */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#F4EFE2]/70 border border-[#DFD7C5] text-xs">
                <span className="font-medium text-[#121224]">
                  Status:{' '}
                  {user.mustChangePassword ? 'Perlu Ganti Password' : 'Aktif'}
                </span>
                {joinedDate && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#5B5A6E] font-mono">
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Bergabung {joinedDate}</span>
                  </span>
                )}
              </div>

              {profileFeedback && (
                <div
                  role="status"
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                    profileFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {profileFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{profileFeedback.message}</span>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#DFD7C5] flex items-center justify-end">
              <button
                type="submit"
                disabled={!isProfileReady || updateProfileMutation.isPending}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] disabled:bg-[#EFE9DA] disabled:text-[#7A7687] disabled:border-[#DFD7C5] border border-transparent text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {updateProfileMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Simpan Profil</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Kartu 2: Ganti Password */}
          <form
            onSubmit={handleChangePassword}
            className="h-full bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 flex flex-col justify-between gap-5"
          >
            <div className="space-y-5">
              <div className="border-b border-[#DFD7C5] pb-3.5">
                <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1D28F2]" aria-hidden="true" />
                  <span>Ganti Password</span>
                </h2>
                <p className="text-xs text-[#5B5A6E] mt-0.5">
                  Gunakan minimal 8 karakter yang kuat dan unik.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="current-password"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Password Saat Ini
                  </label>
                  <div className="relative">
                    <input
                      id="current-password"
                      type={showCurrentPw ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      disabled={changePasswordMutation.isPending}
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        if (passwordFeedback) setPasswordFeedback(null);
                      }}
                      placeholder="Masukkan password saat ini"
                      className="w-full h-11 px-3.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label="Tampilkan atau sembunyikan password saat ini"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                    >
                      {showCurrentPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-password"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Password Baru
                  </label>
                  <div className="relative">
                    <input
                      id="new-password"
                      type={showNewPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      disabled={changePasswordMutation.isPending}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (passwordFeedback) setPasswordFeedback(null);
                      }}
                      placeholder="Minimal 8 karakter"
                      className="w-full h-11 px-3.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      aria-label="Tampilkan atau sembunyikan password baru"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                    >
                      {showNewPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {newPassword.length > 0 && (
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${
                        isNewPwLengthValid
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {isNewPwLengthValid ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isNewPwLengthValid
                          ? 'Minimal 8 karakter terpenuhi'
                          : `Minimal 8 karakter (${newPassword.trim().length}/8)`}
                      </span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="confirm-new-password"
                    className="block text-xs font-semibold text-[#121224] mb-1.5"
                  >
                    Konfirmasi Password Baru
                  </label>
                  <div className="relative">
                    <input
                      id="confirm-new-password"
                      type={showConfirmPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      disabled={changePasswordMutation.isPending}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (passwordFeedback) setPasswordFeedback(null);
                      }}
                      placeholder="Ulangi password baru"
                      className="w-full h-11 px-3.5 pr-10 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none disabled:opacity-60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      aria-label="Tampilkan atau sembunyikan konfirmasi password baru"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                    >
                      {showConfirmPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {confirmPassword.length > 0 && (
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${
                        isConfirmPwMatch
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {isConfirmPwMatch ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <X className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isConfirmPwMatch
                          ? 'Konfirmasi password cocok'
                          : 'Konfirmasi password belum cocok'}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {passwordFeedback && (
                <div
                  role="status"
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                    passwordFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {passwordFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{passwordFeedback.message}</span>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#DFD7C5] flex items-center justify-end">
              <button
                type="submit"
                disabled={!isPasswordReady || changePasswordMutation.isPending}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] disabled:bg-[#EFE9DA] disabled:text-[#7A7687] disabled:border-[#DFD7C5] border border-transparent text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {changePasswordMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Memperbarui...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Update Password</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Kartu Full-Width: Perangkat & Sesi Aktif */}
        <section className="bg-[#FCFBF7] rounded-2xl border border-[#DFD7C5] shadow-[0_2px_10px_rgba(18,18,36,0.04)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DFD7C5] pb-3.5">
            <div>
              <h2 className="text-sm font-bold text-[#121224] flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[#1D28F2]" aria-hidden="true" />
                <span>Perangkat &amp; Sesi Aktif</span>
              </h2>
              <p className="text-xs text-[#5B5A6E] mt-0.5">
                Daftar perangkat dan browser yang sedang mengakses akun ini.
              </p>
            </div>

            {(() => {
              const sessions = sessionsQuery.data || [];
              const otherCount = sessions.filter((s) => !s.isCurrent).length;
              return (
                <button
                  type="button"
                  disabled={
                    otherCount === 0 || revokeOtherSessionsMutation.isPending
                  }
                  onClick={async () => {
                    setSessionFeedback(null);
                    try {
                      const res =
                        await revokeOtherSessionsMutation.mutateAsync();
                      setSessionFeedback({
                        type: 'success',
                        message:
                          res.revokedCount > 0
                            ? `${res.revokedCount} perangkat lain berhasil di-logout.`
                            : 'Tidak ada perangkat lain yang aktif.',
                      });
                    } catch (err) {
                      setSessionFeedback({
                        type: 'error',
                        message: extractApiErrorMessage(
                          err,
                          'Gagal memutus sesi perangkat lain.'
                        ),
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#D5CCB8] bg-[#FCFBF7] hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 disabled:pointer-events-none text-xs font-semibold text-[#121224] transition-colors cursor-pointer shrink-0"
                >
                  {revokeOtherSessionsMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Memutus Sesi...</span>
                    </>
                  ) : (
                    <>
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        Logout Perangkat Lain
                        {otherCount > 0 ? ` (${otherCount})` : ''}
                      </span>
                    </>
                  )}
                </button>
              );
            })()}
          </div>

          {sessionFeedback && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs ${
                sessionFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {sessionFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{sessionFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setSessionFeedback(null)}
                aria-label="Tutup pemberitahuan sesi"
                className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {sessionsQuery.isLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#5B5A6E]">
              <Loader2 className="w-4 h-4 animate-spin text-[#1D28F2]" />
              <span>Memuat daftar perangkat...</span>
            </div>
          ) : (sessionsQuery.data || []).length === 0 ? (
            <div className="py-6 text-center text-xs text-[#5B5A6E] rounded-xl bg-[#F4EFE2]/60 border border-[#DFD7C5]">
              Belum ada riwayat sesi perangkat aktif yang tercatat.
            </div>
          ) : (
            <div className="space-y-2.5">
              {(sessionsQuery.data || []).map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F4EFE2]/70 border border-[#E6DEC8] px-4 py-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] flex items-center justify-center shrink-0">
                      {session.deviceType === 'mobile' ? (
                        <Smartphone
                          className="w-4 h-4 text-[#121224]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Monitor
                          className="w-4 h-4 text-[#121224]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#121224]">
                          {session.deviceLabel}
                        </span>
                        {session.isCurrent && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold bg-emerald-50 border-emerald-200 text-emerald-700">
                            Perangkat Ini
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-[#5B5A6E]">
                        <span className="font-mono">
                          IP {session.ipAddress || 'unknown'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Login {formatSessionLoginDate(session.createdAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Aktif {formatRelativeActivity(session.lastActiveAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!session.isCurrent && (
                    <button
                      type="button"
                      disabled={
                        revokingSessionId === session.id ||
                        revokeOtherSessionsMutation.isPending
                      }
                      onClick={async () => {
                        setSessionFeedback(null);
                        setRevokingSessionId(session.id);
                        try {
                          await revokeSessionMutation.mutateAsync(session.id);
                          setSessionFeedback({
                            type: 'success',
                            message: `Sesi ${session.deviceLabel} berhasil di-logout.`,
                          });
                        } catch (err) {
                          setSessionFeedback({
                            type: 'error',
                            message: extractApiErrorMessage(
                              err,
                              'Gagal memutus sesi perangkat.'
                            ),
                          });
                        } finally {
                          setRevokingSessionId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#D5CCB8] bg-[#FCFBF7] hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 text-[11px] font-semibold text-[#121224] transition-colors cursor-pointer shrink-0"
                    >
                      {revokingSessionId === session.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <LogOut className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>Logout</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
