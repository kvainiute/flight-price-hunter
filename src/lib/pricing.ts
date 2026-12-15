export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

export const median = (values: number[]) => percentile(values, 50);

export function effectivePrice(args: {
  fare: number;
  stops: number;
  usualPrice: number;
  stopPenaltyPctOfUsual: number;
  transferCost: number;
}): { effectivePrice: number; stopPenalty: number } {
  const stopPenalty = args.stops * (args.stopPenaltyPctOfUsual / 100) * args.usualPrice;
  return {
    effectivePrice: Math.round(args.fare + args.transferCost + stopPenalty),
    stopPenalty: Math.round(stopPenalty),
  };
}

export function monthsAhead(from: Date, count: number): string[] {
  const months: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  return months;
}

export function nightsBetween(departDate: string, returnDate: string): number {
  const ms = Date.parse(returnDate) - Date.parse(departDate);
  return Math.round(ms / 86_400_000);
}
