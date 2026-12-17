// The dev server is externally launched and may still be building core packages
// or compiling its first route. Do not navigate Electron to a refused connection.
const dns = require("node:dns");
const http = require("node:http");
const https = require("node:https");

// Without its usual hints: on a computer with no IPv6 address those leave out ::1, and that can be
// where Next listens for "localhost" (Linux).
const lookup = (hostname, options, callback) => dns.lookup(hostname, { ...options, hints: 0 }, callback);

/**
 * Any HTTP response is ready: a Next development error page must remain visible.
 * A single total deadline also bounds connected servers that never send headers.
 * @param {string} url
 * @param {{signal?: AbortSignal, timeoutMs?: number, retryMs?: number}} [options]
 * @returns {Promise<void>}
 */
async function waitForDevServer(url, { signal, timeoutMs = 120_000, retryMs = 200 } = {}) {
	const target = new URL(url);
	const transport = target.protocol === "http:" ? http : target.protocol === "https:" ? https : null;
	if (!transport) throw new Error("Development server URL must use HTTP or HTTPS");
	return new Promise((resolve, reject) => {
		let settled = false;
		let activeRequest;
		let retryTimer;
		let lastError;
		const finish = (error) => {
			if (settled) return;
			settled = true;
			clearTimeout(deadline);
			clearTimeout(retryTimer);
			signal?.removeEventListener("abort", abort);
			activeRequest?.destroy();
			if (error) reject(error);
			else resolve();
		};
		const abort = () => finish(signal.reason instanceof Error ? signal.reason : new Error("Development server startup cancelled"));
		const deadline = setTimeout(() => finish(new Error(
			`Development server ${url} did not respond within ${timeoutMs}ms`, { cause: lastError },
		)), timeoutMs);
		const attempt = () => {
			if (settled) return;
			const request = transport.get(target, { agent: false, lookup }, response => {
				response.on("error", () => {}); // Closing an unneeded response is intentional.
				response.resume();
				finish();
			});
			activeRequest = request;
			request.once("error", error => {
				if (settled) return;
				lastError = error;
				activeRequest = undefined;
				request.destroy();
				retryTimer = setTimeout(attempt, retryMs);
			});
		};
		signal?.addEventListener("abort", abort, { once: true });
		if (signal?.aborted) abort();
		else attempt();
	});
}
module.exports = { waitForDevServer };
