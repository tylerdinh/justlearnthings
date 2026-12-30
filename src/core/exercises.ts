import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const EXERCISE_LIMITS = {
	files: 32, fileBytes: 128 * 1024, setBytes: 512 * 1024, reviewBytes: 64 * 1024,
} as const;

const encoder = new TextEncoder();
const bytes = (s: string) => encoder.encode(s).length;
const validText = (s: string) => !s.includes("\0") && !/\p{Cs}/u.test(s);

/** Decode strictly at the upload boundary, before invalid bytes can become replacement characters. */
export function decodeExerciseText(data: Uint8Array): string {
	if (data.byteLength > EXERCISE_LIMITS.fileBytes) throw new Error("Exercise file too large.");
	const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
	if (!validText(text)) throw new Error("Expected UTF-8 text.");
	return text;
}

// Exercise file names are portable project-relative paths, never host filesystem paths.
const DEVICE = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;

export function validateExercisePaths(paths: readonly string[]): void {
	const files = new Set<string>();
	for (const path of paths) {
		const parts = path.split("/");
		if (!validText(path) || bytes(path) > 0xffff || parts.some((p) => bytes(p) > 255 || !p || p !== p.trim() || p.endsWith(".") || DEVICE.test(p) ||
			/[<>:"\\|?*]/.test(p) || /\p{Cc}/u.test(p))) {
			throw new Error("Use portable relative file paths with forward slashes.");
		}
		const key = path.normalize("NFC").toLowerCase();
		if (files.has(key)) throw new Error("Duplicate or conflicting file path.");
		files.add(key);
	}
	for (const key of files) {
		if ([...files].some((p) => p.startsWith(key + "/"))) {
			throw new Error("A file cannot also be a directory.");
		}
	}
}

const strict = { additionalProperties: false };
const text = Type.String({ pattern: "\\S" });
const paths = Type.Array(text, { minItems: 1, maxItems: EXERCISE_LIMITS.files });
const file = Type.Object({ path: text, content: Type.String() }, strict);
const files = Type.Array(file, { minItems: 1, maxItems: EXERCISE_LIMITS.files });
export type ExerciseFile = Static<typeof file>;

// The README and the submission checklist come from the same public fields.
const assignment = Type.Object({
	title: text, goal: text, setup: text, checks: text,
	requirements: Type.Array(Type.Object({ id: text, description: text }, strict), { minItems: 1 }),
	environmentFiles: Type.Array(text, { maxItems: EXERCISE_LIMITS.files }),
	requested: paths, starter: files,
}, strict);
const evaluation = Type.Object({
	solution: files,
	rubric: Type.Array(Type.Object({ requirementId: text, criterion: text }, strict), { minItems: 1 }),
	edgeCases: Type.Array(text), alternatives: Type.Array(text),
}, strict);
export const exerciseDraftSchema = Type.Object({ assignment, evaluation }, strict);
export type ExerciseDraft = Static<typeof exerciseDraftSchema>;
export type ExerciseAssignment = Static<typeof assignment>;

const review = Type.Object({
	summary: text, outcome: Type.Union([Type.Literal("pass"), Type.Literal("revise")]),
	findings: Type.Array(Type.Object({ requirementId: text, evidence: text, finding: text }, strict)),
	corrections: Type.Array(text), style: Type.Array(text),
}, strict);
export type ExerciseReview = Static<typeof review>;
const submission = Type.Object({ files, output: Type.Optional(Type.String()) }, strict);
export type ExerciseSubmission = Static<typeof submission>;
const attempt = Type.Object({
	id: text, submittedAt: text, submission, review: Type.Optional(review),
}, strict);
const origin = Type.Object({ chatId: text, nodeId: text, messageId: text, toolCallId: text, contentIndex: Type.Integer({ minimum: 0 }) }, strict);
export type ExerciseOrigin = Static<typeof origin>;

// One immutable assignment per call occurrence. Nested attempts always refer to that version.
const record = Type.Object({
	version: Type.Literal(1), id: text, origin, draft: exerciseDraftSchema, attempts: Type.Array(attempt),
}, strict);
export type ExerciseRecord = Static<typeof record>;

export function validateExerciseFiles(entries: readonly ExerciseFile[]): void {
	if (!entries.length || entries.length > EXERCISE_LIMITS.files) throw new Error("Expected 1–32 files.");
	validateExercisePaths(entries.map((f) => f.path));
	let total = 0;
	for (const { content } of entries) {
		if (!validText(content)) throw new Error("Expected UTF-8 text.");
		const size = bytes(content);
		if (size > EXERCISE_LIMITS.fileBytes) throw new Error("Exercise file too large.");
		total += size;
	}
	if (total > EXERCISE_LIMITS.setBytes) throw new Error("Exercise file set too large.");
}

export function starterFiles(a: ExerciseAssignment): ExerciseFile[] {
	const readme = [
		"# " + a.title, "## Goal", a.goal, "## Setup", a.setup, "## Implement",
		a.requirements.map((r, i) => (i + 1) + ". " + r.description).join("\n"),
		"## Check locally", a.checks, "## Return for review",
		"Submit these files individually or as a ZIP. You may also include local test output.",
		a.requested.map((p) => "- `" + p + "`").join("\n"),
	].join("\n\n") + "\n";
	return [{ path: "README.md", content: readme }, ...a.starter];
}

// Only requested source and its reference counterparts are review context. Large fixtures
// and dependency files can ship without consuming the review budget.
export function exerciseReviewInput(draft: ExerciseDraft, work: ExerciseSubmission): string {
	const { assignment: a, evaluation: e } = draft;
	if (!Value.Check(submission, work)) throw new Error("Invalid exercise submission.");
	validateExerciseFiles(work.files);
	if (work.files.length !== a.requested.length || work.files.some((f) => !a.requested.includes(f.path) || !f.content.trim())) {
		throw new Error("Submit exactly the requested files with nonblank contents.");
	}
	if (work.output !== undefined && !validText(work.output)) throw new Error("Expected UTF-8 output.");
	const selected = (f: ExerciseFile) => a.requested.includes(f.path);
	const input = JSON.stringify({
		goal: a.goal, requirements: a.requirements, starter: a.starter.filter(selected),
		...e, solution: e.solution.filter(selected), submission: work,
	});
	if (bytes(input) > EXERCISE_LIMITS.reviewBytes) throw new Error("Combined review input exceeds 64 KiB.");
	return input;
}

export function validateExerciseDraft(draft: ExerciseDraft): void {
	if (!Value.Check(exerciseDraftSchema, draft)) throw new Error("Invalid exercise structure.");
	const { assignment: a, evaluation: e } = draft;
	validateExerciseFiles(starterFiles(a));
	validateExerciseFiles(e.solution);
	validateExercisePaths(a.requested);
	validateExercisePaths(a.environmentFiles);
	for (const path of a.environmentFiles) {
		if (!a.starter.some((f) => f.path === path && f.content.trim())) throw new Error("Missing declared environment file.");
	}
	const ids = new Set(a.requirements.map((r) => r.id));
	if (ids.size !== a.requirements.length || e.rubric.some((r) => !ids.has(r.requirementId)) ||
		a.requirements.some((r) => !e.rubric.some((c) => c.requirementId === r.id))) {
		throw new Error("The rubric must cover exactly the published requirements.");
	}
	for (const path of a.requested) {
		const starter = a.starter.find((f) => f.path === path);
		const solution = e.solution.find((f) => f.path === path);
		if (!starter || !/\bTODO\b/i.test(starter.content)) throw new Error("Each requested starter file needs a TODO.");
		if (!solution?.content.trim() || /\bTODO\b/i.test(solution.content)) throw new Error("Each requested file needs a complete reference solution.");
	}
	// Reject assignments that cannot fit even a minimal submission.
	exerciseReviewInput(draft, { files: a.requested.map((path) => ({ path, content: "x" })) });
}

export function validateExerciseRecord(value: unknown): asserts value is ExerciseRecord {
	if (!Value.Check(record, value)) throw new Error("Invalid exercise record.");
	validateExerciseDraft(value.draft);
	const seen = new Set<string>();
	for (const [i, item] of value.attempts.entries()) {
		if (seen.has(item.id) || (i > 0 && value.attempts[i - 1]?.review?.outcome !== "revise")) {
			throw new Error("Invalid exercise attempt sequence.");
		}
		seen.add(item.id);
		exerciseReviewInput(value.draft, item.submission);
		if (!item.review) continue;
		const ids = new Set(item.review.findings.map((f) => f.requirementId));
		const requirements = value.draft.assignment.requirements;
		if (ids.size !== requirements.length || requirements.some((r) => !ids.has(r.id)) ||
			(item.review.outcome === "pass") !== (item.review.corrections.length === 0)) {
			throw new Error("Review must address each requirement and identify required corrections for revision.");
		}
	}
}
