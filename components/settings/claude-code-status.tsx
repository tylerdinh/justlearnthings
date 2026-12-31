"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CLAUDE_CODE_MINIMUM_VERSION, CLAUDE_CODE_SETUP, type ClaudeCodePlatform, type ClaudeCodeStatus, type UserSettings } from "@/src/core";
import { copyText } from "@/lib/copy-text";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { Button } from "@/components/ui/button";
import { Toggle } from "./controls";

export function claudeCodeStatusLabel(status: ClaudeCodeStatus | null): string {
	switch (status?.state) {
		case "not-found": return "Not found";
		case "meets-minimum": return `Version ${status.version} · meets minimum`;
		case "update-required": return `Version ${status.version} · update required`;
		default: return "Version could not be checked";
	}
}

async function readStatus(signal: AbortSignal): Promise<ClaudeCodeStatus> {
	const response = await fetch("/api/claude-code", { cache: "no-store", signal, headers: { "x-learnharness-claude-code": "1" } });
	if (!response.ok) throw new Error("status unavailable");
	const value = await response.json() as ClaudeCodeStatus;
	if (!["not-found", "meets-minimum", "update-required", "version-unchecked"].includes(value.state)
		|| value.minimumVersion !== CLAUDE_CODE_MINIMUM_VERSION
		|| !Object.hasOwn(CLAUDE_CODE_SETUP, value.platform)
		|| (value.version !== null && (typeof value.version !== "string" || !/^\d+\.\d+\.\d+$/.test(value.version)))) throw new Error("invalid status");
	return value;
}

/** A command to type, and a button that copies it. */
function Command({ text, testid }: { text: string; testid: string }) {
	const [copied, setCopied] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const copy = async () => {
		if (!await copyText(text)) return;
		setCopied(true);
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setCopied(false), 1500);
	};
	return <div className="mt-1 flex items-center gap-2">
		<code data-testid={testid} className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-sm border border-border bg-jlt-sunk px-2 py-1 font-mono text-xs text-foreground select-all">{text}</code>
		<Button type="button" size="small" variant="quiet" className="cursor-pointer" onClick={() => void copy()} data-testid={`${testid}-copy`}>{copied ? "Copied" : "Copy"}</Button>
	</div>;
}

/** What to do when Claude Code isn't installed. Having the Claude desktop app is the usual reason to think it is. */
function ClaudeCodeInstallSteps({ platform }: { platform: ClaudeCodePlatform }) {
	const { terminal, install, signIn } = CLAUDE_CODE_SETUP[platform];
	return <div data-testid="setup-claude-steps" className="flex flex-col gap-2 text-xs text-muted-foreground">
		<p>The Claude desktop app isn&apos;t enough; this needs Claude Code.</p>
		<ol className="flex list-decimal flex-col gap-2 pl-4">
			<li>Install it. In {terminal}:<Command text={install} testid="setup-claude-install" /></li>
			<li>Sign in. In {terminal}:<Command text={signIn} testid="setup-claude-sign-in" /></li>
			<li>Click Connect Claude again.</li>
		</ol>
	</div>;
}

/** In first-run setup, when no provider is connected: Claude needs no key, only an installed Claude Code. */
export function ClaudeCodeSetup({ onFound }: { onFound: () => void }) {
	const [busy, setBusy] = useState(false);
	// Where it is missing, or that the check itself didn't go through.
	const [result, setResult] = useState<ClaudeCodePlatform | "failed" | null>(null);
	const check = async () => {
		setBusy(true);
		setResult(null);
		// Turning it on again covers a switch that was off in Settings.
		const on = await fetch("/api/settings/claudeCode", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) }).catch(() => null);
		const status = on?.ok ? await readStatus(AbortSignal.timeout(15_000)).catch(() => null) : null;
		setBusy(false);
		if (!status) setResult("failed");
		else if (status.state === "not-found") setResult(status.platform);
		else onFound();
	};
	return <section data-testid="setup-claude-code" className="flex flex-col gap-2 border-b border-border/60 px-6 py-5">
		<h3 className="font-ui text-sm text-foreground">Claude</h3>
		<p className="text-xs text-muted-foreground">No key needed: the app uses your Claude account through Claude Code. <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">Install Claude Code ↗</a> and sign in, then connect.</p>
		<div className="flex items-center gap-3">
			<Button type="button" size="small" variant="quiet" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy} onClick={() => void check()} data-testid="setup-claude-connect">{busy ? "Checking…" : "Connect Claude"}</Button>
			{result === "failed" && <span role="status" data-testid="setup-claude-failed" className="text-xs text-muted-foreground">Couldn&apos;t check for Claude Code. Try again.</span>}
			{result && result !== "failed" && <span role="status" className="text-xs text-muted-foreground">Claude Code wasn&apos;t found on this computer.</span>}
		</div>
		{result && result !== "failed" && <ClaudeCodeInstallSteps platform={result} />}
	</section>;
}

