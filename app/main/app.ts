/*
NightPDF Dark mode for Ps
Copyright (C) 2021  Advaith Madhukar

This program is free software; you can redistribute it and/or
modify it under the terms of the GNU General Public License
as published by the Free Software Foundation; version 2
of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program; if not, write to the Free Software
Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA  02110-1301, USA.
*/
/* eslint no-unused-vars: [ "error", { "argsIgnorePattern": "^_" } ] */
import {
	app,
	BrowserWindow,
	Menu,
	dialog,
	ipcMain,
	shell,
	nativeTheme,
	Notification,
	type IpcMainEvent,
	type IpcMainInvokeEvent,
} from "electron";
import type { OpenDialogReturnValue } from "electron";
import { parse, join, resolve, dirname } from "node:path";
import { version } from "../../package.json";
import { autoUpdater } from "electron-updater";
import {
	readFileSync,
	mkdirSync,
	accessSync,
	existsSync,
	constants as fsConstants,
} from "node:fs";
import localShortcut from "electron-localshortcut";
import log from "electron-log";
import yargs from "yargs";
import Store from "electron-store";
import {
	nightpdf_schema,
	type NightPDFSettings,
	type Keybinds,
	nightpdf_default_settings,
	RECENT_FILES_MAX,
	KeybindsHelper,
} from "../helpers/settings";
import { createMenu, type MenuActions } from "./menutemplate";
import process from "node:process";

// Workaround if the schema is invalid
// see: https://github.com/sindresorhus/electron-store/issues/116#issuecomment-816515814
const makeStore = (
	options: Store.Options<NightPDFSettings>,
): Store<NightPDFSettings> => {
	try {
		return new Store<NightPDFSettings>(options);
	} catch (e) {
		console.error(e);
		console.log("Resetting configuration...");
		const store = new Store<NightPDFSettings>({
			...options,
			schema: undefined,
		});
		store.clear();
		return new Store<NightPDFSettings>(options);
	}
};

const DEBUG = process.env.DEBUG;
const FLATPAK = process.env.FLATPAK;
const linux = process.platform === "linux";
log.transports.file.level = "debug";
// Avoid an uncaught EPIPE when stdout/stderr is closed (detached wrapper / closed console).
for (const stream of [process.stdout, process.stderr]) {
	(
		stream as NodeJS.WriteStream & {
			on?: (
				event: string,
				cb: (err: NodeJS.ErrnoException) => void,
			) => void;
		}
	)?.on?.("error", (err: NodeJS.ErrnoException) => {
		if (err?.code !== "EPIPE") {
			throw err;
		}
	});
}

/**
 * Is this directory (or a folder a few levels up) the App folder of a
 * PortableApps.com package? Returns the package's Data folder if so.
 *
 * The marker is AppInfo\appinfo.ini - the same thing a PAF scanner looks for.
 * A few levels are walked because the exe is not always directly in App\:
 * 7-Zip Portable, for instance, ships App\7-Zip\7zFM.exe.
 */
function findPortableAppDataDir(exeDir: string): string | null {
	let current = resolve(exeDir);
	for (let depth = 0; depth < 4; depth++) {
		if (existsSync(join(current, "AppInfo", "appinfo.ini"))) {
			return join(dirname(current), "Data");
		}
		const parent = dirname(current);
		if (parent === current) {
			break;
		}
		current = parent;
	}
	return null;
}

/** Create the folder if needed and confirm we can actually write to it. */
function writableConfigDir(dir: string): string | null {
	try {
		mkdirSync(dir, { recursive: true });
		accessSync(dir, fsConstants.W_OK);
		return dir;
	} catch (e) {
		log.debug(`config dir ${dir} is not usable:`);
		log.debug(e);
		return null;
	}
}

