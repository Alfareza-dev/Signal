import { SourcePlatform } from '@signal/shared';
import { runScrapePipeline } from '../scrapers';

async function main() {
  const query = process.argv[2] || 'mobile banking';
  console.log(`\n=== Signal Live Scrape Check — Query: "${query}" ===\n`);

  const result = await runScrapePipeline({
    query,
    maxItemsPerScrape: 18,
    requestDelayMs: 150,
    language: 'id',
    scraperProvider:
      process.env.SCRAPER_PROVIDER === 'apify' ? 'apify' : 'builtin',
    apifyApiToken: process.env.APIFY_API_TOKEN || undefined,
    monitoredHandles: ['@signal_pay'],
    thresholdConfig: {
      scoreThreshold: 8,
      parameters: [
        {
          id: 'kw',
          type: 'keyword',
          title: 'Kata Kunci Masalah',
          description: 'Kata kunci friksi transaksi',
          points: 5,
          active: true,
          keywords: ['gagal', 'error', 'kendala', 'masalah', 'lambat', 'biaya', 'mobile'],
        },
        {
          id: 'int',
          type: 'interactions',
          title: 'Interaksi >= 50',
          description: 'Interaksi publik signifikan',
          points: 3,
          active: true,
          minInteractions: 50,
        },
        {
          id: 'ver',
          type: 'verified',
          title: 'Terverifikasi',
          description: 'Akun terverifikasi',
          points: 2,
          active: true,
        },
      ],
    },
  });

  const byChannel = new Map<SourcePlatform, typeof result.findings>();
  for (const item of result.findings) {
    const list = byChannel.get(item.source) || [];
    list.push(item);
    byChannel.set(item.source, list);
  }

  const maxScore = result.findings.reduce(
    (max, f) => Math.max(max, f.score),
    0
  );

  console.log(`Total Temuan Unik : ${result.findings.length}`);
  console.log(`Skor Tertinggi    : ${maxScore} poin`);
  console.log(`Kanal Terkumpul   : ${byChannel.size} kanal\n`);

  for (const [channel, items] of byChannel.entries()) {
    const topChannelScore = items.reduce((m, i) => Math.max(m, i.score), 0);
    console.log(
      `------------------------------------------------------------`
    );
    console.log(
      `[${channel}] Jumlah: ${items.length} temuan | Skor Tertinggi: ${topChannelScore}`
    );
    for (const sample of items.slice(0, 2)) {
      const snippet =
        sample.quote.length > 130
          ? `${sample.quote.slice(0, 127)}...`
          : sample.quote;
      console.log(`  - (${sample.id} | skor ${sample.score}) ${sample.author}: "${snippet}"`);
    }
  }
  console.log(`------------------------------------------------------------\n`);
}

main().catch((err) => {
  console.error('Live scrape check error:', err);
  process.exit(1);
});
