// No app logic lives here: this spawns the Next standalone server on 127.0.0.1
// and guards the window. The child runs under ELECTRON_RUN_AS_NODE, so the
// runAsNode fuse must stay enabled. The server ships unpacked because native
// modules can't dlopen from an asar; all mutable state lives in userData.

const { app, BrowserWindow, Menu, ipcMain, nativeTheme, session, shell, dialog } = require("electron");
const { pickAttachmentPath } = require("./attachment-picker.cjs");
const { createChatGPT, fileStore } = require("./chatgpt.cjs");
const { attachChatGPTChild, trustedSender, chatGPTControl } = require("./chatgpt-ipc.cjs");
const { createSubscriptions, loadSubscriptionSDK } = require("./subscriptions.cjs");
const { attachSubscriptionChild, subscriptionControl } = require("./subscription-ipc.cjs");
const { desktopAPIHeaders } = require("./desktop-api.cjs");
const { openWebSubscriptionBrowser } = require("./web-subscription-browser.cjs");
const { restoreLinks } = require("./payload-links.cjs");
const { spawnServer, stopServer, endServer } = require("./server-process.cjs");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const PRODUCT_NAME = "Just Learn Things";
const REPOSITORY = "https://github.com/tylerdinh/justlearnthings";

// Names the userData dir; packaged Electron would otherwise use package.json
// "name". Must run before the LH_DEV_URL "-dev" suffix below.
app.setName(PRODUCT_NAME);
const AUTH_FILE = () => path.join(app.getPath("userData"), "auth.json");
const DATA_DIR = () => path.join(app.getPath("userData"), "data");
const LOG_FILE = () => path.join(app.getPath("userData"), "logs", "main.log");

// Gigabytes the app can download again. %APPDATA% is copied between computers on some Windows
// networks, so there they go in the folder that isn't, under a name without spaces.
const RUNTIME_DIR = () => process.platform === "win32" && process.env.LOCALAPPDATA
	? path.join(process.env.LOCALAPPDATA, "JustLearnThings", "runtime")
	: path.join(app.getPath("userData"), "runtime");

function serverEntry() {
	return path.join(process.resourcesPath, "server", "standalone", "server.js");
}

// Lesson demos and walkthrough scenes run model-written code, and their CSP doesn't govern two
// channels that can carry data out in the names they look up or the packets they send:
// - WebRTC's ICE traffic (STUN/TURN). The frames remove the WebRTC constructors and nested
//   frames, and as a backstop WebRTC's direct UDP is off for every web contents in every
//   process. The app itself never uses WebRTC.
// - `<link rel=dns-prefetch>`. Only this Blink setting stops it (the x-dns-prefetch-control meta
//   and --dns-prefetch-disable don't); it must be set before app-ready. The app gives up DNS
//   prefetch for its own links.
app.commandLine.appendSwitch("blink-settings", "dnsPrefetchingEnabled=false");
app.on("web-contents-created", (_event, contents) => {
	contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
});

