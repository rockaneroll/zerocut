import { kit } from "./builder.ts";
export function merchantBuilder() {
	const get = (id: string) => document.getElementById(id) as HTMLInputElement;
	const builder = get("builder"),
		demo = get("demo"),
		demoTab = get("demoTab"),
		builderTab = get("builderTab");
	function show(open: boolean) {
		builder.hidden = !open;
		demo.hidden = open;
		demoTab.classList.toggle("active", !open);
		builderTab.classList.toggle("active", open);
		demoTab.setAttribute("aria-pressed", String(!open));
		builderTab.setAttribute("aria-pressed", String(open));
		document.title = open
			? "ZeroCut · Merchant Node Builder"
			: "ZeroCut · Night out";
	}
	demoTab.onclick = () => show(false);
	builderTab.onclick = () => show(true);
	const name = get("business"),
		category = get("category"),
		price = get("price"),
		cancellation = get("cancellation"),
		files = get("files"),
		label = get("validity"),
		preview = get("preview");
	let selected = "";
	function refresh() {
		files.replaceChildren();
		label.className = "";
		label.textContent = "Waiting for input";
		preview.textContent =
			"Enter a business name and a price to preview your files.";
		if (!name.value.trim() || !price.value) return;
		try {
			const output = kit({
				name: name.value,
				category: category.value,
				price: price.value,
				cancellation: cancellation.value,
			});
			label.textContent = "Schema valid";
			label.className = "green";
			for (const [filename, content] of Object.entries(output)) {
				const row = document.createElement("div");
				const button = document.createElement("button");
				button.textContent = filename;
				button.onclick = () => {
					selected = filename;
					preview.textContent = content;
					preview.scrollTop = 0;
					for (const b of files.querySelectorAll("button"))
						b.setAttribute("aria-pressed", String(button === b));
				};
				const link = document.createElement("a");
				link.download = filename;
				link.href =
					"data:application/octet-stream;charset=utf-8," +
					encodeURIComponent(content);
				link.textContent = "↓ Download";
				link.setAttribute("aria-label", "Download " + filename);
				row.append(button, link);
				files.append(row);
			}
			const buttons = Array.from(files.querySelectorAll("button"));
			const active =
				buttons.find((b) => b.textContent === selected) ?? buttons[0];
			active?.click();
		} catch (e) {
			label.textContent = "Invalid input";
			label.className = "red";
			preview.textContent =
				e instanceof Error ? e.message : "Invalid node details.";
		}
	}
	for (const control of [name, category, price, cancellation])
		control.oninput = refresh;
	refresh();
}
