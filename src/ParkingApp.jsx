import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  LogIn,
  LogOut,
  SquareParking,
  LayoutDashboard,
  History,
  Receipt,
  ShieldCheck,
  KeyRound,
  Car,
  ArrowLeft,
  Check,
  Mail,
  Save,
  Copy,
  Download,
  RotateCcw,
  Database,
  Search,
  X,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Upload,
  SlidersHorizontal,
} from "lucide-react";
import { readStorageSync, writeStorageDurable, hydrateFromNative } from "./storage";

const CURRENCY = "₪";
const DAY_MS = 86400000;
const ENABLE_DEMO_SEED = false;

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
  report_email: "manager@parking.co.il",
};

const DEFAULT_MANAGER = {
  secret_plate: "99999999",
  pin: "1234",
};

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

function parseClock(value, fallback) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return fallback;
  const hours = Math.min(23, Number(match[1]));
  const minutes = Math.min(59, Number(match[2]));
  return hours * 60 + minutes;
}

function bucketFor(timeMs, dayStart, dayEnd) {
  const d = new Date(timeMs);
  const minuteOfDay = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  if (dayStart < dayEnd) return minuteOfDay >= dayStart && minuteOfDay < dayEnd ? "day" : "night";
  return minuteOfDay >= dayStart || minuteOfDay < dayEnd ? "day" : "night";
}

function nextBoundary(timeMs, dayStart, dayEnd) {
  const d = new Date(timeMs);
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const candidates = [];
  for (let offset = -1; offset <= 2; offset += 1) {
    const dayBase = base + offset * DAY_MS;
    candidates.push(dayBase + dayStart * 60000, dayBase + dayEnd * 60000);
  }
  const next = candidates.filter((t) => t > timeMs).sort((a, b) => a - b)[0];
  return next || timeMs + DAY_MS;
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
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const entry = new Date(entryTime).getTime();
  const exit = Math.max(entry + 60000, new Date(exitTime).getTime());
  const dayStart = parseClock(s.day_start, 420);
  const dayEnd = parseClock(s.day_end, 1140);

  const minutesByBucket = { day: 0, night: 0 };
  const amountByBucket = { day: 0, night: 0 };

  let cursor = entry;
  let guard = 0;
  while (cursor < exit && guard < 500) {
    guard += 1;
    const boundary = Math.min(nextBoundary(cursor, dayStart, dayEnd), exit);
    const bucket = bucketFor(cursor, dayStart, dayEnd);
    const minutes = (boundary - cursor) / 60000;
    minutesByBucket[bucket] += minutes;
    amountByBucket[bucket] += tierCost(minutes, bucket, s);
    cursor = boundary;
  }

  const elapsedMinutes = (exit - entry) / 60000;
  const minutes = Math.max(1, Math.round(elapsedMinutes));
  const freeMinutes = Math.max(0, Number(s.free_minutes) || 0);

  if (freeMinutes > 0 && elapsedMinutes <= freeMinutes) {
    return { minutes, amount: 0, breakdown: [], freeMinutes, isFree: true };
  }

  const breakdown = ["day", "night"]
    .filter((key) => minutesByBucket[key] > 0)
    .map((key) => {
      const bucketMinutes = Math.max(1, Math.ceil(minutesByBucket[key]));
      return {
        key,
        label: key === "day" ? "תעריף יום" : "תעריף לילה",
        minutes: bucketMinutes,
        extraMinutes: Math.max(0, bucketMinutes - 60),
        amount: round2(amountByBucket[key]),
      };
    });

  const amount = round2(breakdown.reduce((sum, part) => sum + part.amount, 0));
  return { minutes, amount, breakdown, freeMinutes, isFree: false };
}

function normalizePlate(value) {
  return String(value || "")
    .replace(/[^0-9a-zA-Z\u05d0-\u05ea]/g, "")
    .toUpperCase();
}

