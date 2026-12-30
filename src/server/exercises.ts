import { isDeepStrictEqual } from "node:util";
import { starterFiles, type ExerciseDraft, type ExerciseOrigin, type ExerciseReview, type ExerciseSubmission } from "../core/exercises.ts";
import { chatStore } from "../store/chats.ts";
import { exerciseId, readExerciseRecord, writeExerciseRecord } from "../store/exercises.ts";
import { zip } from "./zip.ts";

export function requireLesson(chatId: string) {
	const chat = chatStore.getChat(chatId);
	if (!chat || chat.id !== chatId || chat.kind === "practice") throw new Error("Lesson not found.");
}

function load(chatId: string, id: string) {
	requireLesson(chatId);
	const record = readExerciseRecord(chatId, id);
	if (!record) throw new Error("Exercise not found.");
	return record;
}

// Public projections deliberately omit the draft, reference, rubric and learner source.
export function getExercise(chatId: string, id: string) {
	const { draft, origin, attempts } = load(chatId, id);
	const { title, goal, requirements, setup, checks, requested } = draft.assignment;
	return {
		id, nodeId: origin.nodeId, title, goal, requirements, setup, checks, requested,
		attempts: attempts.map(({ id, submittedAt, review }) => ({ id, submittedAt, review })),
	};
}

export function createExercise(origin: ExerciseOrigin, draft: ExerciseDraft) {
	requireLesson(origin.chatId);
	const id = exerciseId(origin);
	const existing = readExerciseRecord(origin.chatId, id);
	if (!existing) writeExerciseRecord({ version: 1, id, origin, draft, attempts: [] });
	else if (!isDeepStrictEqual(existing.origin, origin) || !isDeepStrictEqual(existing.draft, draft)) {
		throw new Error("This call already has a different assignment.");
	}
	return getExercise(origin.chatId, id);
}

export function exercisePackage(chatId: string, id: string): Buffer {
	const { assignment } = load(chatId, id).draft;
	return zip(starterFiles(assignment).map((f) => [f.path, Buffer.from(f.content, "utf8")]));
}

// The caller reuses its attempt ID on network retries. No await between reading and writing.
export function saveExerciseAttempt(chatId: string, id: string, attemptId: string, submission: ExerciseSubmission) {
	const record = load(chatId, id);
	const prior = record.attempts.find((a) => a.id === attemptId);
	if (prior) {
		if (!isDeepStrictEqual(prior.submission, submission)) throw new Error("Conflicting submission for this attempt.");
	} else {
		record.attempts.push({ id: attemptId, submittedAt: new Date().toISOString(), submission });
		writeExerciseRecord(record);
	}
	return getExercise(chatId, id);
}

export function saveExerciseReview(chatId: string, id: string, attemptId: string, review: ExerciseReview) {
	const record = load(chatId, id);
	const latest = record.attempts.at(-1);
	if (!latest || latest.id !== attemptId) throw new Error("Stale exercise review.");
	if (latest.review) {
		if (!isDeepStrictEqual(latest.review, review)) throw new Error("Attempt already reviewed.");
	} else {
		latest.review = review;
		writeExerciseRecord(record);
	}
	return getExercise(chatId, id);
}
