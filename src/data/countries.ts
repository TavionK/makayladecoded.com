export type Region = "caribbean" | "europe" | "world";

export interface Country {
  name: string;
  slug: string;
  /** ISO 3166-1 numeric, as a 3-digit string (matches world-atlas's country ids). */
  iso: string;
  region: Region;
  /** A point inside the country where its pin sits: [lat, lng]. */
  pin: [number, number];
  /** Visited only as a stopover: shaded on the map, but no trip page and no flag. */
  stopover?: boolean;
}

export const countries: Country[] = [
  {
    name: "Antigua and Barbuda",
    slug: "antigua-and-barbuda",
    iso: "028",
    region: "caribbean",
    pin: [17.07, -61.8],
  },
  { name: "Aruba", slug: "aruba", iso: "533", region: "caribbean", pin: [12.52, -69.97] },
  { name: "The Bahamas", slug: "the-bahamas", iso: "044", region: "caribbean", pin: [24.6, -77.6] },
  { name: "Belize", slug: "belize", iso: "084", region: "caribbean", pin: [17.2, -88.7] },
  { name: "Colombia", slug: "colombia", iso: "170", region: "caribbean", pin: [9.6, -74.9] },
  { name: "Costa Rica", slug: "costa-rica", iso: "188", region: "caribbean", pin: [9.95, -84.1] },
  { name: "Curaçao", slug: "curacao", iso: "531", region: "caribbean", pin: [12.17, -68.97] },
  {
    name: "Dominican Republic",
    slug: "dominican-republic",
    iso: "214",
    region: "caribbean",
    pin: [18.85, -70.4],
  },
  { name: "Guatemala", slug: "guatemala", iso: "320", region: "caribbean", pin: [15.5, -90.3] },
  { name: "Jamaica", slug: "jamaica", iso: "388", region: "caribbean", pin: [18.12, -77.3] },
  {
    name: "Puerto Rico",
    slug: "puerto-rico",
    iso: "630",
    region: "caribbean",
    pin: [18.22, -66.5],
  },
  { name: "Austria", slug: "austria", iso: "040", region: "europe", pin: [47.6, 14.1] },
  { name: "Belgium", slug: "belgium", iso: "056", region: "europe", pin: [50.6, 4.6] },
  { name: "Czechia", slug: "czechia", iso: "203", region: "europe", pin: [49.8, 15.4] },
  { name: "France", slug: "france", iso: "250", region: "europe", pin: [46.7, 2.4] },
  { name: "Germany", slug: "germany", iso: "276", region: "europe", pin: [51.1, 10.3] },
  { name: "Hungary", slug: "hungary", iso: "348", region: "europe", pin: [47.2, 19.4] },
  { name: "Ireland", slug: "ireland", iso: "372", region: "europe", pin: [53.2, -8.0] },
  { name: "Netherlands", slug: "netherlands", iso: "528", region: "europe", pin: [52.25, 5.6] },
  { name: "Portugal", slug: "portugal", iso: "620", region: "europe", pin: [39.7, -8.1] },
  { name: "Slovakia", slug: "slovakia", iso: "703", region: "europe", pin: [48.75, 19.6] },
  { name: "Spain", slug: "spain", iso: "724", region: "europe", pin: [40.2, -3.6] },
  { name: "Switzerland", slug: "switzerland", iso: "756", region: "europe", pin: [46.8, 8.2] },
  {
    name: "United Kingdom",
    slug: "united-kingdom",
    iso: "826",
    region: "europe",
    pin: [52.7, -1.6],
  },
  { name: "Canada", slug: "canada", iso: "124", region: "world", pin: [56.0, -98.0] },
  { name: "Mexico", slug: "mexico", iso: "484", region: "world", pin: [23.8, -102.5] },
  { name: "Morocco", slug: "morocco", iso: "504", region: "world", pin: [31.8, -7.1] },
  { name: "Thailand", slug: "thailand", iso: "764", region: "world", pin: [15.3, 101.0] },
  {
    name: "Turkey",
    slug: "turkey",
    iso: "792",
    region: "world",
    pin: [39.0, 35.0],
    stopover: true,
  },
];

export const countryBySlug = new Map(countries.map((c) => [c.slug, c]));
