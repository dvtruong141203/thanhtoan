// Đường dẫn: Bot/dongbo.js
(function (global) {
    "use strict";

    const isStandaloneApp =
        Boolean(global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) ||
        Boolean(global.matchMedia && global.matchMedia("(display-mode: fullscreen)").matches) ||
        global.navigator?.standalone === true;

    const envPrefix = isStandaloneApp ? "sdt_app_" : "sdt_web_";
    const CHANNEL_NAME = `${envPrefix}dongbo_channel_v1`;

    const SHEET_KEYS = {
        thanh_toan: `${envPrefix}sheet_thanh_toan`,
        tai_khoan: `${envPrefix}sheet_tai_khoan`,
        home: `${envPrefix}sheet_home`
    };

    const SESSION_KEY = `${envPrefix}user_session`;
    const LEGACY_SESSION_KEY = "user_session";

    const INTERVAL_MS = 5000;

    function normalizeSheetAlias(name) {
        const raw = String(name || "").trim().toLowerCase().replace(/\s+/g, "_");
        if (raw === "thanh_toan" || raw === "thanhtoan" || raw === "thanh toán" || raw === "sheet_thanh_toan") {
            return "thanh_toan";
        }
        if (raw === "tai_khoan" || raw === "taikhoan" || raw === "tài khoản" || raw === "sheet_tai_khoan") {
            return "tai_khoan";
        }
        if (raw === "home" || raw === "sheet_home") {
            return "home";
        }
        return null;
    }

    function cleanupExtraLocalStorage() {
        try {
            const keep = new Set([
                SHEET_KEYS.thanh_toan,
                SHEET_KEYS.tai_khoan,
                SHEET_KEYS.home,
                SESSION_KEY,
                LEGACY_SESSION_KEY
            ]);
            const toRemove = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k) continue;
                if (keep.has(k)) continue;
                if (
                    k.endsWith("_memory_v1") ||
                    k.includes("shop_") ||
                    k.includes("leader_lock") ||
                    k.includes("pending_payment_order") ||
                    k.includes("fab_pos") ||
                    k.includes("virtual_ip")
                ) {
                    toRemove.push(k);
                }
            }
            toRemove.forEach((k) => localStorage.removeItem(k));
        } catch {}
    }

    cleanupExtraLocalStorage();

    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;

    const listeners = new Set();
    let sheetNames = ["TaiKhoan", "Thanh toán", "Home"];
    let fetcher = null;
    let isFetching = false;
    let isRunning = false;
    let pollTimer = null;
    let ramCache = null;

    function readSession() {
        try {
            const rawEnv = localStorage.getItem(SESSION_KEY);
            if (rawEnv) return JSON.parse(rawEnv);
            const rawLegacy = localStorage.getItem(LEGACY_SESSION_KEY);
            return rawLegacy ? JSON.parse(rawLegacy) : null;
        } catch {
            return null;
        }
    }

    function hasActiveSession() {
        const s = readSession();
        return Boolean(s && (s.email || s.id));
    }

    function readSheetStorage(alias) {
        const norm = normalizeSheetAlias(alias);
        if (!norm) return [];
        const key = SHEET_KEYS[norm];
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.rows) ? parsed.rows : []);
        } catch {
            return [];
        }
    }

    function writeSheetStorage(alias, rows) {
        const norm = normalizeSheetAlias(alias);
        if (!norm) return [];
        const key = SHEET_KEYS[norm];
        const safeRows = Array.isArray(rows) ? rows : [];
        try {
            localStorage.setItem(key, JSON.stringify(safeRows));
        } catch {}
        return safeRows;
    }

    function clearAuthData() {
        [
            SESSION_KEY,
            LEGACY_SESSION_KEY,
            SHEET_KEYS.thanh_toan,
            SHEET_KEYS.tai_khoan,
            SHEET_KEYS.home
        ].forEach((k) => {
            try { localStorage.removeItem(k); } catch {}
        });
        cleanupExtraLocalStorage();
    }

    function forceLogoutAndClear(reason = "pw_changed") {
        stop();
        clearAuthData();
        if (channel) {
            try {
                channel.postMessage({ type: "FORCE_LOGOUT", reason });
            } catch {}
        }
        const pathname = (global.location?.pathname || "").toLowerCase();
        const isAuthPage = pathname.endsWith("/login.html") || pathname.endsWith("/register.html");
        if (!isAuthPage && global.location) {
            const q = reason ? `?reason=${encodeURIComponent(reason)}` : "";
            global.location.replace(`./login.html${q}`);
        }
    }

    function verifySessionAgainstAccounts(accounts) {
        if (!Array.isArray(accounts) || !accounts.length) return true;
        const sess = readSession();
        if (!sess || (!sess.email && !sess.id)) return false;

        const targetEmail = String(sess.email || "").trim().toLowerCase();
        const targetId = String(sess.id || "").trim();

        const matched = accounts.find((r) => {
            if (!r || typeof r !== "object") return false;
            const rowEmail = String(r.C || "").trim().toLowerCase();
            const rowId = String(r.A || "").trim();
            if (targetEmail && rowEmail === targetEmail) return true;
            if (!targetEmail && targetId && rowId === targetId) return true;
            return false;
        });

        if (!matched) {
            forceLogoutAndClear("account_removed");
            return false;
        }

        if (sess.pw !== undefined && sess.pw !== null && String(sess.pw) !== "") {
            const sheetPw = String(matched.D ?? "").trim();
            const savedPw = String(sess.pw ?? "").trim();
            if (sheetPw !== savedPw) {
                forceLogoutAndClear("pw_changed");
                return false;
            }
        }

        return true;
    }

    function getSheet(alias) {
        const norm = normalizeSheetAlias(alias);
        if (!norm) return [];
        if (ramCache && Array.isArray(ramCache[norm])) {
            return ramCache[norm];
        }
        return readSheetStorage(norm);
    }

    function getCachedData() {
        const thanh_toan = ramCache?.thanh_toan ?? readSheetStorage("thanh_toan");
        const tai_khoan = ramCache?.tai_khoan ?? readSheetStorage("tai_khoan");
        const home = ramCache?.home ?? readSheetStorage("home");

        if (!thanh_toan.length && !tai_khoan.length && !home.length && !ramCache) {
            return null;
        }

        return {
            thanh_toan,
            tai_khoan,
            home,
            thanhToan: thanh_toan,
            taiKhoan: tai_khoan,
            syncedAt: ramCache?.syncedAt || Date.now()
        };
    }

    function notifyListeners(payload) {
        if (!payload) return;
        if (!verifySessionAgainstAccounts(payload.tai_khoan)) return;
        ramCache = payload;
        listeners.forEach((fn) => {
            try {
                fn(payload);
            } catch (e) {
                console.error("[dongbo] Lỗi callback:", e);
            }
        });
    }

    function saveSheets(bundle) {
        const thanh_toan = Array.isArray(bundle?.thanh_toan)
            ? bundle.thanh_toan
            : (Array.isArray(bundle?.thanhToan) ? bundle.thanhToan : []);
        const tai_khoan = Array.isArray(bundle?.tai_khoan)
            ? bundle.tai_khoan
            : (Array.isArray(bundle?.taiKhoan) ? bundle.taiKhoan : []);
        const home = Array.isArray(bundle?.home) ? bundle.home : [];

        if (!verifySessionAgainstAccounts(tai_khoan)) {
            return null;
        }

        writeSheetStorage("thanh_toan", thanh_toan);
        writeSheetStorage("tai_khoan", tai_khoan);
        writeSheetStorage("home", home);

        const record = {
            thanh_toan,
            tai_khoan,
            home,
            thanhToan: thanh_toan,
            taiKhoan: tai_khoan,
            syncedAt: Date.now()
        };
        ramCache = record;
        return record;
    }

    function defaultExtractRows(res, sheetName) {
        const source = res?.all_data?.[sheetName] ?? res?.data?.[sheetName] ?? res?.[sheetName] ?? [];
        const rows = Array.isArray(source) ? source : (Array.isArray(source?.data) ? source.data : []);
        return rows.filter((r) => {
            if (!r || typeof r !== "object") return false;
            return Object.keys(r).some((k) => k !== "row" && k !== "_row" && String(r[k] ?? "").trim() !== "");
        });
    }

    function normalizeAddedRows(addRes, sheetName, fallbackRow = null) {
        const extracted = defaultExtractRows(addRes, sheetName);
        if (extracted.length) return extracted;
        const raw = addRes?.data ?? addRes?.matched_data ?? addRes;
        const single = Array.isArray(raw) ? raw[0] : (raw && typeof raw === "object" ? raw : null);
        const merged = { ...(single || {}), ...(fallbackRow || {}) };
        const hasValue = Object.keys(merged).some(
            (k) => k !== "row" && k !== "_row" && String(merged[k] ?? "").trim() !== ""
        );
        return hasValue ? [merged] : [];
    }

    function mergeRowsIntoSheet(existingRows, addedRows) {
        const next = Array.isArray(existingRows) ? existingRows.slice() : [];
        addedRows.forEach((item) => {
            const id = String(item?.A || item?.id || "").trim();
            const rowNum = item?.row ?? item?._row;
            const idx = next.findIndex((r) => {
                if (id && String(r?.A || "").trim() === id) return true;
                if (rowNum && (r?.row === rowNum || r?._row === rowNum)) return true;
                return false;
            });
            if (idx >= 0) {
                next[idx] = { ...next[idx], ...item };
            } else {
                next.push(item);
            }
        });
        return next;
    }

    async function fetchSheetsFallback(sheets) {
        if (global.thanhtoan && typeof global.thanhtoan.getMultiple === "function") {
            return await global.thanhtoan.getMultiple(sheets);
        }

        if (typeof global.thanhtoan === "function") {
            const entries = await Promise.all(
                sheets.map(async (name) => {
                    const mod = global.thanhtoan(name);
                    const r = typeof mod?.getAll === "function"
                        ? await mod.getAll()
                        : (typeof mod?.get === "function" ? await mod.get() : []);
                    return [name, Array.isArray(r) ? r : (r?.data || [])];
                })
            );
            return { status: "success", all_data: Object.fromEntries(entries) };
        }

        throw new Error("Không tìm thấy window.thanhtoan");
    }

    async function runSync({ force = false } = {}) {
        if (!isRunning || !hasActiveSession()) {
            stop();
            return null;
        }

        const cached = getCachedData();
        if (!force && cached && Date.now() - Number(cached.syncedAt || 0) < INTERVAL_MS - 300) {
            notifyListeners(cached);
            return cached;
        }

        if (isFetching) return cached;

        const activeFetcher = typeof fetcher === "function"
            ? () => fetcher(sheetNames)
            : () => fetchSheetsFallback(sheetNames);

        isFetching = true;
        try {
            const res = await activeFetcher(sheetNames);
            const record = saveSheets({
                thanh_toan: defaultExtractRows(res, "Thanh toán"),
                tai_khoan: defaultExtractRows(res, "TaiKhoan"),
                home: defaultExtractRows(res, "Home")
            });
            if (!record) return null;

            if (channel) {
                channel.postMessage({ type: "SYNC_DATA", payload: record });
            }
            notifyListeners(record);
            return record;
        } catch (err) {
            console.error("[dongbo] Lỗi lấy dữ liệu:", err);
            throw err;
        } finally {
            isFetching = false;
        }
    }

    async function ingestAfterAdd(sheetName, addRes, { fallbackRow = null, refreshFromServer = true } = {}) {
        const base = getCachedData() || { thanh_toan: [], tai_khoan: [], home: [] };
        const addedRows = normalizeAddedRows(addRes, sheetName, fallbackRow);
        const alias = normalizeSheetAlias(sheetName);

        const updated = {
            thanh_toan: alias === "thanh_toan" ? mergeRowsIntoSheet(base.thanh_toan, addedRows) : (base.thanh_toan || []),
            tai_khoan: alias === "tai_khoan" ? mergeRowsIntoSheet(base.tai_khoan, addedRows) : (base.tai_khoan || []),
            home: alias === "home" ? mergeRowsIntoSheet(base.home, addedRows) : (base.home || [])
        };

        const record = saveSheets(updated);
        if (!record) return null;

        if (channel) {
            channel.postMessage({ type: "SYNC_DATA", payload: record });
        }
        notifyListeners(record);

        if (refreshFromServer && hasActiveSession()) {
            try {
                return await runSync({ force: true });
            } catch {
                return record;
            }
        }
        return record;
    }

    async function syncImmediate() {
        if (!hasActiveSession()) {
            stop();
            return null;
        }
        if (!isRunning) {
            start({ sheets: sheetNames, immediate: false });
        }
        return await runSync({ force: true });
    }

    function tick() {
        if (!isRunning || !hasActiveSession()) {
            stop();
            return;
        }
        if (document.visibilityState === "hidden") return;
        runSync({ force: true }).catch(() => {});
    }

    function stop() {
        isRunning = false;
        ramCache = null;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function start({ sheets, customFetcher, immediate = true } = {}) {
        if (!hasActiveSession()) {
            stop();
            return;
        }

        if (Array.isArray(sheets) && sheets.length) {
            sheetNames = sheets.slice();
        }
        if (typeof customFetcher === "function") {
            fetcher = customFetcher;
        }

        isRunning = true;

        const cached = getCachedData();
        if (cached) {
            notifyListeners(cached);
            if (!hasActiveSession()) return;
        }

        if (!pollTimer) {
            pollTimer = setInterval(tick, INTERVAL_MS);
        }

        if (immediate) {
            const stale = !cached || (Date.now() - Number(cached.syncedAt || 0) >= INTERVAL_MS);
            if (stale) {
                runSync({ force: true }).catch(() => {});
            }
        }
    }

    function subscribe(callback) {
        if (typeof callback === "function") {
            listeners.add(callback);
            const cached = getCachedData();
            if (cached && hasActiveSession()) {
                try { callback(cached); } catch {}
            }
        }
        return () => listeners.delete(callback);
    }

    if (channel) {
        channel.addEventListener("message", (event) => {
            const msg = event.data;
            if (!msg || typeof msg !== "object") return;
            if (msg.type === "FORCE_LOGOUT") {
                stop();
                clearAuthData();
                const pathname = (global.location?.pathname || "").toLowerCase();
                if (!pathname.endsWith("/login.html") && !pathname.endsWith("/register.html") && global.location) {
                    global.location.replace(`./login.html?reason=${encodeURIComponent(msg.reason || "pw_changed")}`);
                }
                return;
            }
            if (!isRunning || !hasActiveSession()) return;
            if (msg.type === "SYNC_DATA" && msg.payload) {
                const record = saveSheets(msg.payload);
                if (record) notifyListeners(record);
            }
        });
    }

    global.addEventListener("storage", (e) => {
        if (e.key === SESSION_KEY || e.key === LEGACY_SESSION_KEY) {
            if (!hasActiveSession()) {
                stop();
                const pathname = (global.location?.pathname || "").toLowerCase();
                if (!pathname.endsWith("/login.html") && !pathname.endsWith("/register.html") && global.location) {
                    global.location.replace("./login.html");
                }
            } else if (isRunning) {
                start({ immediate: true });
            }
            return;
        }

        if (!isRunning || !hasActiveSession()) return;

        if (
            e.key === SHEET_KEYS.thanh_toan ||
            e.key === SHEET_KEYS.tai_khoan ||
            e.key === SHEET_KEYS.home
        ) {
            const fresh = getCachedData();
            if (fresh) {
                if (!verifySessionAgainstAccounts(fresh.tai_khoan)) return;
                ramCache = fresh;
                notifyListeners(fresh);
            }
        }
    });

    global.addEventListener("visibilitychange", () => {
        if (!isRunning || !hasActiveSession()) return;
        if (document.visibilityState !== "hidden") {
            const cached = getCachedData();
            if (cached) notifyListeners(cached);
        }
    });

    const api = {
        isStandaloneApp,
        envPrefix,
        sessionKey: SESSION_KEY,
        sheetKeys: SHEET_KEYS,
        sheets: {
            thanhToan: () => getSheet("thanh_toan"),
            taiKhoan: () => getSheet("tai_khoan"),
            home: () => getSheet("home")
        },
        getSheet,
        start,
        stop,
        subscribe,
        getCachedData,
        ingestAfterAdd,
        syncImmediate,
        forceLogoutAndClear,
        forceSyncNow: () => runSync({ force: true }),
        hasActiveSession
    };

    global.dongbo = api;
    global.SyncCoordinator = api;
})(window);
