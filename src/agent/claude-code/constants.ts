export { CLAUDE_CODE_PROVIDER } from "../../core/contracts/claude-code.ts";

export const CLAUDE_CODE_API = "claude-code-cli";

export enum ClaudeCodeError {
	CliNotFound = "Claude Code wasn't found. Install it, then try again.",
	NotSignedIn = "Claude Code isn't signed in. Run claude in a terminal, sign in, then try again.",
}
