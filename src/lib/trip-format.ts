const MS_PER_DAY = 24 * 60 * 60 * 1000;

function monthShort(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase();
}

export function tripLengthDays(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY) + 1;
}

export function formatDateRange(start: Date, end: Date): string {
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  const sameMonth =
    start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth();

  if (start.getTime() === end.getTime()) {
    return `${monthShort(start)} ${startDay}`;
  }
  if (sameMonth) {
    return `${monthShort(start)} ${startDay}–${endDay}`;
  }
  return `${monthShort(start)} ${startDay} – ${monthShort(end)} ${endDay}`;
}

export function formatDatesAndLength(start: Date, end: Date, datesTbd: boolean): string {
  if (datesTbd) return "DATES TBD";
  const days = tripLengthDays(start, end);
  return `${formatDateRange(start, end)} · ${days} DAY${days === 1 ? "" : "S"}`;
}

export function citiesLabel(stops: { city: string }[]): string {
  return stops.map((s) => s.city).join(" · ");
}

export function routeLabel(stops: { city: string }[]): string {
  return stops.map((s) => s.city).join(" → ");
}

export function cityCountLabel(stops: { city: string }[]): string {
  return `${stops.length} ${stops.length === 1 ? "CITY" : "CITIES"}`;
}
