(function () {
  var API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || window.API_URL || "";

  async function callApi(payload) {
    if (!API_URL) {
      throw new Error("Thiếu API_URL.");
    }
    var res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload || {})
    });
    var text = await res.text();
    var json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error("Phản hồi API không phải JSON hợp lệ.");
    }
    if (!res.ok || json.success === false || json.Status === "error") {
      throw new Error(json.message || json.error || "Lỗi gọi API.");
    }
    return json;
  }

  function get(sheet, allData) {
    return callApi({ action: "get", sheet: sheet, all_data: Boolean(allData) });
  }

  function getMultiple(sheets, allData) {
    return callApi({ action: "get_multiple", sheets: sheets, all_data: Boolean(allData) });
  }

  function check(sheet, data, allData) {
    return callApi({ action: "check", sheet: sheet, data: data || {}, all_data: Boolean(allData) });
  }

  function add(sheet, data, allData) {
    return callApi({ action: "add", sheet: sheet, data: data || {}, all_data: Boolean(allData) });
  }

  function addId(sheet, data, allData) {
    return callApi({ action: "add_id", sheet: sheet, data: data || {}, all_data: Boolean(allData) });
  }

  function edit(sheet, data, editData, allData) {
    if (Array.isArray(sheet)) {
      return editBatch(sheet, Boolean(data));
    }
    return callApi({
      action: "edit",
      sheet: sheet,
      data: data || {},
      edit_data: editData || {},
      all_data: Boolean(allData)
    });
  }

  function editBatch(edits, allData) {
    if (!Array.isArray(edits) || !edits.length) {
      return Promise.reject(new Error("Thiếu danh sách edits."));
    }
    return callApi({
      action: "edit",
      edits: edits,
      all_data: Boolean(allData)
    });
  }

  function remove(sheet, data, allData) {
    return callApi({ action: "delete", sheet: sheet, data: data || {}, all_data: Boolean(allData) });
  }

  window.api = window.api || {};
  window.api.callApi = callApi;
  window.api.sheetApi = {
    get: get,
    getMultiple: getMultiple,
    check: check,
    add: add,
    addId: addId,
    edit: edit,
    editBatch: editBatch,
    remove: remove
  };
})();
