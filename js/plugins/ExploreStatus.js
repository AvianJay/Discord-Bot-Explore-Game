//=============================================================================
// ExploreStatus.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc 狀態文字：頭上的一行小字（例如「📚 專心中」），以及聊天面板裡的選擇列
 * @author Yee Bot
 *
 * @help
 * 不用開口也能讓同一個房間的人知道自己在做什麼：選一個狀態，或自訂一句話（24 字以內）。
 * 選擇列在聊天面板（💬）的表情下面；狀態顯示在自己和其他玩家的頭上，有聊天泡泡時先讓開。
 *
 * 伺服器只把狀態放在記憶體（status_set → user_status），重新進房間就會清掉，
 * 所以這裡記住自己選的狀態，每次收到 joined 時再送一次：換空間、斷線重連後狀態都還在。
 * 自訂文字由伺服器用聊天的禁字過濾，畫面上顯示的是伺服器送回來的版本。
 * 有開狀態訊息的伺服器，Discord 頻道裡那則訊息也會顯示成員的狀態。
 *
 * DiscordExplore.js 透過 window.ExploreStatus 把 Socket 事件交給這裡，
 * 必須排在 DiscordExplore 之後載入。
 */

(() => {
    "use strict";

    const tr = (source, params) => {
        if (window.ExploreI18n) return window.ExploreI18n.t(source, params);
        return String(source).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
    };
    const N_ = (source) => source;

    // 和後端的 STATUS_PRESETS／STATUS_PRESET_EMOJI 相同；順序就是選擇列的順序
    const PRESETS = [
        { id: "focus", emoji: "📚", label: N_("專心中") },
        { id: "work", emoji: "💻", label: N_("工作中") },
        { id: "music", emoji: "🎧", label: N_("聽音樂") },
        { id: "game", emoji: "🎮", label: N_("打遊戲") },
        { id: "eat", emoji: "🍜", label: N_("吃東西") },
        { id: "chat", emoji: "💬", label: N_("歡迎聊天") },
        { id: "away", emoji: "💤", label: N_("暫時離開") },
    ];
    const CUSTOM_EMOJI = "💭"; // 只有自訂文字、沒選項目時
    const TEXT_MAX = 24; // 和後端的 STATUS_TEXT_MAX 相同
    const SEND_GAP_MS = 1100; // 伺服器每秒只收一次，太快的會被丟掉，這裡先排隊

    // 頭上的標籤
    const LABEL_W = 320;
    const LABEL_H = 26;
    const LABEL_FONT = 13;
    // 其他玩家有名字標籤（底部在 -40），狀態放在它上面；自己沒有名字標籤
    const LABEL_Y_WITH_NAME = -74;
    const LABEL_Y_SELF = -50;

    const state = {
        guildId: null,
        statuses: new Map(), // userId -> { preset, text }：伺服器確認過的
        mine: null, // 自己選的狀態；每次進房間都會再送一次
        lastSentAt: 0,
        sendTimer: null,
        sequence: 0,
        pendingId: null,
    };
    let picker = null; // 聊天面板裡的選擇列

    const bridge = () => window.DiscordExploreBridge || null;
    const myId = () => {
        const b = bridge();
        return b && typeof b.userId === "function" ? b.userId() : null;
    };

    function normalize(status) {
        if (!status || typeof status !== "object") return null;
        const preset = PRESETS.some((item) => item.id === status.preset) ? status.preset : null;
        const text = typeof status.text === "string" && status.text.trim() ? status.text.trim().slice(0, TEXT_MAX) : null;
        return preset || text ? { preset, text } : null;
    }

    function sameStatus(a, b) {
        return (a ? `${a.preset || ""}\n${a.text || ""}` : "") === (b ? `${b.preset || ""}\n${b.text || ""}` : "");
    }

    /** 頭上與選擇列顯示的文字：自訂文字優先，前面是項目的圖示。 */
    function labelFor(status) {
        if (!status) return "";
        const preset = PRESETS.find((item) => item.id === status.preset);
        const emoji = preset ? preset.emoji : CUSTOM_EMOJI;
        if (status.text) return `${emoji} ${status.text}`;
        return preset ? `${emoji} ${tr(preset.label)}` : "";
    }

    // --- 送出 ---

    function flush() {
        state.sendTimer = null;
        const b = bridge();
        if (!b || typeof b.emit !== "function" || !state.guildId) return;
        state.lastSentAt = Date.now();
        state.pendingId = `${state.lastSentAt}-${++state.sequence}`;
        b.emit("status_set", {
            guild_id: state.guildId, request_id: state.pendingId,
            preset: state.mine ? state.mine.preset : null,
            text: state.mine ? state.mine.text : null,
        });
    }

    function scheduleSend() {
        if (state.sendTimer) return; // 已經排了，送出時會用最新的 state.mine
        const wait = Math.max(0, state.lastSentAt + SEND_GAP_MS - Date.now());
        if (wait === 0) flush();
        else state.sendTimer = setTimeout(flush, wait);
    }

    function setMine(status) {
        state.mine = normalize(status);
        state.pendingId = null;
        scheduleSend();
        renderPicker();
    }

    // --- Socket 事件（DiscordExplore.js 已經確認是目前的房間） ---

    function onJoined(data) {
        clearTimeout(state.sendTimer);
        state.sendTimer = null;
        state.pendingId = null;
        state.guildId = data && data.guild_id != null ? String(data.guild_id) : null;
        state.statuses.clear();
        if (state.mine) scheduleSend();
        renderPicker();
    }

    function onRoomState(data) {
        state.statuses.clear();
        const players = data && Array.isArray(data.players) ? data.players : [];
        for (const player of players) {
            const status = normalize(player && player.status);
            const uid = player && (player.user_id ?? player.id);
            if (status && uid != null) state.statuses.set(String(uid), status);
        }
        renderPicker();
    }

    function onUserJoined(data) {
        const uid = data && (data.user_id ?? data.id);
        if (uid != null) state.statuses.delete(String(uid)); // 剛進來的人還沒有狀態
    }

    function onUserLeft(data) {
        const uid = data && (data.user_id ?? data.id);
        if (uid != null) state.statuses.delete(String(uid));
    }

    function onStatus(data) {
        if (!data || data.user_id == null) return;
        const uid = String(data.user_id);
        const mine = uid === String(myId());
        if (mine) {
            if (state.sendTimer || (data.request_id || null) !== state.pendingId) return;
            state.pendingId = null;
        }
        const status = normalize(data.status);
        if (status) state.statuses.set(uid, status);
        else state.statuses.delete(uid);
        if (mine) state.mine = status;
        renderPicker();
    }

    function onRetry(data) {
        if (!state.pendingId || data.request_id !== state.pendingId || String(data.guild_id) !== state.guildId) return;
        state.pendingId = null;
        state.sendTimer = setTimeout(flush, Math.max(SEND_GAP_MS, Number(data.retry_ms) || 0));
        renderPicker();
    }

    // --- 頭上的標籤 ---

    function userIdForCharacter(character) {
        if (!character) return null;
        if (typeof $gamePlayer !== "undefined" && character === $gamePlayer) return myId();
        return character._exploreUserId || null;
    }

    function roundRect(context, x, y, width, height, radius) {
        context.beginPath();
        context.moveTo(x + radius, y);
        context.arcTo(x + width, y, x + width, y + height, radius);
        context.arcTo(x + width, y + height, x, y + height, radius);
        context.arcTo(x, y + height, x, y, radius);
        context.arcTo(x, y, x + width, y, radius);
        context.closePath();
    }

    function drawLabel(bitmap, text) {
        bitmap.clear();
        bitmap.fontSize = LABEL_FONT;
        bitmap.outlineWidth = 0;
        bitmap.textColor = "#ffffff";
        const width = Math.min(Math.ceil(bitmap.measureTextWidth(text)) + 16, LABEL_W - 2);
        const x = Math.floor((LABEL_W - width) / 2);
        const context = bitmap.context;
        context.save();
        context.fillStyle = "rgba(18, 26, 42, 0.78)";
        roundRect(context, x, 2, width, LABEL_H - 4, 9);
        context.fill();
        context.restore();
        bitmap.drawText(text, x + 8, 0, width - 16, LABEL_H, "center");
        if (bitmap._baseTexture) bitmap._baseTexture.update();
    }

    function updateLabel(sprite) {
        const uid = userIdForCharacter(sprite._character);
        const text = uid ? labelFor(state.statuses.get(String(uid))) : "";
        let label = sprite._exploreStatusLabel;
        if (!text) {
            if (label) label.visible = false;
            return;
        }
        if (!label) {
            label = new Sprite(new Bitmap(LABEL_W, LABEL_H));
            label.anchor.x = 0.5;
            label.anchor.y = 1;
            sprite.addChild(label);
            sprite._exploreStatusLabel = label;
        }
        if (label._exploreText !== text) {
            drawLabel(label.bitmap, text);
            label._exploreText = text;
        }
        label.y = sprite._exploreNameLabel ? LABEL_Y_WITH_NAME : LABEL_Y_SELF;
        // 聊天泡泡和狀態在同一個高度：泡泡出現的那幾秒先讓開
        label.visible = !sprite._exploreChatBubble && sprite.visible;
    }

    const _Sprite_Character_update = Sprite_Character.prototype.update;
    Sprite_Character.prototype.update = function () {
        _Sprite_Character_update.call(this);
        updateLabel(this);
    };

    // --- 聊天面板裡的選擇列 ---

    const CHIP_STYLE = "background:rgba(255,255,255,0.1);border:1px solid transparent;border-radius:8px;padding:3px 7px;cursor:pointer;font-size:15px;line-height:1.2";
    const CHIP_ACTIVE = "background:rgba(92,169,255,0.38);border:1px solid rgba(160,205,255,0.7)";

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

    function buildPicker(anchor) {
        if (!anchor || !anchor.parentNode || document.getElementById("es-row")) return;
        const row = document.createElement("div");
        row.id = "es-row";
        row.style.cssText = "margin:0 0 8px;padding:7px 8px;border-radius:10px;background:rgba(255,255,255,0.06)";
        row.innerHTML = `
<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
  <span id="es-heading" style="font-size:11px;opacity:0.7;white-space:nowrap"></span>
  <span id="es-current" style="font-size:12px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
  <button id="es-clear" style="background:rgba(255,255,255,0.1);border:none;color:#fff;border-radius:6px;padding:1px 7px;cursor:pointer;font-size:11px">✕</button>
</div>
<div id="es-presets" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px"></div>
<input id="es-text" type="text" maxlength="${TEXT_MAX}" style="width:100%;box-sizing:border-box;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.14);color:#fff;border-radius:8px;padding:5px 9px;font-size:12px;outline:none"/>`;
        anchor.parentNode.insertBefore(row, anchor.nextSibling);

        const presets = row.querySelector("#es-presets");
        for (const item of PRESETS) {
            const chip = document.createElement("button");
            chip.dataset.preset = item.id;
            chip.textContent = item.emoji;
            chip.onclick = () => {
                const current = state.mine;
                // 再按一次同一個就取消
                setMine(current && current.preset === item.id && !current.text ? null : { preset: item.id, text: null });
            };
            presets.appendChild(chip);
        }
        const input = row.querySelector("#es-text");
        stopKeys(input, () => {
            const text = input.value.trim();
            if (!text) return;
            setMine({ preset: state.mine ? state.mine.preset : null, text });
            input.value = "";
            input.blur();
        });
        row.querySelector("#es-clear").onclick = () => setMine(null);
        picker = row;
        renderPicker();
    }

    function renderPicker() {
        if (!picker || !picker.isConnected) {
            picker = document.getElementById("es-row");
            if (!picker) return;
        }
        const me = myId();
        const confirmed = me ? state.statuses.get(String(me)) || null : null;
        const shown = state.sendTimer || state.pendingId ? state.mine : (confirmed || null);
        picker.querySelector("#es-heading").textContent = tr("狀態");
        const current = picker.querySelector("#es-current");
        current.textContent = shown ? labelFor(shown) : tr("還沒有設定");
        current.style.opacity = shown ? "1" : "0.55";
        picker.querySelector("#es-clear").style.visibility = shown ? "visible" : "hidden";
        picker.querySelector("#es-clear").title = tr("清除狀態");
        for (const chip of picker.querySelectorAll("#es-presets button")) {
            const item = PRESETS.find((entry) => entry.id === chip.dataset.preset);
            const active = Boolean(shown && shown.preset === chip.dataset.preset);
            chip.style.cssText = CHIP_STYLE + (active ? `;${CHIP_ACTIVE}` : "");
            chip.title = item ? tr(item.label) : "";
        }
        const input = picker.querySelector("#es-text");
        input.placeholder = tr("自訂狀態（{max} 字內），按 Enter", { max: TEXT_MAX });
    }

    window.ExploreStatus = Object.freeze({
        onJoined,
        onRoomState,
        onUserJoined,
        onUserLeft,
        onStatus,
        onRetry,
        onChatPanel: (anchor) => buildPicker(anchor),
        // 測試與除錯用：目前的狀態
        snapshot: () => ({
            guildId: state.guildId,
            mine: state.mine ? { ...state.mine } : null,
            pending: Boolean(state.sendTimer || state.pendingId),
            statuses: Object.fromEntries([...state.statuses].map(([uid, status]) => [uid, { ...status }])),
            labels: Object.fromEntries([...state.statuses].map(([uid, status]) => [uid, labelFor(status)])),
        }),
    });

    // 聊天面板比這個 plugin 早建好時（理論上不會），補上選擇列
    const existing = document.getElementById("ec-emotes");
    if (existing) buildPicker(existing);
})();
