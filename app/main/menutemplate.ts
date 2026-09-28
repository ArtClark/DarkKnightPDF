import type { MenuItemConstructorOptions } from "electron";
import { shell } from "electron";
import { basename } from "node:path";
import { openSettings } from "./settings";

// Callbacks the main process hands over so the template can stay free of
// store/window state.
type MenuActions = {
	openNewPDF: () => void;
	openRecentFile: (file: string) => void;
	clearRecentFiles: () => void;
	print: () => void;
};

// The parent folder is stripped from the label - the full path is kept as the
// tooltip so a recent entry is still identifiable when the file names match.
// No accelerators here on purpose: Ctrl+1..9 are already bound to tab
// switching, so the entries are numbered labels only.
function recentFileSubmenu(
	recentFiles: string[],
	actions: MenuActions,
): MenuItemConstructorOptions[] {
	if (recentFiles.length === 0) {
		return [{ label: "No Recent Files", enabled: false }];
	}
	const items: MenuItemConstructorOptions[] = recentFiles.map((file, i) => ({
		label: `${i + 1}  ${basename(file)}`,
		toolTip: file,
		click: () => {
			actions.openRecentFile(file);
		},
	}));
	items.push({ type: "separator" });
	items.push({
		label: "Clear Recent Files",
		id: "file-clear-recent",
		click: () => {
			actions.clearRecentFiles();
		},
	});
	return items;
}

function createMenu(recentFiles: string[], actions: MenuActions) {
	const menuTemplate: MenuItemConstructorOptions[] = [];
	menuTemplate.push(
		{
			role: "fileMenu",
			label: "File",
			submenu: [
				{
					label: "Open...",
					id: "file-open",
					accelerator: "CmdOrCtrl+O",
					click: () => {
						actions.openNewPDF();
					},
				},
				{
					label: "Open Recent",
					id: "file-open-recent",
					submenu: recentFileSubmenu(recentFiles, actions),
				},
				{ type: "separator" },
				{
					label: "Print",
					id: "file-print",
					accelerator: "CmdOrCtrl+P",
					enabled: false,
					click: () => {
						actions.print();
					},
				},
				{
					label: "Settings",
					id: "settings",
					accelerator: "Alt+s",
					click: async () => {
						openSettings();
					},
				},
			],
		},
		{
			role: "editMenu",
			label: "Edit",
			submenu: [
				{ role: "undo" },
				{ role: "redo" },
				{ type: "separator" },
				{ role: "cut" },
				{ role: "copy" },
				{ role: "paste" },
			],
		},
		{
			role: "viewMenu",
			label: "View",
			submenu: [
				{ role: "resetZoom" },
				{ role: "zoomIn" },
				{ role: "zoomOut" },
				{ type: "separator" },
				{ role: "togglefullscreen" },
			],
		},
		{
			role: "windowMenu",
			label: "Window",
			submenu: [{ role: "minimize" }],
		},
		{
			role: "help",
			submenu: [
				{
					label: "Learn More",
					click: async () => {
						await shell.openExternal(
							"https://github.com/ArtClark/DarkKnightPDF#readme",
						);
					},
				},
				{
					label: "Report a Bug",
					click: async () => {
						await shell.openExternal(
							"https://github.com/ArtClark/DarkKnightPDF/issues",
						);
					},
				},
				{
					label: "License",
					click: async () => {
						await shell.openExternal(
							"https://github.com/ArtClark/DarkKnightPDF/blob/mistress/LICENSE",
						);
					},
				},
				// No link to the original NightPDF here on purpose - upstream was
				// archived read-only in Aug 2024, so the URL is a dead end.
				// Attribution lives in README.md and package.json instead, where
				// it is part of the record rather than a menu item.
			],
		},
	);
	return menuTemplate;
}

export { createMenu, type MenuActions };
