// Đường dẫn: Bot/email.js

const WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbzwHgK7DRFY4AOtGu7wiyYs-cGSeiLNU_9BNSWwg0fMek4C3jwM5_TqCBl7RBT_T2_5ow/exec';
const DEFAULT_REPLY_TO = 'dvtruong141203@gmail.com';
const DEFAULT_SENDER = 'Xác thực tài khoản';

/**
 * Gửi email theo cấu trúc JSON:
 * { tieu_de, email_nhan, nguoi_gui, tra_loi, noi_dung }
 */
async function receiveDataAndSend(inputOrTitle, emailNhan, nguoiGui, traLoi, noiDung) {
    const raw = (typeof inputOrTitle === 'object' && inputOrTitle !== null)
        ? inputOrTitle
        : {
            tieu_de: inputOrTitle,
            email_nhan: emailNhan,
            nguoi_gui: nguoiGui,
            tra_loi: traLoi,
            noi_dung: noiDung,
        };

    const payload = {
        tieu_de: String(raw.tieu_de ?? '').trim(),
        email_nhan: String(raw.email_nhan ?? '').trim(),
        nguoi_gui: String(raw.nguoi_gui ?? '').trim() || DEFAULT_SENDER,
        tra_loi: String(raw.tra_loi ?? '').trim() || DEFAULT_REPLY_TO,
        noi_dung: String(raw.noi_dung ?? ''),
    };

    if (!payload.email_nhan || !payload.tieu_de) {
        console.error('❌ [email.js] Thiếu email_nhan hoặc tieu_de:', payload);
        return false;
    }

    try {
        await fetch(WEBHOOK_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(payload),
        });
        console.log('✅ [email.js] Đã gửi lệnh tới webhook:', payload.email_nhan);
        return true;
    } catch (error) {
        console.error('❌ [email.js] Lỗi gửi email:', error);
        return false;
    }
}

if (typeof window !== 'undefined') {
    window.receiveDataAndSend = receiveDataAndSend;
}
