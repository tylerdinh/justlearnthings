"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
<<<<<<< HEAD
import { choiceLetter, formatScore, questionScore, quizSummary, setScore, type PracticeProblem, type PracticeSet, type QuestionResult, type WorkLocation } from "@/src/core";
=======
import { choiceLetter, questionScore, resultsSummary, type PracticeProblem, type PracticeSet, type QuestionResult, type WorkLocation } from "@/src/core";
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
import { buildGraphModel } from "@/components/graph/graph-model";
import { useGraphSnapshot } from "@/components/graph/use-graph-snapshot";
import { fieldGroupOf, useFieldTags } from "@/components/graph/use-field-tags";
import { Tex } from "@/components/graph/claim-panel";
import { button } from "@/components/flow/styles";
import { cn } from "@/lib/utils";
import { MathInline, MathText } from "./math-text";
import { useLessonStart, type LessonClaim } from "./use-lesson-start";
import { ResultsSummaryPane } from "./results-summary";
import { ResultsRail, type RailEntry } from "./results-rail";

/** Wheel events further apart than this start a new gesture. */
const GESTURE_GAP_MS = 220;
/** After a slide change, wheel events are ignored this long, so one gesture never moves two slides. */
const MOVE_LOCK_MS = 400;

/** The opening message for "Lesson on this question". */
export function askOpening(problem: PracticeProblem, result: QuestionResult | undefined): string {
	const full = result !== undefined && questionScore(result) >= 1;
	const parts = [full ? "I want to understand this problem from a practice set better." : "I got this wrong on a practice set.", `The problem: ${problem.statement}`];
	if (problem.choices) parts.push(`Options: ${problem.choices.map((c, i) => `(${choiceLetter(i)}) ${c}`).join(" ")}`);
	if (result?.work) parts.push(`What I wrote: ${result.work}`);
	if (result?.wrong) parts.push(`Feedback: ${result.wrong}`);
	return parts.join("\n\n");
}

