function monthYear(date: Date): string {
  return date
    .toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
    .toUpperCase();
}

// Only the month and year of a trip are shown on the site.
export function formatTripDate(start: Date, datesTbd: boolean): string {
  return datesTbd ? "DATES TBD" : monthYear(start);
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
