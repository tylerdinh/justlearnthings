import type { PiEngine } from "../src/agent/models.ts";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { crc32, inflateRawSync } from "node:zlib";
import { decodeExerciseText, exerciseReviewInput, validateExerciseDraft, validateExerciseFiles, validateExercisePaths, type ExerciseDraft } from "../src/core/exercises.ts";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "jlt-exercises-"));
process.env.LH_DATA_DIR = data;
after(() => fs.rmSync(data, { recursive: true, force: true }));

test("project paths must be unambiguous across operating systems", () => {
	validateExercisePaths(["src/main.py", "tests/main.py", "café.txt"]);
	for (const bad of ["", "..", "/x", "a/../x", "./x", "a//b", "a/", "C:/x", "a\\b", "a:b", "x.", "x ", "nul.txt", "COM1", "a\0b"]) {
		assert.throws(() => validateExercisePaths([bad]), /portable/);
	}
	for (const pair of [["A", "a"], ["é", "e\u0301"], ["src", "src/main"], ["src/main", "SRC"]]) {
		assert.throws(() => validateExercisePaths(pair));
	}
});

test("general lesson file tools cannot read private evaluation materials", async () => {
	const { resolveSourcePath } = await import("../src/agent/tools/fs-shared.ts");
	const root = path.join(data, "exercises");
	fs.mkdirSync(root, { recursive: true });
	assert.throws(() => resolveSourcePath(path.join(root, "solution.json")), /Access denied/);
	const alias = path.join(data, "alias");
	fs.symlinkSync(root, alias, "junction");
	assert.throws(() => resolveSourcePath(alias), /Access denied/);
});

const { chatStore } = await import("../src/store/chats.ts");
const { readExerciseRecord } = await import("../src/store/exercises.ts");
const S = await import("../src/server/exercises.ts");

function fixture(source = "src/search.py", manifest = "pyproject.toml", comment = "# TODO: implement search"): ExerciseDraft {
	return {
		assignment: {
			title: "Find an item", goal: "Search a sorted list", setup: "Read " + manifest, checks: "Check empty input.",
			requirements: [{ id: "search", description: "Return the index or -1." }],
			environmentFiles: [manifest], requested: [source],
			starter: [{ path: manifest, content: "setup" }, { path: source, content: comment }, { path: "tests/café.csv", content: "π,2\n" }],
		},
		evaluation: {
			solution: [{ path: source, content: "PRIVATE_REFERENCE" }],
			rubric: [{ requirementId: "search", criterion: "PRIVATE_RUBRIC" }],
			edgeCases: ["Empty list"], alternatives: ["Recursion"],
		},
	};
}

function origin(chatId: string, contentIndex = 0) {
	return { chatId, nodeId: "search", messageId: "msg", toolCallId: "call", contentIndex };
}

// Read from the central directory and verify each entry against its local header and CRC.
function unpack(bytes: Buffer) {
	const result = new Map<string, string>();
	const end = bytes.length - 22;
	assert.equal(bytes.readUInt32LE(end), 0x06054b50);
	let at = bytes.readUInt32LE(end + 16);
	for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
		assert.equal(bytes.readUInt32LE(at), 0x02014b50);
		const start = bytes.readUInt32LE(at + 42), length = bytes.readUInt16LE(at + 28);
		const name = bytes.toString("utf8", at + 46, at + 46 + length);
		assert.equal(bytes.readUInt32LE(start), 0x04034b50);
		assert.equal(bytes.toString("utf8", start + 30, start + 30 + length), name);
		assert.equal(bytes.readUInt16LE(at + 8), Buffer.byteLength(name) === name.length ? 0 : 0x800);
		const offset = start + 30 + length;
		const content = inflateRawSync(bytes.subarray(offset, offset + bytes.readUInt32LE(at + 20)));
		assert.equal(crc32(content), bytes.readUInt32LE(at + 16));
		assert.equal(content.length, bytes.readUInt32LE(at + 24));
		assert.ok(!result.has(name));
		result.set(name, content.toString("utf8"));
		at += 46 + length;
	}
	assert.equal(at, end);
	return result;
}

