import type { CollectionEntry } from "astro:content";
import { slugify } from "./slugify";
import { formatDatesAndLength } from "./trip-format";

export interface PinEntry {
  tripSlug: string;
  tripTitle: string;
  cityId: string;
  dateLabel: string;
  year: number;
}

export interface Pin {
  id: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  entries: PinEntry[];
}

export function buildPins(trips: CollectionEntry<"trips">[]): Pin[] {
  const pins = new Map<string, Pin>();

  for (const trip of trips) {
    const dateLabel = formatDatesAndLength(trip.data.start, trip.data.end, trip.data.datesTbd);

    for (const stop of trip.data.stops) {
      const key = slugify(`${stop.city}-${stop.country}`);
      const entry: PinEntry = {
        tripSlug: trip.id,
        tripTitle: trip.data.title,
        cityId: slugify(stop.city),
        dateLabel,
        year: trip.data.start.getUTCFullYear(),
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
