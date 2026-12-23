// node --test tests/plugin_state.test.cjs
// Exercise the real plugin callbacks without booting the game or opening a socket.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const turn = () => new Promise(resolve => setImmediate(resolve));

test("each room visit keeps one opaque ID across reconnects, not across trips", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "plugins", "DiscordExplore.js"), "utf8");
    const section = (from, to) => {
        const start = source.indexOf(from);
        const end = source.indexOf(to, start);
        assert.ok(start >= 0 && end > start);
        return source.slice(start, end);
    };
    const ui = { document: { getElementById: () => null }, $gamePlayer: null, getCurrentMapId: () => 2 };
    vm.runInNewContext(
        section("let currentGuildId = null;", "let isWorldMap") +
        section("function buildJoinPayload()", "function emitJoinCurrentGuild()") +
        section("function _clearChatMessagesDOM()", "function _sendChatFromInput()"), ui,
    );
    ui.setCurrentRoom("111");
    const first = ui.buildJoinPayload();
    assert.match(first.visit_id, /^[a-zA-Z0-9_-]{1,64}$/);
    ui.setCurrentRoom("111");
    assert.equal(ui.buildJoinPayload().visit_id, first.visit_id);
    ui.setCurrentRoom("world");
    ui.setCurrentRoom("111");
    assert.notEqual(ui.buildJoinPayload().visit_id, first.visit_id);
});

function plugin(name, setup = "") {
    const sent = [], entered = [], requests = [], timers = new Set();
    const elements = { "eb-input": { value: "", blur() {} } };
    const window = {
        DiscordExploreBridge: {
            userId: () => "7", currentGuildId: () => "111",
            enterSpace: id => entered.push(id),
            emit: (event, payload) => sent.push({ event, ...payload }),
            request: url => new Promise(resolve => requests.push({ url, resolve })),
        },
    };
    const clock = { now: 10000 };
    const sandbox = {
        window, SceneManager: {}, PluginManager: { registerCommand() {} },
        document: { addEventListener() {}, getElementById: id => elements[id] || null },
        $gameMap: { mapId: () => 2 }, performance: { now: () => clock.now },
        Date: { now: () => clock.now + 5_000_000 },
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    };
    for (const key of ["Game_Player", "Sprite_Character", "Game_Event", "Sprite", "Spriteset_Map",
        "Game_CharacterBase", "Scene_Map", "Weather", "Game_Character", "Game_Map"]) {
        sandbox[key] = class {};
    }
    const filename = path.join(__dirname, "..", "js", "plugins", `${name}.js`);
    const source = fs.readFileSync(filename, "utf8");
    // Expose private handlers only in this VM, e.g. click handlers otherwise
    // accessible only through the game's DOM. Keep all state transitions real.
    vm.runInNewContext(source.replace(/\}\)\(\);\s*$/, `${setup}\n})();`), sandbox, { filename });
    return { api: window[name], ui: window.test, elements, clock, sent, entered, requests, timers };
}

const rooms = () => plugin("ExploreRooms", `
    catalog = { items: new Map([["chair", {fw:1, fh:1}]]), categories: [] };
    loadCatalog = renderBoard = renderDoorCard = refreshGrowthCard = () => {};
    window.test = { sendNote, openPanel, refreshVisits, setVisitsHidden, selectTool };
`);

test("drafts stay in their room and a late note does not clear the next draft", () => {
    const { api, ui, sent, elements } = rooms();
    const input = elements["eb-input"];
    api.setSpace("111", {}, "7");
    input.value = "room one";
    api.clear();
    api.setSpace("222", {}, "7");
    assert.equal(input.value, "");
    api.setSpace("111", {}, "7");
    assert.equal(input.value, "room one");
    ui.sendNote();
    input.value = "second";
    const posted = { guild_id: "111", note: { id: 1, user_id: "7" }, request_id: sent[0].request_id };
    api.onNotePosted(posted);
    assert.equal(input.value, "second");
    ui.sendNote();
    api.onNotePosted(posted);
    assert.equal(api.snapshot().board.sending, true);
    api.setSpace("111", { notes: [{id: 1, user_id: "7"}, {id: 2, user_id: "7"}] }, "7");
    api.onNotePosted({ ...posted, note: { id: 2, user_id: "7" }, request_id: sent[1].request_id });
    assert.equal(input.value, "");
    for (let i = 3; i < 70; i++) api.onNotePosted({ guild_id: "111", note: { id: i, user_id: "9" } });
    assert.equal(api.snapshot().board.notes.filter(n => n.user_id === "7").length, 2);
});

