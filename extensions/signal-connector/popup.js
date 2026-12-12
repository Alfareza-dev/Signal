const PLATFORMS = [
  {
    key: 'tiktok',
    name: 'TikTok',
    domains: ['tiktok.com'],
    probeUrls: ['https://www.tiktok.com/'],
    origins: ['https://*.tiktok.com/*'],
    primaryKeys: ['sessionid', 'sid_tt'],
    sessionCookieKeys: [
      'sessionid',
      'sid_tt',
      'sessionid_ss',
      'msToken',
      'ttwid',
      'odin_tt',
      'passport_csrf_token',
    ],
    loginUrl: 'https://www.tiktok.com/login',
  },
  {
    key: 'instagram',
    name: 'Instagram',
    domains: ['instagram.com'],
    probeUrls: ['https://www.instagram.com/'],
    origins: ['https://*.instagram.com/*'],
    primaryKeys: ['sessionid'],
    sessionCookieKeys: [
      'sessionid',
      'ds_user_id',
      'csrftoken',
      'rur',
      'mid',
      'ig_did',
      'datr',
    ],
    loginUrl: 'https://www.instagram.com/accounts/login/',
  },
  {
    key: 'twitter',
    name: 'X / Twitter',
    domains: ['x.com', 'twitter.com'],
    probeUrls: ['https://x.com/', 'https://twitter.com/'],
    origins: ['https://*.x.com/*', 'https://*.twitter.com/*'],
    primaryKeys: ['auth_token', 'ct0'],
    sessionCookieKeys: ['auth_token', 'ct0', 'twid', 'kdt', 'guest_id'],
    requireAllPrimary: true,
    loginUrl: 'https://x.com/i/flow/login',
  },
  {
    key: 'threads',
    name: 'Threads',
    domains: ['threads.com', 'threads.net', 'instagram.com'],
    probeUrls: ['https://www.threads.com/', 'https://www.threads.net/'],
    origins: ['https://*.threads.com/*', 'https://*.threads.net/*', 'https://*.instagram.com/*'],
    primaryKeys: ['sessionid'],
    sessionCookieKeys: [
      'sessionid',
      'ds_user_id',
      'csrftoken',
      'ig_did',
      'mid',
      'rur',
    ],
    loginUrl: 'https://www.threads.com/login',
  },
  {
    key: 'facebook',
    name: 'Facebook',
    domains: ['facebook.com', 'fb.com'],
    probeUrls: [
      'https://www.facebook.com/',
      'https://web.facebook.com/',
      'https://m.facebook.com/',
      'https://fb.com/',
    ],
    origins: ['https://*.facebook.com/*', 'https://*.fb.com/*'],
    primaryKeys: ['c_user', 'xs'],
    sessionCookieKeys: ['c_user', 'i_user', 'xs', 'datr', 'fr', 'sb'],
    requireAllPrimary: true,
    loginUrl: 'https://www.facebook.com/login',
  },
];

const STORAGE_KEY = 'signal_connector_config_v1';

const state = {
  apiBase: 'http://localhost:4000/api/v1',
  jwt: '',
  workspaceOrigin: '',
  cookieMap: {},
  signalSessions: {}, // { [key]: boolean } from GET /settings
  signalAccounts: {}, // { [key]: Array<{ id, label, status, active, hasSession }> }
  targetAccountByPlatform: {}, // { [key]: string } accountId or '__new__'
  customLabelByPlatform: {}, // { [key]: string }
  signalVerify: {}, // { [key]: 'unknown' | 'valid' | 'revoked' }
  busyKey: null,
  syncAllProgress: null,
};

const el = {
  serverBadge: document.getElementById('serverBadge'),
  serverSummary: document.getElementById('serverSummary'),
  serverConfigDetails: document.getElementById('serverConfigDetails'),
  apiBaseInput: document.getElementById('apiBaseInput'),
  jwtInput: document.getElementById('jwtInput'),
  detectBtn: document.getElementById('detectBtn'),
  saveServerBtn: document.getElementById('saveServerBtn'),
  globalNotice: document.getElementById('globalNotice'),
  platformList: document.getElementById('platformList'),
  syncAllBtn: document.getElementById('syncAllBtn'),
};

function showNotice(type, message) {
  if (!message) {
    el.globalNotice.className = 'notice hidden';
    el.globalNotice.textContent = '';
    return;
  }
  el.globalNotice.className = `notice ${type}`;
  el.globalNotice.textContent = message;
}

