(function (global) {
  'use strict';

  const API_URL =
    'https://script.google.com/macros/s/AKfycbyl_eKLz7doRUTqpck6mtpjoDw4zP0svVLBHctHyNmnf4EIdhCZu4C9u4eQkz8gNyRh/exec';

  const SESSION_KEY = 'user_session';
  const LEADER_KEY = 'sync_leader_state';
  const DEFAULT_SHEETS = ['TaiKhoan', 'Thanh toán', 'Home'];
  const SHEET_KEYS = {
    taiKhoan: 'sheet_tai_khoan',
    thanhToan: 'sheet_thanh_toan',
    home: 'sheet_home'
  };

  const BANK_CONFIG = {
    bankId: '963388', // Timo
    accountNo: '0342839952',
    accountName: 'DINH VIET TRUONG',
    template: 'compact2'
  };

  const dataChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('shop_dinh_truong_dongbo') : null;
  const authChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('shop_auth_sync') : null;
  const dataListeners = new Set();
  const authListeners = new Set();

  let syncTimer = null;
  let syncing = false;

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  function parseNum(v) {
    const n = Number(String(v || '0').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  // --- API ---
  async function pingApi() {
    const res = await fetch(API_URL, { method: 'GET', cache: 'no-store' });
    return res.json();
  }

  async function callApi(payload) {
    const body = Object.assign({ all_data: false }, payload || {});
    delete body.sheet_id;
    delete body.api_key;
    delete body.target;
    delete body.where;

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok || (data && data.success === false)) {
      throw new Error((data && data.message) || ('HTTP ' + res.status));
    }
    return data;
  }

  const sheetApi = {
    get: (sheet, all_data = false) => callApi({ action: 'get', sheet, all_data }),
    getMultiple: (sheets = DEFAULT_SHEETS, all_data = true) => callApi({ action: 'get_multiple', sheets, all_data }),
    check: (sheet, data, all_data = false) => callApi({ action: 'check', sheet, data, all_data }),
    add: (sheet, data, all_data = false) => callApi({ action: 'add', sheet, data, all_data }),
    addId: (sheet, data, all_data = false) => callApi({ action: 'add_id', sheet, data, all_data }),
    edit: (sheet, data, edit_data, all_data = false) => callApi({ action: 'edit', sheet, data, edit_data, all_data }),
    remove: (sheet, data, all_data = false) => callApi({ action: 'delete', sheet, data, all_data })
  };

  // --- Đồng bộ ---
  function normalizeBundle(src) {
    const obj = src && typeof src === 'object' ? src : {};
    const all = obj.all_data && typeof obj.all_data === 'object' ? obj.all_data : obj;
    return {
      taiKhoan: Array.isArray(all.taiKhoan) ? all.taiKhoan : (Array.isArray(all.tai_khoan) ? all.tai_khoan : (Array.isArray(all.TaiKhoan) ? all.TaiKhoan : [])),
      thanhToan: Array.isArray(all.thanhToan) ? all.thanhToan : (Array.isArray(all.thanh_toan) ? all.thanh_toan : (Array.isArray(all['Thanh toán']) ? all['Thanh toán'] : [])),
      home: Array.isArray(all.home) ? all.home : (Array.isArray(all.Home) ? all.Home : [])
    };
  }

  function getCachedData() {
    const tk = safeParse(localStorage.getItem(SHEET_KEYS.taiKhoan), null);
    const tt = safeParse(localStorage.getItem(SHEET_KEYS.thanhToan), null);
    const hm = safeParse(localStorage.getItem(SHEET_KEYS.home), null);
    if (!tk && !tt && !hm) return null;
    return {
      taiKhoan: Array.isArray(tk) ? tk : [],
      thanhToan: Array.isArray(tt) ? tt : [],
      home: Array.isArray(hm) ? hm : []
    };
  }

  function saveCachedData(bundle, broadcast) {
    const norm = normalizeBundle(bundle);
    try {
      localStorage.setItem(SHEET_KEYS.taiKhoan, JSON.stringify(norm.taiKhoan));
      localStorage.setItem(SHEET_KEYS.thanhToan, JSON.stringify(norm.thanhToan));
      localStorage.setItem(SHEET_KEYS.home, JSON.stringify(norm.home));
      localStorage.setItem(LEADER_KEY, JSON.stringify({ updatedAt: Date.now() }));
    } catch {}
    if (broadcast !== false && dataChannel) {
      try { dataChannel.postMessage({ type: 'BUNDLE_UPDATED', bundle: norm }); } catch {}
    }
    return norm;
  }

  function notifyData(bundle) {
    dataListeners.forEach((fn) => { try { fn(bundle); } catch {} });
  }

  async function syncImmediate(sheets = DEFAULT_SHEETS) {
    if (syncing) return getCachedData();
    syncing = true;
    try {
      const res = await sheetApi.getMultiple(sheets, true);
      const norm = saveCachedData(res.all_data || res.data || {}, true);
      notifyData(norm);
      return norm;
    } finally {
      syncing = false;
    }
  }

  function ingestResponseAllData(resOrBundle, opts = {}) {
    const src = resOrBundle && resOrBundle.all_data ? resOrBundle.all_data : resOrBundle;
    if (!src || typeof src !== 'object') return null;
    const norm = saveCachedData(src, opts.broadcast !== false);
    notifyData(norm);
    return norm;
  }

  function reconcileAuthWithResponse(sess, bundleOrRes, strictEmpty) {
    if (!sess || typeof sess !== 'object') return false;
    const rows = normalizeBundle(bundleOrRes).taiKhoan;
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

  function forceLogoutAndClear(redirectUrl = './login.html') {
    [SESSION_KEY, LEADER_KEY, SHEET_KEYS.taiKhoan, SHEET_KEYS.thanhToan, SHEET_KEYS.home, 'selected_home_item', 'home_selected_row']
      .forEach((k) => { try { localStorage.removeItem(k); } catch {} });
    if (dataChannel) { try { dataChannel.postMessage({ type: 'FORCE_LOGOUT' }); } catch {} }
    if (redirectUrl) {
      try { global.location.replace(redirectUrl); } catch { global.location.href = redirectUrl; }
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    dataListeners.add(fn);
    return () => dataListeners.delete(fn);
  }

  function start(opts = {}) {
    const sheets = Array.isArray(opts.sheets) && opts.sheets.length ? opts.sheets : DEFAULT_SHEETS;
    const intervalMs = Number(opts.intervalMs || 30000);
    if (opts.immediate !== false) syncImmediate(sheets).catch(() => {});
    clearInterval(syncTimer);
    if (intervalMs > 0) {
      syncTimer = setInterval(() => { if (!document.hidden) syncImmediate(sheets).catch(() => {}); }, intervalMs);
    }
  }

  if (dataChannel) {
    dataChannel.addEventListener('message', (ev) => {
      const d = ev.data || {};
      if (d.type === 'BUNDLE_UPDATED' && d.bundle) notifyData(saveCachedData(d.bundle, false));
      else if (d.type === 'FORCE_LOGOUT') forceLogoutAndClear('./login.html');
    });
  }

  global.addEventListener('storage', (ev) => {
    if (ev.key === LEADER_KEY && ev.newValue) {
      const cached = getCachedData();
      if (cached) notifyData(cached);
    }
  });

  // --- Auth ---
  function getSession() {
    return safeParse(localStorage.getItem(SESSION_KEY), null);
  }

  function setSession(user, broadcast = true) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(user)); } catch {}
    authListeners.forEach((fn) => { try { fn(user || null); } catch {} });
    if (broadcast && authChannel) {
      try { authChannel.postMessage({ type: 'AUTH_CHANGE', user: user || null }); } catch {}
    }
  }

  function clearSession(broadcast = true) {
    try { localStorage.removeItem(SESSION_KEY); } catch {}
    authListeners.forEach((fn) => { try { fn(null); } catch {} });
    if (broadcast && authChannel) {
      try { authChannel.postMessage({ type: 'AUTH_CHANGE', user: null }); } catch {}
    }
  }

  function onAuthSync(fn) {
    if (typeof fn !== 'function') return () => {};
    authListeners.add(fn);
    const onMsg = (ev) => { if (ev.data && ev.data.type === 'AUTH_CHANGE') fn(ev.data.user || null); };
    if (authChannel) authChannel.addEventListener('message', onMsg);
    return () => {
      authListeners.delete(fn);
      if (authChannel) authChannel.removeEventListener('message', onMsg);
    };
  }

  async function login(email, password, syncAll = false) {
    const cleanEmail = String(email || '').trim();
    const res = await sheetApi.check('TaiKhoan', { C: cleanEmail, D: password }, syncAll);
    const row = res.data && res.data[0];
    if (!row) throw new Error('Sai tài khoản hoặc mật khẩu.');
    const session = {
      row: row.row,
      id: row.A || '',
      email: row.C || cleanEmail,
      password,
      hoTen: row.E || '',
      role: row.F || 'user',
      soDu: parseNum(row.G)
    };
    setSession(session);
    if (syncAll && res.all_data) ingestResponseAllData(res.all_data, { fromServer: true });
    return session;
  }

  async function register({ email, password, fullName, role = 'user', syncAll = false }) {
    const cleanEmail = String(email || '').trim();
    try {
      await sheetApi.check('TaiKhoan', { C: cleanEmail }, false);
      throw new Error('Email đã tồn tại.');
    } catch (err) {
      if (err && err.message === 'Email đã tồn tại.') throw err;
    }
    const created = await sheetApi.addId('TaiKhoan', {
      B: '<<NOW()>>',
      C: cleanEmail,
      D: password,
      E: String(fullName || '').trim(),
      F: role,
      G: '0'
    }, syncAll);
    const rec = created.data || {};
    const session = {
      row: created.row || rec.row,
      id: created.id || rec.A || '',
      email: rec.C || cleanEmail,
      password,
      hoTen: rec.E || String(fullName || '').trim(),
      role: rec.F || role,
      soDu: 0
    };
    setSession(session);
    if (syncAll && created.all_data) ingestResponseAllData(created.all_data, { fromServer: true });
    return session;
  }

  async function changePassword(oldPassword, newPassword) {
    const current = getSession();
    if (!current) throw new Error('Bạn chưa đăng nhập.');
    const updated = await sheetApi.edit(
      'TaiKhoan',
      { A: current.id, C: current.email, D: oldPassword },
      { D: newPassword },
      false
    );
    setSession(Object.assign({}, current, { password: newPassword, row: updated.row || current.row }));
    return updated.data || {};
  }

  // --- Thanh toán ---
  function buildQrUrl(amount, addInfo) {
    const cleanAmount = Math.max(0, Math.round(Number(amount) || 0));
    return 'https://img.vietqr.io/image/' + BANK_CONFIG.bankId + '-' + BANK_CONFIG.accountNo + '-' + BANK_CONFIG.template + '.png' +
      '?amount=' + cleanAmount +
      '&addInfo=' + encodeURIComponent(String(addInfo || '').trim()) +
      '&accountName=' + encodeURIComponent(BANK_CONFIG.accountName);
  }

  async function createOrder({ amount, content, userId = 'GUEST', allData = false }) {
    const cleanAmount = Math.max(1000, Math.round(Number(amount) || 0));
    const addInfo = String(content || ('NAP' + userId + Math.floor(1000 + Math.random() * 9000))).trim();
    const created = await sheetApi.addId('Thanh toán', {
      B: '<<NOW()>>',
      C: String(cleanAmount),
      D: addInfo,
      E: 'Chờ thanh toán'
    }, Boolean(allData));
    return Object.assign({}, created, { amount: cleanAmount, addInfo, qrUrl: buildQrUrl(cleanAmount, addInfo) });
  }

  global.api = { url: API_URL, pingApi, callApi, sheetApi };
  global.dongbo = {
    apiUrl: API_URL,
    sessionKey: SESSION_KEY,
    getCachedData,
    saveCachedData,
    ingestResponseAllData,
    reconcileAuthWithResponse,
    syncImmediate,
    forceSyncNow: (sheets) => syncImmediate(sheets),
    forceLogoutAndClear,
    subscribe,
    start
  };
  global.auth = { getSession, setSession, clearSession, onAuthSync, login, register, changePassword };
  global.thanhtoan = { config: BANK_CONFIG, buildQrUrl, createOrder };
})(window);

export const API_URL = window.api.url;
export const pingApi = window.api.pingApi;
export const callApi = window.api.callApi;
export const sheetApi = window.api.sheetApi;
export const getSession = window.auth.getSession;
export const setSession = window.auth.setSession;
export const clearSession = window.auth.clearSession;
export const onAuthSync = window.auth.onAuthSync;
export const login = window.auth.login;
export const register = window.auth.register;
export const changePassword = window.auth.changePassword;
export const ingestResponseAllData = window.dongbo.ingestResponseAllData;
