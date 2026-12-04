'use client';

import React from 'react';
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
} from 'lucide-react';
import { UserRole } from '@signal/shared';
import { Project } from '@/types/problemhub';
import { DotMatrixPenguin } from './DotMatrixPenguin';

export type AdminView = 'threshold' | 'accounts' | 'settings' | 'users' | null;

interface SidebarProps {
  projects: Project[];
  activeProjectId: string;
  activeAdminView: AdminView;
  sidebarSearch: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  isSyncing?: boolean;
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
  sidebarSearch,
  userName,
  userEmail,
  userRole,
  isSyncing = false,
  onSidebarSearchChange,
  onSelectProject,
  onSelectAdminView,
  onOpenNewProjectModal,
  onDeleteProject,
  onLogout,
}: SidebarProps) {
  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(sidebarSearch.toLowerCase().trim())
  );

  const initials = userName
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside className="w-[272px] shrink-0 bg-[#F4EFE2] border-r-[1.5px] border-[#121224] flex flex-col h-full select-none overflow-hidden print:hidden">
      {/* Workspace Brand Header (Static & Clean) */}
      <div className="px-3.5 py-3.5 border-b-[1.5px] border-[#121224]">
        <button
          type="button"
          onClick={() => onSelectAdminView(null)}
          className="w-full px-2.5 py-1.5 rounded-xl flex items-center gap-2.5 hover:bg-[#EAE5D6] transition-colors cursor-pointer text-left"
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
      </div>

      {/* Search */}
      <div className="px-3.5 py-3 border-b-[1.5px] border-[#121224]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#5B5A6E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sidebarSearch}
            onChange={(e) => onSidebarSearchChange(e.target.value)}
            placeholder="Cari project..."
            className="w-full bg-[#FBF8F0] border-[1.5px] border-[#121224] rounded-xl pl-8.5 pr-2.5 py-2 text-xs text-[#121224] placeholder:text-[#6E6C80] focus:outline-none focus:border-[#1A1AFF] focus:ring-3 focus:ring-[#C9C8FF] transition-all"
          />
        </div>
      </div>

      {/* Projects & Konfigurasi */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-5">
        <div>
          <div className="flex items-center justify-between px-1.5 mb-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5B5A6E]">
              Projects
            </span>
            <button
              onClick={onOpenNewProjectModal}
              title="Buat Project Baru"
              className="text-[#121224] hover:text-[#1A1AFF] p-1 rounded-lg hover:bg-[#EAE5D6] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1.5">
            {filteredProjects.map((project) => {
              const isActive =
                activeAdminView === null && project.id === activeProjectId;
              const activeVersion =
                project.versions.find((v) => v.id === project.activeVersionId) ||
                project.versions[0];
              const findingsCount = activeVersion?.findings.length ?? 0;
              return (
                <div
                  key={project.id}
                  onClick={() => {
                    onSelectAdminView(null);
                    onSelectProject(project.id);
                  }}
                  className={`group w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-colors text-left cursor-pointer border-[1.5px] ${
                    isActive
                      ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold border-[#121224] shadow-[3px_3px_0_#121224]'
                      : 'text-[#121224] hover:bg-[#EAE5D6] border-transparent font-medium'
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
                      <FolderKanban className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
                    )}
                    <span className="truncate">{project.name}</span>
                  </span>
                  <span className="flex items-center gap-1 ml-2 shrink-0">
                    {projects.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            window.confirm(
                              `Hapus project "${project.name}" beserta seluruh temuannya?`
                            )
                          ) {
                            onDeleteProject(project.id);
                          }
                        }}
                        title={`Hapus ${project.name}`}
                        className={`opacity-0 group-hover:opacity-100 p-1 transition-all cursor-pointer ${
                          isActive
                            ? 'text-[#FBF8F0]/80 hover:text-[#FBF8F0]'
                            : 'text-[#5B5A6E] hover:text-rose-700'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isActive ? 'text-[#FBF8F0] font-bold' : 'text-[#5B5A6E]'
                      }`}
                    >
                      {findingsCount}
                    </span>
                  </span>
                </div>
              );
            })}
            {filteredProjects.length === 0 && (
              <p className="px-2 py-3 text-xs text-[#5B5A6E] italic">
                Project tidak ditemukan
              </p>
            )}
          </nav>

          <button
            onClick={onOpenNewProjectModal}
            className="mt-2 w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#121224] hover:text-[#1A1AFF] hover:bg-[#EAE5D6] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Project Baru</span>
          </button>
        </div>

        {/* Konfigurasi Group */}
        <div className="pt-3.5 border-t-[2px] border-dotted border-[#B9B6CC]">
          <div className="px-1.5 mb-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5B5A6E]">
              Konfigurasi
            </span>
          </div>

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectAdminView('threshold')}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border-[1.5px] ${
                activeAdminView === 'threshold'
                  ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold border-[#121224] shadow-[3px_3px_0_#121224]'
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
                <Sliders className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
              )}
              <span className="truncate">Threshold & Parameter</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectAdminView('accounts')}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border-[1.5px] ${
                activeAdminView === 'accounts'
                  ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold border-[#121224] shadow-[3px_3px_0_#121224]'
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
                <UserCheck className="w-3.5 h-3.5 text-[#5B5A6E] shrink-0" />
              )}
              <span className="truncate">Akun Pantauan</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectAdminView('settings')}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border-[1.5px] ${
                activeAdminView === 'settings'
                  ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold border-[#121224] shadow-[3px_3px_0_#121224]'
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
                <Settings className="w-3.5 h-3.5 shrink-0 text-[#5B5A6E]" />
              )}
              <span className="truncate">Pengaturan</span>
            </button>

            {userRole === 'super_admin' && (
              <button
                type="button"
                onClick={() => onSelectAdminView('users')}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition-colors text-left cursor-pointer border-[1.5px] ${
                  activeAdminView === 'users'
                    ? 'bg-[#1A1AFF] text-[#FBF8F0] font-semibold border-[#121224] shadow-[3px_3px_0_#121224]'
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
                  <Users className="w-3.5 h-3.5 shrink-0 text-[#5B5A6E]" />
                )}
                <span className="truncate">Kelola User</span>
              </button>
            )}
          </nav>
        </div>
      </div>

      {/* Bottom Footer (Profile + Logout) */}
      <div className="p-3.5 border-t-[2px] border-dotted border-[#B9B6CC] bg-[#F4EFE2]">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#121224] text-[#FBF8F0] font-mono flex items-center justify-center text-[11px] font-semibold shrink-0">
              {initials || 'UX'}
            </div>
            <div className="min-w-0">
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
          </div>

          <button
            type="button"
            onClick={onLogout}
            title="Keluar"
            aria-label="Keluar"
            className="p-2 rounded-xl text-[#5B5A6E] hover:text-rose-700 hover:bg-[#EAE5D6] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
