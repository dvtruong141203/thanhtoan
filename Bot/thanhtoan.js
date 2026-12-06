(function (global) {
    var ENDPOINTS = [
        "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec"
    ];
    var API_KEY = "DINH_TRUONG_2K3";
    var TIMEOUT_MS = 12000;
    var READ_ACTIONS = {
        get: true,
        get_multiple: true,
        check: true,
        get_sheet_id: true
    };

    var cursor = 0;

    function getEndpoints() {
        var list = [];
        for (var i = 0; i < ENDPOINTS.length; i++) {
            var u = String(ENDPOINTS[i] || "").trim();
            if (u) list.push(u);
        }
        return list;
    }

    function copyCols(src, dst, skipAB) {
        if (!src || typeof src !== "object") return dst;
        var keys = Object.keys(src);
        for (var i = 0; i < keys.length; i++) {
            var rawKey = keys[i];
            var col = String(rawKey).trim().toUpperCase();
            if (!/^[A-Z]{1,2}$/.test(col)) continue;
            if (skipAB && (col === "A" || col === "B")) continue;
            dst[col] = src[rawKey];
        }
        return dst;
    }

    function postSingle(url, payload) {
        var controller = typeof AbortController === "function" ? new AbortController() : null;
        var timer = null;
        var timedOut = false;

        var bodyObj = { api_key: API_KEY };
        if (payload && typeof payload === "object") {
            var pKeys = Object.keys(payload);
            for (var i = 0; i < pKeys.length; i++) {
                bodyObj[pKeys[i]] = payload[pKeys[i]];
            }
        }

        var fetchOpts = {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify(bodyObj)
        };
        if (controller) {
            fetchOpts.signal = controller.signal;
            timer = setTimeout(function () {
                timedOut = true;
                try { controller.abort(); } catch (e) {}
            }, TIMEOUT_MS);
        }

        return fetch(url, fetchOpts)
            .then(function (res) {
                return res.text().then(function (rawText) {
                    return { res: res, rawText: rawText };
                });
            })
            .then(function (pack) {
                if (timer) clearTimeout(timer);
                var data = null;
                try {
                    data = JSON.parse(pack.rawText);
                } catch (e) {
                    throw new Error("Phản hồi không hợp lệ (HTTP " + pack.res.status + ")");
                }
                if (!pack.res.ok || (data && data.status === "error")) {
                    throw new Error((data && data.message) || ("Lỗi máy chủ (HTTP " + pack.res.status + ")"));
                }
                return data;
            })
            .catch(function (err) {
                if (timer) clearTimeout(timer);
                if (timedOut || (err && err.name === "AbortError")) {
                    throw new Error("Kết nối quá thời gian quy định.");
                }
                throw err;
            });
    }

    function sendPayload(payload) {
        var pool = getEndpoints();
        if (!pool.length) {
            return Promise.reject(new Error("Chưa cấu hình endpoint Apps Script."));
        }

        var start = cursor % pool.length;
        cursor = (cursor + 1) % pool.length;
        var actionName = payload && payload.action ? String(payload.action) : "";
        var maxTries = READ_ACTIONS[actionName] ? pool.length : 1;
        var attempt = 0;
        var lastErr = null;

        function nextTry() {
            if (attempt >= maxTries) {
                return Promise.reject(lastErr || new Error("Không thể kết nối máy chủ."));
            }
            var targetUrl = pool[(start + attempt) % pool.length];
            attempt += 1;
            return postSingle(targetUrl, payload).catch(function (err) {
                lastErr = err;
                return nextTry();
            });
        }

        return nextTry();
    }

    function applyTarget(dst, target) {
        if (!target || typeof target !== "object") return dst;
        if (target.row !== undefined && target.row !== null && target.row !== "") {
            dst.row = target.row;
        }
        if (target.id !== undefined && target.id !== null && target.id !== "") {
            dst.id = String(target.id);
        }
        return dst;
    }

    function sheetApi(sheetName) {
        return {
            get: function () {
                return sendPayload({ action: "get", sheet: sheetName }).then(function (res) {
                    if (res && res.all_data && Array.isArray(res.all_data[sheetName])) {
                        res.data = res.all_data[sheetName];
                    }
                    return res;
                });
            },
            check: function (criteria) {
                var payload = { action: "check", sheet: sheetName };
                copyCols(criteria, payload, false);
                return sendPayload(payload);
            },
            add: function (rowData) {
                if (Array.isArray(rowData)) {
                    var cleanArr = [];
                    for (var i = 0; i < rowData.length; i++) {
                        cleanArr.push(copyCols(rowData[i], {}, false));
                    }
                    return sendPayload({ action: "add", sheet: sheetName, data: cleanArr });
                }
                var payload = { action: "add", sheet: sheetName };
                copyCols(rowData, payload, false);
                return sendPayload(payload);
            },
            addId: function (rowData) {
                var payload;
                if (Array.isArray(rowData)) {
                    var cleanArr = [];
                    for (var i = 0; i < rowData.length; i++) {
                        cleanArr.push(copyCols(rowData[i], {}, true));
                    }
                    payload = { action: "add_id", sheet: sheetName, data: cleanArr };
                } else {
                    payload = { action: "add_id", sheet: sheetName };
                    copyCols(rowData, payload, true);
                }

                return sendPayload(payload).then(function (res) {
                    var ids = (res && Array.isArray(res.created_ids)) ? res.created_ids : [];
                    var id = ids.length ? String(ids[0]) : "";
                    var rows = (res && res.all_data && Array.isArray(res.all_data[sheetName]))
                        ? res.all_data[sheetName]
                        : [];
                    var createdRow = null;
                    if (id) {
                        for (var j = rows.length - 1; j >= 0; j--) {
                            if (String((rows[j] && rows[j].A) || "") === id) {
                                createdRow = rows[j];
                                break;
                            }
                        }
                    }
                    res.id = id;
                    res.time = createdRow && createdRow.B ? String(createdRow.B) : "";
                    if (createdRow && createdRow.row != null) res.row = createdRow.row;
                    return res;
                });
            },
            edit: function (target, updates) {
                var payload = { action: "edit", sheet: sheetName };
                applyTarget(payload, target);
                copyCols(updates, payload, false);
                return sendPayload(payload);
            },
            del: function (target) {
                var payload = { action: "delete", sheet: sheetName };
                applyTarget(payload, target);
                return sendPayload(payload);
            }
        };
    }

    var thanhtoan = function (sheetName) {
        return sheetApi(sheetName);
    };
    thanhtoan.endpoints = ENDPOINTS;
    thanhtoan.getMultiple = function (sheets) {
        return sendPayload({
            action: "get_multiple",
            sheets: Array.isArray(sheets) ? sheets : []
        });
    };
    thanhtoan.setSheetId = function (sheetId) {
        return sendPayload({ action: "set_sheet_id", sheet_id: sheetId });
    };
    thanhtoan.getSheetId = function () {
        return sendPayload({ action: "get_sheet_id" });
    };
    thanhtoan.clearSheetId = function () {
        return sendPayload({ action: "clear_sheet_id" });
    };

    global.thanhtoan = thanhtoan;
})(window);
