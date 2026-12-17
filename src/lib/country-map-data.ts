import type { CollectionEntry } from "astro:content";
import { feature, neighbors as topoNeighbors } from "topojson-client";
import { geoContains, geoBounds } from "d3-geo";
import countriesTopo from "world-atlas/countries-50m.json" with { type: "json" };
import land50Topo from "world-atlas/land-50m.json" with { type: "json" };
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { countries, type Country, type Region } from "../data/countries";

const TONES = ["#6A4C93", "#3B2560", "#9A7BCB", "#52367C"];
const BASE_DOT_FILL = "#E3DAEE";
const REGION_FLAG_FILL = "#2D2438";
const MIN_COUNTRIES_FOR_TAB = 3;

/** The one fixed frame every view renders into (world view's own size); the panel's CSS
 * aspect-ratio matches this exactly, so switching tabs never changes the panel's size. */
export const FRAME_WIDTH = 1120;
export const FRAME_HEIGHT = 408;
const FRAME_ASPECT = FRAME_WIDTH / FRAME_HEIGHT;

/** Target dot pitch (in viewBox units, which equal on-screen px at the desktop frame size),
 * roughly matching the world view's own dot density. */
const REGION_DOT_SPACING = 11;

/** France's and the Netherlands' European mainland only, so French Guiana / the Dutch Caribbean don't shade. */
const MAINLAND_CLIP: Partial<Record<string, [number, number, number, number]>> = {
  france: [-6, 10, 41, 52],
  netherlands: [3, 8, 50, 54],
};

interface ViewConfig {
  id: string;
  tabLabel: string;
  lngMin: number;
  lngMax: number;
  latMax: number;
  latMin: number;
  stepLat: number;
  pxPerDegLat: number;
  dotRadius: number;
  /** 0 = no cos-lat correction (world); otherwise the reference latitude in degrees. */
  cosLatDeg: number;
  multiTone: boolean;
  /** Which countries[].region feeds this tab; undefined = the world view (shows every visited country). */
  region?: Region;
}

interface RegionViewSpec {
  id: string;
  tabLabel: string;
  /** Vertical range, north to south. */
  latMax: number;
  latMin: number;
  /** The view is centred on this longitude; the longitude range is derived from the frame's
   * aspect ratio so the region fills the same fixed frame the world view uses, never growing it. */
  lngCenter: number;
  cosLatDeg: number;
  region: Region;
}

const REGION_SPECS: RegionViewSpec[] = [
  {
    id: "europe",
    tabLabel: "Europe",
    latMax: 61,
    latMin: 34,
    lngCenter: 6,
    cosLatDeg: 48,
    region: "europe",
  },
  {
    id: "caribbean",
    tabLabel: "Caribbean & C. America",
    latMax: 28,
    latMin: 6,
    lngCenter: -76,
    cosLatDeg: 17,
    region: "caribbean",
  },
];

function buildRegionViewConfig(spec: RegionViewSpec): ViewConfig {
  const latSpan = spec.latMax - spec.latMin;
  const cosLat = Math.cos((spec.cosLatDeg * Math.PI) / 180);
  const lonSpan = (FRAME_ASPECT * latSpan) / cosLat;
  // Fixing pxPerDegLat to FRAME_HEIGHT/latSpan makes this view's own viewBox exactly
  // FRAME_WIDTH x FRAME_HEIGHT, matching the world view's frame precisely, not just its ratio.
  const pxPerDegLat = FRAME_HEIGHT / latSpan;
  const stepLat = REGION_DOT_SPACING / pxPerDegLat;

  return {
    id: spec.id,
    tabLabel: spec.tabLabel,
    lngMin: spec.lngCenter - lonSpan / 2,
    lngMax: spec.lngCenter + lonSpan / 2,
    latMax: spec.latMax,
    latMin: spec.latMin,
    stepLat,
    pxPerDegLat,
    dotRadius: 0.325 * REGION_DOT_SPACING, // diameter = 0.65 * spacing, matching the world view's dots
    cosLatDeg: spec.cosLatDeg,
    multiTone: true,
    region: spec.region,
  };
}

