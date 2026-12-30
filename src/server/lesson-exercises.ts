import type { PiEngine } from "../agent/models.ts";
import { callUsage } from "../agent/subagents/extraction.ts";
import type { ChatRecord } from "../core/contracts.ts";
import { emit, subscribe } from "../core/events.ts";
import { questionCallsOf } from "../core/question-calls.ts";
import { parseExerciseInput } from "../core/tool-parts.ts";
import { exerciseId, readExerciseRecord } from "../store/exercises.ts";
import { chatStore } from "../store/chats.ts";
import { generateExercise } from "./exercise-generation.ts";
import { getExercise } from "./exercises.ts";
import { sessionCost } from "./pricing.ts";

// Next routes can have separate module copies. Only live work belongs in memory.
// A saved brief without a project or active writer is retryable after a restart.
const globalRuns = globalThis as typeof globalThis & { __jltExerciseRuns?: Map<string, Promise<void>> };
const running = globalRuns.__jltExerciseRuns ??= new Map<string, Promise<void>>();

function pending(chat: ChatRecord | null) {
	if (!chat || chat.kind === "practice") return null;
	const calls = questionCallsOf(chat.messages);
	const call = calls[0];
	if (calls.length !== 1 || call?.tool !== "exercise" || call.status !== "answerable") return null;
	const input = parseExerciseInput(call.input);
	if (!input || !chat.tree?.nodes.some((n) => n.id === input.nodeId)) return null;
	const { nodeId, ...brief } = input;
	const { messageId, contentIndex, toolCallId } = call;
	const origin = { chatId: chat.id, nodeId, messageId, contentIndex, toolCallId };
	return { id: exerciseId(origin), origin, brief };
}

export function pendingExercise(chatId: string) {
	const chat = chatStore.getChat(chatId);
	const request = pending(chat);
	if (!request || !chat) return null;
	const { id, brief } = request;
	const turns = chat.turns?.filter((t) => t.exercise?.id === id && t.exercise.stage === "write") ?? [];
	const pricing = sessionCost({ turns });
	const generationCost = turns.length > 0 && !pricing.unpriced && !pricing.subscription ? pricing.cost : null;
	const base = { id, goal: brief.goal, language: brief.language, generationCost };
	if (readExerciseRecord(chatId, id)) return { ...base, status: "ready" as const, assignment: getExercise(chatId, id) };
	return { ...base, status: running.has(id) ? "writing" as const : "retry" as const };
}

// Called only after the question placeholder is removed and the durable message ID is known.
// A retry must still refer to the same occurrence, even if the model reused a tool call ID.
export function startPendingExercise(chatId: string, id: string, engine: () => PiEngine): Promise<void> {
	const request = pending(chatStore.getChat(chatId));
	if (!request || request.id !== id) throw new Error("This exercise is no longer pending.");
	const active = running.get(id);
	if (active) return active;
	if (readExerciseRecord(chatId, id)) return Promise.resolve();
	const controller = new AbortController();
	const unsubscribe = subscribe((event) => {
		if (event.type !== "chats-changed" && !(event.type === "record-changed" && event.chatId === chatId)) return;
		if (pending(chatStore.getChat(chatId))?.id !== id) controller.abort();
	});
	const work = generateExercise(request.origin, {
		brief: request.brief,
		signal: controller.signal,
		onStep: (usage, model) => {
			if (!chatStore.getChat(chatId)) return;
			chatStore.appendTurnUsage(chatId, {
				id: crypto.randomUUID(), messageId: request.origin.messageId, at: new Date().toISOString(),
				model, steps: [callUsage(usage)], exercise: { id, stage: "write" },
			});
		},
	}, engine).then(() => undefined, () => {
		// Never forward private model output or provider errors. The missing package exposes Retry.
	}).finally(() => {
		unsubscribe();
		running.delete(id);
		emit("record-changed", { chatId });
	});
	running.set(id, work);
	return work;
}

export function startSettledExercise(chatId: string, engine: () => PiEngine): void {
	const request = pending(chatStore.getChat(chatId));
	if (request) void startPendingExercise(chatId, request.id, engine);
}
