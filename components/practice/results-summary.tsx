"use client";

import { formatScore, type KeywordResult, type ResultsSummary } from "@/src/core";
import { button } from "@/components/flow/styles";
import { cn } from "@/lib/utils";
import { MathInline } from "./math-text";

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ScoreRing({ share }: { share: number }) {
	const pct = Math.round(share * 100);
	return (
		<div className="relative size-[132px] shrink-0">
			<svg viewBox="0 0 80 80" aria-hidden="true" className="size-full -rotate-90">
				<circle cx="40" cy="40" r={RADIUS} fill="none" strokeWidth="6" className="stroke-jlt-track" />
				<circle cx="40" cy="40" r={RADIUS} fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-foreground"
					strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, share)))} />
			</svg>
			<span className="absolute inset-0 flex items-center justify-center font-mono text-2xl text-foreground">{`${pct}%`}</span>
		</div>
	);
}

/** Green at full marks, red at none, yellow in between. */
export function shareTone(share: number): string {
	return share >= 1 ? "text-ok" : share <= 0 ? "text-bad" : "text-warning";
}

function KeywordList({ title, items, onOpen, testid }: { title: string; items: KeywordResult[]; onOpen: (n: number) => void; testid: string }) {
	return (
		<div>
			<h3 className="mb-2.5 font-ui text-[13px] text-jlt-mute">{title}</h3>
			<ul data-testid={testid}>
				{items.map((k) => (
					<li key={k.keyword} className="flex items-baseline gap-3 border-b border-border py-4 font-ui text-base">
						<MathInline text={k.keyword} className="min-w-0 flex-1 text-foreground" />
						<span className="flex shrink-0 gap-1">
							{k.questions.map((n) => (
								<button key={n} type="button" onClick={() => onOpen(n)} aria-label={`Open question ${n}`}
									className="rounded-sm px-1.5 py-0.5 font-mono text-xs text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground">{`Q${n}`}</button>
							))}
						</span>
						<span className={`w-16 shrink-0 text-right font-mono text-xs ${shareTone(k.share)}`}>{`${formatScore(k.earned)} / ${formatScore(k.possible)}`}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** The first slide: the score, strengths and growth areas, and every next step. */
export function ResultsSummaryPane({ summary, onOpen, onNext, onReviewGrowth, onReviewMissed, onRetake, retaking, lessonFailed }: {
	summary: ResultsSummary;
	onOpen: (n: number) => void;
	/** Absent when the set has no questions to go through. */
	onNext?: () => void;
	onReviewGrowth: () => void;
	/** Absent when nothing was missed. */
	onReviewMissed?: () => void;
	onRetake: () => void;
	retaking: boolean;
	lessonFailed: boolean;
}) {
	const lists = [
		summary.strengths.length > 0 && <KeywordList key="strengths" title="Strengths" items={summary.strengths} onOpen={onOpen} testid="summary-strengths" />,
		summary.growth.length > 0 && <KeywordList key="growth" title="Growth areas" items={summary.growth} onOpen={onOpen} testid="summary-growth" />,
	].filter(Boolean);
	return (
		<div data-testid="results-summary" className="flex w-full flex-col items-center">
			<div className="flex items-center gap-8">
				<ScoreRing share={summary.share} />
				<p data-testid="summary-score" className="font-mono text-[56px] leading-none text-foreground tabular-nums">
					{`${formatScore(summary.earned)} / ${formatScore(summary.possible)}`}
				</p>
			</div>
			{lists.length > 0 && (
				<div className={cn("mt-20 grid w-full gap-x-20 gap-y-12", lists.length > 1 && "md:grid-cols-2")}>{lists}</div>
			)}
			<div className="mt-[72px] flex flex-wrap justify-center gap-3">
				{summary.growth.length > 0 && <button type="button" className={cn(button.quiet, "h-11 px-[18px]")} onClick={onReviewGrowth}>Lesson on my growth areas</button>}
				{onReviewMissed && <button type="button" className={cn(button.quiet, "h-11 px-[18px]")} onClick={onReviewMissed}>Lesson on what I missed</button>}
				<button type="button" data-testid="retake" className={cn(button.primary, "h-11 px-[22px]")} onClick={onRetake} disabled={retaking}>Retake similar</button>
			</div>
			{lessonFailed && <p role="alert" className="mt-4 font-ui text-[13px] text-error">Couldn&apos;t open the lesson. Try again.</p>}
			{onNext && <button type="button" data-testid="go-questions" className={cn(button.link, "mt-20 text-sm")} onClick={onNext}>Go through the questions ↓</button>}
		</div>
	);
}
