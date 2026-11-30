const CONFIG = {
  url: "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec",
  apiKey: "DINH_TRUONG_2K3",
  timeout: 15000,
  retries: 1,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createSheetClient(customConfig = {}) {
  const { url, apiKey, timeout, retries } = { ...CONFIG, ...customConfig };

  async function post(payload, attempt = 0) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);

    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "follow",
        signal: ctrl.signal,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ ...payload, api_key: apiKey }),
      });

      if (!res.ok) {
        throw new Error(`Lỗi HTTP ${res.status}`);
      }

      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          "Phản hồi không phải JSON (kiểm tra quyền Web App: Who has access = Anyone)"
        );
      }

      if (json.status === "error") {
        throw new Error(json.message || "Lỗi xử lý tại Google Apps Script");
      }

      return json;
    } catch (e) {
      if (e.name === "AbortError") {
        throw new Error(`Quá thời gian chờ (${timeout / 1000}s)`);
      }
      if (attempt < retries && e instanceof TypeError) {
        await sleep(600);
        return post(payload, attempt + 1);
      }
      if (e instanceof TypeError) {
        throw new Error(
          "Không kết nối được tới máy chủ (kiểm tra mạng, URL /exec hoặc quyền Anyone)"
        );
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  const formatOpts = ({ returnData = true, returnSheets } = {}) => ({
    return_data: returnData,
    ...(returnSheets?.length && { return_sheets: returnSheets }),
  });

  const formatAdd = (action, sheet, data, opts) => ({
    action,
    sheet,
    ...formatOpts(opts),
    ...(Array.isArray(data) ? { data } : data),
  });

  return {
    getMultiple: (sheets) => post({ action: "get_multiple", sheets }),

    table: (sheet) => ({
      getAll: async () => (await post({ action: "get", sheet })).all_data[sheet] || [],
      getRaw: () => post({ action: "get", sheet }),
      check: (cond, opts) => post({ action: "check", sheet, ...cond, ...formatOpts(opts) }),
      add: (data, opts) => post(formatAdd("add", sheet, data, opts)),
      addWithId: (data, opts) => post(formatAdd("add_id", sheet, data, opts)),
      editById: (id, data, opts) => post({ action: "edit", sheet, id, ...data, ...formatOpts(opts) }),
      editByRow: (row, data, opts) => post({ action: "edit", sheet, row, ...data, ...formatOpts(opts) }),
      deleteById: (id, opts) => post({ action: "delete", sheet, id, ...formatOpts(opts) }),
      deleteByRow: (row, opts) => post({ action: "delete", sheet, row, ...formatOpts(opts) }),
    }),
  };
} 

export const db = createSheetClient();
