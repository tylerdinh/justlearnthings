import * as fs from "node:fs";
import * as path from "node:path";

// Which libraries a Linux program or library loads, read from its ELF headers: ldd may run the file.

type Needs = { needed: string[]; search: string[] };

function needs(file: string): Needs | null {
	const fd = fs.openSync(file, "r");
	try {
		const read = (at: number, length: number) => {
			const b = Buffer.alloc(length);
			return b.subarray(0, fs.readSync(fd, b, 0, length, at));
		};
		const u64 = (b: Buffer, at: number) => Number(b.readBigUInt64LE(at));
		const head = read(0, 64);
		// Magic, 64-bit, little-endian.
		if (head.length < 64 || head.toString("latin1", 0, 6) !== "\x7fELF\x02\x01") return null;
		const entry = head.readUInt16LE(54);
		const table = read(u64(head, 32), entry * head.readUInt16LE(56));
		const segments: { type: number; offset: number; address: number; size: number }[] = [];
		for (let at = 0; at + 56 <= table.length; at += entry) {
			segments.push({ type: table.readUInt32LE(at), offset: u64(table, at + 8), address: u64(table, at + 16), size: u64(table, at + 32) });
		}
		const dynamic = segments.find((s) => s.type === 2);
		if (!dynamic) return { needed: [], search: [] }; // static
		const tags: { tag: number; value: number }[] = [];
		const list = read(dynamic.offset, dynamic.size);
		for (let at = 0; at + 16 <= list.length && u64(list, at) !== 0; at += 16) tags.push({ tag: u64(list, at), value: u64(list, at + 8) });
		const value = (tag: number) => tags.find((t) => t.tag === tag)?.value ?? 0;
		const strings = value(5);
		const load = segments.find((s) => s.type === 1 && strings >= s.address && strings < s.address + s.size);
		if (!load) return null;
		const text = read(load.offset + strings - load.address, value(10));
		const string = (at: number) => text.toString("utf8", at, text.indexOf(0, at));
		const of = (...wanted: number[]) => tags.filter((t) => wanted.includes(t.tag)).map((t) => string(t.value));
		return { needed: of(1), search: of(15, 29).flatMap((s) => s.split(":")).filter(Boolean) }; // NEEDED; RPATH, RUNPATH
	} finally {
		fs.closeSync(fd);
	}
}

/** Only what a file names itself or finds through its own search folders; the rest comes from the system's folders. */
export function elfLibraries(file: string): string[] {
	let n: Needs | null;
	try { n = needs(file); } catch { return []; }
	if (!n) return [];
	const origin = path.dirname(file);
	const search = n.search.map((s) => s.replace(/\$ORIGIN|\$\{ORIGIN\}/g, origin)).filter((s) => path.isAbsolute(s));
	return n.needed.flatMap((lib) => {
		if (lib.includes("/")) return path.isAbsolute(lib) ? [lib] : [];
		return search.map((dir) => path.join(/* turbopackIgnore: true */ dir, lib)).find((p) => fs.existsSync(p)) ?? [];
	});
}
