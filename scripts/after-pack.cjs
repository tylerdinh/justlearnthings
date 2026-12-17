const fs = require("node:fs");
const path = require("node:path");
const { replaceLinks } = require("../electron/payload-links.cjs");

module.exports = async function afterPack(context) {
	if (context.electronPlatformName === "win32") {
		const links = replaceLinks(path.join(context.appOutDir, "resources", "server", "standalone"));
		console.log(`[after-pack] ${links.length} links → links.json, made again on start`);
	}
	if (context.electronPlatformName !== "darwin") return;
	// actool's fallback icns for pre-Tahoe macOS caps at 256px and looks soft, so
	// swap in the full-res build/icon.icns after packaging and before signing.
	// macOS 26+ uses Assets.car instead.
	const appBundle = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
	const target = path.join(appBundle, "Contents", "Resources", "icon.icns");
	const source = path.join(context.packager.info.projectDir, "build", "icon.icns");
	fs.copyFileSync(source, target);
	console.log(`[after-pack] pre-Tahoe fallback icns (full-res) → ${target}`);
};
