// Custom scenes: writer-made HTML/JS for a picture the actions can't express. It runs in a
// sandboxed frame (scripts only, an opaque origin: no access to the app, cookies or the network)
// and follows the narration through `lesson.on((line, cue) => ...)`. The sandbox, this CSP and the
// app's `frame-src 'self'` header (next.config.ts, so it can't navigate away) are the protection;
// the validator's URL check only steers the writer, since a script can build a URL it can't see.
// Ported from the math tutor (math-tutor-plugin web/src/lesson/custom.ts).
import type { WtCustom as Custom } from "@/src/core";

/** Script placed before the scene's HTML: the `lesson` API and a strict CSP. */
export const BOOTSTRAP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent;color:CanvasText;font:15px/1.4 system-ui,sans-serif}</style>
<script>
(function(){
	var handlers=[], state={line:0,cue:null,playing:false};
	window.lesson={
		on:function(fn){handlers.push(fn);try{fn(state.line,state.cue)}catch(e){console.error(e)}},
		get playing(){return state.playing},
		get dark(){return document.documentElement.dataset.theme==='dark'}
	};
	addEventListener('message',function(e){
		var d=e.data||{};
		if(d.type==='lesson-theme'){document.documentElement.dataset.theme=d.theme;document.documentElement.style.colorScheme=d.theme;return}
		if(d.type==='lesson-play'){state.playing=!!d.playing;return}
		if(d.type!=='lesson-cue')return;
		state.line=d.line;state.cue=d.cue;
		handlers.forEach(function(fn){try{fn(d.line,d.cue)}catch(err){console.error(err)}});
	});
})();
</script>`;

export function sceneDocument(html: string): string {
	return `<!doctype html><html><head><meta charset="utf-8">${BOOTSTRAP}</head><body>${html}</body></html>`;
}

export class CustomScene {
	private frame: HTMLIFrameElement;
	private wrap: HTMLDivElement;
	private last: { line: number; cue: string | null } = { line: 0, cue: null };
	private playing = false;

	constructor(host: HTMLElement, action: Custom) {
		this.wrap = document.createElement("div");
		this.wrap.className = "custom-scene";
		const fallback = document.createElement("p");
		fallback.className = "custom-fallback";
		fallback.textContent = "Loading the scene…";
		this.frame = document.createElement("iframe");
		this.frame.setAttribute("sandbox", "allow-scripts");
		this.frame.setAttribute("title", "Walkthrough scene");
		this.frame.style.height = `${action.height ?? 360}px`;
		this.frame.srcdoc = sceneDocument(action.html);
		this.frame.addEventListener("load", () => {
			fallback.remove();
			// The app is always dark.
			this.post({ type: "lesson-theme", theme: "dark" });
			this.post({ type: "lesson-play", playing: this.playing });
			this.post({ type: "lesson-cue", ...this.last });
		});
		this.wrap.append(fallback, this.frame);
		host.append(this.wrap);
	}

	private post(message: object): void {
		this.frame.contentWindow?.postMessage(message, "*");
	}

	cue(line: number, cue: string | null): void {
		this.last = { line, cue };
		this.post({ type: "lesson-cue", line, cue });
	}

	setRunning(playing: boolean): void {
		this.playing = playing;
		this.post({ type: "lesson-play", playing });
	}

	remove(): void {
		this.wrap.remove();
	}
}
