//=============================================================================
// ExploreMascot.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 吉祥物：每個伺服器空間的小動物，大家可以摸牠，牠跟著共同成長長大
 * @author Yee Bot
 *
 * @help
 * 每個伺服器空間都有一隻吉祥物（柴犬、黑貓、杜賓犬或小豬，用內建的 Nature.png），在房間裡走來走去。
 * 點牠，或走到旁邊按確定，會打開卡片：
 * - 「摸摸牠」：房間裡的人都看得到愛心。每個人隔 20 小時摸一次才會算進「被摸了幾次」。
 * - 心情：一天內有人摸過很開心；三天沒人摸會寂寞，寂寞時有人進來，牠會跑過去打招呼。
 * - 等級跟著共同成長的時數（和後端 MASCOT_LEVEL_HOURS 相同），等級越高體型越大。只是外觀，不發幣。
 * - 今天摸過牠的人：只有伺服器成員看得到名單（和門牌卡片的最近來過的人同一套規則）。
 * - 管理員可以改名字、換動物、藏起來；藏起來時只有管理員看得到半透明的牠。
 *
 * 走動不用伺服器同步：每 12 秒用「伺服器 id + 時段」算出同一個目標格，每個人看到的位置一樣。
 * 吉祥物可以穿過玩家，不會擋路。
 *
 * DiscordExplore.js 透過 window.ExploreMascot 把空間資料與 Socket 事件交給這裡；
 * 要排在 ExploreRooms 之後載入（用到它的 objectAtCell、isModalOpen 和關閉卡片的函式）。
 */

