"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { TopBar } from "@/components/top-bar";

/** The title bar of a page: its section, then its title unless the page shows that itself, and the page's actions at the right end. */
export function PageBar({ section, title, actions, titleTestId }: {
	section: { label: string; href?: string };
	/** Left out when the page has it as its heading: a title appears once. */
	title?: ReactNode;
	actions?: ReactNode;
	titleTestId?: string;
}) {
	return (
		<TopBar>
			<nav aria-label="Breadcrumb" className="flex min-w-0 items-center font-ui text-ui">
				{section.href
					? <Link href={section.href} className="shrink-0 text-jlt-mute transition-colors hover:text-foreground">{section.label}</Link>
					: <span className="shrink-0 text-jlt-mute">{section.label}</span>}
				{title && <>
					<span aria-hidden="true" className="mx-1.5 text-jlt-mute">/</span>
					<span data-testid={titleTestId} className="truncate font-medium text-foreground">{title}</span>
				</>}
			</nav>
			<span className="flex-1" />
			{actions && <div data-testid="page-actions" className="flex shrink-0 items-center gap-2">{actions}</div>}
		</TopBar>
	);
}