// The server spawns this binary with --browser-service to drive demos over CDP;
// it prints "BROWSER_SERVICE_CDP <port>" once ready and quits when the parent
// IPC disconnects. A helper is a second instance of this binary, so it must
// branch off before the single-instance lock.
if (process.argv.includes("--browser-service")) {
	const { waitForBrowserService } = require("./browser-service-readiness.cjs");
	// Untrusted demos run here. A new window would escape the page's request guard
	// (src/agent/subagents/headless.ts), so no web contents in the helper may open one.
	// Nor may a page go to an external scheme (smb:, search-ms:, an app's deep link), which would hand
	// its URL to the OS. Web navigations go on to the request guard, which refuses and reports them, so
	// a demo that navigates fails its test as it would fail in the chat's frame.
	app.on("web-contents-created", (_event, contents) => {
		contents.setWindowOpenHandler(() => ({ action: "deny" }));
		contents.on("will-navigate", (event, url) => {
			if (!/^(https?|about):/i.test(url)) event.preventDefault();
		});
	});
	const lifetime = new AbortController();
	const parentClosed = () => {
		lifetime.abort(new Error("browser-service parent IPC disconnected"));
		app.quit();
	};
	(async () => {
		try {
			// Full Windows Electron replaces stdin with synthetic EOF. Use the
			// real Node IPC channel, and refuse to start an unowned helper.
			if (!process.channel || !process.connected) throw new Error("browser-service requires connected parent IPC");
			process.once("disconnect", parentClosed);
			app.dock?.hide();
			const port = await freePort();
			// Must land before app-ready for Chromium to pick it up.
			app.commandLine.appendSwitch("remote-debugging-port", String(port));
			await app.whenReady();
			// Electron grants every permission by default, openExternal (an external scheme's handler) included.
			// Demo pages get none, as in the chat's sandboxed frame.
			session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
			session.defaultSession.setPermissionCheckHandler(() => false);
			// A hidden window keeps the app lifecycle ordinary on every
			// platform (no window-all-closed handler is installed here).
			const win = new BrowserWindow({ show: false });
			await win.loadURL("about:blank");
			// Window load doesn't mean the DevTools endpoint answers yet.
			await waitForBrowserService(port, { signal: lifetime.signal });
			if (!lifetime.signal.aborted) console.log(`BROWSER_SERVICE_CDP ${port}`);
		} catch (err) {
			if (lifetime.signal.aborted) return; // Parent disconnect is normal.
			console.error("browser-service failed:", err);
			app.exit(1);
		}
	})();
} else if (process.argv.includes("--sandbox-blocked")) {
	// From build/AppRun, where Linux keeps Chromium's sandbox from starting. This process runs
	// without one, so it only ever shows a message.
	void app.whenReady().then(explainBlockedSandbox);
} else {
	// Taskbar pins and windows group under the installer's shortcut, which carries the appId.
	if (process.platform === "win32" && app.isPackaged) app.setAppUserModelId("com.justlearnthings.app");

	// The dev shell gets its own userData so it runs beside the packaged app
	// without hitting its lock or touching its data. Must run before the lock.
	if (process.env.LH_DEV_URL) {
		app.setPath("userData", `${app.getPath("userData")}-dev`);
	}

	if (!app.requestSingleInstanceLock()) {
		app.quit();
	} else {
		app.on("second-instance", () => {
			const win = BrowserWindow.getAllWindows()[0];
			if (win) {
				if (win.isMinimized()) win.restore();
				win.focus();
			}
		});
		main().catch(async (error) => {
			if (stopping) return; // quit while starting
			log(`startup failed: ${error?.stack ?? error}`);
			dialog.showErrorBox(`${PRODUCT_NAME} couldn't start`, `${error?.message ?? error}\n\nDetails: ${LOG_FILE()}`);
			if (serverProcess) await stopServer(serverProcess);
			app.exit(1);
		});
	}
}

let serverProcess = null;
let stopping = null;
let chatgpt = null;
let chatgptChild = null;
let subscriptions = null;
let subscriptionChild = null;
// Per-launch request capability, never OAuth tokens and never renderer state.
let desktopAPISecret = null;
let reopenWindow = null;
const trustedAppWindows = new Set();

// The shell must not die to a stray main-side exception (EPIPE, handler races).
process.on("uncaughtException", (err) => {
	try {
		log(`uncaught: ${err?.stack ?? err}`);
	} catch {
		/* nothing left to write to */
	}
});

function freePort() {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, "127.0.0.1", () => {
			const { port } = srv.address();
			srv.close(() => resolve(port));
		});
		srv.on("error", reject);
	});
}

function log(line) {
	const stamp = new Date().toISOString();
	// stdout may be a broken pipe once the launcher exits; don't die on it.
	try {
		console.log(`[lh ${stamp}] ${line}`);
	} catch {
		/* stdout gone — userData/logs/main.log still carries it */
	}
	try {
		fs.mkdirSync(path.dirname(LOG_FILE()), { recursive: true });
		fs.appendFileSync(LOG_FILE(), `[${stamp}] ${line}\n`);
	} catch {
		/* best effort */
	}
}

function startServer(port) {
	if (process.platform === "win32") restoreLinks(path.dirname(serverEntry()));
	const child = spawnServer({
		entry: serverEntry(),
		resources: process.resourcesPath,
		env: {
			...process.env,
			NODE_ENV: "production",
			PORT: String(port),
			HOSTNAME: "127.0.0.1", // the server defaults to 0.0.0.0 — never
			LH_DATA_DIR: DATA_DIR(),
			LH_RUNTIME_DIR: RUNTIME_DIR(),
			// Pass the path, not the keys: a spawn-time copy would shadow key changes
			// made in settings until restart.
			LH_AUTH_FILE: AUTH_FILE(),
			LH_DESKTOP_SERVER: "1",
			LH_DESKTOP_API_SECRET: desktopAPISecret,
		},
	});
	serverProcess = child;
	chatgptChild = attachChatGPTChild(child, chatgpt);
	subscriptionChild = attachSubscriptionChild(child, subscriptions);
	const fwd = (buf) => buf.toString().trimEnd().split("\n").forEach((l) => l && log(`server: ${l}`));
	child.stdout.on("data", fwd);
	child.stderr.on("data", fwd);
	child.on("exit", (code, signal) => {
		log(`server exited (code=${code} signal=${signal})`);
		serverProcess = null;
		chatgptChild?.dispose();
		chatgptChild = null;
		subscriptionChild?.dispose();
		subscriptionChild = null;
		chatgpt?.close();
		subscriptions?.close();
	});
	return child;
}

