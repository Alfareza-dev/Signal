'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AdminResetPasswordResponseDto,
  AdminUserItemDto,
  AuthResponseDto,
  ChangePasswordRequestDto,
  CreateAdminUserRequestDto,
  deduplicateFindings,
  ForgotPasswordResponseDto,
  LoginRequestDto,
  MonitoredAccount,
  Project,
  ResetPasswordWithCodeRequestDto,
  ThresholdConfig,
  UpdateProfileRequestDto,
  UserProfileDto,
  UserSessionDto,
  WorkspaceSettings,
} from '@signal/shared';
import {
  DEFAULT_SETTINGS,
  DEFAULT_THRESHOLD_CONFIG,
} from './workspaceDefaults';
import {
  apiFetch,
  DATA_MODE,
  DataMode,
  getAuthToken,
  setAuthToken,
} from './apiClient';

export const STORAGE_KEYS = {
  projects: 'signal_uxr_workspace_v4',
  activeId: 'signal_uxr_active_project_v1',
  auth: 'signal_uxr_auth_v2',
  settings: 'signal_uxr_settings_v1',
  threshold: 'signal_uxr_threshold_v1',
  accounts: 'signal_uxr_accounts_v1',
  localUsers: 'signal_uxr_local_users_v1',
} as const;

export interface WorkspaceBootstrapData {
  projects: Project[];
  activeProjectId: string;
  settings: WorkspaceSettings;
  thresholdConfig: ThresholdConfig;
  monitoredAccounts: MonitoredAccount[];
}

function loadLocalUsers(): AdminUserItemDto[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.localUsers);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AdminUserItemDto[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalUsers(users: AdminUserItemDto[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.localUsers, JSON.stringify(users));
  } catch {
    // Storage unavailable
  }
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message.trim();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as {
      message?: string | string[];
      error?: string;
    };
    if (Array.isArray(parsed.message) && parsed.message.length > 0) {
      return parsed.message[0];
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message;
    }
  } catch {
    // Plain string message
  }
  return raw;
}

export function loadLocalWorkspaceData(): WorkspaceBootstrapData {
  let projects: Project[] = [];
  let activeProjectId = '';
  let settings = DEFAULT_SETTINGS;
  let thresholdConfig = DEFAULT_THRESHOLD_CONFIG;
  let monitoredAccounts: MonitoredAccount[] = [];

  if (typeof window !== 'undefined') {
    try {
      const savedProjects = localStorage.getItem(STORAGE_KEYS.projects);
      const savedActiveId = localStorage.getItem(STORAGE_KEYS.activeId);
      if (savedProjects) {
        const parsed = JSON.parse(savedProjects) as Project[];
        if (Array.isArray(parsed)) {
          projects = parsed.map((p) => ({
            ...p,
            versions: (p.versions || []).map((v) => ({
              ...v,
              findings: deduplicateFindings(v.findings || []),
            })),
          }));
          if (savedActiveId && projects.some((p) => p.id === savedActiveId)) {
            activeProjectId = savedActiveId;
          } else {
            activeProjectId = projects[0]?.id || '';
          }
        }
      }

      const savedSettings = localStorage.getItem(STORAGE_KEYS.settings);
      if (savedSettings) {
        settings = {
          ...DEFAULT_SETTINGS,
          ...(JSON.parse(savedSettings) as Partial<WorkspaceSettings>),
        };
      }

      const savedThreshold = localStorage.getItem(STORAGE_KEYS.threshold);
      if (savedThreshold) {
        thresholdConfig = JSON.parse(savedThreshold) as ThresholdConfig;
      }

      const savedAccounts = localStorage.getItem(STORAGE_KEYS.accounts);
      if (savedAccounts) {
        monitoredAccounts = JSON.parse(savedAccounts) as MonitoredAccount[];
      }
    } catch {
      // Fallback to empty defaults
    }
  }

  return {
    projects,
    activeProjectId,
    settings,
    thresholdConfig,
    monitoredAccounts,
  };
}

export async function fetchWorkspaceBootstrapData(
  mode: DataMode = DATA_MODE
): Promise<WorkspaceBootstrapData> {
  if (mode === 'api') {
    const [projects, settings, thresholdConfig, monitoredAccounts] =
      await Promise.all([
        apiFetch<Project[]>('/projects'),
        apiFetch<WorkspaceSettings>('/settings'),
        apiFetch<ThresholdConfig>('/thresholds'),
        apiFetch<MonitoredAccount[]>('/monitored-accounts'),
      ]);
    return {
      projects,
      activeProjectId: projects[0]?.id || '',
      settings: { ...DEFAULT_SETTINGS, ...settings },
      thresholdConfig,
      monitoredAccounts,
    };
  }

  return loadLocalWorkspaceData();
}

