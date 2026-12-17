import React, { useState, useEffect, useMemo } from "react";

// ============================================================================
// מפתחות אחסון מקומי והגדרות ברירת מחדל
// ============================================================================
const STORAGE_KEY = "parking_smart_app_v3";
const LOCAL_SHIFT_KEY = "parking_smart_local_worker_shift_v1";

const DEFAULT_SETTINGS = {
  total_spots: 80,
  free_minutes: 15,
  freeMinutes: 15,
  secret_plate: "99999999",
  manager_pin: "1234",
  unreg_exit_mode: "last_shift_start", // "last_shift_start" | "midnight_today" | "custom_time"
  unreg_custom_time: "07:00",
  day_start: "07:00",
  dayStart: "07:00",
  day_end: "19:00",
  dayEnd: "19:00",
  day_first_hour_minute_rate: 0.35,
  dayFirstHourMinuteRate: 0.35,
  day_additional_minute_rate: 0.2,
  dayExtraMinuteRate: 0.2,
  day_max_block_charge: 60,
  dayMaxCap: 60,
  night_first_hour_minute_rate: 0.25,
  nightFirstHourMinuteRate: 0.25,
  night_additional_minute_rate: 0.15,
  nightExtraMinuteRate: 0.15,
  night_max_block_charge: 40,
  nightMaxCap: 40,
  sheets_url: "",
  sheets_password: "",
  auto_sync: true,
  report_email: "manager@parking.co.il",
  report_subject: "דוח ניהול חניון חכם",
};

function pad2(num) {
  return String(num).padStart(2, "0");
}

function getLocalDateKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}-${pad2(valid.getDate())}`;
}

function getLocalMonthKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}`;
}

function toDateTimeLocalValue(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}-${pad2(valid.getDate())}T${pad2(valid.getHours())}:${pad2(valid.getMinutes())}`;
}

function formatCurrency(val) {
  const rounded = Math.round((Number(val) || 0) * 100) / 100;
  const formatted = rounded.toLocaleString("he-IL", {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ₪`;
}

