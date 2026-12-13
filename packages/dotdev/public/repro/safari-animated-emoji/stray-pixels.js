const ALPHA_THRESHOLD = 24;

const summedArea = (mask, width, height) => {
	const stride = width + 1;
	const sums = new Uint32Array(stride * (height + 1));

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			sums[(y + 1) * stride + x + 1] =
				mask[y * width + x] +
				sums[y * stride + x + 1] +
				sums[(y + 1) * stride + x] -
				sums[y * stride + x];
		}
	}

	return sums;
};

const anyAllowed = (sums, width, height, box) => {
	const stride = width + 1;
	const left = Math.max(0, Math.floor(box.left));
	const top = Math.max(0, Math.floor(box.top));
	const right = Math.min(width, Math.ceil(box.right));
	const bottom = Math.min(height, Math.ceil(box.bottom));

	if (right <= left || bottom <= top) return false;

	const total =
		sums[bottom * stride + right] -
		sums[top * stride + right] -
		sums[bottom * stride + left] +
		sums[top * stride + left];

	return total > 0;
};

export const readPixels = (source, width, height) => {
	const canvas = document.createElement("canvas");

	canvas.width = width;
	canvas.height = height;

	const context = canvas.getContext("2d", { willReadFrequently: true });

	context.drawImage(source, 0, 0, width, height);

	return context.getImageData(0, 0, width, height).data;
};

export const countStrayPixels = (pixels, output, mask, image, slackPx) => {
	const sums = summedArea(mask, image.width, image.height);
	const scaleX = image.width / output.width;
	const scaleY = image.height / output.height;
	let stray = 0;

	for (let y = 0; y < output.height; y++) {
		for (let x = 0; x < output.width; x++) {
			if (pixels[(y * output.width + x) * 4 + 3] < ALPHA_THRESHOLD) continue;

			const box = {
				left: (x - slackPx) * scaleX,
				top: (y - slackPx) * scaleY,
				right: (x + 1 + slackPx) * scaleX,
				bottom: (y + 1 + slackPx) * scaleY,
			};

			if (!anyAllowed(sums, image.width, image.height, box)) stray++;
		}
	}

	return stray;
};
