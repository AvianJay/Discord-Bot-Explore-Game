//=============================================================================
// ExploreRemix.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 管子世界第二章「原曲不使用」：素材、台詞卡、彈幕、功德與大草原的小機關
 * @author Yee Bot
 *
 * @help
 * 第二章的劇情寫在地圖事件裡（村莊 11、旅館 12、大草原 10、職人的帳篷 15、後室 16），
 * 這裡放事件做不到、或做起來很囉嗦的部分。事件用腳本呼叫 window.ExploreRemix。
 *
 * - 素材與首映：五個素材各有對應的音效檔。首映會把四段旋律依玩家選的素材播出來，
 *   旋律是這裡寫的原創曲（不是任何既有的歌）。播放期間有彈幕飛過畫面。
 *     this.wait(ExploreRemix.premiere())   播放首映，回傳要等幾格
 *     ExploreRemix.setSlot(段落, "素材")     段落 0～3，素材 band／temple／number／laugh／cats
 *     this.wait(ExploreRemix.play("那首歌")) 播一段固定的旋律（見 PHRASES）
 * - 台詞卡：劇情裡說過的經典台詞可以收集，聊天室的 🎴 打開卡冊，點一張就用它回覆聊天。
 *     ExploreRemix.card("why_that_song")    拿到一張卡（已經有就什麼都不做）
 * - 浮字：ExploreRemix.float("功德 +1", 事件 id)，0 是玩家自己。
 * - 電子木魚：ExploreRemix.tapWoodfish(事件 id)。間隔太短算「心不靜」，功德 -1。
 *   敲滿 108 下之前木魚只會發出貓叫（聲音被借走了）。功德存在變數 21。
 * - 按 F 致敬：ExploreRemix.payRespects() 送到伺服器（每人算一次），提示列顯示總人數。
 *   面向墓碑時直接按鍵盤的 F 也可以。
 * - 卡進牆裡：ExploreRemix.bump(事件 id, 次數) 撞同一面牆夠多次時回傳 true（事件接著傳送到後室）。
 * - Konami code：在村莊廣場的雕像附近依序按 ↑↑↓↓←→←→、取消、確定，會啟動名字是「C2:konami」的事件。
 * - 大草原的草：聊天訊息裡有笑（w、草、笑、哈哈、XD、lol……），說話的人在大草原時，
 *   名字是「C2:grass」的事件（枯草）會一叢一叢變綠。自己的笑聲記在變數 24，
 *   別人的只在這次畫面上長出來。
 *
 * DiscordExplore.js 透過 window.ExploreRemix.onChat 把聊天訊息交給這裡；
 * 要排在 DiscordExplore 之後載入（用到 DiscordExploreBridge 的 request、hint、sendChat）。
 */

