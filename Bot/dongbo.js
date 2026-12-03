// Đường dẫn: Bot/dongbo.js
(function (global) {
    "use strict";

    const CHANNEL_NAME = "three_sheets_dongbo_channel_v1";
    const LEADER_LOCK_KEY = "three_sheets_leader_lock_v1";
    const MEMORY_KEY = "three_sheets_memory_v1";
    const SESSION_KEY = "user_session";
    const INTERVAL_MS = 5000;
    const LEASE_TTL_MS = 4000;
    const HEARTBEAT_MS = 1500;

    const TAB_ID = "tab_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;

    const listeners = new Set();
    let sheetNames = ["TaiKhoan", "Thanh toán", "Home"];
    let fetcher = null;
    let isLeader = false;
    let isFetching = false;
    let isRunning = false;
    let pollTimer = null;
    let heartbeatTimer = null;
    let ramCache = null;

    function hasActiveSession() {
        try {
            const s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
            return Boolean(s && (s.email || s.id));
        } catch {
            return false;
        }
    }

    function readLock() {
        try {
            const raw = localStorage.getItem(LEADER_LOCK_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function writeLock(lockObj) {
        try {
            localStorage.setItem(LEADER_LOCK_KEY, JSON.stringify(lockObj));
            return true;
        } catch {
            return false;
        }
    }

    function releaseLockIfOwned() {
        const current = readLock();
        if (current && current.ownerId === TAB_ID) {
            try {
                localStorage.removeItem(LEADER_LOCK_KEY);
            } catch {}
        }
        isLeader = false;
    }

    function tryAcquireOrRenewLeader() {
        if (!isRunning || !hasActiveSession() || document.visibilityState === "hidden") {
            if (isLeader) releaseLockIfOwned();
            return false;
        }

        const now = Date.now();
        const current = readLock();

        if (!current || !current.ownerId || current.ownerId === TAB_ID || Number(current.leaseUntil || 0) < now) {
            const ok = writeLock({
                ownerId: TAB_ID,
                leaseUntil: now + LEASE_TTL_MS,
                updatedAt: now
            });
            isLeader = ok;
            return ok;
        }

        isLeader = false;
        return false;
    }

    function notifyListeners(payload) {
        if (!payload) return;
        ramCache = payload;
        listeners.forEach((fn) => {
            try {
                fn(payload);
            } catch (e) {
                console.error("[dongbo] Lỗi callback:", e);
            }
        });
    }

    function saveMemory(bundle) {
        const record = {
            taiKhoan: Array.isArray(bundle?.taiKhoan) ? bundle.taiKhoan : [],
            thanhToan: Array.isArray(bundle?.thanhToan) ? bundle.thanhToan : [],
            home: Array.isArray(bundle?.home) ? bundle.home : [],
            syncedAt: Date.now(),
            leaderTabId: TAB_ID
        };
        ramCache = record;
        try {
            localStorage.setItem(MEMORY_KEY, JSON.stringify(record));
        } catch {}
        return record;
    }

    function getCachedData() {
        if (ramCache) return ramCache;
        try {
            const raw = localStorage.getItem(MEMORY_KEY);
            if (!raw) return null;
            ramCache = JSON.parse(raw);
            return ramCache;
        } catch {
            return null;
        }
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

    async function runLeaderSync({ force = false, claimLeader = false } = {}) {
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

        if (claimLeader && document.visibilityState !== "hidden") {
            writeLock({
                ownerId: TAB_ID,
                leaseUntil: Date.now() + LEASE_TTL_MS,
                updatedAt: Date.now()
            });
            isLeader = true;
        } else if (!tryAcquireOrRenewLeader()) {
            return cached;
        }

        const activeFetcher = typeof fetcher === "function"
            ? () => fetcher(sheetNames)
            : () => fetchSheetsFallback(sheetNames);

        isFetching = true;
        try {
            const res = await activeFetcher(sheetNames);
            const record = saveMemory({
                taiKhoan: defaultExtractRows(res, "TaiKhoan"),
                thanhToan: defaultExtractRows(res, "Thanh toán"),
                home: defaultExtractRows(res, "Home")
            });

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
        const base = getCachedData() || { taiKhoan: [], thanhToan: [], home: [] };
        const addedRows = normalizeAddedRows(addRes, sheetName, fallbackRow);

        const updated = {
            taiKhoan: sheetName === "TaiKhoan" ? mergeRowsIntoSheet(base.taiKhoan, addedRows) : (base.taiKhoan || []),
            thanhToan: sheetName === "Thanh toán" ? mergeRowsIntoSheet(base.thanhToan, addedRows) : (base.thanhToan || []),
            home: sheetName === "Home" ? mergeRowsIntoSheet(base.home, addedRows) : (base.home || [])
        };

        const record = saveMemory(updated);
        if (channel) {
            channel.postMessage({ type: "SYNC_DATA", payload: record });
        }
        notifyListeners(record);

        if (refreshFromServer && hasActiveSession()) {
            try {
                return await runLeaderSync({ force: true, claimLeader: true });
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
        return await runLeaderSync({ force: true, claimLeader: true });
    }

    function tick() {
        if (!isRunning || !hasActiveSession()) {
            stop();
            return;
        }
        if (document.visibilityState === "hidden") {
            if (isLeader) releaseLockIfOwned();
            return;
        }
        if (tryAcquireOrRenewLeader()) {
            runLeaderSync({ force: true }).catch(() => {});
        }
    }

    function stop() {
        isRunning = false;
        ramCache = null;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
        }
        releaseLockIfOwned();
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
        }

        if (!heartbeatTimer) {
            heartbeatTimer = setInterval(() => {
                if (!isRunning || !hasActiveSession()) {
                    stop();
                    return;
                }
                if (isLeader && document.visibilityState !== "hidden") {
                    writeLock({
                        ownerId: TAB_ID,
                        leaseUntil: Date.now() + LEASE_TTL_MS,
                        updatedAt: Date.now()
                    });
                } else {
                    tryAcquireOrRenewLeader();
                }
            }, HEARTBEAT_MS);
        }

        if (!pollTimer) {
            pollTimer = setInterval(tick, INTERVAL_MS);
        }

        if (immediate) {
            const stale = !cached || (Date.now() - Number(cached.syncedAt || 0) >= INTERVAL_MS);
            if (tryAcquireOrRenewLeader()) {
                runLeaderSync({ force: stale }).catch(() => {});
            } else if (stale) {
                runLeaderSync({ force: true, claimLeader: true }).catch(() => {});
            }
        }
    }

    function subscribe(callback) {
        if (typeof callback === "function") {
            listeners.add(callback);
            if (ramCache) {
                try { callback(ramCache); } catch {}
            }
        }
        return () => listeners.delete(callback);
    }

    if (channel) {
        channel.addEventListener("message", (event) => {
            if (!isRunning || !hasActiveSession()) return;
            const msg = event.data;
            if (!msg || typeof msg !== "object") return;
            if (msg.type === "SYNC_DATA" && msg.payload) {
                ramCache = msg.payload;
                notifyListeners(msg.payload);
            }
        });
    }

    global.addEventListener("storage", (e) => {
        if (e.key === SESSION_KEY) {
            if (!hasActiveSession()) {
                stop();
            } else if (isRunning) {
                start({ immediate: true });
            }
            return;
        }
        if (!isRunning || !hasActiveSession()) return;
        if (e.key === MEMORY_KEY && e.newValue) {
            try {
                const parsed = JSON.parse(e.newValue);
                if (parsed) {
                    ramCache = parsed;
                    notifyListeners(parsed);
                }
            } catch {}
        }
        if (e.key === LEADER_LOCK_KEY) {
            tryAcquireOrRenewLeader();
        }
    });

    global.addEventListener("visibilitychange", () => {
        if (!isRunning || !hasActiveSession()) return;
        if (document.visibilityState !== "hidden") {
            const cached = getCachedData();
            if (cached) notifyListeners(cached);
            if (tryAcquireOrRenewLeader()) {
                runLeaderSync({ force: false }).catch(() => {});
            }
        } else if (isLeader) {
            releaseLockIfOwned();
        }
    });

    global.addEventListener("pagehide", releaseLockIfOwned);
    global.addEventListener("beforeunload", releaseLockIfOwned);

    const api = {
        tabId: TAB_ID,
        start,
        stop,
        subscribe,
        getCachedData,
        ingestAfterAdd,
        syncImmediate,
        forceSyncNow: () => runLeaderSync({ force: true, claimLeader: true }),
        isLeader: () => isLeader,
        hasActiveSession
    };

    global.dongbo = api;
    global.SyncCoordinator = api;
})(window);