/**
 * Where the config file lives.
 *
 * Nothing here is a fixed rule - the layout is probed, because "portable"
 * means something slightly different to every packager. Candidates are tried in
 * order and the first writable one wins:
 *
 *  1. PORTABLE_EXECUTABLE_DIR\data - electron-builder's "portable" target
 *     unpacks the app into a temp folder, so app.getPath("exe") points at the
 *     throwaway copy; this env var is the folder the user actually double
 *     clicked.
 *  2. The parent package's Data\ when we are sitting inside a PortableApps.com
 *     package. Tried before the exe folder because a PAF package keeps user
 *     data in Data\, not next to the binary - this is what keeps a PAF
 *     package tidy and makes "delete the Data folder" a working reset.
 *  3. <exe folder>\data - a plain portable drop, nothing to detect.
 *
 * If none of them is writable - a machine-wide install under Program Files, a
 * read-only stick - it falls back to the per-user location rather than
 * refusing to start.
 *
 * Unpackaged (yarn dev) always uses the per-user location so development does
 * not litter the repository.
 */
function resolveConfigDir(): string {
	if (app.isPackaged) {
		const exeDir = dirname(app.getPath("exe"));
		const candidates: string[] = [];
		if (process.env.PORTABLE_EXECUTABLE_DIR) {
			candidates.push(join(process.env.PORTABLE_EXECUTABLE_DIR, "data"));
		}
		const pafData = findPortableAppDataDir(exeDir);
		if (pafData) {
			candidates.push(pafData);
		}
		candidates.push(join(exeDir, "data"));
		for (const dir of candidates) {
			const usable = writableConfigDir(dir);
			if (usable) {
				return usable;
			}
		}
		log.warn(
			"No portable config folder was writable, falling back to user data:",
		);
	}
	return app.getPath("userData");
}

// electron-store appends the .json extension itself, so this is a base name.
const CONFIG_FILE = "config";
const configDir = resolveConfigDir();

const default_settings = nightpdf_default_settings(version);
const store = makeStore({
	schema: nightpdf_schema,
	defaults: default_settings,
	clearInvalidConfig: true,
	// Both are explicit so the file name/location does not drift with the
	// app name - the whole point of the portable layout.
	name: CONFIG_FILE,
	cwd: configDir,
});

let wins = [];
let menuIsConfigured = false;
// The menu is rebuilt whenever the recent files list changes, so the print
// enable state has to survive the rebuild.
let printingEnabled = false;

const NOTIFICATION_TITLE = "Trans rights";
const NOTIFICATION_BODY = "Trans rights are human rights 🏳️‍⚧️";

//in the future this can be use for migrations
const store_version = store.get("version");
if (store_version) {
	if (store_version !== version) {
		console.log(`update store to ${version}`);
		const general = store.get("general");
		if (general) {
			if (typeof general.DisplayThumbs !== "boolean") {
				general.DisplayThumbs = true;
			}
			store.set("general", general);
		}
		store.set("version", version);
	}
} else {
	store.set("version", version);
}

function getpath(filePath: string) {
	return parse(filePath).base;
}

function versionString(): string {
	const pdfjsver = readFileSync(join(__dirname, "../../.pdfjs_version"));
	return `DarkKnightPDF: ${version} PDF.js: ${pdfjsver} Electron: v${process.versions.electron}`;
}

function setkeybind(id: string, command: Keybinds) {
	const storeKeybinds = store.get("keybinds");
	if (!storeKeybinds) {
		throw new Error("keybinds not found in store");
	}
	storeKeybinds[id] = command;
	console.debug("id", id);
	console.debug("command", command);
	console.debug(storeKeybinds);
	store.set("keybinds", storeKeybinds);
}

/* ------------------------------------------------------------------ */
/* Recent files                                                        */
/* ------------------------------------------------------------------ */

// Windows and macOS treat paths case-insensitively, so the same file reached
// through a different casing must not become a second entry.
function sameFile(a: string, b: string): boolean {
	if (a === b) {
		return true;
	}
	if (process.platform === "win32" || process.platform === "darwin") {
		return a.toLowerCase() === b.toLowerCase();
	}
	return false;
}