test("UTF-8 starter ZIPs are repeatable and contain only the public files", () => {
	const chat = chatStore.createChat("Projects");
	const projects = [
		["src/main.py", "requirements.txt", "# TODO: implement"],
		["main.c", "Makefile"], ["main.cpp", "Makefile"], ["Main.java", "pom.xml"],
		["index.js", "package.json"], ["src/index.ts", "tsconfig.json"],
		["index.html", "style.css", "<!-- TODO: implement -->"],
		["main.go", "go.mod"], ["src/main.rs", "Cargo.toml"], ["other.lang", "build.txt"],
	] as const;
	for (const [i, [source, manifest, comment]] of projects.entries()) {
		const draft = fixture(source, manifest, comment ?? "// TODO: implement");
		const view = S.createExercise(origin(chat.id, i), draft);
		const zip = S.exercisePackage(chat.id, view.id);
		assert.deepEqual(zip, S.exercisePackage(chat.id, view.id));
		const files = unpack(zip);
		assert.deepEqual([...files.keys()], ["README.md", manifest, source, "tests/café.csv"]);
		for (const f of draft.assignment.starter) assert.equal(files.get(f.path), f.content);
		for (const part of ["Search a sorted list", "Return the index", "Read " + manifest, "Check empty input", source]) {
			assert.ok(files.get("README.md")!.includes(part));
		}
		assert.doesNotMatch(JSON.stringify([view, [...files], chatStore.getChat(chat.id)]), /PRIVATE_/);
	}
});

test("incomplete and contradictory packages fail before publication", () => {
	for (const change of [
		(d) => { d.assignment.starter[1]!.content = "# empty"; },
		(d) => { d.assignment.requested = ["missing.py"]; },
		(d) => { d.assignment.starter.push({ path: "Readme.md", content: "shadow" }); },
		(d) => { d.evaluation.solution[0]!.content = "# TODO"; },
		(d) => { d.evaluation.solution[0]!.path = "other.py"; },
		(d) => { d.evaluation.rubric[0]!.requirementId = "hidden"; },
		(d) => { d.assignment.setup = " "; },
		(d) => { d.assignment.environmentFiles = ["missing.lock"]; },
		(d) => { d.assignment.starter[0]!.content = "\ud800"; },
		(d) => { d.assignment.starter[0]!.content = "a\0b"; },
	] as ((d: ExerciseDraft) => void)[]) {
		const draft = fixture();
		change(draft);
		assert.throws(() => validateExerciseDraft(draft));
	}
});

test("limits measure UTF-8 bytes, including README, and reject oversized review input without truncation", () => {
	assert.throws(() => decodeExerciseText(Uint8Array.of(0xff)));
	assert.throws(() => decodeExerciseText(Uint8Array.of(0)));
	assert.equal(decodeExerciseText(Buffer.from("λ")), "λ");
	const full = "é".repeat(65536);
	const group = Array.from({ length: 4 }, (_, i) => ({ path: String(i), content: full }));
	validateExerciseFiles(group);
	assert.throws(() => validateExerciseFiles([...group, { path: "extra", content: "x" }]), /set too large/);
	assert.throws(() => validateExerciseFiles([{ path: "a", content: full + "x" }]), /file too large/);
	const d = fixture();
	for (let i = 0; i < 28; i++) d.assignment.starter.push({ path: String(i), content: "" });
	validateExerciseDraft(d);
	d.assignment.starter.push({ path: "extra", content: "" });
	assert.throws(() => validateExerciseDraft(d), /32 files/);
	const work = { files: [{ path: "src/search.py", content: "answer" }], output: "" };
	const draft = fixture();
	const remaining = 65536 - Buffer.byteLength(exerciseReviewInput(draft, work));
	work.output = "a".repeat(remaining);
	assert.equal(Buffer.byteLength(exerciseReviewInput(draft, work)), 65536);
	work.output += "x";
	assert.throws(() => exerciseReviewInput(draft, work), /64 KiB/);
});

