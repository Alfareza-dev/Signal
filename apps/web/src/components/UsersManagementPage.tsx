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
import { Dialog } from '@/components/ui';
import { useNotifications } from '@/components/NotificationProvider';
import {
  extractApiErrorMessage,
  useAdminResetPasswordMutation,
  useAdminUsersQuery,
  useCreateAdminUserMutation,
  useDeleteAdminUserMutation,
} from '@/lib/signalRepository';

interface UsersManagementPageProps {
  currentUserId: string;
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
}: UsersManagementPageProps) {
  const { notify } = useNotifications();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTab, setStatusTab] = useState<'all' | 'pending'>('all');
  const [formError, setFormError] = useState<string | null>(null);

  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    email: string;
  } | null>(null);

  const usersQuery = useAdminUsersQuery(true);
  const createUserMutation = useCreateAdminUserMutation();
  const deleteUserMutation = useDeleteAdminUserMutation();
  const resetPasswordMutation = useAdminResetPasswordMutation();

  const users = usersQuery.data || [];
  const activeCount = users.filter((u) => !u.mustChangePassword).length;
  const pendingActionCount = users.filter(
    (u) => u.mustChangePassword || Boolean(u.passwordResetRequestedAt)
  ).length;

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (
        statusTab === 'pending' &&
        !u.mustChangePassword &&
        !u.passwordResetRequestedAt
      ) {
        return false;
      }
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, statusTab]);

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

  const openCreateModal = () => {
    setFormError(null);
    setEmail('');
    setCustomName('');
    setTempPassword(generateTempPassword());
    setShowPassword(true);
    setIsCreateOpen(true);
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormError('Masukkan email yang valid.');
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
      setIsCreateOpen(false);
      notify({
        type: 'success',
        title: 'Anggota Tim Ditambahkan',
        source: 'Kelola User',
        message: `Akun ${created.email} ditambahkan. Anggota diminta mengganti password saat login pertama.`,
      });
    } catch (err) {
      const errMsg = extractApiErrorMessage(err, 'Gagal menambahkan anggota.');
      setFormError(errMsg);
      notify({
        type: 'error',
        title: 'Gagal Menambahkan Anggota',
        source: 'Kelola User',
        message: errMsg,
      });
    }
  };

  const handleConfirmResetPassword = async (
    targetId: string,
    targetEmail: string
  ) => {
    if (resetPasswordInput.trim().length < 8) {
      notify({
        type: 'warning',
        title: 'Password Terlalu Pendek',
        source: 'Kelola User',
        message: 'Password sementara baru minimal 8 karakter.',
      });
      return;
    }
    try {
      await resetPasswordMutation.mutateAsync({
        userId: targetId,
        newTemporaryPassword: resetPasswordInput.trim(),
      });
      setResettingUserId(null);
      setResetPasswordInput('');
      notify({
        type: 'success',
        title: 'Password Anggota Direset',
        source: 'Kelola User',
        message: `Password sementara untuk ${targetEmail} telah diperbarui.`,
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Gagal Reset Password',
        source: 'Kelola User',
        message: extractApiErrorMessage(
          err,
          'Gagal menyimpan password sementara.'
        ),
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const removedEmail = deleteTarget.email;
      await deleteUserMutation.mutateAsync(deleteTarget.id);
      notify({
        type: 'info',
        title: 'Anggota Tim Dihapus',
        source: 'Kelola User',
        message: `Akses ${removedEmail} telah dihapus.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      notify({
        type: 'error',
        title: 'Gagal Menghapus Anggota',
        source: 'Kelola User',
        message: extractApiErrorMessage(err, 'Gagal menghapus akun pengguna.'),
      });
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6 bg-[#F4EFE2]">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        {/* Header Bar */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DFD7C5]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1D28F2]">
              <Shield className="w-3.5 h-3.5" />
              <span>Akses Tim</span>
            </div>
            <h1 className="disp text-2xl font-bold tracking-tight text-[#121224]">
              Kelola Pengguna
            </h1>
            <p className="text-xs text-[#5B5A6E]">
              Tambah akun anggota tim dan atur ulang akses login workspace.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Anggota</span>
          </button>
        </div>

        {/* Ringkasan Angka */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[#5B5A6E]">Total Akun</p>
              <p className="disp text-2xl font-bold text-[#121224] tabular-nums">
                {users.length}
              </p>
            </div>
            <Users className="w-5 h-5 text-[#5B5A6E]" />
          </div>

          <div className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[#5B5A6E]">Status Aktif</p>
              <p className="disp text-2xl font-bold text-emerald-800 tabular-nums">
                {activeCount}
              </p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
          </div>

          <div className="rounded-xl bg-[#FCFBF7] border border-[#DFD7C5] px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[#5B5A6E]">
                Perlu Reset / Ganti Password
              </p>
              <p className="disp text-2xl font-bold text-amber-800 tabular-nums">
                {pendingActionCount}
              </p>
            </div>
            <Clock className="w-5 h-5 text-amber-700" />
          </div>
        </div>

        {/* Full-Width Directory */}
        <section className="bg-[#FCFBF7] border border-[#DFD7C5] rounded-xl shadow-[0_2px_10px_rgba(18,18,36,0.04)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFD7C5] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusTab('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  statusTab === 'all'
                    ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                    : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
                }`}
              >
                Semua ({users.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab('pending')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  statusTab === 'pending'
                    ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-xs'
                    : 'bg-[#FCFBF7] text-[#4A4754] border-[#DFD7C5] hover:bg-[#F4EFE2] hover:text-[#121224]'
                }`}
              >
                Perlu Tindakan ({pendingActionCount})
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau email..."
                className="w-full h-9 pl-8.5 pr-3 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none transition-all"
              />
            </div>
          </div>

          <div className="divide-y divide-[#DFD7C5]">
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
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full font-mono text-xs font-bold flex items-center justify-center shrink-0 border ${
                          u.role === 'super_admin'
                            ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                            : 'bg-[#FCFBF7] text-[#121224] border-[#D5CCB8]'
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
                                ? 'bg-[#DCDBFF]/60 text-[#1D28F2] border-[#1D28F2]/30 font-semibold'
                                : 'bg-[#FCFBF7] text-[#5B5A6E] border-[#DFD7C5]'
                            }`}
                          >
                            {u.role === 'super_admin' ? 'Super Admin' : 'Anggota'}
                          </span>
                          {isSelf && (
                            <span className="font-mono text-[10px] text-[#5B5A6E]">
                              (Akun Anda)
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-xs text-[#5B5A6E] truncate">
                          {u.email}
                          {dateStr ? ` · bergabung ${dateStr}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0 self-end sm:self-center">
                      {u.passwordResetRequestedAt && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-semibold">
                          <AlertCircle className="w-3 h-3" />
                          <span>Minta Reset</span>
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
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[#1D28F2]" />
                            <span>Reset Password</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ id: u.id, email: u.email })
                            }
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

                  {isResettingThis && (
                    <div className="p-3.5 rounded-xl bg-[#F4EFE2]/70 border border-[#DFD7C5] flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                        <span className="text-xs font-semibold text-[#121224] shrink-0">
                          Password Sementara:
                        </span>
                        <input
                          type="text"
                          value={resetPasswordInput}
                          onChange={(e) => setResetPasswordInput(e.target.value)}
                          className="flex-1 min-w-0 h-8.5 px-3 rounded-lg bg-[#FCFBF7] border border-[#D5CCB8] font-mono text-xs text-[#121224] focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setResettingUserId(null)}
                          className="px-3 h-8.5 rounded-lg border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-medium text-[#121224] cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={resetPasswordMutation.isPending}
                          onClick={() =>
                            handleConfirmResetPassword(u.id, u.email)
                          }
                          className="px-3.5 h-8.5 rounded-lg bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          Simpan
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {usersQuery.isError && (
              <div className="px-5 py-10 text-center space-y-3">
                <p className="text-xs font-semibold text-rose-700">
                  Gagal memuat daftar anggota workspace. Periksa koneksi server lalu coba lagi.
                </p>
                <button
                  type="button"
                  onClick={() => void usersQuery.refetch()}
                  className="px-3.5 py-2 rounded-xl bg-[#FCFBF7] hover:bg-[#EFE9DA] border border-[#DFD7C5] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
                >
                  Muat Ulang
                </button>
              </div>
            )}

            {!usersQuery.isLoading && !usersQuery.isError && filteredUsers.length === 0 && (
              <p className="px-5 py-12 text-center text-xs text-[#5B5A6E]">
                Tidak ada akun yang cocok dengan pencarian Anda.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Modal Tambah Anggota */}
      <Dialog
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        maxWidthClass="max-w-md"
        title="Tambah Anggota Baru"
        subtitle="Anggota baru wajib mengganti password sementara saat login pertama."
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              form="create-user-form"
              disabled={createUserMutation.isPending}
              className="px-4 h-9.5 rounded-xl bg-[#1D28F2] hover:bg-[#1520D6] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {createUserMutation.isPending ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleAddUser} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="new-user-email"
              className="block text-xs font-semibold text-[#121224]"
            >
              Email Kerja <span className="text-rose-600">*</span>
            </label>
            <div className="flex items-center gap-2.5 h-10 px-3.5 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] focus-within:border-[#1D28F2] focus-within:ring-2 focus-within:ring-[#1D28F2]/15 transition-all">
              <Mail className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
              <input
                id="new-user-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@domain.com"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-xs text-[#121224] placeholder:text-[#5B5A6E]"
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
            <div className="flex items-center gap-2.5 h-10 px-3.5 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] focus-within:border-[#1D28F2] focus-within:ring-2 focus-within:ring-[#1D28F2]/15 transition-all">
              <User className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
              <input
                id="new-user-name"
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Nama anggota"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 text-xs text-[#121224] placeholder:text-[#5B5A6E]"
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
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D28F2] hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Acak Baru</span>
              </button>
            </div>

            <div className="flex items-center gap-2 h-10 px-3.5 rounded-xl bg-[#FCFBF7] border border-[#D5CCB8] focus-within:border-[#1D28F2] focus-within:ring-2 focus-within:ring-[#1D28F2]/15 transition-all">
              <Lock className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
              <input
                id="new-user-pass"
                type={showPassword ? 'text' : 'password'}
                required
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="flex-1 min-w-0 bg-transparent border-0 outline-0 font-mono text-xs text-[#121224] placeholder:font-sans placeholder:text-[#5B5A6E]"
              />
              {tempPassword && (
                <button
                  type="button"
                  onClick={handleCopyPassword}
                  title="Salin password"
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
                aria-label="Tampilkan password"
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
        </form>
      </Dialog>

      {/* Modal Konfirmasi Hapus Pengguna */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        maxWidthClass="max-w-sm"
        title="Hapus Akses Pengguna?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-4 h-9 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteUserMutation.isPending}
              onClick={handleConfirmDelete}
              className="px-4 h-9 rounded-xl border-[1.5px] border-rose-800 bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {deleteUserMutation.isPending ? 'Menghapus...' : 'Hapus Akun'}
            </button>
          </>
        }
      >
        <p className="text-xs text-[#5B5A6E] leading-relaxed">
          Apakah Anda yakin ingin mencabut akses{' '}
          <span className="font-mono font-bold text-[#121224]">
            {deleteTarget?.email}
          </span>{' '}
          dari workspace Signal?
        </p>
      </Dialog>
    </div>
  );
}
