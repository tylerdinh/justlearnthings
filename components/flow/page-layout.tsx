"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The one column for text and forms: 42rem of content, as wide as a lesson's. */
export const pageColumn = "mx-auto w-full max-w-[46rem] px-8";

/** Where every page's content starts. */
export const pageTop = "pt-10";

/** A page with little on it: its content sits a little above the middle, and scrolls when it doesn't fit. */
export function ShortPage({ children, className, testid }: { children: ReactNode; className?: string; testid?: string }) {
	return (
		<div data-testid={testid} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
			<div className="min-h-10 flex-[2]" />
			<div className={cn(pageColumn, "shrink-0", className)}>{children}</div>
			<div className="min-h-10 flex-[3]" />
		</div>
	);
}

/** A short page with only a message, such as "That deck is gone." */
export function PageNotice({ children }: { children: ReactNode }) {
	return <ShortPage className="flex flex-col items-center gap-3 text-center font-ui text-ui text-jlt-mute">{children}</ShortPage>;
}
