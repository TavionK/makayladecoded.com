import type { CollectionEntry } from "astro:content";
import { slugify } from "./slugify";
import { formatDatesAndLength } from "./trip-format";
import { buildDotGrid, dotsToSvgMarkup, padBounds, project, type GeoBounds } from "./dot-map";

const SCALE_PX_PER_DEGREE = 4;
const DOT_FILL = "#D9CCEA";
const CLUSTER_THRESHOLD_PCT = 2.5;
const FAN_RADIUS_PCT = 3.2;

const WORLD_BOUNDS: GeoBounds = { minLng: -180, maxLng: 180, minLat: -56, maxLat: 75 };
const EUROPE_BOUNDS: GeoBounds = { minLng: -12, maxLng: 28, minLat: 35, maxLat: 60 };

export interface TripCityRef {
  cityId: string;
  city: string;
}

export interface PinEntry {
  tripSlug: string;
  tripTitle: string;
  cityId: string;
  dateLabel: string;
  monthYearLabel: string;
  year: number;
  tripCities: TripCityRef[];
}

export interface Pin {
  id: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  entries: PinEntry[];
}

export interface PositionedPin extends Pin {
  xFrac: number;
  yFrac: number;
}

export interface FannedPin extends PositionedPin {
  fanXFrac: number;
  fanYFrac: number;
}

export type MapNode =
  | { kind: "pin"; id: string; pin: PositionedPin; xFrac: number; yFrac: number }
  | {
      kind: "cluster";
      id: string;
      pins: PositionedPin[];
      xFrac: number;
      yFrac: number;
      zoomTo: string;
      label: string;
    }
  | { kind: "fanned"; id: string; pins: FannedPin[]; xFrac: number; yFrac: number };

function sortWestToEast<T extends { xFrac: number }>(nodes: T[]): T[] {
  return [...nodes].sort((a, b) => a.xFrac - b.xFrac);
}

export interface MapView {
  id: string;
  label: string;
  parentId: string | null;
  bounds: GeoBounds;
  viewBoxWidth: number;
  viewBoxHeight: number;
  dotsSvg: string;
  nodes: MapNode[];
}

export interface TravelMapData {
  rootId: string;
  views: Record<string, MapView>;
}

function monthShort(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
}

export function buildPins(trips: CollectionEntry<"trips">[]): Pin[] {
  const pins = new Map<string, Pin>();

  for (const trip of trips) {
    const dateLabel = formatDatesAndLength(trip.data.start, trip.data.end, trip.data.datesTbd);
    const monthYearLabel = trip.data.datesTbd
      ? "DATES TBD"
      : `${monthShort(trip.data.start).toUpperCase()} ${trip.data.start.getUTCFullYear()}`;
    const tripCities: TripCityRef[] = trip.data.stops.map((s) => ({
      cityId: slugify(s.city),
      city: s.city,
    }));

    for (const stop of trip.data.stops) {
      const key = slugify(`${stop.city}-${stop.country}`);
      const entry: PinEntry = {
        tripSlug: trip.id,
        tripTitle: trip.data.title,
        cityId: slugify(stop.city),
        dateLabel,
        monthYearLabel,
        year: trip.data.start.getUTCFullYear(),
        tripCities,
      };

      const existing = pins.get(key);
      if (existing) {
        existing.entries.push(entry);
      } else {
        pins.set(key, {
          id: key,
          city: stop.city,
          country: stop.country,
          lat: stop.lat,
          lng: stop.lng,
          entries: [entry],
        });
      }
    }
  }

  return [...pins.values()];
}

function distancePct(
  a: { xFrac: number; yFrac: number },
  b: { xFrac: number; yFrac: number }
): number {
  const dx = (a.xFrac - b.xFrac) * 100;
  const dy = (a.yFrac - b.yFrac) * 100;
  return Math.sqrt(dx * dx + dy * dy);
}

