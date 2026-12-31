import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Unlisted, a size like text-ui reads as a color, and the next text color would remove it.
const twMerge = extendTailwindMerge({
	extend: { classGroups: { "font-size": [{ text: ["title", "section", "read", "ui", "meta"] }] } },
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
