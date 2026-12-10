export type PieceId = "tex" | "uv" | "python" | "video-env" | "anim-env" | "kokoro" | "ffmpeg" | "whisper-env" | "whisper-model" | "zonos-env" | "zonos-model" | "voice-engine";

export type PieceStatus = {
	id: PieceId;
	label: string;
	state: "missing" | "waiting" | "installing" | "ready" | "failed" | "skipped";
	doneBytes: number;
	totalBytes: number;
	error?: string;
	/** Why it failed, in the words the UI shows under `Setup failed · Retry`. */
	reason?: string;
	/** The user's own copy stands in for this piece: never installed, never counted. */
	own?: true;
};

export type Feature = "practice" | "videos" | "dictation" | "voice";

export type RuntimePlatform = "mac-arm64" | "linux-x64" | "win-x64";

/** Where each feature's tools can be installed. Add a platform only once the feature works there. */
export const FEATURE_PLATFORMS: Record<Feature, readonly RuntimePlatform[]> = {
	practice: ["mac-arm64", "win-x64", "linux-x64"],
	videos: ["mac-arm64", "win-x64", "linux-x64"],
	dictation: ["mac-arm64", "win-x64", "linux-x64"],
	voice: ["mac-arm64", "win-x64", "linux-x64"],
};

const PLATFORM_NAMES: Record<RuntimePlatform, string> = {
	"mac-arm64": "a Mac with Apple silicon",
	"win-x64": "a Windows PC (x64)",
	"linux-x64": "a Linux PC (x64)",
};

/** `what` is plural: "Videos need a Mac with Apple silicon." */
export function platformNeeds(what: string, feature: Feature): string {
	const names = (Object.keys(PLATFORM_NAMES) as RuntimePlatform[]).filter((p) => FEATURE_PLATFORMS[feature].includes(p)).map((p) => PLATFORM_NAMES[p]);
	return `${what} need ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]}.`;
}

export type FeatureStage = "ready" | "setting-up" | "needs-choice" | "failed" | "unavailable";

export type RuntimeStatus = {
	/** Setup runs on this computer, for at least one feature. */
	supported: boolean;
	/** Which features this computer can have at all. */
	supports: Record<Feature, boolean>;
	/** Setup never runs here (CI): the UI shows nothing. */
	skipped: boolean;
	/** False until every wanted piece's state is known; the UI shows nothing before then. */
	checked: boolean;
	/** Every piece; those no wanted feature needs stay `missing`. */
	pieces: PieceStatus[];
	/** Over the wanted features' pieces only. */
	doneBytes: number;
	totalBytes: number;
	wanted: Record<Feature, boolean>;
	ready: Record<Feature, boolean>;
	percent: Record<Feature, number>;
	/** Why a wanted feature can't be used: its first failed piece's reason (Videos: TeX's too),
	 *  or `Your {item} no longer works: …` for an own copy that failed its check. */
	failure: Record<Feature, string | null>;
	/** What the UI shows for each feature (it renders from this, `percent` and `failure` only):
	 *  unavailable (unsupported or skipped), failed, ready, setting-up (something it lacks is
	 *  being installed), or needs-choice (it lacks something nothing will download yet). */
	stage: Record<Feature, FeatureStage>;
	/** Bytes of each feature's pieces that aren't ready yet (own copies never count): what it still has to download. */
	needBytes: Record<Feature, number>;
};
