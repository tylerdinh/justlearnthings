// One set of buttons and labels for the video and practice pages (forms, progress, review, results, watch).

export const button = {
	primary:
		"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm bg-foreground px-3.5 font-ui text-[13px] font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.97] disabled:bg-jlt-active disabled:text-jlt-faint disabled:active:scale-100",
	quiet:
		"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border px-3 font-ui text-[13px] text-foreground transition-colors hover:bg-jlt-hover disabled:text-jlt-faint disabled:hover:bg-transparent",
	link: "font-ui text-[13px] text-jlt-mute underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:text-jlt-faint disabled:no-underline",
	/** A full-width action in a list column: left-aligned, growing when its label wraps. */
	list: "flex min-h-8 w-full items-center rounded-sm border border-border px-3 py-1.5 text-left font-ui text-[13px] text-foreground transition-colors hover:bg-jlt-hover disabled:text-jlt-faint disabled:hover:bg-transparent",
} as const;

/** A section's label, in the list and in the reading column alike. */
export const sectionLabel = "mb-1.5 font-ui text-xs text-jlt-mute";

/** A form field's label. */
export const fieldLabel = "mb-2 block font-ui text-[13px] text-jlt-strong";

/** A text input's box. */
export const inputBox =
	"rounded-sm border border-border bg-jlt-sunk px-2.5 font-ui text-sm text-foreground outline-none placeholder:text-jlt-faint focus-within:border-jlt-faint focus:border-jlt-faint";
