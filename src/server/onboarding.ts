import * as fs from "node:fs";
import * as path from "node:path";
import { ONBOARDING_FILE } from "../../config.ts";
import { isTourId, type TourId, type ToursSeen } from "../core/tours.ts";
import { writeFileAtomicSync } from "../store/atomic-write.ts";

// Kept with the data, not the browser, so each tour shows once across browser and desktop app.
// `tourSeenAt` is the home tour's, from when it was the only one.
type Onboarding = { tourSeenAt?: string; tours?: Partial<Record<TourId, string>>; toursOffAt?: string };

function read(): Onboarding {
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(ONBOARDING_FILE, "utf8"));
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Onboarding : {};
	} catch {
		return {};
	}
}

function write(next: Onboarding): ToursSeen {
	fs.mkdirSync(path.dirname(ONBOARDING_FILE), { recursive: true });
	writeFileAtomicSync(ONBOARDING_FILE, `${JSON.stringify(next, null, "\t")}\n`);
	return toursSeen();
}

export function toursSeen(): ToursSeen {
	const r = read();
	const seen = new Set(Object.keys(r.tours ?? {}).filter(isTourId));
	if (typeof r.tourSeenAt === "string") seen.add("home");
	return { seen: [...seen], off: typeof r.toursOffAt === "string" };
}

export function markTourSeen(id: TourId): ToursSeen {
	const r = read();
	return write({ ...r, tours: { ...r.tours, [id]: new Date().toISOString() } });
}

export const turnToursOff = (): ToursSeen => write({ ...read(), toursOffAt: new Date().toISOString() });
