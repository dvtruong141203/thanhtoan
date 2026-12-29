(function (global) {
  'use strict';

  const INTERVAL_MS = 3000;
  const LOCK_KEY = 'device_poll_lock';
  const DEFAULT_SHEETS = ['TaiKhoan', 'Thanh toán', 'Home'];

  let timer = null;
  let inFlight = null;
  let activeSheets = DEFAULT_SHEETS;

  function readLock() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); } catch { return {}; }
  }

  function acquireDeviceSlot(now) {
    const lock = readLock();
    const lastAt = Number(lock.lastAt || 0);
    const busyUntil = Number(lock.busyUntil || 0);
    if (now < busyUntil) return false;
    if (now - lastAt < INTERVAL_MS) return false;

    const tabId = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 7);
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
    const rows = global.dataStore.normalizeBundle(bundleOrRes).taiKhoan;
    if (!rows.length) return !strictEmpty;

    const sid = String(sess.id || '').trim();
    const sem = String(sess.email || '').trim().toLowerCase();
    const found = rows.find((r) => {
      const rid = String((r && r.A) || '').trim();
      const rem = String((r && r.C) || '').trim().toLowerCase();
      return (sid && rid && sid === rid) || (sem && rem && sem === rem);
    });
    if (!found) return false;

    const spw = sess.password != null ? String(sess.password).trim() : '';
    const rpw = found.D != null ? String(found.D).trim() : '';
    return !(spw && rpw && spw !== rpw);
  }

  async function pollOnce(sheets, force) {
    if (!global.api || !global.dataStore) return null;
    if (inFlight) return inFlight;

    const now = Date.now();
    const lock = readLock();
    const elapsed = now - Number(lock.lastAt || 0);

    if (!force && elapsed < INTERVAL_MS) {
      return global.dataStore.getCachedData();
    }
    if (force && elapsed < INTERVAL_MS) {
      return global.dataStore.getCachedData();
    }
    if (!acquireDeviceSlot(now)) {
      return global.dataStore.getCachedData();
    }

    const list = Array.isArray(sheets) && sheets.length ? sheets : activeSheets;

    inFlight = global.api.callApi({
      action: 'get_multiple',
      sheets: list,
      all_data: true
    }).then((res) => {
      const raw = (res && res.all_data) || (res && res.data) || {};
      return global.dataStore.ingestResponseAllData(raw, { broadcast: true });
    }).finally(() => {
      releaseBusySlot();
      inFlight = null;
    });

    return inFlight;
  }

  function start(opts) {
    const o = opts || {};
    if (Array.isArray(o.sheets) && o.sheets.length) activeSheets = o.sheets;

    if (o.immediate !== false) {
      pollOnce(activeSheets, false).catch(() => {});
    }

    clearInterval(timer);
    timer = setInterval(() => {
      if (document.hidden) return;
      pollOnce(activeSheets, false).catch(() => {});
    }, INTERVAL_MS);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  function forceLogoutAndClear(redirectUrl) {
    stop();
    if (global.dataStore) global.dataStore.clearAllStorage(true);
    if (redirectUrl) {
      try { global.location.replace(redirectUrl); } catch { global.location.href = redirectUrl; }
    }
  }

  global.dongbo = {
    intervalMs: INTERVAL_MS,
    sessionKey: (global.dataStore && global.dataStore.sessionKey) || 'user_session',
    getCachedData: () => (global.dataStore ? global.dataStore.getCachedData() : null),
    saveCachedData: (b, br) => (global.dataStore ? global.dataStore.saveCachedData(b, br) : null),
    ingestResponseAllData: (r, o) => (global.dataStore ? global.dataStore.ingestResponseAllData(r, o) : null),
    reconcileAuthWithResponse,
    syncImmediate: (s) => pollOnce(s, false),
    forceSyncNow: (s) => pollOnce(s, true),
    forceLogoutAndClear,
    subscribe: (fn) => (global.dataStore ? global.dataStore.subscribe(fn) : () => {}),
    start,
    stop
  };
})(window);
