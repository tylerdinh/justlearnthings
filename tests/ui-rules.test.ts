import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Linter } from "eslint";
import ui from "../eslint-ui.mjs";
import { cn } from "../lib/utils.ts";

const linter = new Linter();
/** The interface rules that `code` breaks. */
const broken = (code: string): string[] => linter.verify(code, {
	languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
	plugins: { ui },
	rules: Object.fromEntries(Object.keys(ui.rules).map((rule) => [`ui/${rule}`, "error"])),
}).map((m) => { assert.ok(m.ruleId, m.message); return m.ruleId; });
const classes = (names: string) => broken(`const x = <p className="${names}" />;`);

test("only the five text sizes pass", () => {
	for (const name of ["text-xs", "text-base", "text-2xl", "text-[13px]", "sm:text-lg", "[&_p]:text-sm"]) assert.deepEqual(classes(name), ["ui/text-size"], name);
	assert.deepEqual(classes("text-title text-section text-read text-ui text-meta text-center text-foreground"), []);
});

test("faint text, odd corners and shadows fail", () => {
	assert.deepEqual(classes("hover:text-jlt-faint"), ["ui/faint-text"]);
	assert.deepEqual(classes("border-jlt-faint bg-jlt-faint text-jlt-mute"), []);
	for (const name of ["rounded-xl", "rounded-t-2xl", "rounded-[2px]"]) assert.deepEqual(classes(name), ["ui/corner"], name);
	assert.deepEqual(classes("rounded rounded-sm rounded-md rounded-t-lg rounded-full rounded-none"), []);
	for (const name of ["shadow-xl", "drop-shadow-md", "shadow-[0_1px_2px_#000]"]) assert.deepEqual(classes(name), ["ui/no-shadow"], name);
	assert.deepEqual(classes("shadow-none"), []);
});

test("middle dots fail in text, strings and templates, not in comments", () => {
	assert.deepEqual(broken("const x = <p>4 cards · 2 due</p>;"), ["ui/no-middle-dot"]);
	assert.deepEqual(broken('const x = parts.join(" · ");'), ["ui/no-middle-dot"]);
	assert.deepEqual(broken("const x = `${n} · ${m}`;"), ["ui/no-middle-dot"]);
	assert.deepEqual(broken("// a · b\nconst x = 1;"), []);
});

test("classes in templates are checked too", () => {
	assert.deepEqual(broken("const x = `shadow-md ${on} text-xs`;"), ["ui/no-shadow", "ui/text-size"]);
});

test("cn keeps a text size beside a text color, and the last size wins", () => {
	assert.equal(cn("text-ui", "text-foreground"), "text-ui text-foreground");
	assert.equal(cn("text-ui text-jlt-mute", "text-meta"), "text-jlt-mute text-meta");
	assert.equal(cn("text-sm", "text-read"), "text-read");
});