export function ClaudeCodeInstallationStatus() {
	const [enabled, setEnabled] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [status, setStatus] = useState<ClaudeCodeStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const request = useRef<AbortController | null>(null);
	const settingsRead = useRef<AbortController | null>(null);
	const settingsWrite = useRef<AbortController | null>(null);

	const read = useCallback(async () => {
		settingsRead.current?.abort();
		const controller = new AbortController();
		settingsRead.current = controller;
		setLoaded(false);
		try {
			const response = await fetch("/api/settings", { cache: "no-store", signal: controller.signal });
			if (!response.ok) throw new Error("settings unavailable");
			const body = await response.json() as { settings: UserSettings | null };
			if (!controller.signal.aborted) {
				setEnabled(body.settings?.claudeCode?.enabled !== false);
				setLoaded(true);
				setError(null);
			}
		} catch {
			if (!controller.signal.aborted) setError("Could not load Claude Code settings.");
		}
	}, []);
	useEffect(() => {
		void read();
		return () => { settingsRead.current?.abort(); settingsWrite.current?.abort(); };
	}, [read]);
	useSettingsSaved((section) => { if (section === "claudeCode") void read(); });

	const save = async (next: boolean) => {
		const controller = new AbortController();
		settingsWrite.current = controller;
		settingsRead.current?.abort();
		setSaving(true);
		setError(null);
		try {
			const response = await fetch("/api/settings/claudeCode", { method: "PUT", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ enabled: next }), signal: controller.signal });
			if (!response.ok) throw new Error("settings write failed");
			const body = await response.json() as { settings: UserSettings };
			if (typeof body.settings?.claudeCode?.enabled !== "boolean") throw new Error("invalid settings response");
			if (!controller.signal.aborted) {
				setEnabled(body.settings.claudeCode.enabled);
				notifySettingsSaved("claudeCode");
			}
		} catch {
			if (!controller.signal.aborted) setError("Could not save Claude Code settings.");
		} finally {
			if (!controller.signal.aborted) setSaving(false);
		}
	};

	const refresh = useCallback(async () => {
		if (!enabled) return;
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setBusy(true);
		try {
			const value = await readStatus(controller.signal);
			if (!controller.signal.aborted) setStatus(value);
		} catch {
			if (!controller.signal.aborted) setStatus(null);
		} finally {
			if (!controller.signal.aborted) setBusy(false);
		}
	}, [enabled]);
	useEffect(() => {
		if (enabled) void refresh();
		else { request.current?.abort(); setStatus(null); setBusy(false); }
		return () => request.current?.abort();
	}, [enabled, refresh]);

	return <div className="space-y-2" data-testid="claude-code-installation">
		<div className="flex items-center gap-3">
			<span className="font-prose text-(length:--lh-prose-size) text-foreground">Claude Code</span>
			<Toggle label="Claude Code" checked={enabled} disabled={!loaded || saving} onChange={(next) => void save(next)} />
		</div>
		{error && <p role="alert" className="text-xs text-error">{error}</p>}
		{enabled && <>
			<div className="flex flex-wrap items-center gap-3">
				<span role="status" className="text-xs text-muted-foreground">{busy ? "Checking…" : claudeCodeStatusLabel(status)}</span>
				{!busy && (status?.state === "not-found" || status?.state === "update-required") && <span className="text-xs text-muted-foreground">
					Requires v{CLAUDE_CODE_MINIMUM_VERSION}+ · <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">Setup ↗</a>
				</span>}
				<Button type="button" size="small" variant="quiet" className="cursor-pointer disabled:cursor-not-allowed" disabled={busy} onClick={() => void refresh()} data-testid="claude-code-check-again">Check again</Button>
			</div>
		</>}
	</div>;
}
