//=============================================================================
// ExploreI18n.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc Explore 多語系：語言跟隨 Yee Bot 的設定，字串表在 i18n/<語言>.json
 * @author Yee
 *
 * @help
 * 專案裡的文字（事件、資料庫、plugin）一律用繁體中文撰寫，這裡在顯示前換成玩家的語言。
 * 字串表是「原文 → 譯文」的對照，沒有譯文時顯示原文，所以新增內容不需要先翻譯。
 *
 * 語言來源（優先順序）：
 *   1. 網址的 ?lang=（測試用）
 *   2. 登入後伺服器回報的 Yee Bot 語言（DiscordExplore 會呼叫 setLocale）
 *   3. 上次使用的語言、瀏覽器語言（登入完成前的暫時猜測）
 *
 * 自動翻譯的地方（不用改事件或資料庫）：
 *   - 顯示文字：同一個訊息視窗的所有行當成一整段來翻
 *   - 說話者名稱、選項、捲動文字、地圖顯示名稱
 *   - 系統用語（TextManager）與貨幣單位
 *   - 視窗裡畫出來的文字，只要整串與原文完全相同（資料庫名稱、說明、指令名稱等）
 *
 * plugin 裡的字串請用 ExploreI18n.t(原文, 參數)，原文裡用 {name} 當佔位符。
 *
 * 字串表的整理與檢查：node tools/i18n.mjs（見 i18n/README.md）。
 * 沒有 plugin 參數，也沒有 plugin 指令。
 */