function normalizeApiBase(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return 'http://localhost:4000/api/v1';
  if (clean.endsWith('/api/v1')) return clean;
  return `${clean}/api/v1`;
}

async function loadSavedConfig() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const cfg = stored?.[STORAGE_KEY];
  if (cfg) {
    if (cfg.apiBase) state.apiBase = normalizeApiBase(cfg.apiBase);
    if (cfg.jwt) state.jwt = cfg.jwt;
    if (cfg.workspaceOrigin) state.workspaceOrigin = cfg.workspaceOrigin;
  }
}

async function saveConfig() {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      apiBase: state.apiBase,
      jwt: state.jwt,
      workspaceOrigin: state.workspaceOrigin,
    },
  });
}

async function detectOpenSignalTab() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !tab.url) continue;
      if (!/^https?:\/\//i.test(tab.url)) continue;
      if (
        /^(https?:\/\/)?(?:www\.|m\.|web\.)?(tiktok\.com|instagram\.com|x\.com|twitter\.com|threads\.(net|com)|facebook\.com|fb\.com)/i.test(
          tab.url
        )
      ) {
        continue;
      }

      try {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const jwt =
              localStorage.getItem('signal_uxr_jwt_v1') ||
              sessionStorage.getItem('signal_uxr_jwt_v1') ||
              '';
            const apiBase = localStorage.getItem('signal_api_base_v1') || '';
            return {
              jwt,
              apiBase,
              origin: window.location.origin,
            };
          },
        });

        if (result && result.jwt) {
          state.jwt = result.jwt;
          state.workspaceOrigin = result.origin || '';
          if (result.apiBase) {
            state.apiBase = normalizeApiBase(result.apiBase);
          } else if (result.origin) {
            state.apiBase = result.origin.includes(':3000')
              ? `${result.origin.replace(':3000', ':4000')}/api/v1`
              : `${result.origin}/api/v1`;
          }
          await saveConfig();
          return true;
        }
      } catch {
        // Tab not accessible or not Signal
      }
    }
  } catch {
    // Ignore tabs query failure
  }
  return false;
}

function updateServerUi() {
  el.apiBaseInput.value = state.apiBase;
  el.jwtInput.value = state.jwt;

  if (state.jwt) {
    el.serverBadge.className = 'badge badge-ok';
    el.serverBadge.textContent = 'Connected';
    el.serverSummary.textContent = state.apiBase;
  } else {
    el.serverBadge.className = 'badge badge-warn';
    el.serverBadge.textContent = 'Not Logged In';
    el.serverSummary.textContent = 'Buka tab Signal, lalu klik Auto-Detect.';
  }
}

function isDomainMatch(cookieDomain, targetDomains) {
  const clean = String(cookieDomain || '').replace(/^\./, '').toLowerCase();
  if (!clean) return false;
  return targetDomains.some((d) => clean === d || clean.endsWith(`.${d}`));
}

function isUsableCookieValue(name, value) {
  const v = String(value || '').trim();
  if (!v || v.toLowerCase() === 'deleted' || v === '""') return false;
  if ((name === 'c_user' || name === 'i_user') && v === '0') return false;
  return true;
}

function shouldPreferCookie(existing, candidate) {
  if (!existing) return true;
  // Prefer unpartitioned root cookies over partitioned duplicates, and longer/later expiry values
  const existingPart = Boolean(existing.partitionKey);
  const candidatePart = Boolean(candidate.partitionKey);
  if (existingPart !== candidatePart) return !candidatePart;
  if ((candidate.expirationDate || 0) > (existing.expirationDate || 0)) {
    return true;
  }
  return false;
}

