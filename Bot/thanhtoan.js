/**
 * thanhtoan.js - Google Sheets API Client
 * - Không cache (luôn đọc dữ liệu mới nhất)
 * - Không gắn cứng tên sheet (truyền tên sheet từ bên ngoài)
 */
const THANHTOAN_CONFIG = {
  URL: "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec",
  API_KEY: "DINH_TRUONG_2K3"
};

async function sendRequest(payload) {
  const res = await fetch(THANHTOAN_CONFIG.URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ api_key: THANHTOAN_CONFIG.API_KEY, ...payload }),
    redirect: "follow"
  });

  if (!res.ok) throw new Error(`Lỗi HTTP ${res.status}`);

  const result = await res.json();
  if (result.status === "error") throw new Error(result.message || "Lỗi API");

  return result;
}

function thanhtoan(sheetName) {
  return {
    // 1. Đọc 1 bảng (báo lỗi "Không có dữ liệu" nếu bảng trống)
    get(options = {}) {
      return sendRequest({ action: "get", sheet: sheetName, ...options });
    },

    // 2. Tìm kiếm / kiểm tra theo cột (báo lỗi "Không có dữ liệu" nếu không khớp)
    check(conditions, options = {}) {
      return sendRequest({ action: "check", sheet: sheetName, ...conditions, ...options });
    },

    // 3. Thêm dữ liệu thường (1 object hoặc mảng object)
    add(rowData, options = {}) {
      const dataPayload = Array.isArray(rowData) ? { data: rowData } : rowData;
      return sendRequest({ action: "add", sheet: sheetName, ...dataPayload, ...options });
    },

    // 4. Thêm dữ liệu tự tạo ID (cột A) & thời gian (cột B)
    addId(rowData, options = {}) {
      const dataPayload = Array.isArray(rowData) ? { data: rowData } : rowData;
      return sendRequest({ action: "add_id", sheet: sheetName, ...dataPayload, ...options });
    },

    // 5. Sửa theo { id: "..." } hoặc { row: 5 }
    edit(target, fields, options = {}) {
      return sendRequest({ action: "edit", sheet: sheetName, ...target, ...fields, ...options });
    },

    // 6. Xóa theo { id: "..." } hoặc { row: 5 }
    delete(target, options = {}) {
      return sendRequest({ action: "delete", sheet: sheetName, ...target, ...options });
    }
  };
}

// 7. Đọc nhiều bảng cùng lúc
thanhtoan.getMultiple = function (sheetNames, options = {}) {
  return sendRequest({ action: "get_multiple", sheets: sheetNames, ...options });
};

if (typeof window !== "undefined") window.thanhtoan = thanhtoan;
if (typeof module !== "undefined" && module.exports) module.exports = thanhtoan;
