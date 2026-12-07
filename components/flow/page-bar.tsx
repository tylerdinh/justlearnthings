"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { TopBar } from "@/components/top-bar";

/** The title bar of a video or practice page: "Section / Title" on the left, the page's main action at the right end. */
export function PageBar({ section, title, actions, titleTestId }: {
	section: { label: string; href?: string };
	title: ReactNode;
	actions?: ReactNode;
	titleTestId?: string;
}) {
	return (
		<TopBar>
			<nav aria-label="Breadcrumb" className="flex min-w-0 items-center font-ui text-[13px]">
				{section.href
					? <Link href={section.href} className="shrink-0 text-jlt-mute transition-colors hover:text-foreground">{section.label}</Link>
					: <span className="shrink-0 text-jlt-mute">{section.label}</span>}
				<span aria-hidden="true" className="mx-1.5 text-jlt-faint">/</span>
				<span data-testid={titleTestId} className="truncate font-medium text-foreground">{title}</span>
			</nav>
			<span className="flex-1" />
			{actions && <div data-testid="page-actions" className="flex shrink-0 items-center gap-2">{actions}</div>}
		</TopBar>
	);
}
