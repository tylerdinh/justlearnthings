import { writeExercise, type ExerciseWriterOptions } from "../agent/exercise/writer.ts";
import { piEngineForSpec } from "../agent/models.ts";
import type { ExerciseOrigin } from "../core/exercises.ts";
import { resolveRoleSpec } from "../core/settings-resolution.ts";
import { exerciseId, readExerciseRecord } from "../store/exercises.ts";
import { createExercise, getExercise, requireLesson } from "./exercises.ts";
import { stores } from "./stores.ts";

export function mainExerciseEngine() {
	const spec = resolveRoleSpec("teacher", stores.settingsStore.readSettings());
	if (!spec) throw new Error("Set a Main model in Settings → Models.");
	return piEngineForSpec(spec, true);
}

// Return only the public projection. Never attach the writer's messages to the teaching turn.
export async function generateExercise(origin: ExerciseOrigin, options: Omit<ExerciseWriterOptions, "engine">, engine = mainExerciseEngine) {
	requireLesson(origin.chatId);
	const id = exerciseId(origin);
	const existing = readExerciseRecord(origin.chatId, id);
	if (existing) {
		if (existing.origin.nodeId !== origin.nodeId) throw new Error("Exercise belongs to another step.");
		return getExercise(origin.chatId, id);
	}
	options.signal?.throwIfAborted();
	const draft = await writeExercise({ ...options, engine: engine() });
	options.signal?.throwIfAborted();
	return createExercise(origin, draft);
}
