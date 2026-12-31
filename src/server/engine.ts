import { piEngineForSpec, type PiEngine } from "../agent/models.ts";
import { resolveModel } from "../core/settings-resolution.ts";
import { NO_MODEL_MESSAGE } from "../core/settings.ts";
import { stores } from "./stores.ts";

export const NO_IMAGES_MESSAGE = "Your model can't read images. Choose another in Settings → Models.";

/** The app's model, for work that runs in the background. Settings are read on every call. */
export function appEngine(): PiEngine {
	const model = resolveModel(stores.settingsStore.readSettings());
	if (!model) throw new Error(NO_MODEL_MESSAGE);
	return piEngineForSpec(model, true);
}

export const readsImages = (engine: PiEngine): boolean => engine.model.input.includes("image");
