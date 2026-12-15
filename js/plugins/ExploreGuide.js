//=============================================================================
// ExploreGuide.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 管子世界的導引：左上角的目標、該去找的人頭上的「!」、畫面外的方向箭頭
 * @author Yee Bot
 *
 * @help
 * 劇情地圖（村莊 11、旅館 12、大草原 10、職人的帳篷 15、後室 16）上：
 *
 * - 左上角的小框顯示這一章的目標。目標換了會自動展開幾秒，列出每件事的下一步；
 *   點一下可以展開或收起。
 * - 下一步要找的人或東西頭上有「!」。要找的在別張地圖時，改標往那裡的出口（▼）。
 * - 標記的目標在畫面外時，畫面邊緣有箭頭指向它。
 * - 劇情演出（事件執行中）時標記和箭頭先藏起來；全部破關後就不再顯示。
 *
 * 目標只看遊戲的開關與變數（由任務事件與伺服器同步設定），這裡不改任何進度。
 * 事件編號寫在 TARGETS 與 EXITS；改地圖時要一起改，冒煙測試 guide.mjs 會檢查名字對得上。
 *
 * 測試用：window.ExploreGuide.state() 回傳目前的目標、標記與箭頭。
 * 要排在 ExploreRemix 之後載入（用到 ExploreRemix.grassGrown）。
 */

