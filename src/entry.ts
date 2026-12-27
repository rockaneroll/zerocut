import { pages } from "./discovery.ts";

// A static host cannot send frame-ancestors via a meta element.
if (self === top) {
	const path = location.origin + location.pathname;
	if (path === pages.checkout) {
		document.body.hidden = false;
		await import("./main.ts");
	} else if (path === pages.merchant) {
		document.body.hidden = false;
		await import("./studio.ts");
	}
}