// פורמט 24 שעות קשיח (HH:MM)
function formatTime24(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// פורמט תאריך + 24 שעות (DD.MM.YYYY HH:MM)
function formatDateTime24(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDurationMinutes(minsInput) {
  const mins = Math.max(0, Math.round(Number(minsInput) || 0));
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem} דקות`;
  if (rem === 0) return `${hours} שעות`;
  return `${hours} שעות ו-${rem} דקות`;
}

function normalizePlate(raw) {
  return String(raw || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9A-Za-z\u0590-\u05FF]/g, "")
    .trim()
    .toUpperCase();
}

function normalizePricingSettings(rawSettings) {
  const s = { ...DEFAULT_SETTINGS, ...(rawSettings || {}) };
  const freeMinutes = Math.max(0, Number(s.freeMinutes ?? s.free_minutes ?? 0) || 0);
  const dayStart = s.dayStart || s.day_start || "07:00";
  const dayEnd = s.dayEnd || s.day_end || "19:00";

  const dayFirstHourMinuteRate = Math.max(0, Number(s.dayFirstHourMinuteRate ?? s.day_first_hour_minute_rate ?? 0.35) || 0);
  const dayExtraMinuteRate = Math.max(0, Number(s.dayExtraMinuteRate ?? s.day_additional_minute_rate ?? 0.2) || 0);
  const dayMaxCap = Math.max(0, Number(s.dayMaxCap ?? s.day_max_block_charge ?? 0) || 0);

  const nightFirstHourMinuteRate = Math.max(0, Number(s.nightFirstHourMinuteRate ?? s.night_first_hour_minute_rate ?? 0.25) || 0);
  const nightExtraMinuteRate = Math.max(0, Number(s.nightExtraMinuteRate ?? s.night_additional_minute_rate ?? 0.15) || 0);
  const nightMaxCap = Math.max(0, Number(s.nightMaxCap ?? s.night_max_block_charge ?? 0) || 0);

  return {
    ...s,
    total_spots: Math.max(1, Number(s.total_spots) || 80),
    free_minutes: freeMinutes,
    freeMinutes,
    secret_plate: normalizePlate(s.secret_plate) || "99999999",
    manager_pin: String(s.manager_pin || "1234").trim() || "1234",
    day_start: dayStart,
    dayStart,
    day_end: dayEnd,
    dayEnd,
    day_first_hour_minute_rate: dayFirstHourMinuteRate,
    dayFirstHourMinuteRate,
    day_additional_minute_rate: dayExtraMinuteRate,
    dayExtraMinuteRate,
    day_max_block_charge: dayMaxCap,
    dayMaxCap,
    night_first_hour_minute_rate: nightFirstHourMinuteRate,
    nightFirstHourMinuteRate,
    night_additional_minute_rate: nightExtraMinuteRate,
    nightExtraMinuteRate,
    night_max_block_charge: nightMaxCap,
    nightMaxCap,
  };
}

// ============================================================================
// מנוע תמחור יום / לילה מצטבר
// ============================================================================
function parseMinutesOfDay(hhmm, fallbackMinutes) {
  const parts = String(hhmm || "").split(":");
  if (parts.length !== 2) return fallbackMinutes;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return fallbackMinutes;
  return h * 60 + m;
}

function isDaytimeAtMinute(dateObj, settings) {
  const minOfDay = dateObj.getHours() * 60 + dateObj.getMinutes();
  const dayStart = parseMinutesOfDay(settings.dayStart ?? settings.day_start, 7 * 60);
  const dayEnd = parseMinutesOfDay(settings.dayEnd ?? settings.day_end, 19 * 60);
  if (dayStart === dayEnd) return true;
  if (dayStart < dayEnd) return minOfDay >= dayStart && minOfDay < dayEnd;
  return minOfDay >= dayStart || minOfDay < dayEnd;
}

function scoreBlock(minutesInBlock, period, settings) {
  const norm = normalizePricingSettings(settings);
  const firstHourMinuteRate = period === "day" ? norm.dayFirstHourMinuteRate : norm.nightFirstHourMinuteRate;
  const extraRatePerMinute = period === "day" ? norm.dayExtraMinuteRate : norm.nightExtraMinuteRate;
  const cap = period === "day" ? norm.dayMaxCap : norm.nightMaxCap;

  if (minutesInBlock <= 0) {
    return { charge: 0, first60Minutes: 0, firstHourMinuteRate, extraMinutes: 0, extraRatePerMinute, cap, capped: false };
  }
  const first60Minutes = Math.min(60, minutesInBlock);
  const extraMinutes = Math.max(0, minutesInBlock - 60);
  const rawCharge = first60Minutes * firstHourMinuteRate + extraMinutes * extraRatePerMinute;
  const capped = cap > 0 && rawCharge > cap;
  const finalVal = cap > 0 ? Math.min(rawCharge, cap) : rawCharge;
  return {
    charge: Math.round(finalVal * 100) / 100,
    first60Minutes,
    firstHourMinuteRate,
    extraMinutes,
    extraRatePerMinute,
    cap,
    capped,
  };
}

function calculateParkingCost(entryIso, exitIso, settingsOverride) {
  const settings = normalizePricingSettings(settingsOverride || DEFAULT_SETTINGS);
  const start = new Date(entryIso);
  const end = new Date(exitIso);
  const freeMins = Math.max(0, Number(settings.freeMinutes ?? settings.free_minutes) || 0);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return { amount: 0, totalMinutes: 0, isFreeShortStay: true, blocks: [], note: "משך חנייה 0 דקות" };
  }

  const elapsedMinutes = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 60000));
  if (elapsedMinutes <= freeMins) {
    return {
      amount: 0,
      totalMinutes: elapsedMinutes,
      isFreeShortStay: true,
      blocks: [],
      note: `חנייה קצרה חינם (עד ${freeMins} דקות)`,
    };
  }

  const blocks = [];
  let activeBlock = null;
  for (let i = 0; i < elapsedMinutes; i++) {
    const tick = new Date(start.getTime() + i * 60000);
    const period = isDaytimeAtMinute(tick, settings) ? "day" : "night";
    if (!activeBlock || activeBlock.period !== period) {
      if (activeBlock) blocks.push(activeBlock);
      activeBlock = {
        period,
        periodLabel: period === "day" ? "בלוק יום" : "בלוק לילה",
        startDate: tick,
        endDate: new Date(tick.getTime() + 60000),
        minutes: 1,
      };
    } else {
      activeBlock.minutes += 1;
      activeBlock.endDate = new Date(tick.getTime() + 60000);
    }
  }
  if (activeBlock) blocks.push(activeBlock);

  let cumulativeAmount = 0;
  const detailedBlocks = blocks.map((blk, idx) => {
    const scored = scoreBlock(blk.minutes, blk.period, settings);
    cumulativeAmount = Math.round((cumulativeAmount + scored.charge) * 100) / 100;
    return {
      blockIndex: idx + 1,
      period: blk.period,
      periodLabel: blk.periodLabel,
      fromLabel: formatDateTime24(blk.startDate),
      toLabel: formatDateTime24(blk.endDate),
      minutes: blk.minutes,
      ...scored,
      cumulativeAmount,
    };
  });

  return { amount: cumulativeAmount, totalMinutes: elapsedMinutes, isFreeShortStay: false, blocks: detailedBlocks, note: "" };
}

// ============================================================================
// מיזוג חכם בין מכשירים למניעת דריסת נתונים בענן
// ============================================================================
function mergeCloudAndLocalState(localState, cloudState) {
  if (!cloudState || typeof cloudState !== "object") return localState;

  const mergedHistoryMap = new Map();
  [...(cloudState.history || []), ...(localState.history || [])].forEach((item) => {
    if (item && item.id) mergedHistoryMap.set(item.id, item);
  });
  const mergedHistory = Array.from(mergedHistoryMap.values()).sort(
    (a, b) => new Date(b.exit_time || b.entry_time).getTime() - new Date(a.exit_time || a.entry_time).getTime()
  );

  const exitedOrCleanedPlates = new Set(
    mergedHistory
      .filter((h) => Date.now() - new Date(h.exit_time || h.cleaned_at || 0).getTime() < 12 * 3600000)
      .map((h) => normalizePlate(h.plate))
  );

  const activeMap = new Map();
  [...(cloudState.activeCars || []), ...(localState.activeCars || [])].forEach((car) => {
    if (!car || !car.plate) return;
    const normPlate = normalizePlate(car.plate);
    if (!exitedOrCleanedPlates.has(normPlate) && !activeMap.has(normPlate)) {
      activeMap.set(normPlate, car);
    }
  });

  const shiftsMap = new Map();
  [...(cloudState.shifts || []), ...(localState.shifts || [])].forEach((s) => {
    if (!s || !s.id) return;
    const existing = shiftsMap.get(s.id);
    if (!existing || (!existing.end_time && s.end_time)) {
      shiftsMap.set(s.id, s);
    }
  });

  const exceptionsMap = new Map();
  [...(cloudState.exceptions || []), ...(localState.exceptions || [])].forEach((ex) => {
    if (ex && ex.id) exceptionsMap.set(ex.id, ex);
  });

  return {
    ...localState,
    settings: normalizePricingSettings({ ...(cloudState.settings || {}), ...(localState.settings || {}) }),
    activeCars: Array.from(activeMap.values()),
    history: mergedHistory,
    exceptions: Array.from(exceptionsMap.values()),
    shifts: Array.from(shiftsMap.values()).sort(
      (a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime()
    ),
  };
}

export default function ParkingApp() {
  const [state, setState] = useState(() => {
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const monthKey = getLocalMonthKey(now);
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          settings: normalizePricingSettings(parsed.settings),
          activeCars: Array.isArray(parsed.activeCars) ? parsed.activeCars : [],
          history: Array.isArray(parsed.history) ? parsed.history : [],
          exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [],
          shifts: Array.isArray(parsed.shifts) ? parsed.shifts : [],
          syncStatus: parsed.syncStatus || "disconnected",
          lastSyncAt: parsed.lastSyncAt || "",
          selectedReportDate: parsed.selectedReportDate || todayKey,
          selectedReportMonth: parsed.selectedReportMonth || monthKey,
        };
      }
    } catch (e) {
      console.error(e);
    }
    return {
      settings: normalizePricingSettings(DEFAULT_SETTINGS),
      activeCars: [],
      history: [],
      exceptions: [],
      shifts: [],
      syncStatus: "disconnected",
      lastSyncAt: "",
      selectedReportDate: todayKey,
      selectedReportMonth: monthKey,
    };
  });

  // משמרת מקומית של העובד במכשיר הנוכחי בלבד (פרטיות)
  const [localWorkerShift, setLocalWorkerShift] = useState(() => {
    try {
      const raw = window.localStorage.getItem(LOCAL_SHIFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [isManager, setIsManager] = useState(false);
  const [activeTab, setActiveTab] = useState("operations");
  const [nowTick, setNowTick] = useState(() => new Date());

  // טפסים וקלטים
  const [entryPlate, setEntryPlate] = useState("");
  const [entryError, setEntryError] = useState("");
  const [exitPlate, setExitPlate] = useState("");
  const [exitError, setExitError] = useState("");

  // משמרת עובד
  const [shiftWorkerName, setShiftWorkerName] = useState("");
  const [shiftError, setShiftError] = useState("");

  // מודאלים
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [breakdownCar, setBreakdownCar] = useState(null);
  const [showCleanupModal, setShowCleanupModal] = useState(false);

  // הגדרות מנהל & סימולטור
  const [settingsDraft, setSettingsDraft] = useState(() => normalizePricingSettings(state.settings));
  const [simStart, setSimStart] = useState(() => toDateTimeLocalValue(new Date(Date.now() - 90 * 60000)));
  const [simEnd, setSimEnd] = useState(() => toDateTimeLocalValue(new Date()));

  // היסטוריה, סטטיסטיקה ודוחות
  const [historyFilter, setHistoryFilter] = useState("all");
  const [statsStartDate, setStatsStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [statsEndDate, setStatsEndDate] = useState(() => getLocalDateKey(new Date()));
  const [lotReportStartDate, setLotReportStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [lotReportEndDate, setLotReportEndDate] = useState(() => getLocalDateKey(new Date()));
  const [hoursReportStartDate, setHoursReportStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [hoursReportEndDate, setHoursReportEndDate] = useState(() => getLocalDateKey(new Date()));
  const [selectedPayslipWorker, setSelectedPayslipWorker] = useState("ALL");

  // Toast
  const [toast, setToast] = useState({ visible: false, message: "", isError: false });
  const showToast = (message, isError = false) => {
    setToast({ visible: true, message, isError });
    setTimeout(() => setToast((prev) => ({ ...prev, visible: false })), 3400);
  };

  // שמירה מקומית
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error(e);
    }
  }, [state]);

  useEffect(() => {
    try {
      if (localWorkerShift) {
        window.localStorage.setItem(LOCAL_SHIFT_KEY, JSON.stringify(localWorkerShift));
      } else {
        window.localStorage.removeItem(LOCAL_SHIFT_KEY);
      }
    } catch (e) {
      console.error(e);
    }
  }, [localWorkerShift]);

  // שעון וריענון זמני שהייה
  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  // ==========================================================================
  // סנכרון דו-כיווני מול Google Sheets (GET למשיכה + POST לעדכון)
  // ==========================================================================
  const pullCloudStateGet = async (silent = false, overrideCredentials = null) => {
    const url = String(overrideCredentials?.sheets_url ?? state.settings.sheets_url ?? "").trim();
    const password = String(overrideCredentials?.sheets_password ?? state.settings.sheets_password ?? "").trim();
    if (!url) {
      if (!silent) showToast("לא הוגדרה כתובת Google Sheets", true);
      return false;
    }

    try {
      const parsedUrl = new URL(url);
      if (password) {
        parsedUrl.searchParams.set("password", password);
        parsedUrl.searchParams.set("token", password);
      }
      const res = await fetch(parsedUrl.toString(), { method: "GET", mode: "cors" });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }

      if (!res.ok || (data && (data.ok === false || data.error))) {
        setState((prev) => ({ ...prev, syncStatus: "fallback" }));
        if (!silent) showToast("החיבור ל-Google Sheets נכשל — בדוק כתובת וסיסמה", true);
        return false;
      }

      setState((prev) => {
        const merged = data && data.state ? mergeCloudAndLocalState(prev, data.state) : prev;
        return {
          ...merged,
          syncStatus: "connected",
          lastSyncAt: new Date().toISOString(),
        };
      });

      if (!silent) showToast("החיבור תקין והנתונים סונכרנו בהצלחה");
      return true;
    } catch {
      setState((prev) => ({ ...prev, syncStatus: "fallback" }));
      if (!silent) showToast("שגיאת רשת בחיבור ל-Google Sheets", true);
      return false;
    }
  };

  const syncStatePost = async (silent = false, overrideState = null) => {
    const targetState = overrideState || state;
    const url = String(targetState.settings.sheets_url || "").trim();
    const password = String(targetState.settings.sheets_password || "").trim();
    if (!url) {
      if (!silent) showToast("לא הוגדרה כתובת Google Sheets", true);
      return false;
    }

    try {
      const payload = {
        action: "syncState",
        password,
        token: password,
        timestamp: new Date().toISOString(),
        state: {
          settings: targetState.settings,
          activeCars: targetState.activeCars,
          history: targetState.history,
          exceptions: targetState.exceptions,
          shifts: targetState.shifts,
        },
      };

      const res = await fetch(url, {
        method: "POST",
        mode: "cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }

      if (!res.ok || (data && (data.ok === false || data.error))) {
        setState((prev) => ({ ...prev, syncStatus: "fallback" }));
        if (!silent) showToast("שגיאה בסנכרון ל-Google Sheets", true);
        return false;
      }

      setState((prev) => ({
        ...prev,
        syncStatus: "connected",
        lastSyncAt: new Date().toISOString(),
      }));
      if (!silent) showToast("הנתונים סונכרנו ל-Google Sheets בהצלחה");
      return true;
    } catch {
      setState((prev) => ({ ...prev, syncStatus: "fallback" }));
      if (!silent) showToast("שגיאת תקשורת מול Google Sheets", true);
      return false;
    }
  };

  // משיכת נתונים אוטומטית מהענן בפתיחת האפליקציה וסנכרון רקע מחזורי בין עובדים
  useEffect(() => {
    const url = String(state.settings.sheets_url || "").trim();
    if (!url) return;
    pullCloudStateGet(true);

    const bgSyncTimer = setInterval(() => {
      if (state.settings.auto_sync && String(state.settings.sheets_url || "").trim()) {
        pullCloudStateGet(true);
      }
    }, 20000);

    return () => clearInterval(bgSyncTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.settings.sheets_url, state.settings.auto_sync]);

  // ==========================================================================
  // פעולות כניסה ויציאה של רכבים
  // ==========================================================================
  const handleEntrySubmit = (e) => {
    e.preventDefault();
    setEntryError("");
    const plate = normalizePlate(entryPlate);
    const secretPlate = normalizePlate(state.settings.secret_plate) || "99999999";

    if (!plate) {
      setEntryError("יש להזין מספר רכב.");
      return;
    }

    if (plate === secretPlate) {
      if (isManager) {
        setEntryError("מספר רכב לא חוקי");
        showToast("מספר רכב לא חוקי", true);
        return;
      }
      setPinInput("");
      setPinError("");
      setShowPinModal(true);
      return;
    }

    if (plate.length < 4) {
      setEntryError("מספר רכב חייב להכיל לפחות 4 תווים.");
      return;
    }

    if (state.activeCars.some((c) => normalizePlate(c.plate) === plate)) {
      setEntryError(`רכב ${plate} כבר נמצא בחניון כעת.`);
      showToast(`רכב ${plate} כבר נמצא בחניון כעת`, true);
      return;
    }

    const newCar = {
      id: `car_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate,
      entry_time: new Date().toISOString(),
      status: "parked",
    };

    setState((prev) => {
      const nextState = {
        ...prev,
        activeCars: [newCar, ...prev.activeCars],
      };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });

    setEntryPlate("");
    showToast(`נרשמה כניסת רכב ${plate}`);
  };

  const resolveUnregisteredEntryIso = (exitDate) => {
    const mode = state.settings.unreg_exit_mode || "last_shift_start";
    if (mode === "last_shift_start") {
      const openShifts = state.shifts.filter((s) => !s.end_time);
      const latestShift = openShifts[0] || state.shifts[0];
      if (latestShift && latestShift.start_time) {
        const sDate = new Date(latestShift.start_time);
        if (!Number.isNaN(sDate.getTime()) && sDate <= exitDate) {
          return { entryIso: sDate.toISOString(), sourceLabel: `תחילת משמרת (${formatTime24(sDate)})` };
        }
      }
    }
    if (mode === "custom_time") {
      const [hh, mm] = String(state.settings.unreg_custom_time || "07:00").split(":").map(Number);
      const custom = new Date(exitDate);
      custom.setHours(Number.isFinite(hh) ? hh : 7, Number.isFinite(mm) ? mm : 0, 0, 0);
      if (custom > exitDate) custom.setDate(custom.getDate() - 1);
      return { entryIso: custom.toISOString(), sourceLabel: `שעה מוגדרת (${formatTime24(custom)})` };
    }
    const midnight = new Date(exitDate);
    midnight.setHours(0, 0, 0, 0);
    return { entryIso: midnight.toISOString(), sourceLabel: "חצות (00:00)" };
  };

  const completeCarExit = (carId) => {
    const car = state.activeCars.find((c) => c.id === carId);
    if (!car) return;
    const nowIso = new Date().toISOString();
    const calc = calculateParkingCost(car.entry_time, nowIso, state.settings);

    const record = {
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate: car.plate,
      entry_time: car.entry_time,
      exit_time: nowIso,
      amount: calc.amount,
      estimated_loss: 0,
      status: "completed",
      cleanup: false,
      dateKey: getLocalDateKey(nowIso),
      monthKey: getLocalMonthKey(nowIso),
      reason: "יציאה רגילה",
    };

    setState((prev) => {
      const nextState = {
        ...prev,
        activeCars: prev.activeCars.filter((c) => c.id !== carId),
        history: [record, ...prev.history],
      };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });

    showToast(`יציאת רכב ${car.plate} · חיוב ${formatCurrency(calc.amount)}`);
  };

  const handleManualExitSubmit = (e) => {
    e.preventDefault();
    setExitError("");
    const plate = normalizePlate(exitPlate);
    if (!plate) {
      setExitError("יש להזין מספר רכב ליציאה.");
      return;
    }

    const existing = state.activeCars.find((c) => normalizePlate(c.plate) === plate);
    if (existing) {
      setExitPlate("");
      completeCarExit(existing.id);
      return;
    }

    // יציאת רכב שאינו מופיע ברשימת החונים
    const now = new Date();
    const nowIso = now.toISOString();
    const { entryIso, sourceLabel } = resolveUnregisteredEntryIso(now);
    const calc = calculateParkingCost(entryIso, nowIso, state.settings);

    const record = {
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate,
      entry_time: entryIso,
      exit_time: nowIso,
      amount: calc.amount,
      estimated_loss: 0,
      status: "completed",
      cleanup: false,
      unregistered_exit: true,
      dateKey: getLocalDateKey(nowIso),
      monthKey: getLocalMonthKey(nowIso),
      reason: `יציאה ללא כניסה (${sourceLabel})`,
    };

    setState((prev) => {
      const nextState = {
        ...prev,
        history: [record, ...prev.history],
      };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });

    setExitPlate("");
    showToast(`יציאת רכב ${plate} (${sourceLabel}) · חיוב ${formatCurrency(calc.amount)}`);
  };

  // ==========================================================================
  // כניסה ויציאה ממשמרת לעובד (פרטיות מקומית + יציאה בלחיצה אחת)
  // ==========================================================================
  const handleWorkerStartShift = async (e) => {
    e.preventDefault();
    setShiftError("");
    const cleanName = String(shiftWorkerName || "").trim();
    if (!cleanName) {
      setShiftError("יש להזין את שמך.");
      return;
    }

    // משיכת נתוני הרכבים העדכניים מהענן לפני פתיחת המשמרת כדי למנוע דריסה
    if (state.settings.sheets_url) {
      await pullCloudStateGet(true);
    }

    const nowIso = new Date().toISOString();
    const newShift = {
      id: `shift_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      worker_name: cleanName,
      start_time: nowIso,
      end_time: null,
      startDateKey: getLocalDateKey(nowIso),
      monthKey: getLocalMonthKey(nowIso),
      endDateKey: null,
      durationMinutes: 0,
    };

    setLocalWorkerShift(newShift);
    setShiftWorkerName("");
    setState((prev) => {
      const nextState = {
        ...prev,
        shifts: [newShift, ...(prev.shifts || [])],
      };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });
    showToast(`כניסה למשמרת נרשמה עבור ${cleanName} · נתוני החניון סונכרנו`);
  };

  const handleWorkerEndLocalShift = () => {
    if (!localWorkerShift) return;
    const nowIso = new Date().toISOString();
    const durationMinutes = Math.max(
      1,
      Math.round((new Date(nowIso).getTime() - new Date(localWorkerShift.start_time).getTime()) / 60000)
    );

    const closedShift = {
      ...localWorkerShift,
      end_time: nowIso,
      endDateKey: getLocalDateKey(nowIso),
      durationMinutes,
    };

    setLocalWorkerShift(null);
    setState((prev) => {
      const exists = (prev.shifts || []).some((s) => s.id === closedShift.id);
      const nextShifts = exists
        ? prev.shifts.map((s) => (s.id === closedShift.id ? closedShift : s))
        : [closedShift, ...(prev.shifts || [])];
      const nextState = { ...prev, shifts: nextShifts };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });
    showToast(`יציאה ממשמרת נרשמה עבור ${closedShift.worker_name}`);
  };

  // ==========================================================================
  // אימות PIN וכניסת מנהל
  // ==========================================================================
  const handlePinSubmit = (e) => {
    e.preventDefault();
    if (String(pinInput || "").trim() !== String(state.settings.manager_pin || "1234").trim()) {
      setPinError("קוד PIN שגוי. נסה שוב.");
      return;
    }
    setIsManager(true);
    setShowPinModal(false);
    setEntryPlate("");
    setSettingsDraft(normalizePricingSettings(state.settings));
    setActiveTab("currentStatus");
    showToast("מצב מנהל נפתח בהצלחה");
  };

  const handleExitManager = () => {
    setIsManager(false);
    setActiveTab("operations");
    showToast("יצאת ממצב מנהל");
  };

  // ==========================================================================
  // ניקוי חניון וחריגים
  // ==========================================================================
  const performLotCleanup = () => {
    const nowIso = new Date().toISOString();
    const dateKey = getLocalDateKey(nowIso);
    const monthKey = getLocalMonthKey(nowIso);
    let totalLoss = 0;
    const count = state.activeCars.length;

    const newExceptions = state.activeCars.map((car) => {
      const calc = calculateParkingCost(car.entry_time, nowIso, state.settings);
      totalLoss = Math.round((totalLoss + calc.amount) * 100) / 100;
      return {
        id: `exc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        plate: car.plate,
        entry_time: car.entry_time,
        exit_time: nowIso,
        cleaned_at: nowIso,
        amount: 0,
        estimated_loss: calc.amount,
        status: "completed",
        cleanup: true,
        dateKey,
        monthKey,
        reason: "ניקוי חניון",
      };
    });

    setState((prev) => {
      const nextState = {
        ...prev,
        activeCars: [],
        exceptions: [...newExceptions, ...prev.exceptions],
        history: [...newExceptions, ...prev.history],
      };
      if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
        syncStatePost(true, nextState);
      }
      return nextState;
    });

    setShowCleanupModal(false);
    showToast(`ניקוי חניון הושלם (${count} רכבים · הפסד משוער ${formatCurrency(totalLoss)})`);
  };

  // ==========================================================================
  // חישובים מרוכזים למצב נוכחי, סטטיסטיקה ודוחות
  // ==========================================================================
  const freeSpots = Math.max(0, (Number(state.settings.total_spots) || 80) - state.activeCars.length);
  const openShifts = useMemo(() => (state.shifts || []).filter((s) => !s.end_time), [state.shifts]);

  const statsComputed = useMemo(() => {
    const inRange = state.history.filter((h) => {
      const d = h.dateKey || getLocalDateKey(h.exit_time || h.entry_time);
      return d >= statsStartDate && d <= statsEndDate;
    });
    const regular = inRange.filter((h) => !h.cleanup);
    const totalRevenue = regular.reduce((sum, h) => sum + (Number(h.amount) || 0), 0);
    const totalMinutes = inRange.reduce((sum, h) => {
      const m = Math.max(1, Math.round((new Date(h.exit_time) - new Date(h.entry_time)) / 60000));
      return sum + m;
    }, 0);
    const avgMinutes = inRange.length ? Math.round(totalMinutes / inRange.length) : 0;
    const freeCount = regular.filter((h) => (Number(h.amount) || 0) === 0).length;
    const freePct = regular.length ? Math.round((freeCount / regular.length) * 100) : 0;

    const hourlyCounts = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    inRange.forEach((h) => {
      const sH = new Date(h.entry_time).getHours();
      const eH = new Date(h.exit_time).getHours();
      if (Number.isFinite(sH)) hourlyCounts[sH].count += 1;
      if (Number.isFinite(eH) && eH !== sH) hourlyCounts[eH].count += 1;
    });
    const maxHourly = Math.max(1, ...hourlyCounts.map((x) => x.count));

    const dailyMap = new Map();
    regular.forEach((h) => {
      const d = h.dateKey || getLocalDateKey(h.exit_time);
      const cur = dailyMap.get(d) || { date: d, revenue: 0, exits: 0 };
      cur.revenue = Math.round((cur.revenue + (Number(h.amount) || 0)) * 100) / 100;
      cur.exits += 1;
      dailyMap.set(d, cur);
    });
    const dailyList = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    const reportText = [
      `${state.settings.report_subject || "דוח ניהול חניון חכם"} — דוח סטטיסטיקה (${statsStartDate} עד ${statsEndDate})`,
      `==================================================`,
      `סה"כ הכנסות בטווח: ${formatCurrency(totalRevenue)}`,
      `יציאות רגילות: ${regular.length} | אחוז יציאות בחינם: ${freePct}%`,
      `משך חנייה ממוצע: ${formatDurationMinutes(avgMinutes)}`,
      ``,
      `הכנסות יומיות בטווח:`,
      ...(dailyList.length
        ? dailyList.map((d) => `  • ${d.date}: ${formatCurrency(d.revenue)} (${d.exits} יציאות)`)
        : [`  • אין נתוני הכנסות בטווח שנבחר.`]),
    ].join("\n");

    return { regular, totalRevenue, avgMinutes, freePct, hourlyCounts, maxHourly, dailyList, reportText };
  }, [state.history, statsStartDate, statsEndDate, state.settings.report_subject]);

  const lotRangeReport = useMemo(() => {
    const inRange = state.history.filter((h) => {
      const d = h.dateKey || getLocalDateKey(h.exit_time || h.entry_time);
      return d >= lotReportStartDate && d <= lotReportEndDate;
    });
    const regular = inRange.filter((h) => !h.cleanup);
    const exceptions = inRange.filter((h) => Boolean(h.cleanup));
    const revenue = regular.reduce((sum, h) => sum + (Number(h.amount) || 0), 0);
    const loss = exceptions.reduce((sum, h) => sum + (Number(h.estimated_loss) || 0), 0);

    const text = [
      `${state.settings.report_subject || "דוח ניהול חניון חכם"} — סיכום חניון (${lotReportStartDate} עד ${lotReportEndDate})`,
      `==================================================`,
      `סה"כ הכנסות בטווח: ${formatCurrency(revenue)}`,
      `יציאות רגילות: ${regular.length}`,
      `חריגים (ניקוי חניון): ${exceptions.length} רכבים | הפסד משוער: ${formatCurrency(loss)}`,
      `רכבים בחניון כעת: ${state.activeCars.length} מתוך ${state.settings.total_spots}`,
    ].join("\n");

    return { regularCount: regular.length, exceptionCount: exceptions.length, revenue, loss, text };
  }, [state.history, state.activeCars.length, state.settings, lotReportStartDate, lotReportEndDate]);

  const hoursRangeReportText = useMemo(() => {
    const allWorkers = [...new Set((state.shifts || []).map((s) => s.worker_name).filter(Boolean))];
    const targets = selectedPayslipWorker === "ALL" ? allWorkers : [selectedPayslipWorker];
    const lines = [
      selectedPayslipWorker === "ALL"
        ? `דוח שעות מפורט לכל העובדים (${hoursReportStartDate} עד ${hoursReportEndDate})`
        : `דוח שעות אישי לצירוף לתלוש שכר — ${selectedPayslipWorker} (${hoursReportStartDate} עד ${hoursReportEndDate})`,
      `==================================================`,
    ];

    if (targets.length === 0) {
      lines.push("אין משמרות רשומות במערכת.");
      return lines.join("\n");
    }

    targets.forEach((worker) => {
      const workerShifts = (state.shifts || []).filter((s) => {
        if (s.worker_name !== worker) return false;
        const d = s.startDateKey || getLocalDateKey(s.start_time);
        return d >= hoursReportStartDate && d <= hoursReportEndDate;
      });
      let totalMins = 0;
      lines.push(`\nעובד/ת: ${worker}`);
      if (workerShifts.length === 0) {
        lines.push("  • אין משמרות בטווח התאריכים שנבחר.");
      } else {
        workerShifts.forEach((s) => {
          const mins = s.end_time
            ? s.durationMinutes || Math.max(1, Math.round((new Date(s.end_time) - new Date(s.start_time)) / 60000))
            : Math.max(1, Math.round((nowTick - new Date(s.start_time)) / 60000));
          totalMins += mins;
          const dateLabel = formatDateTime24(s.start_time).split(" ")[0];
          const endLabel = s.end_time ? formatTime24(s.end_time) : "פתוחה כעת";
          lines.push(`  • תאריך ${dateLabel} | ${formatTime24(s.start_time)} – ${endLabel} | משך: ${formatDurationMinutes(mins)}`);
        });
      }
      lines.push(`  סה"כ שעות לעובד/ת ${worker}: ${formatDurationMinutes(totalMins)} (${workerShifts.length} משמרות)`);
    });

    return lines.join("\n");
  }, [state.shifts, selectedPayslipWorker, hoursReportStartDate, hoursReportEndDate, nowTick]);

  const dailyAndMonthlySummary = useMemo(() => {
    const todayKey = getLocalDateKey(nowTick);
    const monthKey = getLocalMonthKey(nowTick);

    const dailyHist = state.history.filter((h) => (h.dateKey || getLocalDateKey(h.exit_time)) === todayKey);
    const monthlyHist = state.history.filter((h) => (h.monthKey || getLocalMonthKey(h.exit_time)) === monthKey);

    const dailyRev = dailyHist.filter((h) => !h.cleanup).reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const dailyExc = dailyHist.filter((h) => Boolean(h.cleanup));
    const dailyLoss = dailyExc.reduce((a, b) => a + (Number(b.estimated_loss) || 0), 0);

    const monthlyRev = monthlyHist.filter((h) => !h.cleanup).reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const monthlyExc = monthlyHist.filter((h) => Boolean(h.cleanup));
    const monthlyLoss = monthlyExc.reduce((a, b) => a + (Number(b.estimated_loss) || 0), 0);

    const fullText = [
      `[דוח יומי — ${todayKey}]`,
      `הכנסות יומיות: ${formatCurrency(dailyRev)} | יציאות: ${dailyHist.length}`,
      `חריגים יומיים: ${dailyExc.length} רכבים | הפסד משוער: ${formatCurrency(dailyLoss)}`,
      ``,
      `[דוח חודשי — ${monthKey}]`,
      `הכנסות חודשיות: ${formatCurrency(monthlyRev)} | יציאות: ${monthlyHist.length}`,
      `חריגים חודשיים: ${monthlyExc.length} רכבים | הפסד משוער: ${formatCurrency(monthlyLoss)}`,
    ].join("\n");

    return { todayKey, monthKey, dailyRev, dailyExcCount: dailyExc.length, dailyLoss, monthlyRev, monthlyExcCount: monthlyExc.length, monthlyLoss, fullText };
  }, [state.history, nowTick]);

  const copyText = async (txt, msg = "הדוח הועתק ללוח") => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(msg);
    } catch {
      showToast("לא ניתן להעתיק אוטומטית", true);
    }
  };

  // ==========================================================================
  // ממשק משתמש (UI)
  // ==========================================================================
  return (
    <div dir="rtl" className="min-h-screen bg-[#f5f5f0] text-stone-900 antialiased">
      {/* סרגל עליון */}
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#f5f5f0]/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-800 text-white shadow-sm">
              <span className="text-lg font-extrabold">P</span>
            </div>
            <div>
              <h1 className="text-base font-extrabold text-stone-900 sm:text-lg">ניהול חניון חכם</h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-stone-500">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-2.5 py-0.5 font-bold text-stone-700">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      state.syncStatus === "connected"
                        ? "bg-emerald-600"
                        : state.settings.sheets_url
                        ? "bg-amber-500"
                        : "bg-stone-400"
                    }`}
                  />
                  {state.syncStatus === "connected"
                    ? `מחובר ל-Google Sheets (${formatTime24(state.lastSyncAt)})`
                    : state.settings.sheets_url
                    ? "גיבוי מקומי פעיל"
                    : "מצב מקומי"}
                </span>
                <span className="tabular-nums font-bold">{formatDateTime24(nowTick)}</span>
              </div>
            </div>
          </div>

          {!isManager ? (
            <nav className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "operations", label: "תפעול חניון" },
                { id: "workerPricing", label: "מחירון" },
                { id: "hoursReport", label: "דוח שעות" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={
                    activeTab === t.id
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
                  }
                >
                  {t.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "currentStatus", label: "מצב נוכחי" },
                { id: "operations", label: "תפעול חניון" },
                { id: "pricing", label: "מחירון וסימולטור" },
                { id: "history", label: "היסטוריה וחריגים" },
                { id: "statistics", label: "סטטיסטיקה" },
                { id: "reportSync", label: "דוח וסנכרון" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={
                    activeTab === t.id
                      ? "rounded-full bg-emerald-800 px-3.5 py-1.5 text-xs font-extrabold text-white"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
                  }
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleExitManager}
                className="rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-stone-800"
              >
                יציאה ממצב מנהל
              </button>
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 pb-20 pt-6 sm:px-6">
        {/* ==================== 1. תפעול חניון ==================== */}
        {activeTab === "operations" && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 text-center shadow-2xs">
              <span className="block text-sm font-bold text-stone-500">מקומות פנויים</span>
              <p className="tabular-nums mt-2 text-4xl font-extrabold text-emerald-800">{freeSpots}</p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* הכנסת רכב */}
              <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
                <h2 className="text-lg font-extrabold text-stone-900">הכנסת רכב</h2>
                <form onSubmit={handleEntrySubmit} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">מספר רכב</label>
                    <input
                      type="text"
                      dir="rtl"
                      value={entryPlate}
                      onChange={(e) => {
                        setEntryPlate(e.target.value);
                        setEntryError("");
                      }}
                      placeholder="הזן מספר רכב לביצוע כניסה"
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-center text-base font-extrabold text-stone-900 outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-emerald-800 px-5 py-3.5 text-sm font-extrabold text-white hover:bg-emerald-700"
                  >
                    הכנסת רכב
                  </button>
                </form>
                {entryError && <p className="mt-2 text-xs font-bold text-red-600">{entryError}</p>}
              </div>

              {/* יציאת רכב */}
              <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
                <h2 className="text-lg font-extrabold text-stone-900">יציאת רכב</h2>
                <p className="mt-0.5 text-xs text-stone-500">חפש מספר רכב חונה לביצוע יציאה, או לחץ יציאה ברשימה למטה.</p>
                <form onSubmit={handleManualExitSubmit} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">מספר רכב ליציאה</label>
                    <input
                      type="text"
                      dir="rtl"
                      value={exitPlate}
                      onChange={(e) => {
                        setExitPlate(e.target.value);
                        setExitError("");
                      }}
                      placeholder="הזן מספר רכב לביצוע יציאה"
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-center text-base font-extrabold text-stone-900 outline-none focus:border-stone-900 focus:bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-stone-900 px-5 py-3.5 text-sm font-extrabold text-white hover:bg-stone-800"
                  >
                    יציאת רכב
                  </button>
                </form>
                {exitError && <p className="mt-2 text-xs font-bold text-red-600">{exitError}</p>}
              </div>
            </div>

            {/* הרכבים בחניון */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <h2 className="mb-4 text-lg font-extrabold text-stone-900">הרכבים בחניון</h2>
              {state.activeCars.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50 py-10 text-center text-xs font-bold text-stone-500">
                  אין כרגע רכבים חונים בחניון.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-right text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-xs font-extrabold text-stone-500">
                        <th className="px-4 py-3">מספר רכב</th>
                        <th className="px-4 py-3">שעת כניסה</th>
                        <th className="px-4 py-3">זמן שהייה</th>
                        <th className="px-4 py-3">חיוב משוער</th>
                        <th className="px-4 py-3 text-left">פעולות</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {state.activeCars.map((car) => {
                        const calc = calculateParkingCost(car.entry_time, nowTick.toISOString(), state.settings);
                        return (
                          <tr key={car.id} className="hover:bg-stone-50/70">
                            <td className="tabular-nums px-4 py-3 font-extrabold text-stone-900">{car.plate}</td>
                            <td className="tabular-nums px-4 py-3 text-xs font-bold text-stone-600">{formatDateTime24(car.entry_time)}</td>
                            <td className="tabular-nums px-4 py-3 text-xs font-bold text-stone-800">{formatDurationMinutes(calc.totalMinutes)}</td>
                            <td className="tabular-nums px-4 py-3 font-extrabold text-emerald-900">{formatCurrency(calc.amount)}</td>
                            <td className="px-4 py-3 text-left">
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => completeCarExit(car.id)}
                                  className="rounded-xl bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                                >
                                  יציאה
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBreakdownCar(car)}
                                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
                                >
                                  פירוט חישוב
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== 2. מחירון לעובד ==================== */}
        {activeTab === "workerPricing" && !isManager && (
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
            <span className="text-[11px] font-bold text-emerald-800">תצוגה לעובד</span>
            <h2 className="text-xl font-extrabold text-stone-900">מחירון חניון</h2>
            <p className="mt-1 text-xs text-stone-500">זמן חינם בתחילת חנייה: {state.settings.free_minutes} דקות.</p>
            <div className="mt-5 grid gap-4 md:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                  <span className="tabular-nums rounded-full bg-amber-100 px-3 py-0.5 font-bold text-amber-950">
                    {state.settings.day_start} – {state.settings.day_end}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="flex justify-between border-b border-amber-200/60 pb-1.5">
                    <span>60 דקות ראשונות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(state.settings.day_first_hour_minute_rate)}</strong>
                  </div>
                  <div className="flex justify-between border-b border-amber-200/60 pb-1.5">
                    <span>מעבר ל-60 דקות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(state.settings.day_additional_minute_rate)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>תקרת מקסימום לבלוק יום</span>
                    <strong className="tabular-nums text-emerald-900">{formatCurrency(state.settings.day_max_block_charge)}</strong>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                  <span className="tabular-nums rounded-full bg-indigo-100 px-3 py-0.5 font-bold text-indigo-950">
                    {state.settings.day_end} – {state.settings.day_start}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="flex justify-between border-b border-indigo-200/60 pb-1.5">
                    <span>60 דקות ראשונות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(state.settings.night_first_hour_minute_rate)}</strong>
                  </div>
                  <div className="flex justify-between border-b border-indigo-200/60 pb-1.5">
                    <span>מעבר ל-60 דקות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(state.settings.night_additional_minute_rate)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>תקרת מקסימום לבלוק לילה</span>
                    <strong className="tabular-nums text-emerald-900">{formatCurrency(state.settings.night_max_block_charge)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 3. דוח שעות לעובד (מקומי ופרטי) ==================== */}
        {activeTab === "hoursReport" && !isManager && (
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
            <h2 className="text-xl font-extrabold text-stone-900">דוח שעות אישי</h2>
            <p className="mt-1 text-xs text-stone-500">מציג רק את המשמרת המקומית שלך במכשיר זה (ללא חשיפת עובדים אחרים).</p>

            <form onSubmit={handleWorkerStartShift} className="mt-5 space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-700">שם העובד</label>
                <input
                  type="text"
                  value={shiftWorkerName}
                  onChange={(e) => {
                    setShiftWorkerName(e.target.value);
                    setShiftError("");
                  }}
                  placeholder="הזן את שמך המלא"
                  className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm font-bold outline-none focus:border-emerald-700 focus:bg-white"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-800 px-5 py-3.5 text-sm font-extrabold text-white hover:bg-emerald-700"
              >
                כניסה למשמרת
              </button>
              {shiftError && <p className="text-xs font-bold text-red-600">{shiftError}</p>}
            </form>

            <div className="mt-5 border-t border-stone-200 pt-4">
              {!localWorkerShift ? (
                <p className="text-xs font-semibold text-stone-500">לא רשומה משמרת פעילה במכשיר זה כעת.</p>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
                  <div>
                    <span className="text-[11px] font-bold text-emerald-800">משמרת פעילה במכשיר זה</span>
                    <p className="text-base font-extrabold text-stone-900">{localWorkerShift.worker_name}</p>
                    <p className="tabular-nums text-xs font-semibold text-stone-600">
                      שעת כניסה: {formatTime24(localWorkerShift.start_time)} · משך נוכחי:{" "}
                      {formatDurationMinutes(Math.max(1, Math.round((nowTick - new Date(localWorkerShift.start_time)) / 60000)))}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleWorkerEndLocalShift}
                    className="rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    יציאה ממשמרת
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== 4. מצב נוכחי (מנהל) ==================== */}
        {activeTab === "currentStatus" && isManager && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">תפוסת חניון בזמן אמת</span>
              <h2 className="text-xl font-extrabold text-stone-900">רכבים בחניון כעת</h2>
              {(() => {
                const total = Math.max(1, Number(state.settings.total_spots) || 80);
                const active = state.activeCars.length;
                const pct = Math.round((active / total) * 100);
                return (
                  <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-5">
                    <div className="flex items-baseline justify-between">
                      <span className="tabular-nums text-3xl font-extrabold text-emerald-900">
                        {active} / {total}
                      </span>
                      <span className="tabular-nums rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900">
                        {pct}% תפוסה
                      </span>
                    </div>
                    <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-stone-200">
                      <div className="h-full rounded-full bg-emerald-700" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                    <p className="mt-2.5 text-xs font-bold text-stone-600">מקומות פנויים כעת: {Math.max(0, total - active)}</p>
                  </div>
                );
              })()}
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">כוח אדם במשמרת</span>
              <h2 className="text-xl font-extrabold text-stone-900">עובדים במשמרת כרגע ({openShifts.length})</h2>
              <div className="mt-4 space-y-2.5">
                {openShifts.length === 0 ? (
                  <p className="text-xs text-stone-500">אין כרגע עובדים במשמרת פתוחה.</p>
                ) : (
                  openShifts.map((s) => {
                    const mins = Math.max(1, Math.round((nowTick - new Date(s.start_time)) / 60000));
                    return (
                      <div key={s.id} className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                        <div>
                          <p className="text-sm font-extrabold text-stone-900">{s.worker_name}</p>
                          <p className="tabular-nums text-xs text-stone-600">כניסה למשמרת: {formatTime24(s.start_time)}</p>
                        </div>
                        <span className="tabular-nums rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-emerald-900 shadow-2xs">
                          {formatDurationMinutes(mins)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 5. מחירון וסימולטור (מנהל) ==================== */}
        {activeTab === "pricing" && isManager && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="border-b border-stone-200 pb-4">
                <span className="text-[11px] font-bold text-emerald-800">הגדרות מנהל</span>
                <h2 className="text-xl font-extrabold text-stone-900">מנוע תמחור יום/לילה והגדרות חניון</h2>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const norm = normalizePricingSettings(settingsDraft);
                  setSettingsDraft(norm);
                  setState((prev) => {
                    const nextState = { ...prev, settings: norm };
                    if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
                      syncStatePost(true, nextState);
                    }
                    return nextState;
                  });
                  showToast("הגדרות החניון והמחירון נשמרו");
                }}
                className="mt-5 space-y-5"
              >
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">סה"כ מקומות חנייה</label>
                    <input
                      type="number"
                      min="1"
                      value={settingsDraft.total_spots}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, total_spots: Number(e.target.value) })}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-700">דקות חינם כלליות</label>
                    <input
                      type="number"
                      min="0"
                      value={settingsDraft.freeMinutes}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, freeMinutes: Number(e.target.value) })}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-700">מספר רכב סודי למנהל</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={settingsDraft.secret_plate}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, secret_plate: e.target.value })}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-700">קוד PIN למנהל</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={settingsDraft.manager_pin}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, manager_pin: e.target.value })}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                </div>

                {/* הגדרת זמן כניסה לרכב לא רשום ביציאה */}
                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <span className="block text-xs font-extrabold text-stone-800">חישוב זמן כניסה ביציאה כאשר הרכב אינו מופיע בחניון</span>
                  <div className="mt-3 space-y-2 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <input
                        type="radio"
                        checked={settingsDraft.unreg_exit_mode === "last_shift_start"}
                        onChange={() => setSettingsDraft({ ...settingsDraft, unreg_exit_mode: "last_shift_start" })}
                        className="accent-emerald-800"
                      />
                      <span>תחילת משמרת של עובד אחרון</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <input
                        type="radio"
                        checked={settingsDraft.unreg_exit_mode === "midnight_today"}
                        onChange={() => setSettingsDraft({ ...settingsDraft, unreg_exit_mode: "midnight_today" })}
                        className="accent-emerald-800"
                      />
                      <span>חצות (00:00)</span>
                    </label>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="radio"
                          checked={settingsDraft.unreg_exit_mode === "custom_time"}
                          onChange={() => setSettingsDraft({ ...settingsDraft, unreg_exit_mode: "custom_time" })}
                          className="accent-emerald-800"
                        />
                        <span>בחירת שעה</span>
                      </label>
                      <input
                        type="time"
                        value={settingsDraft.unreg_custom_time || "07:00"}
                        onChange={(e) => setSettingsDraft({ ...settingsDraft, unreg_custom_time: e.target.value })}
                        className="tabular-nums rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>

                {/* תעריף יום ולילה */}
                <div className="grid gap-4 md:grid-cols-2 text-xs">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
                    <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-stone-600">שעת התחלה</label>
                        <input
                          type="time"
                          value={settingsDraft.dayStart}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, dayStart: e.target.value })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">שעת סיום</label>
                        <input
                          type="time"
                          value={settingsDraft.dayEnd}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, dayEnd: e.target.value })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה ב-60 דק׳ ראשונות (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={settingsDraft.dayFirstHourMinuteRate}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, dayFirstHourMinuteRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה מעבר ל-60 דק׳ (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={settingsDraft.dayExtraMinuteRate}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, dayExtraMinuteRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-stone-600">תקרת מקסימום יום (₪)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={settingsDraft.dayMaxCap}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, dayMaxCap: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                      <span className="tabular-nums rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-950">
                        {settingsDraft.dayEnd} – {settingsDraft.dayStart}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-stone-600">דקה ב-60 דק׳ ראשונות (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={settingsDraft.nightFirstHourMinuteRate}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, nightFirstHourMinuteRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה מעבר ל-60 דק׳ (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={settingsDraft.nightExtraMinuteRate}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, nightExtraMinuteRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-stone-600">תקרת מקסימום לילה (₪)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={settingsDraft.nightMaxCap}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, nightMaxCap: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="submit" className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-extrabold text-white hover:bg-emerald-700">
                    שמור הגדרות ומחירון
                  </button>
                </div>
              </form>
            </div>

            {/* סימולטור */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <h2 className="text-lg font-extrabold text-stone-900">סימולטור חישוב תעריף יום/לילה</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-stone-700">כניסה</label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={simStart}
                    onChange={(e) => setSimStart(e.target.value)}
                    className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700">יציאה</label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={simEnd}
                    onChange={(e) => setSimEnd(e.target.value)}
                    className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>
              {(() => {
                const res = calculateParkingCost(simStart, simEnd, settingsDraft);
                return (
                  <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-stone-700">משך חנייה: {formatDurationMinutes(res.totalMinutes)}</span>
                      <span className="tabular-nums text-base font-extrabold text-emerald-900">
                        סה"כ לתשלום: {formatCurrency(res.amount)}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* ==================== 6. היסטוריה וחריגים (מנהל) ==================== */}
        {activeTab === "history" && isManager && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-amber-300 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold text-amber-800">ניקוי בוקר / איפוס חניון</span>
                  <h2 className="text-xl font-extrabold text-stone-900">ניקוי חניון ותיעוד חריגים</h2>
                  <p className="mt-1 text-xs text-stone-500">סוגר את כל הרכבים החונים כעת עם חיוב 0 ₪ ומתעד כל רכב כחריג עם ההפסד הכספי המשוער.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCleanupModal(true)}
                  className="rounded-xl bg-amber-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-amber-800"
                >
                  ניקוי חניון
                </button>
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-extrabold text-stone-900">יומן יציאות וחריגים</h2>
                <div className="flex gap-1.5 rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs">
                  {[
                    { id: "all", label: "הכל" },
                    { id: "regular", label: "יציאות רגילות" },
                    { id: "exceptions", label: "חריגים" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryFilter(f.id)}
                      className={
                        historyFilter === f.id
                          ? "rounded-lg bg-emerald-800 px-3 py-1.5 font-extrabold text-white"
                          : "rounded-lg px-3 py-1.5 font-bold text-stone-700"
                      }
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 font-extrabold text-stone-500">
                      <th className="px-4 py-2.5">מספר רכב</th>
                      <th className="px-4 py-2.5">כניסה</th>
                      <th className="px-4 py-2.5">יציאה</th>
                      <th className="px-4 py-2.5">סוג</th>
                      <th className="px-4 py-2.5">חיוב</th>
                      <th className="px-4 py-2.5">הפסד משוער</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {state.history
                      .filter((h) => (historyFilter === "regular" ? !h.cleanup : historyFilter === "exceptions" ? Boolean(h.cleanup) : true))
                      .map((h) => (
                        <tr key={h.id}>
                          <td className="tabular-nums px-4 py-3 font-extrabold text-stone-900">{h.plate}</td>
                          <td className="tabular-nums px-4 py-3 text-stone-600">{formatDateTime24(h.entry_time)}</td>
                          <td className="tabular-nums px-4 py-3 text-stone-600">{formatDateTime24(h.exit_time)}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-extrabold ${
                                h.cleanup ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"
                              }`}
                            >
                              {h.reason || (h.cleanup ? "ניקוי חניון" : "יציאה רגילה")}
                            </span>
                          </td>
                          <td className="tabular-nums px-4 py-3 font-extrabold">{formatCurrency(h.amount)}</td>
                          <td className="tabular-nums px-4 py-3 font-extrabold text-amber-800">
                            {h.cleanup ? formatCurrency(h.estimated_loss) : "—"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 7. סטטיסטיקה (מנהל) ==================== */}
        {activeTab === "statistics" && isManager && (
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
              <div>
                <span className="text-[11px] font-bold text-emerald-800">ניתוח נתוני חניון</span>
                <h2 className="text-xl font-extrabold text-stone-900">דוח סטטיסטיקה ותפוסה</h2>
              </div>
              <a
                href={`mailto:${encodeURIComponent(state.settings.report_email || "")}?subject=${encodeURIComponent(
                  `${state.settings.report_subject || "דוח חניון"} — סטטיסטיקה (${statsStartDate} עד ${statsEndDate})`
                )}&body=${encodeURIComponent(statsComputed.reportText)}`}
                className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
              >
                שלח דוח סטטיסטיקה במייל
              </a>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-stone-700">תאריך התחלה</label>
                <input
                  type="date"
                  dir="ltr"
                  value={statsStartDate}
                  onChange={(e) => setStatsStartDate(e.target.value)}
                  className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700">תאריך סיום</label>
                <input
                  type="date"
                  dir="ltr"
                  value={statsEndDate}
                  onChange={(e) => setStatsEndDate(e.target.value)}
                  className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">סה"כ הכנסות בטווח</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-emerald-900">{formatCurrency(statsComputed.totalRevenue)}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">יציאות רגילות</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-stone-900">{statsComputed.regular.length}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">משך חנייה ממוצע</span>
                <p className="tabular-nums mt-1 text-lg font-extrabold text-stone-900">{formatDurationMinutes(statsComputed.avgMinutes)}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">יציאות בזמן חינם</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-emerald-800">{statsComputed.freePct}%</p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                <h3 className="text-sm font-extrabold text-stone-900">פעילות ותפוסת חניון לפי שעה (00:00–23:00)</h3>
                <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto text-xs">
                  {statsComputed.hourlyCounts.map((row) => (
                    <div key={row.hour} className="flex items-center gap-2">
                      <span className="tabular-nums w-12 font-extrabold text-stone-700">{pad2(row.hour)}:00</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-200">
                        <div
                          className="h-full rounded-full bg-emerald-700"
                          style={{ width: `${Math.round((row.count / statsComputed.maxHourly) * 100)}%` }}
                        />
                      </div>
                      <span className="tabular-nums w-12 text-left font-bold text-stone-700">{row.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                <h3 className="text-sm font-extrabold text-stone-900">סטטיסטיקת הכנסות יומית בטווח</h3>
                <div className="mt-3 max-h-72 space-y-2 overflow-y-auto text-xs">
                  {statsComputed.dailyList.length === 0 ? (
                    <p className="text-stone-500">אין נתוני הכנסות בטווח שנבחר.</p>
                  ) : (
                    statsComputed.dailyList.map((d) => (
                      <div key={d.date} className="flex justify-between rounded-xl bg-white px-3 py-2 font-bold">
                        <span className="tabular-nums">{d.date}</span>
                        <span className="tabular-nums text-emerald-900">
                          {formatCurrency(d.revenue)} ({d.exits} יציאות)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 8. דוח וסנכרון (מנהל) ==================== */}
        {activeTab === "reportSync" && isManager && (
          <div className="space-y-6">
            {/* 1. הגדרות שליחה במייל */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">הגדרות דיוור</span>
              <h2 className="text-xl font-extrabold text-stone-900">הגדרות שליחה במייל</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-bold text-stone-700">כתובת מייל יעד לדוחות</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={settingsDraft.report_email || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, report_email: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-bold text-stone-700">כותרת המייל לדוחות</label>
                  <input
                    type="text"
                    value={settingsDraft.report_subject || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, report_subject: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => {
                      setState((prev) => {
                        const nextState = {
                          ...prev,
                          settings: {
                            ...prev.settings,
                            report_email: settingsDraft.report_email,
                            report_subject: settingsDraft.report_subject,
                          },
                        };
                        if (nextState.settings.auto_sync && nextState.settings.sheets_url) {
                          syncStatePost(true, nextState);
                        }
                        return nextState;
                      });
                      showToast("כתובת האימייל וכותרת הדוחות נשמרו");
                    }}
                    className="w-full rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    שמור שינויים
                  </button>
                </div>
              </div>
            </div>

            {/* 2. דוח סיכום חניון לפי טווח תאריכים */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">הכנסות, רכבים וחריגים</span>
                  <h2 className="text-xl font-extrabold text-stone-900">דוח סיכום חניון לפי טווח תאריכים</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(lotRangeReport.text, "דוח סיכום החניון הועתק")}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    העתק דוח חניון
                  </button>
                  <a
                    href={`mailto:${encodeURIComponent(state.settings.report_email || "")}?subject=${encodeURIComponent(
                      `${state.settings.report_subject || "דוח חניון"} — סיכום חניון (${lotReportStartDate} עד ${lotReportEndDate})`
                    )}&body=${encodeURIComponent(lotRangeReport.text)}`}
                    className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    שלח דוח חניון במייל
                  </a>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-stone-700">תאריך התחלה</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={lotReportStartDate}
                    onChange={(e) => setLotReportStartDate(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700">תאריך סיום</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={lotReportEndDate}
                    onChange={(e) => setLotReportEndDate(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                  <span className="text-[11px] font-bold text-stone-500">סה"כ הכנסות בטווח</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-emerald-900">{formatCurrency(lotRangeReport.revenue)}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                  <span className="text-[11px] font-bold text-stone-500">יציאות רגילות</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-stone-900">{lotRangeReport.regularCount}</p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <span className="text-[11px] font-bold text-amber-900">חריגים (ניקוי)</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-amber-900">{lotRangeReport.exceptionCount}</p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <span className="text-[11px] font-bold text-amber-900">הפסד משוער</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-amber-900">{formatCurrency(lotRangeReport.loss)}</p>
                </div>
              </div>
            </div>

            {/* 3. דוח שעות לעובד (לתלוש שכר) עם טווח תאריכים ייעודי */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">צירוף לתלוש שכר</span>
                  <h2 className="text-xl font-extrabold text-stone-900">דוח שעות לעובד לפי טווח תאריכים</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(hoursRangeReportText, "דוח השעות הועתק ללוח")}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    העתק דוח שעות
                  </button>
                  <a
                    href={`mailto:${encodeURIComponent(state.settings.report_email || "")}?subject=${encodeURIComponent(
                      selectedPayslipWorker === "ALL"
                        ? `${state.settings.report_subject || "דוח חניון"} — דוח שעות עובדים (${hoursReportStartDate} עד ${hoursReportEndDate})`
                        : `${state.settings.report_subject || "דוח חניון"} — דוח שעות לתלוש שכר: ${selectedPayslipWorker} (${hoursReportStartDate} עד ${hoursReportEndDate})`
                    )}&body=${encodeURIComponent(hoursRangeReportText)}`}
                    className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    שלח דוח שעות במייל
                  </a>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700">בחירת עובד</label>
                  <select
                    value={selectedPayslipWorker}
                    onChange={(e) => setSelectedPayslipWorker(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-extrabold text-stone-900"
                  >
                    <option value="ALL">כל העובדים (פירוט מלא לפי תאריך)</option>
                    {[...new Set((state.shifts || []).map((s) => s.worker_name).filter(Boolean))].map((w) => (
                      <option key={w} value={w}>
                        דוח תלוש שכר: {w}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700">מתאריך</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={hoursReportStartDate}
                    onChange={(e) => setHoursReportStartDate(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700">עד תאריך</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={hoursReportEndDate}
                    onChange={(e) => setHoursReportEndDate(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <textarea
                rows={8}
                readOnly
                value={hoursRangeReportText}
                className="tabular-nums mt-4 w-full rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs leading-relaxed text-stone-800"
              />
            </div>

            {/* 4. תצוגה של הדוח היומי והחודשי למטה */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="border-b border-stone-200 pb-4">
                <span className="text-[11px] font-bold text-emerald-800">תמונת מצב מרוכזת</span>
                <h2 className="text-xl font-extrabold text-stone-900">תצוגת דוח יומי וחודשי</h2>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2 text-xs">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <span className="font-extrabold text-emerald-900">דוח יומי ({dailyAndMonthlySummary.todayKey})</span>
                  <p className="tabular-nums mt-1.5 text-sm font-extrabold text-stone-900">
                    הכנסות: {formatCurrency(dailyAndMonthlySummary.dailyRev)}
                  </p>
                  <p className="tabular-nums mt-1 text-stone-600">
                    חריגים: {dailyAndMonthlySummary.dailyExcCount} · הפסד משוער: {formatCurrency(dailyAndMonthlySummary.dailyLoss)}
                  </p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                  <span className="font-extrabold text-stone-800">דוח חודשי ({dailyAndMonthlySummary.monthKey})</span>
                  <p className="tabular-nums mt-1.5 text-sm font-extrabold text-stone-900">
                    הכנסות: {formatCurrency(dailyAndMonthlySummary.monthlyRev)}
                  </p>
                  <p className="tabular-nums mt-1 text-stone-600">
                    חריגים: {dailyAndMonthlySummary.monthlyExcCount} · הפסד משוער: {formatCurrency(dailyAndMonthlySummary.monthlyLoss)}
                  </p>
                </div>
              </div>

              <textarea
                rows={7}
                readOnly
                value={dailyAndMonthlySummary.fullText}
                className="tabular-nums mt-4 w-full rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs leading-relaxed text-stone-800"
              />
            </div>

            {/* 5. הגדרה של חיבור וסנכרון ל-Google Sheets */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">סנכרון ענן בזמן אמת</span>
                  <h2 className="text-xl font-extrabold text-stone-900">חיבור וסנכרון Google Sheets</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => pullCloudStateGet(false)}
                    className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    בדוק חיבור ומשוך נתונים (GET)
                  </button>
                  <button
                    type="button"
                    onClick={() => syncStatePost(false)}
                    className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    סנכרן לגיליון כעת (POST)
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-6">
                  <label className="block text-xs font-bold text-stone-700">Google Apps Script Web App URL</label>
                  <input
                    type="url"
                    dir="ltr"
                    value={settingsDraft.sheets_url || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, sheets_url: e.target.value })}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-bold text-stone-700">סיסמת גישה לגיליון</label>
                  <input
                    type="password"
                    dir="ltr"
                    value={settingsDraft.sheets_password || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, sheets_password: e.target.value })}
                    placeholder="••••••"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const cleanUrl = String(settingsDraft.sheets_url || "").trim();
                      const cleanPass = String(settingsDraft.sheets_password || "").trim();
                      const nextSettings = {
                        ...state.settings,
                        sheets_url: cleanUrl,
                        sheets_password: cleanPass,
                      };
                      setState((prev) => ({ ...prev, settings: nextSettings }));
                      if (!cleanUrl) {
                        showToast("החיבור נכשל — לא הוזנה כתובת URL", true);
                        return;
                      }
                      await pullCloudStateGet(false, { sheets_url: cleanUrl, sheets_password: cleanPass });
                    }}
                    className="w-full rounded-xl bg-stone-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    שמור חיבור
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* מודאל PIN מנהל */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="rounded-xl bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-900">אימות מנהל</span>
              <button type="button" onClick={() => setShowPinModal(false)} className="rounded-lg p-1 text-stone-400 hover:bg-stone-100">
                ✕
              </button>
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-stone-900">הזן קוד PIN למנהל</h2>
            <form onSubmit={handlePinSubmit} className="mt-4 space-y-3">
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError("");
                }}
                placeholder="••••"
                className="tabular-nums w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-center text-xl font-extrabold tracking-[0.35em]"
              />
              {pinError && <p className="text-xs font-bold text-red-600">{pinError}</p>}
              <button type="submit" className="w-full rounded-xl bg-emerald-800 px-4 py-3 text-sm font-extrabold text-white hover:bg-emerald-700">
                אשר כניסה
              </button>
            </form>
          </div>
        </div>
      )}

      {/* מודאל פירוט חיוב */}
      {breakdownCar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h2 className="text-lg font-extrabold text-stone-900">פירוט חישוב — רכב {breakdownCar.plate}</h2>
              <button type="button" onClick={() => setBreakdownCar(null)} className="rounded-lg p-1 text-stone-400 hover:bg-stone-100">
                ✕
              </button>
            </div>
            {(() => {
              const calc = calculateParkingCost(breakdownCar.entry_time, nowTick.toISOString(), state.settings);
              return (
                <div className="mt-4 space-y-2 text-xs">
                  {calc.isFreeShortStay ? (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 font-bold text-emerald-900">{calc.note}</div>
                  ) : (
                    calc.blocks.map((blk) => (
                      <div key={blk.blockIndex} className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3">
                        <div>
                          <span className="font-extrabold text-stone-900">
                            {blk.periodLabel} #{blk.blockIndex} ({blk.minutes} דק׳)
                          </span>
                          <p className="text-[11px] text-stone-500">
                            {blk.fromLabel} ← {blk.toLabel}
                          </p>
                        </div>
                        <span className="tabular-nums text-sm font-extrabold text-emerald-900">{formatCurrency(blk.charge)}</span>
                      </div>
                    ))
                  )}
                  <div className="mt-4 flex items-center justify-between rounded-2xl bg-emerald-900 px-5 py-3.5 text-white">
                    <span className="font-bold text-emerald-100">סה"כ חיוב משוער כעת</span>
                    <span className="tabular-nums text-2xl font-extrabold">{formatCurrency(calc.amount)}</span>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* מודאל אישור ניקוי חניון */}
      {showCleanupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <span className="rounded-xl bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">ניקוי חניון</span>
            <h2 className="mt-3 text-lg font-extrabold text-stone-900">לבצע ניקוי חניון ואיפוס לחיוב 0 ₪?</h2>
            <p className="mt-2 text-xs text-stone-600">
              פעולה זו תסגור {state.activeCars.length} רכבים חונים כעת ותתעד אותם כחריגים.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={performLotCleanup}
                className="flex-1 rounded-xl bg-amber-700 px-4 py-3 text-xs font-extrabold text-white hover:bg-amber-800"
              >
                אשר ניקוי חניון
              </button>
              <button
                type="button"
                onClick={() => setShowCleanupModal(false)}
                className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-xs font-bold text-stone-700"
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast.visible && (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-stone-900 px-5 py-3 text-xs font-bold text-white shadow-xl">
          <span className={`h-2.5 w-2.5 rounded-full ${toast.isError ? "bg-red-400" : "bg-emerald-400"}`} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
