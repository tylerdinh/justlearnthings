export { CLAUDE_CODE_PROVIDER } from "../../core/contracts/claude-code.ts";

export const CLAUDE_CODE_API = "claude-code-cli";

/** Each names what to type and where, for the server's system. */
export const ClaudeCodeError = {
	cliNotFound: (install: string, terminal: string): string => `Claude Code wasn't found. Install it by running ${install} in ${terminal}, then try again.`,
	notSignedIn: (command: string, terminal: string): string => `Claude Code isn't signed in. Run ${command} in ${terminal}, sign in, then try again.`,
};
