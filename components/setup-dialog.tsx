"use client";
// Chats can't start until a model is chosen. Saving never sends the draft.
// Staged by dependency: keys first (without a key there are no models to pick), then the model.
// Closable without configuring: the gate is the send interception, not the dialog.

import { useEffect, useRef, useState } from "react";
import { HostDialog } from "@/components/host-dialog";
import { useInteractionLayers } from "@/components/interaction-layers";
import type React from "react";
import { type ModelCatalogEntry, type ModelCatalogResponse, type ModelsSettings, claudeDefault, CUSTOM_PROVIDER } from "@/src/core";
import { prettyModel } from "@/components/usage-format";
import { ModelMenuList } from "@/components/settings/model-menu";
import { MenuShell } from "@/components/menu-shell";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { useModelCatalog } from "@/components/model-catalog";
import { composeModelChoice, emptyModelsNote } from "@/components/settings/model-choice";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { type ProviderKeyInfo, CUSTOM_PROVIDER_INFO, CustomEndpointSetup } from "@/components/settings/keys-section";
import { ProviderMenuList } from "@/components/settings/model-menu";
import { ChatGPTBackgroundAccess } from "@/components/settings/chatgpt-connection";
import { NativeSubscriptionBackgroundAccess, SubscriptionConnections } from "@/components/settings/subscription-connections";
import { populateLevel, THINKING_LABEL } from "@/components/thinking-default";
import { ClaudeCodeSetup } from "@/components/settings/claude-code-status";
import { ThinkingMenuList } from "@/components/settings/model-menu";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

/** No keyed provider means keys first. */
export function setupStage(
	providers: { id: string; keyPresent: boolean }[] | null,
): "loading" | "keys" | "model" {
	if (providers === null) return "loading";
	return providers.some((p) => p.keyPresent) ? "model" : "keys";
}

type ModelSelection = Pick<ModelCatalogEntry, "provider" | "id">;

/** A save that 400s keeps its user-facing error inline. */
export function SetupKeysBody({
	providers,
	provider,
	value,
	saving,
	error,
	menuOpen,
	onToggleMenu,
	onCloseMenu,
	onPick,
	onValue,
	onSave,
	menuAnchor,
	isCustom,
	onCustomSaved,
}: {
	/** Undefined while loading. */
	providers: ProviderKeyInfo[] | undefined;
	provider: ProviderKeyInfo | null;
	value: string;
	saving: boolean;
	error: string | null;
	menuOpen: boolean;
	onToggleMenu: () => void;
	onCloseMenu?: () => void;
	onPick: (p: ProviderKeyInfo) => void;
	onValue: (v: string) => void;
	onSave: () => void;
	menuAnchor: React.RefObject<HTMLDivElement | null>;
	/** The custom endpoint adds a base URL field. All three optional so plain-key callers stay unchanged. */
	isCustom?: boolean;
	onCustomSaved?: () => void;
}) {
	return (
		<div className="flex flex-col gap-3 px-6 py-5" data-testid="setup-stage-keys">
			<div className="flex flex-col gap-2">
				<h3 className="mb-1 font-ui text-xs text-muted-foreground">Or use an API key</h3>
				<div ref={menuAnchor} className="relative max-w-96">
					<button
						type="button"
						aria-label="Provider"
						data-testid="setup-key-provider"
						aria-expanded={menuOpen}
						onClick={onToggleMenu}
						className="flex h-7 w-full items-center gap-1 rounded-sm border border-border bg-background px-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50"
					>
						<span className="min-w-0 flex-1 truncate text-left">{provider ? provider.label : "Pick a provider"}</span>
						<span aria-hidden className="text-muted-foreground">
							▾
						</span>
					</button>
					{menuOpen && (
						<MenuShell
							anchorRef={menuAnchor}
							testid="setup-key-provider-menu"
							onClose={() => { onCloseMenu?.(); return "closed"; }}
							preferredSide="down"
							align="left"
							menuClass="flex w-[22rem] flex-col rounded-lg border border-border bg-card p-2 text-xs"
						>
							<ProviderMenuList providers={providers ?? []} onPick={onPick} />
						</MenuShell>
					)}
				</div>
				{provider && (isCustom ? <CustomEndpointSetup onSaved={onCustomSaved ?? onSave} /> : (
					<div className="flex max-w-96 flex-col gap-2">
						<div className="flex items-center gap-2">
							<input
								type="text"
								value={value}
								onChange={(e) => onValue(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && value.trim()) onSave();
								}}
								placeholder="Paste key"
								aria-label={`${provider.label} key`}
								data-testid="setup-key-input"
								disabled={saving}
								autoFocus
								className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-background px-1.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-muted-foreground/50"
							/>
							<button
								type="button"
								onClick={onSave}
								disabled={saving || !value.trim()}
								data-testid="setup-key-save"
								className="shrink-0 rounded-sm border border-border bg-background px-3 py-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 disabled:cursor-not-allowed disabled:opacity-40"
							>
								{saving ? "Saving" : "Save key"}
							</button>
						</div>
					</div>
				))}
				{error && (
					<p role="alert" data-testid="setup-key-error" className="text-xs text-error">
						{error}
					</p>
				)}
			</div>
			<div className="mt-2 border-t border-border/60 pt-4"><h3 className="mb-3 font-ui text-xs text-muted-foreground">Subscriptions</h3><SubscriptionConnections setup /></div>
		</div>
	);
}

