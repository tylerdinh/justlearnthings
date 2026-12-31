import { GraphScreen } from "@/components/graph-screen";
import { readSettingsRecord } from "@/src/server";
import { modelConfigured } from "@/src/core";

export const dynamic = "force-dynamic";

export default function GraphPage() {
	return <GraphScreen initialConfigured={modelConfigured(readSettingsRecord()?.models)} />;
}
