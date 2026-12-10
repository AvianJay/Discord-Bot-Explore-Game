//=============================================================================
// ExploreRooms.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 伺服器空間的家具：顯示、碰撞與佈置面板
 * @author Yee Bot
 *
 * @help
 * 家具目錄在 data/ExploreFurniture.json，後端用同一份檔案驗證擺放。
 * DiscordExplore.js 透過 window.ExploreRooms 把空間資料與 Socket 事件交給這裡，
 * 這裡再透過 DiscordExploreBridge.emit 送出擺放、收回與設定。
 * 必須排在 DiscordExplore 之後載入。
 *
 * 家具畫在 tilemap 上（和角色一起依 y 排序），不是地圖事件；
 * 佔地格會擋住玩家與地圖事件，物件剛好放在腳下時不會把人卡住。
 */

(() => {
    "use strict";

    const MAP_SPACE = 2;
    const TILE = 48;
    const SHEET_TILES = 16; // B～E 圖塊圖是 16×16 格
    const CATALOG_URL = "data/ExploreFurniture.json";
    // 和後端的 SPACE_RESERVED_CELLS 相同：出生點與門口
    const RESERVED_CELLS = new Set(["11,11", "11,12"]);
    const THUMB = 40;

    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };
    const N_ = (source) => source;

    const MESSAGES = {
        forbidden: N_("你沒有佈置這個空間的權限"),
        occupied: N_("那裡已經有東西了"),
        out_of_bounds: N_("超出房間範圍，放不下"),
        reserved: N_("門口和出生點要保持暢通"),
        blocked: N_("這裡放不了東西"),
        player: N_("先離開那一格再放"),
        space_full: N_("這個空間的物件已經滿了"),
        member_limit: N_("你能擺放的數量已達上限，先收回一些吧"),
        unknown_item: N_("找不到這個家具"),
        not_found: N_("這個物件已經不在了"),
        not_owner: N_("只能收回自己放的物件"),
    };

    let catalog = null; // { categories: [{id, name}], items: Map<id, item> }
    let catalogPromise = null;

    const space = {
        guildId: null,
        objects: new Map(), // id -> { id, item_id, x, y, variant, placed_by }
        decor: null, // 後端 _build_space_decor_payload 的內容
        userId: null,
        version: 0, // 任何會影響畫面或碰撞的變更都 +1
    };
    let cellIndex = new Map();
    let cellIndexVersion = -1;

    let panelOpen = false;
    let tool = null; // { type: "place", itemId } | { type: "remove" } | null
    let category = null;
    let mouse = null; // 滑鼠在畫布上的位置（觸控裝置沒有，就不顯示預覽）

    const bridge = () => window.DiscordExploreBridge || null;

    function hint(text) {
        const b = bridge();
        if (b && typeof b.hint === "function") b.hint(text);
        else if (window.HintBar) window.HintBar.show(text);
    }

    function emit(event, data) {
        const b = bridge();
        if (b && typeof b.emit === "function") b.emit(event, data);
    }

    // --- 家具目錄 ---

    function normalizeCatalog(raw) {
        const items = new Map();
        for (const entry of (raw && raw.items) || []) {
            if (!entry || !entry.id || !entry.sheet) continue;
            const w = Math.max(1, Number(entry.w) || 1);
            const h = Math.max(1, Number(entry.h) || 1);
            items.set(String(entry.id), {
                id: String(entry.id),
                name: String(entry.name || entry.id),
                category: String(entry.category || ""),
                sheet: String(entry.sheet),
                sx: Number(entry.sx) || 0,
                sy: Number(entry.sy) || 0,
                w,
                h,
                fw: Math.max(1, Number(entry.fw) || w),
                fh: Math.max(1, Number(entry.fh) || h),
            });
        }
        const categories = ((raw && raw.categories) || [])
            .filter((entry) => entry && entry.id)
            .map((entry) => ({ id: String(entry.id), name: String(entry.name || entry.id) }));
        return { categories, items };
    }

    function loadCatalog() {
        if (!catalogPromise) {
            catalogPromise = fetch(CATALOG_URL)
                .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
                .then((raw) => {
                    catalog = normalizeCatalog(raw);
                    space.version++;
                    refresh();
                    return catalog;
                })
                .catch((error) => {
                    console.error("[ExploreRooms] 家具目錄載入失敗", error);
                    catalogPromise = null; // 下次進空間再試
                    return null;
                });
        }
        return catalogPromise;
    }

    const itemOf = (object) => (catalog && object ? catalog.items.get(object.item_id) || null : null);

    // --- 空間狀態 ---

    function isSpaceActive() {
        return Boolean(space.guildId && catalog && $gameMap && $gameMap.mapId() === MAP_SPACE);
    }

    const canDecorate = () => Boolean(space.decor && space.decor.can_decorate);

    function footprint(item, x, y) {
        const cells = [];
        for (let dy = 0; dy < item.fh; dy++) {
            for (let dx = 0; dx < item.fw; dx++) cells.push([x + dx, y + dy]);
        }
        return cells;
    }

    function objectAtCell(x, y) {
        if (cellIndexVersion !== space.version) {
            cellIndex = new Map();
            for (const object of space.objects.values()) {
                const item = itemOf(object);
                if (!item) continue;
                for (const [cx, cy] of footprint(item, object.x, object.y)) cellIndex.set(`${cx},${cy}`, object);
            }
            cellIndexVersion = space.version;
        }
        return cellIndex.get(`${x},${y}`) || null;
    }

    /** 點到的物件：佔地格優先，其次是圖的範圍（高家具的上半部也點得到）。 */
    function objectAtPoint(x, y) {
        const direct = objectAtCell(x, y);
        if (direct) return direct;
        let found = null;
        for (const object of space.objects.values()) {
            const item = itemOf(object);
            if (!item) continue;
            const left = object.x + item.fw / 2 - item.w / 2;
            const bottom = object.y + item.fh;
            if (x + 0.5 >= left && x + 0.5 < left + item.w && y >= bottom - item.h && y < bottom) found = object;
        }
        return found;
    }

    function myUserId() {
        if (space.userId) return space.userId;
        const b = bridge();
        return b && typeof b.userId === "function" ? b.userId() : null;
    }

    const isMine = (object) => {
        const userId = myUserId();
        return Boolean(userId && String(object.placed_by) === String(userId));
    };

    function myObjectCount() {
        let count = 0;
        for (const object of space.objects.values()) if (isMine(object)) count++;
        return count;
    }

    const canRemove = (object) => Boolean(space.decor && (space.decor.can_manage || isMine(object)));

    /** 點的那一格當作佔地底排的中間。 */
    const anchorForTap = (item, tx, ty) => ({ x: tx - Math.floor((item.fw - 1) / 2), y: ty - (item.fh - 1) });

    function placementProblem(item, x, y) {
        for (const [cx, cy] of footprint(item, x, y)) {
            if (!$gameMap.isValid(cx, cy)) return "out_of_bounds";
            if (RESERVED_CELLS.has(`${cx},${cy}`)) return "reserved";
            if (objectAtCell(cx, cy)) return "occupied";
            if (![2, 4, 6, 8].some((d) => $gameMap.isPassable(cx, cy, d))) return "blocked";
            if ($gameMap.eventsXy(cx, cy).length > 0) return "blocked";
            if ($gamePlayer && $gamePlayer.pos(cx, cy)) return "player";
        }
        return null;
    }

    function normalizeObject(object) {
        return {
            id: Number(object.id),
            item_id: String(object.item_id),
            x: Number(object.x),
            y: Number(object.y),
            variant: Number(object.variant) || 0,
            placed_by: String(object.placed_by || ""),
        };
    }

    const isCurrent = (data) => Boolean(data && space.guildId && String(data.guild_id) === space.guildId);

    // --- DiscordExplore 呼叫的介面 ---

    function setSpace(guildId, data, userId) {
        space.guildId = guildId != null ? String(guildId) : null;
        space.objects = new Map();
        for (const object of (data && data.objects) || []) {
            if (object && object.id != null) {
                const normalized = normalizeObject(object);
                space.objects.set(normalized.id, normalized);
            }
        }
        space.decor = data && data.decor ? { ...data.decor } : null;
        space.userId = userId != null ? String(userId) : null;
        space.version++;
        if (!canDecorate()) closePanel();
        loadCatalog();
        refresh();
    }

    function clear() {
        space.guildId = null;
        space.objects = new Map();
        space.decor = null;
        space.version++;
        closePanel();
        refresh();
    }

    function onPlaced(data) {
        if (!isCurrent(data) || !data.object) return;
        const object = normalizeObject(data.object);
        space.objects.set(object.id, object);
        space.version++;
        renderPanel();
    }

    function onRemoved(data) {
        if (!isCurrent(data)) return;
        if (space.objects.delete(Number(data.id))) {
            space.version++;
            renderPanel();
        }
    }

    function onSettings(data) {
        if (!isCurrent(data) || !space.decor) return;
        const decor = space.decor;
        const wasAllowed = Boolean(decor.can_decorate);
        decor.member_decor = Boolean(data.member_decor);
        decor.can_decorate = Boolean(decor.can_manage || (decor.member_decor && decor.is_member));
        if (!decor.can_manage && decor.is_member && wasAllowed !== decor.can_decorate) {
            hint(decor.can_decorate
                ? tr("管理員開放了空間佈置，你也可以擺放家具了")
                : tr("管理員關閉了成員佈置"));
        }
        if (!decor.can_decorate) closePanel();
        refresh();
    }

    function onError(data) {
        if (!isCurrent(data)) return;
        hint(tr(MESSAGES[data.code] || N_("無法完成佈置")));
    }

    // --- 擺放與收回 ---

    function handleMapTap(tx, ty) {
        if (!tool || !isSpaceActive() || !canDecorate()) return;
        if (tool.type === "remove") {
            const object = objectAtPoint(tx, ty);
            if (!object) return;
            if (!canRemove(object)) {
                hint(tr(MESSAGES.not_owner));
                return;
            }
            emit("object_remove", { id: object.id });
            return;
        }
        const item = catalog.items.get(tool.itemId);
        if (!item) return;
        const anchor = anchorForTap(item, tx, ty);
        const problem = placementProblem(item, anchor.x, anchor.y);
        if (problem) {
            hint(tr(MESSAGES[problem]));
            return;
        }
        if (space.objects.size >= Number(space.decor.space_limit || Infinity)) {
            hint(tr(MESSAGES.space_full));
            return;
        }
        if (!space.decor.can_manage && myObjectCount() >= Number(space.decor.member_limit || Infinity)) {
            hint(tr(MESSAGES.member_limit));
            return;
        }
        // 等伺服器廣播 object_placed 才畫出來，不用處理失敗時的還原
        emit("object_place", { item_id: item.id, x: anchor.x, y: anchor.y });
    }

    function selectTool(next) {
        tool = next;
        renderPanel();
    }

    function ghostTarget() {
        if (!panelOpen || !tool || tool.type !== "place" || !mouse || !isSpaceActive()) return null;
        const item = catalog.items.get(tool.itemId);
        if (!item) return null;
        const anchor = anchorForTap(item, $gameMap.canvasToMapX(mouse.x), $gameMap.canvasToMapY(mouse.y));
        return { x: anchor.x, y: anchor.y, item, problem: placementProblem(item, anchor.x, anchor.y) };
    }

    document.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return;
        const target = event.target;
        if (!target || target.id !== "gameCanvas") {
            mouse = null;
            return;
        }
        mouse = { x: Graphics.pageToCanvasX(event.pageX), y: Graphics.pageToCanvasY(event.pageY) };
    });

    // --- 畫面 ---

    class Sprite_ExploreFurniture extends Sprite {
        constructor(object, item) {
            super();
            this.anchor.x = 0.5;
            this.anchor.y = 1;
            this.z = 3; // 和一般角色同一層，依 y 決定前後
            this._object = null;
            this._item = null;
            this.setItem(object, item);
        }

        setItem(object, item) {
            this._object = object;
            if (this._item === item) return;
            this._item = item;
            if (!item) {
                this.bitmap = null;
                return;
            }
            this.bitmap = ImageManager.loadTileset(item.sheet);
            this.setFrame(item.sx * TILE, item.sy * TILE, item.w * TILE, item.h * TILE);
        }

        update() {
            super.update();
            const object = this._object;
            const item = this._item;
            if (!object || !item) return;
            const tw = $gameMap.tileWidth();
            const th = $gameMap.tileHeight();
            this.scale.x = tw / TILE;
            this.scale.y = th / TILE;
            // 圖的底邊貼齊佔地的底邊、左右置中
            this.x = Math.round($gameMap.adjustX(object.x + item.fw / 2) * tw);
            this.y = Math.round($gameMap.adjustY(object.y + item.fh) * th);
        }
    }

    class Sprite_ExploreFurnitureGhost extends Sprite_ExploreFurniture {
        constructor() {
            super(null, null);
            this.z = 5;
            this.opacity = 150;
            this.visible = false;
        }

        update() {
            const target = ghostTarget();
            this.visible = Boolean(target);
            if (!target) return;
            this.setItem(target, target.item);
            this.setBlendColor(target.problem ? [255, 48, 48, 160] : [0, 0, 0, 0]);
            super.update();
        }
    }

    const _Spriteset_Map_createCharacters = Spriteset_Map.prototype.createCharacters;
    Spriteset_Map.prototype.createCharacters = function () {
        _Spriteset_Map_createCharacters.call(this);
        this._exploreFurnitureSprites = [];
        this._exploreFurnitureVersion = null;
        this._exploreFurnitureGhost = new Sprite_ExploreFurnitureGhost();
        this._tilemap.addChild(this._exploreFurnitureGhost);
    };

    const _Spriteset_Map_update = Spriteset_Map.prototype.update;
    Spriteset_Map.prototype.update = function () {
        _Spriteset_Map_update.call(this);
        this.updateExploreFurniture();
    };

    Spriteset_Map.prototype.updateExploreFurniture = function () {
        if (!this._exploreFurnitureSprites) return;
        const version = isSpaceActive() ? space.version : -1;
        if (version === this._exploreFurnitureVersion) return;
        this._exploreFurnitureVersion = version;
        for (const sprite of this._exploreFurnitureSprites) this._tilemap.removeChild(sprite);
        this._exploreFurnitureSprites = [];
        if (version < 0) return;
        for (const object of space.objects.values()) {
            const item = itemOf(object);
            if (!item) continue;
            const sprite = new Sprite_ExploreFurniture(object, item);
            sprite.update();
            this._exploreFurnitureSprites.push(sprite);
            this._tilemap.addChild(sprite);
        }
    };

    // --- 碰撞 ---

    const _Game_CharacterBase_isCollidedWithCharacters = Game_CharacterBase.prototype.isCollidedWithCharacters;
    Game_CharacterBase.prototype.isCollidedWithCharacters = function (x, y) {
        if (_Game_CharacterBase_isCollidedWithCharacters.call(this, x, y)) return true;
        // 其他玩家的位置由他們自己的遊戲決定，這裡只擋自己與地圖事件
        if (this !== $gamePlayer && !(this instanceof Game_Event)) return false;
        if (!isSpaceActive() || !objectAtCell(x, y)) return false;
        // 物件剛好放在腳下（或被圍住）時不要把人卡死
        return !objectAtCell(this.x, this.y);
    };

    // --- 地圖輸入 ---

    const isCapturingInput = () => Boolean(panelOpen && tool && isSpaceActive());

    const _Scene_Map_processMapTouch = Scene_Map.prototype.processMapTouch;
    Scene_Map.prototype.processMapTouch = function () {
        if (!isCapturingInput()) {
            _Scene_Map_processMapTouch.call(this);
            return;
        }
        if (TouchInput.isTriggered()) {
            $gameTemp.clearDestination();
            handleMapTap($gameMap.canvasToMapX(TouchInput.x), $gameMap.canvasToMapY(TouchInput.y));
        }
    };

    const _Scene_Map_isMenuCalled = Scene_Map.prototype.isMenuCalled;
    Scene_Map.prototype.isMenuCalled = function () {
        // 佈置時右鍵是「取消選取」，不是開選單
        if (isCapturingInput() && TouchInput.isCancelled()) {
            selectTool(null);
            return false;
        }
        return _Scene_Map_isMenuCalled.call(this);
    };

    // --- 佈置面板（DOM，和地圖編輯器同一種抽屜） ---

    const BUTTON_STYLE = "background:rgba(255,255,255,0.12);border:none;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px";

    function ensurePanel() {
        let shell = document.getElementById("explore-decor-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-decor-shell";
        shell.style.cssText = [
            "position:fixed", "left:14px", "bottom:200px",
            "width:52px", "height:52px",
            "z-index:9997", "display:none",
            "pointer-events:none", "font-family:sans-serif", "user-select:none",
        ].join(";");
        shell.innerHTML = `
<div id="ed-panel" style="position:absolute;left:64px;bottom:0;transform:translateX(-12px);opacity:0;transition:transform 220ms ease, opacity 220ms ease;pointer-events:none;background:linear-gradient(135deg, rgba(22,30,24,0.96), rgba(44,62,46,0.93));color:#fff;border-radius:16px;padding:12px;box-shadow:0 18px 38px rgba(0,0,0,0.42);border:1px solid rgba(255,255,255,0.1);width:300px;max-width:calc(100vw - 96px);box-sizing:border-box">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
    <span id="ed-title" style="font-weight:700;font-size:13px"></span>
    <span id="ed-count" style="font-size:11px;opacity:0.7;white-space:nowrap"></span>
  </div>
  <div style="display:flex;gap:4px;align-items:center;margin-bottom:8px">
    <div id="ed-tabs" style="display:flex;gap:4px;flex:1;min-width:0"></div>
    <button id="ed-remove" style="${BUTTON_STYLE}"></button>
  </div>
  <div id="ed-grid" style="display:grid;grid-template-columns:repeat(5, 1fr);gap:6px;max-height:212px;overflow-y:auto;scrollbar-width:thin"></div>
  <div id="ed-tool" style="font-size:11px;opacity:0.8;margin-top:8px;min-height:15px"></div>
  <label id="ed-member-row" style="display:none;align-items:center;gap:6px;font-size:12px;margin-top:8px;cursor:pointer">
    <input id="ed-member" type="checkbox" style="margin:0">
    <span id="ed-member-label"></span>
  </label>
</div>
<button id="ed-launcher" style="position:absolute;left:0;bottom:0;width:52px;height:52px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:linear-gradient(135deg, rgba(255,255,255,0.2), rgba(120,200,120,0.28));box-shadow:0 14px 28px rgba(0,0,0,0.3);cursor:pointer;pointer-events:auto;display:flex;align-items:center;justify-content:center;padding:0">
  <span style="font-size:22px;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,0.35)">🪑</span>
</button>`;
        document.body.appendChild(shell);

        // 面板上的操作不要穿透到遊戲（避免誤放家具或誤觸移動）
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "contextmenu", "wheel", "click"]) {
            shell.addEventListener(name, (event) => event.stopPropagation());
        }
        // 按鈕不要搶走鍵盤焦點，不然方向鍵會失效
        shell.addEventListener("mousedown", (event) => {
            if (event.target && event.target.tagName !== "INPUT") event.preventDefault();
        });

        document.getElementById("ed-launcher").onclick = () => (panelOpen ? closePanel() : openPanel());
        document.getElementById("ed-remove").onclick = () => {
            selectTool(tool && tool.type === "remove" ? null : { type: "remove" });
        };
        document.getElementById("ed-member").onchange = (event) => {
            emit("decor_settings", { member_decor: Boolean(event.target.checked) });
        };
        return shell;
    }

    function openPanel() {
        if (!canDecorate() || !isSpaceActive()) return;
        const b = bridge();
        if (b && typeof b.closeEditor === "function") b.closeEditor();
        panelOpen = true;
        if (!category && catalog && catalog.categories.length) category = catalog.categories[0].id;
        renderPanel();
        hint(tr("選一件家具，再點地圖擺放；右鍵取消選取"));
    }

    function closePanel() {
        if (!panelOpen && !tool) return;
        panelOpen = false;
        tool = null;
        renderPanel();
    }

    function renderTabs() {
        const row = document.getElementById("ed-tabs");
        row.textContent = "";
        for (const entry of catalog.categories) {
            const button = document.createElement("button");
            button.textContent = tr(entry.name);
            button.style.cssText = `${BUTTON_STYLE};flex:1;background:${entry.id === category ? "rgba(92,169,255,0.5)" : "rgba(255,255,255,0.12)"}`;
            button.onclick = () => {
                category = entry.id;
                renderPanel();
            };
            row.appendChild(button);
        }
    }

    function renderGrid() {
        const grid = document.getElementById("ed-grid");
        grid.textContent = "";
        for (const item of catalog.items.values()) {
            if (item.category !== category) continue;
            const selected = Boolean(tool && tool.type === "place" && tool.itemId === item.id);
            const button = document.createElement("button");
            button.title = tr(item.name);
            button.dataset.item = item.id;
            button.style.cssText = [
                "height:50px", "border-radius:8px", "padding:0", "cursor:pointer",
                "display:flex", "align-items:center", "justify-content:center",
                `border:2px solid ${selected ? "#5cffa9" : "transparent"}`,
                `background:${selected ? "rgba(92,255,169,0.18)" : "rgba(255,255,255,0.1)"}`,
            ].join(";");
            const scale = Math.min(THUMB / (item.w * TILE), THUMB / (item.h * TILE));
            const thumb = document.createElement("div");
            const sheetSize = SHEET_TILES * TILE * scale;
            thumb.style.cssText = [
                `width:${Math.round(item.w * TILE * scale)}px`,
                `height:${Math.round(item.h * TILE * scale)}px`,
                `background-image:url("img/tilesets/${encodeURIComponent(item.sheet)}.png")`,
                "background-repeat:no-repeat",
                `background-size:${sheetSize}px ${sheetSize}px`,
                `background-position:-${item.sx * TILE * scale}px -${item.sy * TILE * scale}px`,
                "image-rendering:pixelated", "pointer-events:none",
            ].join(";");
            button.appendChild(thumb);
            button.onclick = () => selectTool(selected ? null : { type: "place", itemId: item.id });
            grid.appendChild(button);
        }
    }

    function renderPanel() {
        const shell = document.getElementById("explore-decor-shell");
        if (!shell) return;
        const panel = document.getElementById("ed-panel");
        panel.style.transform = panelOpen ? "translateX(0)" : "translateX(-12px)";
        panel.style.opacity = panelOpen ? "1" : "0";
        panel.style.pointerEvents = panelOpen ? "auto" : "none";
        document.getElementById("ed-launcher").title = tr("佈置空間");
        if (!panelOpen) return;

        const decor = space.decor || {};
        document.getElementById("ed-title").textContent = tr("🪑 佈置空間");
        document.getElementById("ed-count").textContent = decor.can_manage
            ? tr("{count} / {limit} 件", { count: space.objects.size, limit: decor.space_limit })
            : tr("你放了 {count} / {limit} 件", { count: myObjectCount(), limit: decor.member_limit });

        const remove = document.getElementById("ed-remove");
        const removing = Boolean(tool && tool.type === "remove");
        remove.textContent = tr("🧹 收回");
        remove.style.background = removing ? "rgba(255,120,92,0.5)" : "rgba(255,255,255,0.12)";

        let status = tr("選一件家具開始擺放");
        if (removing) status = tr("點一下要收回的物件");
        else if (tool && catalog && catalog.items.get(tool.itemId)) {
            status = tr("擺放：{name}（點地圖）", { name: tr(catalog.items.get(tool.itemId).name) });
        }
        document.getElementById("ed-tool").textContent = status;

        const memberRow = document.getElementById("ed-member-row");
        memberRow.style.display = decor.can_manage ? "flex" : "none";
        document.getElementById("ed-member").checked = Boolean(decor.member_decor);
        document.getElementById("ed-member-label").textContent =
            tr("開放成員佈置（每人最多 {count} 件）", { count: decor.member_limit });

        if (!catalog) {
            document.getElementById("ed-tabs").textContent = "";
            document.getElementById("ed-grid").textContent = tr("家具目錄載入中…");
            return;
        }
        renderTabs();
        renderGrid();
    }

    function refresh() {
        const visible = canDecorate() && isSpaceActive();
        if (!visible && !document.getElementById("explore-decor-shell")) return;
        const shell = ensurePanel();
        if (!visible) {
            panelOpen = false;
            tool = null;
        }
        const display = visible ? "block" : "none";
        if (shell.style.display !== display) {
            shell.style.display = display;
            const b = bridge();
            if (b && typeof b.layoutDock === "function") b.layoutDock();
        }
        renderPanel();
    }

    window.ExploreRooms = Object.freeze({
        setSpace,
        clear,
        refresh,
        onPlaced,
        onRemoved,
        onSettings,
        onError,
        closePanel,
        isCapturingInput,
        objectAtCell,
        // 冒煙測試與除錯用：模擬點地圖上的一格
        tapCell: (x, y) => handleMapTap(Number(x), Number(y)),
        snapshot: () => ({
            guildId: space.guildId,
            objects: [...space.objects.values()].map((object) => ({ ...object })),
            decor: space.decor ? { ...space.decor } : null,
            panelOpen,
            tool: tool ? { ...tool } : null,
            catalogLoaded: Boolean(catalog),
        }),
    });
})();
