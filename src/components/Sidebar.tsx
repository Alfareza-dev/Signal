'use client';

import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronDown,
  FolderKanban,
  LogOut,
  Plus,
  Search,
  Settings,
  Sliders,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Project } from '@/types/problemhub';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { Badge } from '@/components/ui';

export type AdminView = 'threshold' | 'accounts' | 'settings' | null;

interface SidebarProps {
  projects: Project[];
  activeProjectId: string;
  activeAdminView: AdminView;
  sidebarSearch: string;
  userName: string;
  userEmail: string;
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
  isSyncing = false,
  onSidebarSearchChange,
  onSelectProject,
  onSelectAdminView,
  onOpenNewProjectModal,
  onDeleteProject,
  onLogout,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
    <aside className="w-[260px] shrink-0 bg-white border-r border-[#E4E4E7] flex flex-col h-full select-none overflow-hidden print:hidden">
      {/* Workspace Brand Header */}
      <div className="relative px-3 py-3 border-b border-[#E4E4E7]" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between hover:bg-zinc-100 transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <DotMatrixPenguin
              mode={isSyncing ? 'morphing' : 'filled'}
              size={24}
              className="shrink-0"
            />
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold tracking-[-0.02em] text-[#111111] leading-tight truncate">
                Signal
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#52525B] leading-tight truncate">
                v2.1 · Workspace
              </span>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[#111111] shrink-0 transition-transform ${
              menuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div className="absolute left-3 right-3 top-14 z-50 rounded-xl bg-white border border-[#E4E4E7] shadow-lg py-1.5 text-xs">
            <div className="px-3 py-2 border-b border-[#E4E4E7]">
              <div className="flex items-center justify-between gap-1">
                <p className="font-bold text-[#111111] truncate">{userName}</p>
                <Badge variant="neutral" className="font-mono text-[10px] uppercase">
                  Active
                </Badge>
              </div>
              <p className="text-[11px] text-[#52525B] truncate">{userEmail}</p>
            </div>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-[#E62E2D] hover:bg-[#F8F8F6] transition-colors cursor-pointer text-left"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        )}
      </div>

      {/* Search */}
      <div className="px-3 py-2.5 border-b border-[#E4E4E7]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sidebarSearch}
            onChange={(e) => onSidebarSearchChange(e.target.value)}
            placeholder="Cari project..."
            className="w-full bg-[#F8F8F6] border border-[#E4E4E7] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#111111] placeholder:text-zinc-400 focus:outline-none focus:border-[#18181B] transition-colors"
          />
        </div>
      </div>

      {/* Projects & Konfigurasi */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        <div>
          <div className="flex items-center justify-between px-1.5 mb-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#52525B]">
              Projects
            </span>
            <button
              onClick={onOpenNewProjectModal}
              title="Buat Project Baru"
              className="text-[#111111] hover:text-[#0000FF] p-1 hover:bg-[#F8F8F6] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1">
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
                  className={`group w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer border ${
                    isActive
                      ? 'bg-zinc-100 text-[#111111] font-semibold border-[#E4E4E7]'
                      : 'text-[#52525B] hover:bg-zinc-50 hover:text-[#111111] border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {isActive ? (
                      <motion.span
                        layoutId="active-sidebar-item"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className="w-1.5 h-1.5 rounded-full bg-[#0000FF] shrink-0"
                      />
                    ) : (
                      <FolderKanban className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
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
                        className="opacity-0 group-hover:opacity-100 p-1 text-[#52525B] hover:text-[#E62E2D] transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isActive ? 'text-[#0000FF] font-bold' : 'text-[#52525B]'
                      }`}
                    >
                      {findingsCount}
                    </span>
                  </span>
                </div>
              );
            })}
            {filteredProjects.length === 0 && (
              <p className="px-2 py-3 text-xs text-[#52525B] italic">
                Project tidak ditemukan
              </p>
            )}
          </nav>

          <button
            onClick={onOpenNewProjectModal}
            className="mt-2 w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:text-[#111111] hover:bg-[#F8F8F6] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Project Baru</span>
          </button>
        </div>

        {/* Konfigurasi Group */}
        <div className="pt-3 border-t border-[#E4E4E7]">
          <div className="px-1.5 mb-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#52525B]">
              Konfigurasi
            </span>
          </div>

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectAdminView('threshold')}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'threshold'
                  ? 'bg-zinc-100 text-[#111111] font-semibold border-[#E4E4E7]'
                  : 'text-[#52525B] hover:bg-zinc-50 hover:text-[#111111] border-transparent'
              }`}
            >
              {activeAdminView === 'threshold' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-1.5 h-1.5 rounded-full bg-[#0000FF] shrink-0"
                />
              ) : (
                <Sliders className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
              )}
              <span className="truncate">Threshold & Parameter</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectAdminView('accounts')}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'accounts'
                  ? 'bg-zinc-100 text-[#111111] font-semibold border-[#E4E4E7]'
                  : 'text-[#52525B] hover:bg-zinc-50 hover:text-[#111111] border-transparent'
              }`}
            >
              {activeAdminView === 'accounts' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-1.5 h-1.5 rounded-full bg-[#0000FF] shrink-0"
                />
              ) : (
                <UserCheck className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
              )}
              <span className="truncate">Akun Pantauan</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectAdminView('settings')}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left cursor-pointer border ${
                activeAdminView === 'settings'
                  ? 'bg-zinc-100 text-[#111111] font-semibold border-[#E4E4E7]'
                  : 'text-[#52525B] hover:bg-zinc-50 hover:text-[#111111] border-transparent'
              }`}
            >
              {activeAdminView === 'settings' ? (
                <motion.span
                  layoutId="active-sidebar-item"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="w-1.5 h-1.5 rounded-full bg-[#0000FF] shrink-0"
                />
              ) : (
                <Settings className="w-3.5 h-3.5 shrink-0 text-[#52525B]" />
              )}
              <span className="truncate">Pengaturan</span>
            </button>
          </nav>
        </div>
      </div>

      {/* Bottom Footer (Profile + Logout) */}
      <div className="p-3 border-t border-[#E4E4E7] bg-[#F8F8F6]">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#18181B] text-white flex items-center justify-center text-[11px] font-semibold shrink-0">
              {initials || 'UX'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#111111] truncate">
                {userName} · Workspace
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            title="Logout dari Workspace"
            className="p-1.5 text-[#52525B] hover:text-[#E62E2D] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
