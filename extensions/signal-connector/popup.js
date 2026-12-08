const PLATFORMS = [
  {
    key: 'tiktok',
    name: 'TikTok',
    domains: ['tiktok.com'],
    primaryKeys: ['sessionid', 'sid_tt'],
    loginUrl: 'https://www.tiktok.com/login',
  },
  {
    key: 'instagram',
    name: 'Instagram',
    domains: ['instagram.com'],
    primaryKeys: ['sessionid'],
    loginUrl: 'https://www.instagram.com/accounts/login/',
  },
  {
    key: 'twitter',
    name: 'X / Twitter',
    domains: ['x.com', 'twitter.com'],
    primaryKeys: ['auth_token'],
    loginUrl: 'https://x.com/i/flow/login',
  },
  {
    key: 'threads',
    name: 'Threads',
    domains: ['threads.net', 'threads.com', 'instagram.com'],
    primaryKeys: ['sessionid'],
    loginUrl: 'https://www.threads.net/login',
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
        /^(https?:\/\/)?(www\.)?(tiktok\.com|instagram\.com|x\.com|twitter\.com|threads\.(net|com))/i.test(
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
    el.serverBadge.textContent = 'Signal Aktif';
    el.serverSummary.textContent = state.apiBase;
  } else {
    el.serverBadge.className = 'badge badge-warn';
    el.serverBadge.textContent = 'Belum Login';
    el.serverSummary.textContent = 'Buka tab Signal, lalu klik Deteksi Tab.';
  }
}

async function readPlatformCookies(platform) {
  const allCookies = [];
  for (const domain of platform.domains) {
    const list = await chrome.cookies.getAll({ domain });
    for (const item of list) {
      if (item && item.name && item.value) {
        allCookies.push(item);
      }
    }
  }

  const deduped = new Map();
  for (const ck of allCookies) {
    deduped.set(ck.name, ck.value);
  }

  const hasAuth = platform.primaryKeys.some((k) => Boolean(deduped.get(k)));
  const cookieHeader = Array.from(deduped.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

  return {
    hasAuth,
    cookieHeader,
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
    const res = await fetch(
      testUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.jwt}`,
        },
      }
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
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
          `Sesi ${platformKey} berakhir atau dicabut. Klik Login Ulang.`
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
      `Login ulang di tab ${platform.name}, lalu klik Kirim ke Signal.`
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
        'Sesi Signal belum terdeteksi. Buka & login di tab Signal terlebih dahulu, lalu klik Deteksi Tab.'
      );
      return false;
    }
  }

  state.busyKey = platformKey;
  renderPlatforms();
  showNotice('info', `Mengirim & memverifikasi sesi ${platform.name} ke Signal...`);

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
        body: JSON.stringify({
          platform: platform.key,
          mode: 'manual_cookie',
          accountId: selectedAccountId,
          label: !selectedAccountId && customLabel ? customLabel : undefined,
          manualCookie: info.cookieHeader,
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
        `Sesi ${platform.name} di Chrome kedaluwarsa. Klik Login Ulang.`
      );
      return false;
    }

    showNotice(
      'ok',
      `${platform.name} tersambung. Cek kembali di Pengaturan Signal.`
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
    row.className = 'platform-item';

    const top = document.createElement('div');
    top.className = 'platform-top';

    const title = document.createElement('div');
    title.className = 'platform-name';
    title.textContent =
      accounts.length > 0
        ? `${platform.name} (${activeAccountsCount}/${accounts.length})`
        : platform.name;

    const badge = document.createElement('span');
    if (verifyState === 'revoked') {
      badge.className = 'badge badge-err';
      badge.textContent = 'Sesi Berakhir';
    } else if (inSignal && info.hasAuth) {
      badge.className = 'badge badge-ok';
      badge.textContent = verifyState === 'valid' ? 'Sesi Aktif' : 'Terhubung';
    } else if (inSignal && !info.hasAuth) {
      badge.className = 'badge badge-warn';
      badge.textContent = 'Chrome Logout';
    } else if (info.hasAuth) {
      badge.className = 'badge badge-info';
      badge.textContent = 'Di Chrome';
    } else {
      badge.className = 'badge badge-idle';
      badge.textContent = 'Belum Login';
    }

    top.appendChild(title);
    top.appendChild(badge);
    row.appendChild(top);

    const status = document.createElement('p');
    status.className = 'platform-status';
    if (verifyState === 'revoked') {
      status.textContent = 'Sesi ditolak platform. Silakan login ulang.';
    } else if (inSignal && info.hasAuth) {
      status.textContent = 'Tersinkron di Signal.';
    } else if (inSignal && !info.hasAuth) {
      status.textContent = 'Di Chrome sudah logout. Uji atau login ulang.';
    } else if (info.hasAuth) {
      status.textContent = 'Login di Chrome, belum dikirim ke Signal.';
    } else {
      status.textContent = `Masuk lewat ${platform.domains[0]}.`;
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
            ? 'Dijeda'
            : acc.status === 'active'
            ? 'Aktif'
            : 'Perlu Login';
        opt.textContent = `${acc.label} (${stText})`;
        select.appendChild(opt);
      }

      const newOpt = document.createElement('option');
      newOpt.value = '__new__';
      newOpt.textContent = '+ Slot Akun Baru';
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
        labelInput.placeholder = 'Label (opsional)';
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
      reloginBtn.textContent = 'Login Ulang';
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
          state.busyKey === platform.key ? 'Mengirim...' : 'Kirim Baru';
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
        state.busyKey === platform.key
          ? 'Memproses...'
          : inSignal
          ? 'Perbarui'
          : 'Kirim ke Signal';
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
          state.busyKey === platform.key ? 'Menguji...' : 'Uji';
        testBtn.addEventListener('click', () => {
          void testSignalSession(platform.key, false);
        });
        actions.appendChild(testBtn);
      }

      const reloginBtn = document.createElement('button');
      reloginBtn.type = 'button';
      reloginBtn.className = 'btn btn-secondary btn-xs';
      reloginBtn.disabled = state.busyKey !== null;
      reloginBtn.textContent = 'Login Ulang';
      reloginBtn.title = 'Hapus sesi Chrome lama dan buka laman login resmi';
      reloginBtn.addEventListener('click', () => {
        void resetBrowserSessionAndOpenLogin(platform);
      });
      actions.appendChild(reloginBtn);
    } else {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-secondary btn-xs';
      openBtn.disabled = state.busyKey !== null;
      openBtn.textContent = inSignal ? 'Login Ulang' : 'Buka Situs';
      openBtn.addEventListener('click', () => {
        void chrome.tabs.create({ url: platform.loginUrl });
      });
      actions.appendChild(openBtn);

      if (inSignal) {
        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'btn btn-secondary btn-xs';
        testBtn.disabled = state.busyKey !== null || !state.jwt;
        testBtn.textContent = 'Uji';
        testBtn.addEventListener('click', () => {
          void testSignalSession(platform.key, false);
        });
        actions.appendChild(testBtn);
      }
    }

    row.appendChild(actions);
    el.platformList.appendChild(row);
  }

  el.syncAllBtn.disabled = syncableCount === 0 || state.busyKey !== null;
  el.syncAllBtn.textContent =
    syncableCount > 0
      ? `Kirim ${syncableCount} Akun ke Signal`
      : 'Login Akun Sosial Dulu';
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
  for (const platform of ready) {
    const ok = await pushPlatformSession(platform.key);
    if (ok) okCount += 1;
  }

  if (okCount > 0) {
    showNotice(
      'ok',
      `${okCount} akun aktif di Signal. Cek kembali di Pengaturan Signal.`
    );
  }
});

(async () => {
  await loadSavedConfig();
  await detectOpenSignalTab();
  await fetchSignalSettingsStatus();
  updateServerUi();
  await refreshCookies();
})();
