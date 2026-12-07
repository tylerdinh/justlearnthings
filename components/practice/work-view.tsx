"use client";

import { useEffect, useState } from "react";
import { button, inputBox, sectionLabel } from "@/components/flow/styles";
import { choiceLetter, type InAppAnswer, type PracticeFile, type PracticeSet } from "@/src/core";
import { PaperView } from "./paper-view";
import { FileDrop, FileRow, WORK_ACCEPT } from "./file-drop";
import { MathInline, MathText } from "./math-text";
import { practiceActions, type SetResponse } from "./practice-api";
import type { WorkMode } from "./mode-chooser";

<<<<<<< HEAD
/** Answering in the mode picked on the chooser; "Change how you take it" goes back to the chooser. */
=======
/** Answering in the mode picked; either screen can go back to the picker. */
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
export function WorkView({ set, mode, onMode, onChange }: { set: PracticeSet; mode: WorkMode; onMode: (mode: WorkMode | null) => void; onChange: (next: SetResponse) => void }) {
	return mode === "paper"
		? <PaperWork set={set} onChange={onChange} onChangeMode={() => onMode(null)} />
		: <AnswerForm set={set} onChange={onChange} onChangeMode={() => onMode(null)} />;
}

<<<<<<< HEAD
=======
function ChangeMode({ onClick }: { onClick: () => void }) {
	return <button type="button" data-testid="change-mode" onClick={onClick} className={button.link}>Change how you take it</button>;
}

