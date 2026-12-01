// Đường dẫn: Bot/email.js

const WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbzwHgK7DRFY4AOtGu7wiyYs-cGSeiLNU_9BNSWwg0fMek4C3jwM5_TqCBl7RBT_T2_5ow/exec';

export async function receiveDataAndSend(inputOrTitle, emailNhan, nguoiGui, traLoi, noiDung) {
    const payload = (typeof inputOrTitle === 'object' && inputOrTitle !== null)
        ? {
            tieu_de: String(inputOrTitle.tieu_de ?? ''),
            email_nhan: String(inputOrTitle.email_nhan ?? ''),
            nguoi_gui: String(inputOrTitle.nguoi_gui || 'Hệ thống'),
            tra_loi: String(inputOrTitle.tra_loi || 'dvtruong141203@gmail.com'),
            noi_dung: String(inputOrTitle.noi_dung ?? ''),
        }
        : {
            tieu_de: String(inputOrTitle ?? ''),
            email_nhan: String(emailNhan ?? ''),
            nguoi_gui: String(nguoiGui || 'Hệ thống'),
            tra_loi: String(traLoi || 'dvtruong141203@gmail.com'),
            noi_dung: String(noiDung ?? ''),
        };

    try {
        await fetch(WEBHOOK_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(payload),
        });
        return true;
    } catch (error) {
        console.error('❌ [email.js] Lỗi gửi email:', error);
        return false;
    }
}

if (typeof window !== 'undefined') {
    window.receiveDataAndSend = receiveDataAndSend;
}
