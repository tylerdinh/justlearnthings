import { VIDEO_PALETTE as video, type WtColor } from "@/src/core";

export const sceneColors = {
	ink: video.WHITE, muted: video.GREY_B, red: video.RED, blue: video.BLUE,
	green: video.GREEN, gold: video.ORANGE, purple: video.PURPLE, teal: video.TEAL,
	orange: video.ORANGE, pink: video.PINK, yellow: video.HIGHLIGHT,
} satisfies Record<WtColor, string>;

export const sceneStyle = {
	"--l-bg": video.BG,
	"--l-faint": video.GRID,
	...Object.fromEntries(Object.entries(sceneColors).map(([name, color]) => [`--l-${name}`, color])),
};
