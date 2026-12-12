'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FolderKanban,
  LogOut,
  Plus,
  Search,
  Settings,
  Sliders,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { UserRole } from '@signal/shared';
import { Project } from '@/types/problemhub';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { Dialog } from '@/components/ui';

export type AdminView = 'threshold' | 'accounts' | 'settings' | 'users' | 'profile' | null;

interface SidebarProps {
  projects: Project[];
  activeProjectId: string;
  activeAdminView: AdminView;
  isCreatingProject?: boolean;
  sidebarSearch: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  isSyncing?: boolean;
  isDesktopCollapsed?: boolean;
  isMobileOpen?: boolean;
  onToggleCollapse?: () => void;
  onCloseMobile?: () => void;
  onSidebarSearchChange: (val: string) => void;
  onSelectProject: (id: string) => void;
  onSelectAdminView: (view: AdminView) => void;
  onOpenNewProjectModal: () => void;
  onDeleteProject: (id: string) => void;
  onLogout: () => void;
}

export function Sidebar({
  projects,
  activeProjectId,
  activeAdminView,
  isCreatingProject = false,
  sidebarSearch,
  userName,
  userEmail,
  userRole,
  isSyncing = false,
  isDesktopCollapsed = false,
  isMobileOpen = false,
  onToggleCollapse,
  onCloseMobile,
  onSidebarSearchChange,
  onSelectProject,
  onSelectAdminView,
  onOpenNewProjectModal,
  onDeleteProject,
  onLogout,
}: SidebarProps) {
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    findingsCount: number;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const shouldFocusSearchRef = useRef(false);

  useEffect(() => {
    if (!isDesktopCollapsed && shouldFocusSearchRef.current) {
      shouldFocusSearchRef.current = false;
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [isDesktopCollapsed]);

  useEffect(() => {
    if (!isMobileOpen || !onCloseMobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen, onCloseMobile]);

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(sidebarSearch.toLowerCase().trim())
  );

  const initials = userName
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const configNavItems: Array<{
    id: Exclude<AdminView, null>;
    label: string;
    Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }> = [
    { id: 'threshold', label: 'Aturan & Bobot Penilaian', Icon: Sliders },
    { id: 'accounts', label: 'Deteksi Mention', Icon: UserCheck },
    { id: 'settings', label: 'Pengaturan', Icon: Settings },
    ...(userRole === 'super_admin'
      ? [{ id: 'users' as const, label: 'Kelola User', Icon: Users }]
      : []),
  ];

  const getProjectFindingsCount = (project: Project) => {
    const activeVersion =
      project.versions.find((v) => v.id === project.activeVersionId) ||
      project.versions[0];
    return activeVersion?.findings.length ?? 0;
  };

  const expandedBody = (
    <>
      <div className="px-3.5 py-3.5 border-b border-[#DFD7C5] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onSelectAdminView(null);
            onCloseMobile?.();
          }}
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl flex items-center gap-2.5 hover:bg-[#EAE5D6] transition-colors cursor-pointer text-left"
        >
          <DotMatrixPenguin
            mode={isSyncing ? 'morphing' : 'filled'}
            size={24}
            className="shrink-0"
          />
          <div className="flex flex-col min-w-0">
            <span className="disp text-base font-bold tracking-[-0.02em] text-[#121224] leading-tight truncate">
              Signal
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5B5A6E] leading-tight truncate">
              v2.1 · Workspace
            </span>
          </div>
        </button>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu navigasi"
            className="md:hidden p-2 rounded-xl text-[#5B5A6E] hover:text-[#121224] hover:bg-[#EAE5D6] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="px-3.5 py-3 border-b border-[#DFD7C5]">
        <label htmlFor="sidebar-project-search" className="sr-only">
          Cari project
        </label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            ref={searchInputRef}
            id="sidebar-project-search"
            type="text"
            value={sidebarSearch}
            onChange={(e) => onSidebarSearchChange(e.target.value)}
            placeholder="Cari project..."
            className="w-full bg-[#FCFBF7] border border-[#D5CCB8] rounded-xl pl-8.5 pr-2.5 py-2 text-xs text-[#121224] placeholder:text-[#5B5A6E] focus:outline-none focus:border-[#1D28F2] focus:ring-2 focus:ring-[#1D28F2]/15 transition-all"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-5">
        <div>
          <div className="flex items-center justify-between px-1.5 mb-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5B5A6E]">
              Projects
            </span>
            <button
              type="button"
              onClick={() => {
                onCloseMobile?.();
                onOpenNewProjectModal();
              }}
              title="Buat Project Baru"
              aria-label="Buat project baru"
              className="text-[#121224] hover:text-[#1A1AFF] p-1.5 rounded-lg hover:bg-[#EAE5D6] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-1.5">
            {filteredProjects.map((project) => {
              const isActive =
                activeAdminView === null &&
                !isCreatingProject &&
                project.id === activeProjectId;
              const activeVersion =
                project.versions.find((v) => v.id === project.activeVersionId) ||
                project.versions[0];
              const findingsCount = activeVersion?.findings.length ?? 0;
              return (
                <div
                  key={project.id}
                  className={`group relative flex items-center rounded-xl border transition-colors ${
                    isActive
                      ? 'bg-[#1D28F2] text-white border-[#1D28F2] shadow-[0_4px_12px_rgba(29,40,242,0.22)]'
                      : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectAdminView(null);
                      onSelectProject(project.id);
                      onCloseMobile?.();
                    }}
                    className={`flex-1 min-w-0 flex items-center justify-between pl-3 pr-2 py-2.5 text-[13px] text-left cursor-pointer ${
                      isActive ? 'font-semibold text-[#FBF8F0]' : 'font-medium text-[#121224]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {isActive ? (
                        <motion.span
                          layoutId="active-sidebar-item"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="w-2 h-2 rounded-full bg-[#FBF8F0] shrink-0"
                        />
                      ) : (
                        <FolderKanban
                          aria-hidden="true"
                          className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0"
                        />
                      )}
                      <span className="truncate">{project.name}</span>
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ml-2 shrink-0 ${
                        isActive ? 'text-[#FBF8F0] font-bold' : 'text-[#5B5A6E]'
                      }`}
                    >
                      {findingsCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        id: project.id,
                        name: project.name,
                        findingsCount,
                      })
                    }
                    title={`Hapus ${project.name}`}
                    aria-label={`Hapus project ${project.name}`}
                    className={`mr-1.5 p-1.5 rounded-lg opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer shrink-0 ${
                      isActive
                        ? 'text-[#FBF8F0]/85 hover:text-[#FBF8F0]'
                        : 'text-[#5B5A6E] hover:text-rose-700'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            {filteredProjects.length === 0 && (
              <p className="px-2 py-3 text-xs text-[#5B5A6E]">
                {projects.length === 0
                  ? 'Belum ada project riset.'
                  : 'Project tidak ditemukan.'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenNewProjectModal();
            }}
            className={`mt-2 w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              isCreatingProject
                ? 'bg-[#EEF0FF] text-[#1D28F2] border-[#CFD6FF]'
                : 'text-[#121224] border-transparent hover:text-[#1A1AFF] hover:bg-[#EAE5D6]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Project Baru</span>
          </button>
        </div>

        <div className="pt-3.5 border-t-[2px] border-dotted border-[#B9B6CC]">
          <div className="px-1.5 mb-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5B5A6E]">
              Konfigurasi
            </span>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onSelectAdminView('threshold');
                onCloseMobile?.();
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'threshold'
                  ? 'bg-[#1D28F2] text-white font-semibold border-[#1D28F2] shadow-[0_4px_12px_rgba(29,40,242,0.22)]'
                  : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent font-medium'
              }`}
            >
              {activeAdminView === 'threshold' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-2 h-2 rounded-full bg-[#FBF8F0] shrink-0"
                />
              ) : (
                <Sliders
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0"
                />
              )}
              <span className="truncate">Aturan &amp; Bobot Penilaian</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectAdminView('accounts');
                onCloseMobile?.();
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'accounts'
                  ? 'bg-[#1D28F2] text-white font-semibold border-[#1D28F2] shadow-[0_4px_12px_rgba(29,40,242,0.22)]'
                  : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent font-medium'
              }`}
            >
              {activeAdminView === 'accounts' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-2 h-2 rounded-full bg-[#FBF8F0] shrink-0"
                />
              ) : (
                <UserCheck
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0"
                />
              )}
              <span className="truncate">Deteksi Mention</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectAdminView('settings');
                onCloseMobile?.();
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'settings'
                  ? 'bg-[#1D28F2] text-white font-semibold border-[#1D28F2] shadow-[0_4px_12px_rgba(29,40,242,0.22)]'
                  : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent font-medium'
              }`}
            >
              {activeAdminView === 'settings' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-2 h-2 rounded-full bg-[#FBF8F0] shrink-0"
                />
              ) : (
                <Settings
                  aria-hidden="true"
                  className="w-3.5 h-3.5 shrink-0 text-[#5B5A6E]"
                />
              )}
              <span className="truncate">Pengaturan</span>
            </button>

            {userRole === 'super_admin' && (
              <button
                type="button"
                onClick={() => {
                  onSelectAdminView('users');
                  onCloseMobile?.();
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border ${
                  activeAdminView === 'users'
                    ? 'bg-[#1D28F2] text-white font-semibold border-[#1D28F2] shadow-[0_4px_12px_rgba(29,40,242,0.22)]'
                    : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent font-medium'
                }`}
              >
                {activeAdminView === 'users' ? (
                  <motion.span
                    layoutId="active-sidebar-item"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="w-2 h-2 rounded-full bg-[#FBF8F0] shrink-0"
                  />
                ) : (
                  <Users
                    aria-hidden="true"
                    className="w-3.5 h-3.5 shrink-0 text-[#5B5A6E]"
                  />
                )}
                <span className="truncate">Kelola User</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="p-3.5 border-t border-[#DFD7C5] bg-[#EFE9DA] space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => {
              onSelectAdminView('profile');
              onCloseMobile?.();
            }}
            title="Profil & Keamanan Akun"
            aria-current={activeAdminView === 'profile' ? 'page' : undefined}
            className={`flex-1 flex items-center gap-2.5 min-w-0 px-2 py-1.5 -mx-1 rounded-xl text-left transition-colors cursor-pointer ${
              activeAdminView === 'profile'
                ? 'bg-[#1D28F2]/10 border border-[#1D28F2]/30 ring-1 ring-[#1D28F2]/15'
                : 'border border-transparent hover:bg-[#E6DEC8]/75'
            }`}
          >
            <div
              className={`w-8 h-8 rounded-full border font-mono flex items-center justify-center text-[11px] font-semibold shrink-0 transition-colors ${
                activeAdminView === 'profile'
                  ? 'bg-[#1D28F2] text-white border-[#1D28F2]'
                  : 'bg-[#1D28F2]/12 text-[#1D28F2] border-[#1D28F2]/25'
              }`}
            >
              {initials || 'UX'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold text-[#121224] truncate">
                  {userName}
                </p>
                {userRole === 'super_admin' && (
                  <span className="font-mono text-[9.5px] uppercase tracking-wider px-1.5 py-0 rounded bg-[#EDEBFF] text-[#1A1AFF] font-semibold shrink-0">
                    Admin
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5B5A6E] truncate" title={userEmail}>
                {userEmail}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Keluar"
            aria-label="Keluar dari sesi"
            className="p-2 rounded-xl text-[#5B5A6E] hover:text-rose-700 hover:bg-[#EAE5D6] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <nav
        aria-label="Navigasi workspace"
        className={`hidden md:flex flex-col h-full shrink-0 transition-all duration-200 bg-[#EFE9DA] border-r border-[#DFD7C5] select-none overflow-hidden print:hidden ${
          isDesktopCollapsed
            ? 'w-[64px] items-center justify-between py-3.5'
            : 'w-[252px]'
        }`}
      >
        {isDesktopCollapsed ? (
          <>
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Buka Sidebar"
              aria-label="Buka Sidebar"
              className="rounded-xl p-2 hover:bg-[#E6DEC8]/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
            >
              <DotMatrixPenguin
                mode={isSyncing ? 'morphing' : 'filled'}
                size={24}
                className="shrink-0"
              />
            </button>

            <div className="flex-1 w-full flex flex-col items-center gap-1.5 overflow-y-auto px-2 mt-3">
              <button
                type="button"
                onClick={() => {
                  shouldFocusSearchRef.current = true;
                  onToggleCollapse?.();
                }}
                title="Cari project..."
                aria-label="Cari project"
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-[#4A463F] hover:bg-[#E6DEC8]/80 transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>

              {projects.map((project) => {
                const isActive =
                  activeAdminView === null &&
                  !isCreatingProject &&
                  project.id === activeProjectId;
                const findingsCount = getProjectFindingsCount(project);
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => {
                      onSelectAdminView(null);
                      onSelectProject(project.id);
                    }}
                    title={`${project.name} (${findingsCount} temuan)`}
                    aria-label={project.name}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#1D28F2] text-white shadow-xs'
                        : 'text-[#4A463F] hover:bg-[#E6DEC8]/80'
                    }`}
                  >
                    <FolderKanban className="w-4 h-4" aria-hidden="true" />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenNewProjectModal}
                title="Project Baru"
                aria-label="Project Baru"
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors cursor-pointer ${
                  isCreatingProject
                    ? 'border-[#1D28F2] bg-[#1D28F2] text-white shadow-xs'
                    : 'border-[#D5CBB8] bg-[#FCFBF7]/80 text-[#121224] hover:border-[#1D28F2] hover:text-[#1D28F2]'
                }`}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>

              <div
                className="w-6 h-px bg-[#DFD7C5] my-1.5 shrink-0"
                aria-hidden="true"
              />

              {configNavItems.map(({ id, label, Icon }) => {
                const isActive = activeAdminView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectAdminView(id)}
                    title={label}
                    aria-label={label}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#1D28F2] text-white shadow-xs'
                        : 'text-[#4A463F] hover:bg-[#E6DEC8]/80'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden={true} />
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-2 pt-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onSelectAdminView('profile')}
                title={`${userName} · Profil & Keamanan Akun`}
                aria-label="Buka Profil & Keamanan Akun"
                aria-current={activeAdminView === 'profile' ? 'page' : undefined}
                className={`w-8 h-8 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  activeAdminView === 'profile'
                    ? 'bg-[#1D28F2] text-white ring-2 ring-[#1D28F2]/25'
                    : 'bg-[#DCE1FF] text-[#1D28F2] hover:ring-2 hover:ring-[#1D28F2]/25'
                }`}
              >
                {initials || 'UX'}
              </button>
              <button
                type="button"
                onClick={onLogout}
                title="Keluar"
                aria-label="Keluar dari sesi"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6B645C] hover:bg-[#E6DEC8]/80 hover:text-[#121224] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          expandedBody
        )}
      </nav>

      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden print:hidden">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-[#121224]/35 backdrop-blur-[1px]"
          />
          <nav
            aria-label="Navigasi workspace"
            className="relative z-10 flex flex-col w-[252px] shrink-0 h-full bg-[#EFE9DA] border-r border-[#DFD7C5] select-none overflow-hidden print:hidden"
          >
            {expandedBody}
          </nav>
        </div>
      )}

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        maxWidthClass="max-w-md"
        title={`Hapus Project "${deleteTarget?.name || ''}"?`}
        subtitle="Seluruh versi, kata kunci, dan temuan di project ini akan dihapus permanen."
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-4 h-9.5 rounded-xl border border-[#DFD7C5] bg-[#FCFBF7] hover:bg-[#EFE9DA] text-xs font-semibold text-[#121224] transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                if (deleteTarget) {
                  onDeleteProject(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
              className="px-4 h-9.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
            >
              Ya, Hapus Project
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[#121224] leading-relaxed">
            Hapus project{' '}
            <span className="font-bold">"{deleteTarget?.name}"</span> beserta seluruh isinya?
          </p>
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-900 space-y-1">
            <p className="font-semibold">Data yang ikut terhapus permanen:</p>
            <p className="text-[11.5px] text-rose-800">
              • {deleteTarget?.findingsCount ?? 0} temuan, seluruh versi, keyword, topik lokal, Peta Empati, Tinjau &amp; Diskusi, dan Prioritas Rencana.
            </p>
          </div>
        </div>
      </Dialog>
    </>
  );
}
