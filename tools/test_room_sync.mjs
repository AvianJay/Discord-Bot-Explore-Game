// node --test tools/test_room_sync.mjs — no game, browser, network or player files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../js/plugins/DiscordExplore.js", import.meta.url), "utf8");
const boot = source.lastIndexOf("    startLogin();");
assert.ok(boot > 0);
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
    const timers = new Map();
    const requests = [], events = {}, tiles = [], roomEvents = [], hints = [];
    const elements = { "ec-input": { value: "", blur() {} }, "ec-messages": { innerHTML: "" } };
    const player = {
        x: 8, y: 9, transferring: false, direction: () => 2, realMoveSpeed: () => 4,
        moveFrequency: () => 3, isTransferring() { return this.transferring; },
    };
    const map = { id: 2, mapId() { return this.id; }, isValid: () => true,
        setNormalTile(x, y, z, tile) { tiles.push(tile); } };
    class Values {
        data = {};
        value(id) { return this.data[id] ?? 0; }
        setValue(id, value) { this.data[id] = value; }
    }
    const api = {
        window: { location: { search: "" } },
        document: { addEventListener() {}, getElementById: id => elements[id] },
        PluginManager: { registerCommand() {} }, SceneManager: {},
        Sprite_Character: class {}, Window_MenuCommand: class {}, Window_Selectable: class {},
        Scene_MenuBase: class {}, Scene_Menu: class {}, Scene_Map: class {},
        Game_Interpreter: class {}, Game_Player: class {},
        Game_Switches: class extends Values {}, Game_Variables: class extends Values {},
        $gamePlayer: player, $gameMap: map, $dataMap: {}, $gameScreen: null,
        io: () => ({ connected: true, emit() {}, on(event, callback) { events[event] = callback; } }),
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
        fakeRequest(path, options) {
            if (path.startsWith("/api/explore/server/")) return Promise.resolve({ name: "fixture" });
            return new Promise((resolve, reject) => requests.push({
                path, payload: options && JSON.parse(options.body), resolve, reject,
            }));
        },
        onRoom: event => roomEvents.push(event), hint: value => hints.push(value),
    };
    api.$gameSwitches = new api.Game_Switches();
    api.$gameVariables = new api.Game_Variables();
    // Replace only the boot call and UI/network dependencies; the production
    // save queue and all socket handlers run together in their original closure.
    const setup = source.slice(0, boot) + `
        exploreAuthToken = true;
        authenticatedRequest = fakeRequest;
        showHint = hint;
        roomsHook = onRoom;
        _updateChatOverlay = _updateEditorToolbar = refreshActivityForCurrentMap = () => {};
        fetchMusicState = sendLoginTelemetry = sendBootTelemetry = () => {};
        connectSocket();
        applyStoryState({revision: 0, map_id: 7}, null);
        window.test = {
            setCurrentRoom, fetchMapData, applySpaceTiles, saveExploreSaveData, loadExploreSaveData,
            fakeUnread: () => { chatUnreadCount = 2; },
            edit: id => { currentTileId = id; Scene_Map.prototype.placeTile(0, 0); },
            drain: () => storyQueue, unread: () => chatUnreadCount,
            dirty: () => storyDirty,
        };
    })();`;
    new Function(...Object.keys(api), setup)(...Object.values(api));
    function fireTimer() {
        const [fn] = timers.keys();
        assert.ok(fn);
        timers.delete(fn);
        fn();
    }
    return { ...api.window.test, setProgress: n => api.$gameVariables.setValue(13, n),
        fireTimer, requests, timers, events, player, map, elements, tiles, roomEvents, hints };
}

