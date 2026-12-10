export const CLAUDE_CODE_PROVIDER = "claude-code";

/** Installation/version only. Never an authentication, quota, or billing verdict. */
export interface ClaudeCodeStatus {
	state: "not-found" | "meets-minimum" | "update-required" | "version-unchecked";
	version: string | null;
	minimumVersion: string;
	/** The server's system, where Claude Code must be: the setup commands differ. */
	platform: ClaudeCodePlatform;
}

export type ClaudeCodePlatform = "windows" | "posix";

/** What to type when Claude Code is missing: the official installer's commands (code.claude.com/docs/en/setup).
 *  It installs to ~/.local/bin, which on Windows isn't always on PATH, so signing in there names the file. */
export const CLAUDE_CODE_SETUP: Record<ClaudeCodePlatform, { terminal: string; install: string; signIn: string }> = {
	windows: { terminal: "PowerShell", install: "irm https://claude.ai/install.ps1 | iex", signIn: '& "$HOME\\.local\\bin\\claude.exe"' },
	posix: { terminal: "a terminal", install: "curl -fsSL https://claude.ai/install.sh | bash", signIn: "claude" },
};

// --permission-prompts none was added in 2.1.259. Not an official stability guarantee, so admission fails closed.
export const CLAUDE_CODE_MINIMUM_VERSION = "2.1.259";