// Returns the list with anything that no longer exists dropped. Files are
// local to one machine, so a recent list carried over to another PC is mostly
// dead entries - they are pruned the moment we look at them.
function getRecentFiles(): string[] {
	const stored = store.get("recentFiles") ?? [];
	const alive = stored.filter((file) => existsSync(file));
	if (alive.length !== stored.length) {
		log.debug(
			`pruned ${stored.length - alive.length} missing recent file(s)`,
		);
	}
	// An over-long list can only come from a hand edited config, since
	// addRecentFile() always trims. Bring it back to the cap here so the menu
	// and the store agree on what the list is.
	const kept = alive.slice(0, RECENT_FILES_MAX);
	if (kept.length !== alive.length) {
		log.debug(
			`dropped ${alive.length - kept.length} recent file(s) over the cap`,
		);
	}
	if (kept.length !== stored.length) {
		store.set("recentFiles", kept);
	}
	return kept;
}

function addRecentFile(filePath: string): void {
	if (!filePath) {
		return;
	}
	const list = getRecentFiles().filter((file) => !sameFile(file, filePath));
	list.unshift(filePath);
	store.set("recentFiles", list.slice(0, RECENT_FILES_MAX));
	rebuildMenu();
}

function clearRecentFiles(): void {
	if (store.get("recentFiles")?.length) {
		store.set("recentFiles", []);
		rebuildMenu();
	}
}

/* ------------------------------------------------------------------ */
/* Menu                                                                */
/* ------------------------------------------------------------------ */

function buildApplicationMenu(): Menu {
	const menu = Menu.buildFromTemplate(
		createMenu(getRecentFiles(), menuActions),
	);
	// Print is disabled until a document is loaded; the renderer reports back.
	const print = menu.getMenuItemById("file-print");
	if (print) {
		print.enabled = printingEnabled;
	}
	return menu;
}

function rebuildMenu(): void {
	Menu.setApplicationMenu(buildApplicationMenu());
}

/* ------------------------------------------------------------------ */
/* Opening documents                                                   */
/* ------------------------------------------------------------------ */

function openFiles(files: string[]): void {
	if (files.length === 0) {
		return;
	}
	if (wins.length === 0) {
		createWindow(files);
		return;
	}
	const focusedWin = BrowserWindow.getFocusedWindow();
	if (focusedWin) {
		focusedWin.webContents.send("file-open", files, DEBUG);
		if (store.store.general.MaximizeOnOpen) {
			focusedWin.maximize();
		}
	}
}

function openNewPDF(): void {
	const focusedWin = BrowserWindow.getFocusedWindow();
	const options: Electron.OpenDialogOptions = {
		properties: ["openFile", "multiSelections"],
		filters: [{ name: "PDF Files", extensions: ["pdf"] }],
	};
	const promise = focusedWin
		? dialog.showOpenDialog(focusedWin, options)
		: dialog.showOpenDialog(options);
	promise.then((dialogReturn: OpenDialogReturnValue) => {
		openFiles(dialogReturn.filePaths);
	});
}

function openRecentFile(file: string): void {
	if (!existsSync(file)) {
		log.debug(`recent file is gone: ${file}`);
		// getRecentFiles() prunes it and the rebuild drops the menu entry.
		store.set("recentFiles", getRecentFiles());
		rebuildMenu();
		return;
	}
	openFiles([file]);
}

function printActiveDocument(): void {
	const focusedWin = BrowserWindow.getFocusedWindow();
	if (focusedWin) {
		focusedWin.webContents.send("file-print");
	}
}