const VIEW_CONFIGS: ViewConfig[] = [
  {
    id: "world",
    tabLabel: "World",
    lngMin: -180,
    lngMax: 180,
    latMax: 75,
    latMin: -56,
    stepLat: 2,
    pxPerDegLat: 4,
    dotRadius: 2.6,
    cosLatDeg: 0,
    multiTone: false,
  },
  ...REGION_SPECS.map(buildRegionViewConfig),
];

export interface FlagPlacement {
  dir: "ur" | "ul" | "dr" | "dl";
  stem: number;
}

export interface FlagPin {
  key: string;
  label: string;
  href?: string;
  isRegionTab: boolean;
  targetView?: string;
  xPct: number;
  yPct: number;
  placement: FlagPlacement | null;
}

export interface CountryMapView {
  id: string;
  tabLabel: string;
  width: number;
  height: number;
  dotsSvg: string;
  pins: FlagPin[];
}

export interface CountryMapData {
  views: CountryMapView[];
}

function cacheKey(obj: unknown): string {
  return crypto.createHash("sha1").update(JSON.stringify(obj)).digest("hex");
}

const CACHE_DIR = path.resolve(".cache/country-maps");

function readCache<T>(key: string): T | null {
  try {
    const file = path.join(CACHE_DIR, `${key}.json`);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    // best-effort cache; recompute on any read failure
  }
  return null;
}

function writeCache(key: string, data: unknown): void {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(data));
  } catch {
    // best-effort cache; ignore failures
  }
}

export function getVisitedCountries(trips: CollectionEntry<"trips">[]): Country[] {
  const visitedSlugs = new Set(trips.filter((t) => !t.data.draft).map((t) => t.id));
  return countries.filter((c) => c.stopover || visitedSlugs.has(c.slug));
}

type Geometries = { id?: string | number; properties?: { name?: string } }[];

function buildIsoIndex(geoms: Geometries): Map<string, number> {
  const idx = new Map<string, number>();
  geoms.forEach((g, i) => {
    if (g.id !== undefined) idx.set(String(g.id).padStart(3, "0"), i);
  });
  return idx;
}

function findGeomIndex(
  country: Country,
  geoms: Geometries,
  isoIndex: Map<string, number>
): number | undefined {
  const byIso = isoIndex.get(country.iso);
  if (byIso !== undefined) return byIso;
  const byName = geoms.findIndex(
    (g) => g.properties?.name?.toLowerCase() === country.name.toLowerCase()
  );
  return byName >= 0 ? byName : undefined;
}

/** Colour visited countries so no two bordering ones share a tone (computed once, globally). */
function colorCountries(
  visited: Country[],
  geomIndexBySlug: Map<string, number>,
  neighborsByIndex: number[][]
): Map<string, number> {
  const tone = new Map<string, number>();
  const slugByGeomIndex = new Map<number, string>();
  for (const c of visited) {
    const gi = geomIndexBySlug.get(c.slug);
    if (gi !== undefined) slugByGeomIndex.set(gi, c.slug);
  }

  for (const c of visited) {
    const gi = geomIndexBySlug.get(c.slug);
    const neighborIdxs = gi !== undefined ? (neighborsByIndex[gi] ?? []) : [];
    const used = new Set<number>();
    for (const ni of neighborIdxs) {
      const neighborSlug = slugByGeomIndex.get(ni);
      if (neighborSlug && tone.has(neighborSlug)) used.add(tone.get(neighborSlug)!);
    }
    let k = 0;
    while (used.has(k)) k++;
    tone.set(c.slug, k);
  }
  return tone;
}

interface RawView {
  svg: string;
  width: number;
  height: number;
  pins: { slug: string; name: string; xPct: number; yPct: number }[];
}

