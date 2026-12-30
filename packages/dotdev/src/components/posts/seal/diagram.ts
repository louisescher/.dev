const setupSteps = (diagram: HTMLElement) => {
	const back = diagram.querySelector<HTMLButtonElement>("[data-back]");
	const next = diagram.querySelector<HTMLButtonElement>("[data-next]");
	const counter = diagram.querySelector<HTMLElement>("[data-counter]");

	if (!back || !next || !counter) return;

	const lastStep = diagram.querySelectorAll("[data-caption]").length;

	const show = (step: number) => {
		diagram.dataset.view = String(step);
		counter.textContent = `Step ${step} of ${lastStep}`;
		back.disabled = step === 1;
		next.textContent = step === lastStep ? "Start over" : "Next";
	};

	back.addEventListener("click", () => show(Number(diagram.dataset.view) - 1));

	next.addEventListener("click", () => {
		const step = Number(diagram.dataset.view);

		show(step === lastStep ? 1 : step + 1);
	});
};

const setupChoices = (diagram: HTMLElement) => {
	const choices = diagram.querySelectorAll<HTMLButtonElement>("[data-choose]");

	for (const choice of choices) {
		choice.addEventListener("click", () => {
			diagram.dataset.view = choice.dataset.choose;

			for (const other of choices) {
				other.setAttribute("aria-pressed", String(other === choice));
			}
		});
	}
};

const setupToggle = (diagram: HTMLElement) => {
	const toggle = diagram.querySelector<HTMLButtonElement>("[data-toggle]");

	if (!toggle) return;

	const offText = toggle.textContent;

	toggle.addEventListener("click", () => {
		const on = diagram.dataset.view === "1";

		diagram.dataset.view = on ? "2" : "1";
		toggle.setAttribute("aria-pressed", String(on));
		toggle.textContent = on ? (toggle.dataset.toggle ?? "") : offText;
	});
};

for (const diagram of document.querySelectorAll<HTMLElement>(".seal-diagram")) {
	setupSteps(diagram);
	setupChoices(diagram);
	setupToggle(diagram);
}
