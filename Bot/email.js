// Đường dẫn: Bot/email.js

const WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbzwHgK7DRFY4AOtGu7wiyYs-cGSeiLNU_9BNSWwg0fMek4C3jwM5_TqCBl7RBT_T2_5ow/exec';

/**
 * Gửi email thông qua Google Apps Script Webhook
 * @param {string} tieuDe - Tiêu đề email
 * @param {string} emailNhan - Email người nhận
 * @param {string} nguoiGui - Tên người gửi
 * @param {string} traLoi - Email phản hồi
 * @param {string} noiDung - Nội dung email (HTML)
 * @returns {Promise<boolean>}
 */
export async function receiveDataAndSend(tieuDe, emailNhan, nguoiGui, traLoi, noiDung) {
    const payload = {
        tieu_de: tieuDe,
        email_nhan: emailNhan,
        nguoi_gui: nguoiGui || "Hệ thống",
        tra_loi: traLoi || "",
        noi_dung: noiDung
    };

    try {
        await fetch(WEBHOOK_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8'
            },
            body: JSON.stringify(payload)
        });
        return true;
    } catch (error) {
        console.error("❌ [email.js] Lỗi gửi email:", error);
        return false;
    }
}

// Gắn thêm vào window để tương thích nếu gọi từ script thường
if (typeof window !== 'undefined') {
    window.receiveDataAndSend = receiveDataAndSend;
}
