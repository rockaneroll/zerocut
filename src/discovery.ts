export type Reference = {
	name: string;
	front_man: string;
	hocon: string;
	description: string;
};
export type Merchant = {
	name: string;
	category: "restaurant" | "parking" | "service";
	price: number;
	fee: number;
	cancellation: "free" | "none";
	distanceMeters: number;
};
export const parameters = {
	type: "object",
	properties: {},
	additionalProperties: false,
};
export const router = {
	byok_router: "https://api.openai.com/v1",
	model: "gpt-4o-mini",
};
export const pages = {
	origin: "https://rockaneroll.github.io",
	checkout: "https://rockaneroll.github.io/zerocut/",
	merchant: "https://rockaneroll.github.io/zerocut-merchant/",
};
export const quoteActions = {
	agentTools: ["read_quote"],
	effects: { read: ["read_quote"] },
};
export const actions = {
	agentTools: ["read_offers", "evaluate_offers", "propose_booking"],
	effects: {
		read: ["read_offers", "evaluate_offers"],
		irreversible: ["propose_booking"],
	},
};
export const policy = {
	llm_router: { mock: true, model: "local" },
	peer_policy: { mode: "allowlist", deny_origins: [] },
	allowed_peers: [] as string[],
};
export const links = { version: 1, networks: {} };
export const descriptor = (name: string) => ({
	name,
	inputSchema: parameters,
	readOnly: true,
});
type Site = {
	webmcp: ReturnType<typeof descriptor>;
	brand: string;
	networks: Reference[];
} & Omit<typeof policy, "llm_router"> & {
		llm_router: typeof policy.llm_router | typeof router;
	};
type Tool = {
	name: string;
	function: { description: string; parameters: typeof parameters };
	instructions: string;
	tools: string[];
};
type Network = {
	metadata: {
		description: string;
		merchant?: Merchant;
		prepaid?: number;
		nodes?: string[];
	};
	max_steps: number;
	tools: Tool[];
};

function check(condition: unknown): asserts condition {
	if (!condition) throw Error("Invalid network data");
}
export const exact = (a: unknown, b: unknown): boolean => {
	if (typeof a !== "object" || !a || typeof b !== "object" || !b)
		return a === b;
	return (
		Array.isArray(a) === Array.isArray(b) &&
		Object.keys(a).length === Object.keys(b).length &&
		Object.entries(a).every(
			([k, v]) => Object.hasOwn(b, k) && exact(v, Reflect.get(b, k)),
		)
	);
};
const text = (s: string) =>
	typeof s === "string" &&
	s.trim().length > 0 &&
	s.length <= 240 &&
	!/[<>]/.test(s);
const identifier = (s: string) =>
	typeof s === "string" && /^[a-z][a-z0-9_]{0,62}$/.test(s);
const money = (n: number) =>
	Number.isSafeInteger(n) && n >= 0 && n <= 100000000;

