"use client";

import { useEffect } from "react";
import type { Driver, DriveStep } from "driver.js";
import { bindingForAction, formatBinding, type TourId, type ToursSeen } from "@/src/core";

// Finishing, Skip, Esc and a click outside all count as seen.

/** ?tour=1 shows a page's tour again, seen or not. */
export const TOUR_QUERY = "tour";
/** Asks the open page for its tour; the page that has one prevents the default. */
export const SHOW_TOUR = "jlt:show-tour";

const visible = (el: Element | null | undefined): el is HTMLElement => !!el && el.getClientRects().length > 0;

const pick = (...selectors: string[]): HTMLElement | undefined => {
	for (const s of selectors) {
		const el = document.querySelector(s);
		if (visible(el)) return el;
	}
	return undefined;
};

const key = (action: Parameters<typeof bindingForAction>[0]) => {
	const b = bindingForAction(action);
	return b ? ` <kbd>${formatBinding(b)}</kbd>` : "";
};

type Side = "top" | "right" | "bottom" | "left";
const step = (element: Element | null | undefined, title: string, description: string, side: Side = "bottom"): DriveStep | null =>
	visible(element) ? { element, popover: { title, description, side, align: "start" } } : null;

// Two to four steps each, aimed at what is on screen now; a step whose target isn't there is left out.
const TOURS: Record<TourId, () => (DriveStep | null)[]> = {
	home: () => [
		step(pick('[data-testid="home-start"]'), "Start here", "Type what you want to understand. <b>Learn</b> starts a lesson, <b>Practice</b> makes a practice set."),
		step(document.querySelector('[data-testid="nav-practice"]')?.parentElement ?? null, "Everything you make", `Lessons, practice sets and videos stay in the sidebar.${key("toggle-sidebar")}`, "right"),
		step(pick('[data-testid="home-knowledge"]', '[data-testid="nav-graph"]'), "What you know", "Ideas from your lessons collect in your knowledge graph.", "left"),
		{ popover: { title: "Find anything", description: `Open the command palette to start something or jump anywhere.${key("command-palette")}` } },
	],
	lesson: () => [
		step(pick('[data-testid="question-dock"]', '[data-testid="composer"]'), "Think out loud", "Say what you think and why, even when you're unsure. The lesson adapts to your reasoning.", "top"),
		step(pick('[data-testid="path-progress"]'), "Where you are", "The steps of this lesson. Open it to go back to an earlier one."),
		step(pick('[data-testid="side-conversation-button"]'), "Ask on the side", "Ask about an explanation without leaving the step you're on. You can also select any text.", "left"),
	],
	graph: () => [
		step(pick('[data-testid="graph-main"]'), "Ideas and their reasons", "Each dot is one idea, and arrows run from reasons to what follows. Click a dot to read it, practice it or make a video.", "left"),
		step(pick('[data-testid="group-panel"]'), "Filed by field", "Click a field to zoom in on it.", "right"),
		step(pick('[aria-label="Find a claim"]'), "Find an idea", `Search by its name or its words.${key("find")}`),
	],
	practice: () => [
		step(pick('[data-testid="topic-field"]'), "What to practice", "Type topics, pick them from your graph, or drop in your own notes."),
		step(pick('[data-testid="practice-type-mc"]')?.parentElement, "How it asks", "Choose the kinds of question. You can also set how many of each."),
		step(pick('[data-testid="practice-options"]'), "Make it like the real thing", "Add a time limit, or a past paper to copy the style of.", "top"),
	],
	results: () => [
		step(pick('[data-testid="summary-growth"]', '[data-testid="summary-strengths"]')?.parentElement?.parentElement, "Strengths and growth areas", "Your score on each idea. Click a question's number to open it.", "top"),
		step(pick('[data-testid="results-rail"]'), "Every question", "See your work, where it went wrong and the solution.", "left"),
		step(pick('[data-testid="retake"]')?.parentElement, "What next", "Take a lesson on what you missed, or a similar set.", "top"),
	],
	videos: () => [
		step(pick('[aria-label="Full video or short"]'), "Full video or short", "A full video runs 5 to 30 minutes. A short explains one idea in about a minute."),
		step(pick('[data-testid="video-about"]'), "What it's about", "Add lessons, ideas from your graph, notes or slides, or type a concept."),
		step(pick('[data-testid="video-options"]'), "Voice and script", "Pick a voice, or add your own in <b>Settings → Voice</b>. You can check the script before it renders.", "top"),
	],
	watch: () => [
		step(pick('nav[aria-label="Video"]'), "Chapters and more", "Jump to a chapter, download the video, or make a short or a practice set from it.", "right"),
		step(pick('[data-testid="video-takeaways"]'), "Takeaways", "What to remember. Try to recall them before you watch again.", "top"),
	],
};

