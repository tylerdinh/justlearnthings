import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gradeInApp } from "../src/server/practice-grading.ts";
import { resultsSummary, type PracticeProblem } from "../src/core/practice.ts";

function numeric(n: number): PracticeProblem {
	return {
		n, type: "numeric", title: "Distance", points: 1, statement: "Find the distance.",
		answer: { numeric: { value: "1", unit: "m", tolerance: { kind: "relative", value: "0.01" } } },
		solution: ["One meter."], keywords: ["distance"], claims: [],
	};
}

test("numeric-only sets never queue grading work, including skipped or malformed answers", () => {
	const problems = [1, 2, 3, 4, 5, 6].map(numeric);
	const { local, pending } = gradeInApp(problems, {
		1: { text: "101", unit: "cm" },
		2: { text: "101.01", unit: "cm" },
		3: { text: "1", unit: "kg" },
		4: { text: "1/0", unit: "m" },
		5: { text: "1" },
	});
	assert.deepEqual(pending, []);
	assert.deepEqual(local.get(1), { n: 1, points: 1, score: 1, work: "101 cm" });
	assert.deepEqual([...local.values()].map(q => q.score), [1, 0, 0, 0, 0, 0]);
	assert.match(local.get(2)?.wrong ?? "", /Expected 1 m .*0.01/);
	assert.match(local.get(3)?.wrong ?? "", /incompatible/);
	assert.match(local.get(4)?.wrong ?? "", /could not be read/);
	assert.match(local.get(5)?.wrong ?? "", /missing/);
	assert.match(local.get(6)?.wrong ?? "", /No answer/);
	assert.equal(resultsSummary(problems, { questions: [...local.values()] }).growth[0]?.keyword, "distance");
});

test("only written questions reach the grader, even if their answers look numeric", () => {
	const problems: PracticeProblem[] = [
		{ ...numeric(1), type: "short", answer: { text: "1" } },
		numeric(2),
		{ ...numeric(3), type: "mc", answer: { choices: [1] } },
		{ ...numeric(4), type: "free", answer: { text: "Explain." } },
		{ ...numeric(5), type: "multi", answer: { choices: [0, 1] } },
	];
	const { local, pending } = gradeInApp(problems, {
		1: { text: " 1 " }, 2: { text: "1/1", unit: "m" }, 3: { choices: [0] },
		4: { text: "Reasoning" }, 5: { choices: [0] },
	});
	assert.deepEqual(pending.map(i => [i.problem.n, i.work]), [[1, "1"], [4, "Reasoning"]]);
	assert.equal(local.get(2)?.score, 1);
	assert.equal(local.get(3)?.wrong, "The right answer is B.");
	assert.equal(local.get(5)?.score, 0.5);
});

test("a missing key fails grading instead of requesting a model or assigning zero", () => {
	assert.throws(() => gradeInApp([{ ...numeric(1), answer: {} }], {}), /missing its numeric answer key/);
});

test("mixed results count questions once and group numeric and legacy keywords at 75%", () => {
	const problems = [1, 2, 3].map(numeric);
	problems.push({ ...numeric(4), type: "short", answer: { text: "1 m" }, points: 4, keywords: ["Distance", "estimation"] });
	const { local, pending } = gradeInApp(problems, {
		1: { text: "1", unit: "m" }, 2: { text: "100", unit: "cm" },
		3: { text: "1e-3", unit: "km" }, 4: { text: "2 m" },
	});
	assert.equal(pending.length, 1);
	const questions = [...local.values(), { n: 4, points: 4, score: 0 }];
	const summary = resultsSummary(problems, { questions });
	assert.equal(summary.share, 0.75);
	assert.deepEqual(summary.strengths, [{ keyword: "distance", earned: 3, possible: 4, share: 0.75, questions: [1, 2, 3, 4] }]);
	assert.deepEqual(summary.growth.map(g => g.keyword), ["estimation"]);
});

test("saved sets without keywords or numeric metadata retain title fallback and partial credit", () => {
	const problem: PracticeProblem = {
		n: 1, title: "Slope", statement: "Find the slope.", solution: ["Divide rise by run."],
		type: "short", answer: { text: "2" }, points: 4, claims: [],
	};
	const { pending } = gradeInApp([problem], { 1: { text: "2" } });
	assert.deepEqual(pending, [{ problem, work: "2" }]);
	const summary = resultsSummary([problem], { questions: [{ n: 1, points: 4, score: 2 }] });
	assert.equal(summary.share, 0.5);
	assert.equal(summary.growth[0]?.keyword, "Slope");
});
