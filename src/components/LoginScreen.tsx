'use client';

import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Mail } from 'lucide-react';
import { DotMatrixPenguin } from './DotMatrixPenguin';
import { Badge, Button, Input } from '@/components/ui';

interface LoginScreenProps {
  onLogin: (name: string, email: string) => void;
}

const WORKFLOW_STAGES = [
  { num: '01', label: 'Keyword' },
  { num: '02', label: 'Hasil Temuan' },
  { num: '03', label: 'Empathy Map' },
  { num: '04', label: 'AI Synthesis' },
  { num: '05', label: 'Human Talk' },
  { num: '06', label: 'MoSCoW' },
];

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [email, setEmail] = useState('researcher@signal.local');
  const [password, setPassword] = useState('signal-demo-2026');
  const [showPassword, setShowPassword] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [isMascotHovered, setIsMascotHovered] = useState(false);

  const isMascotActive = isInputFocused || isSubmitHovered || isMascotHovered;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogin('UX Researcher', email.trim() || 'researcher@signal.local');
  };

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-12 bg-white text-[#111111] select-none">
      {/* Left Column (60% / lg:col-span-7): White Editorial Canvas */}
      <section className="lg:col-span-7 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E4E7] relative flex flex-col justify-between p-6 sm:p-10 lg:px-12 lg:py-9 overflow-hidden">
        {/* Top Bar */}
        <header className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <DotMatrixPenguin mode="filled" size={26} />
            <span className="text-xl sm:text-2xl font-bold tracking-[-0.03em] text-[#111111]">
              Signal
            </span>
          </div>
          <Badge variant="outline" className="font-mono text-[11px] bg-[#F8F8F6]">
            v2.1 · UXR Problem Discovery
          </Badge>
        </header>

        {/* Hero Content (Centered Vertically) */}
        <div className="relative z-10 my-auto py-8 lg:py-6 flex flex-col sm:flex-row items-center justify-between gap-8 lg:gap-10">
          <div className="space-y-4 max-w-xl">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#52525B]">
              PROBLEM FARMING · EMPATHY MAP · HUMAN-IN-THE-LOOP
            </p>
            <h1 className="text-3xl sm:text-4xl xl:text-5xl font-bold tracking-tight leading-[1.1] text-[#111111]">
              Ubah riuh suara pengguna menjadi{' '}
              <span className="text-[#0000FF]">sinyal produk.</span>
            </h1>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[#52525B] max-w-lg">
              Kumpulkan temuan lintas kanal, saring noise dengan sistem poin,
              validasi sintesis AI bersama tim, hingga prioritas MoSCoW dalam
              satu ruang kerja.
            </p>
          </div>

          {/* Unboxed Interactive Dot-Matrix Penguin (41 outline -> 3 filled) */}
          <div
            onMouseEnter={() => setIsMascotHovered(true)}
            onMouseLeave={() => setIsMascotHovered(false)}
            className="shrink-0 flex items-center justify-center cursor-pointer"
            title="Dot-Matrix Penguin (41 ↔ 3)"
          >
            <DotMatrixPenguin
              mode={isMascotActive ? 'filled' : 'outline'}
              size={196}
            />
          </div>
        </div>

        {/* Spacer to keep hero balanced above bottom-left botanical cluster */}
        <div className="h-16 lg:h-20 shrink-0" aria-hidden="true" />

        {/* Layered Botanical Wildflowers Cluster — Bottom-Left Corner Only */}
        <svg
          viewBox="0 0 320 140"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="pointer-events-none select-none absolute bottom-0 left-4 sm:left-8 w-[320px] h-[140px] opacity-85 z-0"
          aria-hidden="true"
        >
          {/* Back Layer: Tall Cobalt Starflower */}
          <path
            d="M118 140 C112 102, 126 68, 134 26"
            stroke="#0000FF"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M134 26 L122 18 L131 14 L135 4 L141 14 L151 12 L144 21 L148 31 L138 26 L130 34 Z"
            stroke="#0000FF"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />

          {/* Crossing Green Botanical Leaf */}
          <path
            d="M92 140 C100 105, 118 82, 146 58 C140 88, 122 118, 92 140 Z"
            stroke="#16A34A"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M156 140 C150 112, 162 88, 182 72 C180 98, 172 122, 156 140 Z"
            stroke="#16A34A"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />

          {/* Left Orange Tulip leaning inward */}
          <path
            d="M42 140 C48 104, 58 76, 74 44"
            stroke="#FF5A1F"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M74 44 C61 36, 61 20, 71 16 C77 24, 77 34, 74 44 C82 34, 86 22, 84 15 C92 22, 90 36, 74 44 Z"
            stroke="#FF5A1F"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Mid Yellow Daisy crossing stems */}
          <path
            d="M188 140 C182 108, 168 82, 164 48"
            stroke="#EAB308"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle
            cx="164"
            cy="39"
            r="10"
            stroke="#EAB308"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
          <circle cx="164" cy="39" r="3" stroke="#EAB308" strokeWidth="1.8" />

          {/* Foreground Pink Wildflower */}
          <path
            d="M76 140 C74 114, 86 96, 98 76"
            stroke="#EC6FA8"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M98 76 C90 70, 91 60, 98 60 C105 60, 106 70, 98 76 Z"
            stroke="#EC6FA8"
            strokeWidth="1.8"
          />
          <circle cx="98" cy="68" r="8" stroke="#EC6FA8" strokeWidth="1.8" />

          {/* Right Small Orange & Cobalt Buds */}
          <path
            d="M224 140 C220 118, 228 102, 236 86"
            stroke="#FF5A1F"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="237" cy="80" r="6" stroke="#FF5A1F" strokeWidth="1.9" />

          <path
            d="M262 140 C258 122, 266 110, 274 98"
            stroke="#0000FF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="276" cy="93" r="5" stroke="#0000FF" strokeWidth="1.8" />
        </svg>
      </section>

      {/* Right Column (40% / lg:col-span-5): Clean #FAFAFA Login Panel */}
      <section className="lg:col-span-5 bg-[#FAFAFA] flex flex-col justify-center p-6 sm:p-10 lg:px-12 lg:py-9">
        <div className="max-w-sm w-full mx-auto">
          <div className="mb-6">
            <h2 className="text-xl font-bold tracking-tight text-[#111111]">
              Masuk ke Workspace
            </h2>
            <p className="text-xs text-[#52525B] mt-1">
              Akses penuh ke seluruh proyek riset &amp; konfigurasi.
            </p>
          </div>

          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#111111] mb-1.5">
                Email Workspace
              </label>
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setIsInputFocused(true)}
                onBlur={() => setIsInputFocused(false)}
                placeholder="researcher@signal.local"
                leadingIcon={<Mail className="w-4 h-4" />}
                className="py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111111] mb-1.5">
                Password
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Toggle password visibility"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#18181B] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => setIsInputFocused(false)}
                  placeholder="••••••••"
                  className="w-full bg-white border border-[#E4E4E7] focus:border-[#18181B] rounded-lg pl-9 pr-3 py-2.5 text-sm text-[#111111] placeholder:text-zinc-400 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="pt-1.5">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                onMouseEnter={() => setIsSubmitHovered(true)}
                onMouseLeave={() => setIsSubmitHovered(false)}
                trailingIcon={<ArrowRight className="w-3.5 h-3.5" />}
                className="w-full hover:bg-[#0000FF]"
              >
                <span>Masuk ke Workspace</span>
              </Button>
            </div>
          </form>

          {/* 6-Stage Workflow Map */}
          <div className="border-t border-[#E4E4E7] pt-6 mt-8">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#52525B] mb-3">
              Alur Kerja Riset (6 Tahap)
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {WORKFLOW_STAGES.map((stage) => (
                <div
                  key={stage.num}
                  className="flex items-center gap-2 text-xs text-[#111111]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#52525B]">
                    {stage.num}
                  </span>
                  <span className="font-medium">{stage.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
