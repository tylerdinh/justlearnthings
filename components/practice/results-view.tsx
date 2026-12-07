"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { choiceLetter, formatScore, questionScore, resultsSummary, setScore, type PracticeProblem, type PracticeSet, type QuestionResult, type WorkLocation } from "@/src/core";
import { buildGraphModel } from "@/components/graph/graph-model";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { fieldGroupOf, useFieldTags } from "@/components/graph/use-field-tags";
import { Tex } from "@/components/graph/claim-panel";
import { DetailLabel, ListDetail, ListItem, ListSection } from "@/components/flow/list-detail";
import { button } from "@/components/flow/styles";
import { MathInline, MathText } from "./math-text";
import { useLessonStart, type LessonClaim } from "./use-lesson-start";
import { ResultsSummaryPane } from "./results-summary";

/** The opening message for "Ask about this question". */
export function askOpening(problem: PracticeProblem, result: QuestionResult | undefined): string {
	const full = result !== undefined && questionScore(result) >= 1;
	const parts = [full ? "I want to understand this problem from a practice set better." : "I got this wrong on a practice set.", `The problem: ${problem.statement}`];
	if (problem.choices) parts.push(`Options: ${problem.choices.map((c, i) => `(${choiceLetter(i)}) ${c}`).join(" ")}`);
	if (result?.work) parts.push(`What I wrote: ${result.work}`);
	if (result?.wrong) parts.push(`Feedback: ${result.wrong}`);
	return parts.join("\n\n");
}

/** ✓ for full marks, ✗ for none, otherwise the share of the question earned. */
function Mark({ score }: { score: number }) {
	if (score >= 1) return <span className="text-ok">✓</span>;
	if (score <= 0) return <span className="text-bad">✗</span>;
	return <span className="text-jlt-mute">{formatScore(score)}</span>;
}

/** Your work, cropped on the server to where the grader found it. */
function WorkCrop({ setId, n, where }: { setId: string; n: number; where: WorkLocation }) {
	return (
		<figure className="jlt-work-scan overflow-hidden rounded-[2px]" data-testid="work-crop">
			{/* Rendered at about 200 dpi: shown at half its pixel size, never wider than the column. */}
			{/* eslint-disable-next-line @next/next/no-img-element -- a local page render */}
			<img srcSet={`/api/practice/${setId}/work/${n} 2x`} alt={`Your work for question ${n}`} draggable={false} className="m-3 block h-auto max-w-[calc(100%-1.5rem)]" />
			<figcaption className="px-3 py-1 text-right font-ui text-[10.5px] text-[#8a8279]">{`Page ${where.page}, from your upload`}</figcaption>
		</figure>
	);
}

