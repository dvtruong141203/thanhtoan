(function (global) {
    const SESSION_KEY = "user_session";
    const SHEET_KEYS = {
        thanh_toan: "sheet_thanh_toan",
        tai_khoan: "sheet_tai_khoan",
        home: "sheet_home"
    };
    const OWNED_STORAGE_KEYS = [
        SESSION_KEY,
        SHEET_KEYS.tai_khoan,
        SHEET_KEYS.thanh_toan,
        SHEET_KEYS.home,
        "selected_home_item",
        "home_selected_row"
    ];

    const listeners = new Set();
    let pollTimer = null;
    let isRunning = false;
    let isSyncing = false;
    let queuedSync = false;
    let activeSheets = ["TaiKhoan", "Thanh toán", "Home"];

    function normalizeSheetName(name) {
        const key = String(name || "").trim().toLowerCase();
        if (key === "taikhoan" || key === "tai_khoan") return "taiKhoan";
        if (key === "thanh toán" || key === "thanhtoan" || key === "thanh_toan") return "thanhToan";
        if (key === "home") return "home";
        return key;
    }

    function readJson(key, fallback) {
        try {
            const raw = global.localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    }

    function writeJson(key, val) {
        try {
            global.localStorage.setItem(key, JSON.stringify(val));
        } catch {}
    }

    function pickRows(allData, keys, fallbackKey) {
        for (const k of keys) {
            if (Array.isArray(allData?.[k])) return allData[k];
        }
        return readJson(fallbackKey, []);
    }

    function getCachedData() {
        const taiKhoan = readJson(SHEET_KEYS.tai_khoan, []);
        const thanhToan = readJson(SHEET_KEYS.thanh_toan, []);
        const home = readJson(SHEET_KEYS.home, []);
        return {
            taiKhoan,
            thanhToan,
            home,
            tai_khoan: taiKhoan,
            thanh_toan: thanhToan
        };
    }

    function getSheet(name) {
        const bundle = getCachedData();
        const norm = normalizeSheetName(name);
        return bundle[norm] || [];
    }

    function notify(bundle) {
        listeners.forEach((cb) => {
            try {
                cb(bundle);
            } catch {}
        });
    }

    function saveBundle(allData = {}) {
        const acc = pickRows(allData, ["TaiKhoan", "taiKhoan", "tai_khoan"], SHEET_KEYS.tai_khoan);
        const pay = pickRows(
            allData,
            ["Thanh toán", "ThanhToan", "thanhToan", "thanh_toan"],
            SHEET_KEYS.thanh_toan
        );
        const home = pickRows(allData, ["Home", "home"], SHEET_KEYS.home);

        writeJson(SHEET_KEYS.tai_khoan, acc);
        writeJson(SHEET_KEYS.thanh_toan, pay);
        writeJson(SHEET_KEYS.home, home);

        const bundle = {
            taiKhoan: acc,
            thanhToan: pay,
            home,
            tai_khoan: acc,
            thanh_toan: pay
        };
        notify(bundle);
        return bundle;
    }

    async function syncImmediate() {
        if (typeof global.thanhtoan?.getMultiple !== "function") {
            return getCachedData();
        }
        if (isSyncing) {
            queuedSync = true;
            return getCachedData();
        }
        isSyncing = true;
        try {
            const res = await global.thanhtoan.getMultiple(activeSheets);
            const rawData =
                res?.all_data ||
                res?.data ||
                res?.matched_data ||
                (res && typeof res === "object" ? res : {});
            return saveBundle(rawData);
        } finally {
            isSyncing = false;
            if (queuedSync) {
                queuedSync = false;
                syncImmediate().catch(() => {});
            }
        }
    }

    async function forceSyncNow() {
        return syncImmediate();
    }

    async function ingestAfterAdd(
        sheetName,
        addRes,
        { fallbackRow = null, refreshFromServer = false } = {}
    ) {
        const norm = normalizeSheetName(sheetName);
        const storageKey =
            SHEET_KEYS[
                norm === "taiKhoan" ? "tai_khoan" : norm === "thanhToan" ? "thanh_toan" : "home"
            ];
        if (storageKey && fallbackRow) {
            const current = readJson(storageKey, []);
            const newId = String(addRes?.id || fallbackRow.A || "").trim();
            const rowToSave = newId ? { ...fallbackRow, A: newId } : { ...fallbackRow };
            const exists = newId && current.some((r) => String(r?.A || "").trim() === newId);
            if (!exists) {
                current.push(rowToSave);
                writeJson(storageKey, current);
                notify(getCachedData());
            }
        }
        if (refreshFromServer) {
            return syncImmediate().catch(() => getCachedData());
        }
        return getCachedData();
    }

    function start({ sheets = activeSheets, intervalMs = 15000, immediate = true } = {}) {
        activeSheets = Array.isArray(sheets) && sheets.length ? sheets : activeSheets;
        isRunning = true;
        if (pollTimer) clearInterval(pollTimer);
        if (immediate) {
            syncImmediate().catch(() => {});
        }
        pollTimer = setInterval(() => {
            if (isRunning && !document.hidden) {
                syncImmediate().catch(() => {});
            }
        }, intervalMs);
    }

    function stop() {
        isRunning = false;
        queuedSync = false;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function subscribe(cb) {
        if (typeof cb === "function") listeners.add(cb);
        return () => listeners.delete(cb);
    }

    function clearOwnedStorage() {
        try {
            OWNED_STORAGE_KEYS.forEach((key) => {
                global.localStorage.removeItem(key);
            });
        } catch {}
    }

    function forceLogoutAndClear(redirectUrl = "./login.html") {
        stop();
        clearOwnedStorage();
        if (redirectUrl) {
            global.location.replace(redirectUrl);
        }
    }

    global.addEventListener("storage", (e) => {
        if (e.key === SESSION_KEY && !e.newValue && isRunning) {
            stop();
            global.location.replace("./login.html");
        }
    });

    global.dongbo = {
        sessionKey: SESSION_KEY,
        ownedKeys: [...OWNED_STORAGE_KEYS],
        getCachedData,
        getSheet,
        syncImmediate,
        forceSyncNow,
        ingestAfterAdd,
        start,
        stop,
        subscribe,
        clearOwnedStorage,
        forceLogoutAndClear
    };
})(window);
