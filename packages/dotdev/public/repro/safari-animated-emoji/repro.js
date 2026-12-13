import {
	allowedMasks,
	composeGif,
	imageType,
	parseGif,
	parseWebp,
} from "./image-formats.js";
import { frameSize, STAGES } from "./stages.js";
import { countStrayPixels, readPixels } from "./stray-pixels.js";

const FILES = ["joel.webp", "joel.gif"];
const GRID_GAP = 8;
const GRID_MAX_WIDTH = 880;
const INSTANT_FRAME_MS = 10;
const DEFAULT_FRAME_MS = 100;

const animations = [];
const report = [];

const element = (tag, properties = {}, children = []) => {
	const node = Object.assign(document.createElement(tag), properties);

	node.append(...children);

	return node;
};

const timelineOf = (delays) => {
	const starts = [];
	let loopMs = 0;

	for (const delay of delays) {
		starts.push(loopMs);
		loopMs += delay;
	}

	return { starts, loopMs };
};

const frameAt = (timeline, now) => {
	const time = now % timeline.loopMs;
	let index = 0;

	while (index + 1 < timeline.starts.length) {
		if (timeline.starts[index + 1] > time) break;

		index++;
	}

	return index;
};

const animate = (now) => {
	for (const animation of animations) {
		const index = frameAt(animation.timeline, now);

		if (index === animation.shown) continue;

		const { canvas, context, frames } = animation;

		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(frames[index], 0, 0);
		animation.shown = index;
	}

	requestAnimationFrame(animate);
};

const animatedCanvas = (frames, delays) => {
	const { width, height } = frameSize(frames[0]);
	const canvas = element("canvas", { width, height });

	animations.push({
		canvas,
		context: canvas.getContext("2d"),
		frames,
		timeline: timelineOf(delays.slice(0, frames.length)),
		shown: -1,
	});

	return canvas;
};

const filmstrip = (frames, strays) => {
	const { width, height } = frameSize(frames[0]);
	const cell = { width: width + GRID_GAP, height: height + GRID_GAP };
	const columns = Math.max(1, Math.floor(GRID_MAX_WIDTH / cell.width));
	const rows = Math.ceil(frames.length / columns);

	const canvas = element("canvas", {
		width: columns * cell.width,
		height: rows * cell.height,
	});

	const context = canvas.getContext("2d");

	context.strokeStyle = "#d00000";
	context.lineWidth = 2;

	frames.forEach((frame, index) => {
		const x = (index % columns) * cell.width + GRID_GAP / 2;
		const y = Math.floor(index / columns) * cell.height + GRID_GAP / 2;

		context.drawImage(frame, x, y);

		if (strays[index] > 0) {
			context.strokeRect(x - 2, y - 2, width + 4, height + 4);
		}
	});

	return canvas;
};

const sizesOf = (frames) => {
	const sizes = new Set(
		frames.map((frame) => {
			const { width, height } = frameSize(frame);

			return `${width}x${height}`;
		}),
	);

	return [...sizes].join(", ");
};

const resultText = (row) => {
	if (row.error) return row.error;

	const counted = `${row.frames} frames (${row.sizes})`;

	if (row.strayFrames === 0) {
		return `${counted}. No pixels outside the frame areas.`;
	}

	return `${counted}. ${row.strayFrames} frames have pixels outside the area the frame may cover, up to ${row.maxStray} pixels in one frame. Those frames have a red outline below.`;
};

const strayCounts = (frames, masks, image, slackPx) => {
	return frames.map((frame, index) => {
		const size = frameSize(frame);
		const mask = masks[index];

		if (!mask) return 0;

		const pixels = readPixels(frame, size.width, size.height);

		return countStrayPixels(pixels, size, mask, image, slackPx);
	});
};