export function ResultsView({ set, onRework }: { set: PracticeSet; onRework: () => void }) {
	const results = set.results!;
	const scoreOf = (n: number) => { const q = results.questions.find((r) => r.n === n); return q ? questionScore(q) : 0; };
	const [active, setActive] = useState<number | "summary">("summary");
	const summary = useMemo(() => resultsSummary(set.problems, results), [set.problems, results]);
	const { snapshot } = useGraphSnapshot();
	const fields = useFieldTags();
	const model = useMemo(() => (snapshot ? buildGraphModel(snapshot, fields.view ? fieldGroupOf(fields.view) : undefined) : null), [snapshot, fields.view]);
	const lesson = useLessonStart();

	const problem = set.problems.find((p) => p.n === active) ?? set.problems[0]!;
	const result = results.questions.find((q) => q.n === problem.n);
	const claims = (ids: readonly string[]): (LessonClaim & { field: string })[] =>
		ids.flatMap((id) => { const c = model?.byId.get(id); return c ? [{ id: c.id, name: c.name, statement: c.statement, field: c.group.at(-1) ?? "" }] : []; });
	const missed = set.problems.filter((p) => scoreOf(p.n) < 1);
	const missedClaims = claims([...new Set(missed.flatMap((p) => p.claims))]);
	const tested = claims(problem.claims);
	const { score, total } = setScore(results);

	const reviewMissed = () => {
		const titles = missed.map((p) => p.title).join(", ");
		void lesson.start(`Help me review what I missed on "${set.title}": ${titles}.`, missedClaims);
	};

	const reviewGrowth = () => {
		const growthQuestions = new Set(summary.growth.flatMap((k) => k.questions));
		const growthClaims = claims([...new Set(set.problems.filter((p) => growthQuestions.has(p.n)).flatMap((p) => p.claims))]);
		void lesson.start(`Help me review my growth areas from "${set.title}": ${summary.growth.map((k) => k.keyword).join(", ")}.`, growthClaims);
	};

	const list = (
		<>
			<ListSection label="Score">
				<div data-testid="practice-score" className="px-2.5 font-mono text-[26px] leading-tight text-foreground tabular-nums">{`${formatScore(score)} / ${formatScore(total)}`}</div>
				<div className="mx-2.5 mt-2.5 h-[3px] overflow-hidden rounded-full bg-jlt-track"><i className="block h-full bg-foreground" style={{ width: `${total > 0 ? (score / total) * 100 : 0}%` }} /></div>
			</ListSection>
			<ListSection>
				<div className="flex flex-col gap-0.5">
					<ListItem testid="summary-item" active={active === "summary"} onClick={() => setActive("summary")}>Summary</ListItem>
					{set.problems.map((p) => (
						<ListItem key={p.n} testid="result-item" active={p.n === active} onClick={() => setActive(p.n)} meta={<Mark score={scoreOf(p.n)} />}>
							{`${p.n}. `}<MathInline text={p.title} />
						</ListItem>
					))}
				</div>
			</ListSection>
			<ListSection>
				<div className="flex flex-col gap-1.5 px-2.5">
					{missed.length > 0 && <button type="button" onClick={reviewMissed} className={button.list}>Review what I missed</button>}
					<button type="button" onClick={onRework} className={button.list}>Change your work and grade again</button>
					{lesson.failed && <p role="alert" className="font-ui text-[13px] text-error">Couldn&apos;t open the lesson. Try again.</p>}
				</div>
			</ListSection>
		</>
	);

	return (
		<>
			<ListDetail listLabel="Questions" list={list} detailTestId="result-detail">
				{active === "summary" ? <ResultsSummaryPane summary={summary} onOpen={setActive} onReviewGrowth={reviewGrowth} /> : <>
					<h2 className="mb-2.5 font-ui text-[13px] text-jlt-mute">{`Question ${problem.n} · `}<MathInline text={problem.title} className="text-jlt-strong" /></h2>
					<MathText text={problem.statement} className="font-prose text-[17px] leading-7 text-foreground" />
					{problem.choices && (
						<ol className="mt-2 flex flex-col gap-0.5 font-prose text-[16px] text-jlt-strong">
							{problem.choices.map((c, i) => <li key={i} className="flex gap-2"><span className="font-mono text-xs leading-6 text-jlt-mute">{choiceLetter(i)}</span><MathInline text={c} /></li>)}
						</ol>
					)}

					<DetailLabel>Your work</DetailLabel>
					{result?.where ? <WorkCrop setId={set.id} n={problem.n} where={result.where} />
						: result?.work ? <MathText text={result.work} className="jlt-work-scan rounded-[2px] px-4 py-3 font-prose text-[16px]" />
						: <p className="font-ui text-sm text-jlt-faint">No work found.</p>}

					{result?.wrong && <>
						<DetailLabel>Where it went wrong</DetailLabel>
						<MathText text={result.wrong} className="border-l-2 border-foreground py-1 pl-3.5 font-prose text-[16px] leading-6 text-jlt-strong" />
					</>}

					<DetailLabel>Solution</DetailLabel>
					<ol data-testid="solution-steps">
						{problem.solution.map((step, i) => {
							const miss = result?.missedStep === i + 1;
							return (
								<li key={i} data-missed={miss || undefined} className={`flex gap-3.5 border-b border-border py-2.5 font-prose text-[16px] leading-6 ${miss ? "text-foreground" : "text-jlt-strong"}`}>
									<span className="w-3.5 shrink-0 text-right font-mono text-xs leading-6 text-jlt-faint">{i + 1}</span>
									<MathText text={step} className="min-w-0 flex-1" />
									{miss && <span className="shrink-0 pl-3 font-ui text-xs leading-6 text-jlt-mute">You went wrong here</span>}
								</li>
							);
						})}
					</ol>

					{tested.length > 0 && <>
						<DetailLabel>Tests these claims</DetailLabel>
						<div className="flex flex-wrap gap-1.5">
							{tested.map((c) => (
								<Link key={c.id} href={`/graph?claim=${encodeURIComponent(c.id)}`} className="rounded-sm border border-border px-2.5 py-1.5 font-ui text-[13px] text-jlt-strong transition-colors hover:bg-jlt-hover">
									<Tex text={c.statement} />
									{c.field && <span className="ml-1.5 text-[11.5px] text-jlt-faint">{c.field}</span>}
								</Link>
							))}
						</div>
					</>}

					<div className="mt-7 flex gap-2">
						{tested.length > 0 && <button type="button" className={button.quiet} onClick={() => void lesson.start(`Help me review these ideas, which "${problem.title}" tests.`, tested)}>Review these claims</button>}
						<button type="button" className={button.quiet} onClick={() => void lesson.start(askOpening(problem, result), tested)}>Ask about this question</button>
					</div>
				</>}
			</ListDetail>
			{lesson.dialog}
		</>
	);
}
