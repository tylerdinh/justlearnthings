"use client";

import { useRouter } from "next/navigation";
import { LayersIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { seedDeck } from "./deck-seed";

/** In a lesson's header: a deck from the claims the graph has from this lesson. */
export function MakeFlashcardsButton({ chatId, title }: { chatId: string; title: string }) {
	const router = useRouter();
	return (
		<Hint label="Make flashcards">
			<button type="button" aria-label="Make flashcards" data-testid="lesson-make-flashcards"
				onClick={() => { seedDeck([{ kind: "lesson", id: chatId, label: title || "This lesson" }]); router.push("/flashcards/new"); }}
				className="flex size-7 items-center justify-center rounded-sm text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground">
				<LayersIcon aria-hidden="true" className="size-4" />
			</button>
		</Hint>
	);
}