function formatPlate(value) {
  const raw = normalizePlate(value);
  if (/^\d{7}$/.test(raw)) return `${raw.slice(0, 2)}-${raw.slice(2, 5)}-${raw.slice(5)}`;
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 3)}-${raw.slice(3, 5)}-${raw.slice(5)}`;
  return raw;
}

function money(value) {
  const n = round2(value);
  return `${CURRENCY}${n.toLocaleString("he-IL", { maximumFractionDigits: 2 })}`;
}

function minutesBetween(from, to) {
  return Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 60000));
}

function durationLabel(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  const parts = [];
  if (days) parts.push(`${days} ימים`);
  if (hours) parts.push(`${hours} ש׳`);
  parts.push(`${mins} ד׳`);
  return parts.join(" ");
}

function shortDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours && mins) return `${hours} ש׳ ${mins} ד׳`;
  if (hours) return `${hours} ש׳`;
  return `${mins} ד׳`;
}

function timeLabel(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

function dateTimeLabel(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" })} · ${d.toLocaleTimeString("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

const STORAGE_KEYS = {
  sessions: "park_standalone_sessions_v2",
  settings: "park_standalone_settings_v2",
  manager: "park_standalone_manager_v2",
  lastMonthlySentMonth: "last_monthly_report_month",
  lastDailySentDate: "last_daily_report_date",
};

function getCalendarDayKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeWindowMetrics(sessions, startDate, endDate, capacity) {
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const windowMinutes = Math.max(1, (endMs - startMs) / 60000);
  const safeCapacity = Math.max(1, Number(capacity) || 1);

  let totalOccupiedMinutes = 0;
  let revenue = 0;
  let completedCount = 0;

  for (const s of sessions) {
    const entryMs = new Date(s.entry_time).getTime();
    const exitMs = s.exit_time ? new Date(s.exit_time).getTime() : Date.now();

    const overlapStart = Math.max(entryMs, startMs);
    const overlapEnd = Math.min(exitMs, endMs);
    if (overlapEnd > overlapStart) {
      totalOccupiedMinutes += (overlapEnd - overlapStart) / 60000;
    }

    if (s.status === "completed" && s.exit_time) {
      const exMs = new Date(s.exit_time).getTime();
      if (exMs >= startMs && exMs <= endMs) {
        revenue += Number(s.amount) || 0;
        completedCount += 1;
      }
    }
  }

  const rawOccupancy = (totalOccupiedMinutes / (safeCapacity * windowMinutes)) * 100;
  const avgOccupancyPct = Math.min(100, Math.round(rawOccupancy * 10) / 10);

  return {
    revenue: round2(revenue),
    completedCount,
    avgOccupancyPct,
    capacity: safeCapacity,
  };
}

function buildCalendarReports(sessions, settings, lastMonthlySentMonth) {
  const now = new Date();
  const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
  const yesterdayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
  const dailyMetrics = computeWindowMetrics(sessions, yesterdayStart, yesterdayEnd, settings.capacity);
  const yesterdayLabel = yesterdayStart.toLocaleDateString("he-IL", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  const prevMonthKey = `${prevMonthStart.getFullYear()}-${String(prevMonthStart.getMonth() + 1).padStart(2, "0")}`;
  const prevMonthName = prevMonthStart.toLocaleDateString("he-IL", { month: "long", year: "numeric" });

  const alreadySentPrevMonth = lastMonthlySentMonth === prevMonthKey;
  const includeMonthly = !alreadySentPrevMonth;
  const monthlyMetrics = computeWindowMetrics(sessions, prevMonthStart, prevMonthEnd, settings.capacity);

  const lotTitle = settings.lot_name || "החניון שלי";
  const lines = [
    `שלום,`,
    `מצורף סיכום פעילות עבור ${lotTitle}:`,
    ``,
    `==============================`,
    `דוח יומי — ${yesterdayLabel}`,
    `==============================`,
    `• סך הכנסות (חניות שנסגרו): ${money(dailyMetrics.revenue)}`,
    `• כמות רכבים שיצאו: ${dailyMetrics.completedCount}`,
    `• תפוסה ממוצעת בחניון: ${dailyMetrics.avgOccupancyPct}% (מתוך ${dailyMetrics.capacity} מקומות)`,
  ];

  if (includeMonthly) {
    lines.push(
      ``,
      `==============================`,
      `דוח חודשי מסכם — ${prevMonthName}`,
      `==============================`,
      `• סך הכנסות חודשיות: ${money(monthlyMetrics.revenue)}`,
      `• סך חניות שהסתיימו: ${monthlyMetrics.completedCount}`,
      `• תפוסה חודשית ממוצעת: ${monthlyMetrics.avgOccupancyPct}% (מתוך ${monthlyMetrics.capacity} מקומות)`
    );
  }

  lines.push(``, `נשלח ממערכת ניהול החניון.`);

  const subject = includeMonthly
    ? `דוח חניון יומי (${yesterdayStart.toLocaleDateString("he-IL")}) + סיכום חודשי (${prevMonthName}) - ${lotTitle}`
    : `דוח חניון יומי (${yesterdayStart.toLocaleDateString("he-IL")}) - ${lotTitle}`;

  return {
    yesterdayLabel,
    dailyMetrics,
    includeMonthly,
    prevMonthKey,
    prevMonthName,
    alreadySentPrevMonth,
    monthlyMetrics,
    subject,
    body: lines.join("\n"),
  };
}

function createSeedSessions(settings) {
  const now = new Date();
  const list = [];

  const parkedPlates = ["12345678", "5432198", "87654321"];
  const minsAgo = [35, 115, 240];
  parkedPlates.forEach((p, idx) => {
    const entry = new Date(now.getTime() - minsAgo[idx] * 60000);
    list.push({
      id: `seed-parked-${idx}-${Date.now()}`,
      vehicle_number: formatPlate(p),
      plate_key: p,
      entry_time: entry.toISOString(),
      exit_time: null,
      duration_minutes: 0,
      amount: 0,
      status: "parked",
    });
  });

  const todayPlates = ["33445566", "7788990"];
  todayPlates.forEach((p, idx) => {
    const exit = new Date(now.getTime() - (idx + 1) * 45 * 60000);
    const entry = new Date(exit.getTime() - (90 + idx * 50) * 60000);
    const cost = calculateCost(entry, exit, settings);
    list.push({
      id: `seed-today-${idx}-${Date.now()}`,
      vehicle_number: formatPlate(p),
      plate_key: p,
      entry_time: entry.toISOString(),
      exit_time: exit.toISOString(),
      duration_minutes: cost.minutes,
      amount: cost.amount,
      status: "completed",
    });
  });

  for (let i = 0; i < 6; i += 1) {
    const entry = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 8 + i * 2, 15, 0);
    const duration = 75 + i * 35;
    const exit = new Date(entry.getTime() + duration * 60000);
    const cost = calculateCost(entry, exit, settings);
    const plate = `${21000000 + i * 111111}`;
    list.push({
      id: `seed-yesterday-${i}-${Date.now()}`,
      vehicle_number: formatPlate(plate),
      plate_key: plate,
      entry_time: entry.toISOString(),
      exit_time: exit.toISOString(),
      duration_minutes: cost.minutes,
      amount: cost.amount,
      status: "completed",
    });
  }

  for (let i = 0; i < 14; i += 1) {
    const dayOfPrevMonth = Math.min(27, 2 + i * 2);
    const entry = new Date(now.getFullYear(), now.getMonth() - 1, dayOfPrevMonth, 9 + (i % 8), 0, 0);
    const duration = 110 + (i % 5) * 45;
    const exit = new Date(entry.getTime() + duration * 60000);
    const cost = calculateCost(entry, exit, settings);
    const plate = `${61000000 + i * 123456}`;
    list.push({
      id: `seed-prevmonth-${i}-${Date.now()}`,
      vehicle_number: formatPlate(plate),
      plate_key: plate,
      entry_time: entry.toISOString(),
      exit_time: exit.toISOString(),
      duration_minutes: cost.minutes,
      amount: cost.amount,
      status: "completed",
    });
  }

  return list;
}

function CostBreakdown({ parts }) {
  return (
    <div className="space-y-2">
      {parts.map((part) => (
        <div
          key={part.key}
          className="flex items-start justify-between gap-3 border-b border-stone-200/80 pb-2 text-sm last:border-0 last:pb-0"
        >
          <span className="text-stone-600">
            {part.label} · {shortDuration(part.minutes)}
            {part.extraMinutes > 0 ? (
              <span className="mt-0.5 block text-[11px] text-stone-400">
                60 דק׳ ראשונות ועוד {part.extraMinutes} דק׳
              </span>
            ) : null}
          </span>
          <span className="font-mono font-semibold text-stone-900">{money(part.amount)}</span>
        </div>
      ))}
    </div>
  );
}

function StatCard({ label, value, hint, tone = "default" }) {
  return (
    <div className="rounded-2xl border border-stone-200/90 bg-white px-4 py-4 shadow-2xs sm:px-5">
      <p className="text-[11px] font-medium tracking-wide text-stone-500">{label}</p>
      <p
        className={`mt-2 font-mono text-2xl font-bold leading-none tracking-tight sm:text-[28px] ${
          tone === "accent" ? "text-emerald-800" : "text-stone-900"
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-2 text-xs leading-tight text-stone-500">{hint}</p> : null}
    </div>
  );
}

