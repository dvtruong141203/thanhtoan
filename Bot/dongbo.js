(function (global) {
  'use strict';

  const INTERVAL_MS = 3000;
  const LOCK_KEY = 'device_poll_lock';
  const DEFAULT_SHEETS = ['TaiKhoan', 'Thanh toán', 'Home'];

  let timer = null;
  let inFlight = null;
  let activeSheets = DEFAULT_SHEETS;
  let loggingOut = false;

  function isAuthPage() {
    const path = String((global.location && global.location.pathname) || '').toLowerCase();
    return path.endsWith('/login.html') || path.endsWith('/register.html');
  }

  function readLock() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); } catch { return {}; }
  }

  function acquireDeviceSlot(now) {
    const lock = readLock();
    const lastAt = Number(lock.lastAt || 0);
    const busyUntil = Number(lock.busyUntil || 0);
    if (now < busyUntil || (now - lastAt < INTERVAL_MS)) return false;

    const tabId = String(now) + '_' + Math.random().toString(36).slice(2, 7);
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify({
        tabId,
        lastAt: now,
        busyUntil: now + INTERVAL_MS
      }));
      return true;
    } catch {
      return false;
    }
  }

  function releaseBusySlot() {
    const lock = readLock();
    const now = Date.now();
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify({
        tabId: lock.tabId || '',
        lastAt: Number(lock.lastAt || now),
        busyUntil: now
      }));
    } catch {}
  }

  function reconcileAuthWithResponse(sess, bundleOrRes, strictEmpty) {
    if (!sess || typeof sess !== 'object' || !global.dataStore) return false;
    const sid = String(sess.id || '').trim();
    const sem = String(sess.email || '').trim().toLowerCase();
    if (!sid && !sem) return false;

    const src = bundleOrRes || global.dataStore.getCachedData();
    const rows = src ? global.dataStore.normalizeBundle(src).taiKhoan : [];
    if (!rows.length) return !strictEmpty;

    const found = rows.find((r) => {
      const rid = String((r && r.A) || '').trim();
      const rem = String((r && r.C) || '').trim().toLowerCase();
      return (sid && rid && sid === rid) || (sem && rem && sem === rem);
    });
    if (!found) return false;

    const spw = sess.password != null ? String(sess.password).trim() : '';
    const rpw = found.D != null ? String(found.D).trim() : '';
    if (spw && rpw && spw !== rpw) return false;

    const srole = String(sess.role || 'user').trim().toLowerCase();
    const rrole = String(found.F || 'user').trim().toLowerCase();
    if (rrole && srole !== rrole) return false;

    const shoTen = String(sess.hoTen || '').trim();
    const rhoTen = String(found.E || '').trim();
    if (shoTen && rhoTen && shoTen !== rhoTen) return false;

    return true;
  }

  function forceLogoutAndClear(redirectUrl) {
    if (loggingOut) return;
    loggingOut = true;
    stop();
    if (global.dataStore) global.dataStore.clearAllStorage(true);

    const target = redirectUrl || './login.html';
    if (target && !isAuthPage()) {
      try { global.location.replace(target); } catch { global.location.href = target; }
    }
  }

  // CHỈ gọi ở login.html & register.html
  function redirectIfLoggedIn(homeUrl) {
    if (!isAuthPage() || !global.dataStore) return false;
    const sess = global.dataStore.getSession();
    if (!sess) return false;

    const cached = global.dataStore.getCachedData();
    if (cached && Array.isArray(cached.taiKhoan) && cached.taiKhoan.length) {
      if (!reconcileAuthWithResponse(sess, cached, true)) {
        global.dataStore.clearAllStorage(true);
        return false;
      }
    }

    const target = homeUrl || './home.html';
    try { global.location.replace(target); } catch { global.location.href = target; }
    return true;
  }

  // Gọi ở các trang cần đăng nhập (home.html, thanhtoan.html, password.html, admin.html)
  function enforceAuthOnProtectedPage(loginUrl) {
    if (isAuthPage() || !global.dataStore) return true;
    const sess = global.dataStore.getSession();
    if (!sess) {
      forceLogoutAndClear(loginUrl || './login.html');
      return false;
    }

    const cached = global.dataStore.getCachedData();
    if (cached && Array.isArray(cached.taiKhoan) && cached.taiKhoan.length) {
      if (!reconcileAuthWithResponse(sess, cached, true)) {
        forceLogoutAndClear(loginUrl || './login.html');
        return false;
      }
    }
    return true;
  }

  async function pollOnce(sheets) {
    if (!global.api || !global.dataStore || loggingOut || isAuthPage()) return null;
    if (inFlight) return inFlight;

    const now = Date.now();
    const lock = readLock();
    const elapsed = now - Number(lock.lastAt || 0);
    if (elapsed < INTERVAL_MS || !acquireDeviceSlot(now)) {
      return global.dataStore.getCachedData();
    }

    const list = Array.isArray(sheets) && sheets.length ? sheets : activeSheets;
    inFlight = global.api.callApi({
      action: 'get_multiple',
      sheets: list,
      all_data: true
    })
      .then((res) => {
        const raw = (res && res.all_data) || (res && res.data) || {};
        const norm = global.dataStore.ingestResponseAllData(raw, { broadcast: true });
        const sess = global.dataStore.getSession();
        if (sess && norm && Array.isArray(norm.taiKhoan) && norm.taiKhoan.length) {
          if (!reconcileAuthWithResponse(sess, norm, true)) {
            forceLogoutAndClear('./login.html');
            return null;
          }
        }
        return norm;
      })
      .finally(() => {
        releaseBusySlot();
        inFlight = null;
      });

    return inFlight;
  }

  function start(opts) {
    const o = opts || {};
    loggingOut = false;
    if (Array.isArray(o.sheets) && o.sheets.length) activeSheets = o.sheets;

    if (!enforceAuthOnProtectedPage('./login.html')) return;

    if (o.immediate !== false) pollOnce(activeSheets).catch(() => {});
    clearInterval(timer);
    timer = setInterval(() => {
      if (!document.hidden && !loggingOut) pollOnce(activeSheets).catch(() => {});
    }, INTERVAL_MS);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  global.dongbo = {
    intervalMs: INTERVAL_MS,
    sessionKey: (global.dataStore && global.dataStore.sessionKey) || 'user_session',
    getCachedData: () => (global.dataStore ? global.dataStore.getCachedData() : null),
    saveCachedData: (b, br) => (global.dataStore ? global.dataStore.saveCachedData(b, br) : null),
    ingestResponseAllData: (r, o) => (global.dataStore ? global.dataStore.ingestResponseAllData(r, o) : null),
    reconcileAuthWithResponse,
    redirectIfLoggedIn,
    enforceAuthOnProtectedPage,
    syncImmediate: (s) => pollOnce(s),
    forceSyncNow: (s) => pollOnce(s),
    forceLogoutAndClear,
    subscribe: (fn) => (global.dataStore ? global.dataStore.subscribe(fn) : () => {}),
    start,
    stop
  };
})(window);
