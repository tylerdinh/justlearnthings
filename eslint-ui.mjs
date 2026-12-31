// The parts of docs/ui.md a linter can check, in class names and interface text.

/** A rule that reads every string, template and piece of JSX text, and reports what `find` returns. */
const inText = (find) => ({
	create(context) {
		const check = (node, text) => { for (const message of find(text)) context.report({ node, message }); };
		return {
			Literal(node) { if (typeof node.value === "string") check(node, node.value); },
			TemplateElement(node) { check(node, node.value.raw); },
			JSXText(node) { check(node, node.value); },
		};
	},
});
const inClasses = (pattern, message) => inText((text) => [...text.matchAll(pattern)].map(([found]) => message(found)));

export default {
	rules: {
		"text-size": inClasses(/(?<![\w-])text-(?:xs|sm|base|lg|[2-9]?xl|\[[\d.]+(?:px|rem|em)\])(?![\w-])/g,
			(found) => `${found} isn't one of the five text sizes. Use text-title, text-section, text-read, text-ui or text-meta. See docs/ui.md.`),
		"faint-text": inClasses(/(?<![\w-])text-jlt-faint(?![\w-])/g,
			(found) => `${found} is too faint to read. Use text-jlt-mute. See docs/ui.md.`),
		corner: inClasses(/(?<![\w-])rounded(?:-[trblse]{1,2})?-(?:[2-4]?xl|\[[^\]]+\])/g,
			(found) => `${found} isn't one of the three corners. Use rounded-sm, rounded-md or rounded-lg. See docs/ui.md.`),
		"no-shadow": inClasses(/(?<![\w-])(?:drop-)?shadow-(?:2xs|xs|sm|md|lg|xl|2xl|\[[^\]]+\])/g,
			(found) => `${found}: the interface has no shadows. Use the card color and a line. See docs/ui.md.`),
		"no-middle-dot": inText((text) => (text.includes("·") ? ["Don't separate with a middle dot. Use space, a line break or a comma. See docs/ui.md."] : [])),
	},
};
