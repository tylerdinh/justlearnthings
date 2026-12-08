import { WalkthroughScreen } from "@/components/walkthroughs/walkthrough-screen";
import { getWalkthrough, walkthroughCost } from "@/src/server";

// Read per request: the walkthrough changes while it's written and as pauses are answered.
export const dynamic = "force-dynamic";

export default async function WalkthroughPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const walkthrough = getWalkthrough(id);
	return <WalkthroughScreen id={id} initial={walkthrough ? { walkthrough, cost: walkthroughCost(walkthrough) } : null} />;
}