function buildRawView(
  view: ViewConfig,
  visitedForView: Country[],
  geomIndexBySlug: Map<string, number>,
  countryFeatures: GeoJSON.Feature[],
  land: GeoJSON.Feature | GeoJSON.FeatureCollection,
  tone: Map<string, number>
): RawView {
  const { lngMin, lngMax, latMax, latMin, stepLat, pxPerDegLat, dotRadius, multiTone } = view;
  const cosLat = view.cosLatDeg === 0 ? 1 : Math.cos((view.cosLatDeg * Math.PI) / 180);
  const stepLon = stepLat / cosLat;
  const W = (lngMax - lngMin) * cosLat * pxPerDegLat;
  const H = (latMax - latMin) * pxPerDegLat;
  const x = (lo: number) => (lo - lngMin) * cosLat * pxPerDegLat;
  const y = (la: number) => (latMax - la) * pxPerDegLat;

  const bboxes = new Map<string, ReturnType<typeof geoBounds>>();
  for (const c of visitedForView) {
    const gi = geomIndexBySlug.get(c.slug);
    if (gi !== undefined) bboxes.set(c.slug, geoBounds(countryFeatures[gi]));
  }

  function inCountry(c: Country, lo: number, la: number): boolean {
    const clip = MAINLAND_CLIP[c.slug];
    if (clip && (lo < clip[0] || lo > clip[1] || la < clip[2] || la > clip[3])) return false;
    const gi = geomIndexBySlug.get(c.slug);
    if (gi === undefined) return false;
    return geoContains(countryFeatures[gi], [lo, la]);
  }

  const base: string[] = [];
  const hot = new Map<string, string[]>();

  for (let la = latMax - stepLat / 2; la > latMin; la -= stepLat) {
    for (let lo = lngMin + stepLon / 2; lo < lngMax; lo += stepLon) {
      if (!geoContains(land, [lo, la])) continue;
      let matched: Country | undefined;
      for (const c of visitedForView) {
        const b = bboxes.get(c.slug);
        if (!b) continue;
        if (lo < b[0][0] - 0.5 || lo > b[1][0] + 0.5 || la < b[0][1] - 0.5 || la > b[1][1] + 0.5) {
          continue;
        }
        if (inCountry(c, lo, la)) {
          matched = c;
          break;
        }
      }
      const circle = `<circle cx="${x(lo).toFixed(1)}" cy="${y(la).toFixed(1)}" r="${dotRadius}"/>`;
      if (matched) {
        const arr = hot.get(matched.slug) ?? [];
        arr.push(circle);
        hot.set(matched.slug, arr);
      } else {
        base.push(circle);
      }
    }
  }

  // Tiny countries (Aruba, Curaçao, Antigua, ...) can miss every grid point at coarser
  // zooms; give them one dot at the nearest grid point to their pin so they always shade.
  for (const c of visitedForView) {
    const [la, lo] = c.pin;
    if (lo < lngMin || lo > lngMax || la < latMin || la > latMax) continue;
    if (!hot.has(c.slug)) {
      const gLa =
        latMax - stepLat / 2 - Math.round((latMax - stepLat / 2 - la) / stepLat) * stepLat;
      const gLo =
        lngMin + stepLon / 2 + Math.round((lo - lngMin - stepLon / 2) / stepLon) * stepLon;
      hot.set(c.slug, [
        `<circle cx="${x(gLo).toFixed(1)}" cy="${y(gLa).toFixed(1)}" r="${dotRadius}"/>`,
      ]);
    }
  }

  const groups = [...hot.entries()]
    .map(([slug, circles]) => {
      const fill = multiTone ? TONES[tone.get(slug) ?? 0] : "#6A4C93";
      return `<g fill="${fill}">${circles.join("")}</g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" preserveAspectRatio="none" role="presentation" aria-hidden="true" focusable="false"><g fill="${BASE_DOT_FILL}">${base.join("")}</g>${groups}</svg>`;

  const pins = visitedForView
    .filter((c) => {
      const [la, lo] = c.pin;
      return lo >= lngMin && lo <= lngMax && la >= latMin && la <= latMax;
    })
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      xPct: (x(c.pin[1]) / W) * 100,
      yPct: (y(c.pin[0]) / H) * 100,
    }));

  return { svg, width: W, height: H, pins };
}