>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
function PaperWork({ set, onChange, onChangeMode }: { set: PracticeSet; onChange: (next: SetResponse) => void; onChangeMode: () => void }) {
	const sub = set.submission;
	const [files, setFiles] = useState<PracticeFile[]>(() => (sub && "files" in sub ? sub.files : []));
	const [error, setError] = useState<string | null>(null);
	const [sending, setSending] = useState(false);

	const handIn = async () => {
		if (files.length === 0 || sending) return;
		setSending(true);
		setError(null);
		try { onChange(await practiceActions.handIn(set.id, files)); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't hand it in."); }
		setSending(false);
	};

	return (
		<div className="flex min-h-0 flex-1">
			<div className="min-w-0 flex-1 overflow-auto bg-jlt-sunk px-8 py-8">
				<PaperView set={set} />
				<div className="mx-auto mt-4 flex max-w-[44rem] items-center gap-2">
					<a href={`/api/practice/${set.id}/pdf?download=1`} className={button.quiet}>Download PDF</a>
					<a href={`/api/practice/${set.id}/tex`} className={button.quiet}>Download .tex</a>
					<span className="flex-1" />
<<<<<<< HEAD
					<button type="button" data-testid="change-mode" onClick={onChangeMode} className={button.link}>Change how you take it</button>
=======
					<ChangeMode onClick={onChangeMode} />
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
				</div>
			</div>
			<aside className="flex w-[22rem] shrink-0 flex-col gap-2 overflow-auto border-l border-border px-4 py-5">
				<h3 className={sectionLabel}>Your work</h3>
				{files.map((f) => <FileRow key={f.id} file={f} onRemove={() => setFiles((list) => list.filter((x) => x.id !== f.id))} />)}
				<FileDrop accept={WORK_ACCEPT} paste testid="work-drop" onAdded={(f) => setFiles((list) => [...list, f])} label="Drop a PDF or photos, or paste them" />
				{error && <p role="alert" className="font-ui text-[13px] text-error">{error}</p>}
				<div className="mt-2">
					<button type="button" data-testid="grade-work" className={button.primary} disabled={files.length === 0 || sending} onClick={() => void handIn()}>Grade my work</button>
				</div>
			</aside>
		</div>
	);
}

const draftKey = (id: string) => `jlt:practice-answers:${id}`;

function readDraft(id: string): Record<string, InAppAnswer> {
	try { return JSON.parse(window.localStorage.getItem(draftKey(id)) ?? "{}") as Record<string, InAppAnswer>; } catch { return {}; }
}

/** Drafts survive a reload. */
function AnswerForm({ set, onChange, onChangeMode }: { set: PracticeSet; onChange: (next: SetResponse) => void; onChangeMode: () => void }) {
	const sub = set.submission;
	const [answers, setAnswers] = useState<Record<string, InAppAnswer>>(() => (sub && "answers" in sub ? sub.answers : {}));
	const [error, setError] = useState<string | null>(null);
	const [sending, setSending] = useState(false);
	useEffect(() => { if (!(sub && "answers" in sub)) setAnswers(readDraft(set.id)); }, [set.id, sub]);
	useEffect(() => { try { window.localStorage.setItem(draftKey(set.id), JSON.stringify(answers)); } catch { /* convenience only */ } }, [answers, set.id]);
	const put = (n: number, a: InAppAnswer) => setAnswers((prev) => ({ ...prev, [String(n)]: a }));
	const answered = set.problems.filter((p) => { const a = answers[String(p.n)]; return (a?.choices?.length ?? 0) > 0 || !!a?.text?.trim(); }).length;

	const submit = async () => {
		if (sending) return;
		setSending(true);
		setError(null);
		try { onChange(await practiceActions.answer(set.id, answers)); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't hand it in."); }
		setSending(false);
	};

	return (
		<div className="min-h-0 min-w-0 flex-1 overflow-auto">
			<div className="mx-auto w-full max-w-[44rem] px-8 py-8">
				<div className="mb-7 flex items-baseline justify-between">
					<p className="font-ui text-[13px] text-jlt-mute">{`${answered} of ${set.problems.length} answered`}</p>
<<<<<<< HEAD
					<button type="button" data-testid="change-mode" onClick={onChangeMode} className={button.link}>Change how you take it</button>
=======
					<ChangeMode onClick={onChangeMode} />
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
				</div>
				{set.problems.map((p) => {
					const a = answers[String(p.n)] ?? {};
					return (
						<section key={p.n} data-testid="answer-problem" className="mb-9">
							<h2 className="mb-2 font-ui text-[13px] text-jlt-mute">{`Question ${p.n} · `}<MathInline text={p.title} className="text-jlt-strong" /></h2>
							<MathText text={p.statement} className="mb-3 font-prose text-[17px] leading-7 text-foreground" />
							{p.choices ? (
								<div role={p.type === "mc" ? "radiogroup" : "group"} aria-label={`Question ${p.n} options`} className="flex flex-col gap-1.5">
									{p.type === "multi" && <p className="mb-0.5 font-ui text-[13px] text-jlt-mute">Select all that apply.</p>}
									{p.choices.map((c, i) => {
										const on = a.choices?.includes(i) ?? false;
										return (
											<button key={i} type="button" role={p.type === "mc" ? "radio" : "checkbox"} aria-checked={on}
												onClick={() => put(p.n, { choices: p.type === "mc" ? [i] : on ? (a.choices ?? []).filter((x) => x !== i) : [...(a.choices ?? []), i].sort() })}
												className={`flex items-center gap-3 rounded-sm border px-3 py-2 text-left transition-colors ${on ? "border-jlt-mute bg-jlt-active" : "border-border bg-jlt-sunk hover:border-jlt-faint"}`}>
												<span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] ${on ? "bg-foreground text-background" : "border border-jlt-track text-jlt-mute"}`}>{choiceLetter(i)}</span>
												<MathInline text={c} className="font-prose text-[16px] text-foreground" />
											</button>
										);
									})}
								</div>
							) : (
								<>
									<textarea value={a.text ?? ""} aria-label={`Answer to question ${p.n}`}
										onChange={(e) => put(p.n, { text: e.target.value })}
										rows={p.type === "free" ? 6 : 1}
										placeholder={p.type === "free" ? "Your answer. Write math as $x^2$." : "Your answer"}
										className={`${inputBox} field-sizing-content block w-full resize-none py-2`} />
									{a.text?.includes("$") && <MathText text={a.text} className="mt-2 border-l border-border pl-3 font-prose text-[15px] text-jlt-strong" />}
								</>
							)}
						</section>
					);
				})}
				{error && <p role="alert" className="mb-3 font-ui text-[13px] text-error">{error}</p>}
				<button type="button" data-testid="grade-answers" className={button.primary} disabled={sending || answered === 0} onClick={() => void submit()}>Grade my answers</button>
			</div>
		</div>
	);
}
