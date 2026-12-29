(function (global) {
  'use strict';

  const SESSION_KEY = 'user_session';
  const SYNC_META_KEY = 'sync_leader_state';
  const CHANNEL_NAME = 'shop_dinh_truong_data_bus';
  const KEYS = {
    taiKhoan: 'sheet_tai_khoan',
    thanhToan: 'sheet_thanh_toan',
    home: 'sheet_home'
  };

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
  const listeners = new Set();

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  function normalizeBundle(src) {
    const obj = src && typeof src === 'object' ? src : {};
    const all = obj.all_data && typeof obj.all_data === 'object' ? obj.all_data : obj;

    return {
      taiKhoan: Array.isArray(all.taiKhoan) ? all.taiKhoan
        : (Array.isArray(all.tai_khoan) ? all.tai_khoan
        : (Array.isArray(all.TaiKhoan) ? all.TaiKhoan : [])),
      thanhToan: Array.isArray(all.thanhToan) ? all.thanhToan
        : (Array.isArray(all.thanh_toan) ? all.thanh_toan
        : (Array.isArray(all['Thanh toán']) ? all['Thanh toán'] : [])),
      home: Array.isArray(all.home) ? all.home
        : (Array.isArray(all.Home) ? all.Home : [])
    };
  }

  function getCachedData() {
    const tk = safeParse(localStorage.getItem(KEYS.taiKhoan), null);
    const tt = safeParse(localStorage.getItem(KEYS.thanhToan), null);
    const hm = safeParse(localStorage.getItem(KEYS.home), null);
    if (!tk && !tt && !hm) return null;
    return {
      taiKhoan: Array.isArray(tk) ? tk : [],
      thanhToan: Array.isArray(tt) ? tt : [],
      home: Array.isArray(hm) ? hm : []
    };
  }

  function saveCachedData(bundle, broadcast) {
    const norm = normalizeBundle(bundle);
    const meta = { updatedAt: Date.now() };
    try {
      localStorage.setItem(KEYS.taiKhoan, JSON.stringify(norm.taiKhoan));
      localStorage.setItem(KEYS.thanhToan, JSON.stringify(norm.thanhToan));
      localStorage.setItem(KEYS.home, JSON.stringify(norm.home));
      localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch {}
    if (broadcast !== false && channel) {
      try { channel.postMessage({ type: 'DATA_UPDATED', bundle: norm, updatedAt: meta.updatedAt }); } catch {}
    }
    return norm;
  }

  function ingestResponseAllData(resOrBundle, opts) {
    const o = opts || {};
    const src = resOrBundle && resOrBundle.all_data ? resOrBundle.all_data : resOrBundle;
    if (!src || typeof src !== 'object') return null;
    const norm = saveCachedData(src, o.broadcast !== false);
    notify(norm);
    return norm;
  }

  function getSession() {
    const s = safeParse(localStorage.getItem(SESSION_KEY), null);
    if (!s || typeof s !== 'object') return null;
    if (!String(s.id || '').trim() && !String(s.email || '').trim()) return null;
    return s;
  }

  function setSession(user, broadcast) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(user)); } catch {}
    if (broadcast !== false && channel) {
      try { channel.postMessage({ type: 'SESSION_UPDATED', user: user || null }); } catch {}
    }
  }

  function clearAllStorage(broadcast) {
    [
      SESSION_KEY,
      SYNC_META_KEY,
      'device_poll_lock',
      KEYS.taiKhoan,
      KEYS.thanhToan,
      KEYS.home,
      'selected_home_item',
      'home_selected_row'
    ].forEach((k) => { try { localStorage.removeItem(k); } catch {} });
    try { sessionStorage.clear(); } catch {}
    if (broadcast !== false && channel) {
      try { channel.postMessage({ type: 'FORCE_LOGOUT' }); } catch {}
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function notify(bundle) {
    listeners.forEach((fn) => { try { fn(bundle); } catch {} });
  }

  if (channel) {
    channel.addEventListener('message', (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'DATA_UPDATED' && msg.bundle) {
        saveCachedData(msg.bundle, false);
        notify(msg.bundle);
      } else if (msg.type === 'FORCE_LOGOUT') {
        clearAllStorage(false);
        notify({ taiKhoan: [], thanhToan: [], home: [] });
        if (global.dongbo && typeof global.dongbo.forceLogoutAndClear === 'function') {
          global.dongbo.forceLogoutAndClear('./login.html');
        }
      }
    });
  }

  global.addEventListener('storage', (ev) => {
    if (ev.key === SESSION_KEY && !ev.newValue) {
      clearAllStorage(false);
      if (global.dongbo && typeof global.dongbo.forceLogoutAndClear === 'function') {
        global.dongbo.forceLogoutAndClear('./login.html');
      }
      return;
    }
    if (ev.key === SYNC_META_KEY && ev.newValue) {
      const cached = getCachedData();
      if (cached) notify(cached);
    }
  });

  global.dataStore = {
    sessionKey: SESSION_KEY,
    syncMetaKey: SYNC_META_KEY,
    keys: KEYS,
    safeParse,
    normalizeBundle,
    getCachedData,
    saveCachedData,
    ingestResponseAllData,
    getSession,
    setSession,
    clearAllStorage,
    subscribe
  };
})(window);
