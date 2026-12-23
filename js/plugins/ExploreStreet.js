//=============================================================================
// ExploreStreet.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 街：大廳的公開空間目錄與隨機拜訪的門
 * @author Yee Bot
 *
 * @command OpenDirectory
 * @text 公開空間目錄
 * @desc 打開大廳的看板：列出任何人都進得去的伺服器空間
 *
 * @command RandomVisit
 * @text 隨機拜訪
 * @desc 隨便挑一間別人的公開空間過去
 *
 * @command OpenHomes
 * @text 房間門
 * @desc 回自己的房間，或去同一個 Activity 裡其他人的房間
 *
 * @help
 * 「家 → 街 → 遠方」的「街」：在大廳逛別人的房間。
 *
 * - 看板（OpenDirectory）：列出公開、而且不用先加入伺服器的空間，現在有人的排前面。
 *   每一列有伺服器名稱與圖示、現在幾個人在、大家一起待了幾小時、最近 7 天來過幾位、吉祥物。
 *   按「前往」就過去；最上面的「🎲 隨便逛逛」和門一樣。
 * - 門（RandomVisit）：隨便挑一間別人的公開空間（不會挑到自己是成員的、也不會挑到現在所在的），
 *   現在有人的、最近有人來的比較容易被挑到（後端挑）。
 *
 * - 房間門（OpenHomes）：列出自己的個人房間，和同一個 Discord Activity 裡其他人的個人房間。
 *   誰能進由後端判斷（和主人在同一個 Activity 裡）；個人房間不會出現在公開目錄裡。
 *
 * 進到別人的空間就是一般的訪客：可以逛、坐、摸吉祥物，不能佈置；門牌與名單的隱私規則照舊。
 * 要排在 DiscordExplore 之後載入（用到 DiscordExploreBridge 的 request、enterSpace、hint）。
 */