const tourSteps = (id: TourId): DriveStep[] => TOURS[id]().filter((s): s is DriveStep => s !== null);

const save = (body: { tour: TourId } | { off: true }) => void fetch("/api/onboarding", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});

const quietButton = (label: string, onClick: () => void) => {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "jlt-tour-skip";
	b.textContent = label;
	b.addEventListener("click", onClick);
	return b;
};

let running: Driver | null = null;

// driver.js is loaded on demand: most visits show no tour.
async function startTour(id: TourId): Promise<Driver | null> {
	const { driver } = await import("driver.js");
	const steps = tourSteps(id);
	if (running || steps.length === 0) return null;
	const tour = driver({
		steps,
		showProgress: steps.length > 1,
		progressText: "{{current}}/{{total}}",
		showButtons: ["next", "previous"],
		nextBtnText: "Next",
		prevBtnText: "Back",
		doneBtnText: "Done",
		allowClose: true,
		allowKeyboardControl: true,
		overlayColor: "rgb(0, 0, 0)",
		overlayOpacity: 0.45,
		stagePadding: 6,
		stageRadius: 6,
		popoverClass: "jlt-tour",
		onPopoverRender: (popover) => {
			const skips = document.createElement("span");
			skips.className = "jlt-tour-skips";
			if (!tour.isLastStep()) {
				skips.append(quietButton("Skip", () => tour.destroy()));
				if (tour.isFirstStep()) skips.append(quietButton("Skip all", () => { save({ off: true }); tour.destroy(); }));
			}
			popover.footer.prepend(skips);
		},
		onDestroyed: () => { running = null; save({ tour: id }); },
	});
	running = tour;
	tour.drive();
	return tour;
}

const CHECK_MS = 500;

/** Shows the page's tour the first time it is opened, once `ready`, its targets are there and no dialog is open. */
export function Tour({ id, ready = true }: { id: TourId; ready?: boolean }) {
	useEffect(() => {
		if (!ready) return;
		let gone = false;
		let timer: number | undefined;
		let mine: Driver | null = null;
		const start = () => { void startTour(id).then((t) => { if (gone) t?.destroy(); else mine = t ?? mine; }); };
		const whenClear = () => {
			timer = window.setTimeout(() => {
				if (document.querySelector('[role="dialog"]') || running || tourSteps(id).length === 0) whenClear();
				else start();
			}, CHECK_MS);
		};
		const replay = new URLSearchParams(window.location.search).has(TOUR_QUERY);
		if (replay) {
			window.history.replaceState(null, "", window.location.pathname);
			whenClear();
		} else {
			fetch("/api/onboarding", { cache: "no-store" })
				.then((r) => (r.ok ? r.json() as Promise<ToursSeen> : Promise.reject(new Error(String(r.status)))))
				.then((d) => { if (!gone && !d.off && !d.seen.includes(id)) whenClear(); })
				.catch(() => {});
		}
		const onAsked = (e: Event) => {
			if (tourSteps(id).length === 0) return;
			e.preventDefault();
			window.clearTimeout(timer);
			whenClear();
		};
		window.addEventListener(SHOW_TOUR, onAsked);
		return () => {
			gone = true;
			window.clearTimeout(timer);
			window.removeEventListener(SHOW_TOUR, onAsked);
			mine?.destroy();
		};
	}, [id, ready]);
	return null;
}
