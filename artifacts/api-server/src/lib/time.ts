export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function addThirtyDays(from: Date = new Date()): Date {
  return new Date(from.getTime() + THIRTY_DAYS_MS);
}

export function addSevenDays(from: Date = new Date()): Date {
  return new Date(from.getTime() + SEVEN_DAYS_MS);
}

export function addTwentyFourHours(from: Date = new Date()): Date {
  return new Date(from.getTime() + TWENTY_FOUR_HOURS_MS);
}
