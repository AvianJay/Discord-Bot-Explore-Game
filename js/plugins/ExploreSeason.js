//=============================================================================
// ExploreSeason.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 季節活動：活動期間在大廳與伺服器空間下雪、進大廳時提示活動
 * @author Yee Bot
 *
 * @help
 * 活動寫在 data/ExploreSeasons.json，現在有沒有活動由後端決定（GET /api/explore/season，
 * 用伺服器的時間，不看這台電腦的時鐘）。登入後問一次，之後每 30 分鐘再問一次（跨過開始或結束的時間）。
 *
 * - 天氣：只在活動列出的地圖（maps）套用；離開那些地圖或活動結束時，只清掉自己設的天氣，
 *   劇情事件設的天氣不動。
 * - 進大廳時，提示列說一次活動的內容（每次開遊戲一次）。
 * - 活動的紀念品由後端在共同成長計時時給（同一個空間裡至少兩個人有在活動），
 *   拿到時的卡片是 ExploreRooms 的 souvenir_got。
 *
 * 要排在 DiscordExplore 之後載入（用到 DiscordExploreBridge 的 request、isAuthenticated、hint）。
 */

(() => {
    "use strict";

    const MAP_LOBBY = 1;
    const RECHECK_MS = 30 * 60 * 1000;
    const RETRY_MS = 30 * 1000;
    const HINT_DELAY_FRAMES = 90; // 進大廳後等一下再提示，不要和進場的訊息搶
    const HINT_MS = 7000;

    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };

    const state = {
        season: null, // 後端的 _season_payload，或 null
        loaded: false,
        loading: false,
        nextCheckAt: 0, // performance.now()
        applied: null, // 自己設的天氣種類；null 代表沒有設
        hinted: false,
        lobbyFrames: 0,
    };

    const bridge = () => window.DiscordExploreBridge || null;

    function normalize(raw) {
        if (!raw || !raw.id) return null;
        const power = Math.min(9, Math.max(1, Number(raw.power) || 5));
        return {
            id: String(raw.id),
            name: String(raw.name || ""),
            hint: String(raw.hint || ""),
            weather: ["rain", "storm", "snow"].includes(raw.weather) ? raw.weather : null,
            power,
            maps: Array.isArray(raw.maps) ? raw.maps.map(Number).filter(Number.isFinite) : [],
            souvenir: raw.souvenir ? String(raw.souvenir) : null,
            endsAt: Number(raw.ends_at) || 0, // 秒
        };
    }

    function load() {
        const b = bridge();
        if (state.loading || !b || typeof b.request !== "function") return;
        if (typeof b.isAuthenticated === "function" && !b.isAuthenticated()) return;
        state.loading = true;
        b.request("/api/explore/season")
            .then((data) => {
                state.season = normalize(data && data.season);
                state.loaded = true;
                state.nextCheckAt = performance.now() + RECHECK_MS;
            })
            .catch((error) => {
                console.warn("[ExploreSeason] season check failed", error);
                state.nextCheckAt = performance.now() + RETRY_MS;
            })
            .finally(() => {
                state.loading = false;
            });
    }

    /** 現在的活動；這次開遊戲途中過了結束時間也算結束（不等下一次問後端）。 */
    function activeSeason() {
        const season = state.season;
        if (!season) return null;
        return season.endsAt && Date.now() / 1000 >= season.endsAt ? null : season;
    }

    const appliesTo = (mapId) => {
        const season = activeSeason();
        return Boolean(season && season.weather && season.maps.includes(Number(mapId)));
    };

    function updateWeather() {
        const mapId = $gameMap.mapId();
        const season = activeSeason();
        if (appliesTo(mapId)) {
            if (state.applied !== season.weather || $gameScreen.weatherType() !== season.weather) {
                $gameScreen.changeWeather(season.weather, season.power, 0);
                state.applied = season.weather;
            }
        } else if (state.applied) {
            // 只清掉自己設的；別的東西把天氣換掉了就不管
            if ($gameScreen.weatherType() === state.applied) $gameScreen.changeWeather("none", 0, 0);
            state.applied = null;
        }
    }

    /** 活動最後一天（結束時間的前一天），用玩家的語言、台灣的日期。 */
    function lastDayText(season) {
        const locale = window.ExploreI18n ? window.ExploreI18n.locale() : undefined;
        const last = new Date((season.endsAt - 1) * 1000);
        try {
            return new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric", timeZone: "Asia/Taipei" }).format(last);
        } catch (error) {
            return `${last.getMonth() + 1}/${last.getDate()}`;
        }
    }

    function updateHint() {
        const season = activeSeason();
        if (state.hinted || !season || !season.hint || $gameMap.mapId() !== MAP_LOBBY || $gameMap.isEventRunning()) {
            state.lobbyFrames = 0;
            return;
        }
        if (++state.lobbyFrames < HINT_DELAY_FRAMES) return;
        const b = bridge();
        if (!b || typeof b.hint !== "function") return;
        state.hinted = true;
        b.hint(tr(season.hint, { date: lastDayText(season) }), HINT_MS);
    }

    function tick() {
        if (!state.loading && performance.now() >= state.nextCheckAt) load();
        if (!state.loaded) return;
        updateWeather();
        updateHint();
    }

    const _Scene_Map_update = Scene_Map.prototype.update;
    Scene_Map.prototype.update = function () {
        _Scene_Map_update.call(this);
        try {
            tick();
        } catch (error) {
            console.error("[ExploreSeason] update failed", error);
        }
    };

    window.ExploreSeason = Object.freeze({
        // 冒煙測試與除錯用
        reload: () => {
            state.nextCheckAt = 0;
            state.hinted = false;
            load();
        },
        appliesTo: (mapId) => appliesTo(mapId),
        snapshot: () => ({
            loaded: state.loaded,
            season: state.season ? { ...state.season, maps: [...state.season.maps] } : null,
            active: Boolean(activeSeason()),
            applied: state.applied,
            hinted: state.hinted,
            weather: typeof $gameScreen !== "undefined" && $gameScreen ? $gameScreen.weatherType() : null,
        }),
    });
})();
