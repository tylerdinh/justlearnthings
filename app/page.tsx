import { Home } from "@/components/home";
import { listChats, listPractice, listVideoSummaries, readSettingsRecord, startOnClaudeCode, stores } from "@/src/server";
import { resolveSettings, slotsConfigured } from "@/src/core";

// Every navigation re-reads the settings record.
export const dynamic = "force-dynamic";

export default async function HomePage() {
	await startOnClaudeCode();
	const record = readSettingsRecord();
	const rendering = resolveSettings(record ?? null).graph.rendering;
	return (
		<Home
			initialConfigured={slotsConfigured(record?.models)}
			rendering={rendering}
			hasWork={listChats().length > 0 || listPractice().length > 0 || listVideoSummaries().length > 0}
			hasClaims={stores.graphStore.readNodes().length > 0}
		/>
	);
}