const runStage = async (stage, context, section) => {
	const result = element("p", { className: "result" });

	section.append(
		element("h3", { textContent: stage.title }),
		element("p", { textContent: stage.description }),
		result,
	);

	const row = { file: context.name, stage: stage.title };

	report.push(row);

	if (!stage.script && !context.nativeSupported) {
		row.error = `Skipped: ImageDecoder does not support ${context.type}.`;
		result.textContent = row.error;

		return;
	}

	try {
		const frames = await stage.run(context);
		const strays = strayCounts(
			frames,
			context.masks,
			context.image,
			stage.slackPx,
		);

		context.earlier[stage.id] = frames;
		row.frames = frames.length;
		row.sizes = sizesOf(frames);
		row.strayFrames = strays.filter((count) => count > 0).length;
		row.maxStray = Math.max(0, ...strays);

		section.append(
			element("div", { className: "frames" }, [
				animatedCanvas(frames, context.delays),
				filmstrip(frames, strays),
			]),
		);
	} catch (error) {
		row.error = `Failed: ${error?.name ?? "Error"}: ${error?.message ?? error}`;
	}

	result.textContent = resultText(row);
	result.classList.toggle("problem", !!row.error || row.strayFrames > 0);
};

const describeImage = (image) => {
	const disposals = new Map();

	for (const frame of image.frames) {
		const key = `dispose ${frame.dispose}, blend ${frame.blend}`;

		disposals.set(key, (disposals.get(key) ?? 0) + 1);
	}

	const modes = [...disposals].map(([key, count]) => `${count} x ${key}`);

	return `${image.width}x${image.height}, ${image.frames.length} frames: ${modes.join("; ")}.`;
};

const runFile = async (name, parent) => {
	const response = await fetch(name);
	const bytes = new Uint8Array(await response.arrayBuffer());
	const type = imageType(bytes);
	const image = type === "image/gif" ? parseGif(bytes) : parseWebp(bytes);

	const nativeSupported =
		typeof ImageDecoder !== "undefined" &&
		(await ImageDecoder.isTypeSupported(type));

	const context = {
		name,
		bytes,
		type,
		image,
		nativeSupported,
		masks: allowedMasks(image),
		delays: image.frames.map((frame) => {
			return frame.delayMs <= INSTANT_FRAME_MS
				? DEFAULT_FRAME_MS
				: frame.delayMs;
		}),
		composed: type === "image/gif" ? composeGif(image) : [],
		earlier: {},
	};

	const section = element("section", { className: "file" }, [
		element("h2", { textContent: `${name} (${type})` }),
		element("p", { textContent: describeImage(image) }),
		element("h3", { textContent: "Reference: <img>" }),
		element("p", { textContent: "Safari's own animation of the same file." }),
		element("div", { className: "frames" }, [
			element("img", { src: name, alt: "" }),
		]),
	]);

	parent.append(section);

	for (const stage of STAGES) {
		if (stage.script && type !== "image/gif") continue;

		await runStage(stage, context, section);
	}
};

const environment = async () => {
	const lines = [
		`User agent: ${navigator.userAgent}`,
		`Device pixel ratio: ${devicePixelRatio}`,
		`ImageDecoder: ${typeof ImageDecoder === "undefined" ? "missing" : "present"}`,
	];

	if (typeof ImageDecoder !== "undefined") {
		for (const type of ["image/webp", "image/gif"]) {
			const supported = await ImageDecoder.isTypeSupported(type);

			lines.push(`ImageDecoder.isTypeSupported("${type}"): ${supported}`);
		}
	}

	return lines;
};

const reportText = (lines) => {
	const rows = report.map(
		(row) => `${row.file} | ${row.stage} | ${resultText(row)}`,
	);

	return [...lines, "", ...rows].join("\n");
};

const main = async () => {
	const lines = await environment();
	const results = document.querySelector("#results");
	const copy = document.querySelector("#copy");

	document.querySelector("#environment").textContent = lines.join("\n");
	requestAnimationFrame(animate);

	for (const name of FILES) await runFile(name, results);

	copy.disabled = false;

	copy.addEventListener("click", async () => {
		await navigator.clipboard.writeText(reportText(lines));
		copy.textContent = "Copied";
	});
};

void main();