/** ✓ for full marks, ✗ for none, a yellow ~ for partial credit. */
export function Mark({ score }: { score: number }) {
	if (score >= 1) return <span className="text-ok" aria-label="Right">✓</span>;
	if (score <= 0) return <span className="text-bad" aria-label="Wrong">✗</span>;
	return <span className="text-warning" aria-label="Partly right">~</span>;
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

function SlideLabel({ children }: { children: ReactNode }) {
	return <h3 className="mt-12 mb-3 font-ui text-[13px] text-jlt-mute">{children}</h3>;
}

/** Scrolled to its end in that direction (or too short to scroll). */
function atEdge(el: HTMLElement, dir: 1 | -1): boolean {
	return dir > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 2;
}

/**
 * A graded set as slides: the summary, then one question each. A wheel gesture, ↑ / ↓, PageUp / PageDown or
 * Space moves one slide; a slide taller than the screen scrolls first, and only a gesture that starts at its edge
 * moves on.
 */
export function ResultsView({ set, onRetake, retaking }: { set: PracticeSet; onRetake: () => void; retaking: boolean }) {
	const results = set.results!;
	const scoreOf = (n: number) => { const q = results.questions.find((r) => r.n === n); return q ? questionScore(q) : 0; };
<<<<<<< HEAD
	const [active, setActive] = useState<number | "summary">("summary");
	const summary = useMemo(() => quizSummary(set.problems, results), [set.problems, results]);
=======
	const summary = useMemo(() => resultsSummary(set.problems, results), [set.problems, results]);
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
	const { snapshot } = useGraphSnapshot();
	const fields = useFieldTags();
	const model = useMemo(() => (snapshot ? buildGraphModel(snapshot, fields.view ? fieldGroupOf(fields.view) : undefined) : null), [snapshot, fields.view]);
	const lesson = useLessonStart();

<<<<<<< HEAD
	const showSummary = active === "summary";
	const problem = set.problems.find((p) => p.n === active) ?? set.problems[0]!;
	const result = results.questions.find((q) => q.n === problem.n);
=======
	const [current, setCurrent] = useState(0);
	const box = useRef<HTMLDivElement>(null);
	const slides = useRef<(HTMLElement | null)[]>([]);
	const gesture = useRef({ last: 0, armed: false, lockUntil: 0 });
	useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);

	const count = set.problems.length + 1;
	/** Going down lands on a slide's top, going back up on its bottom. */
	const goTo = (i: number) => {
		const next = Math.max(0, Math.min(count - 1, i));
		box.current?.focus({ preventScroll: true });
		if (next === current) return;
		const el = slides.current[next];
		if (el) el.scrollTop = next > current ? 0 : el.scrollHeight;
		setCurrent(next);
	};
	const goToQuestion = (n: number) => goTo(set.problems.findIndex((p) => p.n === n) + 1);

	const onWheel = useEffectEvent((e: WheelEvent) => {
		if (e.ctrlKey || Math.abs(e.deltaY) < 2 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
		const dir = e.deltaY > 0 ? 1 : -1;
		const el = slides.current[current];
		if (!el) return;
		const g = gesture.current;
		const now = performance.now();
		const fresh = now - g.last > GESTURE_GAP_MS;
		g.last = now;
		const edge = atEdge(el, dir);
		// A gesture that began mid-slide only scrolls it, and trackpad momentum keeps it alive, so it never carries
		// on into the next slide.
		if (fresh) g.armed = edge;
		if (!g.armed || !edge || now < g.lockUntil) return;
		e.preventDefault();
		g.armed = false;
		g.lockUntil = now + MOVE_LOCK_MS;
		goTo(current + dir);
	});
	// Not passive, so the handler sees the slide before this wheel event scrolls it: with React's passive
	// listener, a quick flick reaching a long slide's bottom would already look like a gesture starting there.
	useEffect(() => {
		const el = box.current;
		if (!el) return;
		const listener = (e: WheelEvent) => onWheel(e);
		el.addEventListener("wheel", listener, { passive: false });
		return () => el.removeEventListener("wheel", listener);
	}, []);

	const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		const dir = e.key === "ArrowDown" || e.key === "PageDown" || e.key === " " ? 1 : e.key === "ArrowUp" || e.key === "PageUp" ? -1 : 0;
		// Space on a focused button presses it.
		if (!dir || (e.key === " " && e.target !== e.currentTarget)) return;
		e.preventDefault();
		const el = slides.current[current];
		if (!el) return;
		if (atEdge(el, dir)) { goTo(current + dir); return; }
		const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		el.scrollBy({ top: dir * el.clientHeight * 0.8, behavior: smooth ? "smooth" : "auto" });
	};

>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
	const claims = (ids: readonly string[]): (LessonClaim & { field: string })[] =>
		ids.flatMap((id) => { const c = model?.byId.get(id); return c ? [{ id: c.id, name: c.name, statement: c.statement, field: c.group.at(-1) ?? "" }] : []; });
	const missed = set.problems.filter((p) => scoreOf(p.n) < 1);

	const reviewMissed = () => {
		const titles = missed.map((p) => p.title).join(", ");
		void lesson.start(`Help me review what I missed on "${set.title}": ${titles}.`, claims([...new Set(missed.flatMap((p) => p.claims))]));
	};

	const reviewGrowth = () => {
		const growthQuestions = new Set(summary.growth.flatMap((k) => k.questions));
		const growthClaims = claims([...new Set(set.problems.filter((p) => growthQuestions.has(p.n)).flatMap((p) => p.claims))]);
		void lesson.start(`Help me review my growth areas from "${set.title}": ${summary.growth.map((k) => k.keyword).join(", ")}.`, growthClaims);
	};

<<<<<<< HEAD
	const list = (
		<>
			<ListSection label="Score">
				<div data-testid="practice-score" className="px-2.5 font-mono text-[26px] leading-tight text-foreground tabular-nums">{`${formatScore(score)} / ${formatScore(total)}`}</div>
				<div className="mx-2.5 mt-2.5 h-[3px] overflow-hidden rounded-full bg-jlt-track"><i className="block h-full bg-foreground" style={{ width: `${total > 0 ? (score / total) * 100 : 0}%` }} /></div>
			</ListSection>
			<ListSection>
				<div className="flex flex-col gap-0.5">
					<ListItem testid="summary-item" active={showSummary} onClick={() => setActive("summary")}>Summary</ListItem>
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
				{showSummary ? <QuizSummaryPane summary={summary} onOpen={setActive} onReviewGrowth={reviewGrowth} /> : <>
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
=======
	const rail: RailEntry[] = [
		{ label: "Summary" },
		...set.problems.map((p) => ({ label: `Question ${p.n}: ${p.title}`, n: p.n, mark: <Mark score={scoreOf(p.n)} /> })),
	];

	const slideClass = "flex h-full shrink-0 flex-col items-center overflow-y-auto py-16 pr-24 pl-12 lg:px-[120px] lg:py-20";

	return (
		<div className="relative min-h-0 flex-1">
			<div ref={box} tabIndex={0} aria-label="Results" data-testid="results-slides" onKeyDown={onKeyDown}
				onScroll={(e) => { if (e.currentTarget.scrollTop) e.currentTarget.scrollTop = 0; }}
				className="h-full overflow-hidden outline-none">
				<div className="flex h-full flex-col transition-transform duration-[350ms] ease-[var(--jlt-ease-out)] motion-reduce:transition-none"
					style={{ transform: `translateY(${-100 * current}%)` }}>
					<section ref={(el) => { slides.current[0] = el; }} aria-label="Summary" inert={current !== 0} className={slideClass}>
						<div className="my-auto w-full max-w-[55rem]">
							<ResultsSummaryPane summary={summary} onOpen={goToQuestion} onNext={set.problems.length > 0 ? () => goTo(1) : undefined}
								onReviewGrowth={reviewGrowth} onReviewMissed={missed.length > 0 ? reviewMissed : undefined}
								onRetake={onRetake} retaking={retaking} lessonFailed={lesson.failed} />
						</div>
					</section>
					{set.problems.map((problem, i) => (
						<section key={problem.n} ref={(el) => { slides.current[i + 1] = el; }} aria-label={`Question ${problem.n}`} inert={current !== i + 1} className={slideClass}>
							<QuestionSlide set={set} problem={problem} result={results.questions.find((q) => q.n === problem.n)} score={scoreOf(problem.n)}
								tested={claims(problem.claims)} onLesson={(opening, withClaims) => void lesson.start(opening, withClaims)} />
						</section>
					))}
				</div>
			</div>
			<ResultsRail entries={rail} current={current} onPick={goTo} />
>>>>>>> 92517a0bb0b1906fcb12b2ca099c9a002dd2d6c6
			{lesson.dialog}
		</div>
	);
}

function QuestionSlide({ set, problem, result, score, tested, onLesson }: {
	set: PracticeSet;
	problem: PracticeProblem;
	result: QuestionResult | undefined;
	score: number;
	tested: (LessonClaim & { field: string })[];
	onLesson: (opening: string, claims: LessonClaim[]) => void;
}) {
	const lessonButton = cn(button.quiet, "h-10 px-4");
	return (
		<div data-testid="result-detail" className="my-auto w-full max-w-[44rem]">
			<h2 className="mb-[18px] flex items-baseline gap-3 font-ui text-[13px] text-jlt-mute">
				<span className="min-w-0 flex-1">
					{`Question ${problem.n} · `}<MathInline text={problem.title} className="text-jlt-strong" />
					{problem.keywords?.length ? <>{" · "}<MathInline text={problem.keywords.join(", ")} /></> : null}
				</span>
				<Mark score={score} />
			</h2>
			<MathText text={problem.statement} className="font-prose text-xl leading-[1.7] text-foreground" />
			{problem.choices && (
				<ol className="mt-3 flex flex-col gap-1 font-prose text-[17px] text-jlt-strong">
					{problem.choices.map((c, i) => <li key={i} className="flex gap-2"><span className="font-mono text-xs leading-7 text-jlt-mute">{choiceLetter(i)}</span><MathInline text={c} /></li>)}
				</ol>
			)}

			<SlideLabel>Your work</SlideLabel>
			{result?.where ? <WorkCrop setId={set.id} n={problem.n} where={result.where} />
				: result?.work ? <MathText text={result.work} className="jlt-work-scan rounded-[2px] px-[22px] py-[18px] font-prose text-[16px]" />
				: <p className="font-ui text-sm text-jlt-faint">No work found.</p>}

			{result?.wrong && <>
				<SlideLabel>Where it went wrong</SlideLabel>
				<MathText text={result.wrong} className="border-l-2 border-foreground py-1.5 pl-[18px] font-prose text-[17px] leading-relaxed text-jlt-strong" />
			</>}

			<SlideLabel>Solution</SlideLabel>
			<ol data-testid="solution-steps">
				{problem.solution.map((step, i) => {
					const miss = result?.missedStep === i + 1;
					return (
						<li key={i} data-missed={miss || undefined} className={`flex gap-4 border-b border-border py-3.5 font-prose text-[16px] leading-6 ${miss ? "text-foreground" : "text-jlt-strong"}`}>
							<span className="w-3.5 shrink-0 text-right font-mono text-xs leading-6 text-jlt-faint">{i + 1}</span>
							<MathText text={step} className="min-w-0 flex-1" />
							{miss && <span className="shrink-0 pl-3 font-ui text-xs leading-6 text-jlt-mute">You went wrong here</span>}
						</li>
					);
				})}
			</ol>

			{tested.length > 0 && <>
				<SlideLabel>Tests these claims</SlideLabel>
				<div className="flex flex-wrap gap-2">
					{tested.map((c) => (
						<Link key={c.id} href={`/graph?claim=${encodeURIComponent(c.id)}`} className="rounded-sm border border-border px-3 py-2 font-ui text-[13px] text-jlt-strong transition-colors hover:bg-jlt-hover">
							<Tex text={c.statement} />
							{c.field && <span className="ml-1.5 text-[11.5px] text-jlt-faint">{c.field}</span>}
						</Link>
					))}
				</div>
			</>}

			<div className="mt-12 flex flex-wrap gap-3">
				{tested.length > 0 && <button type="button" className={lessonButton} onClick={() => onLesson(`Help me review these ideas, which "${problem.title}" tests.`, tested)}>Lesson on these claims</button>}
				<button type="button" className={lessonButton} onClick={() => onLesson(askOpening(problem, result), tested)}>Lesson on this question</button>
			</div>
		</div>
	);
}
