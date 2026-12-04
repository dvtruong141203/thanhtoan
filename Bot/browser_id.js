// Đường dẫn: Bot/browser-id.js
(function (global) {
    "use strict";

    const isStandaloneApp =
        Boolean(global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) ||
        Boolean(global.matchMedia && global.matchMedia("(display-mode: fullscreen)").matches) ||
        global.navigator?.standalone === true;

    const envMode = isStandaloneApp ? "app" : "web";
    const storageKey = `sdt_${envMode}_virtual_ip_v1`;

    function randomByte(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    function generatePrivateStyleIp(useAppRange) {
        if (useAppRange) {
            return `10.${randomByte(0, 255)}.${randomByte(0, 255)}.${randomByte(2, 254)}`;
        }
        return `172.${randomByte(16, 31)}.${randomByte(0, 255)}.${randomByte(2, 254)}`;
    }

    function createFreshProfile() {
        const createdAt = new Date().toISOString();
        const randHex = Math.random().toString(16).slice(2, 10);
        const profile = {
            mode: envMode,
            label: isStandaloneApp ? "APP NGOÀI" : "TRÌNH DUYỆT",
            virtualIp: generatePrivateStyleIp(isStandaloneApp),
            instanceId: `${envMode.toUpperCase()}-${Date.now().toString(36)}-${randHex}`,
            createdAt
        };
        try {
            localStorage.setItem(storageKey, JSON.stringify(profile));
        } catch {}
        global.sdtBrowserProfile = profile;
        return profile;
    }

    function getOrCreateBrowserProfile() {
        try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.virtualIp && parsed.instanceId && parsed.mode === envMode) {
                    global.sdtBrowserProfile = parsed;
                    return parsed;
                }
            }
        } catch {}
        return createFreshProfile();
    }

    const profile = getOrCreateBrowserProfile();

    global.sdtBrowserProfile = profile;
    global.getSdtBrowserProfile = getOrCreateBrowserProfile;
    global.regenerateSdtBrowserProfile = createFreshProfile;
})(window);
