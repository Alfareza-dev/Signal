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
  Save,
  Shield,
  User,
  X,
} from 'lucide-react';
import { UserProfileDto, UserRole } from '@signal/shared';
import {
  extractApiErrorMessage,
  useChangePasswordMutation,
  useUpdateProfileMutation,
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

export function ProfilePage({ user, onProfileUpdated }: ProfilePageProps) {
  const updateProfileMutation = useUpdateProfileMutation();
  const changePasswordMutation = useChangePasswordMutation();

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
      </div>
    </div>
  );
}
