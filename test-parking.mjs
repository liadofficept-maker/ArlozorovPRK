import assert from "node:assert/strict";

const DAY_MS = 86400000;
const DEFAULT_SETTINGS = {
  lot_name: "החניון שלי",
  capacity: 50,
  free_minutes: 15,
  day_start: "07:00",
  day_end: "19:00",
  day_first_60: 10,
  day_per_minute: 0.2,
  day_max: 60,
  night_first_60: 8,
  night_per_minute: 0.15,
  night_max: 40,
};

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

function parseClock(value, fallback) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return fallback;
  return Math.min(23, Number(match[1])) * 60 + Math.min(59, Number(match[2]));
}

function bucketFor(timeMs, dayStart, dayEnd) {
  const d = new Date(timeMs);
  const minuteOfDay = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  return minuteOfDay >= dayStart && minuteOfDay < dayEnd ? "day" : "night";
}

function nextBoundary(timeMs, dayStart, dayEnd) {
  const d = new Date(timeMs);
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const candidates = [];
  for (let offset = -1; offset <= 2; offset += 1) {
    const dayBase = base + offset * DAY_MS;
    candidates.push(dayBase + dayStart * 60000, dayBase + dayEnd * 60000);
  }
  return candidates.filter((t) => t > timeMs).sort((a, b) => a - b)[0] || timeMs + DAY_MS;
}

function tierCost(minutes, bucket, settings) {
  if (minutes <= 0) return 0;
  const billable = Math.ceil(minutes);
  const first = Number(settings[`${bucket}_first_60`]) || 0;
  const perMinute = Number(settings[`${bucket}_per_minute`]) || 0;
  const max = Number(settings[`${bucket}_max`]) || 0;
  let amount = first + Math.max(0, billable - 60) * perMinute;
  if (max > 0 && amount > max) amount = max;
  return amount;
}

function calculateCost(entryTime, exitTime, settings = DEFAULT_SETTINGS) {
  const entry = new Date(entryTime).getTime();
  const exit = Math.max(entry + 60000, new Date(exitTime).getTime());
  const dayStart = parseClock(settings.day_start, 420);
  const dayEnd = parseClock(settings.day_end, 1140);
  const minutesByBucket = { day: 0, night: 0 };
  const amountByBucket = { day: 0, night: 0 };
  let cursor = entry;
  while (cursor < exit) {
    const boundary = Math.min(nextBoundary(cursor, dayStart, dayEnd), exit);
    const bucket = bucketFor(cursor, dayStart, dayEnd);
    const minutes = (boundary - cursor) / 60000;
    minutesByBucket[bucket] += minutes;
    amountByBucket[bucket] += tierCost(minutes, bucket, settings);
    cursor = boundary;
  }
  const elapsedMinutes = (exit - entry) / 60000;
  if (elapsedMinutes <= settings.free_minutes) return { amount: 0 };
  return { amount: round2(amountByBucket.day + amountByBucket.night) };
}

assert.equal(calculateCost(new Date(2026, 11, 15, 10, 0), new Date(2026, 11, 15, 10, 15)).amount, 0);
assert.equal(calculateCost(new Date(2026, 11, 15, 18, 0), new Date(2026, 11, 15, 20, 30)).amount, 22.5);
console.log("All tests passed!");
