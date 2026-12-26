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
export const policy = {
	llm_router: { mock: true, model: "local" },
	peer_policy: { mode: "closed", deny_origins: [] },
	allowed_peers: [],
};
export const links = { version: 1, networks: {} };
type Site = { brand: string; networks: Reference[] } & typeof policy;
type Tool = {
	name: string;
	function: { description: string; parameters: typeof parameters };
	instructions: string;
	tools: string[];
};
type Network = {
	metadata: { description: string; merchant?: Merchant; nodes?: string[] };
	max_steps: number;
	tools: Tool[];
};

function check(condition: unknown): asserts condition {
	if (!condition) throw Error("Invalid network data");
}
const exact = (a: unknown, b: unknown): boolean => {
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

export function validateManifest(value: unknown) {
	const site = value as Site;
	check(
		text(site?.brand) &&
			Array.isArray(site.networks) &&
			site.networks.length >= 1 &&
			site.networks.length <= 8,
	);
	check(exact(site, { brand: site.brand, networks: site.networks, ...policy }));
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
export function validateNetwork(ref: Reference, value: unknown) {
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
			max_steps === (coordinator ? 8 : 1),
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
		check(exact(metadata, { description, merchant }) && merchant);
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
	check(exact(await load("links.json"), links));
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
	const [dinner, ...lots] = entries;
	check(
		dinner?.category === "restaurant" &&
			lots.every((l) => l.category === "parking"),
	);
	return { dinner, lots };
}
