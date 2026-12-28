import { strict as assert } from "node:assert";
import { test } from "node:test";
import { toProblems, writerPrompt } from "../src/agent/practice/writer.ts";
import { defaultPracticeConfig, parsePracticeConfig, validateProblems, type PracticeConfig } from "../src/core/practice.ts";

const config: PracticeConfig = { ...defaultPracticeConfig(), types: ["numeric"], problems: 1 };
const key = { value: "9.8", tolerance: { kind: "relative" as const, value: "0.01" }, unit: "m/s²" };
const base = { title: "Acceleration", statement: "Find the acceleration.", points: 1, solution: ["Divide force by mass."], keywords: ["acceleration"] };
const numeric = { ...base, type: "numeric" as const, answer_numeric: key };
const short = { ...base, type: "short" as const, answer_text: "9.8" };
const prompt = (config: PracticeConfig) => writerPrompt({ config, claims: [], scope: [], style: null });

test("numeric writer keys survive conversion and storage", () => {
	const problems = toProblems({ title: "Physics", problems: [numeric] });
	assert.deepEqual(JSON.parse(JSON.stringify(problems))[0].answer, { numeric: key });
	assert.equal(validateProblems(problems, config), null);
});

test("invalid or conflicting numeric keys request writer repair", () => {
	for (const problem of [
		{ ...numeric, answer_numeric: undefined },
		{ ...numeric, answer_numeric: { ...key, value: "0" } },
		{ ...numeric, answer_numeric: { ...key, unit: "unknown" } },
		{ ...numeric, answer_numeric: { ...key, tolerance: { ...key.tolerance, value: "-1" } } },
		{ ...numeric, answer_text: "9.8" },
	]) {
		assert.match(validateProblems(toProblems({ title: "Physics", problems: [problem] }), config) ?? "", /^Problem 1:/);
	}
});

test("numeric preference respects opt-in and leaves legacy written keys intact", () => {
	assert.match(prompt({ ...config, types: ["short", "numeric"] }), /prefer numeric/);
	assert.doesNotMatch(prompt(defaultPracticeConfig()), /answer_numeric/);
	const old = { ...config, types: ["short" as const] };
	assert.equal(validateProblems(toProblems({ title: "Physics", problems: [short] }), old), null);
	assert.ok(validateProblems(toProblems({ title: "Physics", problems: [numeric] }), old));
});

test("fixed counts and order take priority over numeric preference", () => {
	const parsed = parsePracticeConfig({ topics: [{ label: "Physics" }], mix: { short: 1, numeric: 2 } });
	assert.ok(parsed.ok);
	assert.equal(parsed.config.problems, 3);
	assert.match(prompt(parsed.config), /exact question counts/);
	const check = (problems: (typeof numeric | typeof short)[]) =>
		validateProblems(toProblems({ title: "Physics", problems }), parsed.config);
	assert.equal(check([numeric, numeric, short]), null);
	assert.ok(check([numeric, numeric, numeric]));
	assert.ok(check([short, numeric, numeric]));
});
