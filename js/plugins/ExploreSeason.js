//=============================================================================
// ExploreSeason.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 季節活動：活動期間的天氣（下雪、天燈）、活動提示與拜年
 * @author Yee Bot
 *
 * @help
 * 活動寫在 data/ExploreSeasons.json，現在有沒有活動由後端決定（GET /api/explore/season，
 * 用伺服器的時間，不看這台電腦的時鐘）。登入後問一次，之後每 30 分鐘再問一次（跨過開始或結束的時間）。
 *
 * - 天氣：只在活動列出的地圖（maps）套用；離開那些地圖或活動結束時，只清掉自己設的天氣，
 *   劇情事件設的天氣不動。除了 RPG Maker 的 rain、storm、snow，這裡多一種 lanterns：往上飄的天燈。
 * - 提示：第一次走進大廳或活動的地圖時，提示列說一次活動的內容（每次開遊戲一次）。
 *   從伺服器開啟、直接落在空間裡的人也看得到。
 * - 拜年（活動有寫 greet 時）：面向站在旁邊的玩家按確定鍵（或點他），他頭上冒出一句祝賀的話，
 *   房間裡的人都看得到；兩個人的提示列說誰向誰拜年。和 greet 個不同的人拜過年就拿到活動的紀念品，
 *   由後端判斷（Socket 事件 season_greet），拿到時的卡片是 ExploreRooms 的 souvenir_got。
 * - 沒有拜年的活動，紀念品由後端在共同成長計時時給（同一個空間裡至少兩個人有在活動）。
 *
 * 要排在 DiscordExplore、ExploreRooms 之後載入（用到 DiscordExploreBridge 的 request、emit、hint、bubble，
 * 拜年的確定鍵要比家具、吉祥物先判斷）。
 */

