// ZIP32 with stored entries. The storefront has eight small, flat, ASCII filenames.
function crc32(data: Uint8Array) {
	let crc = -1;
	for (const byte of data) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++)
			crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
	}
	return ~crc;
}

export function archive(files: Record<string, string>) {
	const encoder = new TextEncoder();
	const entries: number[] = [],
		directory: number[] = [];
	const word = (n: number) => [n & 255, (n >>> 8) & 255];
	const long = (n: number) => [...word(n), ...word(n >>> 16)];
	const names = Object.keys(files);
	if (names.length !== 8) throw Error("Incomplete storefront");
	for (const name of names) {
		if (!/^[a-z_][a-z0-9_.-]{0,95}$/.test(name))
			throw Error("Invalid file name");
		const filename = encoder.encode(name);
		const bytes = encoder.encode(files[name]);
		if (!bytes.length || bytes.length > 32768) throw Error("Invalid file size");
		const offset = entries.length;
		// Version, flags, method, fixed date (1980-01-01), checksum, sizes and lengths.
		const header = [
			...word(20),
			...word(0),
			...word(0),
			...word(0),
			...word(33),
			...long(crc32(bytes)),
			...long(bytes.length),
			...long(bytes.length),
			...word(filename.length),
			...word(0),
		];
		entries.push(...long(0x04034b50), ...header, ...filename, ...bytes);
		directory.push(
			...long(0x02014b50),
			...word(20),
			...header,
			...word(0),
			...word(0),
			...word(0),
			...long(0),
			...long(offset),
			...filename,
		);
	}
	const end = [
		...long(0x06054b50),
		...word(0),
		...word(0),
		...word(names.length),
		...word(names.length),
		...long(directory.length),
		...long(entries.length),
		...word(0),
	];
	return new Blob([new Uint8Array([...entries, ...directory, ...end])], {
		type: "application/zip",
	});
}