test("attempts stay with their lesson, retries are idempotent and deletion removes all its private files", () => {
	const a = chatStore.createChat("A").id, b = chatStore.createChat("B").id;
	const { id } = S.createExercise(origin(a), fixture());
	const other = S.createExercise(origin(b), fixture());
	assert.equal(S.createExercise(origin(a), fixture()).id, id);
	assert.throws(() => S.createExercise(origin(a), fixture("other.py")), /different/);
	assert.throws(() => S.exercisePackage(b, id), /not found/);
	assert.throws(() => S.getExercise(a, "../escape"));
	assert.throws(() => S.createExercise(origin(chatStore.createChat("Practice", "practice").id), fixture()));
	const submit = (attempt: string, content: string) => S.saveExerciseAttempt(a, id, attempt, { files: [{ path: "src/search.py", content }] });
	assert.throws(() => S.saveExerciseAttempt(a, id, "1", { files: [{ path: "extra.py", content: "x" }] }));
	assert.equal(submit("1", "FIRST_SOURCE").attempts.length, 1);
	assert.equal(submit("1", "FIRST_SOURCE").attempts.length, 1);
	assert.throws(() => submit("1", "changed"));
	assert.throws(() => submit("2", "early"));
	const review = { summary: "Nearly", findings: [{ requirementId: "search", evidence: "line 1", finding: "Check input" }], style: ["Rename x"] };
	S.saveExerciseReview(a, id, "1", { ...review, outcome: "revise", corrections: ["Handle empty inputs"] });
	submit("2", "SECOND_SOURCE");
	const pass = { ...review, outcome: "pass" as const, corrections: [] };
	assert.throws(() => S.saveExerciseReview(a, id, "1", pass), /Stale/);
	const view = S.saveExerciseReview(a, id, "2", pass);
	assert.deepEqual(S.saveExerciseReview(a, id, "2", pass), view);
	assert.throws(() => submit("3", "late"));
	assert.doesNotMatch(JSON.stringify(view), /PRIVATE_|_SOURCE/);
	assert.deepEqual(readExerciseRecord(a, id)!.attempts.map((x) => x.submission.files[0]!.content), ["FIRST_SOURCE", "SECOND_SOURCE"]);
	assert.ok(chatStore.deleteChat(a));
	assert.ok(!fs.existsSync(path.join(data, "exercises", a)));
	assert.throws(() => submit("3", "late"), /Lesson not found/);
	assert.deepEqual(S.getExercise(b, other.id), other);
});

const { generateExercise } = await import("../src/server/exercise-generation.ts");
const brief = { goal: "Find an item", language: "Python", level: "beginner" };

// Feed the real submission loop deterministic replies without making provider calls.
function writerEngine(reply: (turn: number) => ExerciseDraft): PiEngine {
	let turn = 0;
	const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	return {
		model: {
			name: "Fixture", id: "fixture", api: "openai-responses", provider: "openai", baseUrl: "",
			input: ["text"], cost, reasoning: false, contextWindow: 100000, maxTokens: 8000,
		},
		streamFn: (model, context) => {
			assert.deepEqual(context.messages.flatMap((m) => m.role === "system" ? m.toolsAdded?.map((tool) => tool.name) ?? [] : []), ["submit_exercise"]);
			const stream = new AssistantMessageEventStream();
			const draft = reply(++turn);
			stream.push({ type: "done", reason: "toolUse", message: {
				role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
				content: [{ type: "toolCall", name: "submit_exercise", id: "call" + turn, arguments: draft }],
				usage: { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } }, stopReason: "toolUse",
			} });
			return stream;
		},
	};
}

test("private writer retries incomplete references and returns a reusable public assignment", async () => {
	const chat = chatStore.createChat("Writer");
	const engine = writerEngine((turn) => {
		const draft = fixture();
		if (turn === 1) draft.evaluation.solution[0]!.content = "# TODO";
		return draft;
	});
	const steps: string[] = [];
	const previous = process.env.LH_BACKGROUND_CAPTURE;
	process.env.LH_BACKGROUND_CAPTURE = "all";
	try {
		const view = await generateExercise(origin(chat.id), { brief, onStep: (_, model) => steps.push(model) }, () => engine);
		assert.equal(steps.length, 2);
		assert.doesNotMatch(JSON.stringify(view), /PRIVATE/);
		assert.equal(readExerciseRecord(chat.id, view.id)?.draft.evaluation.solution[0]?.content, "PRIVATE_REFERENCE");
		assert.equal(fs.existsSync(path.join(data, "debug", "background-captures")), false);
		assert.deepEqual(await generateExercise(origin(chat.id), { brief }, () => assert.fail("already written")), view);
		assert.equal(chatStore.getChat(chat.id)?.messages.length, 0);
	} finally {
		if (previous === undefined) delete process.env.LH_BACKGROUND_CAPTURE;
		else process.env.LH_BACKGROUND_CAPTURE = previous;
	}
});

