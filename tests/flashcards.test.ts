import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ankiCloze, ankiFields, ankiHtml, ankiTags } from "../src/core/anki-text.ts";
import { clozeProblem, newClaims, originClaims, parseCardContent, parseDeckConfig } from "../src/core/flashcards.ts";
import { mathRanges } from "../src/core/practice.ts";
import { cardsProblem, toCards, writerSystem } from "../src/agent/flashcards/writer.ts";

test("math ranges include their dollars and skip escaped ones", () => {
	const s = "Costs \\$5, $x$ and $$y^2$$.";
	assert.deepEqual(mathRanges(s).map((r) => s.slice(r.start, r.end)), ["$x$", "$$y^2$$"]);
	assert.deepEqual(mathRanges("one $ alone"), []);
});

test("a blank must be copied from the sentence, once, and leave something to read", () => {
	const text = "A group is a set with an associative operation.";
	assert.equal(clozeProblem(text, "group"), null);
	assert.match(clozeProblem(text, "ring") ?? "", /copied exactly/);
	assert.match(clozeProblem("A prime is only divisible by one and the prime itself.", "prime") ?? "", /more than once/);
	assert.match(clozeProblem(text, text) ?? "", /whole sentence/);
	assert.match(clozeProblem(text, text.slice(0, -1)) ?? "", /whole sentence/);
	assert.match(clozeProblem(text, " ") ?? "", /Choose/);
});

test("a blank takes whole math expressions or none", () => {
	const text = "The derivative of $x^2$ is $2x$ everywhere.";
	assert.equal(clozeProblem(text, "$2x$"), null);
	assert.equal(clozeProblem(text, "$2x$ everywhere"), null);
	assert.match(clozeProblem(text, "2x") ?? "", /cut through math/);
	assert.match(clozeProblem(text, "is $2") ?? "", /cut through math/);
	assert.match(clozeProblem("The **mean value** theorem holds.", "**mean") ?? "", /bold/);
	assert.equal(clozeProblem("The **mean value** theorem holds.", "mean value"), null);
	assert.equal(clozeProblem("The product is $a*b$ here.", "$a*b$"), null);
});

test("math text becomes Anki HTML, with everything else escaped", () => {
	assert.equal(ankiHtml("If $a<b$ then **both** hold.\n\n$$\\int_0^1 x\\,dx$$"), "If \\(a&lt;b\\) then <b>both</b> hold.<br><br>\\[\\int_0^1 x\\,dx\\]");
	assert.equal(ankiHtml('<img src=x onerror="alert(1)"> & *ok*'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; <i>ok</i>");
	assert.equal(ankiHtml("Costs \\$5"), "Costs $5");
});

test("cloze notation survives math, hints, colons and braces", () => {
	assert.equal(ankiCloze("The Cauchy criterion.", "Cauchy", "mathematician"), "The {{c1::Cauchy::mathematician}} criterion.");
	assert.equal(ankiCloze("The **Cauchy** criterion.", "Cauchy"), "The <b>{{c1::Cauchy}}</b> criterion.");
	assert.equal(ankiCloze("It is $\\frac{1}{2^{n}}$.", "$\\frac{1}{2^{n}}$"), "It is {{c1::\\(\\frac{1}{2^{n} }\\)}}.");
	assert.equal(ankiCloze("Write $f::A$ here.", "$f::A$"), "Write {{c1::\\(f:{}:A\\)}} here.");
	assert.equal(ankiCloze("Use std::sort to sort.", "std::sort"), "Use {{c1::std&#58;&#58;sort}} to sort.");
	assert.equal(ankiCloze("Not {{c2::this}} but that.", "that"), "Not &#123;&#123;c2::this}} but {{c1::that}}.");
	assert.deepEqual(ankiFields({ kind: "basic", front: "Why?", back: "$x$" }), ["Why?", "\\(x\\)"]);
});

test("tags have no spaces and don't nest or repeat", () => {
	assert.deepEqual(ankiTags(["chain rule", "Chain rule", "a::b", "  ", "Bayes' rule"]), ["chain-rule", "a:b", "Bayes'-rule"]);
});

test("origins cover claims by source, field and id, and new ones are those never seen", () => {
	const claims = [
		{ id: "a", sources: ["chat1"], field: ["Mathematics", "Calculus"] },
		{ id: "b", sources: ["src_1"], field: ["Mathematics", "Algebra"] },
		{ id: "c", sources: ["wt_1"], field: [] },
	];
	assert.deepEqual(originClaims([{ kind: "lesson", id: "chat1", label: "L" }], claims), ["a"]);
	assert.deepEqual(originClaims([{ kind: "field", path: ["Mathematics"], label: "M" }], claims), ["a", "b"]);
	assert.deepEqual(originClaims([{ kind: "field", path: ["Mathematics", "Algebra"], label: "A" }, { kind: "claims", ids: ["c", "b"], label: "C" }], claims), ["b", "c"]);
	assert.deepEqual(newClaims({ pending: ["b"], written: ["a"] }, ["a", "b", "c"]), ["c"]);
});

test("settings and cards from outside are checked", () => {
	assert.equal(parseDeckConfig({ origins: [{ kind: "lesson", label: "No id" }] }).ok, false);
	const good = parseDeckConfig({ origins: [{ kind: "claims", ids: ["a", "a", 3], label: " X " }], types: "odd" });
	assert.deepEqual(good.ok && good.config, { origins: [{ kind: "claims", ids: ["a"], label: "X" }], types: "both", instructions: "" });
	assert.equal(parseCardContent({ kind: "basic", front: "Q", back: " " }).ok, false);
	assert.equal(parseCardContent({ kind: "cloze", text: "A set.", blank: "ring" }).ok, false);
	assert.deepEqual(parseCardContent({ kind: "cloze", text: " A set is open. ", blank: "open", hint: "", id: "x" }), { ok: true, content: { kind: "cloze", text: "A set is open.", blank: "open" } });
});

test("the writer must cover every claim with cards of the asked type", () => {
	const claims = [{ id: "a", name: "A", statement: "A." }, { id: "b", name: "B", statement: "B." }];
	const card = (over: object) => ({ type: "basic" as const, front: "Q?", back: "A", claims: ["a"], keywords: ["k"], ...over });
	const check = (cards: ReturnType<typeof card>[], types: "both" | "basic" | "cloze" = "both") => cardsProblem(toCards({ cards }), { claims, types });
	assert.equal(check([card({ claims: ["a", "b"] })]), null);
	assert.match(check([card({})]) ?? "", /no card yet: b/);
	assert.match(check([card({ claims: ["a", "zz"] }), card({ claims: ["b"] })]) ?? "", /Card 1: zz isn't/);
	assert.match(check([card({ claims: [] }), card({ claims: ["a", "b"] })]) ?? "", /give the claims/);
	assert.match(check([card({ claims: ["a", "b"] })], "cloze") ?? "", /only cloze/);
	assert.doesNotMatch(writerSystem("basic"), /blank/);
	assert.match(writerSystem("both"), /definitions, theorem statements and formulas/);
});
