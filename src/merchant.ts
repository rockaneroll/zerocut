import { kit } from "./builder.ts";
import { loadPeer, merchantQuote } from "./peer.ts";
import type { Listing } from "./discovery.ts";
export function merchantBuilder(select: (peer?: Listing) => void) {
	const get = (id: string) => document.getElementById(id) as HTMLInputElement;
	const builder = get("builder"),
		demo = get("demo"),
		demoTab = get("demoTab"),
		builderTab = get("builderTab");
	function show(open: boolean) {
		builder.hidden = !open;
		demo.hidden = open;
		get("startup").hidden = open;
		get("builderStatus").hidden = !open;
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
		preview = get("preview"),
		hint = get("kitHint");
	function status(text: string, guidance: string) {
		label.textContent = text;
		get("builderStatus").textContent = "Merchant Builder · " + text;
		hint.textContent = guidance;
	}
	let selected = "";
	const use = get("useKit"),
		connect = get("connect"),
		error = get("peerError");
	const attach = async (load: () => Promise<Listing>) => {
		demoTab.disabled = connect.disabled = use.disabled = true;
		error.hidden = true;
		const guidance = hint.textContent;
		hint.textContent = "Checking the selected merchant…";
		try {
			const peer = await load();
			select(peer);
			show(false);
			window.scrollTo(0, 0);
		} catch {
			error.textContent =
				"Merchant unavailable. Check the approved URL, CORS and published data.";
			error.hidden = false;
		} finally {
			if (hint.textContent === "Checking the selected merchant…")
				hint.textContent = guidance;
			demoTab.disabled = connect.disabled = false;
			use.disabled = !files.children.length;
		}
	};
	connect.onclick = () => attach(() => loadPeer(get("peerURL").value.trim()));
	get("removePeer").onclick = () => select();

	function refresh() {
		files.replaceChildren();
		use.disabled = true;
		status(
			"Waiting for input",
			name.value.trim()
				? "Enter a price in USD."
				: price.value
					? "Enter a business name."
					: "Enter a business name and price to continue.",
		);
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
			use.disabled = connect.disabled;
			use.onclick = () =>
				attach(() =>
					merchantQuote(async (file) => JSON.parse(output[file] ?? "")),
				);
			status(
				"Schema valid",
				"Ready to preview in checkout. No files will be published.",
			);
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
			preview.textContent =
				e instanceof Error ? e.message : "Invalid node details.";
			status("Invalid input", preview.textContent);
		}
	}
	for (const control of [name, category, price, cancellation])
		control.oninput = refresh;
	refresh();
}