const menuActions: MenuActions = {
	openNewPDF,
	openRecentFile,
	clearRecentFiles,
	print: printActiveDocument,
};

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpcHandlers(): void {
	ipcMain.handle("getPath", (_e: IpcMainInvokeEvent, args: string) => {
		return getpath(args);
	});

	ipcMain.handle("ResolvePath", (_e: IpcMainInvokeEvent, args: string) => {
		return resolve(args);
	});

	// The renderer reports every file it actually loads, which covers the open
	// dialog, drag and drop, the command line, the file association and clicks
	// on this very menu.
	ipcMain.on("AddRecentFile", (_e: IpcMainEvent, filePath: unknown) => {
		if (typeof filePath === "string" && filePath) {
			addRecentFile(filePath);
		}
	});

	ipcMain.on("openExternal", async (_e: IpcMainEvent, url: string) => {
		await shell.openExternal(url);
		log.debug(`${url} is 3rd party content opening externally`);
	});

	ipcMain.on(
		"SetBind",
		(_e: IpcMainEvent, newKeybind: [string, Keybinds]) => {
			setkeybind(newKeybind[0], newKeybind[1]);
		},
	);

	ipcMain.on(
		"SetSetting",
		(_e: IpcMainEvent, newSetting: [string, string, unknown]) => {
			const [settingGroup, key, value] = newSetting;
			const storeSettings = store.get(settingGroup);
			if (!storeSettings) {
				throw new Error(`${settingGroup} not found in store`);
			}
			if (!Object.prototype.hasOwnProperty.call(storeSettings, key)) {
				throw new Error(`${key} not found in ${settingGroup} in store`);
			}
			// @ts-ignore
			storeSettings[key] = value;
			store.set(settingGroup, storeSettings);
		},
	);

	ipcMain.handle("GetSettings", (_e: IpcMainInvokeEvent) => {
		return store.store;
	});

	ipcMain.handle("GetConfigPath", (_e: IpcMainInvokeEvent) => {
		return join(configDir, CONFIG_FILE);
	});

	ipcMain.handle("GetVersion", (_e: IpcMainInvokeEvent) => {
		return versionString();
	});
}

function createWindow(
	filename: string | string[] | null = null,
	page: number | null = null,
) {
	//force dark theme irespective of os theme
	//useful for linux since we don't have a standardised way of detecting dark theme
	nativeTheme.themeSource = "dark";
	// Create the browser window.
	const win = new BrowserWindow({
		width: 550,
		height: 420,
		minWidth: 565,
		icon: join(__dirname, "../assets/icon.png"),
		minHeight: 200,
		webPreferences: {
			sandbox: true,
			webviewTag: true,
			preload: resolve(join(__dirname, "../preload/preload.cjs")),
		},
		resizable: true,
		titleBarStyle: "default",
		show: false,
	});
	if (!(linux && FLATPAK)) {
		try {
			autoUpdater.logger = log;
			autoUpdater.checkForUpdatesAndNotify();
		} catch (e) {
			if (DEBUG) {
				log.error(e);
			}
		}
	}
	wins.push(win);

	// and load the index.html of the app.

	win.loadFile(join(__dirname, "../index.html"));
	const wc = win.webContents;
	// if the window url changes from the inital one,
	// block the change and use xdg-open to open it
	// @ts-ignore - will-navigate is not in the type definition
	wc.on("will-navigate", (e: Event, url: string) => {
		if (url !== wc.getURL()) {
			e.preventDefault();
			if (url.split("/")[0].indexOf("http") > -1) {
				shell.openExternal(url);
				log.debug(`${url} is 3rd party content opening externally`);
			}
		}
	});

	win.once("closed", () => {
		// Dereference the window object, usually you would store windows
		// in an array if your app supports multi windows, this is the time
		// when you should delete the corresponding element.
		wins = [];
	});

	win.webContents.removeAllListeners("did-finish-load");
	win.webContents.once("did-finish-load", () => {
		// avoid race condition
		if (DEBUG) {
			win.webContents.openDevTools();
		}
		if (filename) {
			if (page) {
				win.webContents.send("file-open", [filename, page]);
			} else {
				// biome-ignore lint: don't double wrap array
				filename = Array.isArray(filename) ? filename : [filename];
				win.webContents.send("file-open", filename);
			}
			win.show();
		} else {
			win.show();
		}
		if (fileToOpen) {
			if (store.store.general.MaximizeOnOpen) {
				win.maximize();
			}
		}
	});

	if (!menuIsConfigured) {
		registerIpcHandlers();
		rebuildMenu();
		menuIsConfigured = true;
	}

	ipcMain.removeAllListeners("togglePrinting");
	ipcMain.on("togglePrinting", (_e: IpcMainEvent, msg: string) => {
		printingEnabled = Boolean(msg);
		const menu = Menu.getApplicationMenu();
		if (menu) {
			const print = menu.getMenuItemById("file-print");
			if (print) {
				print.enabled = printingEnabled;
			}
		}
	});

	ipcMain.removeAllListeners("newWindow");
	ipcMain.once("newWindow", (_e: IpcMainEvent, msg: undefined | null) => {
		log.debug("opening ", msg, " in new window");
		createWindow(msg);
	});

	ipcMain.removeAllListeners("resizeWindow");
	ipcMain.once("resizeWindow", (_e: IpcMainEvent, _msg: string) => {
		const { width, height } = win.getBounds();
		if (width < 1000 || height < 650) {
			win.setResizable(true);
			win.setSize(1000, 650);
			win.center();
		}
	});

	ipcMain.removeAllListeners("openNewPDF");
	ipcMain.on("openNewPDF", (_e: IpcMainEvent, _msg: null) => {
		openNewPDF();
	});
}

