(function (global) {
    const ENDPOINTS = [
        "https://script.google.com/macros/s/AKfycbz-REPLACE_ENDPOINT_1/exec",
        "https://script.google.com/macros/s/AKfycbz-REPLACE_ENDPOINT_2/exec"
    ];
    const READ_ACTIONS = new Set(["get", "getMultiple", "check"]);

    let rrIndex = 0;

    function getValidEndpoints() {
        return ENDPOINTS.filter(
            (u) => typeof u === "string" && u.trim() && !u.includes("REPLACE_ENDPOINT_")
        );
    }

    function makeCustomId() {
        const now = new Date();
        const yy = String(now.getFullYear()).slice(-2);
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const rand = String(Math.floor(100000 + Math.random() * 900000));
        return `${yy}${mm}${dd}${rand}`;
    }

    function formatTimestamp(date = new Date()) {
        const hh = String(date.getHours()).padStart(2, "0");
        const min = String(date.getMinutes()).padStart(2, "0");
        const ss = String(date.getSeconds()).padStart(2, "0");
        const dd = String(date.getDate()).padStart(2, "0");
        const mm = String(date.getMonth() + 1).padStart(2, "0");
        const yyyy = String(date.getFullYear());
        return `${hh}:${min}:${ss} ${dd}/${mm}/${yyyy}`;
    }

    async function postSingle(url, payload, timeoutMs = 12000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            const text = await res.text();
            let parsed;
            try {
                parsed = JSON.parse(text);
            } catch {
                throw new Error(`Phản hồi không hợp lệ (HTTP ${res.status})`);
            }
            if (!res.ok || parsed?.ok === false || parsed?.success === false) {
                throw new Error(parsed?.error || parsed?.message || `Lỗi máy chủ (HTTP ${res.status})`);
            }
            return parsed;
        } catch (err) {
            if (err?.name === "AbortError") {
                throw new Error("Kết nối quá thời gian quy định.");
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    async function postPayload(payload) {
        const pool = getValidEndpoints();
        if (!pool.length) {
            throw new Error("Chưa cấu hình endpoint Apps Script trong ./Bot/thanhtoan.js.");
        }

        const startIdx = rrIndex % pool.length;
        rrIndex = (rrIndex + 1) % pool.length;

        const canFailover = READ_ACTIONS.has(String(payload?.action || ""));
        const attempts = canFailover ? pool.length : 1;

        let lastErr = null;
        for (let i = 0; i < attempts; i++) {
            const url = pool[(startIdx + i) % pool.length];
            try {
                return await postSingle(url, payload);
            } catch (err) {
                lastErr = err;
            }
        }
        throw lastErr || new Error("Không thể kết nối máy chủ.");
    }

    function sheetClient(sheetName) {
        return {
            async get() {
                return postPayload({ action: "get", sheet: sheetName });
            },
            async check(criteria = {}) {
                return postPayload({ action: "check", sheet: sheetName, criteria });
            },
            async add(rowData = {}) {
                const stamp = formatTimestamp();
                const payloadRow = { B: stamp, ...rowData };
                return postPayload({ action: "add", sheet: sheetName, data: payloadRow, time: stamp });
            },
            async addId(rowData = {}) {
                const id = String(rowData.A || makeCustomId()).trim();
                const stamp = formatTimestamp();
                const payloadRow = { A: id, B: stamp, ...rowData };
                const res = await postPayload({
                    action: "addId",
                    sheet: sheetName,
                    id,
                    data: payloadRow,
                    time: stamp
                });
                return { ...res, id: res?.id || id, time: res?.time || stamp };
            },
            async edit(target = {}, updates = {}) {
                return postPayload({ action: "edit", sheet: sheetName, target, data: updates });
            },
            async del(target = {}) {
                return postPayload({ action: "delete", sheet: sheetName, target });
            }
        };
    }

    async function getMultiple(sheets = []) {
        return postPayload({ action: "getMultiple", sheets });
    }

    const thanhtoan = function (sheetName) {
        return sheetClient(sheetName);
    };
    thanhtoan.getMultiple = getMultiple;
    thanhtoan.endpoints = ENDPOINTS;

    global.thanhtoan = thanhtoan;
})(window);
