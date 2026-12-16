import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  classifyFindingHeuristic,
  extractCookieHeader,
  extractCookieValue,
  extractCoreQueryTerms,
  isStructuredSocialSession,
  matchesExpandedContext,
  mergeStoredSocialSession,
  parseStoredSocialSession,
  serializeStructuredCookies,
} = require('../packages/shared/dist/index.js');

const {
  expandTermsWithBrand,
  extractSmartBrandAnchors,
  parseCompactCount,
} = require('../apps/worker/dist/scrapers/types.js');
const { computeRateLimitCooldownMs } = require('../apps/worker/dist/scrapers/account-pool.js');
const { isRelevantPlayStoreApp } = require('../apps/worker/dist/scrapers/social.adapters.js');
const { SCRAPE_WORKER_CONCURRENCY } = require('../apps/worker/dist/queues/scrape.queue.js');
const {
  buildMatchingDesktopUserAgent,
  collectFacebookFromJson,
  collectInstagramMediaFromJson,
  collectSocialCommentsFromJson,
  collectThreadsFromJson,
  collectTikTokItemsFromJson,
  collectTweetsFromJson,
  getActivePlaywrightSessionCount,
  MAX_CONCURRENT_PLAYWRIGHT_SESSIONS,
  createItemCollector,
  parseMetaJsonPayload,
} = require('../apps/worker/dist/scrapers/playwright-fallback.js');

const dummyCtx = {
  query: 'test',
  limit: 20,
  userAgent: 'TestUA',
  language: 'id',
  partialItems: [],
};

// 1. Structured V2 cookies + legacy backward compatibility
const v2Payload = serializeStructuredCookies([
  {
    name: 'auth_token',
    value: 'tok_abc123',
    domain: '.x.com',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'None',
    expires: 1893456000,
  },
  {
    name: 'ct0',
    value: 'csrf_xyz789',
    domain: '.x.com',
    path: '/',
    httpOnly: false,
    secure: true,
    sameSite: 'Lax',
    partitionKey: 'https://x.com',
  },
]);
assert.equal(isStructuredSocialSession(v2Payload), true);
const parsedV2 = parseStoredSocialSession(v2Payload, ['.x.com']);
assert.equal(parsedV2.isStructured, true);
assert.equal(parsedV2.cookies.length, 2);
assert.equal(parsedV2.cookies[0].sameSite, 'None');
assert.equal(parsedV2.cookies[0].httpOnly, true);
assert.equal(parsedV2.cookies[1].partitionKey, 'https://x.com');
assert.equal(extractCookieValue(v2Payload, 'ct0'), 'csrf_xyz789');
assert.match(extractCookieHeader(v2Payload), /auth_token=tok_abc123/);

const rotatedV2 = mergeStoredSocialSession(v2Payload, ['ct0=csrf_new999; Path=/; Secure']);
assert.equal(isStructuredSocialSession(rotatedV2), true);
assert.equal(extractCookieValue(rotatedV2, 'ct0'), 'csrf_new999');

const legacyParsed = parseStoredSocialSession('sessionid=ig_123; csrftoken=ig_csrf', ['.instagram.com']);
assert.equal(legacyParsed.isStructured, false);
assert.equal(extractCookieValue('sessionid=ig_123; csrftoken=ig_csrf', 'csrftoken'), 'ig_csrf');
assert.equal(legacyParsed.cookies.length, 2);

// 2. Compact count parsing (fixes X DOM "1.2K" -> 1 bug)
assert.equal(parseCompactCount('1.2K Likes'), 1200);
assert.equal(parseCompactCount('2,5 rb'), 2500);
assert.equal(parseCompactCount('1.4M'), 1400000);
assert.equal(parseCompactCount('3,2 jt'), 3200000);
assert.equal(parseCompactCount('12,450'), 12450);
assert.equal(parseCompactCount('485'), 485);

// 3. Account pool exponential cooldown calculation
assert.equal(computeRateLimitCooldownMs(1), 15 * 60_000);
assert.equal(computeRateLimitCooldownMs(2), 45 * 60_000);
assert.equal(computeRateLimitCooldownMs(3), 120 * 60_000);
assert.equal(computeRateLimitCooldownMs(1, 30 * 60_000), 30 * 60_000);
assert.equal(computeRateLimitCooldownMs(1, 999 * 60_000), 180 * 60_000);

