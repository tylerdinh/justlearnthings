// The Electron half of `npm run desktop:dev`. A script, because cmd.exe can't set a variable for
// one command.
import { spawn } from "node:child_process";
import electron from "electron";

const child = spawn(electron, ["."], { stdio: "inherit", env: { ...process.env, LH_DEV_URL: "http://localhost:3000" } });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