(() => {
    "use strict";

    const PLUGIN_NAME = "ExploreStreet";
    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };
    const N_ = (source) => source;

    const MASCOT_EMOJI = { shiba: "🐕", cat: "🐈", dog: "🐶", pig: "🐷" };
    // 吉祥物沒取名時的預設名字（和 ExploreMascot.js 一樣）
    const MASCOT_NAMES = { shiba: N_("小柴"), cat: N_("煤球"), dog: N_("阿福"), pig: N_("嚕嚕") };
    const BUTTON_STYLE = "background:rgba(255,255,255,0.12);border:none;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px";

    const card = {
        open: false,
        mode: "directory", // "directory"（公開空間）| "homes"（房間門）
        loading: false,
        error: false,
        spaces: null, // [{ id, name, icon_url, is_member, inside, hours, recent, mascot }]
        homes: null, // [{ room, name, mine, inside }]
        shared: false, // 這次登入有確認到 Activity（沒有的話只能回自己的房間）
        busy: false, // 隨機拜訪等待回應中
        status: "",
    };

    const bridge = () => window.DiscordExploreBridge || null;

    function hint(text) {
        const b = bridge();
        if (b && typeof b.hint === "function") b.hint(text);
    }

    function currentGuildId() {
        const b = bridge();
        return b && typeof b.currentGuildId === "function" ? b.currentGuildId() : null;
    }

    function request(path) {
        const b = bridge();
        if (!b || typeof b.request !== "function") return Promise.reject(new Error("bridge not ready"));
        return b.request(path);
    }

    let navigation = 0;

    function invalidateNavigation() {
        navigation++;
        card.busy = false;
        card.loading = false;
    }

    function enterSpace(space) {
        const b = bridge();
        if (!b || typeof b.enterSpace !== "function" || !space || !space.id) return;
        closeCard();
        hint(tr("前往 {name}…", { name: space.name || space.id }));
        b.enterSpace(String(space.id));
    }

    // --- 隨機拜訪 ---

    function randomVisit() {
        if (card.busy) return;
        const generation = navigation;
        card.busy = true;
        card.status = "";
        renderCard();
        const from = currentGuildId();
        request(`/api/explore/directory/random${from && from !== "world" ? `?from=${encodeURIComponent(from)}` : ""}`)
            .then((data) => {
                if (generation !== navigation || currentGuildId() !== from) return;
                if (data && data.id) {
                    enterSpace({ id: String(data.id), name: data.name ? String(data.name) : "" });
                } else {
                    card.status = tr("現在沒有別人的公開空間可以逛。");
                    if (!card.open) hint(card.status);
                }
            })
            .catch((error) => {
                if (generation !== navigation) return;
                console.warn("[ExploreStreet] random visit failed", error);
                card.status = tr("沒有找到可以去的地方，請再試一次");
                if (!card.open) hint(card.status);
            })
            .finally(() => {
                if (generation !== navigation) return;
                card.busy = false;
                renderCard();
            });
    }

    // --- 看板（DOM，畫面中央；背景點一下就關掉） ---

    function shieldFromGame(shell) {
        for (const name of ["mousedown", "mouseup", "touchstart", "touchend", "contextmenu", "wheel", "click"]) {
            shell.addEventListener(name, (event) => event.stopPropagation());
        }
        shell.addEventListener("mousedown", (event) => event.preventDefault());
    }

    function ensureCard() {
        let shell = document.getElementById("explore-street-shell");
        if (shell) return shell;
        shell = document.createElement("div");
        shell.id = "explore-street-shell";
        shell.style.cssText = "position:fixed;inset:0;z-index:10001;display:none;font-family:sans-serif";
        shell.innerHTML = `
<div id="est-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,0.4)"></div>
<div id="est-panel" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:420px;max-width:calc(100vw - 32px);max-height:calc(100vh - 40px);display:flex;flex-direction:column;background:linear-gradient(160deg, rgba(24,28,52,0.97), rgba(52,40,72,0.96));color:#fff;border-radius:16px;padding:14px;box-shadow:0 18px 38px rgba(0,0,0,0.5);border:1px solid rgba(255,214,140,0.22);box-sizing:border-box">
  <div style="display:flex;align-items:flex-start;gap:8px">
    <div style="flex:1;min-width:0">
      <div id="est-title" style="font-weight:700;font-size:16px"></div>
      <div id="est-subtitle" style="font-size:11px;opacity:0.75;margin-top:2px"></div>
    </div>
    <button id="est-close" style="${BUTTON_STYLE};font-size:14px;padding:2px 9px">✕</button>
  </div>
  <button id="est-random" style="${BUTTON_STYLE};font-size:14px;padding:8px 10px;margin-top:10px;background:rgba(255,196,110,0.32)"></button>
  <div id="est-status" style="font-size:12px;color:#ffe3a1;margin-top:6px"></div>
  <div id="est-list" style="margin-top:8px;overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:6px;scrollbar-width:thin"></div>
  <div id="est-note" style="font-size:11px;opacity:0.7;line-height:1.5;margin-top:8px"></div>
</div>`;
        document.body.appendChild(shell);
        shieldFromGame(shell);
        document.getElementById("est-backdrop").onclick = () => closeCard();
        document.getElementById("est-close").onclick = () => closeCard();
        document.getElementById("est-random").onclick = () => randomVisit();
        // 選單被停用時 isMenuCalled 不會被呼叫，Esc 也要能關
        document.addEventListener("keydown", (event) => {
            if (card.open && event.key === "Escape") {
                closeCard();
                Input.clear();
            }
        });
        return shell;
    }

    function chip(text, color) {
        const span = document.createElement("span");
        span.textContent = text;
        span.style.cssText = `font-size:11px;background:${color || "rgba(255,255,255,0.1)"};border-radius:8px;padding:2px 7px;white-space:nowrap`;
        return span;
    }

    function spaceRow(space, here) {
        const row = document.createElement("div");
        row.dataset.space = space.id;
        row.style.cssText = "display:flex;align-items:center;gap:10px;background:rgba(0,0,0,0.22);border-radius:12px;padding:8px";
        const icon = document.createElement("div");
        icon.style.cssText = "width:40px;height:40px;flex:none;border-radius:12px;background:rgba(255,255,255,0.12) center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px";
        if (space.icon_url) icon.style.backgroundImage = `url("${String(space.icon_url).replace(/"/g, "")}")`;
        else icon.textContent = (space.name || "?").trim().charAt(0).toUpperCase() || "?";
        row.appendChild(icon);

        const info = document.createElement("div");
        info.style.cssText = "flex:1;min-width:0";
        const name = document.createElement("div");
        name.textContent = space.name || space.id;
        name.style.cssText = "font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
        info.appendChild(name);
        const chips = document.createElement("div");
        chips.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-top:4px";
        if (space.inside > 0) chips.appendChild(chip(tr("🟢 {count} 人在裡面", { count: space.inside }), "rgba(80,200,120,0.28)"));
        if (space.hours > 0) chips.appendChild(chip(tr("🌱 一起待了 {count} 小時", { count: space.hours })));
        if (space.recent > 0) chips.appendChild(chip(tr("👣 7 天內 {count} 位來過", { count: space.recent })));
        if (space.mascot) {
            const species = MASCOT_EMOJI[space.mascot.species] ? space.mascot.species : "shiba";
            const mascotName = space.mascot.name || tr(MASCOT_NAMES[species]);
            chips.appendChild(chip(`${MASCOT_EMOJI[species]} ${mascotName} Lv.${Number(space.mascot.level) || 1}`));
        }
        if (space.is_member) chips.appendChild(chip(tr("你的伺服器"), "rgba(120,160,255,0.3)"));
        info.appendChild(chips);
        row.appendChild(info);

        const go = document.createElement("button");
        go.dataset.go = space.id;
        go.textContent = here ? tr("你在這裡") : tr("前往");
        go.disabled = here;
        go.style.cssText = `${BUTTON_STYLE};flex:none;padding:6px 12px;${here ? "opacity:0.5;cursor:default" : "background:rgba(255,196,110,0.3)"}`;
        go.onclick = () => enterSpace(space);
        row.appendChild(go);
        return row;
    }

    // --- 房間門 ---

    function homeLabel(home) {
        return home.mine ? tr("我的房間") : tr("{name} 的房間", { name: home.name || "?" });
    }

    function homeRow(home, here) {
        const row = document.createElement("div");
        row.dataset.home = home.room;
        row.style.cssText = "display:flex;align-items:center;gap:10px;background:rgba(0,0,0,0.22);border-radius:12px;padding:8px";
        const icon = document.createElement("div");
        icon.textContent = home.mine ? "🏠" : "🚪";
        icon.style.cssText = "width:40px;height:40px;flex:none;border-radius:12px;background:rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:center;font-size:20px";
        row.appendChild(icon);
        const info = document.createElement("div");
        info.style.cssText = "flex:1;min-width:0";
        const name = document.createElement("div");
        name.textContent = homeLabel(home);
        name.style.cssText = "font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
        info.appendChild(name);
        if (home.inside > 0) {
            const chips = document.createElement("div");
            chips.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-top:4px";
            chips.appendChild(chip(tr("🟢 {count} 人在裡面", { count: home.inside }), "rgba(80,200,120,0.28)"));
            info.appendChild(chips);
        }
        row.appendChild(info);
        const go = document.createElement("button");
        go.dataset.go = home.room;
        go.textContent = here ? tr("你在這裡") : tr("前往");
        go.disabled = here;
        go.style.cssText = `${BUTTON_STYLE};flex:none;padding:6px 12px;${here ? "opacity:0.5;cursor:default" : "background:rgba(255,196,110,0.3)"}`;
        go.onclick = () => enterSpace({ id: home.room, name: homeLabel(home) });
        row.appendChild(go);
        return row;
    }

    function renderHomes() {
        document.getElementById("est-title").textContent = tr("🏠 房間");
        document.getElementById("est-subtitle").textContent = tr("你的房間，和這個 Activity 裡其他人的房間");
        document.getElementById("est-random").style.display = "none";
        document.getElementById("est-status").textContent = card.status;
        const list = document.getElementById("est-list");
        list.replaceChildren();
        const here = currentGuildId();
        const note = [];
        if (card.loading && !card.homes) {
            note.push(tr("讀取中…"));
        } else if (card.error) {
            note.push(tr("讀不到房間清單，請稍後再試。"));
        } else {
            for (const home of card.homes || []) list.appendChild(homeRow(home, here != null && home.room === String(here)));
            if (!card.shared) {
                note.push(tr("在私訊、群組或語音頻道和朋友一起開這個 Activity，就能去彼此的房間。"));
            } else if ((card.homes || []).length <= 1) {
                note.push(tr("這個 Activity 裡還沒有其他人進來。"));
            }
        }
        note.push(tr("個人房間只有主人能佈置，也不會出現在公開目錄裡。"));
        document.getElementById("est-note").textContent = note.join(" ");
    }

    function normalizeHome(raw) {
        if (!raw || !/^u\d+$/.test(String(raw.room || ""))) return null;
        return {
            room: String(raw.room),
            name: String(raw.name || ""),
            mine: Boolean(raw.mine),
            inside: Math.max(0, Number(raw.inside) || 0),
        };
    }

    function loadHomes() {
        const generation = navigation;
        card.loading = true;
        card.error = false;
        renderCard();
        request("/api/explore/homes")
            .then((data) => {
                if (generation !== navigation) return;
                card.homes = ((data && data.rooms) || []).map(normalizeHome).filter(Boolean);
                card.shared = Boolean(data && data.shared);
            })
            .catch((error) => {
                if (generation !== navigation) return;
                console.warn("[ExploreStreet] failed to load the rooms", error);
                card.error = true;
            })
            .finally(() => {
                if (generation !== navigation) return;
                card.loading = false;
                renderCard();
            });
    }

    function openHomes() {
        invalidateNavigation();
        card.open = true;
        card.mode = "homes";
        card.status = "";
        card.homes = null;
        ensureCard();
        renderCard();
        loadHomes();
    }

    function renderCard() {
        const shell = document.getElementById("explore-street-shell");
        if (!card.open) {
            if (shell) shell.style.display = "none";
            return;
        }
        ensureCard().style.display = "block";
        if (card.mode === "homes") {
            renderHomes();
            return;
        }
        document.getElementById("est-random").style.display = "";
        document.getElementById("est-title").textContent = tr("🏙️ 公開空間");
        document.getElementById("est-subtitle").textContent = tr("逛逛其他伺服器的客廳");
        const random = document.getElementById("est-random");
        random.textContent = card.busy ? tr("找地方中…") : tr("🎲 隨便逛逛");
        random.disabled = card.busy;
        document.getElementById("est-status").textContent = card.status;
        const list = document.getElementById("est-list");
        list.replaceChildren();
        const here = currentGuildId();
        const note = [];
        if (card.loading && !card.spaces) {
            note.push(tr("讀取中…"));
        } else if (card.error) {
            note.push(tr("讀不到目錄，請稍後再試。"));
        } else if (card.spaces && !card.spaces.length) {
            note.push(tr("還沒有公開的空間。管理員可以用 /探索設定 隱私 把自己的空間設成公開。"));
        } else {
            for (const space of card.spaces || []) list.appendChild(spaceRow(space, here != null && String(space.id) === String(here)));
        }
        note.push(tr("只列出公開、而且不用先加入伺服器的空間。到別人的空間是訪客：可以逛、坐、摸吉祥物，不能佈置。"));
        document.getElementById("est-note").textContent = note.join(" ");
    }

    function normalizeSpace(raw) {
        if (!raw || raw.id == null) return null;
        const mascot = raw.mascot && typeof raw.mascot === "object" ? {
            species: String(raw.mascot.species || "shiba"),
            name: raw.mascot.name ? String(raw.mascot.name) : null,
            level: Number(raw.mascot.level) || 1,
        } : null;
        return {
            id: String(raw.id),
            name: String(raw.name || ""),
            icon_url: raw.icon_url ? String(raw.icon_url) : "",
            is_member: Boolean(raw.is_member),
            inside: Math.max(0, Number(raw.inside) || 0),
            hours: Math.max(0, Number(raw.hours) || 0),
            recent: Math.max(0, Number(raw.recent) || 0),
            mascot,
        };
    }

    function loadDirectory() {
        const generation = navigation;
        card.loading = true;
        card.error = false;
        renderCard();
        request("/api/explore/directory")
            .then((data) => {
                if (generation !== navigation) return;
                card.spaces = ((data && data.spaces) || []).map(normalizeSpace).filter(Boolean);
            })
            .catch((error) => {
                if (generation !== navigation) return;
                console.warn("[ExploreStreet] failed to load the directory", error);
                card.error = true;
            })
            .finally(() => {
                if (generation !== navigation) return;
                card.loading = false;
                renderCard();
            });
    }

    function openCard() {
        invalidateNavigation();
        card.open = true;
        card.mode = "directory";
        card.status = "";
        card.spaces = null;
        ensureCard();
        renderCard();
        loadDirectory();
    }

    function closeCard() {
        invalidateNavigation(); // RandomVisit can also be invoked without opening the card.
        if (!card.open) return;
        card.open = false;
        renderCard();
    }

    // --- 卡片開著時不讓遊戲吃到輸入 ---

    const _Game_Player_canMove = Game_Player.prototype.canMove;
    Game_Player.prototype.canMove = function () {
        if (card.open) return false;
        return _Game_Player_canMove.call(this);
    };

    const _Scene_Map_processMapTouch = Scene_Map.prototype.processMapTouch;
    Scene_Map.prototype.processMapTouch = function () {
        if (card.open) {
            $gameTemp.clearDestination();
            return;
        }
        _Scene_Map_processMapTouch.call(this);
    };

    const _Scene_Map_isMenuCalled = Scene_Map.prototype.isMenuCalled;
    Scene_Map.prototype.isMenuCalled = function () {
        if (card.open) {
            if (Input.isTriggered("cancel") || TouchInput.isCancelled()) closeCard();
            return false;
        }
        return _Scene_Map_isMenuCalled.call(this);
    };

    // 換地圖（進到空間、回大廳）時收起來
    const _Scene_Map_terminate = Scene_Map.prototype.terminate;
    Scene_Map.prototype.terminate = function () {
        closeCard();
        _Scene_Map_terminate.call(this);
    };

    PluginManager.registerCommand(PLUGIN_NAME, "OpenDirectory", () => openCard());
    PluginManager.registerCommand(PLUGIN_NAME, "RandomVisit", () => randomVisit());
    PluginManager.registerCommand(PLUGIN_NAME, "OpenHomes", () => openHomes());

    window.ExploreStreet = Object.freeze({
        openDirectory: openCard,
        openHomes,
        randomVisit,
        closeCard,
        isCardOpen: () => card.open,
        // 測試與除錯用
        snapshot: () => ({
            open: card.open,
            mode: card.mode,
            loading: card.loading,
            error: card.error,
            busy: card.busy,
            status: card.status,
            spaces: card.spaces ? card.spaces.map((space) => ({ ...space })) : null,
            homes: card.homes ? card.homes.map((home) => ({ ...home })) : null,
            shared: card.shared,
        }),
    });
})();