let fileToOpen: string | string[] = "";
let pageToOpen: number | null = null;

const argv = yargs
	.scriptName("DarkKnightPDF")
	.usage("Usage: $0 [-p] <pdf>")
	.example("$0 -p 5 pdf.pdf", "Loads pdf on the 5th page")
	.option("p", {
		alias: "pages",
		describe: "The page to open in the pdf",
		type: "number",
	})
	.positional("pdf", {
		describe: "The pdf to open",
		type: "string",
		alias: "pdf",
	})
	.array("pdf")
	.describe("help", "Show help.") // Override --help usage message.
	.version(versionString())
	.epilog(`copyright ${new Date().getFullYear()}`)
	.parseSync();

const { p, _ } = argv;
const pdf = _ as string[]; // string[] or number[] force only string[]

if (pdf.length > 0) {
	fileToOpen = pdf;
	if (p) {
		pageToOpen = p;
	}
}

// @ts-ignore - open-file is not in the electron type definitions
app.on("open-file", (e: Event, path: string) => {
	e.preventDefault();
	if (app.isReady()) {
		openFiles([resolve(path.replace("file://", ""))]);
	} else {
		fileToOpen = resolve(path);
	}
});

app.whenReady().then(() => {
	log.info(`config file: ${join(configDir, CONFIG_FILE)}`);

	const keybinds: KeybindsHelper = new KeybindsHelper(
		store.get("keybinds") as Record<string, Keybinds>,
		process.platform,
	);
	if (fileToOpen) {
		if (typeof fileToOpen === "string") {
			fileToOpen.replace("file://", "");
		} else {
			let i: string;
			for (i in fileToOpen) {
				fileToOpen[i] = fileToOpen[i].replace("file://", "");
			}
		}
		if (pageToOpen) {
			createWindow(fileToOpen, pageToOpen);
		} else {
			createWindow(fileToOpen);
		}
	} else {
		createWindow();
	}

	if (process.env.EASTER_EGG) {
		localShortcut.register("shift+alt+T", () => {
			console.log(NOTIFICATION_BODY);
			new Notification({
				title: NOTIFICATION_TITLE,
				body: NOTIFICATION_BODY,
			}).show();
		});
	}

	for (const action of keybinds.actions) {
		for (const trigger of keybinds.getActionKeybindsTrigger(action)) {
			if (!trigger) continue;
			try {
				localShortcut.register(trigger, () => {
					const focusedWin = BrowserWindow.getFocusedWindow();
					if (focusedWin) {
						focusedWin.webContents.send(
							keybinds.getAction(action),
							keybinds.getActionData(action),
						);
					}
				});
			} catch (e) {
				log.warn("failed to register keybind", action, trigger, e);
			}
		}
	}

	// register Ctrl+1 to Ctrl+9 shortcuts
	for (let i = 1; i <= 9; i++) {
		localShortcut.register(`Ctrl+${i}`, () => {
			const focusedWin = BrowserWindow.getFocusedWindow();
			if (focusedWin) {
				focusedWin.webContents.send("switch-tab", i);
			}
		});
	}
});

app.on("window-all-closed", () => {
	if (process.platform !== "darwin") {
		app.quit();
	}
});

app.on("activate", () => {
	if (BrowserWindow.getAllWindows().length === 0) {
		createWindow();
	}
});