(() => {
    "use strict";

    const MAP_LOBBY = 1;
    const RECHECK_MS = 30 * 60 * 1000;
    const RETRY_MS = 30 * 1000;
    const HINT_DELAY_FRAMES = 90; // 進地圖後等一下再提示，不要和進場的訊息搶
    const HINT_MS = 7000;
    const GREET_HINT_MS = 4000;
    const GREET_COOLDOWN_MS = 2000; // 和後端的 SEASON_GREET_RATE_SECONDS 一樣
    const WEATHERS = ["rain", "storm", "snow", "lanterns"];
    const LANTERNS = "lanterns";

    const N_ = (source) => source;
    // 祝賀的話：後端只送第幾句（SEASON_GREET_PHRASES 要和這裡的長度一樣），房間裡的人看到同一句
    const GREETINGS = [N_("新年快樂！"), N_("恭喜發財！"), N_("萬事如意！"), N_("身體健康！")];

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
        hintFrames: 0,
        greetAt: -Infinity, // 上一次送出拜年的 performance.now()
        greetsSent: 0,
        lastGreet: null, // 最近看到的一次拜年（房間廣播）
        lastGreeted: null, // 最近一次和自己有關的拜年（只送給那兩個人）
    };

    const bridge = () => window.DiscordExploreBridge || null;

    function normalize(raw) {
        if (!raw || !raw.id) return null;
        const power = Math.min(9, Math.max(1, Number(raw.power) || 5));
        const greet = Math.floor(Number(raw.greet));
        // Server wall time determines eligibility. Track elapsed time locally
        // without trusting the player's clock or subsequent clock adjustments.
        const remaining = Number(raw.remaining_seconds);
        return {
            id: String(raw.id),
            name: String(raw.name || ""),
            hint: String(raw.hint || ""),
            weather: WEATHERS.includes(raw.weather) ? raw.weather : null,
            power,
            maps: Array.isArray(raw.maps) ? raw.maps.map(Number).filter(Number.isFinite) : [],
            souvenir: raw.souvenir ? String(raw.souvenir) : null,
            greet: greet >= 1 ? greet : null,
            endsAt: Number(raw.ends_at) || 0, // 秒
            deadline: Number.isFinite(remaining) ? performance.now() + Math.max(0, remaining) * 1000 : null,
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
        return season.deadline != null && performance.now() >= season.deadline ? null : season;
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

    /** 大廳或活動的地圖：第一次走進來時提示一次。 */
    function updateHint() {
        const season = activeSeason();
        const mapId = $gameMap.mapId();
        const here = season && (mapId === MAP_LOBBY || season.maps.includes(mapId));
        if (state.hinted || !season || !season.hint || !here || $gameMap.isEventRunning()) {
            state.hintFrames = 0;
            return;
        }
        if (++state.hintFrames < HINT_DELAY_FRAMES) return;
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

    // --- 天燈（天氣 lanterns）---
    // 和下雪一樣用 RPG Maker 的 Weather：power × 10 盞，跟著地圖捲動。每一盞慢慢往上飄、左右晃，
    // 淡入、飄一陣子再淡出，然後換個地方重新出現。大小不同的看起來有遠近（小的飄得慢）。

    const LANTERN_W = 30;
    const LANTERN_H = 40;

    function makeLanternBitmap() {
        const bitmap = new Bitmap(LANTERN_W, LANTERN_H);
        const ctx = bitmap.context;
        const cx = LANTERN_W / 2;
        // 光暈：暖黃色，在木地板上也看得出來
        const glow = ctx.createRadialGradient(cx, 24, 2, cx, 24, 15);
        glow.addColorStop(0, "rgba(255, 236, 160, 0.6)");
        glow.addColorStop(1, "rgba(255, 190, 90, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, LANTERN_W, LANTERN_H);
        // 燈身：上寬下窄的紙罩，下面被火光照亮；深色的邊讓它和背景分開
        const body = ctx.createLinearGradient(0, 6, 0, 30);
        body.addColorStop(0, "#a82a1c");
        body.addColorStop(0.5, "#e2532b");
        body.addColorStop(1, "#ffcf6a");
        ctx.fillStyle = body;
        ctx.strokeStyle = "rgba(70, 14, 8, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 8, 9);
        ctx.quadraticCurveTo(cx, 3, cx + 8, 9);
        ctx.lineTo(cx + 5.5, 30);
        ctx.lineTo(cx - 5.5, 30);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 紙罩的骨架
        ctx.strokeStyle = "rgba(110, 24, 14, 0.5)";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(cx - 3, 7);
        ctx.lineTo(cx - 2.2, 30);
        ctx.moveTo(cx + 3, 7);
        ctx.lineTo(cx + 2.2, 30);
        ctx.stroke();
        // 底下的火
        ctx.fillStyle = "#fff6c8";
        ctx.beginPath();
        ctx.ellipse(cx, 30.5, 4, 1.8, 0, 0, Math.PI * 2);
        ctx.fill();
        bitmap.baseTexture.update();
        return bitmap;
    }

    function rebornLantern(weather, sprite, scatter) {
        const depth = 0.6 + Math.random() * 0.45;
        sprite.scale.x = sprite.scale.y = depth;
        sprite._exploreRise = (0.25 + Math.random() * 0.35) * depth;
        sprite._exploreSway = Math.random() * Math.PI * 2;
        sprite._exploreLife = 420 + Math.randomInt(360);
        // 一開始（scatter）就散在各個階段，不要整群一起淡入
        sprite._exploreAge = scatter ? Math.randomInt(Math.floor(sprite._exploreLife * 0.7)) : 0;
        sprite._explorePeak = 190 + Math.randomInt(66);
        sprite.ax = Math.randomInt(Graphics.width + 40) - 20 + weather.origin.x;
        sprite.ay = Math.randomInt(Graphics.height + 120) - 20 + weather.origin.y;
        sprite.opacity = 0;
    }

    function updateLanternSprite(weather, sprite) {
        if (!sprite._exploreLantern) {
            sprite._exploreLantern = true;
            sprite.bitmap = weather._exploreLanternBitmap;
            sprite.rotation = 0;
            rebornLantern(weather, sprite, true);
        }
        const age = ++sprite._exploreAge;
        sprite.ay -= sprite._exploreRise;
        sprite._exploreSway += 0.015;
        sprite.ax += Math.sin(sprite._exploreSway) * 0.18;
        const fade = Math.min(1, age / 90, Math.max(0, sprite._exploreLife - age) / 150);
        sprite.opacity = sprite._explorePeak * fade;
        if (age >= sprite._exploreLife) rebornLantern(weather, sprite, false);
    }

    /** 換回別的天氣時，把天燈的大小與狀態還原（RPG Maker 的雪不會自己重設大小）。 */
    function releaseLantern(sprite) {
        sprite._exploreLantern = false;
        sprite.scale.x = sprite.scale.y = 1;
        sprite.opacity = 0;
    }

    const _Weather_createBitmaps = Weather.prototype._createBitmaps;
    Weather.prototype._createBitmaps = function () {
        _Weather_createBitmaps.call(this);
        this._exploreLanternBitmap = makeLanternBitmap();
    };

    const _Weather_destroy = Weather.prototype.destroy;
    Weather.prototype.destroy = function () {
        const lantern = this._exploreLanternBitmap;
        _Weather_destroy.call(this);
        if (lantern) lantern.destroy();
    };

    const _Weather_updateSprite = Weather.prototype._updateSprite;
    Weather.prototype._updateSprite = function (sprite) {
        if (this.type === LANTERNS) {
            updateLanternSprite(this, sprite);
            return;
        }
        if (sprite._exploreLantern) releaseLantern(sprite);
        _Weather_updateSprite.call(this, sprite);
    };

    // --- 拜年 ---

    function greetSeason() {
        const season = activeSeason();
        return season && season.greet ? season : null;
    }

    /** 佈置面板拿著東西時，確定鍵是擺東西。 */
    function roomsCapturing() {
        const rooms = window.ExploreRooms;
        return Boolean(rooms && typeof rooms.isCapturingInput === "function" && rooms.isCapturingInput());
    }

    /** (x, y) 上的其他玩家（DiscordExplore 產生的角色帶著 _exploreUserId）。 */
    function playerAt(x, y) {
        for (const event of $gameMap.eventsXy(x, y)) {
            if (event && event._exploreUserId != null) return String(event._exploreUserId);
        }
        return null;
    }

    /** 面向（或點）的格子上有人就向他拜年；回傳 true 代表這次的確定鍵用掉了。 */
    function tryGreet(x, y) {
        if (!greetSeason() || roomsCapturing()) return false;
        const userId = playerAt(x, y);
        const b = bridge();
        if (!userId || !b || typeof b.emit !== "function") return false;
        const now = performance.now();
        if (now - state.greetAt < GREET_COOLDOWN_MS) return true; // 連按：吃掉這一下，不要變成和腳下的東西互動
        state.greetAt = now;
        state.greetsSent += 1;
        b.emit("season_greet", { user_id: userId });
        return true;
    }

    const _Game_Player_triggerButtonAction = Game_Player.prototype.triggerButtonAction;
    Game_Player.prototype.triggerButtonAction = function () {
        if (Input.isTriggered("ok") && greetSeason()) {
            const x2 = $gameMap.roundXWithDirection(this.x, this.direction());
            const y2 = $gameMap.roundYWithDirection(this.y, this.direction());
            if (tryGreet(x2, y2)) return true;
        }
        return _Game_Player_triggerButtonAction.call(this);
    };

    // 點其他玩家：走到旁邊、面向他時拜年
    const _Game_Player_triggerTouchActionD2 = Game_Player.prototype.triggerTouchActionD2;
    Game_Player.prototype.triggerTouchActionD2 = function (x2, y2) {
        if (greetSeason() && tryGreet(x2, y2)) {
            $gameTemp.clearDestination();
            return true;
        }
        return _Game_Player_triggerTouchActionD2.call(this, x2, y2);
    };

    /** 房間廣播：誰向誰拜年。在同一張地圖上就在他頭上冒出祝賀的話。 */
    function onGreet(data) {
        if (!data || data.from == null) return;
        if (data.map_id != null && Number(data.map_id) !== $gameMap.mapId()) return;
        const phrase = GREETINGS[Number(data.phrase)] || GREETINGS[0];
        state.lastGreet = { from: String(data.from), to: String(data.to), phrase };
        const b = bridge();
        if (b && typeof b.bubble === "function") b.bubble(String(data.from), tr(phrase));
    }

    /** 只送給那兩個人：提示列說誰向誰拜年；第一次和這個人拜年、還沒拿到紀念品時，順便說拜過幾個人了。 */
    function onGreeted(data) {
        const b = bridge();
        if (!data || !b || typeof b.hint !== "function") return;
        const me = typeof b.userId === "function" ? b.userId() : null;
        const incoming = me != null && String(data.to) === String(me);
        const name = String((incoming ? data.from_name : data.to_name) || "");
        const count = Number(data.count) || 0;
        const need = Number(data.need) || 0;
        let text = incoming ? tr("{name} 向你拜年了", { name }) : tr("你向 {name} 拜年了", { name });
        if (data.new && count < need) text += " " + tr("（已經和 {count}／{need} 個不同的人拜過年）", { count, need });
        state.lastGreeted = { incoming, name, count, need, isNew: Boolean(data.new), text };
        b.hint(text, GREET_HINT_MS);
    }

    function onGreetError(data) {
        const b = bridge();
        if (!data || !b || typeof b.hint !== "function") return;
        const name = String(data.name || "");
        b.hint(data.code === "too_soon" ? tr("剛剛才向 {name} 拜過年", { name }) : tr("要站在對方旁邊才能拜年"), GREET_HINT_MS);
    }

    window.ExploreSeason = Object.freeze({
        // DiscordExplore 收到 Socket 事件時呼叫
        onGreet: (data) => onGreet(data),
        onGreeted: (data) => onGreeted(data),
        onGreetError: (data) => onGreetError(data),
        // 冒煙測試與除錯用
        reload: () => {
            state.nextCheckAt = 0;
            state.hinted = false;
            load();
        },
        appliesTo: (mapId) => appliesTo(mapId),
        greetings: () => GREETINGS.map((phrase) => tr(phrase)),
        snapshot: () => {
            const weather = SceneManager._scene && SceneManager._scene._spriteset && SceneManager._scene._spriteset._weather;
            return {
                loaded: state.loaded,
                season: state.season ? { ...state.season, maps: [...state.season.maps] } : null,
                active: Boolean(activeSeason()),
                applied: state.applied,
                hinted: state.hinted,
                weather: typeof $gameScreen !== "undefined" && $gameScreen ? $gameScreen.weatherType() : null,
                lanterns: weather ? weather._sprites.filter((sprite) => sprite._exploreLantern && sprite.opacity > 0).length : 0,
                greetsSent: state.greetsSent,
                lastGreet: state.lastGreet ? { ...state.lastGreet } : null,
                lastGreeted: state.lastGreeted ? { ...state.lastGreeted } : null,
            };
        },
    });
})();
