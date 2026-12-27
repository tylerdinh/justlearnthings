import type { PageItem } from "../agent/practice/grader.ts";
import { checkNumeric, type NumericAnswer } from "../core/numeric.ts";
import {
	choiceLetter, scoreChoice, type InAppAnswer, type PracticeProblem, type QuestionResult, type WorkLocation,
} from "../core/practice.ts";

function expectedAnswer(key: NumericAnswer): string {
	const unit = key.unit ? ` ${key.unit}` : "";
	const { kind, value } = key.tolerance;
	const tolerance = kind === "absolute" ? `±${value}${unit}` : `relative tolerance ${value}`;
	return `Expected ${key.value}${unit} (${tolerance}).`;
}

/** Partition before resolving a model. Only written responses need a grading request. */
export function gradeInApp(problems: readonly PracticeProblem[], answers: Record<string, InAppAnswer>) {
	const local = new Map<number, QuestionResult>();
	const pending: { problem: PracticeProblem; work: string }[] = [];
	for (const p of problems) {
		const { n, points } = p;
		const a = answers[String(n)];
		if (p.type === "numeric") {
			const key = p.answer.numeric;
			if (!key) throw new Error(`Question ${n} is missing its numeric answer key.`);
			const text = a?.text ?? "";
			const unit = a?.unit ?? "";
			const work = [text.trim(), unit.trim()].filter(Boolean).join(" ");
			const outcome = checkNumeric(key, text, unit);
			const base = { n, points, ...(work ? { work } : {}) };
			if (outcome === "correct") {
				local.set(n, { ...base, score: points });
			} else {
				const reasons = {
					"outside-tolerance": "Your answer is outside the accepted range.",
					"incompatible-unit": "The units are incompatible.",
					"missing-unit": "The units are missing.",
					"invalid-number": "The number could not be read.",
					unanswered: "No answer given.",
				};
				local.set(n, { ...base, score: 0, wrong: `${reasons[outcome]} ${expectedAnswer(key)}` });
			}
		} else if (p.type === "mc" || p.type === "multi") {
			const picked = a?.choices ?? [];
			const score = scoreChoice(p, picked);
			const work = picked.length ? `Chose ${picked.map(choiceLetter).join(", ")}` : "";
			const right = (p.answer.choices ?? []).map(choiceLetter).join(", ");
			const wrong = work ? `The right ${p.type === "mc" ? "answer is" : "answers are"} ${right}.` : "No answer given.";
			local.set(n, { n, points, score, ...(work ? { work } : {}), ...(score < points ? { wrong } : {}) });
		} else {
			pending.push({ problem: p, work: a?.text?.trim() ?? "" });
		}
	}
	return { local, pending };
}

export class UnclearScanError extends Error {}

export type ScannedItem = PageItem & { where: WorkLocation };

/** Use the page containing the final answer, even when working starts on an earlier page. */
export function gradeScans(problems: readonly PracticeProblem[], items: readonly ScannedItem[]) {
	const answers: Record<string, InAppAnswer> = {};
	const where = new Map<number, WorkLocation>();
	const pending: ReturnType<typeof gradeInApp>["pending"] = [];
	for (const problem of problems) {
		const parts = items.filter(i => i.problem === problem.n);
		if (parts[0]) where.set(problem.n, parts[0].where);
		if (problem.type !== "numeric") {
			pending.push({ problem, work: parts.map(i => i.text).join("\n\n") });
			continue;
		}
		for (const item of parts) {
			const reading = item.numeric;
			if (reading?.status === "blank") continue;
			const previous = answers[problem.n];
			if (reading?.status !== "answer" || !reading.value.trim() || /\[illegible\]/i.test(reading.value + (reading.unit ?? "")) ||
				(previous && (previous.text !== reading.value.trim() || previous.unit !== reading.unit?.trim()))) {
				throw new UnclearScanError(`Question ${problem.n}: the final answer or units are unclear or conflicting. Replace the affected upload with a clear copy showing one final answer.`);
			}
			answers[problem.n] = { text: reading.value.trim(), unit: reading.unit?.trim() };
			where.set(problem.n, item.where);
		}
	}
	const { local } = gradeInApp(problems.filter(p => p.type === "numeric"), answers);
	for (const [n, result] of local) result.where = where.get(n);
	return { local, pending, where };
}
