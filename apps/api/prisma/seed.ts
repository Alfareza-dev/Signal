import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

for (const envPath of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
]) {
  if (!fs.existsSync(envPath)) continue;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const prisma = new PrismaClient();

async function main() {
  const adminPasswordHash = await bcrypt.hash('SignalAdmin#2026', 10);
  const memberPasswordHash = await bcrypt.hash('signal-demo-2026', 10);

  await prisma.user.upsert({
    where: { email: 'admin@signal.local' },
    update: {
      passwordHash: adminPasswordHash,
      role: 'super_admin',
      mustChangePassword: false,
    },
    create: {
      email: 'admin@signal.local',
      name: 'Super Admin',
      passwordHash: adminPasswordHash,
      role: 'super_admin',
      mustChangePassword: false,
    },
  });

  await prisma.user.upsert({
    where: { email: 'researcher@signal.local' },
    update: {
      role: 'member',
    },
    create: {
      email: 'researcher@signal.local',
      name: 'UX Researcher',
      passwordHash: memberPasswordHash,
      role: 'member',
      mustChangePassword: false,
    },
  });

  await prisma.workspaceSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      strictZeroAI: false,
      localClusteringModel: 'minilm-l12-v2',
      clusteringSimilarityThreshold: 0.72,
      clusteringConcurrency: 1,
      llmProvider: 'gemini-flash-lite',
      apiKey: '',
      ollamaBaseUrl: 'http://localhost:11434',
      temperature: 0.2,
      synthesisLanguage: 'id',
      strictStructuredJson: true,
      monthlyTokenCap: 20000,
      quotaWarningPct: 80,
      blockOnQuotaFull: true,
      maxQuotesPerCall: 35,
      maxOutputTokens: 1500,
      enableCache: true,
      cacheTtl: '30d',
      cacheHits: 4,
      enabledSources: {
        twitter: true,
        instagram: true,
        tiktok: true,
        threads: true,
        playStore: true,
        openAlex: true,
      },
      scraperProvider: 'builtin',
      apifyApiToken: '',
      sessionCookies: {},
      maxItemsPerScrape: 50,
      requestDelayMs: 800,
      maxRetries: 3,
      proxyEndpoint: '',
      rotateUserAgent: true,
      schedulerTimezone: 'Asia/Jakarta (WIB)',
      schedulerDefaultTime: '09:00',
      separateJournalFromEmpathy: true,
      autoHighlightKeywords: true,
      humanTalkAccuracyTarget: 80,
      pdfPaperSize: 'A4',
      pdfSections: {
        keywords: true,
        empathySummary: true,
        humanTalkAccuracy: true,
        researchNotes: true,
        evidenceQuotes: true,
      },
    },
  });

  await prisma.thresholdConfig.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      scoreThreshold: 10,
      parameters: [
        {
          id: 'p-kw',
          type: 'keyword',
          title: 'Kata Kunci Masalah Kritis',
          description:
            'Tambahkan poin jika teks mengandung kata kunci masalah berisiko tinggi.',
          points: 5,
          active: true,
          keywords: [
            'error',
            'gagal',
            'otp',
            'lemot',
            'penipuan',
            'hilang',
            'mahal',
            'susah',
            'stuck',
            'kecewa',
          ],
        },
        {
          id: 'p-int',
          type: 'interactions',
          title: 'Interaksi & Engagement Tinggi',
          description:
            'Bobot tambahan jika total interaksi (likes + shares + comments) melewati ambang batas.',
          points: 4,
          active: true,
          minInteractions: 500,
        },
        {
          id: 'p-ver',
          type: 'verified',
          title: 'Akun Terverifikasi / Key Opinion',
          description:
            'Poin ekstra jika penulis memiliki badge terverifikasi atau reviewer aktif.',
          points: 3,
          active: true,
        },
        {
          id: 'p-med',
          type: 'media',
          title: 'Sertaan Media / Bukti Visual',
          description:
            'Poin tambahan jika postingan menyertakan screenshot, video, atau lampiran bukti.',
          points: 2,
          active: true,
        },
        {
          id: 'p-tag',
          type: 'direct_tag',
          title: 'Tag Langsung ke Akun Pantauan',
          description:
            'Otomatis mendapat poin tinggi jika menyebut akun resmi atau kompetitor pantauan.',
          points: 5,
          active: true,
        },
      ],
    },
  });

  await prisma.monitoredAccount.upsert({
    where: { handle: '@signal_pay' },
    update: {},
    create: {
      handle: '@signal_pay',
      platform: 'X / Twitter',
      category: 'Produk Sendiri',
      active: true,
      lastChecked: '2026-11-30',
    },
  });

  const existingProject = await prisma.project.findFirst();

  if (!existingProject) {
    const project = await prisma.project.create({
      data: {
        name: 'Riset Pembayaran Digital & QRIS',
        description: 'Workspace riset pengalaman pengguna — tambahkan keyword untuk menarik data riil.',
      },
    });

    const version = await prisma.researchVersion.create({
      data: {
        projectId: project.id,
        label: 'v1',
        keywordQuery: '',
        notes: 'Iterasi awal riset (0% data dummy)',
        researchNotes: '',
      },
    });

    await prisma.project.update({
      where: { id: project.id },
      data: { activeVersionId: version.id },
    });
  }

  console.log('Seed completed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
