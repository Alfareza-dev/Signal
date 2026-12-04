'use client';

import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, LogOut } from 'lucide-react';
import { UserProfileDto } from '@signal/shared';
import {
  extractApiErrorMessage,
  useChangePasswordMutation,
} from '@/lib/signalRepository';

interface ForceChangePasswordModalProps {
  userEmail: string;
  userName: string;
  onPasswordChanged: (updatedUser: UserProfileDto) => void;
  onLogout: () => void;
}

export function ForceChangePasswordModal({
  userEmail,
  userName,
  onPasswordChanged,
  onLogout,
}: ForceChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const changePasswordMutation = useChangePasswordMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!currentPassword.trim()) {
      setErrorMsg('Masukkan password sementara yang diberikan admin.');
      return;
    }
    if (newPassword.trim().length < 8) {
      setErrorMsg('Password baru wajib minimal 8 karakter.');
      return;
    }
    if (newPassword.trim() === currentPassword.trim()) {
      setErrorMsg('Password baru tidak boleh sama dengan password sementara.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Konfirmasi password baru belum cocok.');
      return;
    }

    try {
      const updated = await changePasswordMutation.mutateAsync({
        currentPassword,
        newPassword: newPassword.trim(),
        email: userEmail,
      });
      onPasswordChanged(updated);
    } catch (err) {
      setErrorMsg(
        extractApiErrorMessage(err, 'Gagal memperbarui password akun.')
      );
    }
  };

  return (
    <div className="min-h-screen w-screen bg-[#F4EFE2] text-[#121224] flex items-center justify-center p-6 select-none">
      <div className="w-full max-w-[460px] bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-[20px] shadow-[5px_5px_0_#121224] p-7 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EDEBFF] border border-[#1A1AFF]/30 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
              <KeyRound className="w-3 h-3" />
              Keamanan Akun Baru
            </span>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224] pt-1">
              Perbarui Password Anda
            </h1>
            <p className="text-xs text-[#5B5A6E] leading-relaxed">
              Halo <span className="font-semibold text-[#121224]">{userName}</span> (
              <span className="font-mono">{userEmail}</span>). Untuk membuka akses
              workspace Signal, ganti password sementara Anda terlebih dahulu.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Password Sementara */}
          <div className="space-y-1.5">
            <label
              htmlFor="curr-pw"
              className="block text-xs font-semibold text-[#121224]"
            >
              Password Sementara
            </label>
            <div className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl bg-white border-[1.5px] border-[#121224] focus-within:border-[#1A1AFF] focus-within:ring-2 focus-within:ring-[#1A1AFF]/15 transition-all">
              <Lock className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <input
                id="curr-pw"
                type={showCurrent ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Password sementara dari Super Admin"
                autoComplete="current-password"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-sm text-[#121224] placeholder:text-[#6E6C80]"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="text-[#5B5A6E] hover:text-[#121224] cursor-pointer p-1"
                aria-label="Tampilkan password sementara"
              >
                {showCurrent ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Password Baru */}
          <div className="space-y-1.5">
            <label
              htmlFor="new-pw"
              className="block text-xs font-semibold text-[#121224]"
            >
              Password Baru
            </label>
            <div className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl bg-white border-[1.5px] border-[#121224] focus-within:border-[#1A1AFF] focus-within:ring-2 focus-within:ring-[#1A1AFF]/15 transition-all">
              <Lock className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <input
                id="new-pw"
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter, berbeda dari sebelumnya"
                autoComplete="new-password"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-sm text-[#121224] placeholder:text-[#6E6C80]"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="text-[#5B5A6E] hover:text-[#121224] cursor-pointer p-1"
                aria-label="Tampilkan password baru"
              >
                {showNew ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Konfirmasi Password Baru */}
          <div className="space-y-1.5">
            <label
              htmlFor="conf-pw"
              className="block text-xs font-semibold text-[#121224]"
            >
              Konfirmasi Password Baru
            </label>
            <div className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl bg-white border-[1.5px] border-[#121224] focus-within:border-[#1A1AFF] focus-within:ring-2 focus-within:ring-[#1A1AFF]/15 transition-all">
              <Lock className="w-4 h-4 text-[#5B5A6E] shrink-0" />
              <input
                id="conf-pw"
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ketik ulang password baru"
                autoComplete="new-password"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-sm text-[#121224] placeholder:text-[#6E6C80]"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                className="text-[#5B5A6E] hover:text-[#121224] cursor-pointer p-1"
                aria-label="Tampilkan konfirmasi password"
              >
                {showConfirm ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {errorMsg}
            </p>
          )}

          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 h-11 rounded-xl border-[1.5px] border-[#121224] bg-white hover:bg-[#EAE5D6] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>

            <button
              type="submit"
              disabled={changePasswordMutation.isPending}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl border-[1.5px] border-[#121224] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] text-xs font-semibold shadow-[3px_3px_0_#121224] transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>
                {changePasswordMutation.isPending
                  ? 'Menyimpan...'
                  : 'Simpan & Buka Workspace'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
