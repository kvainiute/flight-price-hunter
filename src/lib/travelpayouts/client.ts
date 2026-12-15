import { z } from "zod";
import { samplePricesForDates } from "./sample-data";

const BASE_URL = "https://api.travelpayouts.com";

// Unverified against live docs: the token-holder run will fail here first if the shape differs.
export const ApiTicketSchema = z.object({
  origin: z.string(),
  destination: z.string(),
  price: z.number(),
  airline: z.string(),
  departure_at: z.string(),
  return_at: z.string().optional(),
  transfers: z.number().int(),
  return_transfers: z.number().int().optional(),
  link: z.string(),
});
const PricesForDatesResponseSchema = z.object({
  success: z.boolean(),
  currency: z.string(),
  data: z.array(ApiTicketSchema),
});
export type PricesForDatesResponse = z.infer<typeof PricesForDatesResponseSchema>;

export type Fare = {
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  price: number;
  stops: number;
  airline: string;
  bookingUrl: string;
};

export type PricesForDatesParams = {
  origin: string;
  destination?: string;
  month: string;
};

export const isSampleMode = () => !process.env.TRAVELPAYOUTS_TOKEN;

const responseCache = new Map<string, Promise<Fare[]>>();

export function pricesForDates(params: PricesForDatesParams): Promise<Fare[]> {
  const key = JSON.stringify(params);
  let pending = responseCache.get(key);
  if (!pending) {
    pending = fetchPricesForDates(params);
    responseCache.set(key, pending);
    pending.catch(() => responseCache.delete(key));
  }
  return pending;
}

async function fetchPricesForDates({ origin, destination, month }: PricesForDatesParams): Promise<Fare[]> {
  let body: PricesForDatesResponse;
  if (isSampleMode()) {
    body = samplePricesForDates({ origin, destination, month });
  } else {
    const url = new URL("/aviasales/v3/prices_for_dates", BASE_URL);
    url.searchParams.set("origin", origin);
    if (destination) url.searchParams.set("destination", destination);
    url.searchParams.set("departure_at", month);
    url.searchParams.set("one_way", "false");
    url.searchParams.set("unique", destination ? "false" : "true");
    url.searchParams.set("sorting", "price");
    url.searchParams.set("currency", "eur");
    url.searchParams.set("limit", "1000");

    const res = await fetch(url, {
      headers: { "X-Access-Token": process.env.TRAVELPAYOUTS_TOKEN!, "Accept-Encoding": "gzip, deflate" },
    });
    if (!res.ok) throw new Error(`prices_for_dates ${origin}->${destination ?? "anywhere"} ${month}: HTTP ${res.status}`);
    body = PricesForDatesResponseSchema.parse(await res.json());
  }

  if (body.currency.toLowerCase() !== "eur") throw new Error(`Expected EUR prices, got ${body.currency}`);
  return body.data.filter((t) => t.return_at).map(toFare);
}

function toFare(t: z.infer<typeof ApiTicketSchema>): Fare {
  return {
    origin: t.origin,
    destination: t.destination,
    departDate: t.departure_at.slice(0, 10),
    returnDate: t.return_at!.slice(0, 10),
    price: t.price,
    stops: Math.max(t.transfers, t.return_transfers ?? 0),
    airline: t.airline,
    bookingUrl: bookingUrl(t.link),
  };
}

function bookingUrl(link: string): string {
  const url = new URL(link, "https://www.aviasales.com");
  const marker = process.env.TRAVELPAYOUTS_MARKER;
  if (marker) url.searchParams.set("marker", marker);
  return url.toString();
}
