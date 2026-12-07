// Calculator-notation expressions, compiled once and evaluated many times (graphs sample
// hundreds of points). Ported from the math tutor's answer checker
// (math-tutor-plugin web/src/shared/answer-check.ts); the names it knows match
// `expressionNames` in src/core/walkthroughs.ts. Never eval().

type Node =
	| { kind: "num"; value: number }
	| { kind: "var"; name: string }
	| { kind: "neg"; arg: Node }
	| { kind: "bin"; op: "+" | "-" | "*" | "/" | "^"; left: Node; right: Node }
	| { kind: "call"; fn: string; arg: Node };

const FUNCTIONS: Record<string, (x: number) => number> = {
	sqrt: Math.sqrt,
	ln: Math.log,
	log: Math.log10,
	exp: Math.exp,
	abs: Math.abs,
	sin: Math.sin,
	cos: Math.cos,
	tan: Math.tan,
	sec: (x) => 1 / Math.cos(x),
	csc: (x) => 1 / Math.sin(x),
	cot: (x) => 1 / Math.tan(x),
	arcsin: Math.asin,
	arccos: Math.acos,
	arctan: Math.atan,
	asin: Math.asin,
	acos: Math.acos,
	atan: Math.atan,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
// Longest first, so "arcsin" wins over "sin" and "sqrt" over "s".
const WORDS = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS)].sort((a, b) => b.length - a.length);

/** Replace \cmd{...} groups, handling nested braces. */
function replaceBraced(s: string, cmd: string, groups: number, fn: (args: string[]) => string): string {
	let out = "";
	let i = 0;
	while (i < s.length) {
		if (s.startsWith(cmd, i)) {
			let j = i + cmd.length;
			const args: string[] = [];
			for (let g = 0; g < groups; g++) {
				while (s[j] === " ") j++;
				if (s[j] !== "{") break;
				let depth = 0;
				const start = j;
				for (; j < s.length; j++) {
					if (s[j] === "{") depth++;
					else if (s[j] === "}" && --depth === 0) break;
				}
				args.push(s.slice(start + 1, j));
				j++;
			}
			if (args.length === groups) {
				out += fn(args.map((a) => replaceBraced(a, cmd, groups, fn)));
				i = j;
				continue;
			}
		}
		out += s[i++];
	}
	return out;
}

/** LaTeX and unicode to calculator notation, lowercased, with any "y =" prefix removed. */
export function normalize(raw: string): string {
	let s = raw.trim().replace(/\$/g, "");
	if (s.includes("=")) s = s.slice(s.lastIndexOf("=") + 1);
	s = s
		.replace(/\\left|\\right|\\,|\\;|\\!|\\ /g, "")
		.replace(/\\[dt]frac/g, "\\frac")
		.replace(/[−–]/g, "-")
		.replace(/[×·]|\\cdot|\\times/g, "*")
		.replace(/π/g, "pi")
		.replace(/∞/g, "infinity")
		.replace(/√/g, "sqrt");
	s = replaceBraced(s, "\\frac", 2, ([a, b]) => `((${a})/(${b}))`);
	s = s.replace(/\\sqrt\[([^\]]+)\]\{([^{}]*)\}/g, "(($2)^(1/($1)))");
	s = replaceBraced(s, "\\sqrt", 1, ([a]) => `sqrt(${a})`);
	s = s.replace(/\\(arcsin|arccos|arctan|sin|cos|tan|sec|csc|cot|ln|log|exp|pi)/g, "$1");
	s = s.replace(/\{/g, "(").replace(/\}/g, ")").replace(/\\/g, "");
	return s.toLowerCase().replace(/\s+/g, "");
}

type Token = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(s: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < s.length) {
		const c = s[i]!;
		const num = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
		if (num) {
			tokens.push({ t: "num", v: parseFloat(num[0]) });
			i += num[0].length;
		} else if (/[a-z]/.test(c)) {
			const word = WORDS.find((w) => s.startsWith(w, i));
			tokens.push({ t: "id", v: word ?? c });
			i += word ? word.length : 1;
		} else if ("+-*/^()".includes(c)) {
			tokens.push({ t: "op", v: c });
			i++;
		} else {
			throw new Error(`unexpected ${c}`);
		}
	}
	// Implicit multiplication: 2x, x(…), )(, 2pi, x sin(x)
	const out: Token[] = [];
	for (const tok of tokens) {
		const prev = out[out.length - 1];
		const prevEnds =
			prev && (prev.t === "num" || (prev.t === "id" && !(prev.v in FUNCTIONS)) || (prev.t === "op" && prev.v === ")"));
		const startsValue = tok.t === "num" || tok.t === "id" || (tok.t === "op" && tok.v === "(");
		if (prevEnds && startsValue) out.push({ t: "op", v: "*" });
		out.push(tok);
	}
	return out;
}