// Long, because a first start on Windows waits for the virus scanner to read every file.
const BOOT_TIMEOUT_MS = 120_000;

// The standalone server has no ready event, so poll every 25 ms.
function waitUntilUp(url, child) {
	let timer;
	return new Promise((resolve, reject) => {
		// Also for a server that takes the connection and never answers.
		timer = setTimeout(() => reject(new Error(`The app's server never answered on ${url}.`)), BOOT_TIMEOUT_MS);
		child.once("error", reject);
		child.once("exit", (code, signal) => reject(new Error(`The app's server stopped while starting (${signal ?? code}).`)));
		const attempt = () => {
			const req = http.get(url, (res) => {
				res.resume();
				resolve();
			});
			req.on("error", () => {
				if (serverProcess === child) setTimeout(attempt, 25);
			});
		};
		attempt();
	}).finally(() => clearTimeout(timer));
}

// The app stays until the server is gone: it holds the single-instance lock, so the next start
// can't put a second server on the same data.
function stopBeforeQuit(event) {
	chatgpt?.close();
	subscriptions?.close();
	if (!serverProcess) return;
	event.preventDefault();
	stopping ??= stopServer(serverProcess).then(() => app.quit());
}

function explainBlockedSandbox() {
	const choice = dialog.showMessageBoxSync({
		type: "error",
		title: PRODUCT_NAME,
		message: `${PRODUCT_NAME} can't start from this AppImage`,
		detail: "This system doesn't let the AppImage use the sandbox that keeps web content away from your files.\n\n"
			+ "On Ubuntu and Debian, install the .deb instead: it sets this up. To keep the AppImage, follow the instructions.",
		buttons: ["Get the .deb", "Instructions", "Close"],
		defaultId: 0,
		cancelId: 2,
	});
	const page = [`${REPOSITORY}/releases/latest`, `${REPOSITORY}/blob/main/docs/getting-started.md#linux`][choice];
	void (page ? shell.openExternal(page) : Promise.resolve()).catch(() => {}).then(() => app.exit(1));
}

// Only browser and mail schemes may open externally (not smb:, file:, custom
// handlers). Log only the scheme.
const EXTERNAL_LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);
function openExternalLink(target) {
	let scheme = "unparseable";
	try {
		scheme = new URL(target).protocol;
	} catch { /* logged below */ }
	if (EXTERNAL_LINK_SCHEMES.has(scheme)) {
		void shell.openExternal(target);
		return;
	}
	log(`external link blocked (scheme ${scheme.slice(0, 40)})`);
}

function createWindow(url) {
	const win = new BrowserWindow({
		width: 1440,
		height: 900,
		title: PRODUCT_NAME,
		// The app's 60px header bands are the title bar; y 22.5 centers the lights
		// on the header controls rather than the band.
		...(process.platform === "darwin"
			? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 22.5 } }
			: {
				titleBarStyle: "hidden",
				// Don't size the overlay to the 60px bar: it doesn't zoom, so zooming out
				// would cover the bar's border.
				titleBarOverlay: { color: "#2b2622", symbolColor: "#e5e5e5" },
				autoHideMenuBar: true,
			}),
		webPreferences: {
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			...(process.env.LH_DEV_URL ? { additionalArguments: ["--lh-web-subscriptions"] } : {}),
			preload: path.join(__dirname, "preload.cjs"),
		},
		// Matches --background so live resize and first paint don't flash white.
		backgroundColor: "#2b2622",
		show: false,
		minWidth: 640,
		minHeight: 600,
	});

	trustedAppWindows.add(win);
	win.once("closed", () => trustedAppWindows.delete(win));
	const allowedOrigin = () => new URL(url).origin;
	// Electron approves every permission by default. clipboard-sanitized-write is
	// needed for navigator.clipboard.writeText; local-fonts for the font picker;
	// fullscreen for the video player's fullscreen button.
	const allowedPermissions = new Set(["media", "clipboard-sanitized-write", "local-fonts", "fullscreen"]);
	const fromOwnOrigin = (origin, permission) =>
		origin === allowedOrigin() && allowedPermissions.has(permission);
	session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
		const requestOrigin = details.requestingUrl ? new URL(details.requestingUrl).origin : null;
		callback(fromOwnOrigin(requestOrigin, permission));
	});
	session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
		return fromOwnOrigin(origin, permission);
	});

	win.webContents.on("will-navigate", (event, target) => {
		if (new URL(target).origin !== allowedOrigin()) {
			event.preventDefault();
			openExternalLink(target);
		}
	});
	win.webContents.setWindowOpenHandler(({ url: target }) => {
		openExternalLink(target);
		return { action: "deny" };
	});

	void win.loadURL(url);
	// Resend the factor on every load. The key handler catches ⌘= and layout
	// variants the menu's ⌘Plus misses; menu-claimed keys never reach it.
	win.webContents.on("did-finish-load", () => {
		win.webContents.send("lh:zoom", win.webContents.getZoomFactor());
	});
	win.webContents.on("before-input-event", (event, input) => {
		if (input.type !== "keyDown" || !(input.meta || input.control)) return;
		if (input.key === "=" || input.key === "+") zoomStep(win, +1);
		else if (input.key === "-") zoomStep(win, -1);
		else if (input.key === "0") applyZoom(win, 1);
		else return;
		event.preventDefault();
	});

	win.once("ready-to-show", () => win.show());
	return win;
}

