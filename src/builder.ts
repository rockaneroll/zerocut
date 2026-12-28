import {
	links,
	descriptor,
	parameters,
	policy,
	validateManifest,
	validateNetwork,
} from "./discovery.ts";
import { requirement } from "./core/pricing.ts";
export type Details = {
	name: string;
	category: string;
	price: string;
	cancellation: string;
	distance?: string;
};
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
function snippet(name: string, description: string, merchant: unknown) {
	return `(() => {
  const tool = {
    name: ${JSON.stringify(name)},
    description: ${JSON.stringify(description)},
    inputSchema: ${JSON.stringify(parameters)},
    annotations: { readOnlyHint: true },
    async execute(input) {
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length) {
        throw Error("Expected an empty object");
      }
      return { content: [{ type: "text", text: JSON.stringify(${JSON.stringify(merchant)}) }] };
    }
  };
  const context = document.modelContext ?? navigator.modelContext;
  const fallback = () => { window.zeroCutQuote = tool; };
  try {
    if (context?.registerTool) Promise.resolve(context.registerTool(tool)).catch(fallback);
    else fallback();
  } catch { fallback(); }
})();
`;
}
export function kit(input: Details): Record<string, string> {
	const name = input.name.trim();
	if (!/^[A-Za-z0-9][A-Za-z0-9 &.,'()-]{0,47}$/.test(name))
		throw Error(
			"Enter a business name in 1–48 characters, starting with a letter or number.",
		);
	if (!/^\d{1,6}(\.\d{1,2})?$/.test(input.price))
		throw Error("Use a USD amount with up to two decimal places.");
	const [whole, fraction = ""] = input.price.split(".");
	const price = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
	if (!price) throw Error("Set a price of at least $0.01.");
	const { category, cancellation } = input;
	const id =
		"shop_" +
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "_")
			.replace(/_$/, "");
	const front = id + "_quote";
	const filename = id + ".network.json";
	const description =
		"Quote " + category + " pricing and cancellation terms for " + name + ".";
	const distance = input.distance ?? "180";
	if (!/^[1-9]\d{0,5}$/.test(distance) || Number(distance) > 100000)
		throw Error("Enter a simulated walk of 1 to 100,000 whole meters.");
	const merchant = {
		name,
		category,
		price,
		fee: 0,
		cancellation,
		distanceMeters: category === "restaurant" ? 0 : Number(distance),
	};
	const manifest = validateManifest({
		brand: name,
		...policy,
		webmcp: descriptor(front),
		networks: [
			{ name: id, front_man: front, hocon: "./" + filename, description },
		],
	});
	const ref = manifest.networks[0];
	if (!ref) throw Error("Missing merchant network");
	const network = validateNetwork(ref, {
		metadata: { description, merchant },
		max_steps: 1,
		tools: [
			{
				name: front,
				function: { description, parameters },
				instructions: "Return only the listed terms. Prices are in USD cents.",
				tools: [],
			},
		],
	});
	const pricing = {
		x402Version: 2,
		resource: {
			url: "https://merchant.example/" + id + "/quote",
			description,
			mimeType: "application/json",
		},
		accepts: [requirement(price)],
	};
	return {
		"agent-manifest.json": json(manifest),
		[filename]: json(network),
		"webmcp.js": snippet(front, description, merchant),
		"pricing.json": json(pricing),
		"links.json": json(links),
		_headers:
			"/*\n  Access-Control-Allow-Origin: *\n  Access-Control-Expose-Headers: Access-Control-Allow-Origin\n",
	};
}