export async function loginWorkspaceSession(
  payload: LoginRequestDto,
  mode: DataMode = DATA_MODE
): Promise<UserProfileDto> {
  const remember = payload.rememberDevice ?? true;
  if (mode === 'api') {
    const res = await apiFetch<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.accessToken, remember);
    return res.user;
  }

  const normalizedEmail = payload.email.trim().toLowerCase();
  if (!normalizedEmail || !payload.password) {
    throw new Error('Email dan password wajib diisi.');
  }
  const localUsers = loadLocalUsers();
  const matched = localUsers.find(
    (u) => u.email.toLowerCase() === normalizedEmail
  );
  if (matched) {
    if (matched.isBanned) {
      throw new Error('Akun ini telah dinonaktifkan oleh Admin.');
    }
    return matched;
  }

  const isFirstUser = localUsers.length === 0;
  const prefix = normalizedEmail.split('@')[0] || 'pengguna';
  const created: AdminUserItemDto = {
    id: `local-usr-${Date.now()}`,
    name: isFirstUser ? 'Super Admin' : prefix,
    email: normalizedEmail,
    role: isFirstUser ? 'super_admin' : 'member',
    mustChangePassword: false,
    isBanned: false,
    createdAt: new Date().toISOString(),
  };
  saveLocalUsers([...localUsers, created]);
  return created;
}

export function useCurrentUserQuery(enabled: boolean) {
  return useQuery({
    queryKey: ['auth-me', DATA_MODE],
    enabled: enabled && DATA_MODE === 'api' && Boolean(getAuthToken()),
    retry: false,
    queryFn: () => apiFetch<UserProfileDto>('/auth/me'),
  });
}

export function useWorkspaceBootstrapQuery(
  enabled: boolean = true,
  userId?: string
) {
  return useQuery({
    queryKey: ['workspace', DATA_MODE, userId || 'anon'],
    enabled:
      enabled && (DATA_MODE === 'local' || Boolean(getAuthToken())),
    queryFn: () => fetchWorkspaceBootstrapData(DATA_MODE),
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: LoginRequestDto) =>
      loginWorkspaceSession(payload, DATA_MODE),
    onSuccess: () => {
      queryClient.clear();
      void queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
  });
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      payload: UpdateProfileRequestDto & { email?: string }
    ): Promise<UserProfileDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<UserProfileDto>('/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ name: payload.name }),
        });
      }

      const cleaned = payload.name.trim().replace(/\s+/g, ' ');
      const users = loadLocalUsers().map((u) =>
        u.email === payload.email ? { ...u, name: cleaned } : u
      );
      saveLocalUsers(users);
      const updated = users.find((u) => u.email === payload.email);
      if (!updated) {
        throw new Error('Sesi pengguna tidak ditemukan.');
      }
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['auth-me', DATA_MODE], updated);
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useChangePasswordMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      payload: ChangePasswordRequestDto & { email?: string }
    ): Promise<UserProfileDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<UserProfileDto>('/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: payload.currentPassword,
            newPassword: payload.newPassword,
            ...(payload.confirmPassword !== undefined
              ? { confirmPassword: payload.confirmPassword }
              : {}),
          }),
        });
      }

      const users = loadLocalUsers().map((u) =>
        u.email === payload.email ? { ...u, mustChangePassword: false } : u
      );
      saveLocalUsers(users);
      const updated = users.find((u) => u.email === payload.email);
      if (!updated) {
        throw new Error('Sesi pengguna tidak ditemukan.');
      }
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useUserSessionsQuery(enabled = true, userId?: string) {
  return useQuery({
    queryKey: ['auth-sessions', DATA_MODE, userId || 'anon'],
    enabled,
    queryFn: async (): Promise<UserSessionDto[]> => {
      if (DATA_MODE === 'api') {
        return apiFetch<UserSessionDto[]>('/auth/sessions');
      }
      const nowIso = new Date().toISOString();
      return [
        {
          id: 'local-current-session',
          deviceLabel: 'Browser Lokal',
          deviceType: 'desktop',
          browser: 'Browser',
          os: 'Lokal',
          ipAddress: '127.0.0.1',
          createdAt: nowIso,
          lastActiveAt: nowIso,
          revokedAt: null,
          isCurrent: true,
        },
      ];
    },
  });
}

export function useRevokeSessionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      sessionId: string
    ): Promise<{ ok: boolean; revokedCount: number }> => {
      if (DATA_MODE === 'api') {
        return apiFetch<{ ok: boolean; revokedCount: number }>(
          `/auth/sessions/${encodeURIComponent(sessionId)}`,
          { method: 'DELETE' }
        );
      }
      return { ok: true, revokedCount: 0 };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    },
  });
}

export function useRevokeOtherSessionsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<{ ok: boolean; revokedCount: number }> => {
      if (DATA_MODE === 'api') {
        return apiFetch<{ ok: boolean; revokedCount: number }>(
          '/auth/sessions/revoke-others',
          { method: 'POST' }
        );
      }
      return { ok: true, revokedCount: 0 };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    },
  });
}

