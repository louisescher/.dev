type MarkdownNode = {
	type: string;
	value?: string;
	url?: string;
	children?: MarkdownNode[];
	data?: object;
};

type VisitorContext = {
	parent(node: MarkdownNode): MarkdownNode | undefined;
	replaceNode(node: MarkdownNode, content: MarkdownNode[]): void;
};

type Profile = {
	did: string;
	handle: string;
	avatar?: string;
};

const PROFILE_ENDPOINT =
	"https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile";

const HANDLE_PATTERN =
	/(?<![\w@./])@((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9])/gi;

const LINK_TYPES = new Set(["link", "linkReference"]);

const MAX_ATTEMPTS = 3;

const profiles = new Map<string, Promise<Profile | undefined>>();

const fetchProfile = async (
	handle: string,
	attempt = 1,
): Promise<Profile | undefined> => {
	const url = `${PROFILE_ENDPOINT}?actor=${encodeURIComponent(handle)}`;

	try {
		const response = await fetch(url);

		if (!response.ok) {
			console.warn(
				`[mentions] Could not resolve @${handle}: HTTP ${response.status}`,
			);

			return undefined;
		}

		return (await response.json()) as Profile;
	} catch (error) {
		if (attempt < MAX_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, attempt * 500));

			return fetchProfile(handle, attempt + 1);
		}

		console.warn(`[mentions] Could not resolve @${handle}: ${error}`);

		return undefined;
	}
};

const resolveProfile = (handle: string) => {
	const key = handle.toLowerCase();

	if (!profiles.has(key)) profiles.set(key, fetchProfile(key));

	return profiles.get(key) as Promise<Profile | undefined>;
};

const isInsideLink = (node: MarkdownNode, ctx: VisitorContext) => {
	for (let parent = ctx.parent(node); parent; parent = ctx.parent(parent)) {
		if (LINK_TYPES.has(parent.type)) return true;
	}

	return false;
};

const avatarNode = (avatar: string): MarkdownNode => {
	return {
		type: "mentionAvatar",
		data: {
			hName: "img",
			hProperties: {
				className: ["mention-avatar"],
				src: avatar.replace("/img/avatar/", "/img/avatar_thumbnail/"),
				alt: "",
				width: 20,
				height: 20,
				loading: "lazy",
				decoding: "async",
			},
		},
	};
};

const mentionNode = (profile: Profile, typed: string): MarkdownNode => {
	const handle = profile.handle === "handle.invalid" ? typed : profile.handle;

	return {
		type: "link",
		url: `https://bsky.app/profile/${handle}`,
		data: {
			hProperties: {
				className: ["mention"],
			},
		},
		children: [
			...(profile.avatar ? [avatarNode(profile.avatar)] : []),
			{ type: "text", value: `@${handle}` },
		],
	};
};

export const mentions = {
	name: "atproto-mentions",
	async text(node: MarkdownNode, ctx: VisitorContext) {
		const text = node.value ?? "";
		const matches = [...text.matchAll(HANDLE_PATTERN)];

		if (matches.length === 0 || isInsideLink(node, ctx)) return;

		const resolved = await Promise.all(
			matches.map((match) => resolveProfile(match[1])),
		);

		const parts: MarkdownNode[] = [];

		let cursor = 0;

		matches.forEach((match, index) => {
			const profile = resolved[index];
			const start = match.index ?? 0;

			if (!profile) return;

			if (start > cursor) {
				parts.push({ type: "text", value: text.slice(cursor, start) });
			}

			parts.push(mentionNode(profile, match[1]));
			cursor = start + match[0].length;
		});

		if (parts.length === 0) return;

		if (cursor < text.length) {
			parts.push({ type: "text", value: text.slice(cursor) });
		}

		ctx.replaceNode(node, parts);
	},
};
