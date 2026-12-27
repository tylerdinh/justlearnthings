import { strict as assert } from "node:assert";
import { test } from "node:test";
import { defaultPracticeConfig, practiceTex, type PracticeProblem } from "../src/core/practice.ts";
import { gradeScans, UnclearScanError, type ScannedItem } from "../src/server/practice-grading.ts";

const distance: PracticeProblem = {
	n: 1, type: "numeric", title: "Distance", points: 1, statement: "Find the distance.",
	answer: { numeric: { value: "1", unit: "m", tolerance: { kind: "absolute", value: "0.01" } } },
	claims: [], solution: ["One meter."],
};
const fraction: PracticeProblem = {
	...distance, n: 2, statement: "Find the ratio.",
	answer: { numeric: { value: "0.5", tolerance: { kind: "absolute", value: "0" } } },
};
const box = { x: 0, y: 0, width: 1, height: 0.2 };
function scan(problem: number, numeric: ScannedItem["numeric"], page = 1): ScannedItem {
	return { problem, numeric, box, text: "working", where: { file: 0, page, box } };
}

test("numeric paper provides separate blank boxes without printing keys", () => {
	const tex = practiceTex({ title: "Test", problems: [distance, fraction], config: defaultPracticeConfig() });
	assert.equal(tex.match(/Answer:/g)?.length, 2);
	assert.equal(tex.match(/Units:/g)?.length, 1);
	assert.equal(tex.match(/\\fbox/g)?.length, 3);
	assert.doesNotMatch(tex, /0\.01|One meter/);
});

test("numeric scans use the final page, exact conversion and inclusive tolerance without grading requests", () => {
	const { local, pending } = gradeScans([distance, fraction], [
		scan(1, { status: "blank" }), scan(1, { status: "answer", value: "101", unit: "cm" }, 2),
		scan(2, { status: "answer", value: "1/2" }),
	]);
	assert.deepEqual(pending, []);
	assert.equal(local.get(1)?.score, 1);
	assert.equal(local.get(1)?.work, "101 cm");
	assert.deepEqual(local.get(1)?.where, { file: 0, page: 2, box });
	assert.equal(local.get(2)?.score, 1);
});

test("unclear or conflicting scans stop grading instead of assigning zero", () => {
	const answer = scan(1, { status: "answer", value: "1", unit: "m" });
	for (const item of [scan(1, { status: "unclear" }), scan(1, undefined), scan(1, { status: "answer", value: "[illegible]" }), scan(1, { status: "answer", value: "2", unit: "m" }, 2)]) {
		assert.throws(() => gradeScans([distance], [answer, item]), UnclearScanError);
	}
	assert.equal(gradeScans([distance], [answer, answer]).local.get(1)?.score, 1);
});

test("blank answers and missing units score zero while other scanned work remains intact", () => {
	const written: PracticeProblem = { ...distance, n: 3, type: "free", answer: { text: "Reasoning" } };
	const { local, pending } = gradeScans([distance, fraction, written], [
		scan(1, { status: "answer", value: "1" }), scan(2, { status: "blank" }),
		scan(3, undefined), scan(3, undefined, 2),
	]);
	assert.equal(local.get(1)?.score, 0);
	assert.match(local.get(1)?.wrong ?? "", /units are missing/);
	assert.equal(local.get(2)?.score, 0);
	assert.deepEqual(pending, [{ problem: written, work: "working\n\nworking" }]);
});
