const open = 17,
	last = 21;
export const slots =
	"Dinner starts from " +
	(open - 12) +
	" to " +
	(last - 12) +
	" pm local time.";
export const lesson =
	"The workshop starts 90 minutes after dinner begins and lasts 90 minutes.";
export const closed =
	"Outside simulated hours. " + slots + " Choose a new start before signing.";

export function available(starts: number) {
	const t = new Date(starts * 1000);
	const minutes = t.getHours() * 60 + t.getMinutes();
	return minutes >= open * 60 && minutes <= last * 60;
}
export function nextEvening(starts: number) {
	if (available(starts)) return starts;
	const date = new Date(starts * 1000);
	if (date.getHours() >= last) date.setDate(date.getDate() + 1);
	return date.setHours(19, 0, 0, 0) / 1000;
}