// Zoom is handled here instead of by the stock roles, which change it silently:
// the renderer needs the factor to keep its gutters clear of the traffic
// lights, which never move.
const ZOOM_LADDER = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

function zoomStep(win, dir) {
	const current = win.webContents.getZoomFactor();
	const next =
		dir > 0
			? ZOOM_LADDER.find((f) => f > current + 0.001) ?? ZOOM_LADDER[ZOOM_LADDER.length - 1]
			: [...ZOOM_LADDER].reverse().find((f) => f < current - 0.001) ?? ZOOM_LADDER[0];
	applyZoom(win, next);
}

function applyZoom(win, factor) {
	factor = Math.min(2, Math.max(0.75, factor));
	win.webContents.setZoomFactor(factor);
	win.webContents.send("lh:zoom", factor);
}

// Without the Edit roles, Cmd+C/V/A do nothing in the renderer on macOS.
function installMenu() {
	const mac = process.platform === "darwin";
	const template = [
		mac
			? {
				label: app.name,
				submenu: [
					{ role: "about" },
					{ role: "hide" },
					{ role: "hideOthers" },
					{ type: "separator" },
					{ role: "quit" },
				],
			}
			: { label: "File", submenu: [{ role: "quit" }] },
		{ label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
		{
			label: "View",
			submenu: [
				{ role: "reload" },
				{ role: "toggleDevTools" },
				{ type: "separator" },
				{
					label: "Actual Size",
					accelerator: "CommandOrControl+0",
					click: () => applyZoom(BrowserWindow.getAllWindows()[0], 1),
				},
				{
					label: "Zoom In",
					accelerator: "CommandOrControl+Plus",
					click: () => zoomStep(BrowserWindow.getAllWindows()[0], +1),
				},
				{
					label: "Zoom Out",
					accelerator: "CommandOrControl+-",
					click: () => zoomStep(BrowserWindow.getAllWindows()[0], -1),
				},
				{ type: "separator" },
				{ role: "togglefullscreen" },
			],
		},
		{ role: "windowMenu" },
		...(mac ? [] : [{ label: "Help", submenu: [{ role: "about" }] }]),
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function main() {
	app.on("window-all-closed", () => {
		chatgpt?.pause();
		subscriptions?.pause();
		if (process.platform !== "darwin") app.quit();
	});

	app.on("will-quit", stopBeforeQuit);
	process.on("exit", () => serverProcess && endServer(serverProcess));
	// Until the app is ready; then Electron quits on SIGHUP, SIGINT and SIGTERM itself.
	process.on("SIGHUP", () => app.quit());

	// The app is always dark; without this its menus and dialogs follow a light system.
	if (process.platform !== "darwin") nativeTheme.themeSource = "dark";

	await app.whenReady();

	const devUrl = process.env.LH_DEV_URL;
	const url = devUrl ?? `http://127.0.0.1:${await freePort()}`;
	if (!devUrl) {
		desktopAPISecret = randomBytes(32).toString("hex");
		const ownedOrigin = new URL(url).origin;
		// All URLs, not only /api: remove the header again on external redirects.
		session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ["<all_urls>"] }, (details, callback) => {
			callback({ requestHeaders: desktopAPIHeaders(details, ownedOrigin, desktopAPISecret, [...trustedAppWindows]) });
		});
		chatgpt = createChatGPT({
			store: fileStore(path.join(app.getPath("userData"), "chatgpt-credentials.json")),
			openExternal: (target) => shell.openExternal(target),
			onChange: (value) => {
				chatgptChild?.send(value);
				for (const win of BrowserWindow.getAllWindows()) win.webContents.send("lh:chatgpt:changed");
			},
		});
		subscriptions = createSubscriptions({
			directory: app.getPath("userData"),
			loadSDK: () => loadSubscriptionSDK(path.dirname(serverEntry())),
			openExternal: (target) => shell.openExternal(target),
			onChange: (snapshot) => {
				subscriptionChild?.send(snapshot);
				for (const win of BrowserWindow.getAllWindows()) win.webContents.send("lh:subscriptions:changed");
			},
		});
		log(`starting server: ${serverEntry()}`);
		log(`data dir: ${DATA_DIR()}${fs.existsSync(AUTH_FILE()) ? " · auth.json: present" : " · auth.json: ABSENT (no BYOK keys yet)"}`);
		// The SDK loads while the server boots; each subscription operation also awaits ready itself.
		await Promise.all([waitUntilUp(url, startServer(new URL(url).port)), subscriptions.ready]);
		log(`server up: ${url}`);
	} else {
		log(`dev mode: ${devUrl} — waiting for server`);
		const { waitForDevServer } = require("./dev-server-readiness.cjs");
		const startup = new AbortController();
		const cancelStartup = () => startup.abort(new Error("Development startup cancelled by application quit"));
		app.once("before-quit", cancelStartup);
		try {
			await waitForDevServer(devUrl, { signal: startup.signal });
			if (startup.signal.aborted) return;
			log(`dev server ready: ${devUrl}`);
		} catch (error) {
			if (!startup.signal.aborted) {
				log(`dev server startup failed: ${error?.message ?? error}`);
				app.exit(1);
			}
			return;
		} finally {
			app.removeListener("before-quit", cancelStartup);
		}
	}

	// Renderer controls contain no token/URL/code operation. The separate server
	// child is the only recipient of credential leases over inherited IPC.
	ipcMain.handle("lh:chatgpt:control", async (event, command) => {
		if (!trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) || !trustedSender(event, new URL(url).origin, BrowserWindow)) return { error: "Untrusted desktop request." };
		if (!chatgpt || !serverProcess?.connected) return { available: false, pending: false, activeId: null, accounts: [], error: "ChatGPT sign-in requires the desktop app's private server connection. Browser-only and externally launched development servers keep API-key connections." };
		return chatGPTControl(command, chatgpt);
	});

	ipcMain.handle("lh:subscriptions:control", async (event, command) => {
		if (!trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) || !trustedSender(event, new URL(url).origin, BrowserWindow)) throw new Error("Untrusted desktop request.");
		if (!subscriptions || !serverProcess?.connected) {
			if (command?.op === "status") return [];
			throw new Error("Subscription sign-in requires the desktop app's private server connection.");
		}
		return subscriptionControl(command, subscriptions);
	});

	// The dev shell has no browser tabs. Only a one-use action on its own
	// Next server may be resolved here; never accept an arbitrary external URL.
	ipcMain.handle("lh:subscriptions:web-browser", async (event, action) => {
		if (!devUrl || !trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) || !trustedSender(event, new URL(url).origin, BrowserWindow)) throw new Error("Untrusted development request.");
		await openWebSubscriptionBrowser(action, new URL(url).origin, { openExternal: (target) => shell.openExternal(target) });
	});

	ipcMain.handle("lh:attachment:pick", (event, mode) => pickAttachmentPath(event, mode, {
		BrowserWindow, dialog, trustedAppWindows, origin: new URL(url).origin,
	}));

	installMenu();

	// The renderer's first paint can race did-finish-load, so it can also ask.
	ipcMain.handle("lh:zoom:get", (event) => BrowserWindow.fromWebContents(event.sender)?.webContents.getZoomFactor() ?? 1);
	ipcMain.on("lh:expand-window", (event, target) => {
		if (typeof target !== "number" || !Number.isFinite(target) || target <= 0) return;
		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win) return;
		const { x, y, width, height } = win.getBounds();
		if (width < target) win.setBounds({ x, y, width: target, height });
	});
	reopenWindow = () => { chatgpt?.resume(); subscriptions?.resume(); return createWindow(url); };
	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) reopenWindow();
	});
	createWindow(url);
	log(`window open: ${url}`);
}