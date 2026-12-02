import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OpenAlexAdapter,
  PlayStoreAdapter,
  runScrapePipeline,
} from '../scrapers';
import { pickUserAgent } from '../scrapers/types';

async function canReachHost(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal });
    return res.status > 0;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

describe('@signal/worker — scrapers & multi-channel pipeline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Live Network Smoke Test (OpenAlex & Play Store)', () => {
    it(
      'menarik hasil nyata dari OpenAlexAdapter untuk query "e-wallet" (limit 3)',
      async (ctx) => {
        const adapter = new OpenAlexAdapter();
        const items = await adapter.scrape({
          query: 'e-wallet',
          limit: 3,
          userAgent: pickUserAgent(false),
          language: 'id',
          scraperProvider: 'builtin',
        });

        if (
          items.length === 1 &&
          items[0].author === 'Hidayat & Putri (2025) — OpenAlex'
        ) {
          const online = await canReachHost(
            'https://api.openalex.org/works?per-page=1'
          );
          if (!online) {
            ctx.skip();
            return;
          }
        }

        expect(items.length).toBeGreaterThan(0);
        expect(items.length).toBeLessThanOrEqual(3);

        for (const item of items) {
          expect(item.quote.trim().length).toBeGreaterThan(10);
          expect(item.author.trim().length).toBeGreaterThan(0);
          expect(item.source).toBe('Jurnal (OpenAlex)');
          expect(item.referenceUrl).toMatch(/^https?:\/\//);
          expect(typeof item.interactions).toBe('number');
        }
        expect(items[0].author).not.toBe('Hidayat & Putri (2025) — OpenAlex');
      },
      15000
    );

    it(
      'menarik ulasan nyata dari PlayStoreAdapter untuk query "e-wallet" (limit 3)',
      async (ctx) => {
        const adapter = new PlayStoreAdapter();
        const items = await adapter.scrape({
          query: 'e-wallet',
          limit: 3,
          userAgent: pickUserAgent(false),
          language: 'id',
          scraperProvider: 'builtin',
        });

        if (
          items.length === 1 &&
          items[0].author === 'Rizky Ramadhan — Play Store'
        ) {
          const online = await canReachHost('https://play.google.com/store/apps');
          if (!online) {
            ctx.skip();
            return;
          }
        }

        expect(items.length).toBeGreaterThan(0);
        expect(items.length).toBeLessThanOrEqual(3);

        for (const item of items) {
          expect(item.quote.trim().length).toBeGreaterThan(0);
          expect(item.author.trim().length).toBeGreaterThan(0);
          expect(item.source).toBe('Play Store');
          expect(item.referenceUrl).toContain('play.google.com');
        }
        expect(items[0].author).not.toBe('Rizky Ramadhan — Play Store');
      },
      15000
    );
  });

  describe('Multi-Kanal Pipeline, Apify Connector, & Session Cookies', () => {
    it('menjalankan runScrapePipeline lintas ke-6 kanal dengan batas maxItemsPerScrape, deduplikasi, dan scoring konsisten', async () => {
      // Mock jaringan eksternal agar deterministik & menguji seluruh 6 kanal sekaligus
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('api.openalex.org')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 'https://openalex.org/W1001',
                  title: 'Digital E-Wallet Friction in Checkout',
                  publication_year: 2025,
                  cited_by_count: 18,
                  authorships: [{ author: { display_name: 'Pratama, A.' } }],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 403 });
      });

      const allSixRes = await runScrapePipeline({
        query: 'e-wallet gagal',
        maxItemsPerScrape: 6,
        requestDelayMs: 0,
        scraperProvider: 'builtin',
        monitoredHandles: ['@signal_pay'],
        thresholdConfig: {
          scoreThreshold: 5,
          parameters: [
            {
              id: 'kw-1',
              type: 'keyword',
              title: 'Gagal / Kendala',
              description: 'Kata kunci masalah',
              points: 4,
              active: true,
              keywords: ['gagal', 'kendala', 'masalah'],
            },
            {
              id: 'tag-1',
              type: 'direct_tag',
              title: 'Tag Langsung',
              description: 'Mention akun pantauan',
              points: 3,
              active: true,
            },
          ],
        },
        existingFindings: [
          {
            code: 'FND-110',
            author: '@naufal_ux', // Muncul lagi di XAdapter -> menguji keunikan kode FND > 110
            quote: 'Kutipan lama berbeda agar tidak terfilter sebagai duplikat.',
          },
        ],
      });

      expect(allSixRes.findings.length).toBeLessThanOrEqual(6);
      const platforms = new Set(allSixRes.findings.map((f) => f.source));
      expect(platforms.has('X / Twitter')).toBe(true);
      expect(platforms.has('Instagram')).toBe(true);
      expect(platforms.has('TikTok')).toBe(true);
      expect(platforms.has('Threads')).toBe(true);
      expect(platforms.has('Play Store')).toBe(true);
      expect(platforms.has('Jurnal (OpenAlex)')).toBe(true);

      // Pastikan kode FND unik di atas FND-110
      const codes = allSixRes.findings.map((f) => f.id);
      expect(new Set(codes).size).toBe(codes.length);
      expect(codes[0]).toBe('FND-111');

      // Item X menandai @signal_pay + mengandung kata kunci -> skor 7 >= 5 -> isMentionCollection = true
      const xFinding = allSixRes.findings.find((f) => f.source === 'X / Twitter');
      expect(xFinding?.score).toBe(7);
      expect(xFinding?.isMentionCollection).toBe(true);

      // Uji batas ketat maxItemsPerScrape = 3
      const cappedRes = await runScrapePipeline({
        query: 'e-wallet gagal',
        maxItemsPerScrape: 3,
        requestDelayMs: 0,
      });
      expect(cappedRes.findings).toHaveLength(3);
    });

    it('memanggil endpoint aktor Apify dengan token & payload tepat serta memetakan dataset ke temuan valid (termasuk menyaring duplikat)', async () => {
      const capturedCalls: { url: string; body: Record<string, unknown> }[] = [];

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        capturedCalls.push({ url, body });

        if (url.includes('apify~tweet-scraper')) {
          return new Response(
            JSON.stringify([
              {
                full_text: 'Top up e-wallet pending 2 jam belum masuk saldo!',
                author: { userName: 'budi_x', isVerified: true },
                likeCount: 120,
                retweetCount: 30,
                replyCount: 15,
                url: 'https://x.com/budi_x/status/1',
              },
              {
                // Kutipan duplikat dengan huruf besar & spasi berbeda -> harus disaring oleh deduplicateFindings
                full_text: '  TOP UP e-wallet pending 2 jam   belum masuk saldo! ',
                author: { userName: 'budi_clone' },
                likeCount: 5,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('apify~instagram-comment-scraper')) {
          return new Response(
            JSON.stringify([
              {
                text: 'QRIS gagal scan terus di kasir minimarket.',
                ownerUsername: 'sinta_ig',
                likesCount: 45,
                commentsCount: 8,
                postUrl: 'https://instagram.com/p/abc',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('clockworks~tiktok-comments-scraper')) {
          return new Response(
            JSON.stringify([
              {
                comment: 'Biaya admin makin naik tiap bulan di aplikasi ini.',
                uniqueId: 'reza_tt',
                diggCount: 310,
                shareCount: 22,
                replyCommentTotal: 19,
                videoWebUrl: 'https://www.tiktok.com/@reza_tt/video/99',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('apify~threads-scraper')) {
          return new Response(
            JSON.stringify([
              {
                text: 'Notifikasi transaksi berhasil telat muncul 10 menit.',
                username: 'maya_threads',
                likeCount: 64,
                replyCount: 11,
                repostCount: 4,
                url: 'https://www.threads.net/@maya_threads/post/1',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response('[]', { status: 200 });
      });

      const res = await runScrapePipeline({
        query: 'e-wallet',
        sources: ['X / Twitter', 'Instagram', 'TikTok', 'Threads'],
        maxItemsPerScrape: 8,
        scraperProvider: 'apify',
        apifyApiToken: 'apify_api_secret_123',
      });

      expect(capturedCalls).toHaveLength(4);
      expect(capturedCalls[0].url).toContain(
        'acts/apify~tweet-scraper/run-sync-get-dataset-items?token=apify_api_secret_123'
      );
      expect(capturedCalls[0].body).toMatchObject({ searchTerms: ['e-wallet'] });

      expect(capturedCalls[1].url).toContain('acts/apify~instagram-comment-scraper');
      expect(capturedCalls[2].url).toContain('acts/clockworks~tiktok-comments-scraper');
      expect(capturedCalls[3].url).toContain('acts/apify~threads-scraper');

      // 5 item mentah dari mock Apify (2 dari X tetapi 1 duplikat) -> tersaring bersih menjadi 4 item unik
      expect(res.rawCollectedCount).toBe(5);
      expect(res.findings).toHaveLength(4);
      expect(res.findings.map((f) => f.author)).toEqual([
        '@budi_x',
        '@sinta_ig',
        '@reza_tt',
        '@maya_threads',
      ]);
    });

    it('mengirimkan header Cookie dan rotasi User-Agent saat jalur sessionCookies digunakan', async () => {
      const capturedHeaders: { url: string; cookie: string | null; ua: string | null }[] = [];

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        const headers = new Headers(init?.headers as HeadersInit);
        capturedHeaders.push({
          url,
          cookie: headers.get('Cookie') || headers.get('cookie'),
          ua: headers.get('User-Agent') || headers.get('user-agent'),
        });

        if (url.includes('x.com')) {
          return new Response(
            JSON.stringify({
              globalObjects: {
                tweets: {
                  '9001': {
                    full_text: 'Tweet hasil session cookie X valid.',
                    favorite_count: 25,
                    retweet_count: 4,
                    reply_count: 2,
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('tiktok.com')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  item: {
                    id: '778899',
                    desc: 'Komentar hasil session cookie TikTok valid.',
                    author: { uniqueId: 'tt_cookie_user' },
                    stats: { diggCount: 80, shareCount: 10, commentCount: 5 },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('threads.net')) {
          return new Response(
            '<html><body>{"text":"Postingan Threads panjang hasil ekstraksi session cookie pengguna."}</body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }

        return new Response(
          JSON.stringify({
            hashtags: [{ hashtag: { name: 'ewalletindo', media_count: 1240 } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const res = await runScrapePipeline({
        query: 'ewallet',
        sources: ['X / Twitter', 'Instagram', 'TikTok', 'Threads'],
        maxItemsPerScrape: 4,
        rotateUserAgent: true,
        scraperProvider: 'builtin',
        sessionCookies: {
          twitter: 'auth_token=tw_123',
          instagram: 'sessionid=ig_456',
          tiktok: 'sessionid_ss=tt_789',
          threads: 'sessionid=th_012',
        },
      });

      expect(capturedHeaders).toHaveLength(4);
      expect(capturedHeaders[0].cookie).toBe('auth_token=tw_123');
      expect(capturedHeaders[1].cookie).toBe('sessionid=ig_456');
      expect(capturedHeaders[2].cookie).toBe('sessionid_ss=tt_789');
      expect(capturedHeaders[3].cookie).toBe('sessionid=th_012');

      // Rotasi User-Agent menghasilkan minimal 3 string User-Agent berbeda lintas adapter
      const uniqueUas = new Set(capturedHeaders.map((h) => h.ua));
      expect(uniqueUas.size).toBeGreaterThanOrEqual(3);
      expect(res.findings).toHaveLength(4);
    });
  });
});