/** The saved choice, or the Claude default. A disconnected model still prefills; only the menu is
 *  restricted to the live catalog. */
function initialChoice(body: ModelCatalogResponse | undefined): { model?: ModelSelection; level?: ThinkingLevel } {
	const model = body?.choice?.model ?? claudeDefault(body?.models ?? []);
	const entry = body?.models.find((m) => m.provider === model?.provider && m.id === model.id);
	const saved = body?.choice?.thinkingLevel;
	return { model, level: entry ? populateLevel(saved, entry.supportedLevels) : saved };
}

interface SetupDialogProps {
	open: boolean;
	onClose: () => void;
	/** Saving never sends the caller's draft. */
	onDone: (models: ModelsSettings) => void;
}

export function SetupDialog(props: SetupDialogProps) {
	// An open owns its draft. Mount-time cache seeding avoids a key-screen
	// first frame, and reopening cannot reuse a previous open's edits.
	return props.open ? <OpenSetupDialog {...props} /> : null;
}

function OpenSetupDialog({ onClose, onDone }: SetupDialogProps) {
	const controller = useInteractionLayers();
	const { catalog, failed, refresh } = useModelCatalog();
	const providerStageSeen = useRef(false);
	const connectionCloseRequested = useRef(false);
	const [{ model: picked, level }, setChoice] = useState(() => initialChoice(catalog));
	const edited = useRef(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [openMenu, setOpenMenu] = useState<"model" | "thinking" | null>(null);
	const [keyProviders, setKeyProviders] = useState<ProviderKeyInfo[] | undefined>(undefined);
	const [keyProvider, setKeyProvider] = useState<ProviderKeyInfo | null>(null);
	const [keyValue, setKeyValue] = useState("");
	const [keySaving, setKeySaving] = useState(false);
	const [keyError, setKeyError] = useState<string | null>(null);
	const [keyMenuOpen, setKeyMenuOpen] = useState(false);
	// The model menus anchor by testid instead; see their MenuShell below.
	const keyTriggerRef = useRef<HTMLDivElement>(null);

	// Bumped by the keys signal so the fetch re-runs and a saved key widens the catalog.
	const [keysTick, setKeysTick] = useState(0);
	useSettingsSaved((section) => {
		if (section === "keys") setKeysTick((t) => t + 1);
	});

	useEffect(() => {
		let cancelled = false;
		fetch("/api/keys")
			.then((r) => r.json())
			.then((b: { providers?: ProviderKeyInfo[] }) => {
				if (cancelled) return;
				setKeyProviders(b.providers ?? []);
				// Claude by default: the key form opens on Anthropic.
				setKeyProvider((p) => p ?? b.providers?.find((x) => x.id === "anthropic") ?? null);
			})
			.catch(() => { if (!cancelled) setKeyProviders([]); });
		return () => { cancelled = true; };
	}, [keysTick]);

	useEffect(() => {
		// Fresh metadata is always used, but a late response cannot reset an edit.
		if (catalog && !edited.current) setChoice(initialChoice(catalog));
	}, [catalog]);

	const stage = setupStage(catalog?.providers ?? null);
	const closeAfterConnection = stage === "model" && providerStageSeen.current && !!catalog?.choice;
	useEffect(() => {
		if (stage === "keys") providerStageSeen.current = true;
		if (closeAfterConnection && !connectionCloseRequested.current) {
			connectionCloseRequested.current = true;
			onClose(); // Connection recovery is not a model-settings save.
		}
	}, [stage, closeAfterConnection, onClose]);

	// Keep setup's existing outside-pointer policy; MenuShell and HostDialog
	// own leaf-first Escape, including while a connection dialog covers setup.
	useEffect(() => {
		const onPointerDown = (e: PointerEvent) => {
			if (!(e.target instanceof Element)) return;
			const t = e.target;
			if (keyMenuOpen && controller.isElementEligible(document.querySelector('[data-testid="setup-key-provider-menu"]'))) {
				if (t.closest("[data-lh-menu]") || t.closest('[data-testid="setup-key-provider"]')) return;
				setKeyMenuOpen(false);
			}
			if (openMenu === null) return;
			if (!controller.isElementEligible(document.querySelector(`[data-testid="setup-${openMenu}-menu"]`))) return;
			if (t.closest("[data-lh-menu]") || t.closest(`[data-testid="setup-${openMenu}"]`)) return;
			setOpenMenu(null);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [controller, openMenu, keyMenuOpen]);

	// Do not briefly paint model pickers between successful connection and
	// closing an already-configured setup. No saved model/thinking writes.
	if (closeAfterConnection) return null;

	/** Shape-gate 400s keep their user-facing line inline. The fresh catalog decides whether to close or advance. */
	async function saveKey() {
		if (!keyProvider || keySaving) return;
		if (!keyValue.trim()) return;
		setKeySaving(true);
		setKeyError(null);
		const res = await fetch(`/api/keys/${encodeURIComponent(keyProvider.envVar)}`, {
						method: "PUT",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ value: keyValue }),
					}).catch(() => null);
		setKeySaving(false);
		if (!res || !res.ok) {
			const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
			setKeyError(res ? (body?.error ?? `Save failed (${res.status})`) : "Save failed. Check your connection and try again.");
			return;
		}
		setKeyProvider(null);
		setKeyValue("");
		notifySettingsSaved("keys");
	}

	async function save() {
		if (!picked || saving) return;
		setSaving(true);
		setError(null);
		const models = composeModelChoice(catalog?.choice ? { strong: catalog.choice } : undefined, picked.provider, picked.id, level);
		const res = await fetch("/api/settings/models", {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(models),
		}).catch(() => null);
		if (!res || !res.ok) {
			setSaving(false);
			setError(res ? `Save failed: ${(await res.json().catch(() => ({}))).error ?? res.status}` : "Save failed. Check your connection and try again.");
			return;
		}
		notifySettingsSaved("models");
		onDone(models);
	}

	const title = stage === "keys" ? "Connect a provider" : "Choose a model";
	// A disconnected model has no metadata; its saved level stays selectable.
	const levelsForPick = (catalog?.models.find((m) => m.id === picked?.id && m.provider === picked?.provider)?.supportedLevels ?? Object.keys(THINKING_LABEL)).map(String);
	const menuButton = "flex h-8 w-full items-center gap-1 rounded-sm border border-border bg-jlt-sunk px-2 font-ui text-ui text-foreground transition-colors hover:border-jlt-faint disabled:cursor-not-allowed disabled:opacity-50";

	const keysBody = <SetupKeysBody
		providers={keyProviders ? [...keyProviders, CUSTOM_PROVIDER_INFO] : undefined}
		provider={keyProvider}
		value={keyValue}
		saving={keySaving}
		error={keyError}
		menuOpen={keyMenuOpen}
		menuAnchor={keyTriggerRef}
		isCustom={keyProvider?.id === CUSTOM_PROVIDER.id}
		onCustomSaved={() => { setKeyProvider(null); notifySettingsSaved("keys"); }}
		onToggleMenu={() => setKeyMenuOpen((v) => !v)}
		onCloseMenu={() => setKeyMenuOpen(false)}
		onPick={(p) => { setKeyProvider(p); setKeyMenuOpen(false); setKeyError(null); }}
		onValue={setKeyValue}
		onSave={() => void saveKey()}
	/>;

	return <HostDialog open onClose={() => { onClose(); return "closed"; }} aria-label={title}
		backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80", "data-testid": "setup-backdrop" }}
		frame={<div data-testid="setup-dialog"
			className="settings-dialog-pop flex max-h-[85vh] w-[640px] max-w-[90vw] flex-col overflow-hidden rounded-lg border border-border bg-background"
			onClick={(e) => e.stopPropagation()} />}>
				<header className="flex h-15 shrink-0 items-center gap-3 border-b border-border px-5">
					<h2 className="font-ui text-[15px] font-medium text-foreground">{title}</h2>
					<Hint label="Close" binding="escape" side="left">
<button
						type="button"
						aria-label="Close setup"
						data-testid="setup-close"
						onClick={onClose}
						className="ml-auto text-muted-foreground transition-colors hover:text-foreground"
					>
						✕
					</button>
</Hint>
				</header>

				{failed && (
					<p role="alert" data-testid="setup-catalog-error" className="px-6 py-3 text-sm text-foreground">
						Model catalog could not be loaded. Check the connection and retry. <button type="button" data-testid="setup-retry" className="underline" onClick={refresh}>Retry</button>
					</p>
				)}
				{stage === "loading" ? (
					!failed && <p data-testid="setup-stage-loading" role="status" className="px-6 py-5 text-xs text-muted-foreground">Loading models</p>
				) : stage === "keys" ? (
					<div className="flex flex-col overflow-y-auto"><ClaudeCodeSetup onFound={refresh} />{keysBody}</div>
				) : (
					<div className="flex flex-col gap-4 overflow-y-auto px-6 py-5" data-testid="setup-stage-model">
						<ChatGPTBackgroundAccess provider={picked?.provider} /><NativeSubscriptionBackgroundAccess provider={picked?.provider} />
						<div className="flex items-center gap-2">
							{/* Menus anchor by testid, not a ref: a ref attached in this same commit is still null when MenuShell
							    measures, so the menu would stay invisible until a window resize. */}
							<div className="relative flex-1">
								<Hint label={picked ? `${picked.provider}:${picked.id}` : "Pick a model"}>
									<button type="button" aria-label="Model" data-testid="setup-model" aria-expanded={openMenu === "model"}
										onClick={() => setOpenMenu(openMenu === "model" ? null : "model")} className={menuButton}>
										<span className="min-w-0 flex-1 truncate text-left">{picked ? prettyModel(picked.id) : "Pick a model"}</span>
										<span aria-hidden className="text-muted-foreground">▾</span>
									</button>
								</Hint>
								{openMenu === "model" && (
									<MenuShell anchorTestid="setup-model" testid="setup-model-menu" onClose={() => { setOpenMenu(null); return "closed"; }}
										preferredSide="down" align="left" menuClass="flex w-[22rem] flex-col rounded-lg border border-border bg-card p-2 text-xs">
										<ModelMenuList
											models={catalog?.models ?? (failed ? [] : undefined)}
											effectiveId={picked?.id}
											effectiveProvider={picked?.provider}
											onPick={(m) => {
												edited.current = true;
												// No explicit level: the new model's default. An explicit one rides; Save clamps server-side.
												setChoice({ model: m, level: populateLevel(level, m.supportedLevels) });
												setOpenMenu(null);
											}}
											footer={emptyModelsNote(catalog?.models)}
										/>
									</MenuShell>
								)}
							</div>
							<div className="relative w-28">
								<button type="button" aria-label="Thinking" data-testid="setup-thinking" aria-expanded={openMenu === "thinking"} disabled={!picked}
									onClick={() => setOpenMenu(openMenu === "thinking" ? null : "thinking")} className={menuButton}>
									<span className="min-w-0 flex-1 truncate text-left">{level ? THINKING_LABEL[level] ?? level : "Thinking"}</span>
									<span aria-hidden className="text-muted-foreground">▾</span>
								</button>
								{openMenu === "thinking" && (
									<MenuShell anchorTestid="setup-thinking" testid="setup-thinking-menu" onClose={() => { setOpenMenu(null); return "closed"; }}
										preferredSide="down" align="left" menuClass="flex w-44 flex-col gap-0.5 rounded-lg border border-border bg-card p-2 text-xs">
										<ThinkingMenuList
											levels={levelsForPick}
											effectiveLevel={level}
											onPick={(lv) => {
												edited.current = true;
												setChoice({ model: picked, level: lv as ThinkingLevel });
												setOpenMenu(null);
											}}
										/>
									</MenuShell>
								)}
							</div>
						</div>
						<div className="flex items-center gap-3">
							<Button type="button" data-testid="setup-save" disabled={!picked || saving} onClick={() => void save()}>{saving ? "Saving" : "Save"}</Button>
							{error && <p role="alert" className="text-ui text-error">{error}</p>}
						</div>
					</div>
				)}
		</HostDialog>;
}
