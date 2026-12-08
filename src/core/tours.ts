/** One short tour per feature. Each shows by itself once, the first time its page is opened. */
export const TOUR_IDS = ["home", "lesson", "graph", "practice", "results", "videos", "watch"] as const;
export type TourId = (typeof TOUR_IDS)[number];
export const isTourId = (v: unknown): v is TourId => typeof v === "string" && (TOUR_IDS as readonly string[]).includes(v);

/** `off`: "Skip all" was chosen, so none shows by itself. */
export type ToursSeen = { seen: TourId[]; off: boolean };
