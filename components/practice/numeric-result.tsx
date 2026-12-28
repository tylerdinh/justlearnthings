import { formatNumericTolerance, type PracticeProblem, type QuestionResult } from "@/src/core";

export function NumericResult({ answer, result }: {
	answer: NonNullable<PracticeProblem["answer"]["numeric"]>;
	result: QuestionResult;
}) {
	const fields = [
		[result.where ? "Read from paper" : "Your answer", result.work || "No answer"],
		["Expected answer", [answer.value, answer.unit].filter(Boolean).join(" ")],
		["Tolerance", formatNumericTolerance(answer)],
	];
	return (
		<dl data-testid="numeric-result" className="mt-4 grid gap-4 border-y border-border py-4 sm:grid-cols-3">
			{fields.map(([label, value]) => (
				<div key={label} className="min-w-0">
					<dt className="font-ui text-[13px] text-jlt-mute">{label}</dt>
					<dd className="mt-1 font-ui text-base break-words text-jlt-strong tabular-nums">{value}</dd>
				</div>
			))}
		</dl>
	);
}
