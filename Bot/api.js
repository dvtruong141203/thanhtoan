(function (global) {
  'use strict';

  const API_URL =
    'https://script.google.com/macros/s/AKfycbyl_eKLz7doRUTqpck6mtpjoDw4zP0svVLBHctHyNmnf4EIdhCZu4C9u4eQkz8gNyRh/exec';

  const DEFAULT_SHEETS = ['TaiKhoan', 'Thanh toán', 'Home'];

  async function pingApi() {
    const res = await fetch(API_URL, { method: 'GET', cache: 'no-store' });
    return res.json();
  }

  async function callApi(payload) {
    const body = Object.assign({ all_data: false }, payload || {});
    delete body.sheet_id;
    delete body.api_key;
    delete body.target;
    delete body.where;

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });

    const data = await res.json();
    if (!res.ok || (data && data.success === false)) {
      throw new Error((data && data.message) || ('HTTP ' + res.status));
    }
    return data;
  }

  const sheetApi = {
    get: (sheet, all_data = false) =>
      callApi({ action: 'get', sheet, all_data }),

    getMultiple: (sheets = DEFAULT_SHEETS, all_data = true) =>
      callApi({ action: 'get_multiple', sheets, all_data }),

    check: (sheet, data, all_data = false) =>
      callApi({ action: 'check', sheet, data, all_data }),

    add: (sheet, data, all_data = false) =>
      callApi({ action: 'add', sheet, data, all_data }),

    addId: (sheet, data, all_data = false) =>
      callApi({ action: 'add_id', sheet, data, all_data }),

    edit: (sheet, data, edit_data, all_data = false) =>
      callApi({ action: 'edit', sheet, data, edit_data, all_data }),

    remove: (sheet, data, all_data = false) =>
      callApi({ action: 'delete', sheet, data, all_data })
  };

  global.api = {
    url: API_URL,
    defaultSheets: DEFAULT_SHEETS,
    pingApi,
    callApi,
    sheetApi
  };
})(window);

export const API_URL = window.api.url;
export const pingApi = window.api.pingApi;
export const callApi = window.api.callApi;
export const sheetApi = window.api.sheetApi;
