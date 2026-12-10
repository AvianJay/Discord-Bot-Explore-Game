//=============================================================================
// ExploreTelemetry.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc Explore 開機時間量測（匿名，只回報各階段的累計毫秒）
 * @author Yee
 *
 * @help
 * 記錄「從頁面開始載入」到各開機階段的累計毫秒數。
 * DiscordExplore 會在開機完成且 Socket 連線後回報一次；
 * 伺服器端只保存分桶後的每日計數，不含任何使用者或伺服器識別資訊。
 *
 * 階段：
 *   scripts : 本 plugin 執行（引擎與 plugin 腳本載入完成）
 *   engine  : 第一張地圖開始（RMMZ 開機、資料庫載入完成；Effekseer 已改為背景載入）
 *   auth    : 開關 1 開啟（Discord SDK 驗證與 Socket 連線完成）
 *   gate    : 開關 2 開啟（舊版是通過「點擊開始」；現在由等待室事件自動開啟）
 *   ready   : 離開等待室後，第一張地圖開始
 *
 * 沒有 plugin 參數，也沒有 plugin 指令。
 */

(() => {
    "use strict";

    const WAIT_MAP_ID = 3;
    const SWITCH_AUTH = 1;
    const SWITCH_GATE = 2;

    const marks = {};
    const readyListeners = [];

    function mark(name) {
        if (marks[name] != null) return;
        marks[name] = Math.round(performance.now());
        if (name !== "ready") return;
        for (const listener of readyListeners.splice(0)) {
            try {
                listener();
            } catch (e) {
                console.warn("[ExploreTelemetry] ready listener failed", e);
            }
        }
    }

    mark("scripts");

    const _Game_Switches_setValue = Game_Switches.prototype.setValue;
    Game_Switches.prototype.setValue = function (switchId, value) {
        _Game_Switches_setValue.apply(this, arguments);
        if (!value) return;
        if (switchId === SWITCH_AUTH) mark("auth");
        else if (switchId === SWITCH_GATE) mark("gate");
    };

    const _Scene_Map_start = Scene_Map.prototype.start;
    Scene_Map.prototype.start = function () {
        _Scene_Map_start.apply(this, arguments);
        mark("engine");
        if ($gameMap && $gameMap.mapId() !== WAIT_MAP_ID) mark("ready");
    };

    window.ExploreTelemetry = Object.freeze({
        isComplete: () => marks.ready != null,
        snapshot: () => Object.assign({}, marks),
        onReady(listener) {
            if (marks.ready != null) listener();
            else readyListeners.push(listener);
        },
    });
})();
