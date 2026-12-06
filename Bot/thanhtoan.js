(function (global) {
    var ENDPOINTS = [
        "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec"
    ];
    var TIMEOUT_MS = 12000;
    var READ_ACTIONS = {
        get: true,
        getMultiple: true,
        check: true
    };

    var cursor = 0;

    function getEndpoints() {
        var list = [];
        for (var i = 0; i < ENDPOINTS.length; i++) {
            var u = String(ENDPOINTS[i] || "").trim();
            if (u && u.indexOf("REPLACE_ENDPOINT_") === -1) {
                list.push(u);
            }
        }
        return list;
    }

    function pad2(n) {
        return n < 10 ? "0" + n : String(n);
    }

    function makeId() {
        var now = new Date();
        var yy = String(now.getFullYear()).slice(-2);
        var mm = pad2(now.getMonth() + 1);
        var dd = pad2(now.getDate());
        var rand = String(Math.floor(100000 + Math.random() * 900000));
        return yy + mm + dd + rand;
    }

    function nowStamp() {
        var d = new Date();
        var t = pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
        var dt = pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear();
        return t + " " + dt;
    }

    function postSingle(url, payload) {
        var controller = typeof AbortController === "function" ? new AbortController() : null;
        var timer = null;
        var timedOut = false;

        var fetchOpts = {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify(payload || {})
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
                if (!pack.res.ok || (data && (data.ok === false || data.success === false))) {
                    var errMsg = (data && (data.error || data.message)) || ("Lỗi máy chủ (HTTP " + pack.res.status + ")");
                    throw new Error(errMsg);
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

    function mergeRow(baseTime, rowData) {
        var out = { B: baseTime };
        if (rowData && typeof rowData === "object") {
            var keys = Object.keys(rowData);
            for (var i = 0; i < keys.length; i++) {
                out[keys[i]] = rowData[keys[i]];
            }
        }
        return out;
    }

    function sheetApi(sheetName) {
        return {
            get: function () {
                return sendPayload({ action: "get", sheet: sheetName });
            },
            check: function (criteria) {
                return sendPayload({ action: "check", sheet: sheetName, criteria: criteria || {} });
            },
            add: function (rowData) {
                var stamp = nowStamp();
                return sendPayload({
                    action: "add",
                    sheet: sheetName,
                    data: mergeRow(stamp, rowData),
                    time: stamp
                });
            },
            addId: function (rowData) {
                var src = rowData && typeof rowData === "object" ? rowData : {};
                var id = String(src.A || makeId()).trim();
                var stamp = nowStamp();
                var merged = mergeRow(stamp, src);
                merged.A = id;
                if (!merged.B) merged.B = stamp;
                return sendPayload({
                    action: "addId",
                    sheet: sheetName,
                    id: id,
                    data: merged,
                    time: stamp
                }).then(function (res) {
                    var out = {};
                    if (res && typeof res === "object") {
                        var ks = Object.keys(res);
                        for (var i = 0; i < ks.length; i++) {
                            out[ks[i]] = res[ks[i]];
                        }
                    }
                    out.id = (res && res.id) || id;
                    out.time = (res && res.time) || stamp;
                    return out;
                });
            },
            edit: function (target, updates) {
                return sendPayload({
                    action: "edit",
                    sheet: sheetName,
                    target: target || {},
                    data: updates || {}
                });
            },
            del: function (target) {
                return sendPayload({
                    action: "delete",
                    sheet: sheetName,
                    target: target || {}
                });
            }
        };
    }

    var thanhtoan = function (sheetName) {
        return sheetApi(sheetName);
    };
    thanhtoan.endpoints = ENDPOINTS;
    thanhtoan.getMultiple = function (sheets) {
        return sendPayload({ action: "getMultiple", sheets: Array.isArray(sheets) ? sheets : [] });
    };

    global.thanhtoan = thanhtoan;
})(window);