interface PlacementInput {
  key: string;
  label: string;
  xPct: number;
  yPct: number;
}

/** Greedy flag placement: most-crowded pins first; try 3 stem lengths x 4 directions. */
function computeFlagPlacements(
  pins: PlacementInput[],
  width: number,
  height: number
): Map<string, FlagPlacement | null> {
  const DW = FRAME_WIDTH;
  const DH = (FRAME_WIDTH * height) / width;

  const items = pins.map((p) => ({
    ...p,
    x: (p.xPct / 100) * DW,
    y: (p.yPct / 100) * DH,
  }));

  function fw(label: string): number {
    return label.length * 7.5 + 26;
  }

  type Box = [number, number, number, number];
  const pinBoxes: Box[] = items.map((p) => [p.x - 9, p.y - 9, p.x + 9, p.y + 9]);
  const placed: Box[] = [];
  const result = new Map<string, FlagPlacement | null>();

  function ok(b: Box): boolean {
    if (b[0] < 4 || b[2] > DW - 4 || b[1] < 4 || b[3] > DH - 4) return false;
    for (const o of [...placed, ...pinBoxes]) {
      if (b[0] < o[2] + 3 && b[2] > o[0] - 3 && b[1] < o[3] + 3 && b[3] > o[1] - 3) return false;
    }
    return true;
  }

  function crowd(p: (typeof items)[number]): number {
    return items.filter((q) => q !== p && Math.abs(q.x - p.x) < 120 && Math.abs(q.y - p.y) < 60)
      .length;
  }

  const ordered = [...items].sort((a, b) => crowd(b) - crowd(a));
  const DIRS = ["ur", "ul", "dr", "dl"] as const;

  for (const p of ordered) {
    const w = fw(p.label);
    let got: { dir: (typeof DIRS)[number]; stem: number; box: Box } | null = null;

    for (const stem of [26, 46, 66]) {
      for (const dir of DIRS) {
        const box: Box =
          dir === "ur"
            ? [p.x, p.y - stem - 21, p.x + w, p.y - stem]
            : dir === "ul"
              ? [p.x - w, p.y - stem - 21, p.x, p.y - stem]
              : dir === "dr"
                ? [p.x, p.y + stem, p.x + w, p.y + stem + 21]
                : [p.x - w, p.y + stem, p.x, p.y + stem + 21];
        if (ok(box)) {
          got = { dir, stem, box };
          break;
        }
      }
      if (got) break;
    }

    if (got) {
      placed.push(got.box);
      result.set(p.key, { dir: got.dir, stem: got.stem });
    } else {
      result.set(p.key, null);
    }
  }

  return result;
}

