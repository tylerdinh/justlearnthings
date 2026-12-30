import { crc32, deflateRawSync } from "node:zlib";

// Small in-memory archives. Callers validate their own paths and size limits.
export function zip(files: [name: string, data: Uint8Array][]): Buffer {
	const body: Buffer[] = [], directory: Buffer[] = [];
	let offset = 0;
	for (const [name, data] of files) {
		const packed = deflateRawSync(data), label = Buffer.from(name);
		// version 20, UTF-8 flag for non-ASCII paths, deflate, 1980-01-01
		const common = Buffer.alloc(26);
		common.writeUInt16LE(20, 0);
		if (label.length !== name.length) common.writeUInt16LE(0x800, 2);
		common.writeUInt16LE(8, 4);
		common.writeUInt16LE(0x21, 8);
		common.writeUInt32LE(crc32(data), 10);
		common.writeUInt32LE(packed.length, 14);
		common.writeUInt32LE(data.length, 18);
		common.writeUInt16LE(label.length, 22);
		body.push(Buffer.from([0x50, 0x4b, 3, 4]), common, label, packed);
		const tail = Buffer.alloc(14);
		tail.writeUInt32LE(offset, 10);
		directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, label);
		offset += 30 + label.length + packed.length;
	}
	const index = Buffer.concat(directory), end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(index.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...body, index, end]);
}