function clusterByDistance<T extends { xFrac: number; yFrac: number }>(
  items: T[],
  thresholdPct: number
): T[][] {
  let clusters: T[][] = items.map((i) => [i]);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const overlaps = clusters[i].some((p) =>
          clusters[j].some((q) => distancePct(p, q) < thresholdPct)
        );
        if (overlaps) {
          clusters[i] = clusters[i].concat(clusters[j]);
          clusters.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return clusters;
}

function centroid(pins: PositionedPin[]): { xFrac: number; yFrac: number } {
  const xFrac = pins.reduce((s, p) => s + p.xFrac, 0) / pins.length;
  const yFrac = pins.reduce((s, p) => s + p.yFrac, 0) / pins.length;
  return { xFrac, yFrac };
}

function clusterLabel(pins: Pin[]): string {
  const countries = [...new Set(pins.map((p) => p.country))];
  if (countries.length === 1)
    return `${countries[0]}: ${pins.length} ${pins.length === 1 ? "city" : "cities"}`;
  return `${pins.length} nearby cities`;
}

function fanOut(pins: PositionedPin[]): FannedPin[] {
  const { xFrac: cx, yFrac: cy } = centroid(pins);
  const radiusFrac = FAN_RADIUS_PCT / 100;
  return pins.map((pin, i) => {
    const angle = (2 * Math.PI * i) / pins.length - Math.PI / 2;
    return {
      ...pin,
      fanXFrac: cx + Math.cos(angle) * radiusFrac,
      fanYFrac: cy + Math.sin(angle) * radiusFrac,
    };
  });
}

function inBounds(pin: Pin, bounds: GeoBounds): boolean {
  return (
    pin.lng >= bounds.minLng &&
    pin.lng <= bounds.maxLng &&
    pin.lat >= bounds.minLat &&
    pin.lat <= bounds.maxLat
  );
}

function buildDotsSvgForBounds(
  bounds: GeoBounds,
  latStepDeg: number,
  correctForLatitude: boolean,
  resolution: "110m" | "50m",
  fill: string
): { svg: string; width: number; height: number } {
  const width = (bounds.maxLng - bounds.minLng) * SCALE_PX_PER_DEGREE;
  const height = (bounds.maxLat - bounds.minLat) * SCALE_PX_PER_DEGREE;
  const dots = buildDotGrid({ ...bounds, resolution, latStepDeg, correctForLatitude });
  const spacingPx = latStepDeg * SCALE_PX_PER_DEGREE;
  const svg = dotsToSvgMarkup(dots, width, height, fill, spacingPx);
  return { svg, width, height };
}

function autoFitLatStep(bounds: GeoBounds, targetDotsAcross: number): number {
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const cos = Math.max(Math.cos((midLat * Math.PI) / 180), 0.15);
  const lngSpan = bounds.maxLng - bounds.minLng;
  return (lngSpan * cos) / targetDotsAcross;
}

function buildAutoFitView(
  id: string,
  label: string,
  parentId: string | null,
  groupPins: Pin[]
): MapView {
  const bounds = padBounds(groupPins, 0.3, 1.5);
  const latStepDeg = autoFitLatStep(bounds, 50);
  const { svg, width, height } = buildDotsSvgForBounds(bounds, latStepDeg, true, "50m", DOT_FILL);

  const positioned: PositionedPin[] = groupPins.map((p) => ({
    ...p,
    ...project(p.lng, p.lat, bounds),
  }));

  const subClusters = clusterByDistance(positioned, CLUSTER_THRESHOLD_PCT);
  const nodes: MapNode[] = sortWestToEast(
    subClusters.map((group, i) => {
      if (group.length === 1) {
        return {
          kind: "pin" as const,
          id: `${id}-pin-${i}`,
          pin: group[0],
          xFrac: group[0].xFrac,
          yFrac: group[0].yFrac,
        };
      }
      const fanned = fanOut(group);
      const { xFrac, yFrac } = centroid(group);
      return { kind: "fanned" as const, id: `${id}-fan-${i}`, pins: fanned, xFrac, yFrac };
    })
  );

  return {
    id,
    label,
    parentId,
    bounds,
    viewBoxWidth: width,
    viewBoxHeight: height,
    dotsSvg: svg,
    nodes,
  };
}

export function buildTravelMapData(trips: CollectionEntry<"trips">[]): TravelMapData {
  const allPins = buildPins(trips);
  const views: Record<string, MapView> = {};

  // --- World view ---
  const worldPositioned: PositionedPin[] = allPins.map((p) => ({
    ...p,
    ...project(p.lng, p.lat, WORLD_BOUNDS),
  }));
  const worldClusters = clusterByDistance(worldPositioned, CLUSTER_THRESHOLD_PCT);

  const {
    svg: worldSvg,
    width: worldW,
    height: worldH,
  } = buildDotsSvgForBounds(WORLD_BOUNDS, 2, false, "110m", DOT_FILL);

  const worldNodes: MapNode[] = [];
  let autoFitCounter = 0;
  let worldNodeCounter = 0;

  for (const group of worldClusters) {
    const nodeId = `world-node-${worldNodeCounter++}`;
    if (group.length === 1) {
      const p = group[0];
      worldNodes.push({ kind: "pin", id: nodeId, pin: p, xFrac: p.xFrac, yFrac: p.yFrac });
      continue;
    }

    const allInEurope = group.every((p) => inBounds(p, EUROPE_BOUNDS));
    const { xFrac, yFrac } = centroid(group);

    if (allInEurope) {
      worldNodes.push({
        kind: "cluster",
        id: nodeId,
        pins: group,
        xFrac,
        yFrac,
        zoomTo: "europe",
        label: clusterLabel(group),
      });
    } else {
      const groupId = `autofit-${autoFitCounter++}`;
      const label =
        group[0].country === group[group.length - 1].country
          ? group[0].country
          : clusterLabel(group);
      views[groupId] = buildAutoFitView(groupId, label, "world", group);
      worldNodes.push({
        kind: "cluster",
        id: nodeId,
        pins: group,
        xFrac,
        yFrac,
        zoomTo: groupId,
        label: clusterLabel(group),
      });
    }
  }

  views.world = {
    id: "world",
    label: "World",
    parentId: null,
    bounds: WORLD_BOUNDS,
    viewBoxWidth: worldW,
    viewBoxHeight: worldH,
    dotsSvg: worldSvg,
    nodes: sortWestToEast(worldNodes),
  };

  // --- Europe view: everyone inside the Europe bbox, re-clustered at this zoom ---
  const europePins = allPins.filter((p) => inBounds(p, EUROPE_BOUNDS));
  if (europePins.length > 0) {
    const europePositioned: PositionedPin[] = europePins.map((p) => ({
      ...p,
      ...project(p.lng, p.lat, EUROPE_BOUNDS),
    }));
    const europeClusters = clusterByDistance(europePositioned, CLUSTER_THRESHOLD_PCT);

    const {
      svg: europeSvg,
      width: europeW,
      height: europeH,
    } = buildDotsSvgForBounds(EUROPE_BOUNDS, 0.6, false, "50m", DOT_FILL);

    const europeNodes: MapNode[] = [];
    let europeNodeCounter = 0;
    for (const group of europeClusters) {
      const nodeId = `europe-node-${europeNodeCounter++}`;
      if (group.length === 1) {
        const p = group[0];
        europeNodes.push({ kind: "pin", id: nodeId, pin: p, xFrac: p.xFrac, yFrac: p.yFrac });
        continue;
      }
      const groupId = `autofit-${autoFitCounter++}`;
      const label =
        group[0].country === group[group.length - 1].country
          ? group[0].country
          : clusterLabel(group);
      views[groupId] = buildAutoFitView(groupId, label, "europe", group);
      const { xFrac, yFrac } = centroid(group);
      europeNodes.push({
        kind: "cluster",
        id: nodeId,
        pins: group,
        xFrac,
        yFrac,
        zoomTo: groupId,
        label: clusterLabel(group),
      });
    }

    views.europe = {
      id: "europe",
      label: "Europe",
      parentId: "world",
      bounds: EUROPE_BOUNDS,
      viewBoxWidth: europeW,
      viewBoxHeight: europeH,
      dotsSvg: europeSvg,
      nodes: sortWestToEast(europeNodes),
    };
  }

  return { rootId: "world", views };
}