(() => {
    "use strict";

    const SOURCE_LOCALE = "zh-TW";
    const SUPPORTED_LOCALES = ["zh-TW", "en", "ja"];
    const STORAGE_KEY = "explore.locale";

    const catalogs = new Map([[SOURCE_LOCALE, new Map()]]);
    const pendingLoads = new Map();
    let activeLocale = SOURCE_LOCALE;
    let activeCatalog = catalogs.get(SOURCE_LOCALE);
    let requestedLocale = SOURCE_LOCALE;

    function normalizeLocale(value) {
        if (!value) return null;
        const text = String(value).trim().toLowerCase();
        const exact = SUPPORTED_LOCALES.find(locale => locale.toLowerCase() === text);
        if (exact) return exact;
        const base = text.split(/[-_]/)[0];
        if (base === "zh") return SOURCE_LOCALE;
        return SUPPORTED_LOCALES.find(locale => locale.toLowerCase() === base) || null;
    }

    function readStoredLocale() {
        try {
            return window.localStorage.getItem(STORAGE_KEY);
        } catch (_) {
            return null;
        }
    }

    function storeLocale(locale) {
        try {
            window.localStorage.setItem(STORAGE_KEY, locale);
        } catch (_) {
            // 儲存空間不可用時只是下次要重新猜
        }
    }

    const forcedLocale = normalizeLocale(new URLSearchParams(window.location.search).get("lang"));

    function loadCatalog(locale) {
        if (catalogs.has(locale)) return Promise.resolve(catalogs.get(locale));
        if (!pendingLoads.has(locale)) {
            const load = fetch(`i18n/${locale}.json`)
                .then(response => (response.ok ? response.json() : {}))
                .catch(error => {
                    console.warn(`[ExploreI18n] 無法載入 ${locale} 字串表，改用原文`, error);
                    return {};
                })
                .then(data => {
                    const table = new Map();
                    for (const [source, translation] of Object.entries(data || {})) {
                        if (typeof translation === "string" && translation) table.set(source, translation);
                    }
                    catalogs.set(locale, table);
                    return table;
                });
            pendingLoads.set(locale, load);
        }
        return pendingLoads.get(locale);
    }

    /**
     * 切換語言。回傳的 Promise 在字串表載入並生效後完成。
     * options.remember === false 時不記住這次的選擇（用於登入前的猜測）。
     */
    function setLocale(value, options = {}) {
        const locale = forcedLocale || normalizeLocale(value) || SOURCE_LOCALE;
        requestedLocale = locale;
        if (options.remember !== false) storeLocale(locale);
        return loadCatalog(locale).then(table => {
            if (requestedLocale !== locale) return activeLocale; // 已經被更新的請求取代
            activeLocale = locale;
            activeCatalog = table;
            document.documentElement.lang = locale;
            return locale;
        });
    }

    /** 原文完全相同時回傳譯文，否則原樣回傳 */
    function translate(source) {
        if (typeof source !== "string") return source;
        const hit = activeCatalog.get(source);
        return hit === undefined ? source : hit;
    }

    /** plugin 用：翻譯後把 {name} 換成 params.name */
    function t(source, params) {
        const text = String(translate(source));
        if (!params) return text;
        return text.replace(/\{(\w+)\}/g, (match, name) =>
            Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
        );
    }

    // 登入完成前先用猜的，讓開機畫面一開始就是對的語言
    const INITIAL_LOAD_TIMEOUT_MS = 3000; // 字串表遲遲載不下來時不要卡住開機，先顯示原文
    let initialSettled = false;
    setTimeout(() => {
        initialSettled = true;
    }, INITIAL_LOAD_TIMEOUT_MS);
    const ready = setLocale(readStoredLocale() || navigator.language, { remember: false })
        .catch(() => activeLocale)
        .then(locale => {
            initialSettled = true;
            return locale;
        });

    window.ExploreI18n = Object.freeze({
        SOURCE_LOCALE,
        SUPPORTED_LOCALES: Object.freeze(SUPPORTED_LOCALES.slice()),
        t,
        translate,
        setLocale,
        locale: () => activeLocale,
        ready: () => ready,
    });

    // --- 引擎掛勾 ---

    // 字串表很小；等它載入完再開始，第一個畫面才不會先閃過原文
    const _Scene_Boot_isReady = Scene_Boot.prototype.isReady;
    Scene_Boot.prototype.isReady = function () {
        return initialSettled && _Scene_Boot_isReady.call(this);
    };

    // 顯示文字與捲動文字：整段一起翻（譯文的行數可以和原文不同）
    const _Game_Message_allText = Game_Message.prototype.allText;
    Game_Message.prototype.allText = function () {
        return translate(_Game_Message_allText.call(this));
    };

    const _Game_Message_speakerName = Game_Message.prototype.speakerName;
    Game_Message.prototype.speakerName = function () {
        return translate(_Game_Message_speakerName.call(this));
    };

    const _Game_Message_choices = Game_Message.prototype.choices;
    Game_Message.prototype.choices = function () {
        return _Game_Message_choices.call(this).map(translate);
    };

    const _Game_Map_displayName = Game_Map.prototype.displayName;
    Game_Map.prototype.displayName = function () {
        return translate(_Game_Map_displayName.call(this));
    };

    // 系統用語：在套用 %1 之前翻譯
    for (const method of ["basic", "param", "command", "message"]) {
        const original = TextManager[method];
        TextManager[method] = function () {
            return translate(original.apply(this, arguments));
        };
    }
    Object.defineProperty(TextManager, "currencyUnit", {
        get() {
            return translate($dataSystem.currencyUnit);
        },
        configurable: true,
    });

    // 視窗文字：整串與原文相同才會被換掉，所以已經組好的句子不受影響
    const _Window_Base_drawText = Window_Base.prototype.drawText;
    Window_Base.prototype.drawText = function (text, x, y, maxWidth, align) {
        _Window_Base_drawText.call(this, translate(text), x, y, maxWidth, align);
    };

    const _Window_Base_convertEscapeCharacters = Window_Base.prototype.convertEscapeCharacters;
    Window_Base.prototype.convertEscapeCharacters = function (text) {
        return _Window_Base_convertEscapeCharacters.call(this, translate(text));
    };
})();