async function safeGetCookies(query) {
  try {
    const list = await chrome.cookies.getAll(query);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function readOpenTabContext(platform) {
  const tabUrls = [];
  const tabStoreIds = new Set();
  const docCookies = new Map();

  try {
    const [tabs, stores] = await Promise.all([
      chrome.tabs?.query ? chrome.tabs.query({}) : Promise.resolve([]),
      chrome.cookies?.getAllCookieStores
        ? chrome.cookies.getAllCookieStores()
        : Promise.resolve([]),
    ]);

    const matchingTabs = (tabs || []).filter((t) => {
      if (!t?.url || !/^https?:\/\//i.test(t.url)) return false;
      try {
        const host = new URL(t.url).hostname.toLowerCase();
        return isDomainMatch(host, platform.domains);
      } catch {
        return false;
      }
    });

    for (const t of matchingTabs) {
      tabUrls.push(t.url);
      if (t.cookieStoreId) tabStoreIds.add(t.cookieStoreId);
      for (const st of stores || []) {
        if (Array.isArray(st.tabIds) && st.tabIds.includes(t.id)) {
          tabStoreIds.add(st.id);
        }
      }
    }

    // Read document.cookie on active matching tab as a fallback diagnostic / non-HttpOnly source
    const primaryTab =
      matchingTabs.find((t) => t.active) || matchingTabs[0] || null;
    if (primaryTab?.id && chrome.scripting?.executeScript) {
      try {
        const res = await chrome.scripting.executeScript({
          target: { tabId: primaryTab.id },
          func: () => document.cookie || '',
        });
        const rawDocCookie = res?.[0]?.result || '';
        for (const pair of String(rawDocCookie).split(';')) {
          const idx = pair.indexOf('=');
          if (idx <= 0) continue;
          const k = pair.slice(0, idx).trim();
          const v = pair.slice(idx + 1).trim();
          if (k && isUsableCookieValue(k, v)) {
            docCookies.set(k, v);
          }
        }
      } catch {
        // Ignore script injection failure
      }
    }
  } catch {
    // Ignore tabs inspection error
  }

  return { tabUrls, tabStoreIds, docCookies };
}

async function checkPlatformPermission(platform) {
  if (!chrome.permissions?.contains || !Array.isArray(platform.origins)) {
    return true;
  }
  try {
    for (const origin of platform.origins) {
      const ok = await chrome.permissions.contains({ origins: [origin] });
      if (ok) return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function requestPlatformPermission(platform) {
  if (!chrome.permissions?.request || !Array.isArray(platform.origins)) {
    return true;
  }
  try {
    return await chrome.permissions.request({ origins: platform.origins });
  } catch {
    return false;
  }
}

async function readPlatformCookies(platform) {
  const [hasPermission, tabCtx, stores] = await Promise.all([
    checkPlatformPermission(platform),
    readOpenTabContext(platform),
    chrome.cookies?.getAllCookieStores
      ? chrome.cookies.getAllCookieStores().catch(() => [])
      : Promise.resolve([]),
  ]);

  const allCookies = [];
  const storeIds = new Set(['0']);
  for (const sid of tabCtx.tabStoreIds) storeIds.add(sid);
  for (const st of stores || []) {
    if (st?.id) storeIds.add(st.id);
  }

  const queries = [];
  for (const storeId of storeIds) {
    queries.push({ storeId });
    queries.push({ storeId, partitionKey: {} });
    for (const domain of platform.domains) {
      const bare = domain.replace(/^\./, '');
      queries.push({ domain: bare, storeId });
      queries.push({ domain: `.${bare}`, storeId });
      queries.push({ domain: bare, storeId, partitionKey: {} });
      queries.push({ domain: `.${bare}`, storeId, partitionKey: {} });
    }
  }

  const probeUrls = Array.from(
    new Set([...(tabCtx.tabUrls || []), ...(platform.probeUrls || [])])
  );
  for (const url of probeUrls) {
    queries.push({ url });
    queries.push({ url, partitionKey: {} });
  }

  const batches = await Promise.all(queries.map((q) => safeGetCookies(q)));
  for (const list of batches) {
    for (const item of list) {
      if (
        item &&
        item.name &&
        isUsableCookieValue(item.name, item.value) &&
        isDomainMatch(item.domain, platform.domains)
      ) {
        allCookies.push(item);
      }
    }
  }

  const chosenByName = new Map();
  for (const ck of allCookies) {
    const existing = chosenByName.get(ck.name);
    if (shouldPreferCookie(existing, ck)) {
      chosenByName.set(ck.name, ck);
    }
  }

  const deduped = new Map();
  for (const [k, ck] of chosenByName.entries()) {
    deduped.set(k, ck.value);
  }
  // Merge non-HttpOnly cookies from open tab document.cookie if missing
  for (const [k, v] of tabCtx.docCookies.entries()) {
    if (!deduped.has(k)) {
      deduped.set(k, v);
    }
  }

  const missingPrimaryKeys = platform.primaryKeys.filter(
    (k) => !Boolean(deduped.get(k))
  );
  const hasAnyPrimary = platform.primaryKeys.some((k) =>
    Boolean(deduped.get(k))
  );
  const hasAuth = platform.requireAllPrimary
    ? missingPrimaryKeys.length === 0
    : hasAnyPrimary;

  const priorityKeys = platform.sessionCookieKeys || platform.primaryKeys || [];
  const orderedEntries = [];
  for (const key of priorityKeys) {
    if (deduped.has(key)) {
      orderedEntries.push([key, deduped.get(key)]);
    }
  }
  for (const [k, v] of deduped.entries()) {
    if (!priorityKeys.includes(k)) {
      orderedEntries.push([k, v]);
    }
  }

  const mapChromeSameSite = (raw) => {
    const val = String(raw || '').toLowerCase();
    if (val === 'no_restriction' || val === 'none') return 'None';
    if (val === 'strict') return 'Strict';
    return 'Lax';
  };

  const defaultExpires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const structuredRecords = [];
  const seenRecordKeys = new Set();
  const pushStructured = (rec) => {
    const key = `${rec.domain.toLowerCase()}:${rec.path}:${rec.name}`;
    if (seenRecordKeys.has(key)) return;
    seenRecordKeys.add(key);
    structuredRecords.push(rec);
  };

  // Preserve full Chrome cookie attributes per domain (domain, path, httpOnly, secure, sameSite, expires)
  for (const ck of allCookies) {
    if (!ck?.name || !ck?.value || !ck?.domain) continue;
    const sameSite = mapChromeSameSite(ck.sameSite);
    pushStructured({
      name: ck.name,
      value: ck.value,
      domain: ck.domain,
      path: ck.path || '/',
      expires:
        typeof ck.expirationDate === 'number' && ck.expirationDate > 0
          ? Math.floor(ck.expirationDate)
          : defaultExpires,
      httpOnly: Boolean(ck.httpOnly),
      secure: sameSite === 'None' ? true : ck.secure !== false,
      sameSite,
      ...(ck.partitionKey?.topLevelSite
        ? { partitionKey: ck.partitionKey.topLevelSite }
        : {}),
    });
  }

  for (const [k, v] of tabCtx.docCookies.entries()) {
    if (!chosenByName.has(k)) {
      pushStructured({
        name: k,
        value: v,
        domain: `.${platform.domains[0]}`,
        path: '/',
        expires: defaultExpires,
        httpOnly: false,
        secure: true,
        sameSite: 'Lax',
      });
    }
  }

  const cookieHeader = orderedEntries.map(([k, v]) => `${k}=${v}`).join('; ');
  const structuredPayload =
    structuredRecords.length > 0
      ? `SIGNAL_COOKIES_V2:${JSON.stringify({ v: 2, cookies: structuredRecords })}`
      : cookieHeader;

  return {
    hasAuth,
    hasPermission,
    hasPartialAuth: !hasAuth && hasAnyPrimary,
    missingPrimaryKeys,
    hasOpenTab: tabCtx.tabUrls.length > 0,
    cookieHeader,
    structuredPayload,
    cookieCount: deduped.size,
  };
}

async function fetchSignalSettingsStatus() {
  if (!state.jwt) return;
  try {
    const apiBase = normalizeApiBase(state.apiBase);
    const [settingsRes, accountsRes] = await Promise.all([
      fetch(`${apiBase}/settings`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${state.jwt}` },
      }),
      fetch(`${apiBase}/settings/social-accounts`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${state.jwt}` },
      }).catch(() => null),
    ]);

    if (settingsRes.ok) {
      const settings = await settingsRes.json();
      const cookies = settings?.sessionCookies || {};
      for (const p of PLATFORMS) {
        state.signalSessions[p.key] = Boolean(
          cookies[p.key] && String(cookies[p.key]).trim().length > 0
        );
      }
    }

    if (accountsRes && accountsRes.ok) {
      const rows = await accountsRes.json();
      const grouped = {};
      for (const p of PLATFORMS) grouped[p.key] = [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row && row.platform && grouped[row.platform]) {
            grouped[row.platform].push(row);
          }
        }
      }
      state.signalAccounts = grouped;
      for (const p of PLATFORMS) {
        const list = grouped[p.key] || [];
        const currentTarget = state.targetAccountByPlatform[p.key];
        const stillExists =
          currentTarget === '__new__' ||
          list.some((acc) => acc.id === currentTarget);
        if (!stillExists) {
          state.targetAccountByPlatform[p.key] =
            list[0]?.id || '__new__';
        }
        const activeCount = list.filter(
          (acc) => acc.active && acc.status === 'active' && acc.hasSession
        ).length;
        if (list.length > 0) {
          state.signalSessions[p.key] = activeCount > 0;
        }
      }
    }
  } catch {
    // ignore background status check errors
  }
}

async function testSignalSession(platformKey, silent = false) {
  if (!state.jwt) return null;
  if (!silent) {
    state.busyKey = platformKey;
    renderPlatforms();
  }
  try {
    const selectedTarget = state.targetAccountByPlatform[platformKey];
    const selectedAccountId =
      selectedTarget && selectedTarget !== '__new__' ? selectedTarget : '';
    const testUrl = selectedAccountId
      ? `${normalizeApiBase(state.apiBase)}/settings/social-test/${platformKey}?accountId=${encodeURIComponent(selectedAccountId)}`
      : `${normalizeApiBase(state.apiBase)}/settings/social-test/${platformKey}`;
    const testRes = await fetch(
      testUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.jwt}`,
        },
        signal: AbortSignal.timeout(15000),
      }
    );
    const data = await testRes.json().catch(() => ({}));
    if (testRes.ok && data.ok) {
      state.signalVerify[platformKey] = 'valid';
      if (!silent) {
        showNotice('ok', data.message || `Sesi ${platformKey} aktif.`);
      }
      return true;
    }
    state.signalVerify[platformKey] = 'revoked';
    if (!silent) {
      showNotice(
        'error',
        data.message ||
          `Sesi ${platformKey} berakhir. Klik Re-login untuk masuk ulang.`
      );
    }
    return false;
  } catch (err) {
    if (!silent) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Gagal menguji sesi ke server Signal.'
      );
    }
    return null;
  } finally {
    if (!silent) {
      state.busyKey = null;
      renderPlatforms();
    }
  }
}

async function resetBrowserSessionAndOpenLogin(platform) {
  state.busyKey = platform.key;
  renderPlatforms();
  showNotice(
    'info',
    `Membersihkan sesi lama ${platform.name} di Chrome & membuka laman login resmi...`
  );
  try {
    // Clear auth cookies on that domain so user can cleanly sign in again if revoked
    for (const domain of platform.domains) {
      if (platform.key === 'threads' && domain === 'instagram.com') continue;
      const list = await chrome.cookies.getAll({ domain });
      for (const ck of list) {
        if (platform.primaryKeys.includes(ck.name)) {
          const cleanHost = ck.domain.replace(/^\./, '');
          const url = `http${ck.secure ? 's' : ''}://${cleanHost}${ck.path || '/'}`;
          await chrome.cookies.remove({ url, name: ck.name }).catch(() => {});
        }
      }
    }
    state.signalVerify[platform.key] = 'unknown';
    await refreshCookies();
    await chrome.tabs.create({ url: platform.loginUrl });
    showNotice(
      'info',
      `Re-login di tab ${platform.name}, lalu klik Sync.`
    );
  } finally {
    state.busyKey = null;
    renderPlatforms();
  }
}

