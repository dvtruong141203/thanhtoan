(function (global) {
    const CONFIG = Object.freeze({
        endpoints: [
            "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec"
        ],
        timeoutMs: 12000,
        idRandomMin: 100000,
        idRandomSpan: 900000,
        readActions: new Set(["get", "getMultiple", "check"])
    });

    let cursor = 0;

    function activeEndpoints() {
        return CONFIG.endpoints.filter(
            (u) => typeof u === "string" && u.trim() && !u.includes("REPLACE_ENDPOINT_")
        );
    }

    function nextId() {
        const d = new Date();
        const yy = String(d.getFullYear()).slice(-2);
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        const r = String(Math.floor(CONFIG.idRandomMin + Math.random() * CONFIG.idRandomSpan));
        return `${yy}${mm}${dd}${r}`;
    }

    function nowStamp(d = new Date()) {
        const pad = (n) => String(n).padStart(2, "0");
        const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        const date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
        return `${time} ${date}`;
    }

    async function sendOnce(url, payload, timeoutMs = CONFIG.timeoutMs) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify(payload),
                signal: ac.signal
            });
            const raw = await res.text();
            let json;
            try {
                json = JSON.parse(raw);
            } catch {
                throw new Error(`Phản hồi không hợp lệ (HTTP ${res.status})`);
            }
            if (!res.ok || json?.ok === false || json?.success === false) {
                throw new Error(json?.error || json?.message || `Lỗi máy chủ (HTTP ${res.status})`);
            }
            return json;
        } catch (err) {
            if (err?.name === "AbortError") {
                throw new Error("Kết nối quá thời gian quy định.");
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    async function request(payload) {
        const pool = activeEndpoints();
        if (!pool.length) {
            throw new Error("Chưa cấu hình endpoint Apps Script.");
        }
        const start = cursor % pool.length;
        cursor = (cursor + 1) % pool.length;
        const tries = CONFIG.readActions.has(String(payload?.action || "")) ? pool.length : 1;

        let lastError = null;
        for (let i = 0; i < tries; i++) {
            const targetUrl = pool[(start + i) % pool.length];
            try {
                return await sendOnce(targetUrl, payload);
            } catch (err) {
                lastError = err;
            }
        }
        throw lastError || new Error("Không thể kết nối máy chủ.");
    }

    function forSheet(sheet) {
        return {
            get() {
                return request({ action: "get", sheet });
            },
            check(criteria = {}) {
                return request({ action: "check", sheet, criteria });
            },
            add(row = {}) {
                const time = nowStamp();
                return request({ action: "add", sheet, data: { B: time, ...row }, time });
            },
            async addId(row = {}) {
                const id = String(row.A || nextId()).trim();
                const time = nowStamp();
                const data = { A: id, B: time, ...row };
                const res = await request({ action: "addId", sheet, id, data, time });
                return { ...res, id: res?.id || id, time: res?.time || time };
            },
            edit(target = {}, data = {}) {
                return request({ action: "edit", sheet, target, data });
            },
            del(target = {}) {
                return request({ action: "delete", sheet, target });
            }
        };
    }

    const thanhtoan = function (sheetName) {
        return forSheet(sheetName);
    };
    thanhtoan.config = CONFIG;
    thanhtoan.getMultiple = function (sheets = []) {
        return request({ action: "getMultiple", sheets });
    };

    global.thanhtoan = thanhtoan;
})(window);
