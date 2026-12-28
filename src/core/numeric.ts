/** Values stay strings on disk. Relative tolerance "0.01" means one percent. */
export interface NumericAnswer {
	value: string;
	tolerance: { kind: "absolute" | "relative"; value: string };
	unit?: string;
}

export type NumericOutcome = "correct" | "outside-tolerance" | "missing-unit" |
	"incompatible-unit" | "invalid-number" | "unanswered";

type Ratio = { n: bigint; d: bigint };

function abs(n: bigint): bigint {
	return n < 0n ? -n : n;
}

// Bound work before constructing BigInts or raising powers. Denominators stay positive.
function parseNumber(input: string): Ratio | null {
	if (typeof input !== "string" || input.length > 128) return null;
	const text = input.trim().replaceAll("−", "-");
	const fraction = /^([+-]?\d+)\s*\/\s*(\d+)$/.exec(text);
	if (fraction) {
		const d = BigInt(fraction[2]!);
		return d === 0n ? null : { n: BigInt(fraction[1]!), d };
	}

	const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:(?:[eE]|\s*[×*]\s*10\s*\^\s*)([+-]?\d+))?$/.exec(text);
	if (!match) return null;
	const exponent = Number(match[2] ?? 0);
	if (Math.abs(exponent) > 1000) return null;
	const mantissa = match[1]!;
	const shift = exponent - (mantissa.split(".")[1]?.length ?? 0);
	const digits = BigInt(mantissa.replace(".", ""));
	return shift >= 0
		? { n: digits * 10n ** BigInt(shift), d: 1n }
		: { n: digits, d: 10n ** BigInt(-shift) };
}

// Compare by cross multiplication so even an inclusive decimal boundary is exact.
function within(actual: Ratio, expected: Ratio, tolerance: Ratio, relative: boolean): boolean {
	const difference = abs(actual.n * expected.d - expected.n * actual.d);
	const scale = relative ? abs(expected.n) : expected.d;
	return difference * tolerance.d <= tolerance.n * actual.d * scale;
}

// Each row is one compatible family. Factors are exact multiples of its base unit.
const families = [
	{ m: "1", mm: ".001", cm: ".01", km: "1000", "μm": "1e-6", nm: "1e-9" },
	{ kg: "1", g: ".001", mg: "1e-6", "μg": "1e-9", t: "1000" },
	{ s: "1", ms: ".001", "μs": "1e-6", ns: "1e-9", min: "60", h: "3600" },
	{ "m²": "1", "mm²": "1e-6", "cm²": "1e-4", "km²": "1e6", ha: "1e4" },
	{ "m³": "1", "mm³": "1e-9", "cm³": "1e-6", "dm³": ".001", L: ".001", mL: "1e-6" },
	{ "m/s": "1", "cm/s": ".01", "km/s": "1000", "km/h": "5/18" },
	{ "m/s²": "1", "cm/s²": ".01", "mm/s²": ".001", "km/s²": "1000" },
	{ N: "1", mN: ".001", kN: "1000", MN: "1e6" },
	{ J: "1", mJ: ".001", kJ: "1000", MJ: "1e6", Wh: "3600", kWh: "3.6e6" },
	{ W: "1", mW: ".001", kW: "1000", MW: "1e6" },
	{ Pa: "1", hPa: "100", kPa: "1000", MPa: "1e6", bar: "1e5" },
	{ Hz: "1", kHz: "1000", MHz: "1e6", GHz: "1e9" },
];

const units = new Map<string, { family: number; factor: Ratio }>();
for (const [family, row] of families.entries()) {
	for (const [symbol, factor] of Object.entries(row)) {
		units.set(symbol, { family, factor: parseNumber(factor)! });
	}
}

export const NUMERIC_UNITS: readonly string[] = [...units.keys()];

function lookup(symbol: string) {
	// Case matters, e.g. mW and MW.
	return units.get(symbol.trim().replaceAll("µ", "μ").replaceAll("^2", "²").replaceAll("^3", "³"));
}

/** Check format only. Never compare with the key or reveal the expected unit family. */
export function numericInputIssue(text = "", unit = "", needsUnit = false) {
	if (!text.trim() && !unit.trim()) return null;
	if (!parseNumber(text)) return { field: "text", message: "Enter a number, such as 0.5, 1/2 or 5e-3." } as const;
	if (needsUnit && !unit.trim()) return { field: "unit", message: "Enter the units for your answer." } as const;
	if (unit.trim() && !lookup(unit)) return { field: "unit", message: "Unknown unit. Check the symbol and capitalization." } as const;
	return null;
}

function parseKey(answer: NumericAnswer) {
	const expected = parseNumber(answer?.value);
	if (!expected) return "Give a valid numeric answer.";
	const tolerance = parseNumber(answer.tolerance?.value);
	if (!tolerance || tolerance.n < 0n) return "Give a nonnegative tolerance.";
	const kind = answer.tolerance.kind;
	if (kind !== "absolute" && kind !== "relative") return "Use absolute or relative tolerance.";
	if (kind === "relative" && expected.n === 0n) return "Use absolute tolerance for zero.";
	const unit = typeof answer.unit === "string" ? lookup(answer.unit) : undefined;
	if (answer.unit !== undefined && !unit) return "Use a supported unit or omit it.";
	return { expected, tolerance, kind, unit };
}

export function validateNumericAnswer(answer: NumericAnswer): string | null {
	const result = parseKey(answer);
	return typeof result === "string" ? result : null;
}

/** An invalid key is a generation error, never a learner mistake. */
export function checkNumeric(answer: NumericAnswer, input: string, symbol = ""): NumericOutcome {
	const key = parseKey(answer);
	if (typeof key === "string") throw new Error(key);
	if (!input.trim()) return "unanswered";
	let actual = parseNumber(input);
	if (!actual) return "invalid-number";
	if (key.unit) {
		if (!symbol.trim()) return "missing-unit";
		const source = lookup(symbol);
		if (!source || source.family !== key.unit.family) return "incompatible-unit";
		// Express the submission in the key's units before applying absolute tolerance.
		const from = source.factor;
		const to = key.unit.factor;
		actual = { n: actual.n * from.n * to.d, d: actual.d * from.d * to.n };
	} else if (symbol.trim()) {
		return "incompatible-unit";
	}
	return within(actual, key.expected, key.tolerance, key.kind === "relative") ? "correct" : "outside-tolerance";
}

export function numericExpectation(key: NumericAnswer): string {
	const unit = key.unit ? ` ${key.unit}` : "";
	const { kind, value } = key.tolerance;
	const tolerance = kind === "absolute" ? `±${value}${unit}` : `relative tolerance ${value}`;
	return `Expected ${key.value}${unit} (${tolerance}).`;
}

/** Keep the original ratio when a short decimal percentage would require rounding. */
export function formatNumericTolerance(key: NumericAnswer): string {
	const { kind, value } = key.tolerance;
	const ratio = parseNumber(value);
	if (!ratio) return value;
	if (ratio.n === 0n) return "Exact match";
	if (kind === "absolute") return `±${value}${key.unit ? " " + key.unit : ""}`;
	const percent = ratio.n * 100n;
	let digits = String(percent / ratio.d);
	let remainder = percent % ratio.d;
	if (remainder) digits += ".";
	for (let i = 0; remainder && i < 8; i++) {
		remainder *= 10n;
		digits += String(remainder / ratio.d);
		remainder %= ratio.d;
	}
	return remainder ? `Relative tolerance of ${value}` : `±${digits}%`;
}
