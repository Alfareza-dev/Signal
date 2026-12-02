import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('signal-demo-2026', 10);

  await prisma.user.upsert({
    where: { email: 'researcher@signal.local' },
    update: {},
    create: {
      email: 'researcher@signal.local',
      name: 'UX Researcher',
      passwordHash,
      role: 'researcher',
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

  const existingProject = await prisma.project.findFirst({
    where: { name: 'Riset E-Wallet Gen-Z' },
  });

  if (!existingProject) {
    const project = await prisma.project.create({
      data: {
        name: 'Riset E-Wallet Gen-Z',
        description: 'Eksplorasi biaya admin & keandalan OTP, usia 18–25',
      },
    });

    const version = await prisma.researchVersion.create({
      data: {
        projectId: project.id,
        label: 'v1',
        keywordQuery: '("biaya admin" OR "potongan") AND ("top up" OR "transfer")',
        notes: 'Iterasi awal discovery E-Wallet Gen-Z',
        researchNotes: '',
      },
    });

    await prisma.project.update({
      where: { id: project.id },
      data: { activeVersionId: version.id },
    });

    const kw = await prisma.keyword.create({
      data: {
        versionId: version.id,
        query: '("biaya admin" OR "potongan") AND ("top up" OR "transfer")',
        operator: 'AND',
        sources: [
          'X / Twitter',
          'Instagram',
          'TikTok',
          'Threads',
          'Play Store',
          'Jurnal (OpenAlex)',
        ],
        totalScraped: 2,
      },
    });

    await prisma.finding.createMany({
      data: [
        {
          code: 'FND-101',
          versionId: version.id,
          keywordId: kw.id,
          keywordLabel: kw.query,
          quote:
            'Sehari transfer 3 kali aja udah habis buat biaya admin doang. Tolong transparansi di awal sebelum konfirmasi.',
          author: '@rafli_prtm',
          source: 'X / Twitter',
          referenceUrl: 'https://x.com/rafli_prtm/status/101',
          score: 12,
          status: 'pain',
          labels: ['Biaya Admin', 'Transparansi'],
          empathyQuadrant: 'Says',
          isMentionCollection: true,
          interactions: 612,
          likes: 490,
          shares: 82,
          comments: 40,
          isVerified: true,
          isDirectTag: true,
          mentionedAccount: '@signal_pay',
        },
        {
          code: 'FND-102',
          versionId: version.id,
          keywordId: kw.id,
          keywordLabel: kw.query,
          quote:
            'Top-up lewat minimarket potongannya Rp2.000 tapi baru kelihatan di struk akhir.',
          author: '@dinda.k',
          source: 'Play Store',
          referenceUrl: 'https://play.google.com/store',
          score: 7,
          status: 'raw',
          labels: [],
          interactions: 140,
          likes: 110,
          shares: 10,
          comments: 20,
        },
      ],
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
