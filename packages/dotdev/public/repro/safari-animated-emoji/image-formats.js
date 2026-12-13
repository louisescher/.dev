const GIF_DISPOSALS = { 2: "background", 3: "previous" };
const GIF_INTERLACE_PASSES = [
	[0, 8],
	[4, 8],
	[2, 4],
	[1, 2],
];

const ascii = (bytes, start, end) => {
	return String.fromCharCode(...bytes.subarray(start, end));
};

export const imageType = (bytes) => {
	if (ascii(bytes, 0, 3) === "GIF") return "image/gif";

	if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
		return "image/webp";
	}

	return undefined;
};

export const parseWebp = (bytes) => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const frames = [];
	let width = 0;
	let height = 0;
	let offset = 12;

	const uint24 = (at) => {
		return bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
	};

	while (offset + 8 <= bytes.length) {
		const fourcc = ascii(bytes, offset, offset + 4);
		const size = view.getUint32(offset + 4, true);
		const payload = offset + 8;

		if (fourcc === "VP8X") {
			width = uint24(payload + 4) + 1;
			height = uint24(payload + 7) + 1;
		}

		if (fourcc === "ANMF") {
			const flags = bytes[payload + 15];

			frames.push({
				x: uint24(payload) * 2,
				y: uint24(payload + 3) * 2,
				width: uint24(payload + 6) + 1,
				height: uint24(payload + 9) + 1,
				delayMs: uint24(payload + 12),
				dispose: flags & 1 ? "background" : "none",
				blend: flags & 2 ? "none" : "alpha",
			});
		}

		offset = payload + size + (size % 2);
	}

	return { width, height, frames };
};

export const parseGif = (bytes) => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const width = view.getUint16(6, true);
	const height = view.getUint16(8, true);
	const frames = [];
	let offset = 13;
	let globalPalette;
	let control = { dispose: "none", delayMs: 0, transparent: -1 };

	const readPalette = (flags) => {
		const length = 3 * (2 << (flags & 7));
		const palette = bytes.subarray(offset, offset + length);

		offset += length;

		return palette;
	};

	const readSubBlocks = () => {
		const chunks = [];
		let total = 0;

		while (bytes[offset] !== 0) {
			const size = bytes[offset];

			chunks.push(bytes.subarray(offset + 1, offset + 1 + size));
			total += size;
			offset += size + 1;
		}

		offset += 1;

		const data = new Uint8Array(total);
		let position = 0;

		for (const chunk of chunks) {
			data.set(chunk, position);
			position += chunk.length;
		}

		return data;
	};

	if (bytes[10] & 0x80) globalPalette = readPalette(bytes[10]);

	while (offset < bytes.length) {
		const marker = bytes[offset++];

		if (marker === 0x21) {
			const label = bytes[offset++];

			if (label === 0xf9) {
				const flags = bytes[offset + 1];

				control = {
					dispose: GIF_DISPOSALS[(flags >> 2) & 7] ?? "none",
					delayMs: view.getUint16(offset + 2, true) * 10,
					transparent: flags & 1 ? bytes[offset + 4] : -1,
				};
			}

			readSubBlocks();

			continue;
		}

		if (marker !== 0x2c) break;

		const flags = bytes[offset + 8];

		const frame = {
			x: view.getUint16(offset, true),
			y: view.getUint16(offset + 2, true),
			width: view.getUint16(offset + 4, true),
			height: view.getUint16(offset + 6, true),
			interlaced: (flags & 0x40) !== 0,
			blend: "alpha",
			...control,
		};

		offset += 9;
		frame.palette = flags & 0x80 ? readPalette(flags) : globalPalette;
		frame.minCodeSize = bytes[offset++];
		frame.data = readSubBlocks();
		frames.push(frame);
		control = { dispose: "none", delayMs: 0, transparent: -1 };
	}

	return { width, height, frames };
};