function ActionPanel({
  tone = "entry",
  icon: Icon,
  title,
  subtitle,
  value,
  onChange,
  onSubmit,
  buttonLabel,
  placeholder = "123-45-678",
  error = "",
}) {
  const isEntry = tone === "entry";
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col rounded-3xl border border-stone-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(16,24,20,0.04),0_18px_40px_-32px_rgba(16,24,20,0.28)] sm:p-7"
    >
      <div className="flex items-start gap-3">
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
            isEntry ? "bg-emerald-900/10 text-emerald-900" : "bg-amber-500/15 text-amber-900"
          }`}
        >
          <Icon className="h-5 w-5" strokeWidth={1.9} />
        </span>
        <div>
          <h2 className="text-lg font-bold leading-tight text-stone-900">{title}</h2>
          <p className="mt-0.5 text-[13px] leading-snug text-stone-500">{subtitle}</p>
        </div>
      </div>

      <label className="mt-6 block text-[11px] font-semibold tracking-wider text-stone-500">מספר רכב</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        dir="ltr"
        inputMode="text"
        autoComplete="off"
        className="mt-2 w-full rounded-xl border border-stone-300 bg-stone-50/60 px-4 py-3.5 text-center font-mono text-xl font-bold tracking-wider text-stone-900 outline-none transition-all placeholder:text-stone-300 focus:border-emerald-800 focus:bg-white focus:ring-4 focus:ring-emerald-900/10"
      />

      <div className="mt-2 min-h-[18px]">
        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      </div>

      <button
        type="submit"
        className={`mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-semibold transition-colors active:scale-[0.99] ${
          isEntry
            ? "bg-emerald-900 text-white hover:bg-emerald-800"
            : "bg-stone-900 text-white hover:bg-stone-800"
        }`}
      >
        {buttonLabel}
        <ArrowLeft className="h-4 w-4" strokeWidth={2} />
      </button>
    </form>
  );
}

function ExitDialog({ preview, onClose, onConfirm }) {
  if (!preview) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-xl font-bold text-stone-900">סיכום חנייה</h3>
            <p className="mt-0.5 text-xs text-stone-500">בדוק את הפרטים ואשר את שחרור הרכב מהחניון.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-stone-100/80 px-4 py-3 text-sm">
          <div className="flex items-center justify-between border-b border-stone-200/80 py-2">
            <span className="text-stone-500">מספר רכב</span>
            <span dir="ltr" className="font-mono font-bold text-stone-900">
              {preview.session.vehicle_number}
            </span>
          </div>
          <div className="flex items-center justify-between border-b border-stone-200/80 py-2">
            <span className="text-stone-500">שעת כניסה</span>
            <span className="font-mono font-medium text-stone-900">{timeLabel(preview.session.entry_time)}</span>
          </div>
          <div className="flex items-center justify-between border-b border-stone-200/80 py-2">
            <span className="text-stone-500">שעת יציאה</span>
            <span className="font-mono font-medium text-stone-900">{timeLabel(preview.exitTime)}</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-stone-500">משך חנייה</span>
            <span className="font-mono font-medium text-stone-900">{durationLabel(preview.cost.minutes)}</span>
          </div>
        </div>

        <div className="mt-3 rounded-2xl border border-stone-200 px-4 py-3">
          {preview.cost.isFree ? (
            <p className="text-sm text-emerald-800">
              החנייה בתוך זמן החינם (עד {preview.cost.freeMinutes} דק׳) — ללא חיוב
            </p>
          ) : (
            <CostBreakdown parts={preview.cost.breakdown} />
          )}
        </div>

        <div className="mt-3 flex items-end justify-between rounded-2xl bg-emerald-900 px-5 py-4 text-white">
          <span className="text-xs font-medium tracking-wider opacity-85">לתשלום</span>
          <span className="font-mono text-3xl font-bold">{money(preview.cost.amount)}</span>
        </div>

        <button
          type="button"
          onClick={onConfirm}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-stone-800"
        >
          שחרור הרכב
          <Check className="h-4 w-4" strokeWidth={2.2} />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-medium text-stone-500 hover:text-stone-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          חזרה לחניון
        </button>
      </div>
    </div>
  );
}

function ManagerUnlockDialog({ open, onClose, expectedPin, onSuccess }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setPin("");
      setError("");
    }
  }, [open]);

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    if (!pin.trim()) {
      setError("יש להזין סיסמה");
      return;
    }
    if (String(pin).trim() !== String(expectedPin).trim()) {
      setError("סיסמת מנהל שגויה");
      return;
    }
    onSuccess();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-900/10 text-emerald-900">
            <KeyRound className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <h3 className="mt-3 text-lg font-bold text-stone-900">גישת מנהל</h3>
        <p className="mt-1 text-xs leading-relaxed text-stone-500">
          זוהה מספר הרכב של המנהל. הזן סיסמה כדי לפתוח את ניהול המחירון, ההגדרות והדוחות.
        </p>

        <form onSubmit={handleSubmit} className="mt-4">
          <label className="block text-[11px] font-semibold tracking-wider text-stone-500">סיסמת מנהל</label>
          <input
            type="password"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError("");
            }}
            autoFocus
            inputMode="numeric"
            placeholder="••••"
            className="mt-2 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-center font-mono text-xl tracking-[0.35em] text-stone-900 outline-none focus:border-emerald-800 focus:bg-white focus:ring-4 focus:ring-emerald-900/10"
          />

          <div className="mt-2 min-h-[18px]">
            {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
          </div>

          <button
            type="submit"
            className="mt-2 w-full rounded-xl bg-emerald-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
          >
            פתיחת אזור מנהל
          </button>
        </form>
      </div>
    </div>
  );
}

function SentReportPreviewModal({ reportData, email, onClose, onCopy }) {
  if (!reportData) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-900/10 text-emerald-900">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-bold text-stone-900">הדוח הועבר לתוכנת המייל וננעל להיום</h3>
              <p className="text-xs text-stone-500">נמען: {email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
          <p className="font-semibold text-stone-700">נושא: {reportData.subject}</p>
          <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap border-t border-stone-200 pt-2 font-sans leading-relaxed text-stone-800">
            {reportData.body}
          </pre>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCopy}
            className="flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            <Copy className="h-3.5 w-3.5" />
            העתק תוכן דוח
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            סגור
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorageSync(STORAGE_KEYS.settings, {}),
  }));
  const [managerAccess, setManagerAccess] = useState(() => ({
    ...DEFAULT_MANAGER,
    ...readStorageSync(STORAGE_KEYS.manager, {}),
  }));
  const [sessions, setSessions] = useState(() => {
    const existing = readStorageSync(STORAGE_KEYS.sessions, null);
    if (Array.isArray(existing)) return existing;
    if (!ENABLE_DEMO_SEED) {
      writeStorageDurable(STORAGE_KEYS.sessions, []);
      return [];
    }
    const seeded = createSeedSessions(DEFAULT_SETTINGS);
    writeStorageDurable(STORAGE_KEYS.sessions, seeded);
    return seeded;
  });
  const [lastMonthlySentMonth, setLastMonthlySentMonth] = useState(() =>
    readStorageSync(STORAGE_KEYS.lastMonthlySentMonth, "")
  );
  const [lastDailySentDate, setLastDailySentDate] = useState(() =>
    readStorageSync(STORAGE_KEYS.lastDailySentDate, "")
  );

  useEffect(() => {
    let active = true;
    hydrateFromNative(Object.values(STORAGE_KEYS)).then((data) => {
      if (!active || !Object.keys(data).length) return;
      if (data[STORAGE_KEYS.settings]) {
        setSettings((prev) => ({ ...DEFAULT_SETTINGS, ...prev, ...data[STORAGE_KEYS.settings] }));
      }
      if (data[STORAGE_KEYS.manager]) {
        setManagerAccess((prev) => ({ ...DEFAULT_MANAGER, ...prev, ...data[STORAGE_KEYS.manager] }));
      }
      if (Array.isArray(data[STORAGE_KEYS.sessions])) {
        setSessions(data[STORAGE_KEYS.sessions]);
      }
      if (typeof data[STORAGE_KEYS.lastMonthlySentMonth] === "string") {
        setLastMonthlySentMonth(data[STORAGE_KEYS.lastMonthlySentMonth]);
      }
      if (typeof data[STORAGE_KEYS.lastDailySentDate] === "string") {
        setLastDailySentDate(data[STORAGE_KEYS.lastDailySentDate]);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const [tab, setTab] = useState("dashboard");
  const [managerUnlocked, setManagerUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  const [entryPlate, setEntryPlate] = useState("");
  const [exitPlate, setExitPlate] = useState("");
  const [entryError, setEntryError] = useState("");
  const [exitError, setExitError] = useState("");
  const [exitPreview, setExitPreview] = useState(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toastMsg, setToastMsg] = useState(null);
  const [lastSentReportModal, setLastSentReportModal] = useState(null);

  const [mgrForm, setMgrForm] = useState(settings);
  const [secretPlateInput, setSecretPlateInput] = useState(formatPlate(managerAccess.secret_plate));
  const [currentPinInput, setCurrentPinInput] = useState("");
  const [newPinInput, setNewPinInput] = useState("");

  const [historySearch, setHistorySearch] = useState("");
  const [simDuration, setSimDuration] = useState(160);

  const showToast = useCallback((text, type = "success") => {
    setToastMsg({ text, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3800);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setMgrForm(settings);
  }, [settings]);

  useEffect(() => {
    setSecretPlateInput(formatPlate(managerAccess.secret_plate));
  }, [managerAccess]);

  const parkedVehicles = useMemo(
    () =>
      sessions
        .filter((s) => s.status === "parked")
        .sort((a, b) => new Date(b.entry_time).getTime() - new Date(a.entry_time).getTime()),
    [sessions]
  );

  const completedSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.status === "completed")
        .sort((a, b) => new Date(b.exit_time).getTime() - new Date(a.exit_time).getTime()),
    [sessions]
  );

  const todayStats = useMemo(() => {
    const start = new Date(nowMs);
    start.setHours(0, 0, 0, 0);
    const since = start.getTime();
    const todayEntries = sessions.filter((s) => new Date(s.entry_time).getTime() >= since).length;
    const todayRevenue = sessions
      .filter((s) => s.status === "completed" && s.exit_time && new Date(s.exit_time).getTime() >= since)
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    return { todayEntries, todayRevenue: round2(todayRevenue) };
  }, [sessions, nowMs]);

  const calendarReport = useMemo(
    () => buildCalendarReports(sessions, settings, lastMonthlySentMonth),
    [sessions, settings, lastMonthlySentMonth]
  );

  const todayCalendarKey = getCalendarDayKey(new Date(nowMs));
  const isDailyReportSentToday = lastDailySentDate === todayCalendarKey;

  function handleVehicleEntry(e) {
    e.preventDefault();
    setEntryError("");
    const key = normalizePlate(entryPlate);
    if (key.length < 5) {
      setEntryError("יש להזין מספר רכב תקין (לפחות 5 תווים)");
      return;
    }

    if (key === normalizePlate(managerAccess.secret_plate)) {
      setPinModalOpen(true);
      return;
    }

    const alreadyParked = parkedVehicles.some(
      (s) => normalizePlate(s.plate_key || s.vehicle_number) === key
    );
    if (alreadyParked) {
      setEntryError("הרכב הזה כבר רשום כחונה בחניון");
      return;
    }

    const newSession = {
      id: `park-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      vehicle_number: formatPlate(key),
      plate_key: key,
      entry_time: new Date().toISOString(),
      exit_time: null,
      duration_minutes: 0,
      amount: 0,
      status: "parked",
    };

    const next = [newSession, ...sessions];
    setSessions(next);
    writeStorageDurable(STORAGE_KEYS.sessions, next);
    setEntryPlate("");
    showToast(`כניסת רכב ${newSession.vehicle_number} נרשמה`);
  }

  function handleManagerUnlocked() {
    setPinModalOpen(false);
    setEntryPlate("");
    setEntryError("");
    setManagerUnlocked(true);
    setTab("manager");
    showToast("מצב מנהל נפתח בהצלחה");
  }

  function handleLockManager() {
    setManagerUnlocked(false);
    if (tab === "manager" || tab === "history") {
      setTab("dashboard");
    }
    showToast("אזור המנהל ננעל");
  }

  function openExitForPlate(rawPlate) {
    setExitError("");
    const key = normalizePlate(rawPlate);
    if (key.length < 5) {
      setExitError("יש להזין מספר רכב תקין");
      return;
    }
    const found = parkedVehicles.find((s) => normalizePlate(s.plate_key || s.vehicle_number) === key);
    if (!found) {
      setExitError("לא נמצא רכב חונה עם המספר הזה");
      return;
    }
    const exitTime = new Date();
    const cost = calculateCost(found.entry_time, exitTime, settings);
    setExitPreview({ session: found, exitTime, cost });
  }

  function handleVehicleExit(e) {
    e.preventDefault();
    openExitForPlate(exitPlate);
  }

  function confirmExitRelease() {
    if (!exitPreview) return;
    const { session, exitTime, cost } = exitPreview;
    const next = sessions.map((s) =>
      s.id === session.id
        ? {
            ...s,
            exit_time: exitTime.toISOString(),
            duration_minutes: cost.minutes,
            amount: cost.amount,
            status: "completed",
          }
        : s
    );
    setSessions(next);
    writeStorageDurable(STORAGE_KEYS.sessions, next);
    setExitPreview(null);
    setExitPlate("");
    showToast(`הרכב ${session.vehicle_number} שוחרר · לתשלום ${money(cost.amount)}`);
  }

  function handleSaveManagerSettings(e) {
    e.preventDefault();
    const updatedSettings = {
      ...mgrForm,
      lot_name: String(mgrForm.lot_name || "החניון שלי").trim(),
      capacity: Math.max(1, Number(mgrForm.capacity) || 1),
      free_minutes: Math.max(0, Number(mgrForm.free_minutes) || 0),
      day_first_60: Math.max(0, Number(mgrForm.day_first_60) || 0),
      day_per_minute: Math.max(0, Number(mgrForm.day_per_minute) || 0),
      day_max: Math.max(0, Number(mgrForm.day_max) || 0),
      night_first_60: Math.max(0, Number(mgrForm.night_first_60) || 0),
      night_per_minute: Math.max(0, Number(mgrForm.night_per_minute) || 0),
      night_max: Math.max(0, Number(mgrForm.night_max) || 0),
      report_email: String(mgrForm.report_email || "").trim(),
    };

    const nextPlateKey = normalizePlate(secretPlateInput);
    const plateChanged = nextPlateKey && nextPlateKey !== normalizePlate(managerAccess.secret_plate);
    const pinChanged = Boolean(newPinInput.trim());

    if (plateChanged || pinChanged) {
      if (String(currentPinInput).trim() !== String(managerAccess.pin).trim()) {
        showToast("יש להזין סיסמה נוכחית נכונה כדי לשנות מספר סודי או סיסמה", "error");
        return;
      }
      const nextAccess = {
        secret_plate: nextPlateKey || managerAccess.secret_plate,
        pin: newPinInput.trim() || managerAccess.pin,
      };
      setManagerAccess(nextAccess);
      writeStorageDurable(STORAGE_KEYS.manager, nextAccess);
      setCurrentPinInput("");
      setNewPinInput("");
    }

    setSettings(updatedSettings);
    writeStorageDurable(STORAGE_KEYS.settings, updatedSettings);
    showToast("ההגדרות והמחירון נשמרו בהצלחה");
  }

  function handleSendEmailReport() {
    if (isDailyReportSentToday) {
      showToast("הדוח היומי כבר נשלח היום — ייפתח מחדש מחר", "error");
      return;
    }

    const email = String(settings.report_email || mgrForm.report_email || "").trim();
    if (!email) {
      showToast("לא הוגדרה כתובת אימייל לדוחות (יש להגדיר במסך מנהל)", "error");
      return;
    }

    const liveReport = buildCalendarReports(sessions, settings, lastMonthlySentMonth);

    const todayKey = getCalendarDayKey(new Date());
    setLastDailySentDate(todayKey);
    writeStorageDurable(STORAGE_KEYS.lastDailySentDate, todayKey);

    if (liveReport.includeMonthly) {
      setLastMonthlySentMonth(liveReport.prevMonthKey);
      writeStorageDurable(STORAGE_KEYS.lastMonthlySentMonth, liveReport.prevMonthKey);
    }

    setLastSentReportModal({ report: liveReport, email });

    const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(
      liveReport.subject
    )}&body=${encodeURIComponent(liveReport.body)}`;

    try {
      window.location.assign(mailtoUrl);
    } catch {
      window.location.href = mailtoUrl;
    }
  }

  function handleResetDailyLock() {
    setLastDailySentDate("");
    writeStorageDurable(STORAGE_KEYS.lastDailySentDate, "");
    showToast("נעילת הדוח היומי אופסה — ניתן לשלוח שוב היום");
  }

  function handleResetMonthlyLock() {
    setLastMonthlySentMonth("");
    writeStorageDurable(STORAGE_KEYS.lastMonthlySentMonth, "");
    showToast("סטטוס הדוח החודשי אופס — הדוח החודשי יצורף לשליחה הבאה");
  }

  function handleResetAllData() {
    const seeded = createSeedSessions(settings);
    setSessions(seeded);
    writeStorageDurable(STORAGE_KEYS.sessions, seeded);
    setLastMonthlySentMonth("");
    writeStorageDurable(STORAGE_KEYS.lastMonthlySentMonth, "");
    setLastDailySentDate("");
    writeStorageDurable(STORAGE_KEYS.lastDailySentDate, "");
    showToast("נתוני הדמו ונעילות הדוחות אופסו");
  }

  function handleExportBackupJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings,
      managerAccess,
      sessions,
      lastDailySentDate,
      lastMonthlySentMonth,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `parking-backup-${getCalendarDayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("קובץ גיבוי JSON הורד למכשיר");
  }

  function handleImportBackupJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (parsed.settings) {
          const mergedSettings = { ...DEFAULT_SETTINGS, ...parsed.settings };
          setSettings(mergedSettings);
          writeStorageDurable(STORAGE_KEYS.settings, mergedSettings);
        }
        if (parsed.managerAccess) {
          const mergedMgr = { ...DEFAULT_MANAGER, ...parsed.managerAccess };
          setManagerAccess(mergedMgr);
          writeStorageDurable(STORAGE_KEYS.manager, mergedMgr);
        }
        if (Array.isArray(parsed.sessions)) {
          setSessions(parsed.sessions);
          writeStorageDurable(STORAGE_KEYS.sessions, parsed.sessions);
        }
        if (typeof parsed.lastDailySentDate === "string") {
          setLastDailySentDate(parsed.lastDailySentDate);
          writeStorageDurable(STORAGE_KEYS.lastDailySentDate, parsed.lastDailySentDate);
        }
        if (typeof parsed.lastMonthlySentMonth === "string") {
          setLastMonthlySentMonth(parsed.lastMonthlySentMonth);
          writeStorageDurable(STORAGE_KEYS.lastMonthlySentMonth, parsed.lastMonthlySentMonth);
        }
        showToast("קובץ הגיבוי והמחירון נטענו בהצלחה");
      } catch {
        showToast("קובץ גיבוי לא תקין", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const dateHeaderLabel = new Date(nowMs).toLocaleDateString("he-IL", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const navItems = [
    { id: "dashboard", label: "ראשי", icon: LayoutDashboard },
    { id: "pricing", label: "מחירון", icon: Receipt },
    ...(managerUnlocked
      ? [
          { id: "history", label: "היסטוריה", icon: History },
          { id: "manager", label: "ניהול ודוחות", icon: SlidersHorizontal },
        ]
      : []),
  ];

  const filteredHistory = completedSessions.filter((s) => {
    if (!historySearch.trim()) return true;
    const q = normalizePlate(historySearch);
    return normalizePlate(s.plate_key || s.vehicle_number).includes(q);
  });

  const simPreview = useMemo(() => {
    const base = new Date();
    const entry = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 17, 0, 0);
    const exit = new Date(entry.getTime() + simDuration * 60000);
    return calculateCost(entry, exit, settings);
  }, [simDuration, settings]);

  return (
    <div dir="rtl" className="min-h-screen bg-[#f7f7f4] text-stone-900 selection:bg-emerald-900 selection:text-white">
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#f7f7f4]/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-8">
          <button type="button" onClick={() => setTab("dashboard")} className="flex items-center gap-2.5 text-right">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-900 text-white shadow-2xs">
              <SquareParking className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <span className="hidden sm:block">
              <span className="block text-sm font-bold leading-tight text-stone-900">{settings.lot_name}</span>
              <span className="block text-[11px] leading-tight text-stone-500">מערכת ניהול חניון</span>
            </span>
          </button>

          <nav className="flex items-center gap-1 rounded-full border border-stone-200 bg-white p-1 shadow-2xs">
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:px-4 sm:text-[13px] ${
                    active ? "bg-emerald-900 text-white" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.9} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {managerUnlocked ? (
              <button
                type="button"
                onClick={handleLockManager}
                title="יציאה ממצב מנהל"
                className="flex items-center gap-1.5 rounded-full border border-emerald-800/30 bg-emerald-900/10 px-3 py-1.5 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-900/15"
              >
                <ShieldCheck className="h-4 w-4" />
                <span className="hidden sm:inline">מצב מנהל · יציאה</span>
              </button>
            ) : (
              <span className="hidden rounded-full border border-stone-200 bg-white px-3 py-1 text-[11px] text-stone-500 md:inline-block">
                מצב מפעיל
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-7 sm:px-8 sm:pt-10">
        {tab === "dashboard" && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold tracking-[0.22em] text-stone-400">סקירה יומית</span>
                <h1 className="text-3xl font-bold tracking-tight text-stone-900 sm:text-[40px] sm:leading-[1.1]">
                  ניהול החניון
                </h1>
                <p className="mt-1 text-sm text-stone-500">{dateHeaderLabel}</p>
              </div>

              <div className="flex flex-col items-start gap-1.5 sm:items-end">
                <button
                  type="button"
                  onClick={handleSendEmailReport}
                  disabled={isDailyReportSentToday}
                  className={`flex items-center gap-2.5 rounded-2xl px-5 py-3.5 text-sm font-semibold shadow-xs transition-all ${
                    isDailyReportSentToday
                      ? "cursor-not-allowed border border-stone-200 bg-stone-100 text-stone-400"
                      : "bg-emerald-900 text-white hover:bg-emerald-800 active:scale-[0.99]"
                  }`}
                >
                  {isDailyReportSentToday ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      <span>הדוח היומי כבר נשלח היום</span>
                    </>
                  ) : (
                    <>
                      <Mail className="h-4 w-4" />
                      <span>שלח דוח יומי למייל</span>
                    </>
                  )}
                </button>
                <span className="text-[11px] text-stone-500">
                  {isDailyReportSentToday
                    ? "ננעל לאחר שליחה · ייפתח מחדש מחר"
                    : `כולל דוח אתמול${calendarReport.includeMonthly ? ` + סיכום ${calendarReport.prevMonthName}` : ""}`}
                </span>
              </div>
            </div>

            <div className="mt-7 grid gap-4 md:grid-cols-2">
              <ActionPanel
                tone="entry"
                icon={LogIn}
                title="כניסת רכב"
                subtitle="רישום רכב שנכנס לחניון עם תאריך ושעת כניסה מדויקים"
                value={entryPlate}
                onChange={(val) => {
                  setEntryPlate(val);
                  setEntryError("");
                }}
                onSubmit={handleVehicleEntry}
                buttonLabel="רשום כניסה"
                error={entryError}
              />

              <ActionPanel
                tone="exit"
                icon={LogOut}
                title="יציאת רכב"
                subtitle="חישוב עלות החנייה לפי המחירון ושחרור הרכב"
                value={exitPlate}
                onChange={(val) => {
                  setExitPlate(val);
                  setExitError("");
                }}
                onSubmit={handleVehicleExit}
                buttonLabel="חשב יציאה"
                error={exitError}
              />
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 sm:gap-4">
              <StatCard
                label="בחניון כעת"
                value={`${parkedVehicles.length} / ${settings.capacity}`}
                hint={`תפוסה ${Math.min(100, Math.round((parkedVehicles.length / Math.max(1, settings.capacity)) * 100))}%`}
              />
              <StatCard label="כניסות היום" value={todayStats.todayEntries} hint="מאז חצות" />
              <StatCard label="הכנסות היום" value={money(todayStats.todayRevenue)} hint="חניות שנסגרו" tone="accent" />
            </div>

            <section className="mt-9">
              <div className="mb-3.5 flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-stone-900">רכבים בחניון</h2>
                  <p className="text-[13px] text-stone-500">מי נמצא כרגע בחניון וכמה זמן חונה</p>
                </div>
              </div>

              {!parkedVehicles.length ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-stone-300 bg-white/60 py-14 text-center">
                  <Car className="h-7 w-7 text-stone-400" strokeWidth={1.6} />
                  <p className="text-sm text-stone-500">אין רכבים בחניון כרגע</p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs">
                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr className="bg-stone-100/80 text-[11px] font-semibold tracking-wider text-stone-500">
                        <th className="px-4 py-3">מספר רכב</th>
                        <th className="px-4 py-3">שעת כניסה</th>
                        <th className="px-4 py-3">זמן חנייה</th>
                        <th className="px-4 py-3 text-left">פעולה</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parkedVehicles.map((v) => (
                        <tr
                          key={v.id}
                          className="border-t border-stone-200/70 text-sm transition-colors hover:bg-stone-50"
                        >
                          <td dir="ltr" className="px-4 py-3.5 text-right font-mono font-bold text-stone-900">
                            {v.vehicle_number}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-stone-600">{timeLabel(v.entry_time)}</td>
                          <td className="px-4 py-3.5 font-mono text-stone-800">
                            {durationLabel(minutesBetween(v.entry_time, nowMs))}
                          </td>
                          <td className="px-4 py-3 text-left">
                            <button
                              type="button"
                              onClick={() => openExitForPlate(v.vehicle_number)}
                              className="rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 transition-colors hover:border-stone-900 hover:bg-stone-900 hover:text-white"
                            >
                              יציאה
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        {tab === "pricing" && (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-[0.22em] text-stone-400">תעריפי חניון</span>
              <h1 className="text-3xl font-bold tracking-tight text-stone-900">מחירון החניון</h1>
              <p className="mt-1 text-sm text-stone-500">תעריפים עדכניים ומחשבון הדמיה לבדיקת עלות</p>
            </div>

            <div className="mt-7 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
              <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-500">תעריפים פעילים</span>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-[11px] font-medium text-stone-600">
                    {managerUnlocked ? "ניתן לעריכה במסך ניהול ודוחות" : "לצפייה בלבד"}
                  </span>
                </div>

                <div className="mt-4 flex items-baseline justify-between border-b border-stone-200/70 pb-3">
                  <span className="text-xs text-stone-500">זמן חינם מהכניסה</span>
                  <span className="font-mono text-sm font-bold text-emerald-800">{settings.free_minutes} דק׳</span>
                </div>

                {[
                  { key: "day", title: "תעריף יום", window: `${settings.day_start}–${settings.day_end}` },
                  { key: "night", title: "תעריף לילה", window: `${settings.day_end}–${settings.day_start}` },
                ].map((period) => (
                  <div key={period.key} className="mt-4 rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-stone-900">{period.title}</h2>
                      <span className="font-mono text-xs text-stone-500">{period.window}</span>
                    </div>
                    <div className="mt-2.5 space-y-2 text-xs">
                      <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                        <span className="text-stone-500">60 דקות ראשונות</span>
                        <span className="font-mono font-semibold text-stone-900">
                          {money(settings[`${period.key}_first_60`])}
                        </span>
                      </div>
                      <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                        <span className="text-stone-500">כל דקה נוספת</span>
                        <span className="font-mono font-semibold text-stone-900">
                          {money(settings[`${period.key}_per_minute`])}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-stone-500">מקסימום בתקופה</span>
                        <span className="font-mono font-semibold text-stone-900">
                          {Number(settings[`${period.key}_max`]) > 0
                            ? money(settings[`${period.key}_max`])
                            : "ללא תקרה"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}

                <p className="mt-4 rounded-xl bg-stone-100 px-4 py-3 text-xs leading-relaxed text-stone-600">
                  החיוב לפי דקות: 60 הדקות הראשונות בתעריף קבוע, כל דקה שלאחריהן בתעריף לדקה, ועד לתקרה של אותה
                  תקופה. חנייה שמתפרסת על יום ולילה מחויבת בנפרד בכל תקופה.
                </p>
              </div>

              <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs sm:p-7">
                <span className="text-[11px] font-semibold tracking-wider text-stone-400">מחשבון הדמיה</span>
                <p className="mt-1.5 text-sm font-bold text-stone-900">
                  כניסה ב־17:00 למשך {shortDuration(simDuration)}
                </p>

                <div className="mt-3">
                  <input
                    type="range"
                    min="5"
                    max="600"
                    step="5"
                    value={simDuration}
                    onChange={(e) => setSimDuration(Number(e.target.value))}
                    className="w-full accent-emerald-900"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-stone-400">
                    <span>5 דק׳</span>
                    <span>5 שעות</span>
                    <span>10 שעות</span>
                  </div>
                </div>

                <div className="mt-4">
                  {simPreview.isFree ? (
                    <p className="text-sm text-emerald-800">
                      בתוך זמן החינם (עד {simPreview.freeMinutes} דק׳) — ללא חיוב
                    </p>
                  ) : (
                    <CostBreakdown parts={simPreview.breakdown} />
                  )}
                </div>

                <div className="mt-5 flex items-end justify-between rounded-2xl bg-emerald-900 px-5 py-4 text-white">
                  <span className="text-xs font-medium opacity-85">לתשלום בסימולציה</span>
                  <span className="font-mono text-3xl font-bold">{money(simPreview.amount)}</span>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === "history" && managerUnlocked && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.22em] text-stone-400">ארכיון חניות</span>
                <h1 className="text-3xl font-bold tracking-tight text-stone-900">היסטוריית חניות</h1>
                <p className="mt-1 text-sm text-stone-500">כל החניות שהסתיימו ושולמו ({completedSessions.length})</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-stone-400" />
                <input
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="חיפוש לפי מספר רכב..."
                  className="w-full rounded-xl border border-stone-300 bg-white py-2 pl-3 pr-9 text-sm outline-none focus:border-emerald-800"
                />
              </div>
            </div>

            <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-2xs">
              {!filteredHistory.length ? (
                <div className="py-12 text-center text-sm text-stone-500">לא נמצאו חניות להצגה</div>
              ) : (
                <table className="w-full min-w-[600px] border-collapse text-right">
                  <thead>
                    <tr className="bg-stone-100/80 text-[11px] font-semibold tracking-wider text-stone-500">
                      <th className="px-4 py-3">מספר רכב</th>
                      <th className="px-4 py-3">כניסה</th>
                      <th className="px-4 py-3">יציאה</th>
                      <th className="px-4 py-3">משך</th>
                      <th className="px-4 py-3">תשלום</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((s) => (
                      <tr key={s.id} className="border-t border-stone-200/70 text-sm hover:bg-stone-50">
                        <td dir="ltr" className="px-4 py-3.5 text-right font-mono font-bold text-stone-900">
                          {s.vehicle_number}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-stone-500">{dateTimeLabel(s.entry_time)}</td>
                        <td className="px-4 py-3.5 font-mono text-stone-500">{dateTimeLabel(s.exit_time)}</td>
                        <td className="px-4 py-3.5 font-mono text-stone-600">
                          {durationLabel(s.duration_minutes)}
                        </td>
                        <td className="px-4 py-3.5 font-mono font-bold text-emerald-900">{money(s.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}

        {tab === "manager" && managerUnlocked && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.22em] text-emerald-800">אזור מאובטח</span>
                <h1 className="text-3xl font-bold tracking-tight text-stone-900">ניהול מחירון ודוחות</h1>
                <p className="mt-1 text-sm text-stone-500">
                  הגדרות החניון, מייל לשליחת דוחות ותצוגה מקדימה של הדוחות
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBackupJson}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <Download className="h-4 w-4" />
                  ייצוא גיבוי JSON
                </button>
                <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100">
                  <Upload className="h-4 w-4" />
                  ייבוא גיבוי JSON
                  <input type="file" accept="application/json" onChange={handleImportBackupJson} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={handleResetAllData}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <Database className="h-4 w-4" />
                  טען נתוני דמו
                </button>
                <button
                  type="button"
                  onClick={handleLockManager}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-800" />
                  יציאה ממצב מנהל
                </button>
              </div>
            </div>

            <section className="rounded-3xl border border-emerald-900/20 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
                    <Mail className="h-5 w-5 text-emerald-800" />
                    תצוגה מקדימה לדוח המייל (נשלח מהמסך הראשי)
                  </h2>
                  <p className="mt-0.5 text-xs text-stone-500">
                    כפתור השליחה נמצא במסך הראשי ופועל פעם אחת ביום קלנדרי עבור סיכום אתמול, ומצרף דוח חודשי כל עוד לא נשלח עבור החודש הקלנדרי הקודם.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetDailyLock}
                    className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    אפס נעילה יומית
                  </button>
                  <button
                    type="button"
                    onClick={handleResetMonthlyLock}
                    className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    אפס סטטוס דוח חודשי
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-800">דוח יומי — היום הקלנדרי הקודם</span>
                    <Calendar className="h-4 w-4 text-stone-400" />
                  </div>
                  <p className="mt-0.5 text-xs text-stone-500">{calendarReport.yesterdayLabel}</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">הכנסות</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-emerald-900">
                        {money(calendarReport.dailyMetrics.revenue)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">יציאות</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-stone-900">
                        {calendarReport.dailyMetrics.completedCount}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">תפוסה ממוצעת</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-stone-900">
                        {calendarReport.dailyMetrics.avgOccupancyPct}%
                      </span>
                    </div>
                  </div>
                </div>

                <div
                  className={`rounded-2xl border p-4 ${
                    calendarReport.includeMonthly
                      ? "border-emerald-800/30 bg-emerald-900/5"
                      : "border-stone-200 bg-stone-50/40 opacity-75"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-800">
                      דוח חודשי — {calendarReport.prevMonthName}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        calendarReport.includeMonthly ? "bg-emerald-900 text-white" : "bg-stone-200 text-stone-600"
                      }`}
                    >
                      {calendarReport.includeMonthly ? "יצורף למייל כעת" : "כבר נשלח עבור חודש זה"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-stone-500">מצורף אוטומטית כל עוד טרם נשלח עבור החודש הקודם</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">הכנסות חודש</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-emerald-900">
                        {money(calendarReport.monthlyMetrics.revenue)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">סה״כ חניות</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-stone-900">
                        {calendarReport.monthlyMetrics.completedCount}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <span className="block text-[10px] text-stone-400">תפוסה ממוצעת</span>
                      <span className="mt-0.5 block font-mono text-base font-bold text-stone-900">
                        {calendarReport.monthlyMetrics.avgOccupancyPct}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <span className="text-[11px] font-semibold text-stone-500">תצוגה מקדימה של תוכן המייל:</span>
                <pre className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-stone-200 bg-stone-50 p-4 font-sans text-xs leading-relaxed text-stone-800">
                  {calendarReport.body}
                </pre>
              </div>
            </section>

            <form
              onSubmit={handleSaveManagerSettings}
              className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs sm:p-7"
            >
              <h2 className="text-lg font-bold text-stone-900">הגדרות מערכת ומחירון</h2>
              <p className="mt-0.5 text-xs text-stone-500">כל שינוי נשמר מקומית ונכנס לתוקף מיידית</p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-600">שם החניון</label>
                  <input
                    value={mgrForm.lot_name}
                    onChange={(e) => setMgrForm({ ...mgrForm, lot_name: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600">מספר מקומות בחניון</label>
                  <input
                    type="number"
                    min="1"
                    value={mgrForm.capacity}
                    onChange={(e) => setMgrForm({ ...mgrForm, capacity: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600">זמן חינם (דקות)</label>
                  <input
                    type="number"
                    min="0"
                    value={mgrForm.free_minutes}
                    onChange={(e) => setMgrForm({ ...mgrForm, free_minutes: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600">כתובת מייל לדוחות</label>
                  <input
                    type="email"
                    dir="ltr"
                    placeholder="owner@parking.co.il"
                    value={mgrForm.report_email || ""}
                    onChange={(e) => setMgrForm({ ...mgrForm, report_email: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-800"
                  />
                </div>
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <h3 className="text-sm font-bold text-stone-900">תעריף יום</h3>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] text-stone-500">שעת התחלה</label>
                      <input
                        type="time"
                        value={mgrForm.day_start}
                        onChange={(e) => setMgrForm({ ...mgrForm, day_start: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">שעת סיום</label>
                      <input
                        type="time"
                        value={mgrForm.day_end}
                        onChange={(e) => setMgrForm({ ...mgrForm, day_end: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">60 דק׳ ראשונות (₪)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={mgrForm.day_first_60}
                        onChange={(e) => setMgrForm({ ...mgrForm, day_first_60: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">כל דקה נוספת (₪)</label>
                      <input
                        type="number"
                        step="0.05"
                        value={mgrForm.day_per_minute}
                        onChange={(e) => setMgrForm({ ...mgrForm, day_per_minute: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">תקרת יום (₪)</label>
                      <input
                        type="number"
                        step="1"
                        value={mgrForm.day_max}
                        onChange={(e) => setMgrForm({ ...mgrForm, day_max: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <h3 className="text-sm font-bold text-stone-900">
                    תעריף לילה ({mgrForm.day_end}–{mgrForm.day_start})
                  </h3>
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-stone-500">60 דק׳ ראשונות (₪)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={mgrForm.night_first_60}
                        onChange={(e) => setMgrForm({ ...mgrForm, night_first_60: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">כל דקה נוספת (₪)</label>
                      <input
                        type="number"
                        step="0.05"
                        value={mgrForm.night_per_minute}
                        onChange={(e) => setMgrForm({ ...mgrForm, night_per_minute: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500">תקרת לילה (₪)</label>
                      <input
                        type="number"
                        step="1"
                        value={mgrForm.night_max}
                        onChange={(e) => setMgrForm({ ...mgrForm, night_max: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-stone-200 p-4">
                <h3 className="text-sm font-bold text-stone-900">אבטחת גישת מנהל</h3>
                <p className="mt-0.5 text-xs text-stone-500">
                  לשינוי מספר הרכב הסודי או הסיסמה, הזן תחילה את הסיסמה הנוכחית
                </p>
                <div className="mt-3 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-600">מספר רכב סודי למנהל</label>
                    <input
                      dir="ltr"
                      value={secretPlateInput}
                      onChange={(e) => setSecretPlateInput(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-600">סיסמה נוכחית</label>
                    <input
                      type="password"
                      value={currentPinInput}
                      onChange={(e) => setCurrentPinInput(e.target.value)}
                      placeholder="נדרש לשינוי"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-600">סיסמה חדשה</label>
                    <input
                      type="password"
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value)}
                      placeholder="השאר ריק ללא שינוי"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  type="submit"
                  className="flex items-center gap-2 rounded-xl bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-stone-800"
                >
                  <Save className="h-4 w-4" />
                  שמור הגדרות ומחירון
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      <ExitDialog preview={exitPreview} onClose={() => setExitPreview(null)} onConfirm={confirmExitRelease} />

      <ManagerUnlockDialog
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
        expectedPin={managerAccess.pin}
        onSuccess={handleManagerUnlocked}
      />

      <SentReportPreviewModal
        reportData={lastSentReportModal?.report}
        email={lastSentReportModal?.email}
        onClose={() => setLastSentReportModal(null)}
        onCopy={() => {
          if (lastSentReportModal?.report?.body) {
            navigator.clipboard?.writeText(lastSentReportModal.report.body);
            showToast("תוכן הדוח הועתק ללוח");
          }
        }}
      />

      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-stone-900 px-5 py-3 text-xs font-semibold text-white shadow-xl sm:text-sm">
          {toastMsg.type === "error" ? (
            <AlertCircle className="h-4 w-4 text-red-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          )}
          <span>{toastMsg.text}</span>
        </div>
      )}
    </div>
  );
}
