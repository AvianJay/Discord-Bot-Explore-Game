//=============================================================================
// ExploreIdle.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc Explore 待機顯示：坐著、子母畫面或裝置發熱時降低畫面重繪頻率
 * @author Yee
 *
 * @help
 * 只少畫幾張畫面，遊戲邏輯照樣每秒更新 60 次：別人走路的速度、動畫的節奏都不變，
 * 只是看起來沒那麼順。
 *
 * 為什麼不用 PIXI 的 ticker.maxFPS：它把兩幀併成一次 tick，兩次邏輯更新擠在一起跑，
 * 按鍵要等下一次 tick 才處理；RMMZ 的 SceneManager.determineRepeatNumber 又把 deltaTime
 * 截在 2，30 FPS 時每次 tick 剛好在上限附近，稍微晚到的時間就丟掉。
 * 在 headless Chrome（60Hz）量過：maxFPS = 30 時邏輯每秒約 58.9 次，這裡的做法和不限速一樣約 59.8 次。
 * 所以這裡讓每次 tick 照常跑邏輯，只在 Graphics._canRender 決定這一次要不要畫。
 *
 * 什麼時候降：
 *   坐著        坐下滿 2 秒、而且 2 秒內沒有按鍵或點擊：30 FPS。站起來立刻恢復。
 *   子母畫面    Discord 的版面模式是 PIP：30 FPS（DiscordExplore 訂閱版面模式後通知這裡）。
 *   發熱        Discord 手機版回報熱狀態 SERIOUS 以上：走動時 30 FPS，待機時 20 FPS。
 * 坐著的時候只在地圖畫面、沒有事件或對話在跑時才算數，選單和轉場照常畫。
 *
 * 高更新率螢幕：120／144Hz 時 RMMZ 每隔一兩個 tick 才跑一次邏輯（determineRepeatNumber），
 * 沒跑邏輯的 tick 畫出來和上一張一模一樣。這種 tick 一律不畫，不管有沒有降頻。
 * 60Hz 螢幕上幾乎每個 tick 都有跑邏輯，所以沒有差別。
 *
 * 沒有 plugin 參數，也沒有 plugin 指令。
 * 除錯：ExploreIdle.snapshot() 回傳目前的上限、原因與累計的 tick／重繪次數。
 */

(() => {
    "use strict";

    const IDLE_FPS = 30;
    const HOT_FPS = 30;
    const HOT_IDLE_FPS = 20;
    // 坐下後等這麼久才降；期間有按鍵或點擊就重新計時（例如坐著操作選單）
    const SETTLE_MS = 2000;
    // rAF 的時間戳記會有一點誤差；放寬幾毫秒，60Hz 螢幕才會穩定地隔一幀畫一次
    const SLACK_MS = 4;
    // Discord 的 ThermalStateTypeObject：UNHANDLED -1、NOMINAL 0、FAIR 1、SERIOUS 2、CRITICAL 3
    const THERMAL_SERIOUS = 2;
    const PIP_BODY_CLASS = "explore-pip";

    const state = {
        pip: Boolean(document.body && document.body.classList.contains(PIP_BODY_CLASS)),
        thermal: -1,
        seatedSince: 0,
        settled: false,
        cap: 0,
        lastRender: 0,
    };
    const stats = { ticks: 0, renders: 0, unchanged: 0 };
    // 上次重繪之後有沒有跑過遊戲邏輯；沒有的話畫面不會變
    let logicSinceRender = true;

    const _SceneManager_updateMain = SceneManager.updateMain;
    SceneManager.updateMain = function () {
        _SceneManager_updateMain.apply(this, arguments);
        logicSinceRender = true;
    };

    function isSeated() {
        const rooms = window.ExploreRooms;
        try {
            return Boolean(rooms && typeof rooms.isSeated === "function" && rooms.isSeated());
        } catch (_) {
            return false;
        }
    }

    /** 地圖畫面上、沒有轉場、事件或對話：這時候畫面只剩待機的小動畫。 */
    function isCalmOnMap() {
        const scene = SceneManager._scene;
        if (!(scene instanceof Scene_Map) || !scene.isActive() || SceneManager.isSceneChanging()) return false;
        if (!$gamePlayer || $gamePlayer.isTransferring()) return false;
        return !$gameMap.isEventRunning() && !$gameMessage.isBusy();
    }

    /** 最後一次按鍵或點擊到現在的毫秒數（Input.date、TouchInput.date 都是 Date.now()，滑鼠移動不算）。 */
    function msSinceInput() {
        return Date.now() - Math.max(Input.date || 0, TouchInput.date || 0);
    }

    function isHot() {
        return state.thermal >= THERMAL_SERIOUS;
    }

    function computeCap(now) {
        const seated = isSeated() && isCalmOnMap();
        if (!seated) state.seatedSince = 0;
        else if (!state.seatedSince) state.seatedSince = now;
        state.settled = seated && now - state.seatedSince >= SETTLE_MS && msSinceInput() >= SETTLE_MS;
        const idle = state.settled || state.pip;
        if (isHot()) return idle ? HOT_IDLE_FPS : HOT_FPS;
        return idle ? IDLE_FPS : 0;
    }

    /** 這一幀 rAF 的時間戳記。PIXI 在呼叫 listener 之前更新 elapsedMS、之後才更新 lastTime。 */
    function frameTime() {
        const ticker = Graphics._app && Graphics._app.ticker;
        if (ticker && ticker.lastTime > 0 && ticker.elapsedMS >= 0) return ticker.lastTime + ticker.elapsedMS;
        return performance.now();
    }

    function shouldRender() {
        stats.ticks++;
        // 遊戲迴圈還沒開始（沒有 tick handler）時不判斷，照常畫
        if (!logicSinceRender && Graphics._tickHandler) {
            stats.unchanged++;
            return false;
        }
        const now = frameTime();
        const cap = computeCap(now);
        if (cap !== state.cap) {
            state.cap = cap;
            state.lastRender = 0;
        }
        if (cap > 0 && state.lastRender) {
            const interval = 1000 / cap;
            const next = state.lastRender + interval;
            if (now < next - SLACK_MS) return false;
            // 照排程往前推，不從這一幀重新起算，平均才會貼近目標；卡太久就重新起算
            state.lastRender = now - next > interval ? now : next;
        } else {
            state.lastRender = now;
        }
        logicSinceRender = false;
        stats.renders++;
        return true;
    }

    const _Graphics_canRender = Graphics._canRender;
    Graphics._canRender = function () {
        if (!_Graphics_canRender.apply(this, arguments)) return false;
        try {
            return shouldRender();
        } catch (e) {
            console.warn("[ExploreIdle] render check failed", e);
            return true;
        }
    };

    function reasons() {
        const list = [];
        if (state.settled) list.push("seated");
        if (state.pip) list.push("pip");
        if (isHot()) list.push("thermal");
        return list;
    }

    window.ExploreIdle = Object.freeze({
        setPictureInPicture(on) {
            state.pip = Boolean(on);
        },
        setThermalState(value) {
            const number = Number(value);
            state.thermal = Number.isFinite(number) ? number : -1;
        },
        snapshot: () => ({
            cap: state.cap,
            reasons: reasons(),
            pip: state.pip,
            thermal: state.thermal,
            seated: state.seatedSince > 0,
            ticks: stats.ticks,
            renders: stats.renders,
            unchanged: stats.unchanged,
        }),
    });
})();
