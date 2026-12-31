// Each PUT replaces one whole section; absent fields mean no override.
// The static "prompts" sibling route takes precedence over this segment.

import type { AgentSettings, ModelsSettings } from "@/src/core";
import {
	SETTINGS_SECTIONS,
	allSegmentPaths,
	clampModelsLevels,
	fileAccessConfigurationError,
	promptOverrides,
	readSettingsRecord,
	refreshWorkerRequestAdmission,
	validateModelsSettings,
	writeSettingsRecord,
	type SettingsBodyResult,
} from "@/src/server";

export const dynamic = "force-dynamic";

type AnySectionParser = (body: unknown) => SettingsBodyResult<unknown>;

export async function PUT(request: Request, ctx: { params: Promise<{ section: string }> }) {
	const { section } = await ctx.params;
	const parser = (SETTINGS_SECTIONS as Record<string, AnySectionParser>)[section];
	if (!parser) {
		return Response.json(
			{ error: `unknown settings section "${section}"`, supported: Object.keys(SETTINGS_SECTIONS) },
			{ status: 404 },
		);
	}
	const body = await request.json().catch(() => null);
	const parsed = parser(body);
	if (!parsed.ok) {
		return Response.json({ error: parsed.error }, { status: 400 });
	}
	// Compare against the same record that this whole-section write replaces.
	const record = readSettingsRecord() ?? { version: 1 };
	let agentHealed: AgentSettings | undefined;

	// The parsers only check shapes; these check the catalog and prompt store.
	// An unchanged saved model may stay while unavailable.
	if (section === "models") {
		const verdict = validateModelsSettings(parsed.settings as ModelsSettings, record.models);
		if (!verdict.ok) {
			return Response.json({ error: verdict.error }, { status: 400 });
		}
	}
	if (section === "agent") {
		// A switch whose override file or segment is gone is dropped, not rejected:
		// a 400 would leave the user unable to save settings at all.
		const agent = parsed.settings as AgentSettings;
		const segments = new Set(allSegmentPaths());
		const orphans: string[] = [];
		for (const [path, on] of Object.entries(agent.prompts ?? {})) {
			if (on && (!segments.has(path) || promptOverrides.readOverride(path) === null)) orphans.push(path);
		}
		if (orphans.length > 0) {
			const prompts = { ...(agent.prompts ?? {}) };
			for (const path of orphans) delete prompts[path];
			agentHealed = { ...agent, prompts };
			console.info(`[settings] healed orphaned prompt switch(es) to off: ${orphans.join(", ")}`);
		}
	}

	// A pinned thinking level clamps to the model's nearest supported level
	// instead of failing, so model swaps never error.
	const sectionOut =
		section === "models"
			? clampModelsLevels(parsed.settings as ModelsSettings)
			: section === "agent" && agentHealed
				? agentHealed
				: parsed.settings;

	const next = { ...record, [section]: sectionOut };
	const stored = writeSettingsRecord(next);
	// Lowering the limit never cancels active work.
	refreshWorkerRequestAdmission();
	const fileAccessError = fileAccessConfigurationError();
	return Response.json({ settings: stored, ...(fileAccessError ? { fileAccessError } : {}) });
}