(() => {
    "use strict";

    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };
    const N_ = (source) => source;

    const MAP_SPACE = 2;
    const SHEET = "Nature"; // img/characters/Nature.png：上排四隻動物
    const SHEET_W = 576;
    const SHEET_H = 384;
    const FRAME = 48;
    const SPECIES = {
        shiba: { index: 3, emoji: "🐕", label: N_("柴犬"), name: N_("小柴") },
        cat: { index: 1, emoji: "🐈", label: N_("黑貓"), name: N_("煤球") },
        dog: { index: 0, emoji: "🐶", label: N_("杜賓犬"), name: N_("阿福") },
        pig: { index: 2, emoji: "🐷", label: N_("小豬"), name: N_("嚕嚕") },
    };
    const SPECIES_ORDER = ["shiba", "cat", "dog", "pig"];
    const LEVEL_HOURS = [0, 0.5, 3, 6, 10, 20, 36, 72, 120, 240]; // 和後端 MASCOT_LEVEL_HOURS 相同（和家具解鎖的時數錯開）
    const NAME_MAX = 16; // 和後端 MASCOT_NAME_MAX 相同
    const SLOT_MS = 12000; // 每 12 秒換一個目標格
    const HOME = { x: 11, y: 10 }; // 門口進來那一格：從這裡算得到的地板才是房間裡
    const PET_GAP_MS = 1600; // 伺服器 1.5 秒才收一次
    const GREET_HOLD_MS = 20000; // 跑去打招呼最多走這麼久
    const STAY_MS = 6000; // 走到玩家旁邊、或被摸之後停留的時間
    const SAVE_GUARD_MS = 2000;
    const BALLOON = { exclamation: 1, music: 3, heart: 4, silence: 8, zzz: 10 };
    const MOODS = {
        new: { emoji: "👋", text: N_("剛搬來，還沒有人摸過牠") },
        happy: { emoji: "😊", text: N_("今天有人摸過牠，心情很好") },
        ok: { emoji: "🙂", text: N_("還不錯，不過有點想念大家") },
        lonely: { emoji: "🥺", text: N_("好幾天沒人摸牠了，有點寂寞") },
    };
    const ERRORS = {
        mascot_hidden: N_("吉祥物藏起來了"),
        forbidden: N_("只有管理員可以改吉祥物的設定"),
        bad_species: N_("沒有這種動物"),
    };
    const BUTTON_STYLE = "background:rgba(255,255,255,0.12);border:none;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px";

    const state = {
        guildId: null,
        userId: null,
        // { species, name, hidden, level, mood, pets_total, today, petted_by_me, can_manage }
        data: null,
        needsPlace: false, // 進空間後，地圖與家具都好了才擺到位置上
        placeBy: 0, // 家具目錄一直載不下來時，最晚這個時間也要擺出來
        greet: false, // 寂寞時有人進來：這一輪跑去找玩家
    };
    const card = {
        open: false,
        loading: false,
        loadId: 0,
        stateRevision: 0,
        detail: null, // 卡片打開時重讀：{ can_see, petters, more, others }
        status: "",
        petUntil: 0,
        saving: false,
        savingTimer: null,
        saveId: 0,
        pending: null,
        pick: null, // 管理員選的動物（還沒儲存）
    };
    let mascot = null; // Game_ExploreMascot：只有一隻，換空間時重新擺位置

    const bridge = () => window.DiscordExploreBridge || null;
    const rooms = () => window.ExploreRooms || null;

    function hint(text) {
        const b = bridge();
        if (b && typeof b.hint === "function") b.hint(text);
        else if (window.HintBar) window.HintBar.show(text);
    }

    function emit(event, data) {
        const b = bridge();
        if (b && typeof b.emit === "function") b.emit(event, { ...data, guild_id: state.guildId });
    }

    // --- 資料 ---

    function levelFromMinutes(minutes) {
        const hours = Math.max(0, Number(minutes) || 0) / 60;
        return LEVEL_HOURS.filter((threshold) => hours >= threshold).length;
    }

    function normalize(raw, previous) {
        if (!raw || typeof raw !== "object") return null;
        const species = SPECIES[raw.species] ? raw.species : "shiba";
        return {
            species,
            name: typeof raw.name === "string" && raw.name ? raw.name : null,
            hidden: Boolean(raw.hidden),
            level: Math.max(1, Number(raw.level) || 1),
            mood: MOODS[raw.mood] ? raw.mood : "new",
            petsTotal: Math.max(0, Number(raw.pets_total) || 0),
            today: Math.max(0, Number(raw.today) || 0),
            // 廣播的版本沒有這兩個（每個人不一樣），沿用原本的
            pettedByMe: "petted_by_me" in raw ? Boolean(raw.petted_by_me) : Boolean(previous && previous.pettedByMe),
            canManage: "can_manage" in raw ? Boolean(raw.can_manage) : Boolean(previous && previous.canManage),
        };
    }

    const displayName = (data = state.data) => (data ? data.name || tr(SPECIES[data.species].name) : "");

    function isCurrent(data) {
        return Boolean(data && state.guildId && String(data.guild_id) === state.guildId);
    }

    function isActive() {
        return Boolean(state.guildId && state.data && $gameMap && $gameMap.mapId() === MAP_SPACE);
    }

    /** 藏起來時只有管理員看得到（半透明），用來再叫出來 */
    function isVisible() {
        return isActive() && (!state.data.hidden || state.data.canManage);
    }

    function roomsModalOpen() {
        const r = rooms();
        return Boolean(r && typeof r.isModalOpen === "function" && r.isModalOpen());
    }

    function roomsCapturing() {
        const r = rooms();
        return Boolean(r && typeof r.isCapturingInput === "function" && r.isCapturingInput());
    }

    // --- 走動：所有人算出同一個目標格 ---

    const STEPS = [[2, 0, 1], [4, -1, 0], [6, 1, 0], [8, 0, -1]];

    function furnitureAt(x, y) {
        const r = rooms();
        return Boolean(r && typeof r.objectAtCell === "function" && r.objectAtCell(x, y));
    }

    function canStep(x, y, direction, nx, ny) {
        return $gameMap.isValid(nx, ny)
            && $gameMap.isPassable(x, y, direction)
            && $gameMap.isPassable(nx, ny, 10 - direction)
            && !furnitureAt(nx, ny);
    }

    /** 從 (sx, sy) 走得到的地板格，依 y、x 排序（每個人的順序一樣） */
    function floorCells(sx, sy) {
        if (!$gameMap.isValid(sx, sy) || furnitureAt(sx, sy)) return [];
        const seen = new Set([`${sx},${sy}`]);
        const queue = [[sx, sy]];
        const cells = [];
        while (queue.length) {
            const [x, y] = queue.shift();
            cells.push({ x, y });
            for (const [direction, dx, dy] of STEPS) {
                const nx = x + dx;
                const ny = y + dy;
                const key = `${nx},${ny}`;
                if (seen.has(key) || !canStep(x, y, direction, nx, ny)) continue;
                seen.add(key);
                queue.push([nx, ny]);
            }
        }
        return cells.sort((a, b) => a.y - b.y || a.x - b.x);
    }

    /** 最短路線的方向列表；走不到時回傳 null */
    function pathTo(sx, sy, tx, ty) {
        if (sx === tx && sy === ty) return [];
        const from = new Map([[`${sx},${sy}`, null]]);
        const queue = [[sx, sy]];
        while (queue.length) {
            const [x, y] = queue.shift();
            for (const [direction, dx, dy] of STEPS) {
                const nx = x + dx;
                const ny = y + dy;
                const key = `${nx},${ny}`;
                if (from.has(key) || !canStep(x, y, direction, nx, ny)) continue;
                from.set(key, { x, y, direction });
                if (nx === tx && ny === ty) {
                    const path = [];
                    for (let at = from.get(key); at; at = from.get(`${at.x},${at.y}`)) path.unshift(at.direction);
                    return path;
                }
                queue.push([nx, ny]);
            }
        }
        return null;
    }

    function hash(text) {
        // FNV-1a：每個人對同樣的字串算出一樣的數字
        let value = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) {
            value ^= text.charCodeAt(i);
            value = Math.imul(value, 0x01000193) >>> 0;
        }
        return value;
    }

    function homeCell() {
        if ($gameMap.isValid(HOME.x, HOME.y) && !furnitureAt(HOME.x, HOME.y)) return HOME;
        return { x: $gamePlayer.x, y: $gamePlayer.y };
    }

    function targetForSlot(slot) {
        const home = homeCell();
        // 門口那一排（玩家進來站的格子）不算：牠待在房間裡
        const cells = floorCells(home.x, home.y).filter((cell) => cell.y <= home.y);
        if (!cells.length) return null;
        return cells[hash(`${state.guildId}:${slot}`) % cells.length];
    }

    const NEAR_ORDER = [[8, 0, -1], [4, -1, 0], [6, 1, 0], [2, 0, 1]]; // 先站在玩家前面（進門時面向上）

    function cellNearPlayer() {
        const px = $gamePlayer.x;
        const py = $gamePlayer.y;
        for (const [direction, dx, dy] of NEAR_ORDER) {
            if (canStep(px, py, direction, px + dx, py + dy)) return { x: px + dx, y: py + dy };
        }
        return { x: px, y: py };
    }

    const currentSlot = () => Math.floor(Date.now() / SLOT_MS);

    /** 還要走的格子（除錯用） */
    function pathCells() {
        const cells = [];
        let x = mascot.x;
        let y = mascot.y;
        for (const direction of mascot._path) {
            const [, dx, dy] = STEPS.find(([d]) => d === direction);
            x += dx;
            y += dy;
            cells.push({ x, y });
        }
        return cells;
    }

    class Game_ExploreMascot extends Game_Character {
        initialize() {
            super.initialize();
            this.setThrough(true); // 穿過玩家，不擋路
            this.setPriorityType(1);
            this.setMoveSpeed(3);
            this._path = [];
            this._slot = null;
            this._holdUntil = 0; // 打招呼、被摸時先停一下，不要馬上走開
            this._greeting = false;
            this._nextBalloonAt = 0;
        }

        tileX() {
            return Math.round(this._realX);
        }

        tileY() {
            return Math.round(this._realY);
        }
    }

    function placeMascot() {
        if (!mascot) mascot = new Game_ExploreMascot();
        const data = state.data;
        mascot.setImage(SHEET, SPECIES[data.species].index);
        // 先站在上一輪的目標格（大家看到的位置），下一個畫面再走向這一輪的
        const start = targetForSlot(currentSlot() - 1) || homeCell();
        mascot.locate(start.x, start.y);
        mascot.setDirection(2);
        mascot._path = [];
        mascot._slot = null;
        mascot._holdUntil = 0;
        mascot._greeting = false;
        mascot._nextBalloonAt = Date.now() + 4000;
        state.needsPlace = false;
        if (state.greet) {
            $gameTemp.requestBalloon(mascot, BALLOON.exclamation);
            hint(tr("{name} 好久沒見到人了，開心地跑過來", { name: displayName() }));
        }
    }

    function planWalk(slot) {
        let target;
        if (state.greet) {
            state.greet = false;
            target = cellNearPlayer();
            // 跑過去要一點時間：走到之前不換目標（走到後在 driveMascot 裡再停幾秒）
            mascot._greeting = true;
            mascot._holdUntil = Date.now() + GREET_HOLD_MS;
        } else {
            target = targetForSlot(slot);
        }
        walkTo(target);
    }

    function walkTo(target) {
        const path = target ? pathTo(mascot.x, mascot.y, target.x, target.y) : null;
        mascot._path = path || [];
    }

    /** 路線是這一輪開始時算的；中途有人擺了或搬了家具，下一步可能被擋住 */
    function nextStepBlocked() {
        const [direction, dx, dy] = STEPS.find(([d]) => d === mascot._path[0]) || [];
        return !direction || !canStep(mascot.x, mascot.y, direction, mascot.x + dx, mascot.y + dy);
    }

    function idleBalloon() {
        if (Date.now() < mascot._nextBalloonAt || mascot.isMoving() || mascot.isBalloonPlaying()) return;
        mascot._nextBalloonAt = Date.now() + 20000 + Math.random() * 25000;
        const balloon = { happy: BALLOON.music, lonely: BALLOON.silence, ok: BALLOON.zzz }[state.data.mood];
        if (balloon) $gameTemp.requestBalloon(mascot, balloon);
    }

    function driveMascot() {
        if (state.needsPlace) {
            const r = rooms();
            const snapshot = r && typeof r.snapshot === "function" ? r.snapshot() : null;
            // 家具還沒畫出來時算出的地板和別人不一樣，等目錄載入好
            if (snapshot && !snapshot.catalogLoaded && Date.now() < state.placeBy) return;
            placeMascot();
        }
        const slot = currentSlot();
        // 停住的時候（打招呼、卡片打開、剛被摸）不換目標；停完馬上走向這一輪的目標，又和大家一樣了
        const holding = card.open || Date.now() < mascot._holdUntil;
        if (slot !== mascot._slot && !holding) {
            mascot._slot = slot;
            planWalk(slot);
        }
        if (!mascot.isMoving()) {
            if (mascot._path.length && nextStepBlocked()) {
                // 牠可以穿過玩家（through），所以 moveStraight 不會替牠擋家具：重新算這一輪的目標與路線。
                // 家具變了，目標可能換一格；家具大家都一樣，所以每個人重算的結果也一樣。
                walkTo(mascot._greeting ? cellNearPlayer() : targetForSlot(mascot._slot));
            }
            if (mascot._path.length) {
                mascot.moveStraight(mascot._path.shift());
            } else if (mascot._greeting) {
                mascot._greeting = false;
                mascot._holdUntil = Date.now() + STAY_MS;
                mascot.turnTowardCharacter($gamePlayer);
            } else if (!card.open && Math.abs(mascot.x - $gamePlayer.x) + Math.abs(mascot.y - $gamePlayer.y) === 1) {
                mascot.turnTowardCharacter($gamePlayer); // 站在旁邊時看著你
            }
        }
        idleBalloon();
    }

    const _Game_Map_update = Game_Map.prototype.update;
    Game_Map.prototype.update = function (sceneActive) {
        _Game_Map_update.call(this, sceneActive);
        if (mascot && isVisible()) {
            driveMascot();
            mascot.update();
        } else if (isVisible()) {
            mascot = new Game_ExploreMascot();
            state.needsPlace = true;
            state.placeBy = Date.now() + 4000;
        }
    };

    // --- 畫面 ---

    const scaleForLevel = (level) => Math.min(1, 0.82 + 0.02 * (Math.max(1, level) - 1)); // Lv.10 是原本大小

    class Sprite_ExploreMascot extends Sprite_Character {
        initialize(character) {
            super.initialize(character);
            this._label = new Sprite(new Bitmap(220, 22));
            this._label.anchor.set(0.5, 1);
            this.addChild(this._label);
            this._labelKey = "";
        }

        update() {
            if (this._character !== mascot && mascot) this.setCharacter(mascot);
            super.update();
            const visible = Boolean(mascot) && isVisible();
            this.visible = visible;
            if (!visible) return;
            const data = state.data;
            const scale = scaleForLevel(data.level);
            this.scale.set(scale, scale);
            this.opacity = data.hidden ? 120 : 255;
            this._label.scale.set(1 / scale, 1 / scale);
            this._label.y = -FRAME - 2;
            const text = data.hidden
                ? `${displayName()} ${tr("（藏起來了）")}`
                : `${displayName()} Lv.${data.level}`;
            if (text !== this._labelKey) {
                this._labelKey = text;
                const bitmap = this._label.bitmap;
                bitmap.clear();
                bitmap.fontSize = 13;
                bitmap.outlineWidth = 3;
                bitmap.outlineColor = "rgba(0,0,0,0.7)";
                bitmap.textColor = "#ffe9a8";
                bitmap.drawText(text, 0, 0, bitmap.width, bitmap.height, "center");
            }
        }
    }

    const _Spriteset_Map_createCharacters = Spriteset_Map.prototype.createCharacters;
    Spriteset_Map.prototype.createCharacters = function () {
        _Spriteset_Map_createCharacters.call(this);
        if (!mascot) mascot = new Game_ExploreMascot();
        // 放進 _characterSprites：內建的表情氣球（愛心、音符）靠它找到 sprite
        const sprite = new Sprite_ExploreMascot(mascot);
        this._characterSprites.push(sprite);
        this._tilemap.addChild(sprite);
    };

    // --- 輸入 ---

    function mascotAt(x, y) {
        return Boolean(mascot && isVisible() && !state.needsPlace && mascot.tileX() === x && mascot.tileY() === y);
    }

    const _Scene_Map_processMapTouch = Scene_Map.prototype.processMapTouch;
    Scene_Map.prototype.processMapTouch = function () {
        if (card.open) {
            $gameTemp.clearDestination();
            return;
        }
        // 牠會走動，點到就直接打開，不用追著跑
        if (TouchInput.isTriggered() && !this.isAnyButtonPressed() && !roomsCapturing() && !roomsModalOpen()) {
            const x = $gameMap.canvasToMapX(TouchInput.x);
            const y = $gameMap.canvasToMapY(TouchInput.y);
            if (mascotAt(x, y)) {
                $gameTemp.clearDestination();
                this._touchCount = 0;
                openCard();
                return;
            }
        }
        _Scene_Map_processMapTouch.call(this);
    };

    const _Game_Player_triggerButtonAction = Game_Player.prototype.triggerButtonAction;
    Game_Player.prototype.triggerButtonAction = function () {
        if (Input.isTriggered("ok") && !roomsCapturing() && !roomsModalOpen()) {
            const x2 = $gameMap.roundXWithDirection(this.x, this.direction());
            const y2 = $gameMap.roundYWithDirection(this.y, this.direction());
            if (mascotAt(x2, y2) || mascotAt(this.x, this.y)) {
                openCard();
                return true;
            }
        }
        return _Game_Player_triggerButtonAction.call(this);
    };

    const _Game_Player_canMove = Game_Player.prototype.canMove;
    Game_Player.prototype.canMove = function () {
        if (card.open) return false;
        return _Game_Player_canMove.call(this);
    };

    const _Scene_Map_isMenuCalled = Scene_Map.prototype.isMenuCalled;
    Scene_Map.prototype.isMenuCalled = function () {
        if (card.open) {
            if (Input.isTriggered("cancel") || TouchInput.isCancelled()) closeCard();
            return false;
        }
        return _Scene_Map_isMenuCalled.call(this);
    };

    // --- 卡片（DOM，畫面中央；背景點一下就關掉） ---

    function portraitStyle(species, size) {
        const index = SPECIES[species].index;
        const k = size / FRAME;
        const fx = ((index % 4) * 3 + 1) * FRAME * k; // 面向下、中間那一格
        const fy = Math.floor(index / 4) * 4 * FRAME * k;
        return `width:${size}px;height:${size}px;flex:none;image-rendering:pixelated;`
            + `background:url(img/characters/${SHEET}.png) -${fx}px -${fy}px / ${SHEET_W * k}px ${SHEET_H * k}px no-repeat`;
    }

    function shieldFromGame(shell) {
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "contextmenu", "wheel", "click"]) {
            shell.addEventListener(name, (event) => event.stopPropagation());
        }
        shell.addEventListener("mousedown", (event) => {
            if (event.target && event.target.tagName !== "INPUT") event.preventDefault();
        });
    }

    function stopKeys(input, onEnter) {
        // 阻止 RMMZ 攔截打字（WASD 移動、Enter 確認等）
        for (const name of ["keydown", "keyup", "keypress"]) {
            input.addEventListener(name, (event) => {
                event.stopPropagation();
                if (name !== "keydown") return;
                if (event.key === "Enter" && !event.isComposing) onEnter();
                if (event.key === "Escape") input.blur();
            });
        }
    }

    function ensureCard() {
        let shell = document.getElementById("explore-mascot-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-mascot-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:10001;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="em-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.35)"></div>
<div id="em-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:330px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);overflow-y:auto;display:flex;flex-direction:column;background:linear-gradient(135deg, rgba(34,52,40,0.97), rgba(62,92,64,0.95));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.45);border:1px solid rgba(200,255,200,0.2);box-sizing:border-box;scrollbar-width:thin">
  <div style="display:flex;align-items:center;gap:10px">
    <div id="em-portrait" style="border-radius:12px;background-color:rgba(0,0,0,0.25)"></div>
    <div style="min-width:0;flex:1">
      <div id="em-name" style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
      <div id="em-level" style="font-size:11px;opacity:0.75;margin-top:2px"></div>
    </div>
    <button id="em-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px;align-self:flex-start">✕</button>
  </div>
  <div id="em-mood" style="font-size:13px;margin-top:12px"></div>
  <div id="em-stats" style="font-size:11px;opacity:0.8;margin-top:4px"></div>
  <button id="em-pet" style="${BUTTON_STYLE};font-size:15px;padding:8px 10px;margin-top:12px;background:rgba(255,190,120,0.35)"></button>
  <div id="em-status" style="font-size:12px;color:#ffe3a1;margin-top:6px;min-height:0"></div>
  <div id="em-heading" style="font-size:12px;font-weight:700;margin:12px 0 6px;color:#c8f5c0"></div>
  <div id="em-list" style="display:flex;flex-wrap:wrap;gap:4px"></div>
  <div id="em-note" style="font-size:11px;opacity:0.75;line-height:1.5;margin-top:8px"></div>
  <div id="em-admin" style="display:none;margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.15)">
    <div id="em-admin-title" style="font-size:12px;font-weight:700;color:#c8f5c0"></div>
    <div style="display:flex;gap:6px;align-items:center;margin-top:8px">
      <span id="em-name-label" style="font-size:12px;white-space:nowrap"></span>
      <input id="em-name-input" type="text" maxlength="${NAME_MAX}" style="flex:1;min-width:0;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.18);color:#fff;border-radius:8px;padding:5px 8px;font-size:13px;outline:none">
    </div>
    <div style="display:flex;gap:6px;align-items:center;margin-top:8px">
      <span id="em-species-label" style="font-size:12px;white-space:nowrap"></span>
      <div id="em-species" style="display:flex;gap:4px"></div>
    </div>
    <label style="display:flex;align-items:center;gap:6px;font-size:12px;margin-top:8px;cursor:pointer">
      <input id="em-hidden" type="checkbox"><span id="em-hidden-label"></span>
    </label>
    <button id="em-save" style="${BUTTON_STYLE};margin-top:8px"></button>
  </div>
</div>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("em-backdrop").onclick = () => closeCard();
        document.getElementById("em-close").onclick = () => closeCard();
        document.getElementById("em-pet").onclick = () => pet();
        document.getElementById("em-save").onclick = () => saveSettings();
        stopKeys(document.getElementById("em-name-input"), () => saveSettings());
        const speciesRow = document.getElementById("em-species");
        for (const species of SPECIES_ORDER) {
            const button = document.createElement("button");
            button.dataset.species = species;
            button.style.cssText = "border:2px solid transparent;border-radius:8px;padding:2px;cursor:pointer;background:rgba(0,0,0,0.2)";
            button.innerHTML = `<div style="${portraitStyle(species, 32)}"></div>`;
            button.onclick = () => {
                card.pick = species;
                renderCard();
            };
            speciesRow.appendChild(button);
        }
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (card.open && event.key === "Escape") {
                closeCard();
                Input.clear();
            }
        });
        return shell;
    }

    function renderCard() {
        const shell = document.getElementById("explore-mascot-shell");
        if (!card.open) {
            if (shell) shell.style.display = "none";
            return;
        }
        const data = state.data;
        if (!data) return;
        ensureCard().style.display = "block";
        const info = SPECIES[data.species];
        const mood = MOODS[data.mood];
        document.getElementById("em-portrait").style.cssText = `${portraitStyle(data.species, 48)};border-radius:12px;background-color:rgba(0,0,0,0.25)`;
        document.getElementById("em-name").textContent = `${info.emoji} ${displayName()}`;
        document.getElementById("em-level").textContent = `Lv.${data.level} · ${tr("等級跟著大家一起在這裡待的時間長大")}`;
        document.getElementById("em-mood").textContent = `${mood.emoji} ${tr(mood.text)}`;
        document.getElementById("em-stats").textContent = `${tr("被摸了 {count} 次", { count: data.petsTotal })} · ${tr("今天有 {count} 個人摸過牠", { count: data.today })}`;
        const petButton = document.getElementById("em-pet");
        petButton.textContent = data.pettedByMe ? tr("🤚 再摸一下") : tr("🤚 摸摸牠");
        petButton.disabled = data.hidden;
        petButton.style.opacity = data.hidden ? "0.5" : "1";
        document.getElementById("em-status").textContent = card.status;

        const detail = card.detail;
        const heading = document.getElementById("em-heading");
        const list = document.getElementById("em-list");
        const note = document.getElementById("em-note");
        heading.textContent = tr("今天摸過牠的人");
        list.replaceChildren();
        const notes = [];
        if (!detail) {
            notes.push(card.loading ? tr("讀取中…") : "");
        } else if (!detail.can_see) {
            notes.push(tr("只有伺服器成員看得到名單。"));
        } else {
            for (const petter of detail.petters || []) {
                const chip = document.createElement("span");
                chip.dataset.petter = String(petter.user_id);
                chip.textContent = petter.name || "?";
                chip.style.cssText = "font-size:12px;background:rgba(0,0,0,0.2);border-radius:8px;padding:3px 8px";
                list.appendChild(chip);
            }
            if (!(detail.petters || []).length) notes.push(tr("今天還沒有其他人摸過牠。"));
            if (detail.more) notes.push(tr("還有 {count} 位。", { count: detail.more }));
            if (detail.others) notes.push(tr("另外有 {count} 位沒列出名字的人。", { count: detail.others }));
        }
        notes.push(tr("每個人隔 20 小時摸一次才會算進次數；大家都來摸，牠會更開心。"));
        note.textContent = notes.filter(Boolean).join(" ");

        const admin = document.getElementById("em-admin");
        admin.style.display = data.canManage ? "block" : "none";
        if (data.canManage) {
            const pick = card.pick || data.species;
            document.getElementById("em-admin-title").textContent = tr("管理員設定");
            document.getElementById("em-name-label").textContent = tr("名字");
            document.getElementById("em-species-label").textContent = tr("動物");
            document.getElementById("em-hidden-label").textContent = tr("藏起來（只有管理員看得到）");
            const input = document.getElementById("em-name-input");
            input.placeholder = tr(SPECIES[pick].name);
            for (const button of document.querySelectorAll("#em-species button")) {
                const species = button.dataset.species;
                button.title = tr(SPECIES[species].label);
                button.style.borderColor = species === pick ? "rgba(255,230,150,0.9)" : "transparent";
            }
            const save = document.getElementById("em-save");
            save.textContent = card.saving ? tr("儲存中…") : tr("儲存");
            save.disabled = card.saving;
        }
    }

    function openCard() {
        if (!state.data) return;
        const r = rooms();
        if (r) {
            for (const name of ["closePanel", "closeBoard", "closeJukebox", "closeDoorCard", "closeVoiceCard"]) {
                if (typeof r[name] === "function") r[name]();
            }
        }
        card.open = true;
        card.status = "";
        card.pick = null;
        card.detail = null;
        ensureCard();
        // 名字欄位只在打開時填一次，打字中不要被廣播蓋掉
        document.getElementById("em-name-input").value = state.data.name || "";
        document.getElementById("em-hidden").checked = state.data.hidden;
        if (mascot) {
            mascot._path = []; // 走完這一格就停下來看著你
            mascot.turnTowardCharacter($gamePlayer);
        }
        renderCard();
        loadDetail();
    }

    function closeCard() {
        if (!card.open) return;
        card.open = false;
        if (mascot) mascot._slot = null; // 馬上走回這一輪的目標格，和其他人看到的一樣
        renderCard();
    }

    function loadDetail() {
        const b = bridge();
        const guildId = state.guildId;
        if (!b || typeof b.request !== "function" || !guildId) return;
        const loadId = ++card.loadId;
        const revision = card.stateRevision;
        card.loading = true;
        renderCard();
        b.request(`/api/explore/space/${encodeURIComponent(guildId)}/mascot`)
            .then((data) => {
                if (loadId !== card.loadId || guildId !== state.guildId) return;
                card.detail = {
                    can_see: Boolean(data.can_see),
                    petters: Array.isArray(data.petters) ? data.petters : [],
                    more: Number(data.more) || 0,
                    others: Number(data.others) || 0,
                };
                if (revision === card.stateRevision) state.data = normalize(data, state.data);
            })
            .catch((error) => console.warn("[ExploreMascot] failed to load the card", error))
            .finally(() => {
                if (loadId !== card.loadId) return;
                card.loading = false;
                renderCard();
            });
    }

    function pet() {
        if (!state.data || state.data.hidden || Date.now() < card.petUntil) return;
        card.petUntil = Date.now() + PET_GAP_MS;
        emit("mascot_pet", {});
    }

    function saveSettings() {
        if (!state.data || !state.data.canManage || card.saving) return;
        const input = document.getElementById("em-name-input");
        const payload = {
            request_id: String(++card.saveId),
            name: input ? input.value.trim().slice(0, NAME_MAX) : "",
            species: card.pick || state.data.species,
            hidden: Boolean(document.getElementById("em-hidden").checked),
        };
        card.status = "";
        card.pending = payload;
        card.saving = true;
        clearTimeout(card.savingTimer);
        card.savingTimer = setTimeout(() => {
            if (card.pending !== payload) return;
            finishSave();
            card.status = tr("設定沒有存好，等一下再試");
            renderCard();
        }, SAVE_GUARD_MS);
        emit("mascot_settings", payload);
        renderCard();
    }

    function finishSave() {
        card.pending = null;
        card.saving = false;
        clearTimeout(card.savingTimer);
    }

    function resetRequests(resetSave = true) {
        if (resetSave) finishSave();
        card.loadId++;
        card.loading = false;
        card.detail = null;
    }

    // --- DiscordExplore 呼叫的介面 ---

    function setSpace(guildId, data, userId) {
        const previous = state.guildId;
        const previousUser = state.userId;
        state.guildId = guildId != null ? String(guildId) : null;
        state.userId = userId != null ? String(userId) : null;
        const changed = previous !== state.guildId || previousUser !== state.userId;
        resetRequests(changed);
        state.data = normalize(data && data.mascot, null);
        if (changed) closeCard();
        state.greet = Boolean(state.data && state.data.mood === "lonely" && !state.data.hidden);
        state.needsPlace = Boolean(state.data);
        state.placeBy = Date.now() + 4000;
        renderCard();
    }

    function clear() {
        resetRequests();
        state.guildId = null;
        state.data = null;
        state.needsPlace = false;
        state.greet = false;
        closeCard();
    }

    function characterForUser(userId) {
        if (!userId) return null;
        if (state.userId && String(userId) === state.userId) return $gamePlayer;
        return ($gameMap.events() || []).find((event) => event && event._exploreUserId != null && String(event._exploreUserId) === String(userId)) || null;
    }

    function onPetted(data) {
        if (!isCurrent(data)) return;
        card.stateRevision++;
        const before = state.data;
        state.data = normalize(data.mascot, before);
        if (!state.data) return;
        const mine = Boolean(state.userId && String(data.user_id) === state.userId);
        if (mine) {
            state.data.pettedByMe = true;
            card.status = data.counted
                ? tr("{name} 記住你了！今天這一下有算進次數", { name: displayName() })
                : tr("{name} 很開心（每個人隔 20 小時摸一次才會再算）", { name: displayName() });
            if (!card.open) hint(card.status);
        }
        if (mascot && isVisible()) {
            const petter = characterForUser(data.user_id);
            if (petter) mascot.turnTowardCharacter(petter);
            $gameTemp.requestBalloon(mascot, BALLOON.heart);
            mascot._nextBalloonAt = Date.now() + 15000;
            mascot._holdUntil = Math.max(mascot._holdUntil, Date.now() + STAY_MS);
        }
        if (card.open) loadDetail();
        renderCard();
    }

    function onState(data) {
        if (!isCurrent(data)) return;
        card.stateRevision++;
        const before = state.data;
        state.data = normalize(data.mascot, before);
        if (!state.data) return;
        if (mascot && before && before.species !== state.data.species) mascot.setImage(SHEET, SPECIES[state.data.species].index);
        if (card.open && state.data.hidden && !state.data.canManage) closeCard();
        renderCard();
    }

    // Only the submitting socket receives this acknowledgement. A room-wide
    // state update from another administrator must not finish our save.
    function onSaved(data) {
        const pending = card.pending;
        if (!isCurrent(data) || !pending || pending.request_id !== data.request_id) return;
        finishSave();
        const input = document.getElementById("em-name-input");
        const hidden = document.getElementById("em-hidden");
        if (input && input.value.trim() === pending.name && hidden && hidden.checked === pending.hidden
                && (!card.pick || card.pick === pending.species)) {
            card.pick = null;
            card.status = tr("已儲存");
            input.value = data.mascot.name || "";
        }
        renderCard();
    }

    function onError(data) {
        if (!isCurrent(data)) return;
        if (data.request_id) {
            if (!card.pending || card.pending.request_id !== data.request_id) return;
            finishSave();
        }
        card.status = tr(ERRORS[data.code] || N_("吉祥物沒有反應，請再試一次"));
        if (!card.open) hint(card.status);
        renderCard();
    }

    function onGrowth(data) {
        if (!isCurrent(data) || !state.data || data.minutes == null) return;
        const level = levelFromMinutes(data.minutes);
        if (level <= state.data.level) return;
        card.stateRevision++;
        state.data.level = level;
        if (mascot && isVisible() && !state.data.hidden) {
            $gameTemp.requestBalloon(mascot, BALLOON.music);
            // 同一輪有家具解鎖時，提示列留給家具（ExploreRooms 先顯示），牠只冒音符
            const unlocked = Array.isArray(data.unlocked) && data.unlocked.length > 0;
            if (!unlocked) hint(tr("{name} 長大了！現在是 Lv.{level}", { name: displayName(), level }));
        }
        renderCard();
    }

    function spriteInfo() {
        const spriteset = SceneManager._scene && SceneManager._scene._spriteset;
        const sprite = spriteset && spriteset._characterSprites
            ? spriteset._characterSprites.find((entry) => entry instanceof Sprite_ExploreMascot)
            : null;
        if (!sprite) return null;
        return { visible: sprite.visible, scale: sprite.scale.x, opacity: sprite.opacity, label: sprite._labelKey };
    }

    window.ExploreMascot = Object.freeze({
        setSpace,
        clear,
        onPetted,
        onState,
        onSaved,
        onError,
        onGrowth,
        closeCard,
        isCardOpen: () => card.open,
        // 測試與除錯用
        snapshot: () => ({
            guildId: state.guildId,
            data: state.data ? { ...state.data } : null,
            visible: isVisible(),
            placed: Boolean(mascot) && !state.needsPlace,
            x: mascot ? mascot.x : null,
            y: mascot ? mascot.y : null,
            moving: Boolean(mascot && mascot.isMoving()),
            path: mascot ? mascot._path.length : 0,
            pathCells: mascot ? pathCells() : [],
            balloon: Boolean(mascot && mascot.isBalloonPlaying()),
            direction: mascot ? mascot.direction() : null,
            characterIndex: mascot ? mascot.characterIndex() : null,
            slot: currentSlot(),
            sprite: spriteInfo(),
            card: { open: card.open, loading: card.loading, status: card.status, saving: card.saving, detail: card.detail },
        }),
        targetForSlot: (slot) => (isActive() ? targetForSlot(slot) : null),
    });
})();
