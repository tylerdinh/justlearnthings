// The document a lesson demo runs as. The demo's HTML is untrusted model output (a prompt
// injection in a lesson source can steer it), so the app wraps it the same way for the chat
// frame (components/artifacts/demo-card.tsx) and for the builder's headless test
// (src/agent/subagents/headless.ts): a demo that passes the test runs under the same policy.
//
// The frame's sandbox (allow-scripts, opaque origin) keeps the demo away from the app, and the
// app's `frame-src 'self'` header stops it navigating away. What follows keeps it off the
// network:
// - a CSP that lets scripts, styles, fonts and images come only from the CDNs below and blocks
//   fetch, XHR, WebSocket and beacons;
// - the WebRTC constructors removed, since CSP doesn't govern WebRTC;
// - nested frames removed as they're inserted, since a fresh frame would have the constructors.
//   The removal runs a moment later, but the sandbox already keeps the demo out of a frame it
//   makes: both are opaque origins, so reading the frame's window throws even in that moment.
// The desktop app also turns WebRTC's direct UDP and DNS prefetch off (electron/main.cjs). In a
// plain browser, `<link rel=dns-prefetch>` and `preconnect` can still leak data in the names
// they look up: no page-level control stops them.

/** CDNs a demo may load scripts, styles, fonts and images from. */
export const DEMO_CDN_HOSTS = [
	"https://cdn.jsdelivr.net",
	"https://cdnjs.cloudflare.com",
	"https://esm.sh",
	"https://unpkg.com",
] as const;

const cdn = DEMO_CDN_HOSTS.join(" ");

/** The demo's CSP. eval, blob: workers and data:/blob: media open no network channel. */
export const DEMO_CSP = [
	"default-src 'none'",
	`script-src 'unsafe-inline' 'unsafe-eval' ${cdn}`,
	`style-src 'unsafe-inline' ${cdn}`,
	`font-src data: blob: ${cdn}`,
	`img-src data: blob: ${cdn}`,
	"media-src data: blob:",
	"worker-src blob:",
	"connect-src 'none'",
	"form-action 'none'",
	"base-uri 'none'",
].join("; ");

/**
 * Removes the WebRTC constructors before any model-written script runs: CSP doesn't govern ICE
 * (STUN/TURN) traffic, and Chromium doesn't support CSP's `webrtc` directive.
 * Shared with walkthrough custom scenes (components/walkthroughs/player/custom.ts).
 */
export const NO_WEBRTC_SCRIPT = `<script>(function(){
["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","RTCSessionDescription","RTCIceCandidate"].forEach(function(k){
try{Object.defineProperty(window,k,{value:undefined,writable:false,configurable:false})}catch(e){}
});
})();</script>`;

/**
 * Removes nested frames (and object/embed) as they're inserted, before they load: a fresh frame
 * would get its own WebRTC constructors, and CSP's frame-src doesn't stop srcdoc frames. The
 * observer runs after the inserting script's turn; in that turn only the sandbox (see above)
 * keeps the frame's constructors out of reach. Shared with walkthrough custom scenes.
 */
export const NO_NESTED_FRAMES_SCRIPT = `<script>(function(){
var SEL="iframe,frame,object,embed,portal,fencedframe";
function scrub(n){if(n.nodeType!==1)return;if(n.matches&&n.matches(SEL)){n.remove();return}if(n.querySelectorAll){var l=n.querySelectorAll(SEL);for(var i=0;i<l.length;i++)l[i].remove()}}
new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;for(var j=0;j<a.length;j++)scrub(a[j])}}).observe(document,{childList:true,subtree:true});
})();</script>`;

const DEMO_PRELUDE = `<meta http-equiv="Content-Security-Policy" content="${DEMO_CSP}">${NO_WEBRTC_SCRIPT}${NO_NESTED_FRAMES_SCRIPT}`;

// The app injects this bridge into every demo; the model never writes it.
export const DEMO_BRIDGE_SCRIPT = `<script>(function(){
var send=function(m){try{parent.postMessage(m,"*")}catch(e){}};
var post=function(){
var b=document.body;
if(!b){send({type:"demo-resize",height:document.documentElement.scrollHeight});return}
var h=Math.max(b.scrollHeight,b.getBoundingClientRect().height);
var cs=getComputedStyle(b);
h+=(parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0);
send({type:"demo-resize",height:Math.ceil(h)})
};
new ResizeObserver(post).observe(document.documentElement);
window.addEventListener("resize",post);
window.addEventListener("load",post);
window.addEventListener("error",function(e){send({type:"demo-error",message:e.message||String(e)})});
setTimeout(post,50);
setTimeout(post,400);
})();</script>`;

// A leading doctype stays first (anything before it would switch the page to quirks mode).
const LEADING_DOCTYPE = /^\s*<!doctype[^>]*>/i;

/**
 * The demo's HTML wrapped for running. The prelude goes before all of the model's markup, so
 * the HTML parser opens the head with it and no model-written element can come first; the
 * model's own `<html>` and `<head>` tags still apply.
 */
export function buildDemoSrcDoc(html: string): string {
	const doctype = html.match(LEADING_DOCTYPE)?.[0] ?? "";
	const rest = html.slice(doctype.length);
	const body = /<\/body>/i.test(rest)
		? rest.replace(/<\/body>/i, `${DEMO_BRIDGE_SCRIPT}</body>`)
		: `${rest}${DEMO_BRIDGE_SCRIPT}`;
	return `${doctype}${DEMO_PRELUDE}${body}`;
}
