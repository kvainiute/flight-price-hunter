import { tool } from "ai";
import { z } from "zod";
import { distanceKm, isExotic, placeName, tierForDistance } from "../geo";
import type { Tier, Preferences } from "../preferences";
import { effectivePrice, median, monthsAhead, nightsBetween, percentile } from "../pricing";
import { fareKey, getRouteHistory } from "../history";
import { getGroundTransfer } from "../transfers";
import { isSampleMode, pricesForDates, type Fare } from "../travelpayouts/client";

export type TripOption = {
  optionId: string;
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  nights: number;
  fare: number;
  stops: number;
  usualPrice: number;
  usualPriceBasis: "history" | "snapshot";
  firstSeenPrice: number | null;
  firstSeenOn: string | null;
  priceDropPct: number | null;
  exotic: boolean;
  tierMedianFare: number;
  transferCost: number;
  transferHours: number;
  stopPenalty: number;
  effectivePrice: number;
  isRouteDeal: boolean;
  beatsSimilarTrips: boolean;
  isDeal: boolean;
  bookingUrl: string;
};

type DestinationSummary = {
  destination: string;
  place: string;
  distanceKm: number;
  tier: Tier;
  exotic: boolean;
  cheapestFare: number;
  stops: number;
  departDate: string;
  returnDate: string;
};

const MIN_PEER_GROUP = 5;
const EXOTIC_SHORTLIST = [0, 2, 3, 5];

const airportCode = z.string().length(3).toUpperCase().describe("IATA code, for example LIS");

