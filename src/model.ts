import { router } from "./discovery.ts";
const bases = {
	chat: router.byok_router,
	messages: "https://api.anthropic.com/v1",
	router: "https://openrouter.ai/api/v1",
};
type Profile = {
	provider: string;
	key: string;
	model: string;
	base: string;
	messages: boolean;
};
export type Client = {
	messages: boolean;
	ask: (payload: object) => Promise<unknown>;
};
async function query(current: Profile, payload: object, cancel?: AbortSignal) {
	const headers = new Headers({ "Content-Type": "application/json" });
	if (current.messages) {
		headers.set("x-api-key", current.key);
		headers.set("anthropic-version", "2023-06-01");
		headers.set("anthropic-dangerous-direct-browser-access", "true");
	} else headers.set("Authorization", "Bearer " + current.key);
	const body = JSON.stringify({ model: current.model, ...payload });
	if (body.includes(current.key) || body.length > 64000)
		throw Error("Invalid request");
	const timeout = AbortSignal.timeout(10000);
	const response = await fetch(
		current.base + (current.messages ? "/messages" : "/chat/completions"),
		{
			method: "POST",
			headers,
			credentials: "omit",
			redirect: "error",
			referrerPolicy: "no-referrer",
			cache: "no-store",
			signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout,
			body,
		},
	);
	if (!response.ok) throw Error("Unavailable");
	const raw = await response.text();
	if (raw.length > 64000 || raw.includes(current.key))
		throw Error("Invalid response");
	const parsed = JSON.parse(raw);
	if (JSON.stringify(parsed).includes(current.key))
		throw Error("Invalid response");
	return parsed;
}
export function configure() {
	const get = (id: string) => document.getElementById(id) as HTMLInputElement;
	const config = get("config");
	const provider = get("provider"),
		endpoint = get("endpoint"),
		model = get("model"),
		key = get("key");
	const panel = get("explanation"),
		explain = get("explain"),
		output = get("modelResult"),
		error = get("configError");
	let profile: Profile | undefined;
	let summary = "";
	let request: AbortController | undefined;
	function update() {
		request?.abort();
		output.textContent = "";
		panel.hidden = !profile || !summary;
		get("destination").textContent = profile
			? "Send cost summary to " + new URL(profile.base).origin
			: "";
		explain.disabled = false;
		get("mode").textContent = profile
			? "Send to " + new URL(profile.base).host
			: "Local simulation";
	}
	endpoint.value = bases.chat;
	provider.onchange = () => {
		endpoint.value = bases[provider.value as keyof typeof bases];
		model.value =
			provider.value === "chat"
				? router.model
				: provider.value === "messages"
					? "claude-sonnet-4-5"
					: "openai/gpt-4o-mini";
		key.value = "";
	};
	endpoint.oninput = () => {
		key.value = "";
	};
	get("settings").onclick = () => {
		error.hidden = true;
		provider.value = profile?.provider ?? "chat";
		model.value = profile?.model ?? router.model;
		endpoint.value = profile?.base ?? bases.chat;
		key.value = "";
		get("forget").disabled = !profile;
		config.showPopover();
	};
	config.onbeforetoggle = () => {
		key.value = "";
	};
	get("save").onclick = () => {
		try {
			const base = new URL(endpoint.value.trim());
			if (
				base.protocol !== "https:" ||
				base.username ||
				base.password ||
				base.search ||
				base.hash ||
				!model.value.trim() ||
				!key.value.trim() ||
				endpoint.value.includes(key.value.trim()) ||
				model.value.includes(key.value.trim()) ||
				/\s/.test(key.value.trim())
			)
				throw Error();
			profile = {
				provider: provider.value,
				base: base.href.replace(/\/$/, ""),
				model: model.value.trim(),
				key: key.value.trim(),
				messages: provider.value === "messages",
			};
			key.value = "";
			config.hidePopover();
			update();
		} catch {
			error.textContent = "Enter a trusted HTTPS endpoint, model ID and key.";
			error.hidden = false;
		}
	};
	get("forget").onclick = () => {
		profile = undefined;
		model.value = key.value = "";
		endpoint.value = bases.chat;
		provider.value = "chat";
		config.hidePopover();
		update();
	};
	explain.onclick = async () => {
		if (!profile || !summary || explain.disabled) return;
		const current = profile;
		const controller = new AbortController();
		request = controller;
		explain.disabled = true;
		output.textContent = "Requesting explanation…";
		try {
			const data = await query(
				current,
				{
					max_tokens: 180,
					messages: [
						{
							role: "user",
							content:
								"Explain this simulated comparison in two short English sentences. " +
								summary,
						},
					],
				},
				controller.signal,
			);
			const text = current.messages
				? data.content?.[0]?.text
				: data.choices?.[0]?.message?.content;
			if (
				typeof text !== "string" ||
				!text.trim() ||
				text.includes(current.key)
			)
				throw Error();
			if (!controller.signal.aborted) output.textContent = text.slice(0, 1500);
		} catch {
			if (!controller.signal.aborted)
				output.textContent =
					"Explanation unavailable. Check your settings and provider access.";
		} finally {
			if (!controller.signal.aborted) explain.disabled = false;
		}
	};
	return {
		client(): Client | undefined {
			const selected = profile;
			if (!selected) return;
			return {
				messages: selected.messages,
				ask: (payload) => query(selected, payload),
			};
		},
		setSummary(value: string) {
			summary = value;
			update();
		},
	};
}
