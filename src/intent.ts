import { nextEvening } from "./hours.ts";
import { nightOut } from "./core/mandate.ts";
import type { Controls } from "./runtime.ts";

export type Intent = Controls & { single: boolean; starts: number };

// Consume only terms the checkout can enforce. Unrecognized shopping terms need clarification.
export function interpret(
	text: string,
	current: Controls,
	activity: string,
	model: boolean,
	now = Math.floor(Date.now() / 1000),
): Intent | string {
	const help =
		"Clarify the basket and limits. Try “Dinner only tomorrow at 7 pm under $55” or “Dinner and a workshop within 400 m”.";
	const timing =
		"Choose one future start today or tomorrow, such as tomorrow at 7 pm or 18:30.";
	const base = {
		...current,
		single: false,
		starts: nextEvening(nightOut(now).starts),
	};
	const input = text
		.trim()
		.toLowerCase()
		.replace(/\s+/g, " ")
		.replace(/^can you (?:please )?find /, "find ")
		.replace(/^i have (\$[\d.]+) for /, "under $1 for ")
		.replace(/\bno hidden fees\b/g, " ")
		.replace(
			/\bno more than (\d+(?:\.\d+)?)\s*(km|m|metres?|meters?) away\b/g,
			"within $1 $2",
		);
	if (
		/\bfor (?:two|three|four|five|six|\d+ (?:people|guests?|adults?|persons?))\b/.test(
			input,
		)
	)
		return "Clarify party size. This simulation prices one guest only. No group booking was made.";
	if ((input.match(/\b(today|tomorrow|tonight)\b/g) ?? []).length > 1)
		return "Choose one day and one future start for this plan.";
	if ((input.match(/\$\s*\d/g) ?? []).length > 1)
		return "Clarify the limit. Choose one budget for the whole plan.";
	if (!input) return "Enter a request or choose Run demo.";
	// A general question can reach the configured router with the visible basket.
	if (
		model &&
		/\b(?:hello|hi|help|tools?|finish|continue|proceed|suggest|check|compare|options?|offers?)\b/.test(
			input,
		) &&
		/^[a-z .,!?]+$/.test(input) &&
		input
			.split(/[^a-z]+/)
			.filter(Boolean)
			.every((word) =>
				/^(?:a|an|about|ahead|agent|and|automated|basket|booking|can|capabilities|check|checkout|compare|complete|continue|current|describe|do|does|explain|finish|for|go|hello|help|here|hi|how|i|in|is|it|me|my|now|of|offers?|on|one|options?|our|plan|please|proceed|reply|request|run|sentence|short|show|simulate|site|suggest|task|the|this|to|tools?|use|what|with|you|your)$/.test(
					word,
				),
			)
	)
		return base;
	if (
		/\b(?:or|over|except|before|after|later|earlier)\b|[-–+]\s*[$\d]/.test(
			input,
		)
	)
		return help;
	let rest = input.replace(/\b3[ -]hours?\b/g, " ");
	if (activity === "studio") {
		rest = rest
			.replace(
				/\b(?:botanical )?(?:print )?(?:workshop|service|activity) at oak (?:&|and) pine\b/g,
				"workshop",
			)
			.replace(/\boak (?:&|and) pine\b/g, "workshop")
			.replace(/\bservice\b/g, "workshop");
		activity = "workshop";
	}
	if (activity === "workshop")
		rest = rest.replace(/\bbotanical print workshop\b/g, "workshop");
	rest = rest.replace(
		/\bdinner\s*\+\s*(?=(?:a )?(?:print )?(?:workshop|service|activity|parking)\b)/,
		"dinner and ",
	);
	const days = rest.match(/\b(today|tomorrow|tonight)\b/g) ?? [];
	if (days.length > 1) return timing;
	rest = rest.replace(/\b(today|tomorrow|tonight)\b/g, " ");
	const times = [
		...rest.matchAll(
			/\b(?:at\s+)?(\d{1,2})(?::(\d{2})\s*(am|pm)?|\s*(am|pm))\b/g,
		),
	];
	if (times.length > 1) return timing;
	const time = times[0];
	if (time || days[0] === "tomorrow") {
		const date = new Date(now * 1000);
		if (days[0] === "tomorrow") date.setDate(date.getDate() + 1);
		const period = time?.[3] ?? time?.[4];
		let hour = Number(time?.[1] ?? 19);
		const minute = Number(time?.[2] ?? 0);
		if (!period && time && hour >= 1 && hour <= 12 && time[1]?.length === 1)
			return timing;
		if (!period && time && hour === 12) return timing;
		if (minute > 59 || hour > 23 || (period && (hour < 1 || hour > 12)))
			return timing;
		if (period) hour = (hour % 12) + (period === "pm" ? 12 : 0);
		date.setHours(hour, minute, 0, 0);
		if (
			date.getHours() !== hour ||
			date.getMinutes() !== minute ||
			date.getTime() / 1000 <= now + 10
		)
			return timing;
		base.starts = date.getTime() / 1000;
		if (time) rest = rest.replace(time[0], " ");
	}
	if (
		days.length &&
		days[0] !== "tomorrow" &&
		new Date(base.starts * 1000).toDateString() !==
			new Date(now * 1000).toDateString()
	)
		return timing;
	const walks = [
		...rest.matchAll(
			/(?<![\w.])(?:within |up to |under |max )?(1,000|\d*\.\d+|\d+)\s*(km|m|metres?|meters?)\b/g,
		),
	];
	if (walks.length > 1) return help;
	const walk = walks[0];
	if (walk) {
		const [whole, fraction = ""] = (walk[1] ?? "").replace(",", "").split(".");
		const scale = walk[2] === "km" ? 3 : 0;
		if (fraction.length > scale) return help;
		const meters =
			Number(whole) * 10 ** scale + Number(fraction.padEnd(scale, "0"));
		if (!Number.isSafeInteger(meters) || meters <= 0 || meters > 100000)
			return help;
		base.maxDistanceMeters = meters - (walk[0].startsWith("under ") ? 1 : 0);
		rest = rest.replace(walk[0], " ");
	}
	const amounts = [
		...rest.matchAll(
			/(?:\b(?:under|below|budget(?: of)?|usd)\s+\$?|\$\s*)(\d+)(?:\.(\d{1,2}))?\b(?:\s*(?:usd|dollars?)\b)?/g,
		),
	];
	if (amounts.length > 1)
		return "Clarify the limit. Choose one budget for the whole plan.";
	const amount = amounts[0];
	if (amount) {
		const cap =
			Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0"));
		if (!Number.isSafeInteger(cap) || cap < 1 || cap > 100000000) return help;
		base.cap = cap;
		rest = rest.replace(amount[0], " ");
	}
	const free =
		/\b(?:(?:no|avoid|reject|without|not) non[- ]?refundable(?: offers?)?|free cancellation(?: (?:is )?(?:required|mandatory|not optional))?|refunds? (?:is )?required)\b/g;
	const optional =
		/\b(?:(?:free )?cancellation (?:is )?optional|non[- ]?refundable (?:is )?(?:ok|fine|acceptable|allowed))\b/g;
	if (rest.match(optional)) {
		base.cancellation = "optional";
		rest = rest.replace(optional, " ");
		if (rest.match(free))
			return "Choose one cancellation policy. Require free cancellation or allow non-refundable offers.";
	}
	if (rest.match(free)) {
		base.cancellation = "free";
		rest = rest.replace(free, " ");
	}
	const exclude =
		/\b(?:without|no|skip|exclude|not) (?:a |the )?(?:print |printing )?(?:workshop|activity|service|parking)\b/g;
	const only = /\b(?:(?:only|just) dinner|dinner only)\b/;
	const explicit = Boolean(rest.match(exclude) || only.test(rest));
	rest = rest.replace(exclude, " ").replace(only, "dinner");
	if (/\bworkshop\b.*\bworkshop optional\b/.test(rest))
		rest = rest.replace(/\bworkshop optional\b/, " ");
	const second = rest.match(/\b(workshop|service|activity|parking)\b/g) ?? [];
	if (
		second.length > 1 ||
		(explicit && second.length) ||
		(rest.match(/\bdinner\b/g) ?? []).length !== 1
	)
		return help;
	if (second[0] && second[0] !== "activity" && second[0] !== activity)
		return "Choose a matching merchant first or clarify the activity and limits.";
	base.single = !second.length;
	if (base.single && /\b(?:print|printing|local|nearby)\b/.test(rest))
		return help;
	rest = rest.replace(
		/\b(?:please|try|book|reserve|find|me|i|want|a|an|the|dinner|and|print|printing|workshop|service|local|activity|nearby|parking|with|walk|walking|distance|optional|for|my|total|spend|of)\b/g,
		" ",
	);
	if (!/^[\s,.!&?]*$/.test(rest)) return help;
	return base;
}