export function createTools(prefs: Preferences, now: Date) {
  const months = monthsAhead(now, prefs.searchWindowMonths);
  const options = new Map<string, TripOption>();
  const anywhereByOrigin = new Map<string, Promise<DestinationSummary[]>>();

  async function faresForWindow(origin: string, destination?: string): Promise<Fare[]> {
    const today = now.toISOString().slice(0, 10);
    const perMonth = await Promise.all(months.map((month) => pricesForDates({ origin, destination, month })));
    return perMonth.flat().filter((f) => f.departDate > today);
  }

  function anywhere(origin: string): Promise<DestinationSummary[]> {
    let pending = anywhereByOrigin.get(origin);
    if (!pending) {
      pending = (async () => {
        const cheapest = new Map<string, Fare>();
        for (const fare of await faresForWindow(origin)) {
          const best = cheapest.get(fare.destination);
          if (!best || fare.price < best.price) cheapest.set(fare.destination, fare);
        }
        const summaries: DestinationSummary[] = [];
        for (const fare of cheapest.values()) {
          const km = await distanceKm(origin, fare.destination);
          if (km === undefined) continue;
          summaries.push({
            destination: fare.destination,
            place: await placeName(fare.destination),
            distanceKm: km,
            tier: tierForDistance(km, prefs),
            exotic: await isExotic(fare.destination),
            cheapestFare: fare.price,
            stops: fare.stops,
            departDate: fare.departDate,
            returnDate: fare.returnDate,
          });
        }
        return summaries;
      })();
      anywhereByOrigin.set(origin, pending);
    }
    return pending;
  }

  // Exotic routes are compared with other exotic routes of the same tier, so a Canary Islands fare cannot sink a Bangkok one.
  async function similarTripsMedian(origin: string, tier: Tier, exotic: boolean): Promise<number> {
    const inTier = (await anywhere(origin)).filter((s) => s.tier === tier);
    const peers = inTier.filter((s) => s.exotic === exotic);
    return median((peers.length >= MIN_PEER_GROUP ? peers : inTier).map((s) => s.cheapestFare));
  }

  const transferFor = (airport: string) => getGroundTransfer(prefs.homeCity.name, prefs.homeCity.airport, airport);

  return {
    options,
    tools: {
      getGroundTransfer: tool({
        description:
          "Cost in EUR and travel time in hours from the user's home city to an origin airport by bus or train. " +
          "Zero for the home airport. Results are cached for 30 days.",
        inputSchema: z.object({ airport: airportCode }),
        execute: async ({ airport }) => transferFor(airport),
      }),

      searchCheapest: tool({
        description:
          "Cheapest return fares from one origin airport across the whole search window. Without a destination it searches " +
          "anywhere and returns the destinations that are cheapest relative to similar-length trips from that origin. " +
          "Prices are cached Aviasales data from the last ~48 hours, not live quotes.",
        inputSchema: z.object({
          origin: airportCode,
          destination: airportCode.optional().describe("Omit to search anywhere"),
        }),
        execute: async ({ origin, destination }) => {
          const summaries = (await anywhere(origin)).filter((s) => !destination || s.destination === destination);
          const ranked = (
            await Promise.all(
              summaries.map(async (s) => {
                const tierMedianFare = await similarTripsMedian(origin, s.tier, s.exotic);
                return {
                  ...s,
                  tierMedianFare: Math.round(tierMedianFare),
                  pctBelowTierMedian: Math.round((1 - s.cheapestFare / tierMedianFare) * 100),
                };
              }),
            )
          ).sort((a, b) => b.pctBelowTierMedian - a.pctBelowTierMedian);
          const top = ranked.slice(0, 10);
          const extraExotic = ranked
            .filter((s) => s.exotic && !top.includes(s))
            .slice(0, Math.max(0, EXOTIC_SHORTLIST[prefs.exoticness] - top.filter((s) => s.exotic).length));
          return [...top, ...extraExotic];
        },
      }),

      getPriceCalendar: tool({
        description:
          "All fares for one route across the search window, filtered to the right trip length for its distance tier. " +
          "Returns the route's usual price (from past observations when there is enough history, otherwise from today's fares), " +
          "the best options with effective price (fare + ground transfer + stop penalty), deal flags, and how much each " +
          "option's price dropped since we first saw it. Each option has an optionId to use in the final answer.",
        inputSchema: z.object({ origin: airportCode, destination: airportCode }),
        execute: async ({ origin, destination }) => {
          const [fares, km, exotic, place, transfer] = await Promise.all([
            faresForWindow(origin, destination),
            distanceKm(origin, destination),
            isExotic(destination),
            placeName(destination),
            transferFor(origin),
          ]);
          if (fares.length === 0 || km === undefined) return { origin, destination, error: "No fares or unknown airport" };

          const history = await getRouteHistory({
            origin,
            destination,
            source: isSampleMode() ? "sample" : "travelpayouts",
            lookbackDays: prefs.historyLookbackDays,
            now,
          });
          const basis = history.days >= prefs.minHistoryDays ? "history" : "snapshot";
          const snapshotPrices = fares.map((f) => f.price);
          const usualPrice = basis === "history" ? history.median : median(snapshotPrices);
          const dealCutoff =
            basis === "history" ? history.percentile(prefs.dealPercentile) : percentile(snapshotPrices, prefs.dealPercentile);
          const today = now.toISOString().slice(0, 10);

          const tier = tierForDistance(km, prefs);
          const tierMedianFare = await similarTripsMedian(origin, tier, exotic);
          const { min, max } = prefs.tripNights[tier];
          const rightLength = fares.filter((f) => {
            const nights = nightsBetween(f.departDate, f.returnDate);
            return nights >= min && nights <= max;
          });

          const best = (rightLength.length > 0 ? rightLength : fares)
            .map((f): TripOption => {
              const { effectivePrice: eff, stopPenalty } = effectivePrice({
                fare: f.price,
                stops: f.stops,
                usualPrice,
                stopPenaltyPctOfUsual: prefs.stopPenaltyPctOfUsual,
                transferCost: transfer.costEur,
              });
              const isRouteDeal = f.price <= dealCutoff;
              const beatsSimilarTrips = f.price < tierMedianFare;
              const first = history.firstSeen.get(fareKey(f));
              const seenBefore = first !== undefined && first.on < today;
              return {
                optionId: `${origin}-${destination}-${f.departDate}-${f.returnDate}-${f.stops}`,
                origin,
                destination,
                departDate: f.departDate,
                returnDate: f.returnDate,
                nights: nightsBetween(f.departDate, f.returnDate),
                fare: f.price,
                stops: f.stops,
                usualPrice: Math.round(usualPrice),
                usualPriceBasis: basis,
                firstSeenPrice: seenBefore ? first.price : null,
                firstSeenOn: seenBefore ? first.on : null,
                priceDropPct: seenBefore && f.price < first.price ? Math.round((1 - f.price / first.price) * 100) : null,
                exotic,
                tierMedianFare: Math.round(tierMedianFare),
                transferCost: transfer.costEur,
                transferHours: transfer.hours,
                stopPenalty,
                effectivePrice: eff,
                isRouteDeal,
                beatsSimilarTrips,
                isDeal: isRouteDeal && beatsSimilarTrips,
                bookingUrl: f.bookingUrl,
              };
            })
            .sort((a, b) => a.effectivePrice - b.effectivePrice)
            .slice(0, 5);

          for (const option of best) options.set(option.optionId, option);
          return {
            origin,
            destination,
            place,
            distanceKm: km,
            tier,
            exotic,
            tripNights: { min, max },
            matchedTripLength: rightLength.length > 0,
            usualPrice: Math.round(usualPrice),
            usualPriceBasis: basis,
            historyDays: history.days,
            dealCutoffFare: Math.round(dealCutoff),
            fareCount: fares.length,
            options: best.map(({ bookingUrl: _url, ...rest }) => rest),
          };
        },
      }),
    },
  };
}
