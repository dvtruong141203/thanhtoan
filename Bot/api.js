(function () {
  var DEFAULT_TIMEOUT_MS = 25000;
  var DEFAULT_API_URL =
    "https://script.google.com/macros/s/AKfycbyl_eKLz7doRUTqpck6mtpjoDw4zP0svVLBHctHyNmnf4EIdhCZu4C9u4eQkz8gNyRh/exec";

  function resolveApiUrl() {
    if (window.APP_CONFIG && window.APP_CONFIG.API_URL) {
      return String(window.APP_CONFIG.API_URL).trim();
    }
    if (window.API_URL) {
      return String(window.API_URL).trim();
    }
    try {
      var saved = String(localStorage.getItem("API_URL") || "").trim();
      if (saved) return saved;
    } catch (_) {}
    return DEFAULT_API_URL;
  }

  function normalizeSheetName(sheet) {
    return String(sheet || "").trim();
  }

  function normalizeEditItem(item) {
    var entry = item || {};
    var sheetName = normalizeSheetName(entry.sheet || entry.sheet_name || entry.name);
    if (!sheetName) {
      throw new Error("Thiếu tên sheet trong danh sách edits.");
    }
    return {
      sheet: sheetName,
      data: entry.data || {},
      edit_data: entry.edit_data || entry.editData || {}
    };
  }

  async function callApi(payload, timeoutMs) {
    var apiUrl = resolveApiUrl();
    if (!apiUrl) {
      throw new Error("Thiếu API_URL.");
    }

    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () {
        controller.abort();
      }, timeoutMs || DEFAULT_TIMEOUT_MS);
    }

    try {
      var res = await fetch(apiUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload || {}),
        signal: controller ? controller.signal : undefined
      });

      var text = await res.text();
      var json;
      try {
        json = JSON.parse(text);
      } catch (_) {
        throw new Error("Phản hồi API không phải JSON hợp lệ.");
      }

      if (!res.ok || json.success === false || json.Status === "error" || json.status === "error") {
        throw new Error(json.message || json.error || "Lỗi gọi API.");
      }
      return json;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("Yêu cầu API quá thời gian chờ.");
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function get(sheet, allData) {
    return callApi({
      action: "get",
      sheet: normalizeSheetName(sheet),
      all_data: Boolean(allData)
    });
  }

  function getMultiple(sheets, allData) {
    var list = Array.isArray(sheets) ? sheets.map(normalizeSheetName).filter(Boolean) : [];
    return callApi({
      action: "get_multiple",
      sheets: list,
      all_data: Boolean(allData)
    });
  }

  function check(sheet, data, allData) {
    return callApi({
      action: "check",
      sheet: normalizeSheetName(sheet),
      data: data || {},
      all_data: Boolean(allData)
    });
  }

  function add(sheet, data, allData) {
    return callApi({
      action: "add",
      sheet: normalizeSheetName(sheet),
      data: data || {},
      all_data: Boolean(allData)
    });
  }

  function addId(sheet, data, allData) {
    return callApi({
      action: "add_id",
      sheet: normalizeSheetName(sheet),
      data: data || {},
      all_data: Boolean(allData)
    });
  }

  function edit(sheet, data, editData, allData) {
    if (Array.isArray(sheet)) {
      return editBatch(sheet, Boolean(data));
    }
    return callApi({
      action: "edit",
      sheet: normalizeSheetName(sheet),
      data: data || {},
      edit_data: editData || {},
      all_data: Boolean(allData)
    });
  }

  function editBatch(edits, allData) {
    if (!Array.isArray(edits) || !edits.length) {
      return Promise.reject(new Error("Thiếu danh sách edits để cập nhật."));
    }
    var normalized = edits.map(normalizeEditItem);
    return callApi({
      action: "edit",
      edits: normalized,
      all_data: Boolean(allData)
    });
  }

  function remove(sheet, data, allData) {
    return callApi({
      action: "delete",
      sheet: normalizeSheetName(sheet),
      data: data || {},
      all_data: Boolean(allData)
    });
  }

  var sheetApi = {
    get: get,
    getMultiple: getMultiple,
    check: check,
    add: add,
    addId: addId,
    edit: edit,
    editBatch: editBatch,
    remove: remove,
    "delete": remove
  };

  window.api = Object.assign({}, window.api || {}, {
    url: DEFAULT_API_URL,
    callApi: callApi,
    sheetApi: sheetApi
  });
})();
