import { interpret, type Intent } from "./intent.ts";
import { exact } from "./discovery.ts";

const key = "zerocut:workshop-draft";
const now = () => Math.floor(Date.now() / 1000);

// Retain only unsigned, normalized constraints for one same-tab visit.
export function remember(plan?: Intent, named = false) {
	try {
		sessionStorage.removeItem(key);
		if (plan) {
			const { cap, cancellation, maxDistanceMeters, starts, single } = plan;
			sessionStorage.setItem(
				key,
				JSON.stringify({
					saved: now(),
					named,
					plan: { cap, cancellation, maxDistanceMeters, starts, single },
				}),
			);
		}
		return true;
	} catch {
		return false;
	}
}
export function readDraft() {
	try {
		const raw = sessionStorage.getItem(key);
		if (raw === null) return;
		const { saved, plan, named } = JSON.parse(raw);
		const at = now();
		if (
			typeof named !== "boolean" ||
			(named && plan.single) ||
			!Number.isSafeInteger(saved) ||
			saved > at ||
			at - saved > 1800 ||
			!Number.isSafeInteger(plan.starts) ||
			!Number.isSafeInteger(plan.cap) ||
			!Number.isSafeInteger(plan.maxDistanceMeters)
		)
			return null;
		const time = new Date(plan.starts * 1000);
		const day =
			time.toDateString() === new Date(at * 1000).toDateString()
				? "today"
				: "tomorrow";
		const text =
			(plan.single ? "Dinner only" : "Dinner and a workshop") +
			(named ? " at Oak & Pine " : " ") +
			day +
			" at " +
			(time.getHours() % 12 || 12) +
			":" +
			String(time.getMinutes()).padStart(2, "0") +
			(time.getHours() < 12 ? " am" : " pm") +
			" under $" +
			(plan.cap / 100).toFixed(2) +
			(plan.maxDistanceMeters === 0
				? ", under 1 m, "
				: ", within " + plan.maxDistanceMeters + " m, ") +
			(plan.cancellation === "free"
				? "free cancellation"
				: "cancellation optional");
		const draft = interpret(
			text,
			{ cap: 0, cancellation: "free", maxDistanceMeters: 0 },
			named ? "studio" : "workshop",
			false,
			at,
		);
		if (typeof draft !== "string" && exact(draft, plan))
			return { draft, text, named };
	} catch {
		/* Invalid or inaccessible drafts never grant permission. */
	}
	return null;
}
