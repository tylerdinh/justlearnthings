import { strict as assert } from "node:assert";
import { test } from "node:test";
import { checkNumeric, formatNumericTolerance, numericInputIssue, validateNumericAnswer, type NumericAnswer } from "../src/core/numeric.ts";

function key(value: string, unit?: string, tolerance = "0", kind: "absolute" | "relative" = "absolute"): NumericAnswer {
	return { value, unit, tolerance: { kind, value: tolerance } };
}

test("equivalent numeric forms", () => {
	for (const [value, input] of [
		["0.5", ".5"], ["0.5", "1/2"], ["1/2", "+0.50"], ["-0.75", " −3 / 4 "],
		["0.005", "5e-3"], ["32000", "3.2×10^4"], ["32000", "3.2 * 10^4"],
		["-42", "-4.2E+1"], ["0", "-0"],
	] as const) assert.equal(checkNumeric(key(value), input), "correct", input);
});

test("blank and malformed answers never become zero", () => {
	assert.equal(checkNumeric(key("0"), "  "), "unanswered");
	for (const input of ["1/0", "NaN", "Infinity", ".", "0 km", "0x0", "0+0", "1//2", "1e", "0e9999999", "0".repeat(129)]) {
		assert.equal(checkNumeric(key("0"), input), "invalid-number", input);
	}
});

test("absolute tolerance includes both edges without rounding", () => {
	const answer = key("9.81", undefined, ".05");
	for (const input of ["9.76", "9.86"]) assert.equal(checkNumeric(answer, input), "correct");
	for (const input of ["9.759999999999999999", "9.860000000000000001"]) assert.equal(checkNumeric(answer, input), "outside-tolerance");
	assert.equal(checkNumeric(key("0", undefined, "1/3"), "-1/3"), "correct");
	assert.equal(checkNumeric(key("9007199254740992"), "9007199254740993"), "outside-tolerance");
});

test("relative tolerance scales with the magnitude of the expected value", () => {
	for (const sign of ["", "-"]) {
		const answer = key(sign + "100", undefined, ".02", "relative");
		for (const input of ["98", "102"]) assert.equal(checkNumeric(answer, sign + input), "correct");
		for (const input of ["97.99", "102.01"]) assert.equal(checkNumeric(answer, sign + input), "outside-tolerance");
	}
});

test("compatible units across all twelve families", () => {
	for (const [value, unit, input, symbol] of [
		["1", "m", "100", "cm"], ["1", "kg", "1000", "g"], ["60", "s", "1", "min"],
		["1", "h", "60", "min"], ["1", "m²", "10000", "cm^2"], ["1", "mL", "1", "cm^3"],
		["10", "m/s", "36", "km/h"], ["9.8", "m/s²", "980", "cm/s^2"],
		["1", "kN", "1000", "N"], ["1", "kWh", "3.6", "MJ"], ["1", "MW", "1e9", "mW"],
		["1", "bar", "100", "kPa"], ["1", "MHz", "1000", "kHz"], ["1", "μm", "1", "µm"],
	] as const) {
		assert.equal(checkNumeric(key(value, unit), input, symbol), "correct", symbol);
		assert.equal(checkNumeric(key(input, symbol), value, unit), "correct", unit);
	}
});

test("conversion precedes tolerance and preserves unit requirements", () => {
	const answer = key("1", "m", ".01");
	assert.equal(checkNumeric(answer, "101", "cm"), "correct");
	assert.equal(checkNumeric(answer, "101.01", "cm"), "outside-tolerance");
	assert.equal(checkNumeric(answer, "1"), "missing-unit");
	for (const symbol of ["kg", "M", "constructor", "m²"]) assert.equal(checkNumeric(answer, "1", symbol), "incompatible-unit");
	assert.equal(checkNumeric(key("1"), "1", "m"), "incompatible-unit");
});

test("invalid answer keys fail validation instead of penalizing learners", () => {
	assert.equal(validateNumericAnswer(key("0")), null);
	for (const answer of [key("1/0"), key("1", "unknown"), key("1", undefined, "-1"), key("0", undefined, ".01", "relative")]) {
		assert.ok(validateNumericAnswer(answer));
		assert.throws(() => checkNumeric(answer, "1"));
	}
});

test("draft validation allows skipped questions and checks format without grading", () => {
	assert.equal(numericInputIssue(" ", " ", true), null);
	assert.equal(numericInputIssue("0"), null);
	assert.equal(numericInputIssue("1/2"), null);
	assert.equal(numericInputIssue("3.2×10^4", "m/s^2", true), null);
	assert.equal(numericInputIssue("5e-3", "kg", true), null);
	assert.equal(numericInputIssue("1/0")?.field, "text");
	assert.equal(numericInputIssue("", "cm", true)?.field, "text");
	assert.equal(numericInputIssue("42", "", true)?.field, "unit");
	assert.equal(numericInputIssue("42", "unknown", true)?.field, "unit");
});

test("results display exact, absolute and relative tolerances without rounding", () => {
	assert.equal(formatNumericTolerance(key("1")), "Exact match");
	assert.equal(formatNumericTolerance(key("1", "m", "0.1")), "±0.1 m");
	assert.equal(formatNumericTolerance(key("1", "m", "0.01", "relative")), "±1%");
	assert.equal(formatNumericTolerance(key("1", undefined, "5e-3", "relative")), "±0.5%");
	assert.equal(formatNumericTolerance(key("1", undefined, "1/3", "relative")), "Relative tolerance of 1/3");
});
