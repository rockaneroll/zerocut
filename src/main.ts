import "./runtime.ts";
const status = document.querySelector<HTMLElement>("#startup");
if (status) {
	try {
		const response = await fetch("/status.json", {
			credentials: "omit",
			redirect: "error",
		});
		if (!response.ok || (await response.json()).name !== "ZeroCut")
			throw Error();
		status.textContent = "No active mandate";
	} catch {
		status.setAttribute("role", "alert");
		status.textContent = "Site data unavailable. Reload to try again.";
	}
}
