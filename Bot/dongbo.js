// Đường dẫn: Bot/dongbo.js
(function (global) {
    "use strict";

    const CHANNEL_NAME = "three_sheets_dongbo_channel_v1";
    const LEADER_LOCK_KEY = "three_sheets_leader_lock_v1";
    const MEMORY_KEY = "three_sheets_memory_v1";
    const INTERVAL_MS = 5000;
    const LEASE_TTL_MS = 3500;
    const HEARTBEAT_MS = 1500;

    const TAB_ID = "tab_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;

    const listeners = new Set();
    let sheetNames = ["TaiKhoan", "Thanh toán", "Home"];
    let fetcher = null;
    let isLeader = false;
    let isFetching = false;
    let pollTimer = null;
    let heartbeatTimer = null;

    function readLock() {
        try {
            return JSON.parse(localStorage.getItem(LEADER_LOCK_KEY) || "null");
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
        if (document.visibilityState !== "visible") {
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
        listeners.forEach((fn) => {
            try {
                fn(payload);
            } catch {}
        });
    }

    function saveMemory(bundle) {
        const record = {
            taiKhoan: Array.isArray(bundle?.taiKhoan) ? bundle.taiKhoan : [],
            thanhToan: Array.isArray(bundle?.thanhToan) ? bundle.thanhToan : [],
            home: Array.isArray(bundle?.home) ? bundle.home : [],
            raw: bundle?.raw ?? null,
            syncedAt: Date.now(),
            leaderTabId: TAB_ID
        };
        try {
            localStorage.setItem(MEMORY_KEY, JSON.stringify(record));
        } catch {}
        return record;
    }

    function getCachedData() {
        try {
            return JSON.parse(localStorage.getItem(MEMORY_KEY) || "null");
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

    async function runLeaderSync({ force = false } = {}) {
        if (isFetching) return null;
        if (!tryAcquireOrRenewLeader()) return null;

        const cached = getCachedData();
        if (!force && cached && Date.now() - Number(cached.syncedAt || 0) < INTERVAL_MS - 300) {
            return cached;
        }

        const activeFetcher = fetcher || (global.thanhtoan && typeof global.thanhtoan.getMultiple === "function"
            ? () => global.thanhtoan.getMultiple(sheetNames)
            : null);

        if (!activeFetcher) return null;

        isFetching = true;
        try {
            const res = await activeFetcher(sheetNames);
            const record = saveMemory({
                taiKhoan: defaultExtractRows(res, "TaiKhoan"),
                thanhToan: defaultExtractRows(res, "Thanh toán"),
                home: defaultExtractRows(res, "Home"),
                raw: res
            });

            if (channel) {
                channel.postMessage({ type: "SYNC_DATA", payload: record });
            }
            notifyListeners(record);
            return record;
        } catch (err) {
            if (channel) {
                channel.postMessage({
                    type: "SYNC_ERROR",
                    error: err && err.message ? err.message : "Lỗi đồng bộ"
                });
            }
            throw err;
        } finally {
            isFetching = false;
        }
    }

    function tick() {
        if (document.visibilityState !== "visible") {
            if (isLeader) releaseLockIfOwned();
            return;
        }
        if (tryAcquireOrRenewLeader()) {
            runLeaderSync({ force: false }).catch(() => {});
        }
    }

    function start({ sheets, customFetcher } = {}) {
        if (Array.isArray(sheets) && sheets.length) {
            sheetNames = sheets.slice();
        }
        if (typeof customFetcher === "function") {
            fetcher = customFetcher;
        }

        if (!heartbeatTimer) {
            heartbeatTimer = setInterval(() => {
                if (isLeader && document.visibilityState === "visible") {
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

        const cached = getCachedData();
        if (cached) {
            notifyListeners(cached);
        }

        if (tryAcquireOrRenewLeader()) {
            runLeaderSync({ force: false }).catch(() => {});
        }
    }

    function subscribe(callback) {
        if (typeof callback === "function") {
            listeners.add(callback);
        }
        return () => listeners.delete(callback);
    }

    if (channel) {
        channel.addEventListener("message", (event) => {
            const msg = event.data;
            if (!msg || typeof msg !== "object") return;
            if (msg.type === "SYNC_DATA" && msg.payload) {
                notifyListeners(msg.payload);
            }
        });
    }

    global.addEventListener("storage", (e) => {
        if (e.key === MEMORY_KEY && e.newValue) {
            try {
                const parsed = JSON.parse(e.newValue);
                if (parsed) notifyListeners(parsed);
            } catch {}
        }
        if (e.key === LEADER_LOCK_KEY) {
            tryAcquireOrRenewLeader();
        }
    });

    global.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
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
        subscribe,
        getCachedData,
        forceSyncNow: () => runLeaderSync({ force: true }),
        isLeader: () => isLeader
    };

    global.dongbo = api;
    global.SyncCoordinator = api;
})(window);