function parse(s: string): Node {
	const tokens = tokenize(s);
	let pos = 0;
	const peek = () => tokens[pos];
	const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
	const expect = (v: string) => {
		if (!isOp(v)) throw new Error(`expected ${v}`);
		pos++;
	};

	function expr(): Node {
		let left = term();
		while (isOp("+") || isOp("-")) {
			const op = tokens[pos++]!.v as "+" | "-";
			left = { kind: "bin", op, left, right: term() };
		}
		return left;
	}
	function term(): Node {
		let left = unary();
		while (isOp("*") || isOp("/")) {
			const op = tokens[pos++]!.v as "*" | "/";
			left = { kind: "bin", op, left, right: unary() };
		}
		return left;
	}
	function unary(): Node {
		if (isOp("-")) {
			pos++;
			return { kind: "neg", arg: unary() };
		}
		if (isOp("+")) {
			pos++;
			return unary();
		}
		return power();
	}
	function power(): Node {
		const base = call();
		if (isOp("^")) {
			pos++;
			return { kind: "bin", op: "^", left: base, right: unary() };
		}
		return base;
	}
	function call(): Node {
		const tok = peek();
		if (tok?.t === "id" && tok.v in FUNCTIONS) {
			pos++;
			if (isOp("(")) {
				pos++;
				const arg = expr();
				expect(")");
				return { kind: "call", fn: tok.v, arg };
			}
			return { kind: "call", fn: tok.v, arg: power() }; // sin x, sin x^2
		}
		return primary();
	}
	function primary(): Node {
		const tok = tokens[pos++];
		if (!tok) throw new Error("unexpected end");
		if (tok.t === "num") return { kind: "num", value: tok.v };
		if (tok.t === "id") {
			return tok.v in CONSTANTS ? { kind: "num", value: CONSTANTS[tok.v]! } : { kind: "var", name: tok.v };
		}
		if (tok.v === "(") {
			const inner = expr();
			expect(")");
			return inner;
		}
		throw new Error(`unexpected ${tok.v}`);
	}

	const tree = expr();
	if (pos !== tokens.length) throw new Error("trailing input");
	return tree;
}

function evaluate(n: Node, vars: Record<string, number>): number {
	switch (n.kind) {
		case "num":
			return n.value;
		case "var":
			return vars[n.name] ?? NaN;
		case "neg":
			return -evaluate(n.arg, vars);
		case "call":
			return FUNCTIONS[n.fn]!(evaluate(n.arg, vars));
		case "bin": {
			const a = evaluate(n.left, vars);
			const b = evaluate(n.right, vars);
			return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : n.op === "/" ? a / b : a ** b;
		}
	}
}

function variables(n: Node, into = new Set<string>()): Set<string> {
	if (n.kind === "var") into.add(n.name);
	else if (n.kind === "neg" || n.kind === "call") variables(n.arg, into);
	else if (n.kind === "bin") {
		variables(n.left, into);
		variables(n.right, into);
	}
	return into;
}

export interface CompiledExpression {
	/** Value at the given variables (NaN where undefined, e.g. sqrt(-1) or 1/0). */
	evaluate(vars: Record<string, number>): number;
	/** Single-letter variables the expression uses. */
	variables: Set<string>;
}

/**
 * Parse once, evaluate many times (graphs sample hundreds of points). Same
 * notation as answers: calculator style or simple LaTeX, never eval().
 * Returns null if the text isn't an expression.
 */
export function compileExpression(source: string): CompiledExpression | null {
	try {
		const tree = parse(normalize(source));
		return { evaluate: (vars) => evaluate(tree, vars), variables: variables(tree) };
	} catch {
		return null;
	}
}
