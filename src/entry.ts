import { pages } from "./discovery.ts";

// A static host cannot send frame-ancestors via a meta element.
if (self === top) {
	const path = location.origin + location.pathname;
	if (path === pages.checkout) {
		document.body.hidden = false;
		try {
			await import("./main.ts");
		} catch {
			const run = document.querySelector<HTMLButtonElement>("#run");
			const notice = document.getElementById("problem");
			if (run) {
				run.disabled = true;
				run.ariaBusy = "false";
				run.textContent = "Unavailable";
			}
			if (notice) {
				notice.textContent = "Checkout could not load. Reload to try again.";
				notice.hidden = false;
			}
			const status = document.getElementById("startup");
			if (status) status.textContent = "No active mandate";
		}
	} else if (path === pages.merchant) {
		document.body.hidden = false;
		await import("./studio.ts");
	}
}
