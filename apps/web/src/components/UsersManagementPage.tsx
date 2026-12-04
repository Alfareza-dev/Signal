'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import {
  extractApiErrorMessage,
  useAdminResetPasswordMutation,
  useAdminUsersQuery,
  useCreateAdminUserMutation,
  useDeleteAdminUserMutation,
} from '@/lib/signalRepository';

interface UsersManagementPageProps {
  currentUserId: string;
  onShowToast?: (message: string) => void;
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `Sig#${suffix}9`;
}

export function UsersManagementPage({
  currentUserId,
  onShowToast,
}: UsersManagementPageProps) {
  const [email, setEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // State inline reset password untuk user tertentu
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');

  const usersQuery = useAdminUsersQuery(true);
  const createUserMutation = useCreateAdminUserMutation();
  const deleteUserMutation = useDeleteAdminUserMutation();
  const resetPasswordMutation = useAdminResetPasswordMutation();

  const users = usersQuery.data || [];

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const activeCount = users.filter((u) => !u.mustChangePassword).length;
  const pendingActionCount = users.filter(
    (u) => u.mustChangePassword || Boolean(u.passwordResetRequestedAt)
  ).length;

  const handleGeneratePassword = () => {
    const generated = generateTempPassword();
    setTempPassword(generated);
    setShowPassword(true);
  };

  const handleCopyPassword = async () => {
    if (!tempPassword) return;
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopiedPw(true);
      setTimeout(() => setCopiedPw(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormError('Masukkan alamat email kerja yang valid.');
      return;
    }
    if (tempPassword.trim().length < 8) {
      setFormError('Password sementara minimal 8 karakter.');
      return;
    }

    try {
      const created = await createUserMutation.mutateAsync({
        email: trimmedEmail,
        password: tempPassword.trim(),
        name: customName.trim() || undefined,
      });
      setEmail('');
      setCustomName('');
      setTempPassword('');
      onShowToast?.(
        `Akun ${created.email} berhasil dibuat. Berikan password sementara kepada anggota.`
      );
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Gagal menambahkan user baru.'));
    }
  };

  const handleConfirmResetPassword = async (
    targetId: string,
    targetEmail: string
  ) => {
    if (resetPasswordInput.trim().length < 8) {
      onShowToast?.('Password sementara baru minimal 8 karakter.');
      return;
    }
    try {
      await resetPasswordMutation.mutateAsync({
        userId: targetId,
        newTemporaryPassword: resetPasswordInput.trim(),
      });
      setResettingUserId(null);
      setResetPasswordInput('');
      onShowToast?.(
        `Password sementara baru untuk ${targetEmail} telah disimpan (wajib ganti saat login).`
      );
    } catch (err) {
      onShowToast?.(
        extractApiErrorMessage(err, 'Gagal mereset password anggota.')
      );
    }
  };

  const handleDelete = async (id: string, targetEmail: string) => {
    if (id === currentUserId) return;
    if (
      !window.confirm(
        `Cabut akses akun "${targetEmail}" dari workspace Signal?`
      )
    ) {
      return;
    }
    try {
      await deleteUserMutation.mutateAsync(id);
      onShowToast?.(`Akun ${targetEmail} berhasil dihapus.`);
    } catch (err) {
      onShowToast?.(
        extractApiErrorMessage(err, 'Gagal menghapus akun pengguna.')
      );
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6 bg-[#F4EFE2]">
      <div className="max-w-6xl mx-auto space-y-6 pb-10">
        {/* Header + Statistik Ringkas */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b-[1.5px] border-[#121224]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1A1AFF]">
              <Shield className="w-3.5 h-3.5" />
              <span>Manajemen Akses · Super Admin</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Kelola Anggota Workspace
            </h1>
            <p className="text-xs text-[#5B5A6E] max-w-xl leading-relaxed">
              Buat akun peneliti baru atau terbitkan ulang password sementara bagi
              anggota yang mengajukan reset password dari halaman login.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0">
            <div className="rounded-xl bg-[#FBF8F0] border border-[#121224]/30 px-3.5 py-2">
              <p className="font-mono text-[10px] uppercase text-[#5B5A6E]">
                Total Akun
              </p>
              <p className="disp text-lg font-bold text-[#121224] tabular-nums">
                {users.length}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50/80 border border-emerald-300 px-3.5 py-2">
              <p className="font-mono text-[10px] uppercase text-emerald-800">
                Aktif
              </p>
              <p className="disp text-lg font-bold text-emerald-900 tabular-nums">
                {activeCount}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50/80 border border-amber-300 px-3.5 py-2">
              <p className="font-mono text-[10px] uppercase text-amber-800">
                Perlu Ganti/Reset
              </p>
              <p className="disp text-lg font-bold text-amber-900 tabular-nums">
                {pendingActionCount}
              </p>
            </div>
          </div>
        </div>

        {/* 2-Column Layout: Left (Create User Card) | Right (Member Directory) */}
        <div className="grid grid-cols-1 lg:grid-cols-[350px_1fr] gap-6 items-start">
          {/* LEFT: Form Tambah Anggota */}
          <section className="lg:sticky lg:top-6 bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-[18px] shadow-[4px_4px_0_#121224] p-5 sm:p-6 space-y-4">
            <div className="space-y-1 pb-3 border-b border-[#121224]/15">
              <h2 className="disp text-base font-bold text-[#121224]">
                Buat Akun Anggota
              </h2>
              <p className="text-xs text-[#5B5A6E] leading-relaxed">
                Anggota baru otomatis berstatus{' '}
                <span className="font-semibold text-[#121224]">
                  Wajib Ganti Password
                </span>{' '}
                saat login pertama kali.
              </p>
            </div>

            <form onSubmit={handleAddUser} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="new-user-email"
                  className="block text-xs font-semibold text-[#121224]"
                >
                  Email Kerja <span className="text-rose-600">*</span>
                </label>
                <div className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white border-[1.5px] border-[#121224] focus-within:border-[#1A1AFF]">
                  <Mail className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                  <input
                    id="new-user-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="peneliti@tim.id"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-xs text-[#121224] placeholder:text-[#6E6C80]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="new-user-name"
                  className="block text-xs font-semibold text-[#121224]"
                >
                  Nama Lengkap{' '}
                  <span className="font-normal text-[#5B5A6E]">(opsional)</span>
                </label>
                <div className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white border border-[#121224]/35 focus-within:border-[#1A1AFF]">
                  <User className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                  <input
                    id="new-user-name"
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Otomatis dari email jika dikosongkan"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-xs text-[#121224] placeholder:text-[#6E6C80]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="new-user-pass"
                    className="text-xs font-semibold text-[#121224]"
                  >
                    Password Sementara <span className="text-rose-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleGeneratePassword}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1A1AFF] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Generate Acak</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 h-10 px-3 rounded-xl bg-white border-[1.5px] border-[#121224] focus-within:border-[#1A1AFF]">
                  <Lock className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                  <input
                    id="new-user-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-0 font-mono text-xs text-[#121224] placeholder:font-sans placeholder:text-[#6E6C80]"
                  />
                  {tempPassword && (
                    <button
                      type="button"
                      onClick={handleCopyPassword}
                      title="Salin password sementara"
                      className="p-1 text-[#5B5A6E] hover:text-[#1A1AFF] cursor-pointer"
                    >
                      {copiedPw ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1 text-[#5B5A6E] hover:text-[#121224] cursor-pointer"
                    aria-label="Tampilkan password sementara"
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {formError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={createUserMutation.isPending}
                className="w-full h-10 px-4 rounded-xl border-[1.5px] border-[#121224] bg-[#1A1AFF] hover:bg-[#0F0FD6] text-[#FBF8F0] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-[3px_3px_0_#121224] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {createUserMutation.isPending
                    ? 'Menyimpan Akun...'
                    : 'Tambah Anggota'}
                </span>
              </button>
            </form>
          </section>

          {/* RIGHT: Daftar Anggota */}
          <section className="bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-[18px] shadow-[4px_4px_0_#121224] overflow-hidden">
            <div className="px-5 py-4 border-b-[1.5px] border-[#121224] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#121224]" />
                <h2 className="disp text-base font-bold text-[#121224]">
                  Direktori Akun ({filteredUsers.length})
                </h2>
              </div>

              <div className="relative w-full sm:w-60">
                <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau email..."
                  className="w-full h-8.5 pl-8.5 pr-3 rounded-xl bg-white border border-[#121224]/30 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none focus:border-[#1A1AFF]"
                />
              </div>
            </div>

            <div className="divide-y divide-[#121224]/12">
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUserId;
                const isResettingThis = resettingUserId === u.id;
                const initials = u.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                const dateStr = u.createdAt
                  ? new Date(u.createdAt).toISOString().slice(0, 10)
                  : '';

                return (
                  <div
                    key={u.id}
                    className="px-5 py-4 space-y-3 hover:bg-[#EAE5D6]/35 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full font-mono text-xs font-bold flex items-center justify-center shrink-0 border border-[#121224] ${
                            u.role === 'super_admin'
                              ? 'bg-[#1A1AFF] text-[#FBF8F0]'
                              : 'bg-white text-[#121224]'
                          }`}
                        >
                          {initials || 'US'}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#121224] truncate">
                              {u.name}
                            </span>
                            <span
                              className={`font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                u.role === 'super_admin'
                                  ? 'bg-[#EDEBFF] text-[#1A1AFF] border-[#1A1AFF]/40 font-semibold'
                                  : 'bg-white text-[#5B5A6E] border-[#121224]/25'
                              }`}
                            >
                              {u.role === 'super_admin'
                                ? 'Super Admin'
                                : 'Member'}
                            </span>
                            {isSelf && (
                              <span className="font-mono text-[10px] text-[#5B5A6E]">
                                (Akun Anda)
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-xs text-[#5B5A6E] truncate">
                            {u.email}
                            {dateStr ? ` · terdaftar ${dateStr}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap shrink-0 self-end sm:self-center">
                        {u.passwordResetRequestedAt && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-semibold">
                            <AlertCircle className="w-3 h-3" />
                            <span>Minta Reset Password</span>
                          </span>
                        )}

                        {u.mustChangePassword ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-semibold">
                            <Clock className="w-3 h-3" />
                            <span>Wajib Ganti Password</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktif</span>
                          </span>
                        )}

                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                if (isResettingThis) {
                                  setResettingUserId(null);
                                } else {
                                  setResettingUserId(u.id);
                                  setResetPasswordInput(generateTempPassword());
                                }
                              }}
                              title="Terbitkan password sementara baru"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#EAE5D6] border border-[#121224]/30 text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-[#1A1AFF]" />
                              <span>Reset</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDelete(u.id, u.email)}
                              disabled={deleteUserMutation.isPending}
                              title={`Hapus ${u.email}`}
                              aria-label={`Hapus ${u.email}`}
                              className="p-2 rounded-xl border border-transparent hover:border-rose-300 hover:bg-rose-50 text-[#5B5A6E] hover:text-rose-700 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Panel Inline Reset Password Sementara */}
                    {isResettingThis && (
                      <div className="p-3 rounded-xl bg-white border border-[#1A1AFF]/40 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                          <span className="text-xs font-semibold text-[#121224] shrink-0">
                            Password Sementara Baru:
                          </span>
                          <input
                            type="text"
                            value={resetPasswordInput}
                            onChange={(e) =>
                              setResetPasswordInput(e.target.value)
                            }
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#FBF8F0] border border-[#121224]/35 font-mono text-xs text-[#121224]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setResettingUserId(null)}
                            className="px-3 h-8 rounded-lg text-xs font-medium text-[#5B5A6E] hover:bg-zinc-100 cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={resetPasswordMutation.isPending}
                            onClick={() =>
                              handleConfirmResetPassword(u.id, u.email)
                            }
                            className="px-3.5 h-8 rounded-lg bg-[#1A1AFF] hover:bg-[#0F0FD6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            Simpan Reset
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {!usersQuery.isLoading && filteredUsers.length === 0 && (
                <p className="px-5 py-10 text-center text-xs text-[#5B5A6E]">
                  Tidak ada akun yang cocok dengan pencarian.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
