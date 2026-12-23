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
 * 這裡再透過 DiscordExploreBridge.emit 送出擺放、移動、收回與設定。
 * 必須排在 DiscordExplore 之後載入。
 *
 * 移動：佈置面板的「✋ 移動」先點要搬的物件（管理員可以搬任何物件，其他人只能搬自己放的），
 * 再點新的位置；規則和擺放一樣，只是不算它自己原本佔的格子。坐在上面的人會站起來。
 *
 * 家具畫在 tilemap 上（和角色一起依 y 排序），不是地圖事件；
 * 佔地格會擋住玩家與地圖事件，物件剛好放在腳下時不會把人卡住。
 *
 * 座位：目錄裡 seat: true 的家具，佔地最下排每一格可以坐一個人。
 * 面向座位按確定鍵，或點座位走過去，就會坐下；按方向鍵、確定鍵或點地圖起身。
 * 誰坐在哪裡由伺服器決定（seat_take／seat_leave），其他玩家看得到坐姿。
 *
 * 留言簿：目錄裡 board: true 的家具。面向它按確定鍵或點它，會打開這個空間的留言。
 * 留言跟著空間存在伺服器（note_post／note_remove），收起留言簿也不會消失；
 * 和聊天分開：聊天是當下的對話，留言是留下來給之後的人看的。
 * 有自己還沒看過的新留言時，留言簿上方會出現驚嘆號。
 *
 * 共同成長：大家在空間裡活動的時間（伺服器每分鐘替每位有在活動的玩家加一分鐘）
 * 累積起來，解鎖目錄裡有 unlock（小時）的家具。佈置面板上方顯示進度，
 * 還沒解鎖的家具有鎖頭、不能選；跨過門檻時房間裡每個人都會看到提示。
 * 沒有佈置權限的人，左下角同一個位置是 🌱 按鈕，打開成長卡片看進度
 * 和之後會解鎖的家具（只能看，不能擺）。
 *
 * 自動風琴：目錄裡 music: true 的家具。Yee 在這個伺服器的語音頻道播放音樂時，
 * 風琴上方顯示曲名、飄出音符；面向它按確定鍵或點它，打開正在演奏的曲目卡片。
 * 伺服器只把曲名送給看得到那個語音頻道的成員（space_music），其他人看到的是安靜的風琴。
 * 和 Yee 在同一個語音頻道的人，卡片上可以直接打開原本的音樂播放器。
 *
 * 門牌與最近來過的人：門口右邊的牆上掛著伺服器的圖示與名稱，面向它按確定鍵或點它，
 * 打開門牌卡片，看最近 7 天來過的成員（現在在房間裡的標「在這裡」）。
 * 名單只有伺服器成員看得到；其他伺服器來的訪客只顯示人數。
 * 每個人都可以勾選「不要把我列進最近來過的人」，伺服器會刪掉他在所有空間的到訪紀錄；
 * 有開狀態訊息的伺服器，Discord 頻道裡那則訊息也不會顯示他的名字，只算人數。
 * 進入空間時，提示列會帶一句最近來過誰，讓沒人在線時房間也不是空的。
 *
 * 表情符號掛畫：目錄裡 emoji: true、wall: true 的物件。佈置面板選它時，先從這個伺服器
 * 所有人都能用的自訂表情符號裡挑一個，再點牆面掛上去。只能掛在看得到的牆面上
 * （牆壁側面的圖塊、上面沒有其他圖塊、正下方是房間裡面），畫在角色下面。
 * 表情符號的圖走後端的代理路由；表情符號被刪掉後畫框還在，裡面改畫問號。
 * 面向掛畫按確定鍵或點它，提示列會顯示表情符號的名字。
 *
 * 貼圖海報：目錄裡 sticker: true、wall: true 的物件。和掛畫一樣，先從這個伺服器的貼圖裡挑一張
 * （遊戲畫不出來的 Lottie 貼圖不會列出），再點牆面貼上去；畫成上面兩角貼膠帶的海報，比掛畫大一點。
 * 圖走後端的代理路由（後端縮小過，動畫貼圖只有第一格）；貼圖被刪掉後海報還在，裡面改畫問號。
 * 掛畫和海報在程式裡統稱 art：目錄的 art 是 "emoji" 或 "sticker"，物件上對應的欄位是 { id, name }。
 *
 * 語音看板：目錄裡 voice: true、wall: true 的物件，掛在牆上顯示有幾個人在這個伺服器的語音頻道；
 * 面向它按確定鍵或點它，打開卡片看每個頻道裡有誰（現在也在房間裡的標「在這裡」）。
 * 伺服器只把每個人在 Discord 看得到的頻道送給他（space_voice），其他伺服器的訪客看不到名單；
 * 空間裡有語音看板才會送。管理員可以在卡片裡關掉（decor_settings 的 voice_board）。
 *
 * 紀念品：目錄裡 souvenir: true 的物品，個人持有、不能交易（後端的 explore_inventory）。
 * 從大家本來就在做的事拿到（目錄的 how 是取得方式）；拿到時畫面上方跳出卡片（souvenir_got）。
 * 佈置面板的「紀念品」分頁列出全部：還沒拿到的變灰、點了說明怎麼拿；拿到的可以擺，
 * 每人在同一個空間只能擺一件，佔成員的個人額度。沒有佈置權限的人在成長卡片裡看自己的收藏。
 * 面向或點擺好的紀念品，提示列說明它是什麼、怎麼拿到的。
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
        not_owner: N_("只能收回或移動自己放的物件"),
        locked: N_("這件家具還沒解鎖"),
        not_wall: N_("掛畫只能掛在牆面上"),
        not_wall_poster: N_("海報只能貼在牆面上"),
        not_wall_item: N_("這個要掛在牆面上"),
        unknown_emoji: N_("找不到這個表情符號，可能已經被刪掉了"),
        no_emoji: N_("先選一個表情符號"),
        unknown_sticker: N_("找不到這張貼圖，可能已經被刪掉了"),
        no_sticker: N_("先選一張貼圖"),
        not_owned: N_("你還沒有這個紀念品"),
        souvenir_placed: N_("你的這個紀念品已經擺在這裡了"),
    };

    const SEAT_MESSAGES = {
        occupied: N_("這個位子有人坐了"),
        too_far: N_("再走近一點才能坐"),
        not_a_seat: N_("這裡不能坐"),
        not_in_room: N_("還沒進入房間，等一下再坐"),
    };
    // 坐著時畫面往上提幾個像素，看起來像坐在椅面上
    const SEAT_LIFT = 10;

    const NOTE_MESSAGES = {
        forbidden: N_("只有伺服器成員可以留言"),
        no_board: N_("這個空間沒有留言簿了"),
        too_fast: N_("留言太快了，等一下再試"),
        note_limit: N_("你的留言已達上限，先刪掉一則舊的吧"),
        not_found: N_("這則留言已經不在了"),
        not_owner: N_("只能刪除自己的留言"),
        empty: N_("寫點什麼再送出吧"),
    };
    const NOTE_KEEP = 50; // 本機最多留幾則（伺服器一次給最新 30 則）
    const SEEN_STORAGE_PREFIX = "explore.board.seen.";
    // img/system/Balloon.png 第一列（驚嘆號）最後一格
    const BALLOON_FRAME = [7 * TILE, 0, TILE, TILE];

    let catalog = null; // { categories: [{id, name}], items: Map<id, item> }
    let catalogPromise = null;
    // 自己有哪些紀念品（item id）。跟著人走、不跟著空間：離開空間不清掉，在大廳拿到的也記得
    let ownedSouvenirs = new Set();

    const space = {
        guildId: null,
        kind: null, // "guild"（伺服器空間）| "home"（個人房間，guildId 是 "u<使用者 id>"）
        home: null, // 個人房間：{ ownerId, isOwner }
        objects: new Map(), // id -> { id, item_id, x, y, variant, placed_by }
        decor: null, // 後端 _build_space_decor_payload 的內容
        growth: null, // { minutes }：大家在這個空間活動的時間加總
        server: null, // 門牌：{ name, icon_url, is_public }
        visits: null, // 後端 _build_space_visits_payload 的內容
        userId: null,
        version: 0, // 任何會影響畫面或碰撞的變更都 +1
    };
    let cellIndex = new Map();
    let cellIndexVersion = -1;

    let panelOpen = false;
    let growthOpen = false; // 成長卡片（沒有佈置權限的人用）
    let tool = null; // { type: "place", itemId } | { type: "remove" } | null
    let category = null;
    let mouse = null; // 滑鼠在畫布上的位置（觸控裝置沒有，就不顯示預覽）

    const board = {
        notes: [], // 由舊到新：{ id, user_id, name, text, ts }
        rights: null, // 後端 _build_space_board_payload 的內容
        open: false,
        seen: 0, // 看過的最新留言 id（存在 localStorage，每個空間分開）
        sending: false,
        sendingTimer: null,
        drafts: new Map(), // In-memory only; never carry a draft into another room or account.
        draftKey: null,
        revision: 0,
        pending: null,
        status: "", // 面板裡的錯誤訊息
    };

    const jukebox = {
        // 伺服器送來的 space_music，正在播放時才有：{ title, author, thumbnail, url, paused, radio }
        song: null,
        version: 0, // 曲目或暫停狀態改變時 +1，風琴上的曲名跟著重畫
        open: false, // 曲目卡片
    };
    // 最近一次收到的 space_music。可能比空間資料早到，進空間時再拿來用：{ guildId, song }
    let lastMusic = null;
    // 語音看板：伺服器送來的 space_voice（每個人看到的不一樣）；lastVoice 和 lastMusic 一樣是給比空間資料早到的時候用
    const voiceBoard = {
        info: null, // { enabled, visible, channels: [{ id, name, members: [{ userId, name, muted, deafened }], more }], moreChannels, total }
        open: false,
        saving: false, // 管理員正在切換開關
        version: 0, // 看板要重畫時 +1
    };
    let lastVoice = null;

    // 門牌：掛在門口（11, 11）右邊的牆頂上，從 (12, 11) 往右佔 tiles 格
    const DOOR_PLATE = { x: 12, y: 11, minTiles: 2, maxTiles: 5 };
    // 掛畫的表情符號、海報的貼圖選擇（佈置面板裡）：選好之後 tool.art 會帶著 { id, name }
    const artPicker = {
        open: false,
        itemId: null, // 選完要擺的家具（掛畫或海報）
        kind: null, // "emoji" | "sticker"
        guildId: null, // lists 是哪個空間的
        lists: null, // { emoji: [{ id, name }], sticker: [{ id, name }] }：一次請求拿到兩種
        loading: false,
        error: false,
    };

    const doorCard = {
        open: false,
        tiles: 3, // 門牌實際畫出來的寬度（格），點擊範圍跟著它
        loading: false, // 正在重新讀名單
        saving: false, // 正在送出「不要列出我」
        loadId: 0,
        preferenceRevision: 0,
        savedPreference: null,
        status: "", // 卡片裡的錯誤訊息
    };

    const bridge = () => window.DiscordExploreBridge || null;

    function hint(text) {
        const b = bridge();
        if (b && typeof b.hint === "function") b.hint(text);
        else if (window.HintBar) window.HintBar.show(text);
    }

    function emit(event, data) {
        const b = bridge();
        if (b && typeof b.emit === "function") b.emit(event, { ...data, guild_id: space.guildId });
    }

    // --- 家具目錄 ---

    /** 疊在底圖上的圖塊；dx/dy 是像素，相對於底圖左上角。 */
    function normalizeLayers(raw) {
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((layer) => layer && layer.sheet)
            .map((layer) => ({
                sheet: String(layer.sheet),
                sx: Number(layer.sx) || 0,
                sy: Number(layer.sy) || 0,
                w: Math.max(1, Number(layer.w) || 1),
                h: Math.max(1, Number(layer.h) || 1),
                dx: Number(layer.dx) || 0,
                dy: Number(layer.dy) || 0,
            }));
    }

    /** 底圖加上所有疊圖的範圍（像素，相對於底圖左上角）。 */
    function itemBounds(item) {
        let left = 0;
        let top = 0;
        let right = item.w * TILE;
        let bottom = item.h * TILE;
        for (const layer of item.layers) {
            left = Math.min(left, layer.dx);
            top = Math.min(top, layer.dy);
            right = Math.max(right, layer.dx + layer.w * TILE);
            bottom = Math.max(bottom, layer.dy + layer.h * TILE);
        }
        return { left, top, width: right - left, height: bottom - top };
    }

    function normalizeCatalog(raw) {
        const items = new Map();
        for (const entry of (raw && raw.items) || []) {
            if (!entry || !entry.id) continue;
            // 掛畫（emoji）與海報（sticker）沒有圖塊，畫框由遊戲自己畫
            const art = entry.emoji ? "emoji" : entry.sticker ? "sticker" : null;
            if (!entry.sheet && !art && !entry.voice) continue;
            const w = Math.max(1, Number(entry.w) || 1);
            const h = Math.max(1, Number(entry.h) || 1);
            items.set(String(entry.id), {
                id: String(entry.id),
                name: String(entry.name || entry.id),
                category: String(entry.category || ""),
                sheet: entry.sheet ? String(entry.sheet) : null,
                sx: Number(entry.sx) || 0,
                sy: Number(entry.sy) || 0,
                w,
                h,
                fw: Math.max(1, Number(entry.fw) || w),
                fh: Math.max(1, Number(entry.fh) || h),
                seat: Boolean(entry.seat),
                board: Boolean(entry.board),
                music: Boolean(entry.music),
                wall: Boolean(entry.wall),
                art, // "emoji"（掛畫）| "sticker"（貼圖海報）| null
                voice: Boolean(entry.voice), // 語音看板（遊戲自己畫）
                layers: normalizeLayers(entry.layers),
                // 小時；0 = 一開始就能擺。紀念品看的是有沒有拿到，不看解鎖（和後端一樣）
                unlock: entry.souvenir ? 0 : Math.max(0, Number(entry.unlock) || 0),
                souvenir: Boolean(entry.souvenir),
                how: entry.how ? String(entry.how) : "", // 紀念品的取得方式（zh-TW 原文）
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
    const canOpenPanel = () => canDecorate() || Boolean(space.decor && myObjectCount() > 0);

    /** (x, y) 是可以坐的格子時回傳那件家具：有 seat 的家具，佔地最下排。 */
    function seatAt(x, y) {
        const object = objectAtCell(x, y);
        const item = itemOf(object);
        if (!item || !item.seat) return null;
        return y === object.y + item.fh - 1 ? object : null;
    }

    const isRemotePlayer = (character) => Boolean(character && character._eventData
        && typeof character._eventData.uniqueId === "string"
        && character._eventData.uniqueId.startsWith("explore_remote_player:"));

    /** 點的那一格當作佔地底排的中間。 */
    const anchorForTap = (item, tx, ty) => ({ x: tx - Math.floor((item.fw - 1) / 2), y: ty - (item.fh - 1) });

    /**
     * 看得到的牆面：牆壁側面的圖塊、上面沒有窗戶或高櫃之類的圖塊、正下方是房間裡面
     * （不是另一面牆，也不是地圖外，所以房間外側的牆不算）。正下方有地圖本身的櫃子也可以掛。
     */
    function isWallFace(x, y) {
        if (!$gameMap.isValid(x, y) || !$gameMap.isValid(x, y + 1)) return false;
        if (![0, 1].some((z) => Tilemap.isWallSideTile($gameMap.tileId(x, y, z)))) return false;
        if ($gameMap.tileId(x, y, 2) || $gameMap.tileId(x, y, 3)) return false;
        return ![0, 1].some((z) => Tilemap.isWallTile($gameMap.tileId(x, y + 1, z)));
    }

    /** 擺放（或把 ignore 這件移過去）時的問題；沒問題時回傳 null。 */
    function placementProblem(item, x, y, ignore = null) {
        const taken = (cx, cy) => {
            const other = objectAtCell(cx, cy);
            return Boolean(other && other !== ignore);
        };
        if (item.wall) {
            for (const [cx, cy] of footprint(item, x, y)) {
                if (!$gameMap.isValid(cx, cy)) return "out_of_bounds";
                if (RESERVED_CELLS.has(`${cx},${cy}`)) return "reserved";
                if (taken(cx, cy)) return "occupied";
                if (!isWallFace(cx, cy)) return "not_wall";
            }
            return null;
        }
        for (const [cx, cy] of footprint(item, x, y)) {
            if (!$gameMap.isValid(cx, cy)) return "out_of_bounds";
            if (RESERVED_CELLS.has(`${cx},${cy}`)) return "reserved";
            if (taken(cx, cy)) return "occupied";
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
            emoji: normalizeArt(object.emoji),
            sticker: normalizeArt(object.sticker),
        };
    }

    /** 掛畫的表情符號或海報的貼圖 { id, name }；沒有或格式不對時是 null。 */
    function normalizeArt(art) {
        if (!art || !/^\d+$/.test(String(art.id || ""))) return null;
        return { id: String(art.id), name: String(art.name || "") };
    }

    /** 物件上掛的圖（看目錄是掛畫還是海報）；不是掛畫或海報時是 null。 */
    function artOf(object, item = itemOf(object)) {
        return item && item.art && object ? normalizeArt(object[item.art]) : null;
    }

    const artUrl = (kind, guildId, artId) =>
        `/api/explore/icon/${kind}/${encodeURIComponent(guildId)}/${encodeURIComponent(artId)}`;

    const isCurrent = (data) => Boolean(data && space.guildId && String(data.guild_id) === space.guildId);

    // --- 共同成長 ---

    const growthMinutes = () => (space.growth ? space.growth.minutes : 0);
    const isUnlocked = (item) => !item.unlock || growthMinutes() >= item.unlock * 60;
    const hasLocks = () => Boolean(catalog && [...catalog.items.values()].some((item) => item.unlock));

    /** 還沒解鎖的家具裡門檻最低的一件；全部解鎖時回傳 null。 */
    function nextUnlock() {
        let next = null;
        for (const item of catalog.items.values()) {
            if (!isUnlocked(item) && (!next || item.unlock < next.unlock)) next = item;
        }
        return next;
    }

    /** 分鐘換成小時：不到 10 小時留一位小數。up = 無條件進位（「還差多少」用）。 */
    function formatHours(minutes, up) {
        const hours = Math.max(0, Number(minutes) || 0) / 60;
        const step = hours < 10 ? 10 : 1;
        return String((up ? Math.ceil(hours * step) : Math.floor(hours * step)) / step);
    }

    function formatList(names) {
        const locale = window.ExploreI18n ? window.ExploreI18n.locale() : undefined;
        try {
            return new Intl.ListFormat(locale, { style: "short", type: "conjunction" }).format(names);
        } catch (error) {
            return names.join(", ");
        }
    }

    function normalizeGrowth(growth) {
        return growth ? { minutes: Math.max(0, Number(growth.minutes) || 0) } : null;
    }

    /** 伺服器每分鐘送一次；跨過門檻時 unlocked 會列出剛解鎖的家具，房間裡每個人都看得到提示。 */
    function onSpaceGrowth(data) {
        if (!isCurrent(data)) return;
        space.growth = normalizeGrowth(data);
        const unlocked = (Array.isArray(data.unlocked) ? data.unlocked : [])
            .map((id) => (catalog ? catalog.items.get(String(id)) : null))
            .filter(Boolean);
        renderGrowthCard();
        if (!unlocked.length) {
            renderGrowth(); // 只更新進度列：重畫整個格子會把捲動位置拉回最上面
            return;
        }
        hint(tr("🌱 大家一起待滿 {hours} 小時，解鎖了新家具：{names}", {
            hours: Math.max(...unlocked.map((item) => item.unlock)),
            names: formatList(unlocked.map((item) => tr(item.name))),
        }));
        renderPanel();
    }

    // --- 個人房間 ---
    // 只有主人能佈置；跟伺服器綁在一起的家具不能擺：共同成長解鎖的、掛畫與海報（伺服器的表情符號與貼圖）、
    // 語音看板、自動風琴。紀念品照常（看有沒有拿到）。

    const isHome = () => space.kind === "home";
    const fitsHere = (item) => !isHome() || item.souvenir || !(item.unlock || item.art || item.voice || item.music);

    // --- 紀念品 ---

    const isSouvenir = (item) => Boolean(item && item.souvenir);
    const ownsSouvenir = (item) => ownedSouvenirs.has(item.id);
    const souvenirItems = () => (catalog ? [...catalog.items.values()].filter(isSouvenir) : []);

    /** 自己已經把這件紀念品擺在這個空間了嗎（每人每個空間一件）。 */
    function placedHere(item) {
        for (const object of space.objects.values()) if (object.item_id === item.id && isMine(object)) return true;
        return false;
    }

    function souvenirTitle(item, owned, here) {
        const name = tr(item.name);
        const how = item.how ? tr(item.how) : "";
        if (!owned) return tr("「{name}」還沒拿到。取得方式：{how}", { name, how });
        if (here) return tr("「{name}」已經擺在這個空間了", { name });
        return tr("紀念品「{name}」。取得方式：{how}", { name, how });
    }

    /** 紀念品的一格。placeable：在佈置面板裡，拿到而且這裡還沒擺的可以選；不然點了只說明。 */
    function souvenirTile(item, placeable) {
        const owned = ownsSouvenir(item);
        const here = owned && placedHere(item);
        const selected = Boolean(placeable && tool && tool.type === "place" && tool.itemId === item.id);
        const button = itemTile(item, !owned, selected, !owned ? "🔒" : here ? tr("已擺放") : "");
        button.dataset.souvenir = !owned ? "locked" : here ? "placed" : "owned";
        if (here) button.style.opacity = "0.6";
        button.title = souvenirTitle(item, owned, here);
        button.onclick = placeable && owned && !here
            ? () => selectTool(selected ? null : { type: "place", itemId: item.id })
            : () => hint(button.title);
        return button;
    }

    /** 擺好的紀念品（看佔地格）。 */
    function souvenirAt(x, y) {
        const object = objectAtCell(x, y);
        return isSouvenir(itemOf(object)) ? object : null;
    }

    /** 面向或點擺好的紀念品：提示列說明它是什麼、怎麼拿到的。 */
    function tryLookAtSouvenir(x, y) {
        if (!isSpaceActive() || isCapturingInput()) return false;
        const object = souvenirAt(x, y);
        if (!object) return false;
        const item = itemOf(object);
        const params = { name: tr(item.name), how: item.how ? tr(item.how) : "" };
        hint(isMine(object)
            ? tr("你的紀念品「{name}」。取得方式：{how}", params)
            : tr("有人帶來的紀念品「{name}」。取得方式：{how}", params));
        return true;
    }

    const souvenirToast = { queue: [], timer: null, last: null };

    /** 伺服器說拿到了一件紀念品（只送給拿到的人）。 */
    function onSouvenir(data) {
        const itemId = data && data.item_id ? String(data.item_id) : "";
        if (!itemId) return;
        ownedSouvenirs.add(itemId);
        renderPanel();
        renderGrowthCard();
        Promise.resolve(catalog || loadCatalog()).then(() => {
            if (!catalog || !catalog.items.has(itemId)) return;
            souvenirToast.queue.push(itemId);
            if (!souvenirToast.timer) showNextSouvenir();
        });
    }

    /** 畫面上方的卡片，一次一件，各停 6 秒。 */
    function showNextSouvenir() {
        let toast = document.getElementById("explore-souvenir-toast");
        const itemId = souvenirToast.queue.shift();
        if (!itemId) {
            souvenirToast.timer = null;
            if (toast) toast.style.opacity = "0";
            return;
        }
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "explore-souvenir-toast";
            toast.style.cssText = [
                "position:fixed", "left:50%", "top:14px", "transform:translateX(-50%)", "z-index:10003",
                "display:flex", "align-items:center", "gap:12px", "padding:10px 16px 10px 12px", "border-radius:12px",
                "background:rgba(34,28,20,0.94)", "border:1px solid rgba(255,214,120,0.65)",
                "box-shadow:0 6px 18px rgba(0,0,0,0.45)", "color:#fff", "font-family:sans-serif",
                "max-width:min(92vw, 380px)", "pointer-events:none", "transition:opacity 0.3s", "opacity:0",
            ].join(";");
            document.body.appendChild(toast);
        }
        const item = catalog.items.get(itemId);
        souvenirToast.last = itemId;
        toast.dataset.item = itemId;
        toast.textContent = "";
        toast.appendChild(thumbElement(item));
        const text = document.createElement("div");
        const title = document.createElement("div");
        title.style.cssText = "font-weight:700;font-size:13px;color:#ffd678";
        title.textContent = tr("🎁 拿到紀念品「{name}」", { name: tr(item.name) });
        const how = document.createElement("div");
        how.style.cssText = "font-size:11px;opacity:0.85;margin-top:3px;line-height:1.45";
        how.textContent = item.how ? tr("取得方式：{how}", { how: tr(item.how) }) : "";
        const tip = document.createElement("div");
        tip.style.cssText = "font-size:11px;opacity:0.7;margin-top:2px;line-height:1.45";
        tip.textContent = canDecorate()
            ? tr("打開佈置面板的「紀念品」分頁就能擺出來")
            : tr("在你能佈置的空間就能擺出來");
        text.append(title, how, tip);
        toast.appendChild(text);
        requestAnimationFrame(() => (toast.style.opacity = "1"));
        souvenirToast.timer = setTimeout(() => {
            toast.style.opacity = "0";
            souvenirToast.timer = setTimeout(showNextSouvenir, 400);
        }, 6000);
    }

    // --- DiscordExplore 呼叫的介面 ---

    function setSpace(guildId, data, userId, visitRevision = doorCard.preferenceRevision) {
        const previousGuild = space.guildId;
        space.guildId = guildId != null ? String(guildId) : null;
        if (space.guildId !== previousGuild) {
            // 表情符號和貼圖是每個伺服器各自的，換空間就不能沿用
            closeArtPicker();
            if (tool && tool.art) tool = null;
        }
        space.objects = new Map();
        for (const object of (data && data.objects) || []) {
            if (object && object.id != null) {
                const normalized = normalizeObject(object);
                space.objects.set(normalized.id, normalized);
            }
        }
        space.kind = data && data.kind === "home" ? "home" : "guild";
        space.home = isHome() && data.home
            ? { ownerId: String(data.home.owner_id || ""), isOwner: Boolean(data.home.is_owner) }
            : null;
        space.decor = data && data.decor ? { ...data.decor } : null;
        // 用聯集：紀念品不會失去，而空間資料可能比剛收到的 souvenir_got 還舊
        if (space.decor && Array.isArray(space.decor.souvenirs)) {
            for (const id of space.decor.souvenirs) ownedSouvenirs.add(String(id));
        }
        space.growth = normalizeGrowth(data && data.growth);
        space.server = isHome() ? homePlate(data.server) : normalizeServer(data && data.server);
        doorCard.loadId++;
        doorCard.loading = false;
        space.visits = normalizeVisits(data && data.visits);
        space.userId = userId != null ? String(userId) : null;
        const saved = doorCard.savedPreference;
        if (space.visits && saved && saved.userId === myUserId() && visitRevision !== doorCard.preferenceRevision) {
            space.visits.hidden = saved.hidden;
        }
        space.version++;
        setBoard(data);
        setSong(lastMusic && lastMusic.guildId === space.guildId ? lastMusic.song : null);
        setVoiceInfo(lastVoice && lastVoice.guildId === space.guildId ? lastVoice.info : null);
        closeJukebox();
        closeDoorCard();
        closeVoiceCard();
        if (!canDecorate()) closePanel();
        loadCatalog();
        refresh();
        hintRecentVisitors();
    }

    function clear() {
        clearSelfSeat();
        pendingSeat = null;
        space.guildId = null;
        space.kind = null;
        space.home = null;
        space.objects = new Map();
        space.decor = null;
        space.growth = null;
        space.server = null;
        doorCard.loadId++;
        doorCard.loading = false;
        space.visits = null;
        space.version++;
        setBoard(null);
        setSong(null);
        setVoiceInfo(null);
        lastVoice = null;
        closeJukebox();
        closeDoorCard();
        closeVoiceCard();
        closePanel();
        refresh();
    }

    function onPlaced(data) {
        if (!isCurrent(data) || !data.object) return;
        const object = normalizeObject(data.object);
        space.objects.set(object.id, object);
        space.version++;
        // 紀念品每個空間只能擺一件：自己剛擺好的那件就不再拿在手上
        if (tool && tool.type === "place" && tool.itemId === object.item_id && isMine(object) && isSouvenir(itemOf(object))) tool = null;
        if (!canDecorate() && isMine(object)) refresh();
        else renderPanel();
    }

    function onMoved(data) {
        if (!isCurrent(data) || !data.object) return;
        const object = normalizeObject(data.object);
        space.objects.set(object.id, object);
        space.version++;
        renderPanel();
    }

    function onRemoved(data) {
        if (!isCurrent(data)) return;
        // 正要搬的東西被別人收走了：回到「選要移動的物件」
        if (tool && tool.type === "move" && tool.objectId === Number(data.id)) tool = { type: "move" };
        if (space.objects.delete(Number(data.id))) {
            space.version++;
            if (!canDecorate()) refresh();
            else renderPanel();
            if (board.open && !hasBoard()) {
                closeBoard();
                hint(tr(NOTE_MESSAGES.no_board));
            }
        }
    }

    function onSettings(data) {
        if (!isCurrent(data) || !space.decor) return;
        const decor = space.decor;
        const wasAllowed = Boolean(decor.can_decorate);
        decor.member_decor = Boolean(data.member_decor);
        if ("voice_board" in data) decor.voice_board = Boolean(data.voice_board);
        renderVoiceCard();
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

    // --- 座位 ---

    let pendingSeat = null; // 送出 seat_take、還沒收到回覆：{ x, y, origin, at }

    function clearSelfSeat() {
        if (typeof $gamePlayer === "undefined" || !$gamePlayer) return;
        $gamePlayer._exploreSeat = null;
        $gamePlayer._exploreSeatOrigin = null;
    }

    /** 自己坐著嗎（伺服器確認過的座位；ExploreIdle 用來判斷要不要降低重繪頻率）。 */
    function isSeated() {
        return typeof $gamePlayer !== "undefined" && Boolean($gamePlayer && $gamePlayer._exploreSeat);
    }

    /** 想坐 (x, y)：是座位就送出請求並回傳 true（這次按鍵或點擊就算用掉了）。 */
    function trySit(x, y) {
        if (!isSpaceActive() || isCapturingInput() || !seatAt(x, y)) return false;
        if (pendingSeat && performance.now() - pendingSeat.at < 3000) return true;
        pendingSeat = { x, y, origin: { x: $gamePlayer.x, y: $gamePlayer.y }, at: performance.now() };
        emit("seat_take", { x, y });
        return true;
    }

    function onSelfSeated(data) {
        if (!isCurrent(data) || !$gamePlayer) return;
        const x = Number(data.x);
        const y = Number(data.y);
        const origin = pendingSeat && pendingSeat.x === x && pendingSeat.y === y
            ? pendingSeat.origin
            : ($gamePlayer._exploreSeatOrigin || { x: $gamePlayer.x, y: $gamePlayer.y });
        pendingSeat = null;
        $gameTemp.clearDestination();
        $gamePlayer.setPosition(x, y);
        $gamePlayer.setDirection(Number(data.direction) || 2);
        $gamePlayer._exploreSeat = { x, y };
        $gamePlayer._exploreSeatOrigin = origin;
        hint(tr("坐下了。按方向鍵或點地圖就會起身"));
    }

    /** 伺服器讓自己起身（例如座位被收走）：留在原地。 */
    function onSelfStood(data) {
        if (!isCurrent(data)) return;
        clearSelfSeat();
    }

    function onSeatError(data) {
        if (!isCurrent(data)) return;
        pendingSeat = null;
        // 重新連線後補坐失敗（位子被別人坐走）：在本機起身
        if ($gamePlayer && $gamePlayer._exploreSeat) standUp(0);
        hint(tr(SEAT_MESSAGES[data.code] || N_("這裡不能坐")));
    }

    /** 重新加入房間時伺服器把座位清掉了；還坐著就再坐一次。 */
    function onJoined() {
        const seat = $gamePlayer && $gamePlayer._exploreSeat;
        if (seat && isSpaceActive()) emit("seat_take", { x: seat.x, y: seat.y });
    }

    function isFreeCell(x, y) {
        if (!$gameMap.isValid(x, y)) return false;
        if (![2, 4, 6, 8].some((d) => $gameMap.isPassable(x, y, d))) return false;
        if (objectAtCell(x, y)) return false;
        return !$gameMap.eventsXyNt(x, y).some((event) => event.isNormalPriority());
    }

    /** 起身：優先站到按的方向，其次是走過來的那一格，再其次任何一個空的鄰格。 */
    function standUp(direction) {
        const player = $gamePlayer;
        const seat = player && player._exploreSeat;
        if (!seat) return;
        const step = (d) => ({ x: $gameMap.roundXWithDirection(seat.x, d), y: $gameMap.roundYWithDirection(seat.y, d) });
        const candidates = [];
        if (direction > 0) candidates.push(step(direction));
        if (player._exploreSeatOrigin) candidates.push(player._exploreSeatOrigin);
        for (const d of [2, 4, 6, 8]) candidates.push(step(d));
        const near = (cell) => Math.abs(cell.x - seat.x) + Math.abs(cell.y - seat.y) <= 2;
        // 四周都被擋住時就站在原地（站在家具上可以走出去，不會卡死）
        const exit = candidates.find((cell) => near(cell) && isFreeCell(cell.x, cell.y)) || seat;
        clearSelfSeat();
        player.setPosition(exit.x, exit.y);
        if (direction > 0) player.setDirection(direction);
        emit("seat_leave", { x: exit.x, y: exit.y, direction: player.direction() });
    }

    // --- 留言簿 ---

    const isBoardObject = (object) => Boolean(itemOf(object) && itemOf(object).board);

    function hasBoard() {
        for (const object of space.objects.values()) if (isBoardObject(object)) return true;
        return false;
    }

    function boardAt(x, y) {
        const object = objectAtCell(x, y);
        return isBoardObject(object) ? object : null;
    }

    function normalizeNote(note) {
        return {
            id: Number(note.id),
            user_id: String(note.user_id || ""),
            name: String(note.name || ""),
            text: String(note.text || ""),
            ts: Number(note.ts) || 0,
        };
    }

    const isMyNote = (note) => {
        const userId = myUserId();
        return Boolean(userId && note.user_id === String(userId));
    };

    function loadSeen(guildId) {
        try {
            return Number(window.localStorage.getItem(SEEN_STORAGE_PREFIX + guildId)) || 0;
        } catch (error) {
            return 0;
        }
    }

    function markSeen() {
        const latest = board.notes.length ? board.notes[board.notes.length - 1].id : 0;
        if (latest <= board.seen) return;
        board.seen = latest;
        try {
            window.localStorage.setItem(SEEN_STORAGE_PREFIX + space.guildId, String(latest));
        } catch (error) {
            // 不能用 localStorage 時只記在這次遊玩
        }
    }

    /** 有別人留、自己還沒看過的留言（留言簿上方顯示驚嘆號）。 */
    const hasUnread = () => board.notes.some((note) => note.id > board.seen && !isMyNote(note));

    function setBoard(data) {
        const input = document.getElementById("eb-input");
        const key = space.guildId ? `${myUserId()}:${space.guildId}` : null;
        if (key !== board.draftKey) {
            if (board.draftKey && input) {
                board.drafts.delete(board.draftKey);
                if (input.value) board.drafts.set(board.draftKey, input.value);
                if (board.drafts.size > 32) board.drafts.delete(board.drafts.keys().next().value);
            }
            board.draftKey = key;
            if (input) input.value = board.drafts.get(key) || "";
            board.revision++;
            board.pending = null;
            setSending(false);
        }
        board.notes = ((data && data.notes) || []).filter((note) => note && note.id != null).map(normalizeNote);
        board.rights = data && data.board ? { ...data.board } : null;
        board.seen = space.guildId ? loadSeen(space.guildId) : 0;
        board.status = "";
        closeBoard();
    }

    function tryOpenBoard(x, y) {
        if (!isSpaceActive() || isCapturingInput() || !boardAt(x, y)) return false;
        openBoard();
        return true;
    }

    function openBoard() {
        closePanel();
        closeJukebox();
        closeDoorCard();
        closeVoiceCard();
        board.open = true;
        board.status = "";
        markSeen();
        renderBoard();
    }

    function closeBoard() {
        if (!board.open) return;
        board.open = false;
        const input = document.getElementById("eb-input");
        if (input) input.blur();
        renderBoard();
    }

    function setSending(value) {
        board.sending = value;
        clearTimeout(board.sendingTimer);
        board.sendingTimer = value ? setTimeout(() => setSending(false), 5000) : null;
        renderComposer();
    }

    /** 留言簿開著時錯誤寫在面板裡（提示列會被面板蓋住），關著時用提示列。 */
    function boardStatus(text) {
        if (board.open) {
            board.status = text;
            renderComposer();
        } else {
            hint(text);
        }
    }

    function sendNote() {
        const input = document.getElementById("eb-input");
        if (!input || board.sending) return;
        const text = input.value.trim();
        if (!text) {
            boardStatus(tr(NOTE_MESSAGES.empty));
            return;
        }
        const rights = board.rights || {};
        if (board.notes.filter(isMyNote).length >= Number(rights.per_user || Infinity)) {
            boardStatus(tr(NOTE_MESSAGES.note_limit));
            return;
        }
        board.status = "";
        const requestId = `${Date.now()}-${++board.revision}`;
        board.pending = { requestId, revision: board.revision, value: input.value };
        setSending(true);
        emit("note_post", { text, request_id: requestId });
    }

    function onNotePosted(data) {
        if (!isCurrent(data) || !data.note) return;
        const note = normalizeNote(data.note);
        const known = board.notes.some((existing) => existing.id === note.id);
        if (!known) {
            board.notes.push(note);
            board.notes.sort((a, b) => a.id - b.id);
            // The server counts all my notes, including those outside the recent window.
            const cutoff = board.notes.length - NOTE_KEEP;
            if (cutoff > 0) board.notes = board.notes.filter((entry, i) => i >= cutoff || isMyNote(entry));
        }
        if (isMyNote(note) && board.pending && board.pending.requestId === data.request_id) {
            const input = document.getElementById("eb-input");
            if (input && board.revision === board.pending.revision && input.value === board.pending.value) {
                input.value = "";
                board.drafts.delete(board.draftKey);
            }
            board.pending = null;
            board.status = "";
            setSending(false);
        } else if (!known && !isMyNote(note) && !board.open && isSpaceActive()) {
            hint(tr("{name} 在留言簿留言了", { name: note.name }));
        }
        if (board.open) markSeen();
        renderBoard();
    }

    function onNoteRemoved(data) {
        if (!isCurrent(data)) return;
        const before = board.notes.length;
        board.notes = board.notes.filter((note) => note.id !== Number(data.id));
        if (board.notes.length !== before) renderBoard();
    }

    function onNoteError(data) {
        if (!isCurrent(data)) return;
        if (data.request_id) {
            if (!board.pending || board.pending.requestId !== data.request_id) return;
            board.pending = null;
            setSending(false);
        }
        boardStatus(tr(NOTE_MESSAGES[data.code] || N_("留言沒有送出")));
    }

    // --- 自動風琴 ---

    const isJukeboxObject = (object) => Boolean(itemOf(object) && itemOf(object).music);

    function hasJukebox() {
        for (const object of space.objects.values()) if (isJukeboxObject(object)) return true;
        return false;
    }

    function jukeboxAt(x, y) {
        const object = objectAtCell(x, y);
        return isJukeboxObject(object) ? object : null;
    }

    function normalizeSong(data) {
        if (!data || !data.playing) return null;
        return {
            title: String(data.title || ""),
            author: String(data.author || ""),
            thumbnail: data.thumbnail ? String(data.thumbnail) : "",
            url: data.url ? String(data.url) : "",
            paused: Boolean(data.is_paused),
            radio: Boolean(data.is_radio),
        };
    }

    const songKey = (song) => (song ? [song.title, song.author, song.url].join("|") : "");

    function setSong(song) {
        jukebox.song = song;
        jukebox.version++;
        renderJukebox();
    }

    /** 伺服器送來的 space_music：Yee 在這個伺服器的語音頻道播放的音樂（看不到那個頻道的人只會收到 playing: false）。 */
    function onSpaceMusic(data) {
        if (!data || data.guild_id == null) return;
        const song = normalizeSong(data);
        lastMusic = { guildId: String(data.guild_id), song };
        if (!isCurrent(data)) return;
        const changed = Boolean(song && songKey(song) !== songKey(jukebox.song));
        setSong(song);
        if (changed && hasJukebox() && isSpaceActive() && !jukebox.open) {
            hint(tr("🎵 自動風琴正在演奏：{title}", { title: song.title }));
        }
    }

    function tryOpenJukebox(x, y) {
        if (!isSpaceActive() || isCapturingInput() || !jukeboxAt(x, y)) return false;
        openJukebox();
        return true;
    }

    function openJukebox() {
        closePanel();
        closeBoard();
        closeDoorCard();
        closeVoiceCard();
        jukebox.open = true;
        renderJukebox();
    }

    function closeJukebox() {
        if (!jukebox.open) return;
        jukebox.open = false;
        renderJukebox();
    }

    // --- 語音看板 ---

    const isVoiceObject = (object) => Boolean(itemOf(object) && itemOf(object).voice);

    function hasVoiceBoard() {
        for (const object of space.objects.values()) if (isVoiceObject(object)) return true;
        return false;
    }

    function voiceBoardAt(x, y) {
        const object = objectAtCell(x, y);
        return isVoiceObject(object) ? object : null;
    }

    function normalizeVoice(data) {
        if (!data) return null;
        if (!data.enabled) return { enabled: false, visible: false, channels: [], moreChannels: 0, total: 0 };
        const channels = (data.visible && Array.isArray(data.channels) ? data.channels : [])
            .filter((channel) => channel && channel.id != null)
            .map((channel) => ({
                id: String(channel.id),
                name: String(channel.name || ""),
                members: (Array.isArray(channel.members) ? channel.members : [])
                    .filter((member) => member && member.user_id != null)
                    .map((member) => ({
                        userId: String(member.user_id),
                        name: String(member.name || ""),
                        muted: Boolean(member.muted),
                        deafened: Boolean(member.deafened),
                    })),
                more: Math.max(0, Number(channel.more) || 0),
            }));
        return {
            enabled: true,
            visible: Boolean(data.visible),
            channels,
            moreChannels: Math.max(0, Number(data.more_channels) || 0),
            total: Math.max(0, Number(data.total) || 0),
        };
    }

    function setVoiceInfo(info) {
        voiceBoard.info = info;
        voiceBoard.version++;
        renderVoiceCard();
    }

    /** 伺服器送來的 space_voice：只有有擺語音看板的空間才會收到。 */
    function onSpaceVoice(data) {
        if (!data || data.guild_id == null) return;
        const info = normalizeVoice(data);
        lastVoice = { guildId: String(data.guild_id), info };
        if (!isCurrent(data)) return;
        setVoiceInfo(info);
    }

    function tryOpenVoiceBoard(x, y) {
        if (!isSpaceActive() || isCapturingInput() || !voiceBoardAt(x, y)) return false;
        openVoiceCard();
        return true;
    }

    function openVoiceCard() {
        closePanel();
        closeBoard();
        closeJukebox();
        closeDoorCard();
        voiceBoard.open = true;
        renderVoiceCard();
    }

    function closeVoiceCard() {
        if (!voiceBoard.open) return;
        voiceBoard.open = false;
        renderVoiceCard();
    }

    /** 管理員在卡片裡切換：關掉後伺服器只送 enabled: false，不會再送任何名字。 */
    function setVoiceBoardEnabled(enabled) {
        if (!space.decor || !space.decor.can_manage || voiceBoard.saving) return;
        voiceBoard.saving = true;
        emit("decor_settings", { voice_board: Boolean(enabled) });
        // 等 space_settings 回來才算數；沒回來（斷線）時兩秒後讓開關可以再按
        setTimeout(() => {
            voiceBoard.saving = false;
            renderVoiceCard();
        }, 2000);
        renderVoiceCard();
    }

    // --- 門牌與最近來過的人 ---

    function normalizeServer(server) {
        if (!server || !server.name) return null;
        return {
            name: String(server.name),
            iconUrl: server.icon_url ? String(server.icon_url) : "",
            isPublic: Boolean(server.is_public),
        };
    }

    /** 個人房間的門牌：後端給主人的名字；查不到名字時也要有門牌。 */
    function homePlate(server) {
        const owner = server && server.name ? String(server.name) : "";
        return {
            name: owner ? tr("{name} 的房間", { name: owner }) : tr("個人房間"),
            iconUrl: "",
            isPublic: false,
        };
    }

    function normalizeVisits(visits) {
        if (!visits) return null;
        return {
            hidden: Boolean(visits.hidden),
            canSee: Boolean(visits.can_see),
            keepDays: Number(visits.keep_days) || 7,
            members: (Array.isArray(visits.members) ? visits.members : [])
                .filter((member) => member && member.user_id != null)
                .map((member) => ({
                    userId: String(member.user_id),
                    name: String(member.name || ""),
                    ts: Number(member.ts) || 0,
                })),
            more: Math.max(0, Number(visits.more) || 0),
            others: Math.max(0, Number(visits.others) || 0),
        };
    }

    /** 門牌所在的格子：門口右邊那一排牆頂，寬度跟著門牌畫出來的大小。 */
    function doorPlateAt(x, y) {
        if (!space.server || y !== DOOR_PLATE.y) return false;
        return x >= DOOR_PLATE.x && x < DOOR_PLATE.x + doorCard.tiles;
    }

    function tryOpenDoorPlate(x, y) {
        if (!isSpaceActive() || isCapturingInput() || !doorPlateAt(x, y)) return false;
        openDoorCard();
        return true;
    }

    function openDoorCard() {
        closePanel();
        closeBoard();
        closeJukebox();
        closeVoiceCard();
        doorCard.open = true;
        doorCard.status = "";
        renderDoorCard();
        if (!isHome()) refreshVisits(); // 個人房間不記誰來過
    }

    function closeDoorCard() {
        if (!doorCard.open) return;
        doorCard.open = false;
        renderDoorCard();
    }

    /** 打開卡片時重新讀一次名單（空間資料是進來時讀的，可能已經過了一陣子）。 */
    function refreshVisits() {
        const b = bridge();
        const guildId = space.guildId;
        if (!guildId || !b || typeof b.request !== "function") return;
        const loadId = ++doorCard.loadId;
        const revision = doorCard.preferenceRevision;
        doorCard.loading = true;
        renderDoorCard();
        b.request(`/api/explore/space/${encodeURIComponent(guildId)}/visits`)
            .then((data) => {
                if (loadId !== doorCard.loadId || space.guildId !== guildId) return;
                const visits = normalizeVisits(data);
                if (visits && space.visits && (doorCard.saving || revision !== doorCard.preferenceRevision)) {
                    visits.hidden = space.visits.hidden;
                }
                space.visits = visits;
            })
            .catch((error) => console.warn("[ExploreRooms] 讀取最近來過的人失敗", error))
            .finally(() => {
                if (loadId !== doorCard.loadId) return;
                doorCard.loading = false;
                renderDoorCard();
            });
    }

    /** 「不要把我列進最近來過的人」：伺服器會刪掉自己在所有空間的紀錄。 */
    function setVisitsHidden(hidden) {
        const b = bridge();
        if (!space.visits || doorCard.saving || !b || typeof b.request !== "function") return;
        const userId = myUserId();
        doorCard.saving = true;
        doorCard.status = "";
        renderDoorCard();
        b.request("/api/explore/visits/hidden", { method: "POST", body: JSON.stringify({ hidden: Boolean(hidden) }) })
            .then((data) => {
                doorCard.preferenceRevision++;
                doorCard.savedPreference = { userId, hidden: Boolean(data && data.hidden) };
                if (space.visits && userId === myUserId()) space.visits.hidden = doorCard.savedPreference.hidden;
            })
            .catch((error) => {
                console.warn("[ExploreRooms] 更新到訪設定失敗", error);
                doorCard.status = tr("設定沒有存好，等一下再試");
            })
            .finally(() => {
                doorCard.saving = false;
                renderDoorCard();
            });
    }

    /** 現在在房間裡的其他玩家（遠端玩家是 uniqueId 以 explore_remote_player: 開頭的事件）。 */
    function presentUserIds() {
        const ids = new Set();
        if (typeof $gameMap === "undefined" || !$gameMap) return ids;
        for (const event of $gameMap.events()) {
            if (!isRemotePlayer(event)) continue;
            ids.add(event._eventData.uniqueId.slice("explore_remote_player:".length));
        }
        return ids;
    }

    /** 進入空間時：提示最近來過的人（最多三個名字），讓沒人在線時房間也不是空的。 */
    function hintRecentVisitors() {
        const visits = space.visits;
        if (!visits || !visits.canSee || !visits.members.length) return;
        const names = visits.members.slice(0, 3).map((member) => member.name);
        const rest = visits.members.length - names.length + visits.more;
        hint(rest > 0
            ? tr("👣 最近來過：{names} 和另外 {count} 人", { names: formatList(names), count: rest })
            : tr("👣 最近來過：{names}", { names: formatList(names) }));
    }

    /** 「3 小時前」這種說法，依遊戲語言。 */
    function formatAgo(ts) {
        const seconds = Math.max(0, Date.now() / 1000 - Number(ts || 0));
        const locale = window.ExploreI18n ? window.ExploreI18n.locale() : undefined;
        let value = -Math.max(1, Math.round(seconds / 60));
        let unit = "minute";
        if (seconds >= 86400) {
            value = -Math.round(seconds / 86400);
            unit = "day";
        } else if (seconds >= 3600) {
            value = -Math.round(seconds / 3600);
            unit = "hour";
        }
        try {
            return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit);
        } catch (error) {
            return new Date(Number(ts) * 1000).toLocaleString();
        }
    }

    /** (x, y) 上的掛畫或海報（看佔地格）。 */
    function paintingAt(x, y) {
        const object = objectAtCell(x, y);
        const item = itemOf(object);
        return item && item.art ? object : null;
    }

    /** 面向或點掛畫、海報：提示列顯示掛的是哪個表情符號、哪張貼圖。 */
    function tryLookAtPainting(x, y) {
        if (!isSpaceActive() || isCapturingInput()) return false;
        const object = paintingAt(x, y);
        if (!object) return false;
        const art = artOf(object);
        if (itemOf(object).art === "sticker") {
            hint(art && art.name ? tr("牆上貼著貼圖「{name}」", { name: art.name }) : tr("牆上貼著一張貼圖海報"));
        } else {
            hint(art && art.name ? tr("牆上掛著 :{name}:", { name: art.name }) : tr("牆上掛著一幅表情符號掛畫"));
        }
        return true;
    }

    /** 留言簿、曲目卡片或門牌卡片開著：角色不動，點地圖與取消鍵都只用來關掉它。 */
    const isModalOpen = () => board.open || jukebox.open || doorCard.open || voiceBoard.open;

    function closeModal() {
        closeBoard();
        closeJukebox();
        closeDoorCard();
        closeVoiceCard();
    }

    // 面向座位、留言簿、自動風琴或門牌按確定鍵
    const _Game_Player_triggerButtonAction = Game_Player.prototype.triggerButtonAction;
    Game_Player.prototype.triggerButtonAction = function () {
        if (_Game_Player_triggerButtonAction.call(this)) return true;
        if (!Input.isTriggered("ok")) return false;
        const x = $gameMap.roundXWithDirection(this.x, this.direction());
        const y = $gameMap.roundYWithDirection(this.y, this.direction());
        return trySit(x, y) || tryOpenBoard(x, y) || tryOpenJukebox(x, y) || tryOpenDoorPlate(x, y) || tryOpenVoiceBoard(x, y)
            || tryLookAtPainting(x, y) || tryLookAtSouvenir(x, y);
    };

    // 點座位、留言簿、自動風琴或門牌：走到旁邊、面向它時坐下或打開
    const _Game_Player_triggerTouchActionD2 = Game_Player.prototype.triggerTouchActionD2;
    Game_Player.prototype.triggerTouchActionD2 = function (x2, y2) {
        if (trySit(x2, y2) || tryOpenBoard(x2, y2) || tryOpenJukebox(x2, y2) || tryOpenDoorPlate(x2, y2) || tryOpenVoiceBoard(x2, y2)
            || tryLookAtPainting(x2, y2) || tryLookAtSouvenir(x2, y2)) {
            $gameTemp.clearDestination();
            return true;
        }
        return _Game_Player_triggerTouchActionD2.call(this, x2, y2);
    };

    // 看留言簿或曲目卡片時不走路
    const _Game_Player_canMove = Game_Player.prototype.canMove;
    Game_Player.prototype.canMove = function () {
        if (isModalOpen()) return false;
        return _Game_Player_canMove.call(this);
    };

    // 坐著時不走路；方向鍵、確定鍵或點地圖就起身（點地圖的話起身後繼續走過去）
    const _Game_Player_moveByInput = Game_Player.prototype.moveByInput;
    Game_Player.prototype.moveByInput = function () {
        if (!this._exploreSeat) {
            _Game_Player_moveByInput.call(this);
            return;
        }
        if (this.isMoving() || !this.canMove()) return;
        const direction = this.getInputDirection();
        if (direction > 0 || Input.isTriggered("ok")) {
            standUp(direction);
            return;
        }
        if (!$gameTemp.isDestinationValid()) return;
        const seat = this._exploreSeat;
        const tappedOwnSeat = $gameTemp.destinationX() === seat.x && $gameTemp.destinationY() === seat.y;
        standUp(0);
        if (tappedOwnSeat) {
            $gameTemp.clearDestination();
            return;
        }
        // 這一格沒有開始移動的話，引擎會把點地圖的目的地清掉，所以起身後馬上接著走
        _Game_Player_moveByInput.call(this);
    };

    const _Game_Player_performTransfer = Game_Player.prototype.performTransfer;
    Game_Player.prototype.performTransfer = function () {
        if (this.isTransferring()) {
            clearSelfSeat();
            closeModal();
        }
        _Game_Player_performTransfer.call(this);
    };

    // 坐著的人要畫在椅子前面：排序用的 y 移到家具底邊之後，畫面位置再用 pivot 拉回來並往上提
    const _Sprite_Character_updatePosition = Sprite_Character.prototype.updatePosition;
    Sprite_Character.prototype.updatePosition = function () {
        _Sprite_Character_updatePosition.call(this);
        if (this._character && this._character._exploreSeat) {
            const sortOffset = this._character.shiftY() + 1;
            this.y += sortOffset;
            this.pivot.y = sortOffset + SEAT_LIFT;
            this._exploreSeatPivot = true;
        } else if (this._exploreSeatPivot) {
            this.pivot.y = 0;
            this._exploreSeatPivot = false;
        }
    };

    // 其他玩家是「在角色下方」的事件（才不會擋路），畫的時候要和自己、家具一樣依 y 排前後
    const _Game_Event_screenZ = Game_Event.prototype.screenZ;
    Game_Event.prototype.screenZ = function () {
        if (isRemotePlayer(this)) return 3;
        return _Game_Event_screenZ.call(this);
    };

    // --- 擺放與收回 ---

    function handleMapTap(tx, ty) {
        if (!tool || !isSpaceActive() || (!canDecorate() && tool.type !== "remove")) return;
        if (tool.type === "move") {
            handleMoveTap(tx, ty);
            return;
        }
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
        if (!isUnlocked(item)) {
            hint(tr(MESSAGES.locked));
            return;
        }
        if (isSouvenir(item) && (!ownsSouvenir(item) || placedHere(item))) {
            hint(tr(ownsSouvenir(item) ? MESSAGES.souvenir_placed : MESSAGES.not_owned));
            selectTool(null);
            return;
        }
        const anchor = anchorForTap(item, tx, ty);
        const problem = placementProblem(item, anchor.x, anchor.y);
        if (problem) {
            hint(problemText(problem, item));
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
        if (item.art && !tool.art) {
            hint(tr(item.art === "sticker" ? MESSAGES.no_sticker : MESSAGES.no_emoji));
            return;
        }
        // 等伺服器廣播 object_placed 才畫出來，不用處理失敗時的還原
        const payload = { item_id: item.id, x: anchor.x, y: anchor.y };
        if (item.art) payload[`${item.art}_id`] = tool.art.id; // emoji_id 或 sticker_id
        emit("object_place", payload);
    }

    /**
     * 移動工具：先點要搬的物件（管理員可以搬任何物件，其他人只能搬自己的），再點新的位置。
     * 點回原本的位置等於放回去；等伺服器廣播 object_moved 才真的移過去。
     */
    function handleMoveTap(tx, ty) {
        const carried = tool.objectId != null ? space.objects.get(tool.objectId) : null;
        if (!carried) {
            const object = objectAtPoint(tx, ty);
            if (!object || !itemOf(object)) return;
            if (!canRemove(object)) {
                hint(tr(MESSAGES.not_owner));
                return;
            }
            selectTool({ type: "move", objectId: object.id, itemId: object.item_id, art: artOf(object) });
            return;
        }
        const item = itemOf(carried);
        if (!item) {
            selectTool({ type: "move" });
            return;
        }
        const anchor = anchorForTap(item, tx, ty);
        if (anchor.x === carried.x && anchor.y === carried.y) {
            selectTool({ type: "move" });
            return;
        }
        const problem = placementProblem(item, anchor.x, anchor.y, carried);
        if (problem) {
            hint(problemText(problem, item));
            return;
        }
        emit("object_move", { id: carried.id, x: anchor.x, y: anchor.y });
        selectTool({ type: "move" });
    }

    /** 擺放、移動被拒絕的原因；不在牆面上時，掛畫、海報和其他掛在牆上的東西（語音看板、新春掛飾）各說各的。 */
    function problemText(problem, item) {
        if (problem === "not_wall" && item && item.art !== "emoji") {
            return tr(MESSAGES[item.art === "sticker" ? "not_wall_poster" : "not_wall_item"]);
        }
        return tr(MESSAGES[problem]);
    }

    function selectTool(next) {
        if (next && next.type !== "remove" && !canDecorate()) return;
        tool = next;
        renderPanel();
    }

    /** 正在搬的物件（移動工具選好之後）；沒有時是 null。 */
    function carriedObject() {
        return tool && tool.type === "move" && tool.objectId != null ? space.objects.get(tool.objectId) || null : null;
    }

    function ghostTarget() {
        if (!panelOpen || !tool || !mouse || !isSpaceActive()) return null;
        const carried = carriedObject();
        if (tool.type !== "place" && !carried) return null;
        const item = carried ? itemOf(carried) : catalog.items.get(tool.itemId);
        if (!item) return null;
        const anchor = anchorForTap(item, $gameMap.canvasToMapX(mouse.x), $gameMap.canvasToMapY(mouse.y));
        const target = { x: anchor.x, y: anchor.y, item, problem: placementProblem(item, anchor.x, anchor.y, carried) };
        // 預覽和真的物件一樣把圖放在 emoji／sticker 欄位
        if (item.art) target[item.art] = (carried ? artOf(carried, item) : tool.art) || null;
        return target;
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

    const MUSIC_LABEL_WIDTH = 240;
    const MUSIC_LABEL_HEIGHT = 26;
    const NOTE_GLYPHS = ["♪", "♫"];
    const NOTE_LIFE = 90; // 一個音符飄多久（影格）

    // 從網址載入的圖（伺服器圖示、掛畫的表情符號）。不用 ImageManager.loadBitmapFromUrl：放進它的快取的圖只要載入失敗
    // （例如代理回 502），下一次換場景時 ImageManager.isReady() 就會丟出 LoadError，跳出「載入失敗」畫面。
    // 這裡自己記住載過的圖；失敗的圖 isReady() 是 false，畫的人改畫替代圖案。
    const urlImages = new Map();
    function loadUrlImage(url) {
        let bitmap = urlImages.get(url);
        if (!bitmap) {
            bitmap = Bitmap.load(url);
            urlImages.set(url, bitmap);
        }
        return bitmap;
    }

    /** 文字太長時從後面截掉、補上省略號，讓寬度不超過 maxWidth。 */
    function fitText(bitmap, text, maxWidth) {
        if (bitmap.measureTextWidth(text) <= maxWidth) return text;
        let low = 0;
        let high = text.length;
        while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (bitmap.measureTextWidth(text.slice(0, mid) + "…") <= maxWidth) low = mid;
            else high = mid - 1;
        }
        return text.slice(0, low) + "…";
    }

    /** 自動風琴正在演奏：上方的曲名標籤與往上飄的音符。掛在風琴的家具圖上，跟著它排序與移動。 */
    class Sprite_ExploreJukeboxMusic extends Sprite {
        constructor(item) {
            super();
            this._top = -item.h * TILE + Math.min(0, itemBounds(item).top);
            this._spread = Math.max(TILE / 2, (item.w * TILE) / 2 - 12);
            this._version = -1;
            this._nextNote = 0;
            this._notes = [];
            this._label = new Sprite(new Bitmap(MUSIC_LABEL_WIDTH, MUSIC_LABEL_HEIGHT));
            this._label.anchor.x = 0.5;
            this._label.anchor.y = 1;
            this._label.y = this._top - 2;
            this.addChild(this._label);
        }

        update() {
            super.update();
            if (this._version !== jukebox.version) {
                this._version = jukebox.version;
                this.redrawLabel();
            }
            const song = jukebox.song;
            if (song && !song.paused && Graphics.frameCount >= this._nextNote) {
                this.addNote();
                this._nextNote = Graphics.frameCount + 36 + Math.randomInt(30);
            }
            this.updateNotes();
        }

        redrawLabel() {
            const song = jukebox.song;
            const bitmap = this._label.bitmap;
            bitmap.clear();
            this._label.visible = Boolean(song);
            if (!song) return;
            bitmap.fontSize = 14;
            bitmap.outlineWidth = 3;
            bitmap.outlineColor = "rgba(0,0,0,0.6)";
            bitmap.textColor = song.paused ? "#d9cbb0" : "#ffe7a8";
            const icon = song.paused ? "⏸" : song.radio ? "📻" : "♪";
            const text = fitText(bitmap, `${icon} ${song.title || tr("（沒有曲名）")}`, MUSIC_LABEL_WIDTH - 20);
            const width = Math.min(MUSIC_LABEL_WIDTH, Math.ceil(bitmap.measureTextWidth(text)) + 20);
            const context = bitmap.context;
            const x = (MUSIC_LABEL_WIDTH - width) / 2;
            context.save();
            context.fillStyle = "rgba(40,22,8,0.72)";
            context.beginPath();
            if (typeof context.roundRect === "function") context.roundRect(x, 1, width, MUSIC_LABEL_HEIGHT - 2, 9);
            else context.rect(x, 1, width, MUSIC_LABEL_HEIGHT - 2);
            context.fill();
            context.restore();
            bitmap.drawText(text, 0, 0, MUSIC_LABEL_WIDTH, MUSIC_LABEL_HEIGHT, "center");
        }

        addNote() {
            const bitmaps = noteBitmaps();
            const note = new Sprite(bitmaps[Math.randomInt(bitmaps.length)]);
            note.anchor.x = 0.5;
            note.anchor.y = 0.5;
            note._baseX = Math.round((Math.random() * 2 - 1) * this._spread);
            note._phase = Math.random() * Math.PI * 2;
            note._life = 0;
            note.x = note._baseX;
            note.y = this._top + 14;
            this._notes.push(note);
            this.addChildAt(note, 0); // 在曲名標籤後面
        }

        updateNotes() {
            for (const note of this._notes) {
                note._life++;
                const t = note._life / NOTE_LIFE;
                note.x = note._baseX + Math.sin(note._phase + note._life / 9) * 5;
                note.y -= 0.5;
                note.opacity = Math.round(255 * Math.min(1, (1 - t) * 2.5, note._life / 8));
                note.scale.x = note.scale.y = 0.75 + 0.25 * Math.min(1, note._life / 15);
            }
            const finished = this._notes.filter((note) => note._life >= NOTE_LIFE);
            if (!finished.length) return;
            for (const note of finished) this.removeChild(note);
            this._notes = this._notes.filter((note) => note._life < NOTE_LIFE);
        }

        /** 曲名標籤的圖是自己的，不用時要釋放；音符的圖是共用的，不釋放。 */
        dispose() {
            if (this._label.bitmap) this._label.bitmap.destroy();
            this._label.bitmap = null;
        }
    }

    // 音符圖（兩種符號 × 兩種顏色），所有風琴共用，第一次用到時才畫
    let sharedNoteBitmaps = null;
    function noteBitmaps() {
        if (sharedNoteBitmaps) return sharedNoteBitmaps;
        sharedNoteBitmaps = [];
        for (const glyph of NOTE_GLYPHS) {
            for (const color of ["#ffd56b", "#ffe9b0"]) {
                const bitmap = new Bitmap(28, 28);
                bitmap.fontSize = 20;
                bitmap.outlineWidth = 3;
                bitmap.outlineColor = "rgba(60,30,0,0.55)";
                bitmap.textColor = color;
                bitmap.drawText(glyph, 0, 0, 28, 28, "center");
                sharedNoteBitmaps.push(bitmap);
            }
        }
        return sharedNoteBitmaps;
    }

    const PLATE_HEIGHT = 38;
    const PLATE_ICON = 28;
    const PLATE_PAD = 8;

    function roundRectPath(context, x, y, width, height, radius) {
        context.beginPath();
        if (typeof context.roundRect === "function") context.roundRect(x, y, width, height, radius);
        else context.rect(x, y, width, height);
    }

    /**
     * 門牌：門口右邊牆上的木牌，伺服器圖示加名稱。畫在角色下面（z 1），走過的人會擋在它前面。
     * 寬度跟著名稱長短（2～5 格），點擊範圍（doorCard.tiles）跟著畫出來的寬度。
     */
    class Sprite_ExploreDoorPlate extends Sprite {
        constructor() {
            super(new Bitmap(DOOR_PLATE.maxTiles * TILE, TILE));
            this.z = 1;
            this._key = null;
            this._icon = null;
            this.visible = false;
        }

        update() {
            super.update();
            const server = isSpaceActive() ? space.server : null;
            const key = server ? `${server.name}|${server.iconUrl}` : null;
            if (key !== this._key) {
                this._key = key;
                this.loadIcon(server);
                this.redraw(server);
            }
            this.visible = Boolean(server);
            if (!server) return;
            const tw = $gameMap.tileWidth();
            const th = $gameMap.tileHeight();
            this.scale.x = tw / TILE;
            this.scale.y = th / TILE;
            this.x = Math.round($gameMap.adjustX(DOOR_PLATE.x) * tw);
            this.y = Math.round($gameMap.adjustY(DOOR_PLATE.y) * th);
        }

        loadIcon(server) {
            const icon = server && server.iconUrl ? loadUrlImage(server.iconUrl) : null;
            this._icon = icon;
            if (icon && !icon.isReady()) {
                icon.addLoadListener(() => {
                    if (this._icon === icon && this._key) this.redraw(space.server);
                });
            }
        }

        redraw(server) {
            const bitmap = this.bitmap;
            bitmap.clear();
            if (!server) return;
            bitmap.fontSize = 15;
            const textX = PLATE_PAD + PLATE_ICON + 6;
            const name = fitText(bitmap, server.name, DOOR_PLATE.maxTiles * TILE - textX - PLATE_PAD - 4);
            const wanted = textX + Math.ceil(bitmap.measureTextWidth(name)) + PLATE_PAD + 4;
            const tiles = Math.max(DOOR_PLATE.minTiles, Math.min(DOOR_PLATE.maxTiles, Math.ceil(wanted / TILE)));
            doorCard.tiles = tiles;

            // 木牌：上亮下暗的漸層、深色外框、內側一圈淡淡的亮邊、四角的金色釘子
            const context = bitmap.context;
            const left = 2;
            const top = (TILE - PLATE_HEIGHT) / 2;
            const width = tiles * TILE - 4;
            context.save();
            const wood = context.createLinearGradient(0, top, 0, top + PLATE_HEIGHT);
            wood.addColorStop(0, "#a2713c");
            wood.addColorStop(1, "#6b431d");
            roundRectPath(context, left, top, width, PLATE_HEIGHT, 6);
            context.fillStyle = wood;
            context.fill();
            context.lineWidth = 2;
            context.strokeStyle = "#3d2510";
            context.stroke();
            roundRectPath(context, left + 3, top + 3, width - 6, PLATE_HEIGHT - 6, 4);
            context.lineWidth = 1;
            context.strokeStyle = "rgba(255,228,170,0.28)";
            context.stroke();
            context.fillStyle = "#e8c46a";
            for (const [nx, ny] of [[left + 5, top + 5], [left + width - 5, top + 5], [left + 5, top + PLATE_HEIGHT - 5], [left + width - 5, top + PLATE_HEIGHT - 5]]) {
                context.beginPath();
                context.arc(nx, ny, 1.6, 0, Math.PI * 2);
                context.fill();
            }
            context.restore();

            // 圖示（圓角）；沒有圖示或載入失敗時畫一間小房子
            const iconY = (TILE - PLATE_ICON) / 2;
            const icon = this._icon;
            if (icon && icon.isReady() && icon.width > 0) {
                context.save();
                roundRectPath(context, PLATE_PAD, iconY, PLATE_ICON, PLATE_ICON, 7);
                context.clip();
                bitmap.blt(icon, 0, 0, icon.width, icon.height, PLATE_PAD, iconY, PLATE_ICON, PLATE_ICON);
                context.restore();
            } else {
                bitmap.fontSize = 20;
                bitmap.outlineWidth = 0;
                bitmap.drawText("🏠", PLATE_PAD, 0, PLATE_ICON, TILE, "center");
            }

            bitmap.fontSize = 15;
            bitmap.outlineWidth = 3;
            bitmap.outlineColor = "rgba(40,20,5,0.75)";
            bitmap.textColor = "#fff3d6";
            bitmap.drawText(name, textX, 0, tiles * TILE - textX - PLATE_PAD, TILE, "left");
            bitmap.baseTexture.update();
        }
    }

    // 掛畫：48 像素的格子裡，畫框約 34 像素，表情符號 24 像素
    const FRAME_SIZE = 34;
    const FRAME_BORDER = 4;
    const FRAME_EMOJI = 24;

    /** 畫框加表情符號；圖還沒載好或載不到（表情符號被刪掉）時畫問號。 */
    function drawPainting(bitmap, image) {
        bitmap.clear();
        const context = bitmap.context;
        const left = (TILE - FRAME_SIZE) / 2;
        const top = 5;
        context.save();
        // 掛繩與釘子
        context.strokeStyle = "rgba(60,36,14,0.8)";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(left + 9, top + 2);
        context.lineTo(TILE / 2, 1.5);
        context.lineTo(left + FRAME_SIZE - 9, top + 2);
        context.stroke();
        context.fillStyle = "#e8c46a";
        context.beginPath();
        context.arc(TILE / 2, 1.8, 1.4, 0, Math.PI * 2);
        context.fill();
        // 牆上的影子、木框、內側的底紙
        context.fillStyle = "rgba(0,0,0,0.28)";
        context.fillRect(left + 2, top + 3, FRAME_SIZE, FRAME_SIZE);
        const wood = context.createLinearGradient(0, top, 0, top + FRAME_SIZE);
        wood.addColorStop(0, "#b27f45");
        wood.addColorStop(1, "#6e4520");
        context.fillStyle = wood;
        context.fillRect(left, top, FRAME_SIZE, FRAME_SIZE);
        context.strokeStyle = "#3d2510";
        context.lineWidth = 1;
        context.strokeRect(left + 0.5, top + 0.5, FRAME_SIZE - 1, FRAME_SIZE - 1);
        const inner = FRAME_SIZE - FRAME_BORDER * 2;
        context.fillStyle = "#f4ecd8";
        context.fillRect(left + FRAME_BORDER, top + FRAME_BORDER, inner, inner);
        context.restore();
        const ex = (TILE - FRAME_EMOJI) / 2;
        const ey = top + (FRAME_SIZE - FRAME_EMOJI) / 2;
        if (image && image.isReady() && image.width > 0) {
            bitmap.blt(image, 0, 0, image.width, image.height, ex, ey, FRAME_EMOJI, FRAME_EMOJI);
        } else {
            bitmap.fontSize = 18;
            bitmap.outlineWidth = 0;
            bitmap.textColor = "#8a6a44";
            bitmap.drawText("?", left, top, FRAME_SIZE, FRAME_SIZE, "center");
        }
        bitmap.baseTexture.update();
    }

    // 貼圖海報：48 像素的格子裡，紙約 40 像素、貼圖 34 像素；沒有畫框，上面兩角貼膠帶
    const POSTER_SIZE = 40;
    const POSTER_ART = 34;

    /** 海報加貼圖（等比例縮放、置中）；圖還沒載好或載不到（貼圖被刪掉）時畫問號。 */
    function drawPoster(bitmap, image) {
        bitmap.clear();
        const context = bitmap.context;
        const left = (TILE - POSTER_SIZE) / 2;
        const top = 3;
        context.save();
        context.fillStyle = "rgba(0,0,0,0.25)";
        context.fillRect(left + 2, top + 3, POSTER_SIZE, POSTER_SIZE);
        const paper = context.createLinearGradient(0, top, 0, top + POSTER_SIZE);
        paper.addColorStop(0, "#fffdf6");
        paper.addColorStop(1, "#e9e0ca");
        context.fillStyle = paper;
        context.fillRect(left, top, POSTER_SIZE, POSTER_SIZE);
        context.strokeStyle = "rgba(90,70,40,0.35)";
        context.lineWidth = 1;
        context.strokeRect(left + 0.5, top + 0.5, POSTER_SIZE - 1, POSTER_SIZE - 1);
        context.restore();
        const ax = (TILE - POSTER_ART) / 2;
        const ay = top + (POSTER_SIZE - POSTER_ART) / 2;
        if (image && image.isReady() && image.width > 0) {
            const scale = Math.min(POSTER_ART / image.width, POSTER_ART / image.height);
            const w = Math.max(1, Math.round(image.width * scale));
            const h = Math.max(1, Math.round(image.height * scale));
            bitmap.blt(image, 0, 0, image.width, image.height, ax + Math.floor((POSTER_ART - w) / 2), ay + Math.floor((POSTER_ART - h) / 2), w, h);
        } else {
            bitmap.fontSize = 18;
            bitmap.outlineWidth = 0;
            bitmap.textColor = "#9a8a70";
            bitmap.drawText("?", left, top, POSTER_SIZE, POSTER_SIZE, "center");
        }
        // 膠帶壓在紙和貼圖上面
        context.save();
        context.fillStyle = "rgba(236,222,168,0.85)";
        for (const [cx, angle] of [[left + 3, -0.6], [left + POSTER_SIZE - 3, 0.6]]) {
            context.save();
            context.translate(cx, top + 2);
            context.rotate(angle);
            context.fillRect(-7, -3, 14, 6);
            context.restore();
        }
        context.restore();
        bitmap.baseTexture.update();
    }

    /** 語音看板：深色的板子加木框，上面一行「語音頻道」，下面是人數（或已關閉、成員限定）。 */
    function drawVoiceBoard(bitmap, info) {
        bitmap.clear();
        const context = bitmap.context;
        const width = bitmap.width;
        const left = 4;
        const top = 4;
        const boardWidth = width - 8;
        const boardHeight = TILE - 8;
        context.save();
        context.fillStyle = "rgba(0,0,0,0.28)";
        context.fillRect(left + 2, top + 3, boardWidth, boardHeight);
        context.fillStyle = "#6e4520";
        context.fillRect(left, top, boardWidth, boardHeight);
        const slate = context.createLinearGradient(0, top, 0, top + boardHeight);
        slate.addColorStop(0, "#2c3b46");
        slate.addColorStop(1, "#1b252d");
        context.fillStyle = slate;
        context.fillRect(left + 3, top + 3, boardWidth - 6, boardHeight - 6);
        const someone = Boolean(info && info.enabled && info.visible && info.total > 0);
        // 有人在語音時亮綠燈
        context.fillStyle = someone ? "#43d17a" : "rgba(255,255,255,0.22)";
        context.beginPath();
        context.arc(left + 11, top + 11, 3, 0, Math.PI * 2);
        context.fill();
        context.restore();

        // 遊戲畫面在 Discord 裡會縮小（桌面版約 0.8 倍），字要比卡片大才看得清楚
        bitmap.outlineWidth = 0;
        bitmap.fontSize = 12;
        bitmap.textColor = "#b9d4e6";
        bitmap.drawText(tr("🔊 語音頻道"), left + 17, top + 2, boardWidth - 22, 16, "left");
        let text;
        let color = "#ffffff";
        if (!info) {
            text = "…";
        } else if (!info.enabled) {
            text = tr("已關閉");
            color = "#9aa9b3";
        } else if (!info.visible) {
            text = tr("成員限定");
            color = "#9aa9b3";
        } else if (info.total > 0) {
            text = tr("{count} 人在語音", { count: info.total });
            color = "#c9f7d8";
        } else {
            text = tr("沒有人");
            color = "#9aa9b3";
        }
        bitmap.fontSize = 18;
        bitmap.textColor = color;
        bitmap.drawText(text, left + 5, top + 16, boardWidth - 10, 22, "center");
        bitmap.baseTexture.update();
    }

    class Sprite_ExploreFurniture extends Sprite {
        constructor(object, item) {
            super();
            this.anchor.x = 0.5;
            this.anchor.y = 1;
            this.z = 3; // 和一般角色同一層，依 y 決定前後
            this._object = null;
            this._item = null;
            this._itemKey = undefined; // 物品加上掛畫、海報的圖；變了才重畫
            this._artImage = null;
            this._layerSprites = [];
            this._badge = null;
            this._music = null;
            this.setItem(object, item);
        }

        setItem(object, item) {
            this._object = object;
            const art = artOf(object, item);
            const key = item ? `${item.id}|${art ? art.id : ""}` : null;
            if (this._itemKey === key) return;
            this._itemKey = key;
            this._item = item;
            this._artImage = null;
            for (const sprite of this._layerSprites) this.removeChild(sprite);
            this._layerSprites = [];
            if (this._badge) this.removeChild(this._badge);
            this._badge = null;
            this.disposeMusic();
            if (!item) {
                this.bitmap = null;
                return;
            }
            this.z = this.layerZ(item);
            if (item.art) {
                this.setPainting(item.art, art);
                return;
            }
            if (item.voice) {
                this.bitmap = new Bitmap(item.w * TILE, item.h * TILE);
                this.setFrame(0, 0, item.w * TILE, item.h * TILE);
                this._voiceVersion = null; // update() 會畫
                return;
            }
            this.bitmap = ImageManager.loadTileset(item.sheet);
            this.setFrame(item.sx * TILE, item.sy * TILE, item.w * TILE, item.h * TILE);
            // 疊圖：座標原點是錨點（底邊中央），所以先移到底圖左上角
            for (const layer of item.layers) {
                const sprite = new Sprite(ImageManager.loadTileset(layer.sheet));
                sprite.setFrame(layer.sx * TILE, layer.sy * TILE, layer.w * TILE, layer.h * TILE);
                sprite.x = -(item.w * TILE) / 2 + layer.dx;
                sprite.y = -item.h * TILE + layer.dy;
                this._layerSprites.push(sprite);
                this.addChild(sprite);
            }
            if (item.board && this.showsBadge()) {
                const badge = new Sprite(ImageManager.loadSystem("Balloon"));
                badge.setFrame(...BALLOON_FRAME);
                badge.anchor.x = 0.5;
                badge.anchor.y = 1;
                badge.visible = false;
                this._badgeY = -item.h * TILE + Math.min(0, itemBounds(item).top) + 4;
                this._badge = badge;
                this.addChild(badge);
            }
            if (item.music && this.showsBadge()) {
                this._music = new Sprite_ExploreJukeboxMusic(item);
                this.addChild(this._music);
            }
        }

        showsBadge() {
            return true;
        }

        /** 正在被搬的物件畫淡一點，看得出是哪一件。 */
        restingOpacity() {
            return this._object && carriedObject() === this._object ? 90 : 255;
        }

        /** 掛在牆上的畫在角色下面（z 1），其他家具和角色同一層、依 y 排前後。 */
        layerZ(item) {
            return item.wall ? 1 : 3;
        }

        /** 掛畫（kind "emoji"，畫框）或海報（"sticker"，貼膠帶的紙）。 */
        setPainting(kind, art) {
            const bitmap = new Bitmap(TILE, TILE);
            this.bitmap = bitmap;
            this.setFrame(0, 0, TILE, TILE);
            const draw = kind === "sticker" ? drawPoster : drawPainting;
            const image = art && space.guildId ? loadUrlImage(artUrl(kind, space.guildId, art.id)) : null;
            this._artImage = image;
            draw(bitmap, image);
            if (image && !image.isReady() && !image.isError()) {
                image.addLoadListener(() => {
                    if (this._artImage === image && this.bitmap === bitmap) draw(bitmap, image);
                });
            }
        }

        disposeMusic() {
            if (!this._music) return;
            this._music.dispose();
            this.removeChild(this._music);
            this._music = null;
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
            this.opacity = this.restingOpacity();
            if (item.voice && this._voiceVersion !== voiceBoard.version) {
                this._voiceVersion = voiceBoard.version;
                drawVoiceBoard(this.bitmap, voiceBoard.info);
            }
            if (this._badge) {
                this._badge.visible = hasUnread();
                this._badge.y = this._badgeY + Math.round(Math.sin(Graphics.frameCount / 14) * 2);
            }
        }
    }

    class Sprite_ExploreFurnitureGhost extends Sprite_ExploreFurniture {
        constructor() {
            super(null, null);
            this.z = 5;
            this.opacity = 150;
            this.visible = false;
        }

        showsBadge() {
            return false;
        }

        restingOpacity() {
            return 150;
        }

        layerZ() {
            return 5;
        }

        update() {
            const target = ghostTarget();
            this.visible = Boolean(target);
            if (!target) return;
            this.setItem(target, target.item);
            const blend = target.problem ? [255, 48, 48, 160] : [0, 0, 0, 0];
            this.setBlendColor(blend);
            for (const sprite of this._layerSprites) sprite.setBlendColor(blend);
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
        this._exploreDoorPlate = new Sprite_ExploreDoorPlate();
        this._tilemap.addChild(this._exploreDoorPlate);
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
        for (const sprite of this._exploreFurnitureSprites) {
            this._tilemap.removeChild(sprite);
            sprite.disposeMusic();
        }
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
        if (isRemotePlayer(this)) return false;
        if (!isSpaceActive() || !objectAtCell(x, y)) return false;
        // 物件剛好放在腳下（或被圍住）時不要把人卡死
        return !objectAtCell(this.x, this.y);
    };

    // --- 地圖輸入 ---

    const isCapturingInput = () => Boolean(panelOpen && tool && isSpaceActive());

    const _Scene_Map_processMapTouch = Scene_Map.prototype.processMapTouch;
    Scene_Map.prototype.processMapTouch = function () {
        if (isModalOpen()) {
            $gameTemp.clearDestination();
            return;
        }
        if (!isCapturingInput()) {
            // 牆上的語音看板、門牌、掛畫：點一下就打開，不用走過去。
            // 下面那排可能被圖塊編輯器畫的東西擋住，走不到就永遠打不開（實測遇到）
            if (TouchInput.isTriggered() && !this.isAnyButtonPressed()) {
                const x = $gameMap.canvasToMapX(TouchInput.x);
                const y = $gameMap.canvasToMapY(TouchInput.y);
                if (tryOpenVoiceBoard(x, y) || tryOpenDoorPlate(x, y) || tryLookAtPainting(x, y)) {
                    $gameTemp.clearDestination();
                    this._touchCount = 0;
                    return;
                }
            }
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
        // 看留言簿或曲目卡片時，取消鍵是「關掉它」
        if (isModalOpen()) {
            if (Input.isTriggered("cancel") || TouchInput.isCancelled()) closeModal();
            return false;
        }
        // 佈置時右鍵是「取消選取」，不是開選單
        if (isCapturingInput() && TouchInput.isCancelled()) {
            selectTool(null);
            return false;
        }
        return _Scene_Map_isMenuCalled.call(this);
    };

    // --- 佈置面板（DOM，和地圖編輯器同一種抽屜） ---

    const BUTTON_STYLE = "background:rgba(255,255,255,0.12);border:none;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px";
    // 左下角 dock 的抽屜：外框只佔按鈕大小，面板從按鈕右邊滑出來
    const DOCK_SHELL_STYLE = [
        "position:fixed", "left:14px", "bottom:200px",
        "width:52px", "height:52px",
        "z-index:9997", "display:none",
        "pointer-events:none", "font-family:sans-serif", "user-select:none",
    ].join(";");
    const DOCK_PANEL_STYLE = "position:absolute;left:64px;bottom:0;transform:translateX(-12px);opacity:0;transition:transform 220ms ease, opacity 220ms ease;pointer-events:none;background:linear-gradient(135deg, rgba(22,30,24,0.96), rgba(44,62,46,0.93));color:#fff;border-radius:16px;padding:12px;box-shadow:0 18px 38px rgba(0,0,0,0.42);border:1px solid rgba(255,255,255,0.1);max-width:calc(100vw - 96px);box-sizing:border-box";
    const DOCK_LAUNCHER_STYLE = "position:absolute;left:0;bottom:0;width:52px;height:52px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:linear-gradient(135deg, rgba(255,255,255,0.2), rgba(120,200,120,0.28));box-shadow:0 14px 28px rgba(0,0,0,0.3);cursor:pointer;pointer-events:auto;display:flex;align-items:center;justify-content:center;padding:0";
    const DOCK_ICON_STYLE = "font-size:22px;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,0.35)";

    /** 共同成長的進度列（文字、進度條、下一件）；prefix 是 ed（佈置面板）或 eg（成長卡片）。 */
    const growthRowHtml = (prefix) => `
    <div id="${prefix}-growth-text" style="font-weight:600"></div>
    <div style="height:5px;border-radius:3px;background:rgba(255,255,255,0.14);margin:4px 0 3px;overflow:hidden">
      <div id="${prefix}-growth-bar" style="height:100%;width:0;border-radius:3px;background:linear-gradient(90deg,#6fcf7f,#d6f27c);transition:width 400ms ease"></div>
    </div>
    <div id="${prefix}-growth-next" style="opacity:0.72"></div>`;

    /** 面板上的操作不要穿透到遊戲（避免誤放家具或誤觸移動），按鈕也不要搶走鍵盤焦點。 */
    function shieldFromGame(shell) {
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "contextmenu", "wheel", "click"]) {
            shell.addEventListener(name, (event) => event.stopPropagation());
        }
        // 按鈕不要搶走鍵盤焦點，不然方向鍵會失效
        shell.addEventListener("mousedown", (event) => {
            if (event.target && event.target.tagName !== "INPUT") event.preventDefault();
        });
    }

    function ensurePanel() {
        let shell = document.getElementById("explore-decor-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-decor-shell";
        shell.style.cssText = DOCK_SHELL_STYLE;
        shell.innerHTML = `
<div id="ed-panel" style="${DOCK_PANEL_STYLE};width:300px">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
    <span id="ed-title" style="font-weight:700;font-size:13px"></span>
    <span id="ed-count" style="font-size:11px;opacity:0.7;white-space:nowrap"></span>
  </div>
  <div id="ed-growth" style="display:none;margin-bottom:9px;font-size:11px">${growthRowHtml("ed")}
  </div>
  <div style="display:flex;gap:4px;align-items:center;margin-bottom:8px">
    <div id="ed-tabs" style="display:flex;gap:4px;flex:1;min-width:0"></div>
    <button id="ed-move" style="${BUTTON_STYLE};padding:4px 8px"></button>
    <button id="ed-remove" style="${BUTTON_STYLE};padding:4px 8px"></button>
  </div>
  <div id="ed-grid" style="display:grid;grid-template-columns:repeat(5, 1fr);gap:6px;max-height:212px;overflow-y:auto;scrollbar-width:thin"></div>
  <div id="ed-tool" style="font-size:11px;opacity:0.8;margin-top:8px;min-height:15px"></div>
  <label id="ed-member-row" style="display:none;align-items:center;gap:6px;font-size:12px;margin-top:8px;cursor:pointer">
    <input id="ed-member" type="checkbox" style="margin:0">
    <span id="ed-member-label"></span>
  </label>
</div>
<button id="ed-launcher" style="${DOCK_LAUNCHER_STYLE}">
  <span style="${DOCK_ICON_STYLE}">🪑</span>
</button>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);

        document.getElementById("ed-launcher").onclick = () => (panelOpen ? closePanel() : openPanel());
        document.getElementById("ed-remove").onclick = () => {
            closeArtPicker();
            selectTool(tool && tool.type === "remove" ? null : { type: "remove" });
        };
        document.getElementById("ed-move").onclick = () => {
            closeArtPicker();
            selectTool(tool && tool.type === "move" ? null : { type: "move" });
        };
        document.getElementById("ed-member").onchange = (event) => {
            emit("decor_settings", { member_decor: Boolean(event.target.checked) });
        };
        return shell;
    }

    function openPanel() {
        if (!canOpenPanel() || !isSpaceActive()) return;
        const b = bridge();
        if (b && typeof b.closeEditor === "function") b.closeEditor();
        panelOpen = true;
        if (!canDecorate()) tool = { type: "remove" };
        if (!category && catalog && catalog.categories.length) category = catalog.categories[0].id;
        renderPanel();
        hint(canDecorate() ? tr("選一件家具，再點地圖擺放；右鍵取消選取") : tr("點一下要收回的物件"));
    }

    /** 關掉佈置面板；成長卡片也一起關（打開圖塊編輯器時 DiscordExplore 會呼叫這裡）。 */
    function closePanel() {
        closeGrowthCard();
        closeArtPicker();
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
                closeArtPicker();
                renderPanel();
            };
            row.appendChild(button);
        }
    }

    /** 掛畫的縮圖是小畫框、海報的是貼膠帶的紙；選好圖時畫那張圖。 */
    function paintingThumb(item) {
        const poster = item.art === "sticker";
        const box = document.createElement("div");
        box.style.cssText = poster
            ? "position:relative;width:32px;height:32px;box-sizing:border-box;border:1px solid rgba(90,70,40,0.4);background:#fbf7ec;display:flex;align-items:center;justify-content:center;font-size:16px;pointer-events:none;box-shadow:1px 2px 2px rgba(0,0,0,0.4)"
            : "width:30px;height:30px;box-sizing:border-box;border:4px solid #8a5a2b;background:#f4ecd8;display:flex;align-items:center;justify-content:center;font-size:14px;pointer-events:none;box-shadow:0 1px 2px rgba(0,0,0,0.45)";
        const chosen = tool && tool.type === "place" && tool.itemId === item.id ? tool.art : null;
        if (chosen && space.guildId) {
            const img = document.createElement("img");
            img.src = artUrl(item.art, space.guildId, chosen.id);
            img.alt = "";
            img.style.cssText = poster ? "width:26px;height:26px;object-fit:contain" : "width:18px;height:18px;object-fit:contain";
            box.appendChild(img);
        } else {
            box.textContent = poster ? "🐱" : "😀";
        }
        if (poster) {
            for (const [side, angle] of [["left", -35], ["right", 35]]) {
                const tape = document.createElement("div");
                tape.style.cssText = `position:absolute;top:-2px;${side}:-4px;width:12px;height:5px;background:rgba(236,222,168,0.9);transform:rotate(${angle}deg)`;
                box.appendChild(tape);
            }
        }
        return box;
    }

    /** 語音看板的縮圖：深色的小板子加木框和喇叭（看板沒有圖塊，畫面上的也是遊戲畫的）。 */
    function voiceThumb() {
        const box = document.createElement("div");
        box.style.cssText = "width:40px;height:22px;box-sizing:border-box;border:3px solid #6e4520;background:linear-gradient(#2c3b46,#1b252d);border-radius:2px;display:flex;align-items:center;justify-content:center;font-size:11px;pointer-events:none;box-shadow:0 1px 2px rgba(0,0,0,0.45)";
        box.textContent = "🔊";
        return box;
    }

    /** 目錄縮圖：底圖與每張疊圖各用一個 div 裁出圖塊範圍。 */
    function thumbElement(item) {
        if (item.art) return paintingThumb(item);
        if (item.voice) return voiceThumb();
        const bounds = itemBounds(item);
        const scale = Math.min(THUMB / bounds.width, THUMB / bounds.height);
        const sheetSize = SHEET_TILES * TILE * scale;
        const box = document.createElement("div");
        box.style.cssText = `position:relative;width:${Math.round(bounds.width * scale)}px;height:${Math.round(bounds.height * scale)}px;pointer-events:none`;
        const base = { sheet: item.sheet, sx: item.sx, sy: item.sy, w: item.w, h: item.h, dx: 0, dy: 0 };
        for (const part of [base, ...item.layers]) {
            const div = document.createElement("div");
            div.style.cssText = [
                "position:absolute",
                `left:${(part.dx - bounds.left) * scale}px`,
                `top:${(part.dy - bounds.top) * scale}px`,
                `width:${part.w * TILE * scale}px`,
                `height:${part.h * TILE * scale}px`,
                `background-image:url("img/tilesets/${encodeURIComponent(part.sheet)}.png")`,
                "background-repeat:no-repeat",
                `background-size:${sheetSize}px ${sheetSize}px`,
                `background-position:-${part.sx * TILE * scale}px -${part.sy * TILE * scale}px`,
                "image-rendering:pixelated",
            ].join(";");
            box.appendChild(div);
        }
        return box;
    }

    const lockedTitle = (item) =>
        tr("「{name}」要等大家在這裡累積 {hours} 小時才會解鎖", { name: tr(item.name), hours: item.unlock });

    /**
     * 家具格子裡的一格：還沒解鎖的變灰並標上要累積的小時數（tag 可以換成別的字）。
     * title 與點下去的動作由呼叫端決定。
     */
    function itemTile(item, locked, selected, tag = locked ? `🔒${item.unlock}` : "") {
        const button = document.createElement("button");
        button.dataset.item = item.id;
        if (locked) button.dataset.locked = "1";
        button.style.cssText = [
            "position:relative", "height:50px", "border-radius:8px", "padding:0",
            `cursor:${locked ? "help" : "pointer"}`,
            "display:flex", "align-items:center", "justify-content:center",
            `border:2px solid ${selected ? "#5cffa9" : "transparent"}`,
            `background:${selected ? "rgba(92,255,169,0.18)" : locked ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.1)"}`,
        ].join(";");
        const thumb = thumbElement(item);
        if (locked) thumb.style.filter = "grayscale(1) brightness(0.5)";
        button.appendChild(thumb);
        if (tag) {
            // 數字是要累積的小時數；完整說明在 title 與點下去的提示
            const label = document.createElement("span");
            label.textContent = tag;
            label.style.cssText = "position:absolute;left:0;right:0;bottom:1px;font-size:10px;line-height:12px;color:#fff;text-shadow:0 1px 2px #000;text-align:center;white-space:nowrap;pointer-events:none";
            button.appendChild(label);
        }
        return button;
    }

    // --- 掛畫的表情符號、海報的貼圖選擇 ---

    function openArtPicker(item) {
        artPicker.open = true;
        artPicker.itemId = item.id;
        artPicker.kind = item.art;
        if (artPicker.guildId !== space.guildId) {
            artPicker.guildId = space.guildId;
            artPicker.lists = null;
            artPicker.loading = false; // 上一個空間還沒回來的請求不算
            artPicker.error = false;
        }
        if (!artPicker.lists && !artPicker.loading) loadArtLists();
        renderPanel();
    }

    function closeArtPicker() {
        artPicker.open = false;
    }

    /** 這個伺服器所有人都能用的自訂表情符號與能貼的貼圖（只有能佈置的人拿得到）。 */
    function loadArtLists() {
        const b = bridge();
        const guildId = space.guildId;
        if (!b || typeof b.request !== "function" || !guildId) return;
        artPicker.loading = true;
        artPicker.error = false;
        b.request(`/api/explore/space/${encodeURIComponent(guildId)}/emojis`)
            .then((data) => {
                if (artPicker.guildId !== guildId) return;
                const list = (key) => (data && Array.isArray(data[key]) ? data[key] : []).map(normalizeArt).filter(Boolean);
                artPicker.lists = { emoji: list("emojis"), sticker: list("stickers") };
            })
            .catch((error) => {
                console.warn("[ExploreRooms] emoji/sticker list failed", error);
                if (artPicker.guildId === guildId) artPicker.error = true;
            })
            .finally(() => {
                if (artPicker.guildId !== guildId) return;
                artPicker.loading = false;
                renderPanel();
            });
    }

    const pickerList = () => (artPicker.lists ? artPicker.lists[artPicker.kind] || [] : null);

    function renderArtPicker(grid) {
        const sticker = artPicker.kind === "sticker";
        const back = document.createElement("button");
        back.id = "ed-art-back";
        back.textContent = tr("← 回到家具");
        back.style.cssText = `${BUTTON_STYLE};grid-column:1 / -1`;
        back.onclick = () => {
            closeArtPicker();
            renderPanel();
        };
        grid.appendChild(back);
        const note = (text) => {
            const div = document.createElement("div");
            div.textContent = text;
            div.style.cssText = "grid-column:1 / -1;font-size:12px;opacity:0.75;padding:6px 2px;line-height:1.5";
            grid.appendChild(div);
        };
        const list = pickerList();
        if (artPicker.loading && !list) return note(sticker ? tr("貼圖載入中…") : tr("表情符號載入中…"));
        if (artPicker.error) {
            return note(sticker ? tr("貼圖載入失敗，回到家具再點一次海報試試") : tr("表情符號載入失敗，回到家具再點一次掛畫試試"));
        }
        if (!list || !list.length) {
            return note(sticker ? tr("這個伺服器還沒有能貼的貼圖") : tr("這個伺服器還沒有大家都能用的自訂表情符號"));
        }
        for (const art of list) {
            const label = sticker ? art.name : `:${art.name}:`;
            const button = document.createElement("button");
            button.dataset[artPicker.kind] = art.id; // data-emoji／data-sticker
            button.title = label;
            button.style.cssText = `height:${sticker ? 52 : 44}px;border-radius:8px;padding:0;border:2px solid transparent;background:rgba(255,255,255,0.1);cursor:pointer;display:flex;align-items:center;justify-content:center`;
            const img = document.createElement("img");
            img.src = artUrl(artPicker.kind, space.guildId, art.id);
            img.alt = label;
            img.loading = "lazy";
            img.style.cssText = `width:${sticker ? 42 : 30}px;height:${sticker ? 42 : 30}px;object-fit:contain;pointer-events:none`;
            button.appendChild(img);
            button.onclick = () => {
                closeArtPicker();
                selectTool({ type: "place", itemId: artPicker.itemId, art: { id: art.id, name: art.name } });
                hint(sticker
                    ? tr("點牆面把「{name}」貼上去", { name: art.name })
                    : tr("點牆面把 :{name}: 掛上去", { name: art.name }));
            };
            grid.appendChild(button);
        }
    }

    function renderGrid() {
        const grid = document.getElementById("ed-grid");
        grid.textContent = "";
        if (artPicker.open) {
            renderArtPicker(grid);
            return;
        }
        let souvenirTab = false;
        let skipped = false;
        for (const item of catalog.items.values()) {
            if (item.category !== category) continue;
            if (!fitsHere(item)) {
                skipped = true;
                continue;
            }
            if (isSouvenir(item)) {
                souvenirTab = true;
                grid.appendChild(souvenirTile(item, true));
                continue;
            }
            const selected = Boolean(tool && tool.type === "place" && tool.itemId === item.id);
            const locked = !isUnlocked(item);
            const button = itemTile(item, locked, selected);
            button.title = locked ? lockedTitle(item) : tr(item.name);
            button.onclick = locked
                ? () => hint(button.title)
                : item.art
                    ? () => (selected ? selectTool(null) : openArtPicker(item)) // 掛畫、海報：先選圖
                    : () => selectTool(selected ? null : { type: "place", itemId: item.id });
            grid.appendChild(button);
        }
        if (skipped) {
            const note = document.createElement("div");
            note.id = "ed-home-note";
            note.textContent = tr("共同成長解鎖的家具、掛畫、海報、語音看板和自動風琴只能擺在伺服器空間");
            note.style.cssText = "grid-column:1 / -1;font-size:11px;opacity:0.72;padding:4px 2px;line-height:1.5";
            grid.appendChild(note);
        }
        if (souvenirTab) {
            const note = document.createElement("div");
            note.id = "ed-souvenir-note";
            note.textContent = tr("紀念品是你自己的：拿到之後，每個你能佈置的空間都可以各擺一件");
            note.style.cssText = "grid-column:1 / -1;font-size:11px;opacity:0.72;padding:4px 2px;line-height:1.5";
            grid.appendChild(note);
        }
    }

    function renderPanel() {
        const shell = document.getElementById("explore-decor-shell");
        if (!shell) return;
        const panel = document.getElementById("ed-panel");
        panel.style.transform = panelOpen ? "translateX(0)" : "translateX(-12px)";
        panel.style.opacity = panelOpen ? "1" : "0";
        panel.style.pointerEvents = panelOpen ? "auto" : "none";
        const removeOnly = !canDecorate();
        document.getElementById("ed-launcher").title = removeOnly ? tr("🧹 收回") : isHome() ? tr("佈置房間") : tr("佈置空間");
        if (!panelOpen) return;

        const decor = space.decor || {};
        document.getElementById("ed-title").textContent = removeOnly ? tr("🧹 收回") : isHome() ? tr("🪑 佈置房間") : tr("🪑 佈置空間");
        document.getElementById("ed-count").textContent = decor.can_manage
            ? tr("{count} / {limit} 件", { count: space.objects.size, limit: decor.space_limit })
            : tr("你放了 {count} / {limit} 件", { count: myObjectCount(), limit: decor.member_limit });

        const remove = document.getElementById("ed-remove");
        const removing = Boolean(tool && tool.type === "remove");
        remove.textContent = tr("🧹 收回");
        remove.style.background = removing ? "rgba(255,120,92,0.5)" : "rgba(255,255,255,0.12)";
        const move = document.getElementById("ed-move");
        move.style.display = removeOnly ? "none" : "";
        document.getElementById("ed-tabs").style.display = removeOnly ? "none" : "flex";
        document.getElementById("ed-grid").style.display = removeOnly ? "none" : "grid";
        const moving = Boolean(tool && tool.type === "move");
        move.textContent = tr("✋ 移動");
        move.style.background = moving ? "rgba(120,180,255,0.5)" : "rgba(255,255,255,0.12)";
        const carried = carriedObject();

        let status = removeOnly ? tr("🧹 收回") : tr("選一件家具開始擺放");
        if (removing) status = tr("點一下要收回的物件");
        else if (carried) {
            const item = itemOf(carried);
            status = tr("移動：{name}（點新的位置，點原位放回）", { name: item ? tr(item.name) : "" });
        } else if (moving) status = tr("點一下要移動的物件");
        else if (artPicker.open) {
            status = artPicker.kind === "sticker" ? tr("選一張要貼上去的貼圖") : tr("選一個要掛上去的表情符號");
        } else if (tool && tool.art) {
            const item = catalog && catalog.items.get(tool.itemId);
            status = item && item.art === "sticker"
                ? tr("貼上「{name}」（點牆面）", { name: tool.art.name })
                : tr("掛上 :{name}:（點牆面）", { name: tool.art.name });
        }
        else if (tool && catalog && catalog.items.get(tool.itemId)) {
            status = tr("擺放：{name}（點地圖）", { name: tr(catalog.items.get(tool.itemId).name) });
        }
        document.getElementById("ed-tool").textContent = status;

        const memberRow = document.getElementById("ed-member-row");
        memberRow.style.display = decor.can_manage && !isHome() ? "flex" : "none";
        document.getElementById("ed-member").checked = Boolean(decor.member_decor);
        document.getElementById("ed-member-label").textContent =
            tr("開放成員佈置（每人最多 {count} 件）", { count: decor.member_limit });

        if (removeOnly) {
            renderGrowth();
            return;
        }
        if (!catalog) {
            document.getElementById("ed-tabs").textContent = "";
            document.getElementById("ed-grid").textContent = tr("家具目錄載入中…");
            renderGrowth();
            return;
        }
        renderTabs();
        renderGrid();
        renderGrowth();
    }

    /** 佈置面板上方的共同成長進度。 */
    function renderGrowth() {
        const row = document.getElementById("ed-growth");
        if (!row || !panelOpen) return;
        row.style.display = space.growth && hasLocks() ? "block" : "none";
        if (row.style.display !== "none") fillGrowth("ed");
    }

    /** 進度列的內容：目前累積幾小時、離下一件還差多少。 */
    function fillGrowth(prefix) {
        const minutes = growthMinutes();
        document.getElementById(`${prefix}-growth-text`).textContent =
            tr("🌱 大家在這裡待了 {hours} 小時", { hours: formatHours(minutes) });
        const next = nextUnlock();
        const detail = document.getElementById(`${prefix}-growth-next`);
        const bar = document.getElementById(`${prefix}-growth-bar`);
        if (!next) {
            detail.textContent = tr("所有家具都解鎖了");
            bar.style.width = "100%";
            return;
        }
        detail.textContent = tr("下一件「{name}」還差 {hours} 小時", {
            name: tr(next.name),
            hours: formatHours(next.unlock * 60 - minutes, true),
        });
        // 從上一個門檻量到下一個門檻
        let previous = 0;
        for (const item of catalog.items.values()) {
            if (item.unlock && isUnlocked(item)) previous = Math.max(previous, item.unlock * 60);
        }
        const ratio = (minutes - previous) / Math.max(1, next.unlock * 60 - previous);
        bar.style.width = `${Math.round(Math.max(0.02, Math.min(1, ratio)) * 100)}%`;
    }

    // --- 成長卡片（沒有佈置權限的人看共同成長用；只能看，不能擺） ---

    const canViewGrowth = () => Boolean(isSpaceActive() && !canOpenPanel() && space.growth && hasLocks());

    function ensureGrowthCard() {
        let shell = document.getElementById("explore-growth-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-growth-shell";
        shell.style.cssText = DOCK_SHELL_STYLE;
        shell.innerHTML = `
<div id="eg-panel" style="${DOCK_PANEL_STYLE};width:280px">
  <div id="eg-title" style="font-weight:700;font-size:13px;margin-bottom:8px"></div>
  <div style="margin-bottom:9px;font-size:11px">${growthRowHtml("eg")}
  </div>
  <div id="eg-grid" style="display:grid;grid-template-columns:repeat(5, 1fr);gap:6px"></div>
  <div id="eg-about" style="font-size:11px;opacity:0.72;margin-top:8px;line-height:1.5"></div>
  <div id="eg-souvenir-title" style="font-weight:700;font-size:12px;margin:12px 0 6px"></div>
  <div id="eg-souvenirs" style="display:grid;grid-template-columns:repeat(5, 1fr);gap:6px"></div>
</div>
<button id="eg-launcher" style="${DOCK_LAUNCHER_STYLE}">
  <span style="${DOCK_ICON_STYLE}">🌱</span>
</button>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("eg-launcher").onclick = () => (growthOpen ? closeGrowthCard() : openGrowthCard());
        return shell;
    }

    function openGrowthCard() {
        if (!canViewGrowth()) return;
        const b = bridge();
        if (b && typeof b.closeEditor === "function") b.closeEditor();
        growthOpen = true;
        renderGrowthCard();
    }

    function closeGrowthCard() {
        if (!growthOpen) return;
        growthOpen = false;
        renderGrowthCard();
    }

    /** 進度列加上所有要解鎖的家具（依門檻排）；點一格只會說明，不會拿起來。 */
    function renderGrowthCard() {
        const shell = document.getElementById("explore-growth-shell");
        if (!shell) return;
        const panel = document.getElementById("eg-panel");
        panel.style.transform = growthOpen ? "translateX(0)" : "translateX(-12px)";
        panel.style.opacity = growthOpen ? "1" : "0";
        panel.style.pointerEvents = growthOpen ? "auto" : "none";
        document.getElementById("eg-launcher").title = tr("空間成長");
        if (!growthOpen || !catalog) return;

        document.getElementById("eg-title").textContent = tr("空間成長");
        fillGrowth("eg");
        document.getElementById("eg-about").textContent =
            tr("大家一起在這裡的時間會累積起來，解鎖新家具給能佈置的人擺放");
        const grid = document.getElementById("eg-grid");
        grid.textContent = "";
        const items = [...catalog.items.values()].filter((item) => item.unlock).sort((a, b) => a.unlock - b.unlock);
        for (const item of items) {
            const locked = !isUnlocked(item);
            const button = itemTile(item, locked, false);
            button.title = locked ? lockedTitle(item) : tr("「{name}」已經解鎖了", { name: tr(item.name) });
            button.onclick = () => hint(button.title);
            grid.appendChild(button);
        }
        // 自己的紀念品：這裡不能佈置，只能看收藏和取得方式
        const souvenirs = souvenirItems();
        document.getElementById("eg-souvenir-title").textContent = souvenirs.length
            ? tr("🎁 你的紀念品（{count} / {total}）", { count: souvenirs.filter(ownsSouvenir).length, total: souvenirs.length })
            : "";
        const shelf = document.getElementById("eg-souvenirs");
        shelf.textContent = "";
        for (const item of souvenirs) shelf.appendChild(souvenirTile(item, false));
    }

    function refreshGrowthCard() {
        const visible = canViewGrowth();
        if (!visible && !document.getElementById("explore-growth-shell")) return;
        const shell = ensureGrowthCard();
        if (!visible) growthOpen = false;
        const display = visible ? "block" : "none";
        if (shell.style.display !== display) {
            shell.style.display = display;
            const b = bridge();
            if (b && typeof b.layoutDock === "function") b.layoutDock();
        }
        renderGrowthCard();
    }

    function refresh() {
        refreshGrowthCard();
        const visible = isSpaceActive() && canOpenPanel();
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

    // --- 留言簿面板（DOM，畫面中央；背景點一下就關掉） ---

    const PAPER = "#f6ecd6";
    const INK = "#3b2a1a";

    function ensureBoardPanel() {
        let shell = document.getElementById("explore-board-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-board-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:9998;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="eb-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.35)"></div>
<div id="eb-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:360px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);display:flex;flex-direction:column;background:linear-gradient(135deg, rgba(58,40,24,0.97), rgba(92,64,38,0.95));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.12);box-sizing:border-box">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
    <span id="eb-title" style="font-weight:700;font-size:15px"></span>
    <button id="eb-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px">✕</button>
  </div>
  <div id="eb-sub" style="font-size:11px;opacity:0.75;margin:4px 0 10px;line-height:1.5"></div>
  <div id="eb-list" style="flex:1;min-height:60px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;scrollbar-width:thin;padding-right:2px"></div>
  <div id="eb-compose" style="margin-top:10px">
    <textarea id="eb-input" rows="2" style="width:100%;box-sizing:border-box;resize:none;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.25);color:#fff;padding:8px;font-size:13px;font-family:inherit"></textarea>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px">
      <span id="eb-status" style="font-size:11px;color:#ffcf8a;flex:1;min-width:0"></span>
      <span id="eb-counter" style="font-size:11px;opacity:0.7"></span>
      <button id="eb-send" style="${BUTTON_STYLE};background:rgba(255,207,138,0.35);font-size:13px"></button>
    </div>
  </div>
</div>`;
        document.body.appendChild(shell);

        // 面板上的操作不要穿透到遊戲（TouchInput 在 document 上監聽）
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "contextmenu", "wheel", "click"]) {
            shell.addEventListener(name, (event) => event.stopPropagation());
        }
        shell.addEventListener("mousedown", (event) => {
            if (event.target && event.target.tagName !== "TEXTAREA") event.preventDefault();
        });
        document.getElementById("eb-backdrop").onclick = () => closeBoard();
        document.getElementById("eb-close").onclick = () => closeBoard();
        document.getElementById("eb-send").onclick = () => sendNote();

        const input = document.getElementById("eb-input");
        // 打字時不要讓遊戲收到按鍵（WASD、Enter、Esc）
        for (const name of ["keydown", "keyup", "keypress"]) {
            input.addEventListener(name, (event) => {
                event.stopPropagation();
                if (name !== "keydown") return;
                if (event.key === "Escape") closeBoard();
                // 輸入法選字時的 Enter 不算送出
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    sendNote();
                }
            });
        }
        input.addEventListener("input", () => {
            board.revision++;
            renderCounter();
        });
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (board.open && event.key === "Escape") {
                closeBoard();
                Input.clear();
            }
        });
        return shell;
    }

    function formatNoteTime(ts) {
        const locale = window.ExploreI18n ? window.ExploreI18n.locale() : undefined;
        try {
            return new Date(ts * 1000).toLocaleString(locale, {
                month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
            });
        } catch (error) {
            return "";
        }
    }

    function noteCard(note, rights) {
        const card = document.createElement("div");
        card.dataset.note = String(note.id);
        card.style.cssText = `background:${PAPER};color:${INK};border-radius:8px;padding:8px 10px;box-shadow:0 2px 6px rgba(0,0,0,0.25)`;
        const head = document.createElement("div");
        head.style.cssText = "display:flex;align-items:baseline;gap:6px;margin-bottom:3px";
        const name = document.createElement("span");
        name.textContent = note.name;
        name.style.cssText = "font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0";
        const time = document.createElement("span");
        time.textContent = formatNoteTime(note.ts);
        time.style.cssText = "font-size:10px;opacity:0.6;white-space:nowrap;flex:1";
        head.append(name, time);
        if (isMyNote(note) || rights.can_manage) {
            const remove = document.createElement("button");
            remove.className = "eb-remove";
            remove.textContent = tr("刪除");
            remove.style.cssText = `border:none;background:rgba(59,42,26,0.12);color:${INK};border-radius:6px;padding:1px 7px;font-size:11px;cursor:pointer;white-space:nowrap`;
            // 按兩次才刪：第一次變成「確定刪除？」，三秒內再按一次
            remove.onclick = () => {
                if (remove.dataset.armed) {
                    emit("note_remove", { id: note.id });
                    return;
                }
                remove.dataset.armed = "1";
                remove.textContent = tr("確定刪除？");
                remove.style.background = "rgba(200,60,40,0.85)";
                remove.style.color = "#fff";
                setTimeout(() => {
                    if (!remove.isConnected) return;
                    delete remove.dataset.armed;
                    remove.textContent = tr("刪除");
                    remove.style.background = "rgba(59,42,26,0.12)";
                    remove.style.color = INK;
                }, 3000);
            };
            head.appendChild(remove);
        }
        const text = document.createElement("div");
        text.textContent = note.text;
        text.style.cssText = "font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word";
        card.append(head, text);
        return card;
    }

    function renderCounter() {
        const input = document.getElementById("eb-input");
        const counter = document.getElementById("eb-counter");
        if (!input || !counter) return;
        const max = Number((board.rights && board.rights.max_length) || 140);
        counter.textContent = `${input.value.length} / ${max}`;
    }

    function renderComposer() {
        const send = document.getElementById("eb-send");
        if (!send) return;
        send.textContent = board.sending ? tr("送出中…") : tr("留言");
        send.disabled = board.sending;
        send.style.opacity = board.sending ? "0.6" : "1";
        document.getElementById("eb-status").textContent = board.status || "";
        renderCounter();
    }

    function renderBoard() {
        if (!board.open && !document.getElementById("explore-board-shell")) return;
        const shell = ensureBoardPanel();
        shell.style.display = board.open ? "block" : "none";
        if (!board.open) return;

        const rights = board.rights || {};
        document.getElementById("eb-title").textContent = tr("📖 留言簿");
        const sub = [];
        if (rights.can_post) {
            sub.push(tr("留下給之後來的人看的話。每人最多 {count} 則。", { count: rights.per_user }));
            if (rights.bridged) sub.push(tr("新留言也會貼到這個伺服器的 Discord 聊天頻道。"));
        } else {
            sub.push(tr("只有伺服器成員可以留言，訪客可以看。"));
        }
        document.getElementById("eb-sub").textContent = sub.join(" ");

        const list = document.getElementById("eb-list");
        list.textContent = "";
        if (!board.notes.length) {
            const empty = document.createElement("div");
            empty.textContent = tr("還沒有人留言。");
            empty.style.cssText = "font-size:12px;opacity:0.7;text-align:center;padding:16px 0";
            list.appendChild(empty);
        }
        // 新的在上面
        for (let i = board.notes.length - 1; i >= 0; i--) list.appendChild(noteCard(board.notes[i], rights));

        document.getElementById("eb-compose").style.display = rights.can_post ? "block" : "none";
        const input = document.getElementById("eb-input");
        input.maxLength = Number(rights.max_length || 140);
        input.placeholder = tr("寫點什麼…（Enter 送出）");
        renderComposer();
    }

    // --- 自動風琴的曲目卡片（DOM，畫面中央；背景點一下就關掉） ---

    function ensureJukeboxCard() {
        let shell = document.getElementById("explore-jukebox-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-jukebox-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:9998;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="ej-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.35)"></div>
<div id="ej-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:320px;max-width:calc(100vw - 32px);background:linear-gradient(135deg, rgba(46,26,12,0.97), rgba(96,56,22,0.95));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.45);border:1px solid rgba(255,214,140,0.22);box-sizing:border-box">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
    <span id="ej-title" style="font-weight:700;font-size:15px"></span>
    <button id="ej-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px">✕</button>
  </div>
  <div id="ej-song" style="display:none;gap:10px;align-items:center;margin-top:12px">
    <div style="width:56px;height:56px;border-radius:10px;flex:none;background:rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;overflow:hidden">
      <img id="ej-thumb" alt="" style="width:100%;height:100%;object-fit:cover;display:none">
      <span id="ej-thumb-icon" style="font-size:24px">🎵</span>
    </div>
    <div style="min-width:0;flex:1">
      <div id="ej-song-title" style="font-weight:700;font-size:14px;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word"></div>
      <div id="ej-song-author" style="font-size:12px;opacity:0.75;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
      <div id="ej-song-status" style="font-size:11px;margin-top:4px;color:#ffd98a"></div>
    </div>
  </div>
  <div id="ej-about" style="font-size:12px;opacity:0.8;line-height:1.55;margin-top:12px"></div>
  <div id="ej-actions" style="display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px"></div>
</div>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("ej-backdrop").onclick = () => closeJukebox();
        document.getElementById("ej-close").onclick = () => closeJukebox();
        const thumb = document.getElementById("ej-thumb");
        thumb.onerror = () => {
            thumb.style.display = "none";
            document.getElementById("ej-thumb-icon").style.display = "inline";
        };
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (jukebox.open && event.key === "Escape") {
                closeJukebox();
                Input.clear();
            }
        });
        return shell;
    }

    /** 和 Yee 在同一個語音頻道（就是這個伺服器的）：可以打開原本的音樂播放器。 */
    function canOpenPlayer() {
        const b = bridge();
        return Boolean(b && typeof b.canOpenMusicPlayer === "function" && b.canOpenMusicPlayer(space.guildId));
    }

    function jukeboxButton(label, onClick) {
        const button = document.createElement("button");
        button.textContent = label;
        button.style.cssText = `${BUTTON_STYLE};font-size:13px;padding:5px 12px;background:rgba(255,214,140,0.28)`;
        button.onclick = onClick;
        return button;
    }

    function renderJukebox() {
        if (!jukebox.open && !document.getElementById("explore-jukebox-shell")) return;
        const shell = ensureJukeboxCard();
        shell.style.display = jukebox.open ? "block" : "none";
        if (!jukebox.open) return;

        const song = jukebox.song;
        document.getElementById("ej-title").textContent = tr("🎵 自動風琴");
        document.getElementById("ej-song").style.display = song ? "flex" : "none";
        const actions = document.getElementById("ej-actions");
        actions.textContent = "";
        const about = document.getElementById("ej-about");
        if (!song) {
            about.textContent = tr("Yee 在這個伺服器的語音頻道播放音樂時，風琴會跟著演奏，曲名會顯示在上面。");
            return;
        }

        const thumb = document.getElementById("ej-thumb");
        const thumbIcon = document.getElementById("ej-thumb-icon");
        thumbIcon.textContent = song.radio ? "📻" : "🎵";
        if (song.thumbnail) {
            if (thumb.getAttribute("src") !== song.thumbnail) thumb.src = song.thumbnail;
            thumb.style.display = "block";
            thumbIcon.style.display = "none";
        } else {
            thumb.removeAttribute("src");
            thumb.style.display = "none";
            thumbIcon.style.display = "inline";
        }
        document.getElementById("ej-song-title").textContent = song.title || tr("（沒有曲名）");
        document.getElementById("ej-song-author").textContent = song.author;
        document.getElementById("ej-song-status").textContent = song.paused
            ? tr("⏸ 暫停中")
            : song.radio ? tr("📻 電台播放中") : tr("♪ 演奏中");

        const b = bridge();
        if (canOpenPlayer()) {
            about.textContent = tr("你和 Yee 在同一個語音頻道，可以用播放器暫停、跳過或推薦歌曲。");
            actions.appendChild(jukeboxButton(tr("🎛️ 打開播放器"), () => {
                closeJukebox();
                if (b && typeof b.openMusicPlayer === "function") b.openMusicPlayer();
            }));
        } else {
            about.textContent = tr("加入 Yee 所在的語音頻道，就能一起聽，也能用播放器控制。");
        }
        if (song.url && b && typeof b.openLink === "function") {
            actions.appendChild(jukeboxButton(tr("🔗 開啟連結"), () => b.openLink(song.url)));
        }
    }

    // --- 門牌卡片（DOM，畫面中央；背景點一下就關掉） ---

    function ensureDoorCard() {
        let shell = document.getElementById("explore-door-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-door-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:9998;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="ex-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.35)"></div>
<div id="ex-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:330px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);display:flex;flex-direction:column;background:linear-gradient(135deg, rgba(58,38,20,0.97), rgba(104,70,38,0.95));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.45);border:1px solid rgba(255,228,170,0.2);box-sizing:border-box">
  <div style="display:flex;align-items:center;gap:10px">
    <div style="width:44px;height:44px;border-radius:12px;flex:none;background:rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;overflow:hidden">
      <img id="ex-icon" alt="" style="width:100%;height:100%;object-fit:cover;display:none">
      <span id="ex-icon-fallback" style="font-size:22px">🏠</span>
    </div>
    <div style="min-width:0;flex:1">
      <div id="ex-name" style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
      <div id="ex-kind" style="font-size:11px;opacity:0.72;margin-top:2px"></div>
    </div>
    <button id="ex-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px;align-self:flex-start">✕</button>
  </div>
  <div id="ex-heading" style="font-size:12px;font-weight:700;margin:14px 0 6px;color:#ffe1a6"></div>
  <div id="ex-list" style="flex:1;min-height:30px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;scrollbar-width:thin"></div>
  <div id="ex-note" style="font-size:11px;opacity:0.75;line-height:1.5;margin-top:8px"></div>
  <label id="ex-hide-row" style="display:flex;align-items:flex-start;gap:6px;font-size:12px;margin-top:12px;cursor:pointer;line-height:1.45">
    <input id="ex-hide" type="checkbox" style="margin:2px 0 0">
    <span><span id="ex-hide-label"></span><br><span id="ex-hide-help" style="font-size:10px;opacity:0.65"></span></span>
  </label>
  <div id="ex-status" style="font-size:11px;color:#ffcf8a;min-height:0;margin-top:4px"></div>
</div>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("ex-backdrop").onclick = () => closeDoorCard();
        document.getElementById("ex-close").onclick = () => closeDoorCard();
        document.getElementById("ex-hide").onchange = (event) => setVisitsHidden(event.target.checked);
        const icon = document.getElementById("ex-icon");
        icon.onerror = () => {
            icon.style.display = "none";
            document.getElementById("ex-icon-fallback").style.display = "inline";
        };
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (doorCard.open && event.key === "Escape") {
                closeDoorCard();
                Input.clear();
            }
        });
        return shell;
    }

    function visitorRow(member, present) {
        const row = document.createElement("div");
        row.dataset.visitor = member.userId;
        row.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;gap:8px;background:rgba(0,0,0,0.18);border-radius:8px;padding:5px 9px";
        const name = document.createElement("span");
        name.textContent = member.name || "?";
        name.style.cssText = "font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0";
        const when = document.createElement("span");
        when.className = "ex-when";
        when.textContent = present ? tr("在這裡") : formatAgo(member.ts);
        when.style.cssText = `font-size:11px;white-space:nowrap;${present ? "color:#9ff5b0;font-weight:700" : "opacity:0.7"}`;
        row.append(name, when);
        return row;
    }

    function renderDoorCard() {
        if (!doorCard.open && !document.getElementById("explore-door-shell")) return;
        const shell = ensureDoorCard();
        shell.style.display = doorCard.open ? "block" : "none";
        if (!doorCard.open) return;

        const server = space.server || { name: "", iconUrl: "", isPublic: false };
        document.getElementById("ex-name").textContent = server.name;
        document.getElementById("ex-kind").textContent = isHome()
            ? (space.home && space.home.isOwner ? tr("你的個人房間：只有你能佈置") : tr("個人房間：只有主人能佈置"))
            : server.isPublic ? tr("公開空間：其他伺服器的人也能來參觀") : tr("成員限定的空間");
        const icon = document.getElementById("ex-icon");
        const fallback = document.getElementById("ex-icon-fallback");
        if (server.iconUrl) {
            if (icon.getAttribute("src") !== server.iconUrl) icon.src = server.iconUrl;
            icon.style.display = "block";
            fallback.style.display = "none";
        } else {
            icon.removeAttribute("src");
            icon.style.display = "none";
            fallback.style.display = "inline";
        }

        const list = document.getElementById("ex-list");
        list.textContent = "";
        const note = document.getElementById("ex-note");
        document.getElementById("ex-hide-row").style.display = isHome() ? "none" : "flex";
        if (isHome()) {
            document.getElementById("ex-heading").textContent = tr("🔑 誰能來");
            note.textContent = tr("和房間主人一起開著這個 Activity 的人都能來，房間不會出現在公開目錄裡。從大廳的房間門可以回到自己的房間。");
            document.getElementById("ex-status").textContent = "";
            return;
        }
        const visits = space.visits || normalizeVisits({});
        document.getElementById("ex-heading").textContent =
            tr("👣 最近 {days} 天來過的人", { days: visits.keepDays });
        if (!visits.canSee) {
            note.textContent = tr("你是來參觀的訪客。最近來過的人只有這個伺服器的成員看得到。");
        } else {
            const present = presentUserIds();
            for (const member of visits.members) list.appendChild(visitorRow(member, present.has(member.userId)));
            if (!visits.members.length) {
                const empty = document.createElement("div");
                empty.textContent = doorCard.loading ? tr("載入中…") : tr("最近還沒有其他成員來過。");
                empty.style.cssText = "font-size:12px;opacity:0.7;padding:6px 0";
                list.appendChild(empty);
            }
            const extra = [];
            if (visits.more) extra.push(tr("還有 {count} 位成員也來過。", { count: visits.more }));
            if (visits.others) extra.push(tr("另外有 {count} 位其他伺服器的訪客來過。", { count: visits.others }));
            note.textContent = extra.join(" ");
        }

        const hide = document.getElementById("ex-hide");
        hide.checked = Boolean(visits.hidden);
        hide.disabled = doorCard.saving || !space.visits;
        document.getElementById("ex-hide-label").textContent = tr("不要把我列進最近來過的人");
        document.getElementById("ex-hide-help").textContent = visits.hidden
            ? tr("你不會出現在任何空間的名單裡，Discord 的狀態訊息也只算人數。")
            : tr("勾選後會刪掉你在所有空間的到訪紀錄，Discord 的狀態訊息也不會顯示你的名字。");
        document.getElementById("ex-status").textContent = doorCard.status || "";
    }

    // --- 語音看板的卡片（DOM，畫面中央；背景點一下就關掉） ---

    function ensureVoiceCard() {
        let shell = document.getElementById("explore-voice-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-voice-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:9998;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="ev-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.35)"></div>
<div id="ev-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:330px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);display:flex;flex-direction:column;background:linear-gradient(135deg, rgba(24,34,44,0.97), rgba(40,58,72,0.95));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.45);border:1px solid rgba(160,210,255,0.2);box-sizing:border-box">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
    <span id="ev-title" style="font-weight:700;font-size:15px"></span>
    <button id="ev-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px">✕</button>
  </div>
  <div id="ev-list" style="flex:1;min-height:30px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;margin-top:10px;scrollbar-width:thin"></div>
  <div id="ev-note" style="font-size:11px;opacity:0.75;line-height:1.5;margin-top:8px"></div>
  <label id="ev-toggle-row" style="display:none;align-items:flex-start;gap:6px;font-size:12px;margin-top:12px;cursor:pointer;line-height:1.45">
    <input id="ev-toggle" type="checkbox" style="margin:2px 0 0">
    <span><span id="ev-toggle-label"></span><br><span id="ev-toggle-help" style="font-size:10px;opacity:0.65"></span></span>
  </label>
</div>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("ev-backdrop").onclick = () => closeVoiceCard();
        document.getElementById("ev-close").onclick = () => closeVoiceCard();
        document.getElementById("ev-toggle").onchange = (event) => setVoiceBoardEnabled(event.target.checked);
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (voiceBoard.open && event.key === "Escape") {
                closeVoiceCard();
                Input.clear();
            }
        });
        return shell;
    }

    function voiceMemberRow(member, present) {
        const row = document.createElement("div");
        row.dataset.voiceMember = member.userId;
        row.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;gap:8px;background:rgba(0,0,0,0.2);border-radius:8px;padding:5px 9px";
        const name = document.createElement("span");
        name.textContent = member.name || "?";
        name.style.cssText = "font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0";
        const tags = document.createElement("span");
        tags.className = "ev-tags";
        tags.style.cssText = "font-size:11px;white-space:nowrap;display:flex;gap:6px;align-items:baseline";
        if (present) {
            const here = document.createElement("span");
            here.textContent = tr("在這裡");
            here.style.cssText = "color:#9ff5b0;font-weight:700";
            tags.appendChild(here);
        }
        if (member.deafened || member.muted) {
            const icon = document.createElement("span");
            icon.textContent = member.deafened ? "🎧✕" : "🔇";
            icon.title = member.deafened ? tr("拒聽") : tr("靜音");
            icon.style.opacity = "0.8";
            tags.appendChild(icon);
        }
        row.append(name, tags);
        return row;
    }

    function renderVoiceCard() {
        if (!voiceBoard.open && !document.getElementById("explore-voice-shell")) return;
        const shell = ensureVoiceCard();
        shell.style.display = voiceBoard.open ? "block" : "none";
        if (!voiceBoard.open) return;

        const info = voiceBoard.info;
        document.getElementById("ev-title").textContent = tr("🔊 語音看板");
        const list = document.getElementById("ev-list");
        list.textContent = "";
        const note = document.getElementById("ev-note");
        const decor = space.decor || {};
        const enabled = info ? info.enabled : decor.voice_board !== false;
        const notes = [];
        if (!info && enabled) {
            notes.push(tr("載入中…"));
        } else if (!enabled) {
            notes.push(tr("管理員關閉了語音看板。"));
        } else if (!info.visible) {
            notes.push(tr("你是來參觀的訪客。誰在語音頻道只有這個伺服器的成員看得到。"));
        } else {
            const present = presentUserIds();
            const me = myUserId();
            if (me) present.add(String(me));
            for (const channel of info.channels) {
                const heading = document.createElement("div");
                heading.dataset.voiceChannel = channel.id;
                heading.textContent = tr("🔊 {name}（{count} 人）", { name: channel.name, count: channel.members.length + channel.more });
                heading.style.cssText = "font-size:12px;font-weight:700;color:#bfe3ff;margin:6px 0 2px";
                list.appendChild(heading);
                for (const member of channel.members) list.appendChild(voiceMemberRow(member, present.has(member.userId)));
                if (channel.more) {
                    const more = document.createElement("div");
                    more.textContent = tr("還有 {count} 人", { count: channel.more });
                    more.style.cssText = "font-size:11px;opacity:0.7;padding:2px 9px";
                    list.appendChild(more);
                }
            }
            if (!info.channels.length) notes.push(tr("現在沒有人在你看得到的語音頻道。"));
            if (info.moreChannels) notes.push(tr("另外還有 {count} 個語音頻道有人。", { count: info.moreChannels }));
            notes.push(tr("只列出你在 Discord 看得到的語音頻道；沒開這個遊戲的人也會列出。"));
        }
        note.textContent = notes.join(" ");

        const toggleRow = document.getElementById("ev-toggle-row");
        toggleRow.style.display = decor.can_manage ? "flex" : "none";
        const toggle = document.getElementById("ev-toggle");
        toggle.checked = enabled;
        toggle.disabled = voiceBoard.saving;
        document.getElementById("ev-toggle-label").textContent = tr("在看板上顯示誰在語音頻道（管理員）");
        document.getElementById("ev-toggle-help").textContent = enabled
            ? tr("關掉後看板只顯示「已關閉」，伺服器不會再傳送任何名字。")
            : tr("打開後，成員可以在看板上看到自己看得到的語音頻道裡有誰。");
    }

    window.ExploreRooms = Object.freeze({
        setSpace,
        visitRevision: () => doorCard.preferenceRevision,
        clear,
        refresh,
        onPlaced,
        onMoved,
        onRemoved,
        onSettings,
        onError,
        onSelfSeated,
        onSelfStood,
        onSeatError,
        onJoined,
        onNotePosted,
        onNoteRemoved,
        onNoteError,
        onSpaceGrowth,
        onSpaceMusic,
        onSpaceVoice,
        onSouvenir,
        closePanel,
        closeBoard,
        closeJukebox,
        closeDoorCard,
        closeVoiceCard,
        isCapturingInput,
        isModalOpen,
        isSeated,
        objectAtCell,
        // 冒煙測試與除錯用：模擬點地圖上的一格
        tapCell: (x, y) => handleMapTap(Number(x), Number(y)),
        seatAt: (x, y) => Boolean(seatAt(Number(x), Number(y))),
        boardAt: (x, y) => Boolean(boardAt(Number(x), Number(y))),
        jukeboxAt: (x, y) => Boolean(jukeboxAt(Number(x), Number(y))),
        doorPlateAt: (x, y) => doorPlateAt(Number(x), Number(y)),
        paintingAt: (x, y) => Boolean(paintingAt(Number(x), Number(y))),
        voiceBoardAt: (x, y) => Boolean(voiceBoardAt(Number(x), Number(y))),
        souvenirAt: (x, y) => Boolean(souvenirAt(Number(x), Number(y))),
        wallAt: (x, y) => isWallFace(Number(x), Number(y)),
        snapshot: () => ({
            guildId: space.guildId,
            kind: space.kind,
            plate: space.server ? space.server.name : null,
            souvenirs: [...ownedSouvenirs],
            souvenirToast: souvenirToast.last,
            objects: [...space.objects.values()].map((object) => ({ ...object })),
            decor: space.decor ? { ...space.decor } : null,
            growth: space.growth ? { ...space.growth } : null,
            panelOpen,
            growthOpen,
            tool: tool ? { ...tool } : null,
            catalogLoaded: Boolean(catalog),
            board: {
                open: board.open,
                notes: board.notes.map((note) => ({ ...note })),
                rights: board.rights ? { ...board.rights } : null,
                seen: board.seen,
                unread: hasUnread(),
                sending: board.sending,
                status: board.status,
            },
            artPicker: {
                open: artPicker.open,
                kind: artPicker.kind,
                loading: artPicker.loading,
                error: artPicker.error,
                count: pickerList() ? pickerList().length : null,
            },
            voice: {
                open: voiceBoard.open,
                saving: voiceBoard.saving,
                version: voiceBoard.version,
                info: voiceBoard.info ? JSON.parse(JSON.stringify(voiceBoard.info)) : null,
            },
            jukebox: {
                open: jukebox.open,
                song: jukebox.song ? { ...jukebox.song } : null,
            },
            door: {
                open: doorCard.open,
                tiles: doorCard.tiles,
                loading: doorCard.loading,
                saving: doorCard.saving,
                server: space.server ? { ...space.server } : null,
                visits: space.visits ? { ...space.visits, members: space.visits.members.map((m) => ({ ...m })) } : null,
            },
        }),
    });
})();