// 4. X / Twitter SearchTimeline parser (TweetWithVisibilityResults + note_tweet + retweet unwrap + cycle safety)
const xCollector = createItemCollector(10, dummyCtx);
const xPayload = {
  data: {
    search_by_raw_query: {
      search_timeline: {
        timeline: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                {
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          __typename: 'TweetWithVisibilityResults',
                          tweet: {
                            rest_id: '1900000000000000001',
                            core: {
                              user_results: {
                                result: {
                                  is_blue_verified: true,
                                  legacy: { screen_name: 'ux_researcher_id' },
                                },
                              },
                            },
                            note_tweet: {
                              note_tweet_results: {
                                result: {
                                  text: 'Panjang sekali keluhan OTP gagal terus setelah update versi terbaru aplikasi ini.',
                                },
                              },
                            },
                            legacy: {
                              id_str: '1900000000000000001',
                              full_text: 'Panjang sekali keluhan OTP...',
                              favorite_count: 145,
                              retweet_count: 20,
                              quote_count: 5,
                              reply_count: 12,
                              created_at: 'Fri Dec 11 08:00:00 +0000 2026',
                              extended_entities: { media: [{ type: 'photo' }] },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  },
};
xPayload.selfCycle = xPayload; // verify WeakSet cycle safety
collectTweetsFromJson(xPayload, xCollector, 10);
assert.equal(xCollector.size, 1);
assert.equal(xCollector.items[0].externalId, 'x-1900000000000000001');
assert.equal(xCollector.items[0].author, '@ux_researcher_id');
assert.equal(xCollector.items[0].likes, 145);
assert.equal(xCollector.items[0].shares, 25);
assert.equal(xCollector.items[0].comments, 12);
assert.equal(xCollector.items[0].hasMedia, true);
assert.equal(xCollector.items[0].isVerified, true);
assert.match(xCollector.items[0].quote, /update versi terbaru/i);

// 5. TikTok __UNIVERSAL_DATA_FOR_REHYDRATION__ + /api/search/general/full/ + comments
const ttCollector = createItemCollector(10, dummyCtx);
const ttPayload = {
  __DEFAULT_SCOPE__: {
    'webapp.video-detail': {
      itemInfo: {
        itemStruct: {
          id: '7441234567890123456',
          desc: 'Cara akali error QRIS gagal scan di aplikasi dompet digital #fintech',
          createTime: '1765430000',
          author: { uniqueId: 'rizky_tech', verified: true },
          stats: { diggCount: 410, shareCount: 33, commentCount: 28 },
        },
      },
    },
  },
};
collectTikTokItemsFromJson(ttPayload, ttCollector, 10, 'qris gagal');
assert.equal(ttCollector.size, 1);
assert.equal(ttCollector.items[0].externalId, 'tt-7441234567890123456');
assert.equal(ttCollector.items[0].publishedAt, 1765430000);
assert.equal(ttCollector.items[0].interactions, 471);

const ttCommentCollector = createItemCollector(10, dummyCtx);
collectSocialCommentsFromJson(
  'tiktok',
  { comments: [{ cid: '998877', text: 'Sama banget, tiap mau bayar QRIS selalu timeout.', digg_count: 14, create_time: 1765431000, user: { unique_id: 'dina_user' } }] },
  ttCommentCollector,
  10,
  'https://www.tiktok.com/@rizky_tech/video/7441234567890123456',
  'rizky_tech'
);
assert.equal(ttCommentCollector.size, 1);
assert.equal(ttCommentCollector.items[0].externalId, 'tt-c-998877');

// 6. Instagram Polaris GraphQL + comments
const igCollector = createItemCollector(10, dummyCtx);
const igRaw = `for (;;);{"data":{"xdt_api__v1__fbsearch__topsearch_connection":{"edges":[{"node":{"code":"C9xAbCdEf12","caption":{"text":"Aplikasi sering force close saat upload foto KTP untuk verifikasi."},"like_count":82,"comment_count":19,"taken_at":1765420000,"user":{"username":"andi_ux","is_verified":false}}}]}}}`;
for (const chunk of parseMetaJsonPayload(igRaw)) {
  collectInstagramMediaFromJson(chunk, igCollector, 10);
}
assert.equal(igCollector.size, 1);
assert.equal(igCollector.items[0].externalId, 'ig-C9xAbCdEf12');
assert.equal(igCollector.items[0].likes, 82);
assert.equal(igCollector.items[0].comments, 19);

// 7. Threads Relay __bbox multi-chunk (for (;;); + NDJSON) + text_post_app_info
const thCollector = createItemCollector(10, dummyCtx);
const thMultiChunk = [
  'for (;;);{"data":{"placeholder":true}}',
  JSON.stringify({
    __bbox: {
      result: {
        data: {
          searchResults: {
            edges: [
              {
                node: {
                  thread_items: [
                    {
                      post: {
                        code: 'DG9xThreads01',
                        taken_at: 1765410000,
                        like_count: 54,
                        user: { username: 'sari_product', is_verified: true },
                        text_post_app_info: {
                          direct_reply_count: 11,
                          repost_count: 6,
                          quote_count: 2,
                          text_fragments: {
                            fragments: [
                              { plaintext: 'Kenapa tombol transfer di versi baru malah tersembunyi?' },
                            ],
                          },
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  }),
].join('\n');
for (const chunk of parseMetaJsonPayload(thMultiChunk)) {
  collectThreadsFromJson(chunk, thCollector, 10);
}
assert.equal(thCollector.size, 1);
assert.equal(thCollector.items[0].externalId, 'th-DG9xThreads01');
assert.equal(thCollector.items[0].shares, 8);
assert.equal(thCollector.items[0].comments, 11);
assert.equal(thCollector.items[0].referenceUrl, 'https://www.threads.com/@sari_product/post/DG9xThreads01');

// 8. Facebook Comet Relay multi-chunk (nested comet_sections metadata + UFI feedback + comments)
const fbCollector = createItemCollector(10, dummyCtx);
const fbMultiChunk = [
  'for (;;);{"label":"CometSearchResults_first","data":{"ok":1}}',
  JSON.stringify({
    data: {
      node: {
        comet_sections: {
          content: {
            story: {
              post_id: 'pfbid0293847561',
              actors: [{ name: 'Budi Santoso' }],
              message: {
                text: 'Sudah 3 hari saldo topup belum masuk padahal rekening sudah terpotong.',
              },
            },
          },
          context_layout: {
            story: {
              comet_sections: {
                metadata: [
                  {
                    story: {
                      creation_time: 1765400000,
                      url: 'https://www.facebook.com/budisantoso/posts/pfbid0293847561?__cft__[0]=abc&ref=search',
                    },
                  },
                ],
              },
            },
          },
          feedback: {
            story: {
              story_ufi_container: {
                story: {
                  feedback_context: {
                    feedback_target_with_context: {
                      comet_ufi_summary_and_actions_renderer: {
                        feedback: {
                          reaction_count: { count: 96 },
                          comment_rendering_instance: { comments: { total_count: 34 } },
                          share_count: { count: 12 },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }),
].join('\n');
for (const chunk of parseMetaJsonPayload(fbMultiChunk)) {
  collectFacebookFromJson(chunk, fbCollector, 10, 'saldo topup');
}
assert.equal(fbCollector.size, 1);
assert.equal(fbCollector.items[0].externalId, 'fb-pfbid0293847561');
assert.equal(fbCollector.items[0].author, '@Budi Santoso');
assert.equal(fbCollector.items[0].likes, 96);
assert.equal(fbCollector.items[0].comments, 34);
assert.equal(fbCollector.items[0].shares, 12);
assert.equal(fbCollector.items[0].publishedAt, 1765400000);
assert.equal(
  fbCollector.items[0].referenceUrl,
  'https://www.facebook.com/budisantoso/posts/pfbid0293847561'
);

const fbCommentCollector = createItemCollector(10, dummyCtx);
collectSocialCommentsFromJson(
  'facebook',
  {
    edges: [
      {
        node: {
          legacy_fbid: '1234567890',
          author: { name: 'Rina Wijaya' },
          body: { text: 'Saya juga mengalami hal yang sama sejak kemarin malam.' },
          created_time: 1765405000,
          feedback: { reaction_count: { count: 7 } },
        },
      },
    ],
  },
  fbCommentCollector,
  10,
  'https://www.facebook.com/budisantoso/posts/pfbid0293847561',
  'budisantoso'
);
assert.equal(fbCommentCollector.size, 1);
assert.equal(fbCommentCollector.items[0].externalId, 'fb-c-1234567890');
assert.equal(fbCommentCollector.items[0].likes, 7);
assert.equal(fbCommentCollector.items[0].publishedAt, 1765405000);

// 9. Smart Brand Anchor normalization & anti-false-positive relevance precision
const anchors = extractSmartBrandAnchors({
  monitoredHandles: ['@alfareza.dev', '@gojekindonesia'],
  projectTitle: 'Live Audit Gojek UXR',
});
assert.equal(anchors[0].toLowerCase(), 'gojek');
const eduBrandAnchors = extractSmartBrandAnchors({
  projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
});
assert.deepEqual(
  eduBrandAnchors,
  [],
  'Generic title words ("Mini", "Web", "Gamifikasi", "Belajar") must NOT become brandAnchors'
);
const expandedWithBrand = expandTermsWithBrand(['gojek otp tidak masuk'], anchors, 4);
assert.deepEqual(expandedWithBrand, ['gojek otp tidak masuk']);
const expandedGeneric = expandTermsWithBrand(['gagal login'], anchors, 4);
assert.equal(expandedGeneric[0].toLowerCase(), 'gojek gagal login');

const otpCore = extractCoreQueryTerms('gojek otp tidak masuk');
assert.equal(
  matchesExpandedContext('Gojek OK', otpCore, ['gojek', '@gojekindonesia']),
  false,
  'Brand-only "Gojek OK" must NOT pass specific "gojek otp tidak masuk" query'
);
assert.equal(
  matchesExpandedContext('Promo gojek makin berkurang dibanding dulu', otpCore, ['gojek']),
  false,
  'Unrelated promo complaint must NOT pass "gojek otp tidak masuk" query'
);
assert.equal(
  matchesExpandedContext('Kode verifikasi SMS Gojek tidak kunjung terkirim saat masuk akun', otpCore, ['gojek']),
  true,
  'Genuine OTP/verification synonym complaint must PASS'
);
assert.equal(
  matchesExpandedContext('kalau ada orderan masuk driver malah menjauh dan tidak diambil', otpCore, ['gojek']),
  false,
  'Generic "orderan masuk" must NOT pass OTP query'
);

const loginCore = extractCoreQueryTerms('gagal login');
assert.equal(
  matchesExpandedContext('susah dapat driver alasan nya lagi rame driver nya', loginCore, ['gojek']),
  false,
  'Unrelated "susah dapat driver" must NOT pass "gagal login"'
);
assert.equal(
  matchesExpandedContext('akun saya langsung dikeluarkan dan tidak bisa login lagi', loginCore, ['gojek']),
  true,
  'Genuine login failure review must PASS "gagal login"'
);

const lemotCore = extractCoreQueryTerms('aplikasi lemot');
assert.equal(
  matchesExpandedContext('susah dapat driver alasan nya lagi rame driver nya', lemotCore, ['gojek']),
  false,
  'Substring "lag" inside Indonesian "lagi" must NOT pass "aplikasi lemot"'
);
assert.equal(
  matchesExpandedContext('sumpah benci bgt, lelet bgt sistem nya saat dibuka', lemotCore, ['gojek']),
  true,
  'Genuine slow/lelet complaint must PASS "aplikasi lemot"'
);
const streakCore = extractCoreQueryTerms('duolingo streak hilang');
assert.equal(
  matchesExpandedContext('Mau tanya STNK nya hilang sampai 2 minggu kah?', streakCore, []),
  false,
  'Emotion modifier "hilang" alone must NOT pass "duolingo streak hilang"'
);
assert.equal(
  matchesExpandedContext('Sakitnya hilang streak duolingo ku hari ini', streakCore, []),
  true,
  'Genuine Duolingo streak loss must PASS'
);

// Play Store app relevance filter assertions
assert.equal(
  isRelevantPlayStoreApp(
    {
      appId: 'com.opera.mini.native',
      title: 'Opera Mini: Browser Web Cepat',
      summary: 'Browser ringan dan hemat kuota dengan pemblokir iklan',
    },
    {
      projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
      projectDescription: 'Belajar fokus pelajar mandiri',
      brandAnchors: [],
    }
  ),
  false,
  'Opera Mini browser must be rejected for student learning project'
);
assert.equal(
  isRelevantPlayStoreApp(
    {
      appId: 'mini.video.chat',
      title: 'Minichat – video chat acak',
      summary: 'Video chat acak ketemu teman baru secara online',
    },
    {
      projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
      projectDescription: 'Belajar fokus pelajar mandiri',
      brandAnchors: [],
    }
  ),
  false,
  'Minichat video chat must be rejected for student learning project'
);
assert.equal(
  isRelevantPlayStoreApp(
    {
      appId: 'com.duolingo',
      title: 'Duolingo: Belajar Bahasa',
      summary: 'Aplikasi belajar bahasa Inggris, Jepang, Mandarin untuk pelajar',
      genre: 'Education',
      genreId: 'EDUCATION',
    },
    {
      projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
      projectDescription: 'Belajar fokus pelajar mandiri',
      brandAnchors: [],
    }
  ),
  true,
  'Duolingo Education app must pass Play Store relevance filter'
);
assert.equal(
  isRelevantPlayStoreApp(
    {
      appId: 'com.opera.mini.native',
      title: 'Opera Mini: Browser Web Cepat',
    },
    {
      projectTitle: 'Mini Web App Gamifikasi Belajar untuk Pelajar',
      explicitAppIds: new Set(['com.opera.mini.native']),
    }
  ),
  true,
  'Explicitly targeted appId provided by researcher must still pass'
);

const nokosTriage = classifyFindingHeuristic({
  quote: 'need nokos gojek pin otp via wa fast #zonauang #zonajajan #nokos',
  source: 'X / Twitter',
});
assert.equal(nokosTriage.suggestedStatus, 'Noise / Archived');
const lagiPositiveTriage = classifyFindingHeuristic({
  quote: 'Aplikasi mantap semoga makin bagus lagi ke depannya',
  author: 'User (Gojek, Rating 5/5)',
  source: 'Play Store',
});
assert.notEqual(
  lagiPositiveTriage.suggestedStatus,
  'Pain Point',
  'Word "lagi" must NOT falsely trigger Pain Point via substring "lag"'
);

// 10. Chrome matched UA (never HeadlessChrome) & 2026 X SearchByRawQuery schema
const matchedMacUa = buildMatchingDesktopUserAgent('158.0.8127.109', 'darwin');
assert.equal(matchedMacUa.includes('Chrome/158.0.0.0'), true);
assert.equal(matchedMacUa.includes('HeadlessChrome'), false);

const x2026Collector = createItemCollector(10, dummyCtx);
collectTweetsFromJson(
  {
    data: {
      search_by_raw_query: {
        search_timeline: {
          timeline: {
            instructions: [
              {
                entries: [
                  {
                    content: {
                      content: {
                        tweet_results: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2129750007947645350',
                            core: {
                              user_results: {
                                result: {
                                  core: { screen_name: 'papiyoon9i' },
                                  verification: { is_blue_verified: true },
                                },
                              },
                            },
                            counts: {
                              favorite_count: 4203,
                              retweet_count: 358,
                              quote_count: 175,
                              reply_count: 81,
                            },
                            details: {
                              created_at_ms: 1796606945000,
                              full_text: 'Lo kacau sih @gojekindonesia setengah jam ga dpt driver',
                            },
                            media_entities2: [{ id: 'm1' }],
                            legacy: { conversation_id_str: '2129750007947645350' },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
  x2026Collector,
  10
);
assert.equal(x2026Collector.size, 1);
assert.equal(x2026Collector.items[0].author, '@papiyoon9i');
assert.equal(x2026Collector.items[0].likes, 4203);
assert.equal(x2026Collector.items[0].shares, 533);
assert.equal(x2026Collector.items[0].comments, 81);
assert.equal(x2026Collector.items[0].isVerified, true);
assert.equal(x2026Collector.items[0].hasMedia, true);
assert.equal(x2026Collector.items[0].publishedAt, new Date(1796606945000).toISOString());

// 13. Bounded sequential worker & Playwright concurrency guards
assert.ok(SCRAPE_WORKER_CONCURRENCY >= 1 && SCRAPE_WORKER_CONCURRENCY <= 2);
assert.equal(SCRAPE_WORKER_CONCURRENCY, 1);
assert.ok(MAX_CONCURRENT_PLAYWRIGHT_SESSIONS >= 1 && MAX_CONCURRENT_PLAYWRIGHT_SESSIONS <= 2);
assert.equal(MAX_CONCURRENT_PLAYWRIGHT_SESSIONS, 1);
assert.equal(getActivePlaywrightSessionCount(), 0);

// 14. Remote login ("Login di Browser Server"): input validation, navigation
// allowlist, auth-cookie detection, and the shared Playwright slot.
{
  const {
    hasRemoteLoginAuthCookie,
    isRemoteLoginNavigationAllowed,
    REMOTE_LOGIN_SESSION_TIMEOUT_MS,
    sanitizeRemoteLoginInput,
  } = require('../packages/shared/dist/index.js');
  const {
    acquirePlaywrightSlot,
    releasePlaywrightSlot,
  } = require('../apps/worker/dist/scrapers/playwright-fallback.js');

  assert.equal(REMOTE_LOGIN_SESSION_TIMEOUT_MS, 180_000);

  assert.deepEqual(
    sanitizeRemoteLoginInput({ type: 'mouse', action: 'down', x: 5000, y: -3, button: 'left', clickCount: 9 }),
    { type: 'mouse', action: 'down', x: 1024, y: 0, button: 'left', clickCount: 3 }
  );
  assert.equal(sanitizeRemoteLoginInput({ type: 'mouse', action: 'drag', x: 1, y: 1 }), null);
  assert.deepEqual(sanitizeRemoteLoginInput({ type: 'text', text: 'pa\u0000ss' }), { type: 'text', text: 'pass' });
  assert.equal(sanitizeRemoteLoginInput({ type: 'text', text: 'x'.repeat(600) }), null);
  assert.deepEqual(sanitizeRemoteLoginInput({ type: 'key', key: 'Enter' }), { type: 'key', key: 'Enter' });
  assert.equal(sanitizeRemoteLoginInput({ type: 'key', key: 'Control+l' }), null);
  assert.equal(sanitizeRemoteLoginInput({ type: 'cancel' }), null);

  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'https://x.com/i/flow/login'), true);
  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'https://accounts.google.com/o/oauth2'), true);
  assert.equal(isRemoteLoginNavigationAllowed('instagram', 'https://www.instagram.com/accounts/login/'), true);
  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'https://evil.example.com/'), false);
  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'http://x.com/'), false);
  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'https://127.0.0.1:4000/api'), false);
  assert.equal(isRemoteLoginNavigationAllowed('twitter', 'https://x.com.evil.io/'), false);

  assert.equal(hasRemoteLoginAuthCookie('twitter', [{ name: 'ct0', value: 'a' }]), false);
  assert.equal(hasRemoteLoginAuthCookie('twitter', [{ name: 'auth_token', value: 'a' }]), true);
  assert.equal(hasRemoteLoginAuthCookie('instagram', [{ name: 'sessionid', value: 'a' }]), true);
  assert.equal(hasRemoteLoginAuthCookie('facebook', [{ name: 'c_user', value: '1' }]), false);

  // A held slot (e.g. a running scrape) makes a remote login wait, and the
  // wait aborts cleanly instead of launching a second browser.
  await acquirePlaywrightSlot();
  assert.equal(getActivePlaywrightSessionCount(), 1);
  const ctrl = new AbortController();
  const waiting = acquirePlaywrightSlot(ctrl.signal);
  setTimeout(() => ctrl.abort(), 20);
  await assert.rejects(waiting);
  assert.equal(getActivePlaywrightSessionCount(), 1);
  releasePlaywrightSlot();
  assert.equal(getActivePlaywrightSessionCount(), 0);
}

console.log('[verify-scrapers] All offline scraper parser, cookie V2, cooldown & metric assertions passed.');
