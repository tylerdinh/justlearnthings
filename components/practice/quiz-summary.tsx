"use client";

import { formatScore, type KeywordResult, type QuizSummary } from "@/src/core";
import { DetailLabel } from "@/components/flow/list-detail";
import { button } from "@/components/flow/styles";
import { MathInline } from "./math-text";

/** Full marks green, none red, otherwise muted, like the results list's marks. */
const toneClass = (earned: number, possible: number) => (earned >= possible ? "text-ok" : earned <= 0 ? "text-bad" : "text-jlt-mute");

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ScoreRing({ share }: { share: number }) {
	const pct = Math.round(share * 100);
	return (
		<div className="relative size-20 shrink-0">
			<svg viewBox="0 0 80 80" aria-hidden="true" className="size-full -rotate-90">
				<circle cx="40" cy="40" r={RADIUS} fill="none" strokeWidth="6" className="stroke-jlt-track" />
				<circle cx="40" cy="40" r={RADIUS} fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-foreground"
					strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, share)))} />
			</svg>
			<span className="absolute inset-0 flex items-center justify-center font-mono text-[17px] text-foreground">{`${pct}%`}</span>
		</div>
	);
}

function KeywordList({ title, items, onOpen, testid }: { title: string; items: KeywordResult[]; onOpen: (n: number) => void; testid: string }) {
	if (items.length === 0) return null;
	return <>
		<DetailLabel>{title}</DetailLabel>
		<ul data-testid={testid}>
			{items.map((k) => (
				<li key={k.keyword} className="flex items-baseline gap-3 border-b border-border py-2.5 font-ui text-[14px]">
					<MathInline text={k.keyword} className="min-w-0 flex-1 text-foreground" />
					<span className="flex shrink-0 gap-1">
						{k.questions.map((n) => (
							<button key={n} type="button" onClick={() => onOpen(n)} aria-label={`Open question ${n}`}
								className="rounded-sm px-1.5 py-0.5 font-mono text-xs text-jlt-mute transition-colors hover:bg-jlt-hover hover:text-foreground">{`Q${n}`}</button>
						))}
					</span>
					<span className={`w-14 shrink-0 text-right font-mono text-xs ${toneClass(k.earned, k.possible)}`}>{`${formatScore(k.earned)}/${formatScore(k.possible)}`}</span>
				</li>
			))}
		</ul>
	</>;
}

export function QuizSummaryPane({ summary, onOpen, onReviewGrowth }: { summary: QuizSummary; onOpen: (n: number) => void; onReviewGrowth: () => void }) {
	return (
		<div data-testid="quiz-summary">
			<span className="font-ui text-[13px] text-jlt-mute">Summary</span>
			<div className="mt-3 flex items-center gap-5">
				<ScoreRing share={summary.share} />
				<p data-testid="summary-points" className="font-prose text-[20px] text-foreground">
					{`${formatScore(summary.earned)} of ${formatScore(summary.possible)} points`}
				</p>
			</div>
			<KeywordList title="Strengths" items={summary.strengths} onOpen={onOpen} testid="summary-strengths" />
			<KeywordList title="Growth areas" items={summary.growth} onOpen={onOpen} testid="summary-growth" />
			{summary.growth.length > 0 && (
				<div className="mt-7 flex gap-2">
					<button type="button" className={button.quiet} onClick={onReviewGrowth}>Review growth areas</button>
				</div>
			)}
		</div>
	);
}
