const MAX_SIDE = 128;
const GLYPH_PX = 22;

const fitFrameSize = (width, height) => {
	const scale = Math.min(1, MAX_SIDE / Math.max(width, height));

	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
};

const resizeOptions = (width, height) => {
	const size = fitFrameSize(width, height);

	return {
		resizeWidth: size.width,
		resizeHeight: size.height,
		resizeQuality: "high",
	};
};

export const frameSize = (frame) => {
	return {
		width: frame.displayWidth ?? frame.width,
		height: frame.displayHeight ?? frame.height,
	};
};

const decodeNative = async (bytes, type, onFrame) => {
	const decoder = new ImageDecoder({ data: bytes, type });

	try {
		await decoder.tracks.ready;
		await decoder.completed;

		const count = decoder.tracks.selectedTrack?.frameCount ?? 0;

		for (let index = 0; index < count; index++) {
			const { image } = await decoder.decode({ frameIndex: index });

			await onFrame(image);
		}
	} finally {
		decoder.close();
	}
};

const bakeShadow = async (frames) => {
	const first = frames[0];
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	const baked = [];

	canvas.width = first.width;
	canvas.height = first.height;

	const scale = Math.max(first.width, first.height) / GLYPH_PX;

	context.shadowColor = "rgb(0 0 0 / 0.3)";
	context.shadowOffsetY = 0.5 * scale;
	context.shadowBlur = 2 * scale;

	for (const frame of frames) {
		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(frame, 0, 0);
		baked.push(await createImageBitmap(canvas));
	}

	return baked;
};

export const STAGES = [
	{
		id: "native-videoframe",
		title: "ImageDecoder, VideoFrame drawn directly",
		description:
			"Each VideoFrame from ImageDecoder.decode() stays open and is drawn with drawImage(). No ImageBitmap is involved.",
		slackPx: 0,
		run: async ({ bytes, type }) => {
			const frames = [];

			await decodeNative(bytes, type, (image) => frames.push(image));

			return frames;
		},
	},
	{
		id: "native-bitmap",
		title: "createImageBitmap(VideoFrame), frame closed right away",
		description:
			"Each VideoFrame becomes an ImageBitmap at full size, then VideoFrame.close() runs before the next decode() call.",
		slackPx: 0,
		run: async ({ bytes, type }) => {
			const frames = [];

			await decodeNative(bytes, type, async (image) => {
				frames.push(await createImageBitmap(image));
				image.close();
			});

			return frames;
		},
	},
	{
		id: "native-bitmap-late-close",
		title: "createImageBitmap(VideoFrame), frames closed after decoding",
		description:
			"Same as above, but every VideoFrame stays open until all frames are decoded.",
		slackPx: 0,
		run: async ({ bytes, type }) => {
			const frames = [];
			const open = [];

			await decodeNative(bytes, type, async (image) => {
				frames.push(await createImageBitmap(image));
				open.push(image);
			});

			for (const image of open) image.close();

			return frames;
		},
	},
	{
		id: "native-resized",
		title: "createImageBitmap(VideoFrame) with resize, as in the app",
		description:
			"The production path: resizeWidth and resizeHeight fit the frame into 128 px, resizeQuality is high, and the VideoFrame is closed right away.",
		slackPx: 2,
		run: async ({ bytes, type }) => {
			const frames = [];

			await decodeNative(bytes, type, async (image) => {
				const options = resizeOptions(image.displayWidth, image.displayHeight);

				frames.push(await createImageBitmap(image, options));
				image.close();
			});

			return frames;
		},
	},
	{
		id: "native-shadow",
		title: "Resized frames with a canvas drop shadow, as in the app",
		description:
			"The light theme path: each resized ImageBitmap is drawn onto one reused 2D canvas with shadowBlur, and createImageBitmap(canvas) captures it.",
		slackPx: 16,
		run: ({ earlier }) => bakeShadow(earlier["native-resized"]),
	},
	{
		id: "script-imagedata",
		title: "JavaScript GIF decoder, putImageData",
		description:
			"The fallback path without ImageDecoder. Frames are decoded and composited in JavaScript, then written to one canvas per frame with putImageData().",
		script: true,
		slackPx: 0,
		run: ({ image, composed }) => {
			return composed.map((pixels) => {
				const canvas = document.createElement("canvas");

				canvas.width = image.width;
				canvas.height = image.height;

				canvas
					.getContext("2d")
					.putImageData(new ImageData(pixels, image.width), 0, 0);

				return canvas;
			});
		},
	},
	{
		id: "script-resized",
		title: "createImageBitmap(ImageData) with resize, as in the app",
		description:
			"The same composited pixels become ImageBitmaps with the production resize options.",
		script: true,
		slackPx: 2,
		run: ({ image, composed }) => {
			const options = resizeOptions(image.width, image.height);

			return Promise.all(
				composed.map((pixels) => {
					return createImageBitmap(new ImageData(pixels, image.width), options);
				}),
			);
		},
	},
	{
		id: "script-shadow",
		title: "Script frames with a canvas drop shadow, as in the app",
		description: "The light theme bake applied to the script frames.",
		script: true,
		slackPx: 16,
		run: ({ earlier }) => bakeShadow(earlier["script-resized"]),
	},
];