async function refreshCookies() {
  for (const platform of PLATFORMS) {
    state.cookieMap[platform.key] = await readPlatformCookies(platform);
  }
  renderPlatforms();
}

async function pushPlatformSession(platformKey) {
  const platform = PLATFORMS.find((p) => p.key === platformKey);
  const info = state.cookieMap[platformKey];
  if (!platform || !info || !info.hasAuth) {
    showNotice(
      'error',
      `Anda belum login ke ${platform?.name || platformKey} di Chrome.`
    );
    return false;
  }

  if (!state.jwt) {
    const detected = await detectOpenSignalTab();
    updateServerUi();
    if (!detected) {
      el.serverConfigDetails.open = true;
      showNotice(
        'error',
        'Sesi Signal belum terdeteksi. Buka tab Signal lalu klik Auto-Detect.'
      );
      return false;
    }
  }

  state.busyKey = platformKey;
  state.signalVerify[platformKey] = 'unknown';
  renderPlatforms();
  showNotice('info', `Menyinkronkan sesi ${platform.name} ke Signal...`);

  try {
    const selectedTarget = state.targetAccountByPlatform[platformKey];
    const selectedAccountId =
      selectedTarget && selectedTarget !== '__new__'
        ? selectedTarget
        : undefined;
    const customLabel = (state.customLabelByPlatform[platformKey] || '').trim();
    const res = await fetch(
      `${normalizeApiBase(state.apiBase)}/settings/social-connect`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.jwt}`,
        },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          platform: platform.key,
          mode: 'manual_cookie',
          accountId: selectedAccountId,
          label: !selectedAccountId && customLabel ? customLabel : undefined,
          manualCookie: info.structuredPayload || info.cookieHeader,
        }),
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || `Server Signal membalas HTTP ${res.status}.`);
    }
    if (data.status && data.status !== 'connected') {
      throw new Error(data.message || `Gagal menghubungkan ${platform.name}.`);
    }

    if (data.account?.id) {
      state.targetAccountByPlatform[platform.key] = data.account.id;
      state.customLabelByPlatform[platform.key] = '';
    }
    await fetchSignalSettingsStatus();
    state.signalSessions[platform.key] = true;
    const isAlive = await testSignalSession(platform.key, true);

    if (isAlive === false) {
      showNotice(
        'error',
        `Sesi ${platform.name} di Chrome berakhir. Klik Re-login.`
      );
      return false;
    }

    showNotice(
      'ok',
      `${platform.name} synced. Cek kembali di Pengaturan Signal.`
    );
    return true;
  } catch (err) {
    showNotice(
      'error',
      err instanceof Error
        ? err.message
        : `Gagal mengirim sesi ${platform.name} ke Signal API.`
    );
    return false;
  } finally {
    state.busyKey = null;
    renderPlatforms();
  }
}

function renderPlatforms() {
  el.platformList.innerHTML = '';
  let syncableCount = 0;

  for (const platform of PLATFORMS) {
    const info = state.cookieMap[platform.key] || { hasAuth: false, cookieCount: 0 };
    const accounts = state.signalAccounts[platform.key] || [];
    const activeAccountsCount = accounts.filter(
      (acc) => acc.active && acc.status === 'active' && acc.hasSession
    ).length;
    const inSignal =
      accounts.length > 0
        ? activeAccountsCount > 0
        : Boolean(state.signalSessions[platform.key]);
    const verifyState = state.signalVerify[platform.key] || 'unknown';

    if (info.hasAuth) syncableCount += 1;

    const row = document.createElement('div');
    row.className = 'card platform-item';

    const top = document.createElement('div');
    top.className = 'platform-top';

    const title = document.createElement('div');
    title.className = 'platform-name';
    title.textContent =
      accounts.length > 0
        ? `${platform.name} (${activeAccountsCount}/${accounts.length})`
        : platform.name;

    const badge = document.createElement('span');
    if (!info.hasPermission && !info.hasAuth) {
      badge.className = 'badge badge-warn';
      badge.textContent = 'Need Access';
    } else if (verifyState === 'revoked') {
      badge.className = 'badge badge-err';
      badge.textContent = 'Expired';
    } else if (inSignal && info.hasAuth) {
      badge.className = 'badge badge-ok';
      badge.textContent = 'Connected';
    } else if (inSignal && !info.hasAuth) {
      badge.className = 'badge badge-warn';
      badge.textContent = 'Chrome Logout';
    } else if (info.hasAuth) {
      badge.className = 'badge badge-info';
      badge.textContent = 'Ready to Sync';
    } else if (info.hasPartialAuth) {
      badge.className = 'badge badge-warn';
      badge.textContent = 'Incomplete';
    } else {
      badge.className = 'badge badge-idle';
      badge.textContent = 'Not Logged In';
    }

    top.appendChild(title);
    top.appendChild(badge);
    row.appendChild(top);

    const status = document.createElement('p');
    status.className = 'platform-status';
    if (!info.hasPermission && !info.hasAuth) {
      status.textContent = `Izinkan akses cookie ${platform.domains[0]} di Chrome.`;
    } else if (verifyState === 'revoked') {
      status.textContent = 'Sesi berakhir. Klik Re-login untuk masuk ulang.';
    } else if (inSignal && info.hasAuth) {
      status.textContent = 'Synced';
    } else if (inSignal && !info.hasAuth) {
      status.textContent = info.hasPartialAuth
        ? `Cookie ${info.missingPrimaryKeys.join(', ')} belum terbaca. Klik Re-login.`
        : 'Chrome logout. Klik Test atau Re-login.';
    } else if (info.hasAuth) {
      status.textContent = 'Login di Chrome, siap disinkronkan.';
    } else if (info.hasPartialAuth) {
      status.textContent = `Cookie ${info.missingPrimaryKeys.join(', ')} belum terbaca. Refresh ${platform.domains[0]} atau Re-login.`;
    } else {
      status.textContent = `Login di ${platform.domains[0]}`;
    }
    row.appendChild(status);

    if (state.jwt && (info.hasAuth || accounts.length > 0)) {
      const slotRow = document.createElement('div');
      slotRow.className = 'slot-row';

      const selectedVal =
        state.targetAccountByPlatform[platform.key] ||
        accounts[0]?.id ||
        '__new__';

      const select = document.createElement('select');
      select.className = 'slot-select';
      select.disabled = state.busyKey !== null;

      for (const acc of accounts) {
        const opt = document.createElement('option');
        opt.value = acc.id;
        const stText =
          !acc.active || acc.status === 'disabled'
            ? 'Paused'
            : acc.status === 'active'
            ? 'Active'
            : 'Not Logged In';
        opt.textContent = `${acc.label} (${stText})`;
        select.appendChild(opt);
      }

      const newOpt = document.createElement('option');
      newOpt.value = '__new__';
      newOpt.textContent = '+ Akun Baru';
      select.appendChild(newOpt);
      select.value = selectedVal;

      select.addEventListener('change', () => {
        state.targetAccountByPlatform[platform.key] = select.value;
        renderPlatforms();
      });
      slotRow.appendChild(select);

      if (selectedVal === '__new__' && info.hasAuth) {
        const labelInput = document.createElement('input');
        labelInput.type = 'text';
        labelInput.className = 'slot-input';
        labelInput.placeholder = 'Auto @username (opsional)';
        labelInput.value = state.customLabelByPlatform[platform.key] || '';
        labelInput.disabled = state.busyKey !== null;
        labelInput.addEventListener('input', () => {
          state.customLabelByPlatform[platform.key] = labelInput.value;
        });
        slotRow.appendChild(labelInput);
      }

      row.appendChild(slotRow);
    }

    const actions = document.createElement('div');
    actions.className = 'platform-actions';

    if (verifyState === 'revoked') {
      const reloginBtn = document.createElement('button');
      reloginBtn.type = 'button';
      reloginBtn.className = 'btn btn-primary btn-xs';
      reloginBtn.disabled = state.busyKey !== null;
      reloginBtn.textContent = 'Re-login';
      reloginBtn.addEventListener('click', () => {
        void resetBrowserSessionAndOpenLogin(platform);
      });
      actions.appendChild(reloginBtn);

      if (info.hasAuth) {
        const retrySyncBtn = document.createElement('button');
        retrySyncBtn.type = 'button';
        retrySyncBtn.className = 'btn btn-secondary btn-xs';
        retrySyncBtn.disabled = state.busyKey !== null;
        retrySyncBtn.textContent =
          state.busyKey === platform.key ? 'Syncing...' : 'Sync';
        retrySyncBtn.addEventListener('click', () => {
          void pushPlatformSession(platform.key);
        });
        actions.appendChild(retrySyncBtn);
      }
    } else if (info.hasAuth) {
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = inSignal
        ? 'btn btn-secondary btn-xs'
        : 'btn btn-primary btn-xs';
      syncBtn.disabled = state.busyKey !== null;
      syncBtn.textContent =
        state.busyKey === platform.key ? 'Syncing...' : 'Sync';
      syncBtn.addEventListener('click', () => {
        void pushPlatformSession(platform.key);
      });
      actions.appendChild(syncBtn);

      if (inSignal) {
        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'btn btn-secondary btn-xs';
        testBtn.disabled = state.busyKey !== null || !state.jwt;
        testBtn.textContent =
          state.busyKey === platform.key ? 'Testing...' : 'Test';
        testBtn.addEventListener('click', () => {
          void testSignalSession(platform.key, false);
        });
        actions.appendChild(testBtn);
      }

      const reloginBtn = document.createElement('button');
      reloginBtn.type = 'button';
      reloginBtn.className = 'btn btn-secondary btn-xs';
      reloginBtn.disabled = state.busyKey !== null;
      reloginBtn.textContent = 'Re-login';
      reloginBtn.title = 'Hapus sesi Chrome lama dan buka laman login resmi';
      reloginBtn.addEventListener('click', () => {
        void resetBrowserSessionAndOpenLogin(platform);
      });
      actions.appendChild(reloginBtn);
    } else {
      if (!info.hasPermission) {
        const allowBtn = document.createElement('button');
        allowBtn.type = 'button';
        allowBtn.className = 'btn btn-primary btn-xs';
        allowBtn.disabled = state.busyKey !== null;
        allowBtn.textContent = 'Allow Access';
        allowBtn.addEventListener('click', async () => {
          const granted = await requestPlatformPermission(platform);
          await refreshCookies();
          if (!granted) {
            showNotice(
              'error',
              `Aktifkan akses situs ${platform.domains[0]} untuk Signal Connector di pengaturan ekstensi Chrome.`
            );
          }
        });
        actions.appendChild(allowBtn);
      }

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-secondary btn-xs';
      openBtn.disabled = state.busyKey !== null;
      openBtn.textContent = inSignal || info.hasPartialAuth ? 'Re-login' : 'Open';
      openBtn.addEventListener('click', () => {
        if (inSignal || info.hasPartialAuth) {
          void resetBrowserSessionAndOpenLogin(platform);
        } else {
          void chrome.tabs.create({ url: platform.loginUrl });
        }
      });
      actions.appendChild(openBtn);

      if (inSignal) {
        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'btn btn-secondary btn-xs';
        testBtn.disabled = state.busyKey !== null || !state.jwt;
        testBtn.textContent =
          state.busyKey === platform.key ? 'Testing...' : 'Test';
        testBtn.addEventListener('click', () => {
          void testSignalSession(platform.key, false);
        });
        actions.appendChild(testBtn);
      }
    }

    row.appendChild(actions);
    el.platformList.appendChild(row);
  }

  el.syncAllBtn.disabled =
    syncableCount === 0 ||
    state.busyKey !== null ||
    state.syncAllProgress !== null;
  if (state.syncAllProgress) {
    el.syncAllBtn.textContent = `Menyinkronkan (${state.syncAllProgress})...`;
  } else {
    el.syncAllBtn.textContent =
      syncableCount > 0
        ? `Sync ${syncableCount} Akun ke Signal`
        : 'Login Akun Sosial Dulu';
  }
}

el.detectBtn.addEventListener('click', async () => {
  const found = await detectOpenSignalTab();
  await fetchSignalSettingsStatus();
  updateServerUi();
  renderPlatforms();
  if (found) {
    showNotice('ok', `Tab Signal terdeteksi (${state.apiBase}).`);
  } else {
    el.serverConfigDetails.open = true;
    showNotice(
      'error',
      'Tab Signal yang sudah login belum ditemukan. Pastikan Anda sudah membuka & login ke Signal di Chrome.'
    );
  }
});

el.saveServerBtn.addEventListener('click', async () => {
  state.apiBase = normalizeApiBase(el.apiBaseInput.value);
  state.jwt = el.jwtInput.value.trim();
  await saveConfig();
  await fetchSignalSettingsStatus();
  updateServerUi();
  renderPlatforms();
  showNotice('ok', 'Pengaturan server Signal disimpan.');
});

el.syncAllBtn.addEventListener('click', async () => {
  const ready = PLATFORMS.filter((p) => state.cookieMap[p.key]?.hasAuth);
  if (ready.length === 0) return;

  let okCount = 0;
  try {
    for (let i = 0; i < ready.length; i += 1) {
      const platform = ready[i];
      state.syncAllProgress = `${i + 1}/${ready.length}`;
      renderPlatforms();
      const ok = await pushPlatformSession(platform.key);
      if (ok) okCount += 1;
    }
    await fetchSignalSettingsStatus();
    await refreshCookies();
    if (okCount > 0) {
      showNotice(
        'ok',
        `${okCount} akun synced ke Signal.`
      );
    }
  } finally {
    state.syncAllProgress = null;
    state.busyKey = null;
    renderPlatforms();
  }
});

(async () => {
  await loadSavedConfig();
  await detectOpenSignalTab();
  await fetchSignalSettingsStatus();
  updateServerUi();
  await refreshCookies();
})();
