import * as React from "react";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

/** The one box. `asChild` puts its look on another element, such as a list item. */
export function Card({ className, asChild = false, ...props }: React.ComponentProps<"div"> & { asChild?: boolean }) {
	const Comp = asChild ? Slot.Root : "div";
	return <Comp data-slot="card" className={cn("rounded-md border border-border bg-card p-4", className)} {...props} />;
}