test("slow auto save, manual position and coalesced flags commit in order", async () => {
    const f = fixture();
    f.setProgress(1);
    f.fireTimer();
    await tick();
    const manual = f.saveExploreSaveData();
    f.setProgress(2);
    f.fireTimer();
    f.setProgress(3);
    f.fireTimer();
    await tick();
    assert.equal(f.requests.length, 1);
    for (const [index, mapId, progress] of [[0, 7, 1], [1, 2, 1], [2, 2, 3]]) {
        const request = f.requests[index];
        assert.equal(request.payload.expected_revision, index);
        assert.equal(request.payload.map_id, mapId);
        assert.equal(request.payload.variables["13"], progress);
        request.resolve({ ...request.payload, success: true, revision: index + 1 });
        await tick();
    }
    assert.equal(await manual, true);
    await f.drain();
    assert.equal(f.dirty(), false);
    assert.equal(f.requests.length, 3);
});

test("failed auto save retries, stale tab never overwrites newer data", async () => {
    const f = fixture();
    f.setProgress(1);
    f.fireTimer();
    await tick();
    f.requests[0].reject(new Error("offline"));
    await f.drain();
    assert.equal(f.dirty(), true);
    assert.equal(f.timers.size, 1);
    f.fireTimer();
    await tick();
    assert.deepEqual(f.requests[1].payload, f.requests[0].payload);
    f.requests[1].reject(Object.assign(new Error("conflict"), { status: 409 }));
    await f.drain();
    f.setProgress(2);
    assert.equal(f.timers.size, 0);
    assert.match(f.hints.at(-1), /conflict/);
    const load = f.loadExploreSaveData();
    await tick();
    f.requests[2].resolve({ has_save: true, revision: 5, variables: { "13": 3 } });
    assert.equal(await load, true);
    assert.equal(f.timers.size, 0);
    f.setProgress(4);
    f.fireTimer();
    await tick();
    assert.equal(f.requests[3].payload.expected_revision, 5);
    f.requests[3].resolve({ success: true, revision: 6 });
    await f.drain();
    assert.equal(f.dirty(), false);
});

test("room changes clear chat, drafts and old queued or delayed tiles", async () => {
    const f = fixture();
    f.setCurrentRoom("1");
    f.elements["ec-input"].value = "private draft";
    f.elements["ec-messages"].innerHTML = "previous history";
    f.fakeUnread();
    f.player.transferring = true;
    f.events.map_edited({ guild_id: "1", tile_id: 7 });
    const old = f.fetchMapData();
    f.setCurrentRoom("2");
    assert.equal(f.elements["ec-input"].value, "");
    assert.equal(f.elements["ec-messages"].innerHTML, "");
    assert.equal(f.unread(), 0);
    f.requests[0].resolve({ tiles: [{ tile_id: 6 }] });
    await old;
    f.events.map_edited({ guild_id: "1", tile_id: 8 });
    f.events.map_edited({ guild_id: "2", tile_id: 9 });
    assert.deepEqual(f.tiles, []);
    f.player.transferring = false;
    f.applySpaceTiles();
    f.map.id = 11;
    f.events.map_edited({ guild_id: "2", tile_id: 10 });
    assert.deepEqual(f.tiles, [9]);
});

test("rejoin fetches a snapshot without clearing seats, then replays live edits", async () => {
    const f = fixture();
    f.setCurrentRoom("1");
    f.events.connect();
    f.events.joined({ guild_id: "1", user_id: "42" });
    f.events.connect();
    f.events.joined({ guild_id: "2", user_id: "42" });
    assert.equal(f.requests.length, 0);
    f.events.joined({ guild_id: "1", user_id: "42" });
    assert.equal(f.requests[0].path, "/api/explore/space/1");
    f.events.object_moved({ guild_id: "1" });
    f.events.note_removed({ guild_id: "1" });
    f.events.map_edited({ guild_id: "1", tile_id: 8 });
    f.edit(10);
    f.requests[0].resolve({ tiles: [{ tile_id: 7 }] });
    await tick();
    assert.deepEqual(f.roomEvents, ["onJoined", "onJoined", "setSpace", "onMoved", "onNoteRemoved"]);
    assert.deepEqual(f.tiles, [10, 7, 8, 10]);
});