test("failed or cancelled generation never publishes a partial package", async () => {
	const chat = chatStore.createChat("Failed writer");
	let turns = 0;
	const engine = writerEngine((turn) => {
		turns = turn;
		const draft = fixture();
		draft.assignment.starter.push({ path: "answers.py", content: "PRIVATE_REFERENCE" });
		return draft;
	});
	await assert.rejects(generateExercise(origin(chat.id), { brief }, () => engine), /did not submit/);
	assert.equal(turns, 6);
	await assert.rejects(generateExercise(origin(chat.id), { brief, signal: AbortSignal.abort() }, () => engine), { name: "AbortError" });
	assert.equal(fs.existsSync(path.join(data, "exercises", chat.id)), false);
});

test("generation cannot recreate exercise storage after lesson deletion", async () => {
	const chat = chatStore.createChat("Removed while writing");
	const engine = writerEngine(() => {
		assert.ok(chatStore.deleteChat(chat.id));
		return fixture();
	});
	await assert.rejects(generateExercise(origin(chat.id), { brief }, () => engine), /Lesson not found/);
	assert.equal(fs.existsSync(path.join(data, "exercises", chat.id)), false);
});

test("writer reserves room for a reference-sized submission", async () => {
	const { exerciseWriterProblem } = await import("../src/agent/exercise/writer.ts");
	const draft = fixture();
	draft.evaluation.solution[0]!.content = "x".repeat(34 * 1024);
	validateExerciseDraft(draft);
	assert.match(exerciseWriterProblem(draft) ?? "", /64 KiB/);
});

const { createTeacherAgent } = await import("../src/agent/teacher-agent.ts");
const { stores } = await import("../src/server/stores.ts");
const { persistTurn } = await import("../src/server/turn-service.ts");
const { pendingExercise, startPendingExercise, startSettledExercise } = await import("../src/server/lesson-exercises.ts");
const { pendingQuestionOf, hasUnresolvedQuestion } = await import("../src/core/question-calls.ts");
const { sideChatLessonDocument } = await import("../src/core/side-chat.ts");
const { inputAppends, dismissAppends } = await import("../src/core/input-events.ts");
const { dismissedAnswer } = await import("../src/core/question-core.ts");
const { passedChecks } = await import("../src/core/coverage.ts");
const { projectView } = await import("../src/core/view.ts");
const { derivePlanStatuses, derivePlanStatusesLh } = await import("../src/core/contracts/plan.ts");
const tree = { nodes: [{ id: "search", title: "Search" }], edges: [], version: 1 };
const exerciseArgs = { nodeId: "search", ...brief };

function teacher(chatId: string, engine: PiEngine, exercises = true, explain = false) {
	return createTeacherAgent({ chatId, chatStore, jobStore: stores.jobStore, spawn: () => assert.fail(), exercises },
		{ engine, toolToggles: { explain } });
}

async function poseExercise(explain = false, mixed = false) {
	const { id } = chatStore.createChat("Lesson");
	chatStore.saveTree(id, tree);
	const engine = writerEngine(() => assert.fail());
	let requests = 0;
	engine.streamFn = (model) => {
		requests++;
		assert.ok(requests <= (mixed ? 2 : 1));
		const stream = new AssistantMessageEventStream();
		const call = { type: "toolCall" as const, name: "exercise", id: "exercise-" + requests, arguments: exerciseArgs };
		stream.push({ type: "done", reason: "toolUse", message: {
			role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			content: mixed && requests === 1 ? [call, { ...call, id: "duplicate" }] : [call], stopReason: "toolUse",
		} });
		return stream;
	};
	const agent = teacher(id, engine, true, explain);
	assert.match(agent.state.systemPrompt, /learner requests an exercise/);
	await agent.prompt(explain ? "Give me a programming exercise" : "Teach me binary search");
	assert.equal(requests, mixed ? 2 : 1);
	persistTurn(chatStore, id, 0, agent.state.messages, false);
	const messages = chatStore.getChat(id)!.messages;
	assert.equal(pendingQuestionOf(messages)?.toolCallId, "exercise-" + requests);
	assert.ok(hasUnresolvedQuestion(messages));
	return id;
}

test("teacher exercise tool stays off by default, requires a plan and rejects unknown nodes", async () => {
	const { id } = chatStore.createChat("No plan");
	const engine = writerEngine(() => assert.fail());
	const ordinary = teacher(id, engine, false);
	assert.ok(!ordinary.state.tools.some((t) => t.name === "exercise"));
	assert.doesNotMatch(ordinary.state.systemPrompt, /learner requests an exercise/);
	const tool = teacher(id, engine).state.tools.find((t) => t.name === "exercise")!;
	assert.ok((await tool.execute("a", exerciseArgs)).isError);
	chatStore.saveTree(id, tree);
	assert.ok((await tool.execute("b", { ...exerciseArgs, nodeId: "missing" })).isError);
	assert.ok((await tool.execute("c", exerciseArgs)).terminate);
});