const decodeLzw = (minCodeSize, data, pixelCount) => {
	const output = new Uint8Array(pixelCount);
	const prefix = new Int16Array(4096);
	const suffix = new Uint8Array(4096);
	const first = new Uint8Array(4096);
	const stack = new Uint8Array(4097);
	const clear = 1 << minCodeSize;
	const end = clear + 1;
	let size = minCodeSize + 1;
	let available = clear + 2;
	let previous = -1;
	let bits = 0;
	let datum = 0;
	let position = 0;
	let written = 0;

	for (let code = 0; code < clear; code++) {
		prefix[code] = -1;
		suffix[code] = code;
		first[code] = code;
	}

	while (written < pixelCount) {
		while (bits < size) {
			if (position >= data.length) return output;

			datum |= data[position++] << bits;
			bits += 8;
		}

		const code = datum & ((1 << size) - 1);

		datum >>>= size;
		bits -= size;

		if (code === clear) {
			size = minCodeSize + 1;
			available = clear + 2;
			previous = -1;

			continue;
		}

		if (code === end) break;

		if (previous === -1) {
			output[written++] = suffix[code];
			previous = code;

			continue;
		}

		let current = code;
		let top = 0;

		if (code >= available) {
			stack[top++] = first[previous];
			current = previous;
		}

		while (current >= clear) {
			stack[top++] = suffix[current];
			current = prefix[current];
		}

		stack[top++] = suffix[current];

		while (top > 0 && written < pixelCount) output[written++] = stack[--top];

		if (available < 4096) {
			prefix[available] = previous;
			suffix[available] = suffix[current];
			first[available] = first[previous];
			available++;

			if (available === 1 << size && size < 12) size++;
		}

		previous = code;
	}

	return output;
};

const frameRows = (frame) => {
	if (!frame.interlaced) {
		return Array.from({ length: frame.height }, (_, row) => row);
	}

	const rows = [];

	for (const [start, step] of GIF_INTERLACE_PASSES) {
		for (let row = start; row < frame.height; row += step) rows.push(row);
	}

	return rows;
};

const clearRgba = (pixels, width, height, rect) => {
	const right = Math.min(width, rect.x + rect.width);
	const bottom = Math.min(height, rect.y + rect.height);

	for (let y = rect.y; y < bottom; y++) {
		pixels.fill(0, (y * width + rect.x) * 4, (y * width + right) * 4);
	}
};

const drawGifFrame = (pixels, width, height, frame) => {
	const indices = decodeLzw(
		frame.minCodeSize,
		frame.data,
		frame.width * frame.height,
	);

	const rows = frameRows(frame);

	for (let row = 0; row < frame.height; row++) {
		const y = frame.y + rows[row];

		if (y >= height) continue;

		for (let column = 0; column < frame.width; column++) {
			const x = frame.x + column;
			const index = indices[row * frame.width + column];

			if (x >= width || index === frame.transparent) continue;

			const target = (y * width + x) * 4;

			pixels[target] = frame.palette[index * 3];
			pixels[target + 1] = frame.palette[index * 3 + 1];
			pixels[target + 2] = frame.palette[index * 3 + 2];
			pixels[target + 3] = 255;
		}
	}
};

export const composeGif = (gif) => {
	const { width, height } = gif;
	const pixels = new Uint8ClampedArray(width * height * 4);
	const composed = [];
	let previous;

	for (const frame of gif.frames) {
		if (previous?.dispose === "background") {
			clearRgba(pixels, width, height, previous);
		}

		if (previous?.dispose === "previous") pixels.set(previous.snapshot);

		const snapshot = frame.dispose === "previous" ? pixels.slice() : undefined;

		drawGifFrame(pixels, width, height, frame);
		composed.push(pixels.slice());
		previous = { ...frame, snapshot };
	}

	return composed;
};

export const allowedMasks = (image) => {
	const { width, height } = image;
	const mask = new Uint8Array(width * height);
	const masks = [];
	let previous;

	const fill = (rect, value) => {
		const right = Math.min(width, rect.x + rect.width);
		const bottom = Math.min(height, rect.y + rect.height);

		for (let y = rect.y; y < bottom; y++) {
			mask.fill(value, y * width + rect.x, y * width + right);
		}
	};

	for (const frame of image.frames) {
		if (previous?.dispose === "background") fill(previous, 0);
		if (previous?.dispose === "previous") mask.set(previous.snapshot);

		const snapshot = frame.dispose === "previous" ? mask.slice() : undefined;

		fill(frame, 1);
		masks.push(mask.slice());
		previous = { ...frame, snapshot };
	}

	return masks;
};
