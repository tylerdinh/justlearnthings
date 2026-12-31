"use client";

import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

export function ModelPickerPill({ children, className, ...props }: ComponentProps<"button">) {
	return <button type="button" {...props}
		className={cn("flex items-center rounded-sm px-1.5 py-0.5 font-mono text-[11px] text-jlt-mute transition-colors duration-100 hover:bg-jlt-hover hover:text-foreground aria-expanded:bg-jlt-hover aria-expanded:text-foreground", className)}>
		{children}
	</button>;
}
