import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { EXERCISES_DIR } from "../../config.ts";
import { validateExerciseRecord, type ExerciseOrigin, type ExerciseRecord } from "../core/exercises.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

function lessonDir(chatId: string): string {
	if (!/^[A-Za-z0-9_-]+$/.test(chatId)) throw new Error("Invalid lesson id.");
	return path.join(/* turbopackIgnore: true */ EXERCISES_DIR, chatId);
}

export function exerciseId({ chatId, messageId, toolCallId, contentIndex }: ExerciseOrigin): string {
	const key = JSON.stringify([chatId, messageId, toolCallId, contentIndex]);
	return "ex_" + createHash("sha256").update(key).digest("hex");
}

function recordFile(chatId: string, id: string): string {
	if (!/^ex_[a-f0-9]{64}$/.test(id)) throw new Error("Invalid exercise id.");
	return path.join(/* turbopackIgnore: true */ lessonDir(chatId), id + ".json");
}

// Private record, never returned by a chat endpoint or stored in the transcript.
export function readExerciseRecord(chatId: string, id: string): ExerciseRecord | null {
	const file = recordFile(chatId, id);
	if (!fs.existsSync(file)) return null;
	const value: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
	validateExerciseRecord(value);
	if (value.origin.chatId !== chatId || value.id !== id || exerciseId(value.origin) !== id) throw new Error("Exercise identity mismatch.");
	return value;
}

export function writeExerciseRecord(record: ExerciseRecord): void {
	validateExerciseRecord(record);
	if (exerciseId(record.origin) !== record.id) throw new Error("Exercise identity mismatch.");
	const file = recordFile(record.origin.chatId, record.id);
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	writeFileAtomicSync(file, JSON.stringify(record), { mode: 0o600 });
}

export function deleteLessonExercises(chatId: string): void {
	fs.rmSync(lessonDir(chatId), { recursive: true, force: true });
}
