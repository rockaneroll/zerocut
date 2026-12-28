import { loopback, router } from "./discovery.ts";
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
class ProviderError extends Error {}
function statusMessage(status: number) {
	switch (status) {
		case 401:
			return "Authentication failed. Check the provider key.";
		case 403:
			return "Access denied. Check model permissions.";
		case 404:
			return "Model or endpoint not found. Check the model ID and URL.";
		case 400:
		case 422:
			return "The provider rejected this request. Check the model and tool support.";
		case 429:
			return "Rate or quota limit reached. Check usage before retrying.";
		default:
			return status >= 500
				? "Provider service temporarily unavailable."
				: "Provider rejected this request.";
	}
}
export function modelProblem(error: unknown) {
	if (error instanceof ProviderError) return error.message;
	if (error instanceof DOMException && error.name === "TimeoutError")
		return "The provider timed out after 10 seconds.";
	return "Invalid model response or unsupported action.";
}
export async function query(
	current: Profile,
	payload: object,
	cancel?: AbortSignal,
) {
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
	let response: Response;
	let raw: string;
	try {
		response = await fetch(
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
		if (!response.ok) throw new ProviderError(statusMessage(response.status));
		raw = await response.text();
	} catch (error) {
		if (timeout.aborted) throw timeout.reason;
		if (error instanceof ProviderError || cancel?.aborted) throw error;
		throw new ProviderError(
			"Network or browser access failed. Check connectivity and provider CORS.",
		);
	}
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
	const dev =
		loopback(location.hostname) &&
		document.documentElement.hasAttribute("data-local-preview");
	if (dev)
		get("routerPolicy").textContent =
			"Use a preset or a trusted custom HTTPS base URL in this local preview.";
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
		error.hidden = true;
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
		error.hidden = true;
		key.value = "";
	};
	get("settings").disabled = false;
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
				/[?#]/.test(endpoint.value) ||
				!model.value.trim() ||
				!key.value.trim() ||
				endpoint.value.includes(key.value.trim()) ||
				model.value.includes(key.value.trim()) ||
				/\s/.test(key.value.trim())
			)
				throw Error();
			const selected = bases[provider.value as keyof typeof bases];
			const known = Object.values(bases).some(
				(url) => new URL(url).origin === base.origin,
			);
			if (!known && !dev)
				throw new ProviderError(
					"Address not allowed. Choose one of the preset providers.",
				);
			if (known && new URL(selected).origin !== base.origin)
				throw new ProviderError(
					"Choose the provider that matches this address.",
				);
			if (known && base.href.replace(/\/$/, "") !== selected)
				throw new ProviderError(
					"Use the preset base URL without an extra path.",
				);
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
		} catch (reason) {
			error.textContent =
				reason instanceof ProviderError
					? reason.message
					: "Enter a trusted HTTPS address, model ID and key.";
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
		} catch (reason) {
			if (!controller.signal.aborted)
				output.textContent = "Explanation unavailable. " + modelProblem(reason);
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

type Reply = { content?: unknown; tool_calls?: unknown };
export function parse(data: unknown, messages: boolean) {
	const result = data as {
		choices?: { message: Reply }[];
		content?: {
			type: string;
			id?: string;
			name?: string;
			input?: unknown;
			text?: string;
		}[];
	};
	if (messages) {
		if (!Array.isArray(result.content)) throw Error();
		const calls = result.content.filter((x) => x.type === "tool_use");
		const first = calls[0];
		if (calls.length > 1) throw Error();
		return {
			text: result.content.find((x) => x.type === "text")?.text,
			call: first && { id: first.id, name: first.name, args: first.input },
			assistant: { role: "assistant", content: result.content },
		};
	}
	const reply = result.choices?.[0]?.message;
	if (!reply) throw Error();
	const calls = reply.tool_calls;
	if (calls != null && (!Array.isArray(calls) || calls.length > 1))
		throw Error();
	const first = Array.isArray(calls) ? calls[0] : undefined;
	if (
		first &&
		(first.type !== "function" || typeof first.function?.arguments !== "string")
	)
		throw Error();
	return {
		text: reply.content,
		call: first && {
			id: first.id,
			name: first.function.name,
			args: JSON.parse(first.function.arguments),
		},
		assistant: {
			role: "assistant",
			content: reply.content ?? null,
			tool_calls: calls,
		},
	};
}
