// Plotting math: axis ticks, sampling curves into drawable pieces, and mapping data to pane
// coordinates. Ported from the math tutor (math-tutor-plugin web/src/visualize/plot.ts). No DOM.

export type Point = [number, number];

/** "Nice" tick values (multiples of 1, 2, or 5 x 10^k) covering [min, max]. */
export function niceTicks(min: number, max: number, target = 8): number[] {
	if (!(max > min)) return [min];
	const raw = (max - min) / target;
	const magnitude = 10 ** Math.floor(Math.log10(raw));
	// The round step whose tick count lands closest to the target.
	const step = [1, 2, 5, 10]
		.map((m) => m * magnitude)
		.reduce((best, s) => (Math.abs((max - min) / s - target) < Math.abs((max - min) / best - target) ? s : best));
	const ticks: number[] = [];
	for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) {
		ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
	}
	return ticks;
}

/** A tick value as short text: 0.5, 2, -1.25, 1e+6. */
export function tickLabel(v: number): string {
	if (v === 0) return "0";
	const a = Math.abs(v);
	if (a >= 1e5 || a < 1e-3) return v.toExponential(0);
	return String(Number(v.toPrecision(4)));
}

/**
 * Sample y = f(x) at `samples` points across [xMin, xMax], split into pieces
 * wherever f is undefined or jumps across most of the visible y-range (an
 * asymptote, e.g. 1/x at 0 or tan x at pi/2), so no false vertical line is drawn.
 */
export function sampleCurve(
	f: (x: number) => number,
	xMin: number,
	xMax: number,
	yMin: number,
	yMax: number,
	samples = 480,
): Point[][] {
	const pieces: Point[][] = [];
	let piece: Point[] = [];
	const span = yMax - yMin;
	const limit = span * 50; // far outside the view: clamp so the path stays drawable
	let prev: Point | null = null;
	for (let i = 0; i <= samples; i++) {
		const x = xMin + ((xMax - xMin) * i) / samples;
		const y = f(x);
		if (!Number.isFinite(y)) {
			if (piece.length > 1) pieces.push(piece);
			piece = [];
			prev = null;
			continue;
		}
		const clamped = Math.max(yMin - limit, Math.min(yMax + limit, y));
		if (prev && Math.abs(clamped - prev[1]) > span * 1.5 && (prev[1] - yMid(yMin, yMax)) * (clamped - yMid(yMin, yMax)) < 0) {
			// A sign-flipping jump bigger than the view: an asymptote between samples.
			if (piece.length > 1) pieces.push(piece);
			piece = [];
		}
		piece.push([x, clamped]);
		prev = [x, clamped];
	}
	if (piece.length > 1) pieces.push(piece);
	return pieces;
}

function yMid(yMin: number, yMax: number): number {
	return (yMin + yMax) / 2;
}

/** Linear map from data coordinates to SVG coordinates (y grows downward). */
export class Scale {
	constructor(
		readonly x: [number, number],
		readonly y: [number, number],
		readonly width: number,
		readonly height: number,
		readonly pad = { left: 44, right: 16, top: 16, bottom: 32 },
	) {}

	sx(x: number): number {
		const [a, b] = this.x;
		return this.pad.left + ((x - a) / (b - a)) * (this.width - this.pad.left - this.pad.right);
	}

	sy(y: number): number {
		const [a, b] = this.y;
		return this.height - this.pad.bottom - ((y - a) / (b - a)) * (this.height - this.pad.top - this.pad.bottom);
	}

	/** Data x for an SVG x (for hover read-outs). */
	invertX(px: number): number {
		const [a, b] = this.x;
		return a + ((px - this.pad.left) / (this.width - this.pad.left - this.pad.right)) * (b - a);
	}

	path(points: Point[]): string {
		return points.map(([x, y], i) => `${i ? "L" : "M"}${this.sx(x).toFixed(2)},${this.sy(y).toFixed(2)}`).join("");
	}
}
