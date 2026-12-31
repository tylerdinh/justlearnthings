import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
	"inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm font-ui whitespace-nowrap transition-[color,background-color,border-color,opacity,transform] outline-none active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				/** The screen's one main action. */
				main: "bg-foreground font-medium text-background hover:opacity-90",
				/** Its line is stronger than a card's, so it still shows on one. */
				quiet: "border border-jlt-faint/50 text-foreground hover:bg-jlt-active",
				/** No box until hovered: toolbars and icons. */
				plain: "hover:bg-jlt-active hover:text-foreground",
				link: "text-jlt-mute underline-offset-2 hover:text-foreground hover:underline active:scale-100",
				danger: "bg-destructive/60 font-medium text-white hover:bg-destructive/50",
			},
			size: {
				default: "h-8 px-3.5 text-ui",
				small: "h-7 px-2.5 text-meta",
				icon: "size-8",
				"icon-small": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
			},
		},
		compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
		defaultVariants: { variant: "main", size: "default" },
	},
);

/** The one button. `asChild` puts its look on a link. */
export function Button({ className, variant, size, asChild = false, ...props }: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
	const Comp = asChild ? Slot.Root : "button";
	return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