(() => {
    "use strict";

    const N_ = (source) => source;
    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };
    const bridge = () => window.DiscordExploreBridge || null;

    const MAP_MEADOW = 10;
    const MAP_VILLAGE = 11;

    // 變數（伺服器白名單 EXPLORE_SAVE_ALLOWED_VARIABLE_IDS、DiscordExplore 的 SAVABLE_VARIABLE_IDS 要列同樣的編號）
    const V_CARDS = 20; // 台詞卡（位元）
    const V_MERIT = 21; // 功德
    const V_LAUGH = 24; // 自己笑出來的草
    const V_REMIX = 27; // 首映時選的四段素材（每段一個 0～4 的數字，5 進位）
    const SW_TEMPLE = 22; // 任務 ch2_temple 完成（DiscordExplore 的 QUEST_SWITCH_MAP）

    const WOODFISH_GOAL = 108;
    const WOODFISH_CALM_MS = 300; // 比這更快就算心不靜
    const BUMP_GAP_FRAMES = 12; // 按住方向鍵時每格都會撞一次，隔這麼久才算新的一下
    const KONAMI = ["up", "up", "down", "down", "left", "right", "left", "right", "cancel", "ok"];
    const KONAMI_EVENT = "C2:konami";
    const KONAMI_STATUE = { x: 13, y: 23, reach: 4 };
    const GRASS_EVENT = "C2:grass";
    const TOMBSTONE_EVENT = "C2:tomb";
    const GRASS_TILE = 128 + 3 * 8 + 1; // Outside_B (9,3) 綠色的草叢
    // w、ｗ、草、笑、哈哈、ㄏㄏ（寫成跳脫字元，字串表工具才不會把它當成要翻譯的文字）
    const LAUGH = /(?:[w\uff57]{2,}|\u8349|\u7b11|\u54c8\u54c8|\u310f\u310f|xd|lol|lmao|haha|kek|ww)/i;

    // --- 台詞卡 ---
    // 位元的位置一旦發出去就不能改（存在玩家的進度裡）。text 是卡面上的台詞，from 是出處。
    const CARDS = [
        { id: "forever", text: N_("……一輩子，好嗎？"), from: N_("迷路中！！！！！的主唱，旅館門口") },
        { id: "why_that_song", text: N_("為什麼要演奏那首歌！"), from: N_("迷路中！！！！！的貝斯手，旅館") },
        { id: "so_what", text: N_("是又怎樣。"), from: N_("迷路中！！！！！的吉他手，河邊") },
        { id: "huh", text: N_("蛤？"), from: N_("迷路中！！！！！的鼓手，旅館吧台") },
        { id: "uncle_hen_card", text: N_("團名叫「阿北母雞卡」。"), from: N_("阿北，旅館外面") },
        { id: "no_source", text: N_("數字不問出處。"), from: N_("數字論證者，大草原") },
        { id: "merit", text: N_("功德 +1"), from: N_("電子木魚，大草原的寺") },
        { id: "grass", text: N_("草。"), from: N_("笑農，大草原") },
        { id: "hachimi", text: N_("哈基米哈基米"), from: N_("三隻哈基米") },
        { id: "nobody_inside", text: N_("裡面沒有人喔！"), from: N_("熊熊，村莊廣場") },
        { id: "f", text: N_("F"), from: N_("大草原的墓碑") },
        { id: "konami", text: N_("↑↑↓↓←→←→BA"), from: N_("村莊廣場的雕像") },
        { id: "gah", text: N_("ガッ"), from: N_("旅館角落的工程師") },
        { id: "qin", text: N_("朕乃秦始皇，打錢。"), from: N_("自稱秦始皇的人，村莊河邊") },
        { id: "ka", text: N_("卡。"), from: N_("公告欄前的村民") },
        { id: "everyone", text: N_("@everyone"), from: N_("村莊廣場的全員通知鈴") },
        { id: "noclip", text: N_("我卡進牆裡了。"), from: N_("後室") },
        { id: "sisyphus", text: N_("今天也推上去了。"), from: N_("推石頭的人，大草原") },
        { id: "blue_mushroom", text: N_("藍瘦，香菇。"), from: N_("大草原的藍色香菇") },
        { id: "honk", text: N_("叭——"), from: N_("業績很差的卡車，大草原") },
        { id: "flag", text: N_("等首映會辦完，我就要回老家結婚了。"), from: N_("一直立 flag 的大叔，大草原") },
        { id: "cries_its_name", text: N_("其鳴自叫。"), from: N_("《管子村山海經》，大草原的石碑") },
        { id: "no_original", text: N_("原曲不使用。"), from: N_("職人，首映會") },
        { id: "clang", text: N_("鏘——"), from: N_("首映會的最後一行") },
        { id: "lorem", text: N_("Lorem ipsum dolor sit amet."), from: N_("還沒寫台詞的 NPC，後室") },
        { id: "still_in_dev", text: N_("這個酷酷的東西還在開發階段。"), from: N_("第一版的 NPC，後室") },
        { id: "student24", text: N_("二十四歲，是學生。"), from: N_("先輩，大草原") },
        { id: "yarimasune", text: N_("壓力馬斯內！"), from: N_("先輩，大草原") },
        { id: "black_tea", text: N_("請喝紅茶。"), from: N_("先輩的茶壺，大草原") },
        { id: "stinky", text: N_("這麼臭的東西還有存在的必要嗎？"), from: N_("大草原的紅茶壺") },
        { id: "ahhh", text: N_("哼、哼、哼……啊啊啊啊啊——！！"), from: N_("先輩的吶喊，大草原") },
    ];
    const CARD_BITS = new Map(CARDS.map((card, index) => [card.id, index]));

    // --- 素材 ---
    // 每個素材是一個音效檔；melodic 的會照旋律變音高，其他的照節奏敲。
    const SAMPLES = {
        band: { se: "BandGuitar", base: 100, melodic: true, label: N_("迷路中！！！！！的演出") },
        temple: { se: "Woodfish", base: 100, melodic: false, label: N_("木魚的「叩」") },
        number: { se: "SenpaiAh", base: 100, melodic: true, label: N_("先輩的「證畢！」") },
        laugh: { se: "MemeLaughShort", base: 100, melodic: false, label: N_("大草原的笑聲") },
        cats: { se: "HachimiMeow", base: 100, melodic: true, label: N_("哈基米的合唱") },
    };
    const SAMPLE_KEYS = ["band", "temple", "number", "laugh", "cats"];
    const STEP_FRAMES = 12; // 一個八分音符（150 BPM）
    // 首映的四段：前奏、主歌、高潮、尾聲。數字是相對素材原本音高的半音，null 是休止。
    const SECTIONS = [
        { name: N_("前奏"), notes: [0, null, 4, null, 7, null, 4, 2] },
        { name: N_("主歌"), notes: [0, 2, 4, 7, 9, 7, 4, null] },
        { name: N_("高潮"), notes: [7, 9, 12, null, 12, 9, 7, 9] },
        { name: N_("尾聲"), notes: [4, 2, 0, null, -5, null, 0, null] },
    ];
    // 劇情裡固定的幾段旋律／音效
    const PHRASES = {
        // 迷路中！！！！！的新歌
        new_song: { se: "BandGuitar", base: 100, step: 10, notes: [0, 4, 7, 12, 7, 4, 7, null, 9, 7, 4, 7, 12, null, null, null] },
        // 那首歌：一聽就知道是那首（春日影吉他前奏）
        that_song: { clip: "HaruhikageIntro", pitch: 100, volume: 85, frames: 300 },
        // 三隻哈基米（Do-Mi-Sol 合唱＋はちみー）
        cat_choir: { se: "HachimiMeow", base: 100, step: 14, notes: [0, 4, 7, null, [0, 4, 7], null, null], tailClip: "Hachimi", tailVolume: 85, tailFrames: 120 },
        // 二十四歲先輩的吶喊（野獸先輩叫聲）
        senpai: { clip: "SenpaiScream", pitch: 100, volume: 90, frames: 270 },
    };

    const state = {
        slots: [0, 1, 2, 3],
        lastTapAt: -Infinity,
        justRestored: false,
        respects: null, // 最近一次伺服器回的人數
        bumps: { eventId: 0, count: 0, frame: -Infinity },
        konami: [],
        konamiArmed: false,
        grownThisVisit: 0, // 別人的笑聲在這次畫面上長出來的
        floats: 0,
        danmakuShown: 0,
        lastPremiere: null,
        cardsSent: 0,
    };

    // ---------------------------------------------------------------------
    // 小工具
    // ---------------------------------------------------------------------

    function varValue(id) {
        return $gameVariables ? Number($gameVariables.value(id)) || 0 : 0;
    }

    function setVar(id, value) {
        if ($gameVariables) $gameVariables.setValue(id, value);
    }

    function hint(message, duration = 4000) {
        const b = bridge();
        if (b && typeof b.hint === "function") b.hint(message, duration);
    }

    function playSe(name, pitch = 100, volume = 90) {
        AudioManager.playSe({ name, volume, pitch: Math.round(Math.max(50, Math.min(200, pitch))), pan: 0 });
    }

    function semitone(base, offset) {
        return base * Math.pow(2, offset / 12);
    }

    function mapScene() {
        const scene = SceneManager._scene;
        return scene instanceof Scene_Map ? scene : null;
    }

    function eventsNamed(name) {
        if (!$gameMap) return [];
        return $gameMap.events().filter((event) => event && event.event().name === name);
    }

    function characterOf(target) {
        if (!$gameMap) return null;
        if (!target) return $gamePlayer;
        return $gameMap.event(Number(target)) || null;
    }

    // ---------------------------------------------------------------------
    // 排程：照畫面格數播音效、放彈幕（跟著遊戲暫停）
    // ---------------------------------------------------------------------

    const queue = []; // { at: Graphics.frameCount, run }

    function schedule(delayFrames, run) {
        queue.push({ at: Graphics.frameCount + Math.max(0, Math.round(delayFrames)), run });
    }

    function runQueue() {
        if (!queue.length) return;
        const now = Graphics.frameCount;
        for (let i = queue.length - 1; i >= 0; i--) {
            if (queue[i].at <= now) {
                const item = queue.splice(i, 1)[0];
                try {
                    item.run();
                } catch (error) {
                    console.error("[ExploreRemix] scheduled task failed", error);
                }
            }
        }
    }

    /** 排一段旋律，回傳總長度（格） */
    function scheduleNotes(sample, notes, step, startAt = 0) {
        notes.forEach((note, index) => {
            if (note == null) return;
            const chord = Array.isArray(note) ? note : [note];
            schedule(startAt + index * step, () => {
                for (const offset of chord) {
                    if (sample.melodic === false) {
                        // 打擊：拍子上的音稍微高一點，聽得出節奏
                        playSe(sample.se, sample.base * (index % 2 === 0 ? 1.06 : 1));
                    } else {
                        playSe(sample.se, semitone(sample.base, offset));
                    }
                }
            });
        });
        return notes.length * step;
    }

    /** 浮字、彈幕用完時拿下來，圖是自己畫的，一起釋放 */
    function retire(sprite) {
        if (sprite.parent) sprite.parent.removeChild(sprite);
        if (sprite.bitmap) {
            sprite.bitmap.destroy();
            sprite.bitmap = null;
        }
    }

    // ---------------------------------------------------------------------
    // 浮字
    // ---------------------------------------------------------------------

    class Sprite_RemixFloat extends Sprite {
        constructor(character, text, color) {
            super(new Bitmap(220, 34));
            this._character = character;
            this._age = 0;
            this.anchor.x = 0.5;
            this.anchor.y = 1;
            this.bitmap.fontSize = 18;
            this.bitmap.textColor = color || "#ffe680";
            this.bitmap.outlineColor = "rgba(0,0,0,0.85)";
            this.bitmap.outlineWidth = 4;
            this.bitmap.drawText(text, 0, 0, 220, 34, "center");
            this.updatePosition();
        }

        updatePosition() {
            const c = this._character;
            if (!c) return;
            this.x = c.screenX();
            this.y = c.screenY() - 52 - this._age * 0.6;
        }

        update() {
            super.update();
            this._age++;
            this.updatePosition();
            this.opacity = this._age < 50 ? 255 : Math.max(0, 255 - (this._age - 50) * 12);
            if (this._age > 72) retire(this);
        }
    }

    function float(text, target = 0, color = null) {
        const scene = mapScene();
        const character = characterOf(target);
        if (!scene || !scene._spriteset || !character) return;
        scene._spriteset.addChild(new Sprite_RemixFloat(character, tr(text), color));
        state.floats++;
    }

    // ---------------------------------------------------------------------
    // 彈幕
    // ---------------------------------------------------------------------

    const DANMAKU_LANES = 8;
    const DANMAKU_FRAMES = 330; // 從右邊飛到左邊要多久

    class Sprite_Danmaku extends Sprite {
        constructor(text, lane, options) {
            const size = options.big ? 34 : 24;
            const probe = new Bitmap(1, 1);
            probe.fontSize = size;
            const width = Math.ceil(probe.measureTextWidth(text)) + 16;
            probe.destroy();
            super(new Bitmap(width, size + 14));
            this.bitmap.fontSize = size;
            this.bitmap.textColor = options.color || "#ffffff";
            this.bitmap.outlineColor = "rgba(0,0,0,0.75)";
            this.bitmap.outlineWidth = 4;
            this.bitmap.drawText(text, 0, 0, width, size + 14, "left");
            this._width = width;
            this.x = Graphics.width + 10;
            this.y = options.big ? Math.round(Graphics.height * 0.35) : 18 + lane * Math.round((Graphics.height * 0.62) / DANMAKU_LANES);
            this._speed = (Graphics.width + width + 20) / (options.big ? DANMAKU_FRAMES * 1.2 : DANMAKU_FRAMES);
        }

        update() {
            super.update();
            this.x -= this._speed;
            if (this.x < -this._width - 10) retire(this);
        }
    }

    let laneCursor = 0;

    function shootDanmaku(text, options = {}) {
        const scene = mapScene();
        if (!scene || !scene._spriteset) return;
        const lane = options.big ? 0 : (laneCursor = (laneCursor + 3) % DANMAKU_LANES);
        scene._spriteset.addChild(new Sprite_Danmaku(tr(text), lane, options));
        state.danmakuShown++;
    }

    /** items: [{ at: 格, text, color?, big? }] */
    function danmaku(items) {
        for (const item of items) schedule(item.at || 0, () => shootDanmaku(item.text, item));
    }

    // 首映時大家會刷的話；依素材加上對應的
    const CROWD = [
        N_("8888888888"), N_("原曲不使用？？？"), N_("來了來了"), N_("這是什麼混沌神作"), N_("真的有問過本人嗎（笑）"),
        N_("職人夠狠"), N_("全明星！！"), N_("草"), N_("我竟然全程聽完了"), N_("音壓好猛"),
    ];
    const SAMPLE_CROWD = {
        band: [N_("樂團還在嗎"), N_("一輩子！"), N_("不是那首歌吧……")],
        temple: [N_("功德 +1"), N_("功德 +1"), N_("木魚當大鼓 太神了")],
        number: [N_("壓力馬斯內！"), N_("哼哼啊啊啊啊啊"), N_("1145141919810"), N_("這麼臭的音軌還有存在的必要嗎"), N_("好時代，來臨罷")],
        laugh: [N_("www"), N_("wwwwwwww"), N_("大草原不可避")],
        cats: [N_("哈基米哈基米"), N_("喵喵喵喵"), N_("貓也有版權嗎")],
    };

    // ---------------------------------------------------------------------
    // 首映
    // ---------------------------------------------------------------------

    function decodeSlots(value) {
        const slots = [];
        let rest = Math.max(0, Math.floor(value));
        for (let i = 0; i < SECTIONS.length; i++) {
            slots.push(rest % SAMPLE_KEYS.length);
            rest = Math.floor(rest / SAMPLE_KEYS.length);
        }
        return slots;
    }

    function encodeSlots(slots) {
        return slots.reduceRight((acc, slot) => acc * SAMPLE_KEYS.length + slot, 0);
    }

    function setSlot(section, sampleKey) {
        const index = SAMPLE_KEYS.indexOf(String(sampleKey));
        if (index < 0 || section < 0 || section >= SECTIONS.length) return;
        state.slots[section] = index;
        setVar(V_REMIX, encodeSlots(state.slots));
    }

    /** 播首映（或重播上次剪的），回傳事件要等幾格 */
    function premiere(options = {}) {
        const slots = options.replay ? decodeSlots(varValue(V_REMIX)) : state.slots.slice();
        const sectionFrames = SECTIONS[0].notes.length * STEP_FRAMES;
        const lead = 40;
        let at = lead;
        const comments = [];
        slots.forEach((slotIndex, section) => {
            const key = SAMPLE_KEYS[slotIndex];
            const sample = SAMPLES[key];
            scheduleNotes(sample, SECTIONS[section].notes, STEP_FRAMES, at);
            if (key === "number") schedule(at + sectionFrames - STEP_FRAMES * 3, () => playSe("SenpaiScream", 100, 68));
            if (key === "cats") schedule(at + sectionFrames - STEP_FRAMES * 3, () => playSe("Hachimi", 100, 78));
            if (section === 2) comments.push({ at: at - 70, text: N_("前方高能！！！"), big: true, color: "#ff6b6b" });
            const extra = SAMPLE_CROWD[key];
            comments.push({ at: at + 10, text: extra[section % extra.length], color: "#9fe8ff" });
            comments.push({ at: at + sectionFrames / 2, text: extra[(section + 1) % extra.length] });
            at += sectionFrames;
        });
        if (!options.replay) {
            CROWD.forEach((text, index) => comments.push({ at: 20 + index * 37, text }));
            comments.push({ at: at - 20, text: N_("（掌聲）"), color: "#ffe680" });
        }
        danmaku(comments);
        state.lastPremiere = { slots: slots.map((index) => SAMPLE_KEYS[index]), replay: !!options.replay, frames: at + 30 };
        return at + 30;
    }

    function play(name) {
        const phrase = PHRASES[name];
        if (!phrase) return 0;
        if (phrase.clip) {
            playSe(phrase.clip, phrase.pitch || 100, phrase.volume || 90);
            return phrase.frames || 120;
        }
        let total = scheduleNotes(phrase, phrase.notes, phrase.step);
        if (phrase.tailClip) {
            schedule(total, () => playSe(phrase.tailClip, phrase.tailPitch || 100, phrase.tailVolume || 85));
            total += phrase.tailFrames || 90;
        }
        return total + 20;
    }

    // ---------------------------------------------------------------------
    // 台詞卡
    // ---------------------------------------------------------------------

    function hasCard(id) {
        const bit = CARD_BITS.get(id);
        return bit != null && (varValue(V_CARDS) & (1 << bit)) !== 0;
    }

    function ownedCards() {
        return CARDS.filter((card) => hasCard(card.id));
    }

    function card(id) {
        const bit = CARD_BITS.get(String(id));
        if (bit == null || hasCard(id)) return false;
        setVar(V_CARDS, varValue(V_CARDS) | (1 << bit));
        const entry = CARDS[bit];
        playSe("Item3", 110, 70);
        hint(tr("拿到台詞卡「{text}」（{count}／{total}）。聊天室的台詞卡按鈕可以用它回覆。", {
            text: tr(entry.text), count: ownedCards().length, total: CARDS.length,
        }), 6000);
        return true;
    }

    // 卡冊：聊天室表情列的 🎴，以及工作室的電腦
    let album = null;

    function closeAlbum() {
        if (album && album.parentNode) album.parentNode.removeChild(album);
        album = null;
    }

    function openAlbum() {
        closeAlbum();
        const owned = new Set(ownedCards().map((entry) => entry.id));
        const root = document.createElement("div");
        root.id = "explore-remix-album";
        root.style.cssText = [
            "position:fixed", "inset:0", "z-index:60", "display:flex", "align-items:center", "justify-content:center",
            "background:rgba(0,0,0,0.55)", "font-family:sans-serif", "pointer-events:auto",
        ].join(";");
        const panel = document.createElement("div");
        panel.style.cssText = [
            "width:min(560px,92vw)", "max-height:84vh", "overflow-y:auto", "background:rgba(24,26,36,0.96)",
            "border:1px solid rgba(255,255,255,0.14)", "border-radius:14px", "padding:14px", "color:#fff",
            "box-shadow:0 18px 40px rgba(0,0,0,0.45)",
        ].join(";");
        const head = document.createElement("div");
        head.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:6px";
        const title = document.createElement("div");
        title.style.cssText = "font-size:16px;font-weight:700";
        title.textContent = tr("🎴 台詞卡（{count}／{total}）", { count: owned.size, total: CARDS.length });
        const close = document.createElement("button");
        close.textContent = "✕";
        close.style.cssText = "background:none;border:none;color:#fff;font-size:18px;cursor:pointer;padding:2px 8px";
        close.onclick = closeAlbum;
        head.append(title, close);
        const note = document.createElement("div");
        note.style.cssText = "font-size:12px;opacity:0.7;margin-bottom:10px";
        note.textContent = tr("點一張卡，就用那句台詞回覆聊天室。每張卡都會標出處。");
        const grid = document.createElement("div");
        grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px";
        for (const entry of CARDS) {
            const has = owned.has(entry.id);
            const cell = document.createElement("button");
            cell.dataset.card = entry.id;
            cell.disabled = !has;
            cell.style.cssText = [
                "text-align:left", "border-radius:10px", "padding:9px 10px", "min-height:64px", "color:#fff", "font-family:inherit",
                "border:1px solid " + (has ? "rgba(255,214,102,0.55)" : "rgba(255,255,255,0.08)"),
                "background:" + (has ? "linear-gradient(135deg,rgba(255,214,102,0.18),rgba(92,169,255,0.14))" : "rgba(255,255,255,0.04)"),
                "cursor:" + (has ? "pointer" : "default"),
            ].join(";");
            const line = document.createElement("div");
            line.style.cssText = "font-size:14px;font-weight:700;line-height:1.35;word-break:break-word";
            line.textContent = has ? tr(entry.text) : "？？？";
            const from = document.createElement("div");
            from.style.cssText = "font-size:11px;opacity:0.65;margin-top:4px";
            from.textContent = has ? tr("出處：{from}", { from: tr(entry.from) }) : tr("出處：還沒找到");
            cell.append(line, from);
            if (has) cell.onclick = () => {
                sendCard(entry.id);
                closeAlbum();
            };
            grid.appendChild(cell);
        }
        panel.append(head, note, grid);
        root.appendChild(panel);
        root.addEventListener("click", (event) => {
            if (event.target === root) closeAlbum();
        });
        // 不讓點擊、按鍵穿透到遊戲
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "wheel", "keydown", "keyup"]) {
            root.addEventListener(name, (event) => {
                event.stopPropagation();
                if (name === "keydown" && event.key === "Escape") closeAlbum();
            });
        }
        document.body.appendChild(root);
        album = root;
    }

    function sendCard(id) {
        const entry = CARDS[CARD_BITS.get(id)];
        const b = bridge();
        if (!entry || !hasCard(id) || !b || typeof b.sendChat !== "function") return false;
        b.sendChat(`🎴「${tr(entry.text)}」`);
        state.cardsSent++;
        return true;
    }

    function injectAlbumButton() {
        if (document.getElementById("ec-remix-cards")) return;
        const emotes = document.getElementById("ec-emotes");
        if (!emotes) return;
        const button = document.createElement("button");
        button.id = "ec-remix-cards";
        button.textContent = "🎴";
        button.title = tr("台詞卡");
        button.style.cssText = "background:rgba(255,214,102,0.18);border:1px solid rgba(255,214,102,0.35);color:#fff;border-radius:8px;padding:3px 8px;cursor:pointer;font-size:15px";
        button.onclick = (event) => {
            event.stopPropagation();
            openAlbum();
        };
        emotes.appendChild(button);
    }

    // ---------------------------------------------------------------------
    // 電子木魚
    // ---------------------------------------------------------------------

    function tapWoodfish(eventId) {
        const now = performance.now();
        const calm = now - state.lastTapAt >= WOODFISH_CALM_MS;
        state.lastTapAt = now;
        const before = varValue(V_MERIT);
        const restored = $gameSwitches && $gameSwitches.value(SW_TEMPLE);
        if (calm) {
            setVar(V_MERIT, before + 1);
            float(N_("功德 +1"), eventId);
        } else {
            setVar(V_MERIT, Math.max(0, before - 1));
            float(N_("心不靜　功德 -1"), eventId, "#ff8a8a");
        }
        const merit = varValue(V_MERIT);
        // 聲音回來之前（還沒敲滿、任務也還沒完成）只會發出貓叫
        if (restored || merit >= WOODFISH_GOAL) playSe("Woodfish", 98 + Math.random() * 6, 90);
        else playSe("HachimiMeow", 92 + Math.random() * 18, 70);
        state.justRestored = !restored && before < WOODFISH_GOAL && merit >= WOODFISH_GOAL;
        return merit;
    }

    // ---------------------------------------------------------------------
    // 按 F 致敬
    // ---------------------------------------------------------------------

    async function payRespects() {
        const b = bridge();
        playSe("PressF", 100, 80);
        float(N_("F"), 0, "#d0d8ff");
        card("f");
        if (!b || typeof b.request !== "function" || (b.isDevMode && b.isDevMode())) {
            hint(tr("你致上了敬意。"));
            return;
        }
        try {
            const data = await b.request("/api/explore/respects", { method: "POST", body: "{}" });
            state.respects = Number(data.count) || 0;
            hint(data.first
                ? tr("你致上了敬意。（已經有 {count} 個人在這裡按過 F）", { count: state.respects })
                : tr("你又致上了一次敬意。（已經有 {count} 個人在這裡按過 F，你只算一次）", { count: state.respects }), 6000);
        } catch (error) {
            console.warn("[ExploreRemix] respects failed", error);
            hint(tr("你致上了敬意。"));
        }
    }

    function facingEvent(name) {
        if (!$gameMap || !$gamePlayer) return null;
        const d = $gamePlayer.direction();
        const x = $gameMap.roundXWithDirection($gamePlayer.x, d);
        const y = $gameMap.roundYWithDirection($gamePlayer.y, d);
        return $gameMap.eventsXy(x, y).find((event) => event.event().name === name) || null;
    }

    document.addEventListener("keydown", (event) => {
        if (event.repeat || event.key == null || event.key.toLowerCase() !== "f") return;
        const target = event.target;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
        if (!mapScene() || !$gameMap || $gameMap.isEventRunning() || $gameMessage.isBusy()) return;
        if (facingEvent(TOMBSTONE_EVENT)) payRespects();
    });

    // ---------------------------------------------------------------------
    // 卡進牆裡
    // ---------------------------------------------------------------------

    function bump(eventId, needed) {
        const now = Graphics.frameCount;
        const b = state.bumps;
        if (b.eventId !== eventId || now - b.frame > 600) {
            b.eventId = eventId;
            b.count = 0;
        }
        if (now - b.frame < BUMP_GAP_FRAMES) {
            b.frame = now;
            return false;
        }
        b.frame = now;
        b.count++;
        playSe("Blow1", 70 + b.count * 6, 50);
        if (b.count === Math.max(2, needed - 2)) hint(tr("（這面牆好像有點軟。）"), 2500);
        if (b.count >= needed) {
            b.count = 0;
            return true;
        }
        return false;
    }

    // ---------------------------------------------------------------------
    // Konami code
    // ---------------------------------------------------------------------

    function nearStatue() {
        if (!$gameMap || $gameMap.mapId() !== MAP_VILLAGE || !$gamePlayer) return false;
        const dx = Math.abs($gamePlayer.x - KONAMI_STATUE.x);
        const dy = Math.abs($gamePlayer.y - KONAMI_STATUE.y);
        return dx + dy <= KONAMI_STATUE.reach;
    }

    function konamiInput() {
        for (const key of ["up", "down", "left", "right", "cancel", "ok"]) {
            if (Input.isTriggered(key)) return key;
        }
        return null;
    }

    function updateKonami() {
        if (!nearStatue() || $gameMap.isEventRunning() || $gameMessage.isBusy()) {
            state.konami.length = 0;
            state.konamiArmed = false;
            return;
        }
        const key = konamiInput();
        if (!key) return;
        state.konami.push(key);
        // 只留住還可能完成的尾巴（例如多按了一次 ↑ 也沒關係）
        while (state.konami.length && state.konami.join() !== KONAMI.slice(0, state.konami.length).join()) {
            state.konami.shift();
        }
        state.konamiArmed = state.konami.length >= 8 && state.konami.length < KONAMI.length;
        if (state.konami.length === KONAMI.length) {
            state.konami.length = 0;
            state.konamiArmed = false;
            const event = eventsNamed(KONAMI_EVENT)[0];
            if (event) event.start();
        }
    }

    // 輸入到 B 的時候不要打開選單
    const _Scene_Map_isMenuCalled = Scene_Map.prototype.isMenuCalled;
    Scene_Map.prototype.isMenuCalled = function () {
        if (state.konamiArmed) return false;
        return _Scene_Map_isMenuCalled.call(this);
    };

    // ---------------------------------------------------------------------
    // 大草原的草
    // ---------------------------------------------------------------------

    function grassEvents() {
        return eventsNamed(GRASS_EVENT).sort((a, b) => a.eventId() - b.eventId());
    }

    function grassGrown() {
        return Math.min(grassEvents().length, varValue(V_LAUGH) + state.grownThisVisit);
    }

    function updateGrass() {
        if (!$gameMap || $gameMap.mapId() !== MAP_MEADOW) return;
        const events = grassEvents();
        const grown = Math.min(events.length, varValue(V_LAUGH) + state.grownThisVisit);
        // 事件換頁時圖會被重設，所以每格都對一次
        events.forEach((event, index) => {
            if (index < grown && event.tileId() !== GRASS_TILE) event.setTileImage(GRASS_TILE);
        });
    }

    function growGrass(own) {
        const before = grassGrown();
        if (own) setVar(V_LAUGH, Math.min(99, varValue(V_LAUGH) + 1));
        else state.grownThisVisit++;
        const after = grassGrown();
        if (after > before) {
            const event = grassEvents()[after - 1];
            if (event) {
                event.setTileImage(GRASS_TILE);
                float(N_("草"), event.eventId(), "#9cff8a");
            }
            if (own) playSe("MemeLaugh", 98 + Math.random() * 8, 70);
        }
        return after;
    }

    function onChat(data) {
        if (!data || data.source === "discord" || !$gameMap || $gameMap.mapId() !== MAP_MEADOW) return;
        if (!LAUGH.test(String(data.text || ""))) return;
        const b = bridge();
        const mine = b && typeof b.userId === "function" && String(b.userId()) === String(data.user_id);
        growGrass(mine);
    }

    // 笑農聽笑話、假笑時事件直接呼叫
    function laugh() {
        return growGrass(true);
    }

    // ---------------------------------------------------------------------
    // 每格更新
    // ---------------------------------------------------------------------

    const _Scene_Map_update = Scene_Map.prototype.update;
    Scene_Map.prototype.update = function () {
        _Scene_Map_update.call(this);
        try {
            runQueue();
            updateKonami();
            updateGrass();
            injectAlbumButton();
        } catch (error) {
            console.error("[ExploreRemix] update failed", error);
        }
    };

    // 換地圖時，別人的笑聲長出來的草不留
    const _Game_Map_setup = Game_Map.prototype.setup;
    Game_Map.prototype.setup = function (mapId) {
        if (mapId !== this._mapId) state.grownThisVisit = 0;
        _Game_Map_setup.call(this, mapId);
    };

    window.ExploreRemix = Object.freeze({
        CARDS,
        SAMPLE_KEYS,
        float,
        danmaku,
        premiere,
        replay: () => premiere({ replay: true }),
        play,
        setSlot,
        card,
        hasCard,
        cardCount: () => ownedCards().length,
        openAlbum,
        closeAlbum,
        sendCard,
        tapWoodfish,
        woodfishJustRestored: () => state.justRestored,
        payRespects,
        bump,
        laugh,
        grassGrown,
        onChat,
        snapshot: () => ({
            cards: ownedCards().map((entry) => entry.id),
            merit: varValue(V_MERIT),
            laugh: varValue(V_LAUGH),
            grassGrown: grassGrown(),
            grassEvents: grassEvents().length,
            slots: state.slots.map((index) => SAMPLE_KEYS[index]),
            remixVar: varValue(V_REMIX),
            lastPremiere: state.lastPremiere,
            floats: state.floats,
            danmakuShown: state.danmakuShown,
            respects: state.respects,
            konami: state.konami.slice(),
            konamiArmed: state.konamiArmed,
            bumps: state.bumps.count,
            cardsSent: state.cardsSent,
            albumOpen: Boolean(album),
            queued: queue.length,
        }),
    });
})();
