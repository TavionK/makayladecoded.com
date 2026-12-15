import { feature } from "topojson-client";
import { geoContains } from "d3-geo";
import land110Topo from "world-atlas/land-110m.json" with { type: "json" };
import land50Topo from "world-atlas/land-50m.json" with { type: "json" };
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

type LandResolution = "110m" | "50m";
// topojson-client's types don't know about arbitrary TopoJSON objects' shapes.
type GeoFeature = ReturnType<typeof feature>;

let land110Feature: GeoFeature | undefined;
let land50Feature: GeoFeature | undefined;

function getLandFeature(resolution: LandResolution): GeoFeature {
  if (resolution === "110m") {
    land110Feature ??= feature(
      land110Topo as never,
      (land110Topo as unknown as { objects: { land: never } }).objects.land
    );
    return land110Feature;
  }
  land50Feature ??= feature(
    land50Topo as never,
    (land50Topo as unknown as { objects: { land: never } }).objects.land
  );
  return land50Feature;
}

const CACHE_DIR = path.resolve(".cache/dot-maps");

function cacheKey(obj: unknown): string {
  return crypto.createHash("sha1").update(JSON.stringify(obj)).digest("hex");
}

function readCache<T>(key: string): T | null {
  try {
    const file = path.join(CACHE_DIR, `${key}.json`);
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
    }
  } catch {
    // best-effort cache; fall through and recompute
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

export interface GeoBounds {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

/** A dot's position as a 0..1 fraction of the bounds (equirectangular within the bbox). */
export interface Dot {
  xFrac: number;
  yFrac: number;
}

export interface DotGridParams extends GeoBounds {
  resolution: LandResolution;
  /** Degrees of latitude per grid row. */
  latStepDeg: number;
  /** Widen the longitude step by 1/cos(midLat) so ground spacing reads as square, not stretched. */
  correctForLatitude: boolean;
}

export function buildDotGrid(params: DotGridParams): Dot[] {
  const key = cacheKey({ kind: "grid", ...params });
  const cached = readCache<Dot[]>(key);
  if (cached) return cached;

  const start = Date.now();
  console.log(
    `[dot-map] building a ${params.resolution} dot grid (no cache yet, this can take a while)…`
  );

  const land = getLandFeature(params.resolution);
  const { minLng, maxLng, minLat, maxLat, latStepDeg, correctForLatitude } = params;
  const midLat = (minLat + maxLat) / 2;
  const lngStepDeg = correctForLatitude
    ? latStepDeg / Math.max(Math.cos((midLat * Math.PI) / 180), 0.15)
    : latStepDeg;

  const dots: Dot[] = [];
  for (let lat = maxLat; lat >= minLat; lat -= latStepDeg) {
    for (let lng = minLng; lng < maxLng; lng += lngStepDeg) {
      if (geoContains(land, [lng, lat])) {
        dots.push({
          xFrac: (lng - minLng) / (maxLng - minLng),
          yFrac: (maxLat - lat) / (maxLat - minLat),
        });
      }
    }
  }

  console.log(`[dot-map] grid done in ${((Date.now() - start) / 1000).toFixed(1)}s`);
  writeCache(key, dots);
  return dots;
}

/** Project a lng/lat point to a 0..1 fraction within the given bounds (same formula dots use). */
export function project(
  lng: number,
  lat: number,
  bounds: GeoBounds
): { xFrac: number; yFrac: number } {
  return {
    xFrac: (lng - bounds.minLng) / (bounds.maxLng - bounds.minLng),
    yFrac: (bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat),
  };
}

/** Inline <svg> source for a dot layer, sized to a viewBox of width x height user units. */
export function dotsToSvgMarkup(
  dots: Dot[],
  width: number,
  height: number,
  fill: string,
  spacingPx: number
): string {
  const r = (spacingPx * 0.65) / 2; // diameter = 0.65 * spacing, matching the mockup's world-dots.svg
  const circles = dots
    .map(
      (d) =>
        `<circle cx="${(d.xFrac * width).toFixed(1)}" cy="${(d.yFrac * height).toFixed(1)}" r="${r.toFixed(2)}"/>`
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="presentation" aria-hidden="true" focusable="false"><g fill="${fill}">${circles}</g></svg>`;
}

/** Expand a lng/lat bounding box of stops by a padding fraction, with a minimum degree floor. */
export function padBounds(
  points: { lat: number; lng: number }[],
  paddingFraction: number,
  minDeg: number
): GeoBounds {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  let minLat = Math.min(...lats);
  let maxLat = Math.max(...lats);
  let minLng = Math.min(...lngs);
  let maxLng = Math.max(...lngs);

  const padLat = Math.max((maxLat - minLat) * paddingFraction, minDeg);
  const padLng = Math.max((maxLng - minLng) * paddingFraction, minDeg);

  minLat -= padLat;
  maxLat += padLat;
  minLng -= padLng;
  maxLng += padLng;

  return { minLng, maxLng, minLat, maxLat };
}