export function buildCountryMapData(trips: CollectionEntry<"trips">[]): CountryMapData {
  const visited = getVisitedCountries(trips);

  const topo = countriesTopo as unknown as { objects: { countries: { geometries: Geometries } } };
  const geoms = topo.objects.countries.geometries;
  const countryFeatures = feature(
    countriesTopo as never,
    (countriesTopo as unknown as { objects: { countries: unknown } }).objects.countries
  ) as unknown as { features: GeoJSON.Feature[] };
  const land = feature(
    land50Topo as never,
    (land50Topo as unknown as { objects: { land: unknown } }).objects.land
  ) as unknown as GeoJSON.Feature;
  const neighborsByIndex = topoNeighbors(geoms as never) as unknown as number[][];

  const isoIndex = buildIsoIndex(geoms);
  const geomIndexBySlug = new Map<string, number>();
  for (const c of countries) {
    const gi = findGeomIndex(c, geoms, isoIndex);
    if (gi !== undefined) geomIndexBySlug.set(c.slug, gi);
  }

  const tone = colorCountries(visited, geomIndexBySlug, neighborsByIndex);

  const regionCounts = new Map<Region, number>();
  for (const c of visited) regionCounts.set(c.region, (regionCounts.get(c.region) ?? 0) + 1);

  const activeTabs = VIEW_CONFIGS.filter(
    (v) => v.region === undefined || (regionCounts.get(v.region) ?? 0) >= MIN_COUNTRIES_FOR_TAB
  );
  const activeRegions = new Set(activeTabs.filter((v) => v.region).map((v) => v.region));

  const views: CountryMapView[] = [];

  for (const view of activeTabs) {
    const dataKey = {
      view,
      visited: visited.map((c) => ({ slug: c.slug, iso: c.iso, pin: c.pin, region: c.region })),
      tone: [...tone.entries()],
      geomCount: geoms.length,
    };
    const key = cacheKey(dataKey);
    const cached = readCache<RawView>(key);

    const visitedForView = view.region ? visited.filter((c) => c.region === view.region) : visited;

    let raw = cached;
    if (!raw) {
      const start = Date.now();
      console.log(
        `[country-map] building "${view.id}" view (no cache yet, this can take a while)…`
      );
      raw = buildRawView(
        view,
        visitedForView,
        geomIndexBySlug,
        countryFeatures.features,
        land,
        tone
      );
      console.log(
        `[country-map] "${view.id}" view done in ${((Date.now() - start) / 1000).toFixed(1)}s`
      );
      writeCache(key, raw);
    }

    const placementInputs: PlacementInput[] = raw.pins
      .filter((p) => {
        const country = countries.find((c) => c.slug === p.slug)!;
        // Stopover countries are shaded but have no trip page to link a flag to.
        if (country.stopover) return false;
        return view.region || !activeRegions.has(country.region);
      })
      .map((p) => ({ key: p.slug, label: p.name.toUpperCase(), xPct: p.xPct, yPct: p.yPct }));

    // World view: collapse each active region into one region pin at the projected centroid
    // of that region's country pins, instead of showing its countries individually.
    if (!view.region) {
      for (const regionView of activeTabs) {
        if (!regionView.region) continue;
        const regionCountries = visited.filter((c) => c.region === regionView.region);
        const meanLat = regionCountries.reduce((s, c) => s + c.pin[0], 0) / regionCountries.length;
        const meanLng = regionCountries.reduce((s, c) => s + c.pin[1], 0) / regionCountries.length;
        // World view has no cos-lat correction (cosLatDeg: 0), so this is a plain linear map.
        const xPct = ((meanLng - view.lngMin) / (view.lngMax - view.lngMin)) * 100;
        const yPct = ((view.latMax - meanLat) / (view.latMax - view.latMin)) * 100;
        placementInputs.push({
          key: `region:${regionView.id}`,
          label: `${regionView.tabLabel.toUpperCase()} · ${regionCountries.length} ›`,
          xPct,
          yPct,
        });
      }
    }

    const placements = computeFlagPlacements(placementInputs, raw.width, raw.height);

    const pins: FlagPin[] = placementInputs
      .map((p) => {
        const isRegion = p.key.startsWith("region:");
        return {
          key: p.key,
          label: p.label,
          href: isRegion ? undefined : `/travel/${p.key}`,
          isRegionTab: isRegion,
          targetView: isRegion ? p.key.slice("region:".length) : undefined,
          xPct: p.xPct,
          yPct: p.yPct,
          placement: placements.get(p.key) ?? null,
        };
      })
      .sort((a, b) => a.xPct - b.xPct);

    views.push({
      id: view.id,
      tabLabel: view.tabLabel,
      width: raw.width,
      height: raw.height,
      dotsSvg: raw.svg,
      pins,
    });
  }

  return { views };
}

export { REGION_FLAG_FILL };