export function loopback(host: string) {
	return host === "127.0.0.1" || host === "localhost";
}
function publicOrigin(raw: string) {
	const url = new URL(raw);
	if (url.origin !== raw) return false;
	if (loopback(url.hostname))
		return url.protocol === "http:" && Number(url.port) >= 1024;
	return (
		url.protocol === "https:" &&
		/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname) &&
		!/(^|\.)(?:localhost|internal|local|lan|home|arpa|intranet|localdomain)$/.test(
			url.hostname,
		)
	);
}
export function binding(site: Site, value: unknown) {
	const merchant = (value as { networks?: { dowhat?: { merchant?: string } } })
		?.networks?.dowhat?.merchant;
	check(
		merchant &&
			exact(value, { version: 1, networks: { dowhat: { merchant } } }),
	);
	const url = new URL(merchant);
	if (
		site.allowed_peers.includes(pages.origin) ||
		url.origin === pages.origin
	) {
		check(
			exact(site.allowed_peers, [pages.origin]) &&
				merchant === pages.merchant + "shop_oak_pine",
		);
		return { merchant, name: "shop_oak_pine", origin: pages.origin };
	}
	const name = url.pathname.slice(1);
	check(
		site.allowed_peers.includes(url.origin) &&
			identifier(name) &&
			merchant === url.origin + "/" + name,
	);
	return { merchant, name, origin: url.origin };
}
export function validateManifest(value: unknown) {
	const site = value as Site;
	check(
		text(site?.brand) &&
			Array.isArray(site.networks) &&
			site.networks.length >= 1 &&
			site.networks.length <= 8,
	);
	const { allowed_peers } = site;
	check(
		Array.isArray(allowed_peers) &&
			allowed_peers.length <= 8 &&
			allowed_peers.every(publicOrigin) &&
			new Set(allowed_peers).size === allowed_peers.length,
	);
	const tool =
		site.networks[0]?.name === "dowhat"
			? "zerocut_night_out"
			: site.networks[0]?.front_man;
	check(
		tool &&
			exact(site, {
				brand: site.brand,
				networks: site.networks,
				...policy,
				...(site.networks[0]?.name === "dowhat"
					? { llm_router: router, actions }
					: site.networks[0]?.name === "shop_oak_pine" &&
							exact(site.llm_router, router)
						? { llm_router: router, actions: quoteActions }
						: {}),
				allowed_peers,
				webmcp: descriptor(tool),
			}),
	);
	const names = new Set();
	for (const ref of site.networks) {
		const { name, front_man, hocon, description } = ref;
		check(
			identifier(name) &&
				identifier(front_man) &&
				text(description) &&
				!names.has(name),
		);
		check(
			exact(ref, { name, front_man, hocon, description }) &&
				hocon === "./" + name + ".network.json",
		);
		names.add(name);
	}
	return site;
}
export function validateNetwork(
	ref: Reference,
	value: unknown,
	reader = false,
) {
	const n = value as Network;
	const coordinator = ref.name === "dowhat";
	const { metadata, max_steps, tools } = n;
	check(
		exact(n, { metadata, max_steps, tools }) &&
			metadata.description === ref.description,
	);
	check(
		Array.isArray(tools) &&
			tools.length === (coordinator ? 2 : 1) &&
			max_steps ===
				(coordinator ? 8 : reader && ref.name === "shop_oak_pine" ? 3 : 1),
	);
	check(ref.front_man === (coordinator ? "concierge" : ref.name + "_quote"));
	for (const [index, t] of tools.entries()) {
		const { name, instructions } = t;
		const description = t.function.description;
		check(
			text(instructions) &&
				text(description) &&
				name === (index === 0 ? ref.front_man : "planner"),
		);
		check(
			exact(t, {
				name,
				instructions,
				function: { description, parameters },
				tools: coordinator && index === 0 ? ["planner"] : [],
			}),
		);
	}
	const { description, merchant, nodes } = metadata;
	if (coordinator) {
		check(
			exact(metadata, { description, nodes }) &&
				Array.isArray(nodes) &&
				nodes.length === 3 &&
				nodes.every(identifier) &&
				!nodes.includes("dowhat") &&
				new Set(nodes).size === 3,
		);
	} else {
		const { prepaid } = metadata;
		if (ref.name === "arena") {
			check(
				typeof prepaid === "number" &&
					money(prepaid) &&
					prepaid > 0 &&
					exact(metadata, { description, merchant, prepaid }),
			);
		} else check(exact(metadata, { description, merchant }));
		check(merchant);
		const { name, category, price, fee, cancellation, distanceMeters } =
			merchant;
		check(
			exact(merchant, {
				name,
				category,
				price,
				fee,
				cancellation,
				distanceMeters,
			}),
		);
		check(
			text(name) &&
				["restaurant", "parking", "service"].includes(category) &&
				money(price) &&
				price > 0 &&
				money(fee) &&
				money(distanceMeters) &&
				["free", "none"].includes(cancellation),
		);
	}
	return n;
}
export type Listing = Merchant & { id: string };
export async function discover(load: (file: string) => Promise<unknown>) {
	const site = validateManifest(await load("agent-manifest.json"));
	binding(site, await load("links.json"));
	const networks = new Map<string, Network>();
	for (const ref of site.networks)
		networks.set(ref.name, validateNetwork(ref, await load(ref.hocon)));
	const root = networks.get("dowhat");
	check(root && networks.size === 4 && root.metadata.nodes);
	const entries = root.metadata.nodes.map((id) => {
		const merchant = networks.get(id)?.metadata.merchant;
		check(merchant);
		return { ...merchant, id };
	});
	const [dinner, ...offers] = entries;
	check(
		dinner?.category === "restaurant" &&
			offers.every((l) => l.category === "service"),
	);
	const prepaid = networks.get("arena")?.metadata.prepaid;
	const [first, standard] = offers;
	check(first?.id === "arena" && standard?.id === "karpak" && prepaid);
	return {
		graph: root,
		dinner,
		first,
		standard,
		prepaid: { ...first, price: prepaid, fee: 0 },
	};
}
