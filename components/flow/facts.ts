// The footer facts of the video and practice pages.

/** "$0.31", or null when nothing was priced (Claude Code bills to your plan). */
export function costLabel(cost: number | null): string | null {
	if (cost === null) return null;
	return cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`;
}

/** "provider:model" → "model". */
export const shortModel = (model: string | undefined): string | null => model?.split(":").slice(1).join(":") || null;
