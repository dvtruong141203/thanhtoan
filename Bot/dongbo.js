(function (global) {
    var SESSION_KEY = "user_session";
    var SHEET_KEYS = {
        thanh_toan: "sheet_thanh_toan",
        tai_khoan: "sheet_tai_khoan",
        home: "sheet_home"
    };
    var OWNED_KEYS = [
        SESSION_KEY,
        SHEET_KEYS.tai_khoan,
        SHEET_KEYS.thanh_toan,
        SHEET_KEYS.home,
        "selected_home_item",
        "home_selected_row"
    ];

    var listeners = [];
    var pollTimer = null;
    var isRunning = false;
    var isSyncing = false;
    var queuedSync = false;
    var activeSheets = ["TaiKhoan", "Thanh toán", "Home"];

    function normalizeSheet(name) {
        var key = String(name || "").trim().toLowerCase();
        if (key === "taikhoan" || key === "tai_khoan") return "taiKhoan";
        if (key === "thanh toán" || key === "thanhtoan" || key === "thanh_toan") return "thanhToan";
        if (key === "home") return "home";
        return key;
    }

    function readJson(key, fallback) {
        try {
            var raw = global.localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    }

    function writeJson(key, val) {
        try {
            global.localStorage.setItem(key, JSON.stringify(val));
        } catch (e) {}
    }

    function pickArray(obj, names, fallbackKey) {
        if (obj && typeof obj === "object") {
            for (var i = 0; i < names.length; i++) {
                if (Array.isArray(obj[names[i]])) return obj[names[i]];
            }
        }
        return readJson(fallbackKey, []);
    }

    function getCachedData() {
        var taiKhoan = readJson(SHEET_KEYS.tai_khoan, []);
        var thanhToan = readJson(SHEET_KEYS.thanh_toan, []);
        var home = readJson(SHEET_KEYS.home, []);
        return {
            taiKhoan: taiKhoan,
            thanhToan: thanhToan,
            home: home,
            tai_khoan: taiKhoan,
            thanh_toan: thanhToan
        };
    }

    function getSheet(name) {
        var bundle = getCachedData();
        var norm = normalizeSheet(name);
        return bundle[norm] || [];
    }

    function notify(bundle) {
        var copy = listeners.slice();
        for (var i = 0; i < copy.length; i++) {
            try {
                copy[i](bundle);
            } catch (e) {}
        }
    }

    function saveBundle(allData) {
        var src = allData && typeof allData === "object" ? allData : {};
        var acc = pickArray(src, ["TaiKhoan", "taiKhoan", "tai_khoan"], SHEET_KEYS.tai_khoan);
        var pay = pickArray(src, ["Thanh toán", "ThanhToan", "thanhToan", "thanh_toan"], SHEET_KEYS.thanh_toan);
        var home = pickArray(src, ["Home", "home"], SHEET_KEYS.home);

        writeJson(SHEET_KEYS.tai_khoan, acc);
        writeJson(SHEET_KEYS.thanh_toan, pay);
        writeJson(SHEET_KEYS.home, home);

        var bundle = {
            taiKhoan: acc,
            thanhToan: pay,
            home: home,
            tai_khoan: acc,
            thanh_toan: pay
        };
        notify(bundle);
        return bundle;
    }

    function syncImmediate() {
        if (!global.thanhtoan || typeof global.thanhtoan.getMultiple !== "function") {
            return Promise.resolve(getCachedData());
        }
        if (isSyncing) {
            queuedSync = true;
            return Promise.resolve(getCachedData());
        }
        isSyncing = true;
        return global.thanhtoan.getMultiple(activeSheets)
            .then(function (res) {
                var raw = (res && (res.all_data || res.data || res.matched_data)) || (res && typeof res === "object" ? res : {});
                return saveBundle(raw);
            })
            .then(
                function (bundle) {
                    isSyncing = false;
                    if (queuedSync) {
                        queuedSync = false;
                        syncImmediate().catch(function () {});
                    }
                    return bundle;
                },
                function (err) {
                    isSyncing = false;
                    if (queuedSync) {
                        queuedSync = false;
                        syncImmediate().catch(function () {});
                    }
                    throw err;
                }
            );
    }

    function forceSyncNow() {
        return syncImmediate();
    }

    function ingestAfterAdd(sheetName, addRes, opts) {
        var options = opts || {};
        var fallbackRow = options.fallbackRow || null;
        var refreshFromServer = Boolean(options.refreshFromServer);
        var norm = normalizeSheet(sheetName);
        var storageKey = norm === "taiKhoan"
            ? SHEET_KEYS.tai_khoan
            : (norm === "thanhToan" ? SHEET_KEYS.thanh_toan : SHEET_KEYS.home);

        if (storageKey && fallbackRow && typeof fallbackRow === "object") {
            var current = readJson(storageKey, []);
            if (!Array.isArray(current)) current = [];
            var newId = String((addRes && addRes.id) || fallbackRow.A || "").trim();
            var rowSave = {};
            var ks = Object.keys(fallbackRow);
            for (var i = 0; i < ks.length; i++) rowSave[ks[i]] = fallbackRow[ks[i]];
            if (newId) rowSave.A = newId;

            var exists = false;
            if (newId) {
                for (var j = 0; j < current.length; j++) {
                    if (String((current[j] && current[j].A) || "").trim() === newId) {
                        exists = true;
                        break;
                    }
                }
            }
            if (!exists) {
                current.push(rowSave);
                writeJson(storageKey, current);
                notify(getCachedData());
            }
        }

        if (refreshFromServer) {
            return syncImmediate().catch(function () { return getCachedData(); });
        }
        return Promise.resolve(getCachedData());
    }

    function start(opts) {
        var options = opts || {};
        if (Array.isArray(options.sheets) && options.sheets.length) {
            activeSheets = options.sheets;
        }
        var intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 15000;
        var immediate = options.immediate !== false;

        isRunning = true;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (immediate) {
            syncImmediate().catch(function () {});
        }
        pollTimer = setInterval(function () {
            if (isRunning && !document.hidden) {
                syncImmediate().catch(function () {});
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
        if (typeof cb !== "function") return function () {};
        listeners.push(cb);
        return function () {
            var idx = listeners.indexOf(cb);
            if (idx !== -1) listeners.splice(idx, 1);
        };
    }

    function clearOwnedStorage() {
        try {
            for (var i = 0; i < OWNED_KEYS.length; i++) {
                global.localStorage.removeItem(OWNED_KEYS[i]);
            }
        } catch (e) {}
    }

    function forceLogoutAndClear(redirectUrl) {
        var target = redirectUrl === undefined ? "./login.html" : redirectUrl;
        stop();
        clearOwnedStorage();
        if (target) {
            try { global.location.replace(target); } catch (e) { global.location.href = target; }
        }
    }

    if (typeof global.addEventListener === "function") {
        global.addEventListener("storage", function (e) {
            if (e && e.key === SESSION_KEY && !e.newValue && isRunning) {
                stop();
                try { global.location.replace("./login.html"); } catch (e2) {}
            }
        });
    }

    global.dongbo = {
        sessionKey: SESSION_KEY,
        ownedKeys: OWNED_KEYS.slice(),
        getCachedData: getCachedData,
        getSheet: getSheet,
        syncImmediate: syncImmediate,
        forceSyncNow: forceSyncNow,
        ingestAfterAdd: ingestAfterAdd,
        start: start,
        stop: stop,
        subscribe: subscribe,
        clearOwnedStorage: clearOwnedStorage,
        forceLogoutAndClear: forceLogoutAndClear
    };
})(window);
