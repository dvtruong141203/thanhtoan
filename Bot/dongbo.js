(function (global) {
    var SESSION_KEY = "user_session";
    var LEADER_KEY = "sync_leader_state";
    var CHANNEL_NAME = "dinh_truong_dongbo_channel";
    var LOGIN_URL = "./login.html";
    var SHEET_KEYS = {
        thanh_toan: "sheet_thanh_toan",
        tai_khoan: "sheet_tai_khoan",
        home: "sheet_home"
    };
    var THREE_SHEET_KEYS = [
        SHEET_KEYS.tai_khoan,
        SHEET_KEYS.thanh_toan,
        SHEET_KEYS.home
    ];
    var OWNED_KEYS = [
        SESSION_KEY,
        LEADER_KEY,
        SHEET_KEYS.tai_khoan,
        SHEET_KEYS.thanh_toan,
        SHEET_KEYS.home,
        "selected_home_item",
        "home_selected_row"
    ];

    var SYNC_INTERVAL_MS = 4000;
    var LEASE_TTL_MS = 9000;
    var HEARTBEAT_MS = 2500;
    var SYNC_STALL_TIMEOUT_MS = 15000;
    var TICK_MS = 1000;
    var TAB_ID = "tab_" + Date.now() + "_" + Math.floor(Math.random() * 100000);

    var listeners = [];
    var tickTimer = null;
    var heartbeatTimer = null;
    var stallTimer = null;
    var isRunning = false;
    var isSyncing = false;
    var syncStartedAt = 0;
    var activeSheets = ["TaiKhoan", "Thanh toán", "Home"];
    var bc = null;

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

    function removeStorageKey(key) {
        try {
            global.localStorage.removeItem(key);
        } catch (e) {}
    }

    function clearOwnedStorage() {
        for (var i = 0; i < OWNED_KEYS.length; i++) {
            removeStorageKey(OWNED_KEYS[i]);
        }
        for (var j = 0; j < THREE_SHEET_KEYS.length; j++) {
            removeStorageKey(THREE_SHEET_KEYS[j]);
        }
        removeStorageKey(SESSION_KEY);
    }

    function clearSyncTimers() {
        if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
        }
        if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
        }
    }

    function releaseLeader(forceExpire) {
        clearSyncTimers();
        var cur = readLeader();
        if (cur.tabId === TAB_ID) {
            writeLeader("", 0, forceExpire ? 0 : cur.lastFetchAt);
        }
    }

    function stopInternal() {
        isRunning = false;
        isSyncing = false;
        syncStartedAt = 0;
        if (tickTimer) {
            clearInterval(tickTimer);
            tickTimer = null;
        }
        releaseLeader(false);
    }

    function redirectToLogin(targetUrl) {
        var target = targetUrl === undefined ? LOGIN_URL : targetUrl;
        if (!target) return;
        var curPath = String((global.location && global.location.pathname) || "").toLowerCase();
        if (curPath.indexOf("/login.html") !== -1) return;
        try { global.location.replace(target); } catch (e) { global.location.href = target; }
    }

    function forceLogoutAndClear(redirectUrl) {
        stopInternal();
        clearOwnedStorage();
        emitChannel({ type: "logout", sender: TAB_ID });
        redirectToLogin(redirectUrl);
    }

    function hasValidSession() {
        var sess = readJson(SESSION_KEY, null);
        if (!sess || typeof sess !== "object") return false;
        var email = String(sess.email || "").trim();
        var id = String(sess.id || "").trim();
        return Boolean(email || id);
    }

    function extractAccountsFromResponse(resOrBundle) {
        if (!resOrBundle || typeof resOrBundle !== "object") return null;
        var src = (resOrBundle.all_data && typeof resOrBundle.all_data === "object")
            ? resOrBundle.all_data
            : resOrBundle;
        if (Array.isArray(src.taiKhoan)) return src.taiKhoan;
        if (Array.isArray(src.tai_khoan)) return src.tai_khoan;
        if (Array.isArray(src.TaiKhoan)) return src.TaiKhoan;
        return null;
    }

    function reconcileAuthWithResponse(sessionOverride, resOrBundle, strictEmpty) {
        var sess = sessionOverride !== undefined ? sessionOverride : readJson(SESSION_KEY, null);
        if (!sess || typeof sess !== "object") {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }

        var sessId = String(sess.id || "").trim();
        var sessEmail = String(sess.email || "").trim().toLowerCase();
        if (!sessId && !sessEmail) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }

        var accounts = extractAccountsFromResponse(resOrBundle);
        if (!Array.isArray(accounts)) {
            var cached = getCachedData();
            accounts = Array.isArray(cached.taiKhoan) ? cached.taiKhoan : null;
        }
        if (!Array.isArray(accounts)) return true;

        if (accounts.length === 0) {
            var prevAcc = readJson(SHEET_KEYS.tai_khoan, []);
            if (strictEmpty || (Array.isArray(prevAcc) && prevAcc.length > 0)) {
                forceLogoutAndClear(LOGIN_URL);
                return false;
            }
            return true;
        }

        var found = null;
        for (var i = 0; i < accounts.length; i++) {
            var r = accounts[i];
            if (!r || typeof r !== "object") continue;
            var rId = String(r.A || "").trim();
            var rEmail = String(r.C || "").trim().toLowerCase();
            if ((sessId && rId && rId === sessId) || (sessEmail && rEmail && rEmail === sessEmail)) {
                found = r;
                break;
            }
        }

        if (!found) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }

        var rowId = String(found.A || "").trim();
        var rowEmail = String(found.C || "").trim().toLowerCase();
        var rowRole = String(found.F || "user").trim().toLowerCase();
        var sessRole = String(sess.role || "user").trim().toLowerCase();

        if (sessId && rowId && rowId !== sessId) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }
        if (sessEmail && rowEmail && rowEmail !== sessEmail) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }
        if (sessRole && rowRole && rowRole !== sessRole) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }

        var sessPw = sess.password !== undefined && sess.password !== null ? String(sess.password).trim() : "";
        var rowPw = found.D !== undefined && found.D !== null ? String(found.D).trim() : "";
        if (sessPw && rowPw !== sessPw) {
            forceLogoutAndClear(LOGIN_URL);
            return false;
        }

        return true;
    }

    function verifySessionAgainstBundle(bundle, strictEmptyAccounts) {
        return reconcileAuthWithResponse(readJson(SESSION_KEY, null), bundle, strictEmptyAccounts);
    }

    function ensureAuthenticated(redirectUrl) {
        if (!hasValidSession()) {
            forceLogoutAndClear(redirectUrl === undefined ? LOGIN_URL : redirectUrl);
            return false;
        }
        return verifySessionAgainstBundle(getCachedData(), false);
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
        return bundle[normalizeSheet(name)] || [];
    }

    function notify(bundle) {
        var copy = listeners.slice();
        for (var i = 0; i < copy.length; i++) {
            try {
                copy[i](bundle);
            } catch (e) {}
        }
    }

    function emitChannel(msg) {
        if (!bc) return;
        try {
            bc.postMessage(msg);
        } catch (e) {}
    }

    function initChannel() {
        if (typeof global.BroadcastChannel !== "function") return;
        try {
            bc = new global.BroadcastChannel(CHANNEL_NAME);
            bc.onmessage = function (ev) {
                var data = ev && ev.data;
                if (!data || typeof data !== "object" || data.sender === TAB_ID) return;

                if (data.type === "logout") {
                    stopInternal();
                    clearOwnedStorage();
                    redirectToLogin(LOGIN_URL);
                    return;
                }

                if (data.type === "bundle_updated") {
                    var nextBundle = (data.bundle && typeof data.bundle === "object") ? data.bundle : getCachedData();
                    if (!verifySessionAgainstBundle(nextBundle, false)) return;
                    notify(nextBundle);
                }
            };
        } catch (e) {
            bc = null;
        }
    }

    function readLeader() {
        var st = readJson(LEADER_KEY, null);
        if (!st || typeof st !== "object") {
            return { tabId: "", expiresAt: 0, lastFetchAt: 0 };
        }
        return {
            tabId: String(st.tabId || ""),
            expiresAt: Number(st.expiresAt) || 0,
            lastFetchAt: Number(st.lastFetchAt) || 0
        };
    }

    function writeLeader(tabId, expiresAt, lastFetchAt) {
        writeJson(LEADER_KEY, {
            tabId: tabId,
            expiresAt: expiresAt,
            lastFetchAt: lastFetchAt
        });
    }

    function resetStalledSyncIfNeeded(now) {
        if (!isSyncing) return;
        if (!syncStartedAt || now - syncStartedAt >= SYNC_STALL_TIMEOUT_MS) {
            isSyncing = false;
            syncStartedAt = 0;
            releaseLeader(false);
        }
    }

    function renewLeaseIfLeader() {
        if (!isRunning || !isSyncing) return;
        if (!hasValidSession()) {
            forceLogoutAndClear(LOGIN_URL);
            return;
        }
        var now = Date.now();
        if (syncStartedAt && now - syncStartedAt >= SYNC_STALL_TIMEOUT_MS) {
            resetStalledSyncIfNeeded(now);
            return;
        }
        var cur = readLeader();
        if (cur.tabId === TAB_ID) {
            writeLeader(TAB_ID, now + LEASE_TTL_MS, cur.lastFetchAt);
        }
    }

    function startSyncWatchdog() {
        clearSyncTimers();
        heartbeatTimer = setInterval(renewLeaseIfLeader, HEARTBEAT_MS);
        stallTimer = setTimeout(function () {
            if (!isSyncing) return;
            var cur = readLeader();
            isSyncing = false;
            syncStartedAt = 0;
            clearSyncTimers();
            if (cur.tabId === TAB_ID) {
                writeLeader("", 0, cur.lastFetchAt);
            }
        }, SYNC_STALL_TIMEOUT_MS);
    }

    function tryAcquireLeader(now) {
        var cur = readLeader();
        var canTake = !cur.tabId || cur.tabId === TAB_ID || cur.expiresAt <= now;
        if (!canTake) return false;
        writeLeader(TAB_ID, now + LEASE_TTL_MS, cur.lastFetchAt);
        var check = readLeader();
        return check.tabId === TAB_ID;
    }

    function saveBundle(allData, fromServer) {
        var src = allData && typeof allData === "object" ? allData : {};
        var acc = pickArray(src, ["TaiKhoan", "taiKhoan", "tai_khoan"], SHEET_KEYS.tai_khoan);
        var pay = pickArray(src, ["Thanh toán", "ThanhToan", "thanhToan", "thanh_toan"], SHEET_KEYS.thanh_toan);
        var home = pickArray(src, ["Home", "home"], SHEET_KEYS.home);

        var bundle = {
            taiKhoan: acc,
            thanhToan: pay,
            home: home,
            tai_khoan: acc,
            thanh_toan: pay
        };

        if (!reconcileAuthWithResponse(readJson(SESSION_KEY, null), bundle, Boolean(fromServer))) {
            return getCachedData();
        }

        writeJson(SHEET_KEYS.tai_khoan, acc);
        writeJson(SHEET_KEYS.thanh_toan, pay);
        writeJson(SHEET_KEYS.home, home);

        notify(bundle);
        emitChannel({ type: "bundle_updated", sender: TAB_ID, bundle: bundle });
        return bundle;
    }

    function runFetch(force) {
        if (!hasValidSession()) {
            forceLogoutAndClear(LOGIN_URL);
            return Promise.resolve(getCachedData());
        }
        if (!global.thanhtoan || typeof global.thanhtoan.getMultiple !== "function") {
            return Promise.resolve(getCachedData());
        }

        var now = Date.now();
        resetStalledSyncIfNeeded(now);
        if (isSyncing) {
            return Promise.resolve(getCachedData());
        }

        var cur = readLeader();
        if (!force && now - cur.lastFetchAt < SYNC_INTERVAL_MS) {
            return Promise.resolve(getCachedData());
        }

        isSyncing = true;
        syncStartedAt = now;
        writeLeader(TAB_ID, now + LEASE_TTL_MS, now);
        startSyncWatchdog();

        return global.thanhtoan.getMultiple(activeSheets)
            .then(function (res) {
                isSyncing = false;
                syncStartedAt = 0;
                clearSyncTimers();
                if (!reconcileAuthWithResponse(readJson(SESSION_KEY, null), res, true)) {
                    return getCachedData();
                }
                var afterCur = readLeader();
                if (afterCur.tabId === TAB_ID) {
                    writeLeader(TAB_ID, Date.now() + LEASE_TTL_MS, Date.now());
                }
                var raw = (res && res.all_data) || (res && typeof res === "object" ? res : {});
                return saveBundle(raw, true);
            })
            .catch(function (err) {
                isSyncing = false;
                syncStartedAt = 0;
                releaseLeader(false);
                throw err;
            });
    }

    function syncImmediate() {
        return runFetch(false);
    }

    function forceSyncNow() {
        return runFetch(true);
    }

    function tick() {
        if (!isRunning) return;
        if (!hasValidSession()) {
            forceLogoutAndClear(LOGIN_URL);
            return;
        }
        var now = Date.now();
        resetStalledSyncIfNeeded(now);
        if (!tryAcquireLeader(now)) return;

        var cur = readLeader();
        if (now - cur.lastFetchAt >= SYNC_INTERVAL_MS) {
            runFetch(false).catch(function () {});
        }
    }

    function ingestAfterAdd(sheetName, addRes, opts) {
        if (!hasValidSession()) {
            forceLogoutAndClear(LOGIN_URL);
            return Promise.resolve(getCachedData());
        }
        var options = opts || {};
        var fallbackRow = options.fallbackRow || null;
        var refreshFromServer = Boolean(options.refreshFromServer);
        var norm = normalizeSheet(sheetName);
        var storageKey = norm === "taiKhoan"
            ? SHEET_KEYS.tai_khoan
            : (norm === "thanhToan" ? SHEET_KEYS.thanh_toan : SHEET_KEYS.home);

        if (addRes && addRes.all_data && typeof addRes.all_data === "object") {
            saveBundle(addRes.all_data, true);
            var st = readLeader();
            writeLeader(st.tabId || TAB_ID, Math.max(st.expiresAt, Date.now() + LEASE_TTL_MS), Date.now());
            return Promise.resolve(getCachedData());
        }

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
                var updated = getCachedData();
                notify(updated);
                emitChannel({ type: "bundle_updated", sender: TAB_ID, bundle: updated });
            }
        }

        if (refreshFromServer) {
            return forceSyncNow().catch(function () { return getCachedData(); });
        }
        return Promise.resolve(getCachedData());
    }

    function start(opts) {
        if (!ensureAuthenticated(LOGIN_URL)) return;
        var options = opts || {};
        if (Array.isArray(options.sheets) && options.sheets.length) {
            activeSheets = options.sheets;
        }

        isRunning = true;
        if (tickTimer) {
            clearInterval(tickTimer);
            tickTimer = null;
        }

        if (options.immediate !== false) {
            tick();
        }
        tickTimer = setInterval(tick, TICK_MS);
    }

    function stop() {
        stopInternal();
    }

    function subscribe(cb) {
        if (typeof cb !== "function") return function () {};
        listeners.push(cb);
        return function () {
            var idx = listeners.indexOf(cb);
            if (idx !== -1) listeners.splice(idx, 1);
        };
    }

    initChannel();

    if (typeof global.addEventListener === "function") {
        global.addEventListener("storage", function (e) {
            if (!e) return;
            if (e.key === SESSION_KEY && !e.newValue) {
                forceLogoutAndClear(LOGIN_URL);
                return;
            }
            if (!verifySessionAgainstBundle(getCachedData(), false)) return;
            if (
                e.key === SHEET_KEYS.tai_khoan ||
                e.key === SHEET_KEYS.thanh_toan ||
                e.key === SHEET_KEYS.home
            ) {
                notify(getCachedData());
            }
        });

        global.addEventListener("beforeunload", function () {
            releaseLeader(false);
            if (bc) {
                try { bc.close(); } catch (e) {}
                bc = null;
            }
        });
        global.addEventListener("pagehide", function () {
            releaseLeader(false);
        });
    }

    global.dongbo = {
        sessionKey: SESSION_KEY,
        ownedKeys: OWNED_KEYS.slice(),
        syncIntervalMs: SYNC_INTERVAL_MS,
        hasValidSession: hasValidSession,
        reconcileAuthWithResponse: reconcileAuthWithResponse,
        verifySessionAgainstBundle: verifySessionAgainstBundle,
        ensureAuthenticated: ensureAuthenticated,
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
