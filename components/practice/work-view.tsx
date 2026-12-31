"use client";

import { pageColumn, pageTop } from "@/components/flow/page-layout";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { inputBox, sectionLabel } from "@/components/flow/styles";
import { choiceLetter, numericInputIssue, NUMERIC_UNITS, type InAppAnswer, type PracticeFile, type PracticeSet } from "@/src/core";
import { PaperView } from "./paper-view";
import { FileDrop, FileRow, WORK_ACCEPT } from "./file-drop";
import { MathInline, MathText } from "./math-text";
import { practiceActions, type SetResponse } from "./practice-api";
import type { WorkMode } from "./mode-chooser";

/** Answering in the mode picked; either screen can go back to the picker. */
export function WorkView({ set, mode, onMode, onChange }: { set: PracticeSet; mode: WorkMode; onMode: (mode: WorkMode | null) => void; onChange: (next: SetResponse) => void }) {
	return mode === "paper"
		? <PaperWork set={set} onChange={onChange} onChangeMode={() => onMode(null)} />
		: <AnswerForm key={set.id} set={set} onChange={onChange} onChangeMode={() => onMode(null)} />;
}

function ChangeMode({ onClick }: { onClick: () => void }) {
	return <Button variant="link" type="button" data-testid="change-mode" onClick={onClick}>Change how you take it</Button>;
}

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
			<div className="min-w-0 flex-1 overflow-auto bg-jlt-sunk px-8 pt-10 pb-8">
				<PaperView set={set} />
				<div className="mx-auto mt-4 flex max-w-[44rem] items-center gap-2">
					<Button asChild variant="quiet"><a href={`/api/practice/${set.id}/pdf?download=1`}>Download PDF</a></Button>
					<Button asChild variant="quiet"><a href={`/api/practice/${set.id}/tex`}>Download .tex</a></Button>
					<span className="flex-1" />
					{!set.error?.needsUpload && <ChangeMode onClick={onChangeMode} />}
				</div>
			</div>
			<aside className="flex w-[22rem] shrink-0 flex-col gap-2 overflow-auto border-l border-border px-4 py-5">
				<h3 className={sectionLabel}>Your work</h3>
				{set.error?.needsUpload && <p role="alert" className="font-ui text-[13px] text-error">{set.error.message}</p>}
				{files.map((f) => <FileRow key={f.id} file={f} onRemove={() => setFiles((list) => list.filter((x) => x.id !== f.id))} />)}
				<FileDrop accept={WORK_ACCEPT} paste testid="work-drop" onAdded={(f) => setFiles((list) => [...list, f])} label="Drop a PDF or photos, or paste them" />
				{error && <p role="alert" className="font-ui text-[13px] text-error">{error}</p>}
				<div className="mt-2">
					<Button variant="main" type="button" data-testid="grade-work" disabled={files.length === 0 || sending} onClick={() => void handIn()}>Grade my work</Button>
				</div>
			</aside>
		</div>
	);
}

const draftKey = (id: string) => `jlt:practice-answers:${id}`;

function readDraft(id: string): Record<string, InAppAnswer> {
	try { return JSON.parse(window.localStorage.getItem(draftKey(id)) ?? "{}") as Record<string, InAppAnswer>; } catch { return {}; }
}