test("teacher pauses for one exercise, keeps it across reloads and records writer costs without a pass", async () => {
	const id = await poseExercise(false, true);
	const request = pendingExercise(id)!;
	assert.equal(request.status, "retry"); // simulated restart before generation
	const engine = writerEngine(() => fixture());
	startSettledExercise(id, () => engine);
	assert.equal(pendingExercise(id)?.status, "writing");
	await startPendingExercise(id, request.id, () => assert.fail("duplicate writer"));
	const ready = pendingExercise(id)!;
	assert.equal(ready.status, "ready");
	assert.doesNotMatch(JSON.stringify(ready), /PRIVATE/);
	const chat = chatStore.getChat(id)!;
	assert.equal(chat.turns?.length, 1);
	assert.deepEqual(chat.turns?.[0]?.exercise, { id: request.id, stage: "write" });
	assert.equal(derivePlanStatuses(tree, projectView(chat.messages)).current, "search");
	assert.equal(derivePlanStatusesLh(tree, chat.messages).current, "search");
	assert.match(sideChatLessonDocument(chat.messages), /Find an item/);
	assert.doesNotMatch(sideChatLessonDocument(chat.messages), /PRIVATE/);
	assert.deepEqual(passedChecks(chat.messages), []);
	assert.ok(hasUnresolvedQuestion(chat.messages));
	assert.throws(() => inputAppends(chat, { type: "continue" }), /skip/);
	assert.throws(() => inputAppends(chat, { type: "answer", toolCallId: "exercise-2", answer: dismissedAnswer("quiz", "") }), /skip/);
});

test("requested exercise in explain mode can retry a failed writer and skip without passing", async () => {
	const id = await poseExercise(true);
	const request = pendingExercise(id)!;
	await startPendingExercise(id, request.id, () => { throw new Error("PRIVATE"); });
	assert.equal(pendingExercise(id)?.status, "retry");
	await startPendingExercise(id, request.id, () => writerEngine(() => fixture()));
	assert.equal(pendingExercise(id)?.status, "ready");
	const chat = chatStore.getChat(id)!;
	const result = dismissAppends(chat, { type: "dismiss", toolCallId: "exercise-1", answer: dismissedAnswer("exercise", "ignored") });
	chatStore.saveMessages(id, [...chat.messages, ...result]);
	assert.equal(pendingExercise(id), null);
	assert.deepEqual(passedChecks(chatStore.getChat(id)!.messages), []);
	assert.throws(() => startPendingExercise(id, request.id, () => assert.fail()), /no longer pending/);
});

test("skipping during generation cancels the writer and leaves the step unpassed", async () => {
	const { emit } = await import("../src/core/events.ts");
	const id = await poseExercise();
	const request = pendingExercise(id)!;
	const work = startPendingExercise(id, request.id, () => writerEngine(() => {
		const chat = chatStore.getChat(id)!;
		const result = dismissAppends(chat, { type: "dismiss", toolCallId: "exercise-1", answer: dismissedAnswer("exercise", "") });
		chatStore.saveMessages(id, [...chat.messages, ...result]);
		emit("record-changed", { chatId: id });
		return fixture();
	}));
	await work;
	assert.equal(pendingExercise(id), null);
	assert.equal(readExerciseRecord(id, request.id), null);
	assert.deepEqual(passedChecks(chatStore.getChat(id)!.messages), []);
});

test("background delivery waits for a pending exercise even after generation finishes", async () => {
	const { buildProbeHandoffSteer } = await import("../src/core/contracts/jobs.ts");
	const { deliverJobResult, discardChatDeliveries, setTurnRunner } = await import("../src/server/jobs.ts");
	const id = await poseExercise();
	const request = pendingExercise(id)!;
	await startPendingExercise(id, request.id, () => writerEngine(() => fixture()));
	const wakes: string[] = [];
	setTurnRunner(async (chatId) => { wakes.push(chatId); return 200; });
	const pending = deliverJobResult(buildProbeHandoffSteer(id));
	try {
		const control = chatStore.createChat("Idle lesson").id;
		await deliverJobResult(buildProbeHandoffSteer(control));
		assert.deepEqual(wakes, [control]);
	} finally {
		discardChatDeliveries(id);
		await pending;
	}
});
