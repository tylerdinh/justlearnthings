"use client";

import { useRouter } from "next/navigation";
import { MonitorPlayIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { seedWalkthrough } from "./walkthrough-seed";

/** In a lesson's header: a walkthrough on the lesson's topic, covering the claims the graph has from it. */
export function MakeWalkthroughButton({ chatId, title }: { chatId: string; title: string }) {
	const router = useRouter();
	const label = title || "This lesson";
	return (
		<Hint label="Make a walkthrough">
			<button type="button" aria-label="Make a walkthrough" data-testid="lesson-make-walkthrough"
				onClick={() => { seedWalkthrough({ topics: [{ label, claimIds: [] }], lesson: { chatId, label } }); router.push("/walkthroughs/new"); }}
				className="flex size-7 items-center justify-center rounded-sm text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground">
				<MonitorPlayIcon aria-hidden="true" className="size-4" />
			</button>
		</Hint>
	);
}
