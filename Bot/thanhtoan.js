/**
 * ============================================================
 * thanhtoan.js - Kết nối Google Sheets Apps Script API
 * - Không cache (luôn lấy dữ liệu mới nhất từ Google Sheets)
 * - Không gắn cứng tên sheet (truyền tên sheet khi gọi)
 * ============================================================
 */

const THANHTOAN_CONFIG = {
  URL: "https://script.google.com/macros/s/AKfycbzgeZU6ik9YDR8_dmP8cqsjlWOVyW-lX9J_mMGVONdSZnzhr_tj7UoRlKJTMz-TQYSYfg/exec",
  API_KEY: "DINH_TRUONG_2K3"
};

/**
 * Hàm lõi gửi request POST đến Google Apps Script
 * @param {Object} payload - Dữ liệu JSON gửi lên
 * @returns {Promise<Object>} - Kết quả JSON từ Apps Script
 */
async function sendRequest(payload) {
  const response = await fetch(THANHTOAN_CONFIG.URL, {
    method: "POST",
    headers: {
      // Dùng text/plain để tránh lỗi CORS preflight trên trình duyệt
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      api_key: THANHTOAN_CONFIG.API_KEY,
      ...payload
    }),
    redirect: "follow"
  });

  if (!response.ok) {
    throw new Error(`Lỗi kết nối HTTP: ${response.status}`);
  }

  const result = await response.json();

  if (result.status === "error") {
    throw new Error(result.message || "Lỗi xử lý từ Google Apps Script");
  }

  return result;
}

/**
 * Khởi tạo bộ lệnh thao tác cho một Sheet cụ thể
 * @param {string} sheetName - Tên bảng (sheet) trong Google Sheets
 */
function thanhtoan(sheetName) {
  return {
    /**
     * 1. ĐỌC TOÀN BỘ DỮ LIỆU CỦA BẢNG
     * Trả về: result.all_data[sheetName]
     */
    get(options = {}) {
      return sendRequest({
        action: "get",
        sheet: sheetName,
        ...options
      });
    },

    /**
     * 2. TÌM KIẾM / KIỂM TRA DỮ LIỆU THEO CỘT
     * @param {Object} conditions - Điều kiện lọc theo tên cột (VD: { C: "0901234567" })
     * Trả về: result.exists, result.count, result.matched_data
     */
    check(conditions, options = {}) {
      return sendRequest({
        action: "check",
        sheet: sheetName,
        ...conditions,
        ...options
      });
    },

    /**
     * 3. THÊM DỮ LIỆU THƯỜNG (Tự nhập tất cả cột A, B, C...)
     * @param {Object|Array<Object>} rowData - 1 dòng { A: "...", B: "..." } hoặc mảng nhiều dòng
     * @param {Object} options - Tùy chọn: { return_data: true, return_sheets: ["BangKhac"] }
     */
    add(rowData, options = {}) {
      const dataPayload = Array.isArray(rowData) ? { data: rowData } : rowData;
      return sendRequest({
        action: "add",
        sheet: sheetName,
        ...dataPayload,
        ...options
      });
    },

    /**
     * 4. THÊM DỮ LIỆU TỰ TẠO ID (Cột A) & THỜI GIAN (Cột B)
     * Lưu ý: Không truyền cột A và B, bắt đầu từ cột C trở đi
     * @param {Object|Array<Object>} rowData - 1 dòng { C: "...", D: "..." } hoặc mảng nhiều dòng
     * Trả về thêm: result.created_ids (mảng các ID vừa tạo)
     */
    addId(rowData, options = {}) {
      const dataPayload = Array.isArray(rowData) ? { data: rowData } : rowData;
      return sendRequest({
        action: "add_id",
        sheet: sheetName,
        ...dataPayload,
        ...options
      });
    },

    /**
     * 5. SỬA DỮ LIỆU THEO ID HOẶC SỐ HÀNG
     * @param {Object} target - { id: "261202..." } hoặc { row: 5 }
     * @param {Object} fields - Các cột cần cập nhật (VD: { D: "650000", E: "Đã xong" })
     */
    edit(target, fields, options = {}) {
      return sendRequest({
        action: "edit",
        sheet: sheetName,
        ...target,
        ...fields,
        ...options
      });
    },

    /**
     * 6. XÓA DỮ LIỆU THEO ID HOẶC SỐ HÀNG
     * @param {Object} target - { id: "261202..." } hoặc { row: 5 }
     */
    delete(target, options = {}) {
      return sendRequest({
        action: "delete",
        sheet: sheetName,
        ...target,
        ...options
      });
    }
  };
}

/**
 * 7. ĐỌC NHIỀU BẢNG CÙNG LÚC
 * @param {Array<string>} sheetNames - Mảng tên các bảng (VD: ["DonHang", "KhachHang"])
 * Trả về: result.all_data["DonHang"], result.all_data["KhachHang"]
 */
thanhtoan.getMultiple = function (sheetNames, options = {}) {
  return sendRequest({
    action: "get_multiple",
    sheets: sheetNames,
    ...options
  });
};

// Xuất ra môi trường trình duyệt (<script src="thanhtoan.js">)
if (typeof window !== "undefined") {
  window.thanhtoan = thanhtoan;
}

// Xuất ra môi trường Node.js / CommonJS
if (typeof module !== "undefined" && module.exports) {
  module.exports = thanhtoan;
}