export function useAdminUsersQuery(enabled: boolean, userId?: string) {
  return useQuery({
    queryKey: ['admin-users', DATA_MODE, userId || 'anon'],
    enabled,
    queryFn: async (): Promise<AdminUserItemDto[]> => {
      if (DATA_MODE === 'api') {
        return apiFetch<AdminUserItemDto[]>('/admin/users');
      }
      return loadLocalUsers();
    },
  });
}

export function useCreateAdminUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      payload: CreateAdminUserRequestDto
    ): Promise<AdminUserItemDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<AdminUserItemDto>('/admin/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      const existing = loadLocalUsers();
      const email = payload.email.trim().toLowerCase();
      if (existing.some((u) => u.email.toLowerCase() === email)) {
        throw new Error('Email tersebut sudah terdaftar.');
      }
      const prefix = email.split('@')[0] || 'member';
      const derivedName = prefix
        .split(/[._-]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

      const created: AdminUserItemDto = {
        id: `local-usr-${Date.now()}`,
        email,
        name: payload.name?.trim() || derivedName || 'Anggota Tim',
        role: 'member',
        mustChangePassword: true,
        isBanned: false,
        createdAt: new Date().toISOString(),
      };
      saveLocalUsers([...existing, created]);
      return created;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useDeleteAdminUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      if (DATA_MODE === 'api') {
        return apiFetch<{ deleted: boolean; id: string }>(`/admin/users/${id}`, {
          method: 'DELETE',
        });
      }
      const next = loadLocalUsers().filter((u) => u.id !== id);
      saveLocalUsers(next);
      return { deleted: true, id };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useForgotPasswordMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (email: string): Promise<ForgotPasswordResponseDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<ForgotPasswordResponseDto>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim().toLowerCase() }),
        });
      }

      const normalized = email.trim().toLowerCase();
      const next = loadLocalUsers().map((u) =>
        u.email.toLowerCase() === normalized && u.role !== 'super_admin'
          ? { ...u, passwordResetRequestedAt: new Date().toISOString() }
          : u
      );
      saveLocalUsers(next);
      return {
        ok: true,
        emailSent: false,
        message:
          'Permintaan reset password telah dicatat untuk Super Admin workspace.',
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useResetPasswordWithCodeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      payload: ResetPasswordWithCodeRequestDto
    ): Promise<{ ok: boolean; message: string }> => {
      if (DATA_MODE === 'api') {
        return apiFetch<{ ok: boolean; message: string }>(
          '/auth/reset-password',
          {
            method: 'POST',
            body: JSON.stringify({
              email: payload.email.trim().toLowerCase(),
              code: payload.code.trim(),
              newPassword: payload.newPassword,
            }),
          }
        );
      }

      throw new Error(
        'Verifikasi kode OTP hanya tersedia pada mode server API.'
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useAdminResetPasswordMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: {
      userId: string;
      newTemporaryPassword?: string;
    }): Promise<AdminResetPasswordResponseDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<AdminResetPasswordResponseDto>(
          `/users/${payload.userId}/reset-password`,
          {
            method: 'POST',
            body: JSON.stringify(
              payload.newTemporaryPassword
                ? { newTemporaryPassword: payload.newTemporaryPassword }
                : {}
            ),
          }
        );
      }

      const temporaryPassword =
        payload.newTemporaryPassword?.trim() || 'Sig#Reset99';
      const next = loadLocalUsers().map((u) =>
        u.id === payload.userId
          ? {
              ...u,
              mustChangePassword: true,
              passwordResetRequestedAt: null,
            }
          : u
      );
      saveLocalUsers(next);
      return {
        ...next.find((u) => u.id === payload.userId)!,
        temporaryPassword,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useAdminToggleBanUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: {
      userId: string;
      isBanned: boolean;
    }): Promise<AdminUserItemDto> => {
      if (DATA_MODE === 'api') {
        return apiFetch<AdminUserItemDto>(`/users/${payload.userId}/ban`, {
          method: 'PATCH',
          body: JSON.stringify({ isBanned: payload.isBanned }),
        });
      }

      const next = loadLocalUsers().map((u) =>
        u.id === payload.userId ? { ...u, isBanned: payload.isBanned } : u
      );
      saveLocalUsers(next);
      return next.find((u) => u.id === payload.userId)!;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useSaveSettingsMutation() {
  return useMutation({
    mutationFn: async (next: WorkspaceSettings) => {
      if (DATA_MODE === 'api') {
        return apiFetch<WorkspaceSettings>('/settings', {
          method: 'PATCH',
          body: JSON.stringify(next),
        });
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(next));
      }
      return next;
    },
  });
}

export function useSaveThresholdMutation() {
  return useMutation({
    mutationFn: async (next: ThresholdConfig) => {
      if (DATA_MODE === 'api') {
        return apiFetch<ThresholdConfig>('/thresholds', {
          method: 'PATCH',
          body: JSON.stringify(next),
        });
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.threshold, JSON.stringify(next));
      }
      return next;
    },
  });
}