(() => {
    "use strict";

    const N_ = (source) => source;
    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };

    const MAP_MEADOW = 10;
    const MAP_VILLAGE = 11;
    const MAP_INN = 12;
    const MAP_STUDIO = 15;
    const MAP_BACKROOMS = 16;
    const STORY_MAPS = new Set([MAP_MEADOW, MAP_VILLAGE, MAP_INN, MAP_STUDIO, MAP_BACKROOMS]);

    // 開關與變數（和地圖事件、DiscordExplore 的 QUEST_SWITCH_MAP 一致）
    const SW_INTRO_DONE = 4;
    const SW_RAT = 11, SW_DELIVERY = 12, SW_CABBAGE = 13, SW_BOSS_READY = 14, SW_BOSS = 15;
    const V_RAT = 13, V_DELIVERY = 14, V_CABBAGE = 15, V_CLUES = 16;
    const SW_BAND = 21, SW_TEMPLE = 22, SW_NUMBER = 23, SW_LAUGH = 24, SW_CATS = 25, SW_FINALE_READY = 27;
    const V_MAIN = 18, V_BAND = 19, V_MERIT = 21, V_CATS = 23;
    const MAIN_OPENING = 1, MAIN_MEADOW = 2, MAIN_MET = 3, MAIN_PREMIERE = 4, MAIN_DONE = 5;
    const WOODFISH_GOAL = 108;
    const GRASS_GOAL = 5;

    // 要標記的事件：[地圖, 事件編號]，名字只用來在測試裡對照
    const TARGETS = {
        chief: [MAP_VILLAGE, 19], // 村長(鼠患)
        courier: [MAP_VILLAGE, 20], // 快遞員(送信)
        cabbageFarmer: [MAP_VILLAGE, 21], // 菜農(高麗菜)
        boss: [MAP_VILLAGE, 22], // boss
        ratBarrel: [MAP_VILLAGE, 23], // 木桶(老鼠)
        wang: [MAP_VILLAGE, 24], // 老王
        stall: [MAP_VILLAGE, 25], // 老王的攤子
        board: [MAP_VILLAGE, 29], // C2:board
        littleCourier: [MAP_VILLAGE, 32], // C2:courier
        guitarist: [MAP_VILLAGE, 36], // C2:guitarist
        vocalist: [MAP_VILLAGE, 37], // C2:vocalist
        bassist: [MAP_INN, 9], // C2:bassist
        drummer: [MAP_INN, 12], // C2:drummer
        laughFarmer: [MAP_MEADOW, 8], // C2:farmer
        abbot: [MAP_MEADOW, 21], // C2:monk
        scholar: [MAP_MEADOW, 23], // C2:scholar
        tentDoor: [MAP_MEADOW, 4], // C2:tent_door
        craftsman: [MAP_STUDIO, 2], // C2:craftsman
    };

    // 從這張地圖往別張地圖要走的出口：{ 目的地: 事件編號 }，"*" 是其他所有地圖
    const EXITS = {
        [MAP_INN]: { "*": 5 }, // EV005：旅館門口
        [MAP_VILLAGE]: { [MAP_INN]: 12, [MAP_MEADOW]: 32, [MAP_STUDIO]: 32 }, // EV012 旅館的門、C2:courier 小信差
        [MAP_MEADOW]: { [MAP_STUDIO]: 4, "*": 1 }, // C2:tent_door、C2:exit
        [MAP_STUDIO]: { "*": 1 }, // C2:studio_exit
        [MAP_BACKROOMS]: { "*": 7 }, // C2:exit_door
    };
    // 是人的出口（要跟他說話）畫「!」，其他出口畫「▼」；帳篷的門本身是目標時也畫「▼」
    const TALK_EXITS = new Set([`${MAP_VILLAGE}:32`]);
    const DOORS = new Set([
        ...Object.entries(EXITS).flatMap(([map, exits]) => Object.values(exits).map((id) => `${map}:${id}`)),
        `${TARGETS.tentDoor[0]}:${TARGETS.tentDoor[1]}`,
    ].filter((key) => !TALK_EXITS.has(key)));
    const kindOf = (mapId, id) => (DOORS.has(`${mapId}:${id}`) ? "exit" : "talk");

    const sw = (id) => !!($gameSwitches && $gameSwitches.value(id));
    const v = (id) => ($gameVariables ? Number($gameVariables.value(id)) || 0 : 0);
    const bits = (value) => [1, 2, 4].filter((bit) => (value & bit) !== 0).length;

    function grassGrown() {
        const remix = window.ExploreRemix;
        if (remix && typeof remix.grassGrown === "function") {
            const grown = Number(remix.grassGrown());
            if (Number.isFinite(grown) && $gameMap && $gameMap.mapId() === MAP_MEADOW) return grown;
        }
        return Math.min(GRASS_GOAL, v(24));
    }

    // ---------------------------------------------------------------------
    // 目標
    // ---------------------------------------------------------------------
    // 回傳 { title, steps: [{ text, done }], targets: [[地圖, 事件]] }；沒有目標時是 null

    function step(label, detail, params) {
        return { text: tr("{label}：{detail}", { label: tr(label), detail: tr(detail, params) }), done: false };
    }

    function done(label) {
        return { text: tr(label), done: true };
    }

    function chapter1() {
        if (sw(SW_BOSS_READY)) {
            return {
                title: tr("第一章：大魔王出現了！"),
                steps: [{ text: tr("打倒廣場上的大魔王"), done: false }],
                targets: [TARGETS.boss],
            };
        }
        const steps = [];
        const targets = [];

        const rat = N_("村長家的老鼠");
        if (sw(SW_RAT)) steps.push(done(rat));
        else if (v(V_RAT) === 0) {
            steps.push(step(rat, N_("問問村長")));
            targets.push(TARGETS.chief);
        } else if (v(V_RAT) === 1) {
            steps.push(step(rat, N_("去北邊大房子門口的木桶")));
            targets.push(TARGETS.ratBarrel);
        } else {
            steps.push(step(rat, N_("回去告訴村長")));
            targets.push(TARGETS.chief);
        }

        const letter = N_("十步快遞");
        if (sw(SW_DELIVERY)) steps.push(done(letter));
        else if (v(V_DELIVERY) === 0) {
            steps.push(step(letter, N_("問問快遞員")));
            targets.push(TARGETS.courier);
        } else if (v(V_DELIVERY) === 1) {
            steps.push(step(letter, N_("把信交給老王")));
            targets.push(TARGETS.stall, TARGETS.wang);
        } else {
            steps.push(step(letter, N_("回去找快遞員")));
            targets.push(TARGETS.courier);
        }

        const cabbage = N_("消失的高麗菜");
        const clues = bits(v(V_CLUES));
        if (sw(SW_CABBAGE)) steps.push(done(cabbage));
        else if (v(V_CABBAGE) === 0) {
            steps.push(step(cabbage, N_("問問菜農")));
            targets.push(TARGETS.cabbageFarmer);
        } else if (clues < 3) {
            // 找線索是這個任務的重點，不標位置
            steps.push(step(cabbage, N_("找線索（{count}／3）"), { count: clues }));
        } else {
            steps.push(step(cabbage, N_("告訴菜農兇手是誰")));
            targets.push(TARGETS.cabbageFarmer);
        }

        const count = [SW_RAT, SW_DELIVERY, SW_CABBAGE].filter(sw).length;
        return { title: tr("第一章：幫村民解決麻煩（{count}／3）", { count }), steps, targets };
    }

    function materials() {
        const steps = [];
        const targets = [];

        const band = N_("旅館的樂團");
        const bandState = v(V_BAND);
        if (sw(SW_BAND)) steps.push(done(band));
        else if (bandState === 0) {
            steps.push(step(band, N_("問問旅館裡的貝斯手")));
            targets.push(TARGETS.bassist);
        } else if (bandState === 1) {
            steps.push(step(band, N_("找回主唱（旅館門口）")));
            targets.push(TARGETS.vocalist);
        } else if (bandState === 2) {
            steps.push(step(band, N_("找回鼓手（旅館吧台）")));
            targets.push(TARGETS.drummer);
        } else if (bandState === 3) {
            steps.push(step(band, N_("找回吉他手（河邊）")));
            targets.push(TARGETS.guitarist);
        } else {
            steps.push(step(band, N_("回旅館找貝斯手")));
            targets.push(TARGETS.bassist);
        }

        const laugh = N_("草原的笑聲");
        const grown = grassGrown();
        if (sw(SW_LAUGH)) steps.push(done(laugh));
        else if (grown >= GRASS_GOAL) {
            steps.push(step(laugh, N_("回去找笑農")));
            targets.push(TARGETS.laughFarmer);
        } else if (grown > 0) {
            steps.push(step(laugh, N_("讓枯草長回來（{count}／5）"), { count: grown }));
            targets.push(TARGETS.laughFarmer);
        } else {
            steps.push(step(laugh, N_("問問大草原的笑農")));
            targets.push(TARGETS.laughFarmer);
        }

        const temple = N_("寺裡的木魚");
        const merit = v(V_MERIT);
        if (sw(SW_TEMPLE)) steps.push(done(temple));
        else if (merit >= WOODFISH_GOAL) {
            steps.push(step(temple, N_("回去找住持")));
            targets.push(TARGETS.abbot);
        } else if (merit > 0) {
            steps.push(step(temple, N_("功德 {count}／108"), { count: merit }));
            targets.push(TARGETS.abbot);
        } else {
            steps.push(step(temple, N_("問問大草原的住持")));
            targets.push(TARGETS.abbot);
        }

        const proof = N_("碑前的證明");
        if (sw(SW_NUMBER)) steps.push(done(proof));
        else {
            steps.push(step(proof, N_("問問石碑前的論證者")));
            targets.push(TARGETS.scholar);
        }

        // 哈基米要自己找，不標位置
        const cats = N_("到處亂跑的哈基米");
        if (sw(SW_CATS)) steps.push(done(cats));
        else steps.push(step(cats, N_("找到三隻貓（{count}／3）"), { count: bits(v(V_CATS)) }));

        const count = [SW_BAND, SW_TEMPLE, SW_NUMBER, SW_LAUGH, SW_CATS].filter(sw).length;
        return { title: tr("第二章：收集首映的素材（{count}／5）", { count }), steps, targets };
    }

    function chapter2() {
        const main = v(V_MAIN);
        if (main >= MAIN_DONE) return null;
        if (main === MAIN_PREMIERE) {
            return {
                title: tr("第二章：首映會要開始了"),
                steps: [{ text: tr("到大草原參加首映會"), done: false }],
                targets: [TARGETS.tentDoor],
            };
        }
        if (main === MAIN_MET) {
            if (sw(SW_FINALE_READY)) {
                return {
                    title: tr("第二章：素材湊齊了！"),
                    steps: [{ text: tr("回帳篷找職人"), done: false }],
                    targets: [TARGETS.craftsman, TARGETS.tentDoor],
                };
            }
            return materials();
        }
        if (main === MAIN_MEADOW) {
            return {
                title: tr("第二章：去大草原上職人的帳篷"),
                steps: [{ text: tr("找到大草原上的帳篷"), done: false }],
                targets: [TARGETS.craftsman, TARGETS.tentDoor],
            };
        }
        if (main === MAIN_OPENING) {
            return {
                title: tr("第二章：看看廣場的公告欄"),
                steps: [
                    { text: tr("看看廣場的公告欄"), done: false },
                    { text: tr("請小信差帶你去大草原"), done: false },
                ],
                targets: [TARGETS.board, TARGETS.littleCourier],
            };
        }
        // 第一章剛破關，第二章的開場在村莊裡
        return {
            title: tr("第二章：村子裡好像有新消息"),
            steps: [{ text: tr("回村子看看"), done: false }],
            targets: [TARGETS.board],
        };
    }

    function objective() {
        if (!$gameSwitches || !$gameVariables || !sw(SW_INTRO_DONE)) return null;
        return sw(SW_BOSS) ? chapter2() : chapter1();
    }

    // 這張地圖上要標記的事件：目標在這張地圖就標目標，都不在就標往目標地圖的出口
    function marksFor(goal, mapId) {
        if (!goal) return [];
        const here = goal.targets.filter(([map]) => map === mapId).map(([, id]) => ({ id, kind: kindOf(mapId, id) }));
        if (here.length > 0) return here;
        const exits = EXITS[mapId] || {};
        const seen = new Set();
        const marks = [];
        for (const [map] of goal.targets) {
            const id = exits[map] != null ? exits[map] : exits["*"];
            if (id == null || seen.has(id)) continue;
            seen.add(id);
            marks.push({ id, kind: kindOf(mapId, id) });
        }
        return marks;
    }

    function markable(event) {
        // 沒有符合條件的頁面（還沒出場）就不標；木桶這類沒有圖的事件照樣標在那一格
        return !!event && !event._erased && event._pageIndex >= 0;
    }

    // ---------------------------------------------------------------------
    // 標記與箭頭（畫在地圖上）
    // ---------------------------------------------------------------------

    const YELLOW = "#ffd84a";

    function makeMarkBitmap(kind) {
        const bitmap = new Bitmap(30, 34);
        const ctx = bitmap.context;
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(15, 31, 7, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = YELLOW;
        ctx.strokeStyle = "#5a4100";
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (kind === "exit") {
            ctx.moveTo(4, 6);
            ctx.lineTo(26, 6);
            ctx.lineTo(15, 25);
            ctx.closePath();
        } else {
            ctx.arc(15, 13, 11, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
        if (kind !== "exit") {
            ctx.fillStyle = "#3a2a00";
            ctx.font = "bold 17px sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("!", 15, 14);
        }
        ctx.restore();
        bitmap.baseTexture.update();
        return bitmap;
    }

    function makeArrowBitmap() {
        const bitmap = new Bitmap(28, 28);
        const ctx = bitmap.context;
        ctx.save();
        ctx.fillStyle = "rgba(12,18,30,0.7)";
        ctx.beginPath();
        ctx.arc(14, 14, 13, 0, Math.PI * 2);
        ctx.fill();
        // 指向右邊，用 rotation 轉到目標的方向
        ctx.fillStyle = YELLOW;
        ctx.beginPath();
        ctx.moveTo(22, 14);
        ctx.lineTo(9, 6);
        ctx.lineTo(12, 14);
        ctx.lineTo(9, 22);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        bitmap.baseTexture.update();
        return bitmap;
    }

    let markBitmaps = null;

    function bitmaps() {
        if (!markBitmaps) markBitmaps = { talk: makeMarkBitmap("talk"), exit: makeMarkBitmap("exit"), arrow: makeArrowBitmap() };
        return markBitmaps;
    }

    class Sprite_GuideLayer extends Sprite {
        constructor() {
            super();
            this._marks = [];
            this._arrows = [];
        }

        sprite(list, index, bitmap) {
            if (!list[index]) {
                const sprite = new Sprite(bitmap);
                sprite.anchor.set(0.5, 1);
                list[index] = sprite;
                this.addChild(sprite);
            }
            const sprite = list[index];
            sprite.bitmap = bitmap;
            sprite.visible = true;
            return sprite;
        }

        refresh(marks, show) {
            const b = bitmaps();
            const tile = $gameMap.tileWidth();
            const width = Graphics.width;
            const height = Graphics.height;
            const bob = Math.round(Math.sin(Graphics.frameCount / 12) * 3);
            const margin = 22;
            let markCount = 0;
            let arrowCount = 0;
            const result = [];
            if (show) {
                for (const mark of marks) {
                    const event = $gameMap.event(mark.id);
                    if (!markable(event)) continue;
                    const x = event.screenX();
                    const y = event.screenY();
                    const onScreen = x > -tile / 2 && x < width + tile / 2 && y > 0 && y < height + tile;
                    result.push({ id: mark.id, kind: mark.kind, onScreen });
                    if (onScreen) {
                        const sprite = this.sprite(this._marks, markCount++, b[mark.kind]);
                        const lift = mark.kind === "exit" ? tile * 0.55 : tile + 4;
                        sprite.x = x;
                        // 站在畫面最上面的人，標記壓在頭上，不要跑出畫面
                        sprite.y = Math.max(sprite.height + 2, y - lift + bob);
                    } else {
                        const cx = width / 2;
                        const cy = height / 2;
                        const dx = x - cx;
                        const dy = y - tile / 2 - cy;
                        const scale = Math.min(
                            (cx - margin) / Math.max(1, Math.abs(dx)),
                            (cy - margin) / Math.max(1, Math.abs(dy)),
                        );
                        const sprite = this.sprite(this._arrows, arrowCount++, b.arrow);
                        sprite.anchor.set(0.5, 0.5);
                        sprite.x = cx + dx * scale;
                        sprite.y = cy + dy * scale;
                        sprite.rotation = Math.atan2(dy, dx);
                    }
                }
            }
            for (let i = markCount; i < this._marks.length; i++) this._marks[i].visible = false;
            for (let i = arrowCount; i < this._arrows.length; i++) this._arrows[i].visible = false;
            return result;
        }
    }

    // ---------------------------------------------------------------------
    // 左上角的目標（DOM）
    // ---------------------------------------------------------------------

    const AUTO_COLLAPSE_MS = 8000;
    let panel = null;
    let panelKey = "";
    let progressKey = "";
    let expanded = false;
    let collapseTimer = null;

    function stopEvent(event) {
        event.stopPropagation();
    }

    function ensurePanel() {
        if (panel) return panel;
        const root = document.createElement("div");
        root.id = "explore-guide";
        root.style.cssText = [
            "position:fixed", "left:calc(10px + var(--explore-sail, 0px))", "top:calc(10px + var(--explore-sait, 0px))",
            "z-index:50", "max-width:min(340px, 62vw)", "display:none", "pointer-events:auto", "cursor:pointer",
            "background:rgba(12,18,30,0.8)", "border:1px solid rgba(255,216,74,0.35)", "border-radius:12px",
            "padding:6px 10px", "color:#fff", "font-family:sans-serif", "box-shadow:0 6px 16px rgba(0,0,0,0.3)",
            "user-select:none", "-webkit-user-select:none",
        ].join(";");
        const title = document.createElement("div");
        title.className = "explore-guide-title";
        title.style.cssText = "font-size:13px;font-weight:700;line-height:1.35;color:#ffe9a6";
        const list = document.createElement("div");
        list.className = "explore-guide-steps";
        list.style.cssText = "font-size:12px;line-height:1.45;margin-top:3px;display:none";
        root.append(title, list);
        root.addEventListener("click", (event) => {
            event.stopPropagation();
            setExpanded(!expanded, false);
        });
        // 點這裡不要讓角色走過去
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "pointerdown", "pointerup", "wheel"]) {
            root.addEventListener(name, stopEvent);
        }
        document.body.appendChild(root);
        panel = root;
        return panel;
    }

    function setExpanded(value, auto) {
        expanded = value;
        if (collapseTimer) {
            clearTimeout(collapseTimer);
            collapseTimer = null;
        }
        if (value && auto) collapseTimer = setTimeout(() => setExpanded(false, false), AUTO_COLLAPSE_MS);
        if (panel) panel.querySelector(".explore-guide-steps").style.display = value ? "block" : "none";
    }

    function renderPanel(goal) {
        const root = ensurePanel();
        const key = JSON.stringify([goal.title, goal.steps]);
        if (key === panelKey) return;
        panelKey = key;
        root.querySelector(".explore-guide-title").textContent = goal.title;
        const list = root.querySelector(".explore-guide-steps");
        list.textContent = "";
        for (const item of goal.steps) {
            const line = document.createElement("div");
            line.textContent = `${item.done ? "✓" : "・"} ${item.text}`;
            if (item.done) line.style.opacity = "0.5";
            list.appendChild(line);
        }
        // 換了目標或往下一步時展開一下；功德、草這類數字往上加不算
        const progress = JSON.stringify([goal.title, goal.steps.map((item) => (item.done ? "" : item.text.replace(/\d+/g, "#")))]);
        if (progress !== progressKey) {
            progressKey = progress;
            setExpanded(true, true);
        }
    }

    function setPanelVisible(visible) {
        if (!visible && !panel) return;
        ensurePanel().style.display = visible ? "block" : "none";
    }

    // ---------------------------------------------------------------------
    // 接上地圖畫面
    // ---------------------------------------------------------------------

    let lastState = { mapId: 0, goal: null, marks: [], arrows: 0, panelVisible: false };

    // 進地圖時左上角會先顯示地圖名稱，等它淡出再出來
    function mapNameShowing(scene) {
        const nameWindow = scene._mapNameWindow;
        return !!nameWindow && !!$gameMap.displayName() && nameWindow.isOpen() && nameWindow.contentsOpacity > 0;
    }

    function update(scene) {
        const mapId = $gameMap ? $gameMap.mapId() : 0;
        const story = STORY_MAPS.has(mapId);
        const goal = story ? objective() : null;
        const busy = $gameMap.isEventRunning() || $gameMessage.isBusy() || $gamePlayer.isTransferring();
        const showMarks = !!goal && !busy;
        const layer = scene._guideLayer;
        const marks = layer ? layer.refresh(marksFor(goal, mapId), showMarks) : [];
        const pip = document.body.classList.contains("explore-pip");
        const panelVisible = !!goal && !pip && !mapNameShowing(scene) && scene.isActive();
        if (goal) renderPanel(goal);
        setPanelVisible(panelVisible);
        lastState = {
            mapId,
            goal,
            marks,
            arrows: marks.filter((mark) => !mark.onScreen).length,
            panelVisible,
        };
    }

    const _Scene_Map_createSpriteset = Scene_Map.prototype.createSpriteset;
    Scene_Map.prototype.createSpriteset = function() {
        _Scene_Map_createSpriteset.call(this);
        this._guideLayer = new Sprite_GuideLayer();
        this._spriteset.addChild(this._guideLayer);
    };

    const _Scene_Map_update = Scene_Map.prototype.update;
    Scene_Map.prototype.update = function() {
        _Scene_Map_update.call(this);
        try {
            update(this);
        } catch (error) {
            // 導引壞掉不能讓遊戲停下來
            console.warn("[ExploreGuide]", error);
        }
    };

    const _Scene_Map_terminate = Scene_Map.prototype.terminate;
    Scene_Map.prototype.terminate = function() {
        _Scene_Map_terminate.call(this);
        setPanelVisible(false);
    };

    window.ExploreGuide = Object.freeze({
        state: () => ({
            mapId: lastState.mapId,
            title: lastState.goal ? lastState.goal.title : null,
            steps: lastState.goal ? lastState.goal.steps.map((item) => ({ ...item })) : [],
            marks: lastState.marks.map((mark) => ({ ...mark })),
            arrows: lastState.arrows,
            panelVisible: lastState.panelVisible,
            expanded,
        }),
        targets: () => JSON.parse(JSON.stringify({ targets: TARGETS, exits: EXITS })),
        toggle: () => setExpanded(!expanded, false),
    });
})();
