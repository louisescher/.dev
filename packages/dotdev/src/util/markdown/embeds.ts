type MarkdownNode = {
	type: string;
	url?: string;
	children?: MarkdownNode[];
};

type VisitorContext = {
	sourceFormat: string;
	textContent(node: MarkdownNode): string;
	replaceNode(node: MarkdownNode, content: MarkdownNode | object): void;
};

type Embed = {
	component: string;
	match: (url: string) => string | undefined;
};

const BLUESKY_POST_PATTERN =
	/^https:\/\/bsky\.app\/profile\/[^/]+\/post\/[^/]+$/;

const YOUTUBE_PATTERN =
	/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/;

const EMBEDS: Embed[] = [
	{
		component: "BlueskyEmbed",
		match: (url) => (BLUESKY_POST_PATTERN.test(url) ? url : undefined),
	},
	{
		component: "YouTube",
		match: (url) => url.match(YOUTUBE_PATTERN)?.[1],
	},
];

const findEmbed = (url: string) => {
	for (const { component, match } of EMBEDS) {
		const id = match(url);

		if (id) return { component, id };
	}

	return undefined;
};

export const embeds = {
	name: "embeds",
	paragraph(node: MarkdownNode, ctx: VisitorContext) {
		const [link] = node.children ?? [];

		if (ctx.sourceFormat !== "mdx" || node.children?.length !== 1) return;

		if (link.type !== "link" || !link.url) return;

		if (ctx.textContent(link) !== link.url) return;

		const embed = findEmbed(link.url);

		if (!embed) return;

		ctx.replaceNode(node, {
			type: "mdxJsxFlowElement",
			name: embed.component,
			attributes: [
				{
					type: "mdxJsxAttribute",
					name: "id",
					value: embed.id,
				},
			],
			children: [],
		});
	},
};
