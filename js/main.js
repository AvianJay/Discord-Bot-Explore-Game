//=============================================================================
// main.js v1.10.0
//=============================================================================

const scriptUrls = [
    "js/libs/pixi.js",
    "js/libs/pako.min.js",
    "js/libs/localforage.min.js",
    "js/libs/effekseer.min.js",
    "js/libs/vorbisdecoder.js",
    "js/rmmz_core.js",
    "js/rmmz_managers.js",
    "js/rmmz_objects.js",
    "js/rmmz_scenes.js",
    "js/rmmz_sprites.js",
    "js/rmmz_windows.js",
    "js/plugins.js"
];
const effekseerWasmUrl = "js/libs/effekseer.wasm";
const effekseerFallbackDelay = 15000;

class Main {
    constructor() {
        this.xhrSucceeded = false;
        this.loadCount = 0;
        this.error = null;
    }

    run() {
        this.showLoadingSpinner();
        this.testXhr();
        this.hookNwjsClose();
        this.loadMainScripts();
    }

    showLoadingSpinner() {
        const loadingSpinner = document.createElement("div");
        const loadingSpinnerImage = document.createElement("div");
        loadingSpinner.id = "loadingSpinner";
        loadingSpinnerImage.id = "loadingSpinnerImage";
        loadingSpinner.appendChild(loadingSpinnerImage);
        document.body.appendChild(loadingSpinner);
    }

    eraseLoadingSpinner() {
        const loadingSpinner = document.getElementById("loadingSpinner");
        if (loadingSpinner) {
            document.body.removeChild(loadingSpinner);
        }
    }

    testXhr() {
        const xhr = new XMLHttpRequest();
        xhr.open("GET", document.currentScript.src);
        xhr.onload = () => (this.xhrSucceeded = true);
        xhr.send();
    }

    hookNwjsClose() {
        // [Note] When closing the window, the NW.js process sometimes does
        //   not terminate properly. This code is a workaround for that.
        if (typeof nw === "object") {
            nw.Window.get().on("close", () => nw.App.quit());
        }
    }

    loadMainScripts() {
        for (const url of scriptUrls) {
            const script = document.createElement("script");
            script.type = "text/javascript";
            script.src = url;
            script.async = false;
            script.defer = true;
            script.onload = this.onScriptLoad.bind(this);
            script.onerror = this.onScriptError.bind(this);
            script._url = url;
            document.body.appendChild(script);
        }
        this.numScripts = scriptUrls.length;
        window.addEventListener("load", this.onWindowLoad.bind(this));
        window.addEventListener("error", this.onWindowError.bind(this));
    }

    onScriptLoad() {
        if (++this.loadCount === this.numScripts) {
            PluginManager.setup($plugins);
        }
    }

    onScriptError(e) {
        this.printError("Failed to load", e.target._url);
    }

    printError(name, message) {
        this.eraseLoadingSpinner();
        if (!document.getElementById("errorPrinter")) {
            const errorPrinter = document.createElement("div");
            errorPrinter.id = "errorPrinter";
            errorPrinter.innerHTML = this.makeErrorHtml(name, message);
            document.body.appendChild(errorPrinter);
        }
    }

    makeErrorHtml(name, message) {
        const nameDiv = document.createElement("div");
        const messageDiv = document.createElement("div");
        nameDiv.id = "errorName";
        messageDiv.id = "errorMessage";
        nameDiv.innerHTML = name;
        messageDiv.innerHTML = message;
        return nameDiv.outerHTML + messageDiv.outerHTML;
    }

    onWindowLoad() {
        if (!this.xhrSucceeded) {
            const message = "Your browser does not allow to read local files.";
            this.printError("Error", message);
        } else if (this.isPathRandomized()) {
            const message = "Please move the Game.app to a different folder.";
            this.printError("Error", message);
        } else if (this.error) {
            this.printError(this.error.name, this.error.message);
        } else {
            this.startGame();
        }
    }

    onWindowError(event) {
        if (!this.error) {
            this.error = event.error;
        }
    }

    isPathRandomized() {
        // [Note] We cannot save the game properly when Gatekeeper Path
        //   Randomization is in effect.
        return (
            typeof process === "object" &&
            process.mainModule.filename.startsWith("/private/var")
        );
    }

    startGame() {
        // [Explore] The Effekseer WASM (about 1.2 MB) no longer blocks the
        //   boot. The game starts right away and the runtime is loaded in the
        //   background once the player has left the boot map. Until then an
        //   animation only loses its particle effect: the engine already
        //   tolerates Graphics.effekseer being null.
        this.deferEffekseerRuntime();
        this.eraseLoadingSpinner();
        SceneManager.run(Scene_Boot);
    }

    deferEffekseerRuntime() {
        const main = this;
        const sceneMapStart = Scene_Map.prototype.start;
        // The runtime is not loaded yet, so creating a context now would make
        // Graphics.initialize() fail. onEffekseerLoad() creates it later.
        Graphics._createEffekseerContext = function() {};
        Scene_Map.prototype.start = function() {
            sceneMapStart.apply(this, arguments);
            if ($gameMap.mapId() !== $dataSystem.startMapId) {
                main.initEffekseerRuntime();
            }
        };
        // Fallback for when the player never leaves the boot map.
        setTimeout(() => main.initEffekseerRuntime(), effekseerFallbackDelay);
    }

    initEffekseerRuntime() {
        if (this.effekseerRequested) {
            return;
        }
        this.effekseerRequested = true;
        const onLoad = this.onEffekseerLoad.bind(this);
        const onError = this.onEffekseerError.bind(this);
        effekseer.initRuntime(effekseerWasmUrl, onLoad, onError);
    }

    onEffekseerLoad() {
        // [Explore] The game is already running here, so a failure must only
        //   cost the effects. The stock Graphics._createEffekseerContext()
        //   drops Graphics._app on error, which would kill the running game.
        try {
            const app = Graphics.app;
            const context = app ? effekseer.createContext() : null;
            if (context) {
                context.init(app.renderer.gl);
                context.setRestorationOfStatesFlag(false);
                // init() touched the GL state behind PIXI's back.
                app.renderer.reset();
                Graphics._effekseer = context;
            }
        } catch (e) {
            console.warn("Effekseer is unavailable", e);
        }
    }

    onEffekseerError() {
        console.warn("Failed to load", effekseerWasmUrl);
    }
}

const main = new Main();
main.run();

//-----------------------------------------------------------------------------
