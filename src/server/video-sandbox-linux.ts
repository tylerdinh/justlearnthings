import * as os from "node:os";
import * as path from "node:path";

// What python/sandbox/linux.py may open besides the tools and the video's folder.

// Landlock only allows, so /usr/local is left out by naming its neighbours. Little of /etc, because
// /etc/environment and other files there can hold keys. /proc without any process's own folder.
const SYSTEM = [
	...["bin", "sbin", "lib", "lib32", "lib64", "libexec", "share"].map((d) => `/usr/${d}`), "/bin", "/sbin", "/lib", "/lib32", "/lib64",
	"/usr/local/share/fonts", "/var/cache/fontconfig", "/var/lib/texmf",
	...["ld.so.cache", "ld.so.conf", "ld.so.conf.d", "fonts", "texmf", "localtime", "timezone", "passwd", "group", "nsswitch.conf", "locale.alias", "mime.types", "papersize", "ssl/openssl.cnf"].map((f) => `/etc/${f}`),
	...["cpuinfo", "meminfo", "stat", "loadavg", "uptime", "version", "filesystems", "sys/vm/overcommit_memory"].map((f) => `/proc/${f}`),
	"/sys/devices/system/cpu", "/sys/devices/system/node",
];

export const linuxFonts = (): string[] => [".fonts", path.join(".local", "share", "fonts")].map((d) => path.join(/* turbopackIgnore: true */ os.homedir(), d));

export function linuxConfig(o: { write: string; readable: string[]; listable: string[] }): string {
	return JSON.stringify({ read: [...SYSTEM, ...o.readable], list: o.listable, write: [o.write] });
}
