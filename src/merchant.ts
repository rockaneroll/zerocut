import { storefront, verifyStore } from "./storefront.ts";
import { archive } from "./archive.ts";
import {
	approvedMerchant,
	ChangedOffer,
	loadPeer,
	merchantQuote,
	studio,
} from "./peer.ts";
import { exact, type Listing } from "./discovery.ts";
export function merchantBuilder(
	select: (peer?: Listing, address?: string) => void,
	newPlan = false,
) {
	const get = (id: string) => document.getElementById(id) as HTMLInputElement;
	const builder = get("builder"),
		demo = get("demo"),
		demoTab = get("demoTab"),
		builderTab = get("builderTab");
	function show(open: boolean, incoming = false) {
		builder.classList.toggle("incoming", incoming);
		get("builderKicker").textContent = incoming
			? "Dinner pairing / Review"
			: "zerocut-init";
		builderTab.hidden = incoming;
		demoTab.textContent = incoming
			? newPlan
				? "Start new $60 plan"
				: "Back to checkout"
			: "Live Checkout";
		get("connect").textContent =
			incoming && newPlan ? "Connect · Start new $60 plan" : "Connect merchant";
		get("importTerms").hidden = true;
		get("builderTitle").textContent = incoming
			? "Review this merchant"
			: "Merchant Node Builder";
		get("sourceAddress").hidden = !incoming;
		get("peerURL").readOnly = incoming;
		builder.hidden = !open;
		demo.hidden = open;
		get("startup").hidden = open;
		get("builderStatus").hidden = !open || incoming;
		demoTab.classList.toggle("active", !open);
		builderTab.classList.toggle("active", open);
		demoTab.setAttribute("aria-pressed", String(!open));
		builderTab.setAttribute("aria-pressed", String(open));
		document.title = open
			? "ZeroCut · " + get("builderTitle").textContent
			: "ZeroCut · Night out";
	}
	demoTab.onclick = () => show(false);
	builderTab.onclick = () => {
		show(true);
		void prepareAddress();
	};
	const name = get("business"),
		category = get("category"),
		price = get("price"),
		cancellation = get("cancellation"),
		walk = get("walk"),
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
	const attach = async (load: () => Promise<Listing>, address?: string) => {
		demoTab.disabled = connect.disabled = use.disabled = true;
		error.hidden = true;
		const guidance = hint.textContent;
		hint.textContent = "Checking the selected merchant…";
		try {
			const peer = await load();
			select(peer, address);
			show(false);
			window.scrollTo(0, 0);
		} catch (reason) {
			error.textContent =
				reason instanceof ChangedOffer
					? "The advertised price or terms changed. No offer was imported."
					: "Merchant unavailable. Check the approved URL, CORS and published data.";
			error.hidden = false;
		} finally {
			if (hint.textContent === "Checking the selected merchant…")
				hint.textContent = guidance;
			demoTab.disabled = connect.disabled = false;
			use.disabled = !files.children.length;
		}
	};
	const approved = get("approved");
	async function prepareAddress(requested?: string) {
		approved.disabled = true;
		try {
			const address = await approvedMerchant();
			function fillAddress() {
				get("peerURL").value = address.merchant;
				error.hidden = true;
				get("peerURL").focus();
			}
			approved.onclick = fillAddress;
			approved.disabled = false;
			connect.disabled = false;
			if (requested && requested === studio.id && address.name !== requested)
				throw Error("Unexpected merchant");
			if (requested && address.name === requested) {
				show(true, true);
				get("sourceAddress").textContent =
					"Approved site · " + new URL(".", address.merchant).href;
				if (address.name === studio.id) {
					get("builderTitle").textContent = "Pair dinner with " + studio.name;
					get("importTerms").hidden = false;
					get("importPrice").textContent =
						"$" + (studio.price / 100).toFixed(2);
					get("importPolicy").textContent =
						"Free cancellation · " +
						studio.distanceMeters +
						" m from dinner · Simulated";
					document.title = "ZeroCut · " + studio.name;
				}
				get("peerURL").value = address.merchant;
				window.scrollTo(0, 0);
			}
		} catch {
			if (requested === studio.id) {
				show(true, true);
				connect.disabled = true;
			}
			error.textContent = "No approved merchant is available for this site.";
			error.hidden = false;
		}
	}
	demoTab.disabled = builderTab.disabled = false;
	const nameHint = new URLSearchParams(location.search).get("merchant");
	if (nameHint && /^shop_[a-z0-9_]+$/.test(nameHint)) {
		if (nameHint === studio.id) {
			demo.hidden = true;
			builderTab.hidden = true;
			demoTab.disabled = true;
		}
		void prepareAddress(nameHint).finally(() => {
			demoTab.disabled = false;
		});
	}
	connect.onclick = () => {
		const address = get("peerURL").value.trim();
		return attach(() => loadPeer(address), address);
	};
	get("removePeer").onclick = () => select();

	const download = get("downloadKit"),
		sample = get("shopPreview"),
		picker = get("verifyFiles"),
		result = get("installResult");
	picker.onchange = async () => {
		const files = Array.from(picker.files ?? []);
		result.textContent = "";
		if (!files.length) return;
		picker.disabled = true;
		try {
			const verified = await verifyStore(files);
			result.textContent =
				"Verified · " +
				verified.name +
				" · Eight matching files. Hosting has not been checked.";
		} catch {
			result.textContent =
				"Invalid storefront. Select all eight original files from one download.";
		} finally {
			picker.disabled = false;
		}
	};

	const check = get("checkListing"),
		audit = get("listingResult");
	let revision = 0;
	get("studioSample").onclick = () => {
		name.value = studio.name;
		price.value = (studio.price / 100).toFixed(2);
		category.value = studio.category;
		cancellation.value = studio.cancellation;
		walk.value = String(studio.distanceMeters);
		refresh();
	};
	async function checkOffer(files: Record<string, string>) {
		const draft = await merchantQuote(async (file) =>
			JSON.parse(files[file] ?? ""),
		);
		const approved = await approvedMerchant();
		if (approved.name !== draft.id)
			return "Not listed here. Ask the checkout operator to approve the network URL.";
		if (new URL(approved.merchant).protocol !== "https:")
			return "Local preview only. Check the published HTTPS site for public discovery.";
		const offer = await loadPeer(approved.merchant, true);
		if (!exact(offer, draft))
			return "HTTPS and CORS verified. The published terms are different from your form.";
		return (
			"HTTPS and wildcard CORS verified for all three files. Discoverable here · " +
			offer.name +
			" matches your form."
		);
	}
	function refresh() {
		revision++;
		check.disabled = true;
		check.onclick = null;
		audit.textContent = "";

		sample.hidden = download.disabled = true;
		download.onclick = null;
		get("walkField").hidden = category.value === "restaurant";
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
			const shop = storefront({
				name: name.value,
				category: category.value,
				price: price.value,
				cancellation: cancellation.value,
				distance: category.value === "restaurant" ? "180" : walk.value,
			});
			const output = shop.base;
			check.disabled = false;
			check.onclick = async () => {
				const current = revision;
				check.disabled = true;
				audit.textContent = "Checking the published offer…";
				try {
					const message = await checkOffer(output);
					if (current === revision) audit.textContent = message;
				} catch (e) {
					if (current === revision)
						audit.textContent =
							e instanceof ChangedOffer
								? "The approved offer changed. Check the published terms."
								: "Unable to verify public discovery. Check the approved address, JSON files and wildcard CORS headers.";
				} finally {
					if (current === revision) check.disabled = false;
				}
			};
			get("shopType").textContent = shop.label + " / Simulated offer";
			get("shopTitle").textContent = shop.title;
			get("shopAmount").textContent = shop.price + " USD";
			get("shopTerms").textContent = shop.terms;
			sample.hidden = download.disabled = false;
			download.onclick = () => {
				const url = URL.createObjectURL(archive(shop.files));
				const link = document.createElement("a");
				link.download = shop.id + ".zip";
				link.href = url;
				link.click();
				(document.getElementById("install") as HTMLDetailsElement).open = true;
				picker.value = "";
				result.textContent = "";
				setTimeout(() => URL.revokeObjectURL(url), 1000);
			};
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
	for (const control of [name, category, price, cancellation, walk])
		control.oninput = refresh;
	refresh();
}
