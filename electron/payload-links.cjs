"use strict";
// Next loads some packages through links in .next/node_modules. A Windows installer stores what a
// link points at instead, and such a copy can't find the dependencies that sit beside the original.
// So after-pack.cjs swaps the links for a list, and the app makes them again: junctions need no
// admin rights, but they hold absolute paths, so only the installed app knows what to write.
const fs = require("node:fs");
const path = require("node:path");

const listFile = (standalone) => path.join(path.dirname(standalone), "links.json");
const slashes = (file) => file.split(path.sep).join("/");

function replaceLinks(standalone) {
	const root = fs.realpathSync(standalone);
	const links = [];
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			if (!entry.isSymbolicLink()) continue;
			const target = fs.realpathSync(full);
			const to = path.relative(root, target);
			if (to.startsWith("..") || path.isAbsolute(to) || !fs.statSync(target).isDirectory()) throw new Error(`${full} can't be a junction in the installed app: it points at ${target}`);
			links.push({ link: slashes(path.relative(root, full)), to: slashes(to) });
		}
	};
	walk(root);
	for (const { link } of links) fs.rmSync(path.join(root, link), { recursive: true });
	fs.writeFileSync(listFile(standalone), `${JSON.stringify(links, null, "\t")}\n`);
	return links;
}

// A link is only unlinked: Electron's recursive delete follows a junction, and one in a copied app
// folder still points into the original.
function removeOld(file) {
	if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) return fs.rmSync(file, { recursive: true, force: true });
	try { fs.unlinkSync(file); } catch { fs.rmdirSync(file); }
}

// Every start: the folder may have been moved or restored from a backup since.
function restoreLinks(standalone) {
	if (!fs.existsSync(listFile(standalone))) return;
	for (const { link, to } of JSON.parse(fs.readFileSync(listFile(standalone), "utf8"))) {
		const file = path.join(standalone, link);
		const target = path.join(standalone, to);
		try {
			if (fs.realpathSync(file) === fs.realpathSync(target)) continue;
		} catch { /* missing, or points at nothing */ }
		removeOld(file);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.symlinkSync(target, file, "junction");
	}
}

module.exports = { replaceLinks, restoreLinks };
