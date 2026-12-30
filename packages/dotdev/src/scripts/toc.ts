const tocLinks = document.querySelectorAll<HTMLAnchorElement>(".toc-li a");
const headings = document.querySelectorAll<HTMLElement>(
	"#_top, article h1, article h2, article h3, article h4",
);
const tocMap = new Map<Element, HTMLElement>();
const tocCard = document.querySelector<HTMLElement>(".toc-card");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let currentLink: HTMLElement | undefined;

// Map TOC links to their corresponding headings
for (const link of tocLinks) {
	const id = link.href.split("#")[1];
	const heading = document.getElementById(id);
	if (heading) tocMap.set(heading, link as HTMLElement);
}

function checkVisibility(el: HTMLElement) {
	const rect = el.getBoundingClientRect();
	const viewHeight = Math.max(
		document.documentElement.clientHeight,
		window.innerHeight,
	);
	return !(rect.bottom < 0 || rect.top - viewHeight >= 0);
}

function centerInToc(link: HTMLElement) {
	if (!tocCard) return;

	const cardRect = tocCard.getBoundingClientRect();
	const linkRect = link.getBoundingClientRect();
	const linkTop = linkRect.top - cardRect.top + tocCard.scrollTop;

	tocCard.scrollTo({
		top: linkTop - (tocCard.clientHeight - linkRect.height) / 2,
		behavior: reducedMotion.matches ? "auto" : "smooth",
	});
}

const observer = new IntersectionObserver(
	() => {
		let visible: HTMLElement | null = null;

		for (const heading of headings) {
			// check if this specific heading is visible on the screen
			const isVisible = checkVisibility(heading);

			const link = tocMap.get(heading);

			if (!isVisible) {
				continue;
			}

			if (link) link.classList.add("active");

			if (link && link !== currentLink) {
				currentLink = link;
				centerInToc(link);
			}

			if (!visible) {
				visible = heading;
			}

			break;
		}

		if (visible) {
			for (const key of tocMap.keys()) {
				if (key !== visible) {
					const link = tocMap.get(key);
					if (link) link.classList.remove("active");
				}
			}
		}
	},
	{ threshold: 0, root: null, rootMargin: "0px" },
);

// Observe all headings
for (const heading of headings) {
	observer.observe(heading);
}