function NumericFields({ n, answer, needsUnit, issue, onChange }: {
	n: number;
	answer: InAppAnswer;
	needsUnit: boolean;
	issue: ReturnType<typeof numericInputIssue>;
	onChange: (a: InAppAnswer) => void;
}) {
	const hint = `numeric-hint-${n}`;
	return (
		<div className="font-ui text-[13px] text-jlt-mute">
			<div className="flex flex-wrap gap-3">
				<label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
					Answer
					<input type="text" aria-label={`Answer to question ${n}`} aria-describedby={hint} aria-invalid={issue?.field === "text"}
						autoComplete="off" spellCheck={false} value={answer.text ?? ""}
						onChange={(e) => onChange({ ...answer, text: e.target.value })}
						className={`${inputBox} w-full py-2 aria-invalid:border-error`} />
				</label>
				{needsUnit && (
					<label className="flex w-32 max-w-full flex-col gap-1">
						Units
						<input type="text" aria-label={`Units for question ${n}`} aria-describedby={hint} aria-invalid={issue?.field === "unit"}
							autoComplete="off" autoCapitalize="none" spellCheck={false} value={answer.unit ?? ""}
							onChange={(e) => onChange({ ...answer, unit: e.target.value })}
							className={`${inputBox} w-full py-2 aria-invalid:border-error`} />
					</label>
				)}
			</div>
			<p id={hint} aria-live="polite" className={`mt-1.5 ${issue ? "text-error" : ""}`}>
				{issue?.message ?? "Use decimals, fractions or scientific notation, such as 0.5, 1/2 or 5e-3."}
			</p>
			{needsUnit && <details className="mt-1"><summary className="cursor-pointer">Supported units</summary>
				<p className="mt-1">{NUMERIC_UNITS.join(", ")}. You can type ^2 for ² and ^3 for ³.</p>
			</details>}
		</div>
	);
}

/** Drafts survive a reload. */
function AnswerForm({ set, onChange, onChangeMode }: { set: PracticeSet; onChange: (next: SetResponse) => void; onChangeMode: () => void }) {
	const sub = set.submission;
	const [answers, setAnswers] = useState<Record<string, InAppAnswer>>(() => (sub && "answers" in sub ? sub.answers : readDraft(set.id)));
	const [error, setError] = useState<string | null>(null);
	const [sending, setSending] = useState(false);
	useEffect(() => { try { window.localStorage.setItem(draftKey(set.id), JSON.stringify(answers)); } catch { /* convenience only */ } }, [answers, set.id]);
	const put = (n: number, a: InAppAnswer) => setAnswers((prev) => ({ ...prev, [String(n)]: a }));
	const issues = new Map<number, ReturnType<typeof numericInputIssue>>();
	let answered = 0;
	for (const p of set.problems) {
		const a = answers[String(p.n)];
		if (p.type === "numeric") {
			const issue = numericInputIssue(a?.text, a?.unit, !!p.answer.numeric?.unit);
			if (issue) {
				issues.set(p.n, issue);
				continue;
			}
		}
		if (a?.choices?.length || a?.text?.trim()) answered++;
	}

	const submit = async () => {
		if (sending || issues.size || !answered) return;
		setSending(true);
		setError(null);
		try { onChange(await practiceActions.answer(set.id, answers)); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't hand it in."); }
		setSending(false);
	};

	return (
		<div className="min-h-0 min-w-0 flex-1 overflow-auto">
			<div className={`${pageColumn} ${pageTop} pb-16`}>
				<div className="mb-7 flex items-baseline justify-between">
					<p className="font-ui text-[13px] text-jlt-mute">{`${answered} of ${set.problems.length} answered`}</p>
					<ChangeMode onClick={onChangeMode} />
				</div>
				{set.problems.map((p) => {
					const a = answers[String(p.n)] ?? {};
					return (
						<section key={p.n} data-testid="answer-problem" className="mb-9">
							<h2 className="mb-2 font-ui text-[13px] text-jlt-mute">{`Question ${p.n} · `}<MathInline text={p.title} className="text-jlt-strong" /></h2>
							<MathText text={p.statement} className="mb-3 font-prose text-[17px] leading-7 text-foreground" />
							{p.type === "numeric" ? (
								<NumericFields n={p.n} answer={a} needsUnit={!!p.answer.numeric?.unit}
									issue={issues.get(p.n) ?? null} onChange={(next) => put(p.n, next)} />
							) : p.choices ? (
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
				{issues.size > 0 && <p className="mb-3 font-ui text-[13px] text-error">
					Fix or clear the highlighted fields before submitting. Check {issues.size === 1 ? "question" : "questions"} {[...issues.keys()].join(", ")}.
				</p>}
				<Button variant="main" type="button" data-testid="grade-answers" disabled={sending || answered === 0 || issues.size > 0} onClick={() => void submit()}>Grade my answers</Button>
			</div>
		</div>
	);
}