test("disabled decoration leaves a remove-only tool until my last chair is gone", () => {
    const { api, ui, sent, elements } = rooms();
    for (const id of ["explore-decor-shell", "ed-panel", "ed-launcher", "ed-title", "ed-count",
        "ed-remove", "ed-move", "ed-tabs", "ed-grid", "ed-tool", "ed-member-row", "ed-member",
        "ed-member-label"]) elements[id] = { style: {} };
    api.setSpace("111", {
        decor: { can_decorate: false, is_member: true },
        objects: [{ id: 1, x: 1, y: 1, item_id: "chair", placed_by: "7" },
            { id: 2, x: 2, y: 1, item_id: "chair", placed_by: "9" }],
    }, "7");
    ui.openPanel();
    assert.equal(api.snapshot().panelOpen, true);
    assert.equal(elements["ed-grid"].style.display, "none");
    ui.selectTool({ type: "move" });
    api.tapCell(2, 1);
    api.tapCell(1, 1);
    assert.deepEqual(sent, [{ event: "object_remove", id: 1, guild_id: "111" }]);
    api.onRemoved({ guild_id: "111", id: 1 });
    assert.equal(api.snapshot().panelOpen, false);
});

test("late visit list refresh cannot undo a saved preference", async () => {
    const { api, ui, requests } = rooms();
    api.setSpace("111", { visits: { hidden: false } }, "7");
    const before = api.visitRevision();
    ui.refreshVisits();
    ui.setVisitsHidden(true);
    requests[1].resolve({ hidden: true });
    await turn();
    requests[0].resolve({ hidden: false, members: [{ user_id: "9" }] });
    await turn();
    const visits = api.snapshot().door.visits;
    assert.equal(visits.hidden, true);
    assert.equal(visits.members.length, 1);
    api.clear();
    api.setSpace("222", { visits: { hidden: false } }, "7", before);
    assert.equal(api.snapshot().door.visits.hidden, true);
    api.setSpace("222", { visits: { hidden: false } }, "7", api.visitRevision());
    assert.equal(api.snapshot().door.visits.hidden, false);
});

test("only the private matching mascot acknowledgement finishes the save", async () => {
    const { api, ui, requests, elements, sent } = plugin("ExploreMascot", `
        renderCard = () => {};
        window.test = { loadDetail, saveSettings, state, card };
    `);
    elements["em-name-input"] = { value: "mine" };
    elements["em-hidden"] = { checked: true };
    api.setSpace("111", { mascot: { name: "initial", can_manage: true } }, "7");
    ui.loadDetail();
    ui.saveSettings();
    api.onState({ guild_id: "111", mascot: { name: "other" } });
    assert.equal(ui.card.saving, true);
    assert.equal(elements["em-name-input"].value, "mine");
    api.onSaved({ guild_id: "111", request_id: "old", mascot: { name: "old" } });
    assert.equal(ui.card.saving, true);
    const saved = { guild_id: "111", mascot: { name: "mine", hidden: true } };
    api.onState(saved);
    api.onSaved({ ...saved, request_id: sent[0].request_id });
    requests[0].resolve({ hidden: false });
    await turn();
    assert.equal(ui.card.saving, false);
    assert.equal(ui.state.data.hidden, true);
});

test("manual navigation wins over random and older directory responses", async () => {
    const { api, ui, requests, entered } = plugin("ExploreStreet", `
        ensureCard = renderCard = () => {};
        window.test = { enterSpace };
    `);
    api.openDirectory();
    api.closeCard();
    api.openDirectory();
    requests[1].resolve({ spaces: [{ id: "new" }] });
    await turn();
    requests[0].resolve({ spaces: [{ id: "old" }] });
    await turn();
    assert.equal(api.snapshot().spaces[0].id, "new");
    api.randomVisit();
    ui.enterSpace({ id: "A" });
    requests[2].resolve({ id: "B" });
    await turn();
    assert.deepEqual(entered, ["A"]);
});

test("delayed status acknowledgements cannot change the next room's selection", () => {
    const { api, ui, sent, clock, timers } = plugin("ExploreStatus", "window.test = { setMine };");
    api.onJoined({ guild_id: "111" });
    ui.setMine({ preset: "work" });
    clock.now += 1200;
    ui.setMine({ preset: "music" });
    api.onStatus({ user_id: "7", request_id: sent[0].request_id, status: { preset: "work" } });
    assert.equal(api.snapshot().mine.preset, "music");
    api.onRetry({ guild_id: "111", request_id: sent[1].request_id, retry_ms: 500 });
    assert.equal(timers.size, 1);
    clock.now += 1200;
    api.onJoined({ guild_id: "222" });
    assert.equal(timers.size, 0);
    assert.equal(sent[2].preset, "music");
    api.onStatus({ user_id: "7", request_id: sent[2].request_id, status: { preset: "music", text: "filtered" } });
    assert.equal(api.snapshot().mine.text, "filtered");
    assert.equal(api.snapshot().pending, false);
});

test("season expiration uses server duration and a monotonic clock", async () => {
    const { api, requests, clock } = plugin("ExploreSeason");
    api.reload();
    requests[0].resolve({ season: { id: "winter", ends_at: 2000, remaining_seconds: 1 } });
    await turn();
    assert.equal(api.snapshot().active, true);
    clock.now += 1001;
    assert.equal(api.snapshot().active, false);
});
