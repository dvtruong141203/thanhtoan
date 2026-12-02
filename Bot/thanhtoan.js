/**
 * thanhtoan.js - Google Sheets API Client (Đầy đủ lệnh & tối ưu tốc độ)
 * Dùng trực tiếp trên trình duyệt (<script src="thanhtoan.js">) hoặc Node.js
 */
const THANHTOAN_CONFIG = {
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec",
  API_KEY: "DINH_TRUONG_2K3",
  CACHE_TTL_MS: 30000 // Cache trình duyệt 30 giây
};

class ThanhToanAPI {
  constructor(
    scriptUrl = THANHTOAN_CONFIG.SCRIPT_URL,
    apiKey = THANHTOAN_CONFIG.API_KEY,
    cacheTtlMs = THANHTOAN_CONFIG.CACHE_TTL_MS
  ) {
    this.scriptUrl = scriptUrl;
    this.apiKey = apiKey;
    this.cacheTtlMs = cacheTtlMs;
    this._cache = new Map();
  }

  // ==========================================
  // ⚡ QUẢN LÝ CACHE TRÌNH DUYỆT
  // ==========================================
  _getCache(key) {
    const item = this._cache.get(key);
    if (!item) return null;
    if (Date.now() > item.expiry) {
      this._cache.delete(key);
      return null;
    }
    return item.data;
  }

  _setCache(key, data) {
    if (this.cacheTtlMs > 0) {
      this._cache.set(key, { data, expiry: Date.now() + this.cacheTtlMs });
    }
  }

  clearCache(sheet) {
    if (sheet) {
      this._cache.delete(`get:${sheet}`);
    } else {
      this._cache.clear();
    }
  }

  // ==========================================
  // 🔌 HÀM GỬI REQUEST GỐC
  // ==========================================
  async request(payload) {
    const res = await fetch(this.scriptUrl, {
      method: "POST",
      headers: {
        // Dùng text/plain để tránh lỗi CORS preflight với Google Apps Script
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        api_key: this.apiKey,
        ...payload
      }),
      redirect: "follow"
    });

    if (!res.ok) {
      throw new Error(`HTTP error: ${res.status}`);
    }

    const result = await res.json();
    if (result.status === "error") {
      throw new Error(result.message || "Lỗi từ Google Apps Script");
    }

    return result;
  }

  // ==========================================
  // 1. ĐỌC 1 BẢNG (get)
  // options: { no_cache: true }
  // ==========================================
  async get(sheet, options = {}) {
    const cacheKey = `get:${sheet}`;
    if (!options.no_cache) {
      const cached = this._getCache(cacheKey);
      if (cached) return cached;
    }
    const res = await this.request({ action: "get", sheet, ...options });
    this._setCache(cacheKey, res);
    return res;
  }

  // ==========================================
  // 2. ĐỌC NHIỀU BẢNG (get_multiple)
  // sheets: ["Bang1", "Bang2"]
  // options: { no_cache: true }
  // ==========================================
  getMultiple(sheets, options = {}) {
    return this.request({ action: "get_multiple", sheets, ...options });
  }

  // ==========================================
  // 3. KIỂM TRA / TÌM KIẾM DỮ LIỆU (check)
  // conditions: { C: "0901234567", D: "Ha Noi" }
  // options: { no_cache: true, return_sheets: ["BangKhac"] }
  // ==========================================
  check(sheet, conditions, options = {}) {
    return this.request({
      action: "check",
      sheet,
      ...conditions,
      ...options
    });
  }

  // ==========================================
  // 4. THÊM DỮ LIỆU THƯỜNG (add)
  // rowData: { A: "...", B: "..." } hoặc mảng [{...}, {...}]
  // options: { return_data: true, return_sheets: ["BangKhac"] }
  // ==========================================
  async add(sheet, rowData, options = {}) {
    this.clearCache(sheet);
    const payload = Array.isArray(rowData)
      ? { action: "add", sheet, data: rowData, ...options }
      : { action: "add", sheet, ...rowData, ...options };
    return this.request(payload);
  }

  // ==========================================
  // 5. THÊM DỮ LIỆU TỰ TẠO ID & THỜI GIAN (add_id)
  // Không truyền cột A, B (script tự tạo)
  // rowData: { C: "...", D: "..." } hoặc mảng [{...}, {...}]
  // ==========================================
  async addId(sheet, rowData, options = {}) {
    this.clearCache(sheet);
    const payload = Array.isArray(rowData)
      ? { action: "add_id", sheet, data: rowData, ...options }
      : { action: "add_id", sheet, ...rowData, ...options };
    return this.request(payload);
  }

  // ==========================================
  // 6. SỬA DỮ LIỆU (edit)
  // target: { id: "261202..." } hoặc { row: 5 }
  // fields: { D: "650000", E: "Đã thanh toán" }
  // ==========================================
  async edit(sheet, target, fields, options = {}) {
    this.clearCache(sheet);
    return this.request({
      action: "edit",
      sheet,
      ...target,
      ...fields,
      ...options
    });
  }

  // ==========================================
  // 7. XÓA DỮ LIỆU (delete)
  // target: { id: "261202..." } hoặc { row: 5 }
  // ==========================================
  async delete(sheet, target, options = {}) {
    this.clearCache(sheet);
    return this.request({
      action: "delete",
      sheet,
      ...target,
      ...options
    });
  }
}

// Khởi tạo sẵn instance dùng ngay
const thanhtoan = new ThanhToanAPI();

// Hỗ trợ nhúng trực tiếp qua thẻ <script src="thanhtoan.js">
if (typeof window !== "undefined") {
  window.ThanhToanAPI = ThanhToanAPI;
  window.thanhtoan = thanhtoan;
}

// Hỗ trợ Node.js / CommonJS
if (typeof module !== "undefined" && module.exports) {
  module.exports = { ThanhToanAPI, thanhtoan };
}
