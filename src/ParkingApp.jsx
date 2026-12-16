import React, { useEffect, useMemo, useRef, useState } from "react";

// ============================================================================
// מפתחות אחסון והגדרות ברירת מחדל למחירון ולחיבור Google Sheets
// ============================================================================
const STORAGE_KEY = "parking_smart_demo_state_v2";

const DEFAULT_SETTINGS = {
  total_spots: 80,
  free_minutes: 15,
  freeMinutes: 15,
  secret_plate: "99999999",
  manager_pin: "1234",
  unregistered_exit_start_mode: "last_shift_start",
  unregistered_exit_custom_time: "07:00",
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
  report_email: "manager@parking-demo.local",
};

// הוספת אפס מוביל למספרים חד-ספרתיים
function pad2(num) {
  return String(num).padStart(2, "0");
}

// מחזיר מפתח תאריך מקומי בפורמט YYYY-MM-DD
function getLocalDateKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}-${pad2(valid.getDate())}`;
}

// מחזיר מפתח חודש מקומי בפורמט YYYY-MM
function getLocalMonthKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}`;
}

// ממיר אובייקט Date לפורמט המתאים לשדה datetime-local
function toDateTimeLocalValue(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}-${pad2(valid.getDate())}T${pad2(valid.getHours())}:${pad2(valid.getMinutes())}`;
}

// מנרמל את הגדרות המחירון כדי לתמוך בשמות שדות אחידים
function normalizePricingSettings(rawSettings) {
  const s = { ...DEFAULT_SETTINGS, ...(rawSettings || {}) };
  const freeMinutes = Math.max(0, Number(s.freeMinutes ?? s.free_minutes ?? 0) || 0);
  const dayStart = s.dayStart || s.day_start || "07:00";
  const dayEnd = s.dayEnd || s.day_end || "19:00";

  const dayFirstHourMinuteRate = Math.max(
    0,
    Number(s.dayFirstHourMinuteRate ?? s.day_first_hour_minute_rate ?? 0.35) || 0
  );
  const dayExtraMinuteRate = Math.max(
    0,
    Number(s.dayExtraMinuteRate ?? s.day_additional_minute_rate ?? 0.2) || 0
  );
  const dayMaxCap = Math.max(0, Number(s.dayMaxCap ?? s.day_max_block_charge ?? 0) || 0);

  const nightFirstHourMinuteRate = Math.max(
    0,
    Number(s.nightFirstHourMinuteRate ?? s.night_first_hour_minute_rate ?? 0.25) || 0
  );
  const nightExtraMinuteRate = Math.max(
    0,
    Number(s.nightExtraMinuteRate ?? s.night_additional_minute_rate ?? 0.15) || 0
  );
  const nightMaxCap = Math.max(0, Number(s.nightMaxCap ?? s.night_max_block_charge ?? 0) || 0);

  return {
    ...s,
    free_minutes: freeMinutes,
    freeMinutes,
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

// בונה מצב התחלתי נקי להתקנה חדשה
function buildSeededInitialState() {
  const now = new Date();
  const todayKey = getLocalDateKey(now);
  const monthKey = getLocalMonthKey(now);
  const settings = normalizePricingSettings(DEFAULT_SETTINGS);

  return {
    settings,
    activeCars: [],
    history: [],
    exceptions: [],
    shifts: [],
    todayDateKey: todayKey,
    todayEntries: 0,
    syncStatus: "disconnected",
    lastSyncAt: "",
    lastSyncMessage: "",
    selectedReportDate: todayKey,
    selectedReportMonth: monthKey,
  };
}

// טוען מצב שמור מ-localStorage עם הגנה מפני שגיאות JSON
function loadStateFromStorage() {
  const seed = buildSeededInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const sameDay = parsed.todayDateKey === todayKey;

    return {
      settings: normalizePricingSettings({ ...DEFAULT_SETTINGS, ...(parsed.settings || {}) }),
      activeCars: Array.isArray(parsed.activeCars) ? parsed.activeCars : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [],
      shifts: Array.isArray(parsed.shifts) ? parsed.shifts : [],
      todayDateKey: todayKey,
      todayEntries: sameDay ? Math.max(0, Number(parsed.todayEntries) || 0) : 0,
      syncStatus: parsed.syncStatus || "disconnected",
      lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : "",
      lastSyncMessage: typeof parsed.lastSyncMessage === "string" ? parsed.lastSyncMessage : "",
      selectedReportDate: parsed.selectedReportDate || todayKey,
      selectedReportMonth: parsed.selectedReportMonth || getLocalMonthKey(now),
    };
  } catch (err) {
    console.error("Failed loading state from localStorage:", err);
    return seed;
  }
}

// מנרמל מספר רכב (המרת ספרות ערביות/פרסיות והסרת תווים מיוחדים)
function normalizePlate(raw) {
  return String(raw || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9A-Za-z\u0590-\u05FF]/g, "")
    .trim()
    .toUpperCase();
}

// עיצוב סכום בשקלים
function formatCurrency(val) {
  const rounded = Math.round((Number(val) || 0) * 100) / 100;
  const formatted = rounded.toLocaleString("he-IL", {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ₪`;
}

// עיצוב שעה קצרה (HH:MM)
function formatTimeShort(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

// עיצוב תאריך ושעה מלא
function formatDateTimeFull(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toLocaleDateString("he-IL")} ${d.toLocaleTimeString("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

// עיצוב משך שהייה בדקות לשעות ודקות
function formatDurationMinutes(minsInput) {
  const mins = Math.max(0, Math.round(Number(minsInput) || 0));
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem} דקות`;
  if (rem === 0) return `${hours} שעות`;
  return `${hours} שעות ו-${rem} דקות`;
}

// המרת שעה HH:MM למספר דקות מתחילת היממה
function parseMinutesOfDay(hhmm, fallbackMinutes) {
  const parts = String(hhmm || "").split(":");
  if (parts.length !== 2) return fallbackMinutes;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

// בדיקה האם דקה מסוימת נופלת בשעות היום או הלילה
function isDaytimeAtMinute(dateObj, settings) {
  const minOfDay = dateObj.getHours() * 60 + dateObj.getMinutes();
  const dayStart = parseMinutesOfDay(settings.dayStart ?? settings.day_start, 7 * 60);
  const dayEnd = parseMinutesOfDay(settings.dayEnd ?? settings.day_end, 19 * 60);

  if (dayStart === dayEnd) return true;
  if (dayStart < dayEnd) {
    return minOfDay >= dayStart && minOfDay < dayEnd;
  }
  return minOfDay >= dayStart || minOfDay < dayEnd;
}

// חישוב עלות בלוק בודד (60 דקות ראשונות + דקות נוספות + תקרה)
function scoreBlock(minutesInBlock, period, settings) {
  const norm = normalizePricingSettings(settings);
  const firstHourMinuteRate = period === "day" ? norm.dayFirstHourMinuteRate : norm.nightFirstHourMinuteRate;
  const extraRatePerMinute = period === "day" ? norm.dayExtraMinuteRate : norm.nightExtraMinuteRate;
  const cap = period === "day" ? norm.dayMaxCap : norm.nightMaxCap;

  if (minutesInBlock <= 0) {
    return {
      charge: 0,
      first60Minutes: 0,
      firstHourMinuteRate,
      extraMinutes: 0,
      extraRatePerMinute,
      cap,
      capped: false,
    };
  }

  const first60Minutes = Math.min(60, minutesInBlock);
  const extraMinutes = Math.max(0, minutesInBlock - 60);
  const rawCharge = first60Minutes * firstHourMinuteRate + extraMinutes * extraRatePerMinute;
  const capped = cap > 0 && rawCharge > cap;
  const finalVal = cap > 0 ? Math.min(rawCharge, cap) : rawCharge;
  const roundedCharge = Math.round(finalVal * 100) / 100;

  return {
    charge: roundedCharge,
    first60Minutes,
    firstHourMinuteRate,
    extraMinutes,
    extraRatePerMinute,
    cap,
    capped,
  };
}

// חישוב חיוב חנייה כולל על פני בלוקים של יום ולילה
function calculateParkingCost(entryIso, exitIso, settingsOverride) {
  const settings = normalizePricingSettings(settingsOverride);
  const start = new Date(entryIso);
  const end = new Date(exitIso);
  const freeMins = Math.max(0, Number(settings.freeMinutes ?? settings.free_minutes) || 0);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return {
      amount: 0,
      totalMinutes: 0,
      billableMinutes: 0,
      isFreeShortStay: true,
      blocks: [],
      note: "משך חנייה 0 דקות",
    };
  }

  const elapsedMinutes = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 60000));

  if (elapsedMinutes <= freeMins) {
    return {
      amount: 0,
      totalMinutes: elapsedMinutes,
      billableMinutes: 0,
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
  const detailedBlocks = blocks.map((blk, index) => {
    const scored = scoreBlock(blk.minutes, blk.period, settings);
    cumulativeAmount = Math.round((cumulativeAmount + scored.charge) * 100) / 100;

    return {
      blockIndex: index + 1,
      period: blk.period,
      periodLabel: blk.periodLabel,
      fromLabel: formatDateTimeFull(blk.startDate),
      toLabel: formatDateTimeFull(blk.endDate),
      minutes: blk.minutes,
      first60Minutes: scored.first60Minutes,
      firstHourMinuteRate: scored.firstHourMinuteRate,
      extraMinutes: scored.extraMinutes,
      extraRatePerMinute: scored.extraRatePerMinute,
      cap: scored.cap,
      capped: scored.capped,
      charge: scored.charge,
      cumulativeAmount,
    };
  });

  return {
    amount: cumulativeAmount,
    totalMinutes: elapsedMinutes,
    billableMinutes: elapsedMinutes,
    isFreeShortStay: false,
    blocks: detailedBlocks,
    note: "",
  };
}

// שורת סיכום חריגים אחידה
function formatExceptionSummaryLine(count, estimatedLoss) {
  const safeCount = Math.max(0, Number(count) || 0);
  const safeLoss = Math.round((Number(estimatedLoss) || 0) * 100) / 100;
  return `${safeCount} רכבים נוכו מהחניון בפתיחת משמרת · הפסד כספי מוערך ${formatCurrency(safeLoss)}`;
}

// מחשב את יום התצוגה של משמרת: אם פתוחה ועבר היום לפתיחתה, מוצגת ביום שלמחרת; אחרת לפי יום הכניסה
function getShiftDisplayDateKey(shift, nowDate) {
  const startDate = new Date(shift.start_time);
  if (Number.isNaN(startDate.getTime())) return getLocalDateKey(nowDate);
  const startKey = getLocalDateKey(startDate);
  if (shift.end_time) {
    return startKey;
  }
  const nowKey = getLocalDateKey(nowDate);
  if (nowKey > startKey) {
    const nextDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1);
    return getLocalDateKey(nextDay);
  }
  return startKey;
}

export default function ParkingApp() {
  const [state, setState] = useState(() => loadStateFromStorage());
  const [isManager, setIsManager] = useState(false);
  const [activeTab, setActiveTab] = useState("operations");
  const [historyFilter, setHistoryFilter] = useState("all");
  const [nowTick, setNowTick] = useState(() => new Date());

  // טפסי כניסה ויציאה
  const [plateInput, setPlateInput] = useState("");
  const [plateEntryError, setPlateEntryError] = useState("");
  const [exitLookupInput, setExitLookupInput] = useState("");
  const [exitLookupFeedback, setExitLookupFeedback] = useState("");

  // דוח שעות לעובד (כניסה/יציאה ממשמרת)
  const [shiftWorkerName, setShiftWorkerName] = useState("");
  const [shiftError, setShiftError] = useState("");

  // חלונית PIN למנהל
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinErrorMsg, setPinErrorMsg] = useState("");

  // חלונית פירוט חיוב וניקוי חניון
  const [breakdownCarId, setBreakdownCarId] = useState(null);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);

  // טופס הגדרות מחירון וחיבור Google Sheets
  const [settingsForm, setSettingsForm] = useState(() => normalizePricingSettings(loadStateFromStorage().settings));
  const [sheetsLogs, setSheetsLogs] = useState([
    `[${new Date().toLocaleTimeString("he-IL")}] מוכן לבדיקת חיבור או סנכרון מצב (syncState).`,
  ]);

  // סימולטור מחירון
  const [simEntryVal, setSimEntryVal] = useState(() =>
    toDateTimeLocalValue(new Date(Date.now() - 90 * 60000))
  );
  const [simExitVal, setSimExitVal] = useState(() => toDateTimeLocalValue(new Date()));

  // הודעת Toast צפה
  const [toast, setToast] = useState({ visible: false, message: "", isError: false });
  const toastTimerRef = useRef(null);

  const showToast = (message, isError = false) => {
    setToast({ visible: true, message, isError });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 3600);
  };

  const appendSheetsLog = (message) => {
    const stamp = new Date().toLocaleTimeString("he-IL");
    setSheetsLogs((prev) => [`[${stamp}] ${message}`, ...prev]);
  };

  // שמירה אוטומטית ל-localStorage בכל שינוי ב-state
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error("Failed saving state:", err);
    }
  }, [state]);

  // עדכון שעון וזמן שהייה כל 15 שניות
  useEffect(() => {
    const interval = setInterval(() => {
      setNowTick(new Date());
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  const copyTextToClipboard = (text) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => showToast("הדוח הועתק ללוח"),
          () => fallbackCopy(text)
        );
      } else {
        fallbackCopy(text);
      }
    } catch {
      fallbackCopy(text);
    }
  };

  const fallbackCopy = (text) => {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      showToast("הדוח הועתק ללוח");
    } catch {
      showToast("לא ניתן להעתיק אוטומטית", true);
    }
  };

  // ==========================================================================
  // סנכרון מול Google Sheets (GET & POST syncState)
  // ==========================================================================
  const testSheetsConnectionGet = async (options = {}, overrideConfig = null) => {
    const fromSave = Boolean(options && options.fromSave);
    const url = String(overrideConfig?.sheets_url ?? state.settings.sheets_url ?? "").trim();
    const password = String(overrideConfig?.sheets_password ?? state.settings.sheets_password ?? "").trim();

    if (!url) {
      appendSheetsLog("לא מוגדר URL ל-Google Sheets — מצב localStorage פעיל.");
      showToast(fromSave ? "החיבור נכשל — לא הוזנה כתובת URL" : "לא הוזנה כתובת URL ל-Google Sheets", true);
      return false;
    }

    let targetUrl = url;
    try {
      const parsedUrl = new URL(url);
      if (password) {
        parsedUrl.searchParams.set("password", password);
        parsedUrl.searchParams.set("token", password);
      }
      targetUrl = parsedUrl.toString();
    } catch {
      setState((prev) => ({
        ...prev,
        syncStatus: "fallback",
        lastSyncMessage: "החיבור נכשל — כתובת ה-URL אינה תקינה.",
      }));
      appendSheetsLog("החיבור נכשל — כתובת ה-URL אינה תקינה.");
      showToast("החיבור נכשל — כתובת ה-URL אינה תקינה", true);
      return false;
    }

    setState((prev) => ({ ...prev, syncStatus: "syncing" }));
    appendSheetsLog(`מבצע בדיקת חיבור מול ${url}${password ? " (כולל סיסמת גישה)" : ""}...`);

    try {
      const response = await fetch(targetUrl, { method: "GET", mode: "cors" });
      const bodyText = await response.text();

      let parsedBody = null;
      try {
        parsedBody = JSON.parse(bodyText);
      } catch {
        parsedBody = null;
      }

      const hasExplicitError =
        !response.ok ||
        (parsedBody &&
          (parsedBody.ok === false ||
            parsedBody.success === false ||
            Boolean(parsedBody.error) ||
            /unauthorized|invalid|forbidden|wrong/i.test(String(parsedBody.status || parsedBody.message || "")))) ||
        /unauthorized|invalid\s*(password|token)|forbidden|error/i.test(bodyText);

      if (hasExplicitError) {
        setState((prev) => ({
          ...prev,
          syncStatus: "fallback",
          lastSyncMessage: `החיבור נכשל (${response.status}): ${bodyText.slice(0, 180)}`,
        }));
        appendSheetsLog(`החיבור נכשל (${response.status}): ${bodyText}`);
        showToast("החיבור נכשל — בדוק שהלינק והסיסמה נכונים", true);
        return false;
      }

      const syncTime = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        syncStatus: "connected",
        lastSyncAt: syncTime,
        lastSyncMessage: `חיבור בוצע בהצלחה (${response.status}): ${bodyText.slice(0, 180)}`,
      }));
      appendSheetsLog(`תגובת שרת (${response.status}): ${bodyText}`);
      showToast("חיבור בוצע בהצלחה");
      return true;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        syncStatus: "fallback",
        lastSyncMessage: `החיבור נכשל (${err.message || err}) — ממשיך עם גיבוי localStorage.`,
      }));
      appendSheetsLog(`החיבור נכשל (${err.message || err}) — גיבוי localStorage פעיל.`);
      showToast("החיבור נכשל — בדוק שהלינק והסיסמה נכונים", true);
      return false;
    }
  };

  const saveSheetsConnectionConfig = async () => {
    if (!isManager) return;
    const trimmedUrl = String(settingsForm.sheets_url || "").trim();
    const trimmedPassword = String(settingsForm.sheets_password || "").trim();
    const nextAutoSync = Boolean(settingsForm.auto_sync);
    const nextEmail = String(settingsForm.report_email || "").trim();

    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        sheets_url: trimmedUrl,
        sheets_password: trimmedPassword,
        auto_sync: nextAutoSync,
        report_email: nextEmail,
      },
    }));

    if (!trimmedUrl) {
      setState((prev) => ({
        ...prev,
        syncStatus: "disconnected",
        lastSyncMessage: "לא הוגדרה כתובת Google Apps Script — פועל ב-localStorage.",
      }));
      showToast("החיבור נכשל — לא הוזנה כתובת URL", true);
      return;
    }

    await testSheetsConnectionGet(
      { fromSave: true },
      { sheets_url: trimmedUrl, sheets_password: trimmedPassword }
    );
  };

  const syncStatePost = async (silent = false) => {
    const url = String(state.settings.sheets_url || "").trim();
    const password = String(state.settings.sheets_password || "").trim();

    if (!url) {
      if (!silent) showToast("לא הוגדרה כתובת URL ל-Google Sheets", true);
      return false;
    }

    setState((prev) => ({ ...prev, syncStatus: "syncing" }));
    appendSheetsLog("שולח מצב מלא (POST syncState) ל-Google Sheets...");

    try {
      const payload = {
        action: "syncState",
        password,
        token: password,
        syncedAt: new Date().toISOString(),
        state: {
          settings: state.settings,
          activeCars: state.activeCars,
          history: state.history,
          exceptions: state.exceptions,
          shifts: state.shifts,
          todayEntries: state.todayEntries,
        },
      };

      const res = await fetch(url, {
        method: "POST",
        mode: "cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });

      const responseText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      setState((prev) => ({
        ...prev,
        syncStatus: "connected",
        lastSyncAt: new Date().toISOString(),
        lastSyncMessage: `סנכרון syncState בוצע (${res.status})`,
      }));
      appendSheetsLog(`סנכרון syncState הצליח (${res.status}): ${responseText.slice(0, 180)}`);
      if (!silent) showToast("המצב סונכרן ל-Google Sheets");
      return true;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        syncStatus: "fallback",
        lastSyncMessage: `סנכרון נכשל (${err.message || err})`,
      }));
      appendSheetsLog(`סנכרון POST נכשל (${err.message || err}) — נשמר מקומית.`);
      if (!silent) showToast("סנכרון ל-Google Sheets נכשל — נשמר מקומית", true);
      return false;
    }
  };

  // ==========================================================================
  // פעולות תפעול וניהול
  // ==========================================================================
  const handleEntrySubmit = (e) => {
    e.preventDefault();
    setPlateEntryError("");
    const rawTrimmed = String(plateInput || "").trim();
    const plate = normalizePlate(rawTrimmed);
    const digitsOnly = rawTrimmed.replace(/\D+/g, "");
    const secretPlate = normalizePlate(state.settings.secret_plate) || "99999999";

    if (!plate && !digitsOnly) {
      setPlateEntryError("יש להזין מספר רכב.");
      return;
    }

    if (plate === secretPlate || digitsOnly === secretPlate) {
      setPinInput("");
      setPinErrorMsg("");
      setPinModalOpen(true);
      return;
    }

    if (plate.length < 4) {
      setPlateEntryError("מספר רכב חייב להכיל לפחות 4 תווים.");
      return;
    }

    if (state.activeCars.some((c) => normalizePlate(c.plate) === plate)) {
      setPlateEntryError(`רכב ${plate} כבר רשום בחניון כעת.`);
      return;
    }

    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const currentTodayEntries = state.todayDateKey === todayKey ? state.todayEntries : 0;

    const newCar = {
      id: `car_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate,
      entry_time: now.toISOString(),
      status: "parked",
    };

    setState((prev) => ({
      ...prev,
      activeCars: [newCar, ...prev.activeCars],
      todayDateKey: todayKey,
      todayEntries: currentTodayEntries + 1,
    }));

    setPlateInput("");
    showToast(`נרשמה כניסת רכב ${plate}`);
    if (state.settings.auto_sync && state.settings.sheets_url) {
      syncStatePost(true);
    }
  };

  const handlePinSubmit = (e) => {
    e.preventDefault();
    const expectedPin = String(state.settings.manager_pin || "1234").trim();
    if (String(pinInput || "").trim() !== expectedPin) {
      setPinErrorMsg("קוד PIN שגוי. נסה שוב.");
      return;
    }

    setIsManager(true);
    setActiveTab("pricing");
    setPinModalOpen(false);
    setPinInput("");
    setPinErrorMsg("");
    setPlateInput("");
    setSettingsForm(normalizePricingSettings(state.settings));
    showToast("מצב מנהל נפתח בהצלחה");
  };

  const executeVehicleExit = (carId) => {
    const car = state.activeCars.find((c) => c.id === carId);
    if (!car) return;

    const nowIso = new Date().toISOString();
    const calc = calculateParkingCost(car.entry_time, nowIso, state.settings);

    const historyRecord = {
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

    setState((prev) => ({
      ...prev,
      activeCars: prev.activeCars.filter((c) => c.id !== carId),
      history: [historyRecord, ...prev.history],
    }));

    showToast(`יציאת רכב ${car.plate} הושלמה · חיוב ${formatCurrency(calc.amount)}`);
    if (state.settings.auto_sync && state.settings.sheets_url) {
      syncStatePost(true);
    }
  };

  const handleManualExitLookup = (e) => {
    e.preventDefault();
    setExitLookupFeedback("");
    const query = normalizePlate(exitLookupInput);
    if (!query) {
      setExitLookupFeedback("הזן מספר רכב לאיתור.");
      return;
    }
    const found = state.activeCars.find((c) => normalizePlate(c.plate) === query);
    if (!found) {
      const now = new Date();
      const nowIso = now.toISOString();
      const mode = state.settings.unregistered_exit_start_mode || "last_shift_start";
      const customTimeStr = String(state.settings.unregistered_exit_custom_time || "07:00");

      const sortedOpenShifts = [...(state.shifts || [])]
        .filter((s) => !s.end_time && s.start_time)
        .sort((a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime());

      const midnightToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      let inferredEntryDate = midnightToday;
      let sourceNote = "כניסה משוערת: חצות של אותו יום (00:00)";

      if (mode === "last_shift_start") {
        if (sortedOpenShifts.length > 0) {
          const lastShift = sortedOpenShifts[0];
          const parsedShiftStart = new Date(lastShift.start_time);
          if (!Number.isNaN(parsedShiftStart.getTime())) {
            inferredEntryDate = parsedShiftStart;
            sourceNote = `כניסה משוערת: תחילת משמרת של ${lastShift.worker_name} (${formatTimeShort(parsedShiftStart)})`;
          }
        } else {
          sourceNote = "כניסה משוערת: חצות של אותו יום (00:00) — לא נמצאה משמרת פתוחה";
        }
      } else if (mode === "custom_time") {
        const [hhStr, mmStr] = customTimeStr.split(":");
        const hh = Number(hhStr);
        const mm = Number(mmStr);
        if (Number.isFinite(hh) && Number.isFinite(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
          if (candidate.getTime() > now.getTime()) {
            candidate.setDate(candidate.getDate() - 1);
          }
          inferredEntryDate = candidate;
          sourceNote = `כניסה משוערת: שעה מוגדרת (${formatTimeShort(candidate)})`;
        }
      }

      const calc = calculateParkingCost(inferredEntryDate.toISOString(), nowIso, state.settings);
      const historyRecord = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        plate: query,
        entry_time: inferredEntryDate.toISOString(),
        exit_time: nowIso,
        amount: calc.amount,
        estimated_loss: 0,
        status: "completed",
        cleanup: false,
        dateKey: getLocalDateKey(nowIso),
        monthKey: getLocalMonthKey(nowIso),
        reason: `יציאת רכב ללא כניסה רשומה · ${sourceNote}`,
      };

      setExitLookupInput("");
      setState((prev) => ({
        ...prev,
        history: [historyRecord, ...prev.history],
      }));

      showToast(
        `רכב ${query} לא הופיע בחניון — חושב מ-${formatTimeShort(inferredEntryDate)} · חיוב ${formatCurrency(calc.amount)}`
      );
      if (state.settings.auto_sync && state.settings.sheets_url) {
        syncStatePost(true);
      }
      return;
    }
    setExitLookupInput("");
    executeVehicleExit(found.id);
  };

  const performMorningCleanup = () => {
    if (!isManager) return;
    const nowIso = new Date().toISOString();
    const dateKey = getLocalDateKey(nowIso);
    const monthKey = getLocalMonthKey(nowIso);
    const count = state.activeCars.length;
    let totalLoss = 0;

    const cleanupRecords = state.activeCars.map((car) => {
      const calc = calculateParkingCost(car.entry_time, nowIso, state.settings);
      const estLoss = Math.round((Number(calc.amount) || 0) * 100) / 100;
      totalLoss = Math.round((totalLoss + estLoss) * 100) / 100;

      return {
        id: `exc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${car.plate}`,
        plate: car.plate,
        entry_time: car.entry_time,
        exit_time: nowIso,
        cleaned_at: nowIso,
        amount: 0,
        estimated_loss: estLoss,
        status: "completed",
        cleanup: true,
        dateKey,
        monthKey,
        reason: "ניקוי חניון בפתיחת משמרת",
      };
    });

    setState((prev) => ({
      ...prev,
      activeCars: [],
      exceptions: [...cleanupRecords, ...prev.exceptions],
      history: [...cleanupRecords, ...prev.history],
    }));

    setCleanupModalOpen(false);
    showToast(formatExceptionSummaryLine(count, totalLoss));
    if (state.settings.auto_sync && state.settings.sheets_url) {
      syncStatePost(true);
    }
  };

  const handleSettingsSave = (e) => {
    e.preventDefault();
    if (!isManager) return;

    const normalized = normalizePricingSettings({
      ...state.settings,
      ...settingsForm,
      total_spots: Math.max(1, Number(settingsForm.total_spots) || 80),
      secret_plate: normalizePlate(settingsForm.secret_plate) || "99999999",
      manager_pin: String(settingsForm.manager_pin || "1234").trim() || "1234",
    });

    setSettingsForm(normalized);
    setState((prev) => ({
      ...prev,
      settings: normalized,
    }));
    showToast("הגדרות החניון והמחירון נשמרו");
  };

  const seedSampleActiveCars = () => {
    if (!isManager) return;
    const now = Date.now();
    const presets = [
      { plate: "22446688", minsAgo: 130 },
      { plate: "11223344", minsAgo: 50 },
      { plate: "66554433", minsAgo: 9 },
    ];
    const additions = presets.filter(
      (p) => !state.activeCars.some((c) => normalizePlate(c.plate) === p.plate)
    );

    setState((prev) => ({
      ...prev,
      activeCars: [
        ...additions.map((p) => ({
          id: `sample_${now}_${p.plate}`,
          plate: p.plate,
          entry_time: new Date(now - p.minsAgo * 60000).toISOString(),
          status: "parked",
        })),
        ...prev.activeCars,
      ],
      todayEntries: prev.todayEntries + additions.length,
    }));
    showToast(`נוספו ${additions.length} רכבי דוגמה לחניון`);
  };

  const resetAllStoredState = () => {
    if (!isManager) return;
    const fresh = buildSeededInitialState();
    setState(fresh);
    setSettingsForm(normalizePricingSettings(fresh.settings));
    showToast("הנתונים המקומיים אופסו");
  };

  // ==========================================================================
  // פעולות כניסה ויציאה ממשמרת (עובד)
  // ==========================================================================
  const openShifts = useMemo(
    () => (Array.isArray(state.shifts) ? state.shifts.filter((s) => !s.end_time) : []),
    [state.shifts]
  );

  const handleShiftToggle = (e) => {
    e.preventDefault();
    setShiftError("");
    const cleanName = String(shiftWorkerName || "").trim();
    if (!cleanName) {
      setShiftError("יש להזין שם עובד.");
      return;
    }

    const nowIso = new Date().toISOString();
    const existingOpen = (state.shifts || []).find(
      (s) => !s.end_time && String(s.worker_name || "").trim().toLowerCase() === cleanName.toLowerCase()
    );

    if (existingOpen) {
      const startMs = new Date(existingOpen.start_time).getTime();
      const endMs = new Date(nowIso).getTime();
      const durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60000));

      setState((prev) => ({
        ...prev,
        shifts: (prev.shifts || []).map((s) =>
          s.id === existingOpen.id
            ? {
                ...s,
                end_time: nowIso,
                endDateKey: getLocalDateKey(nowIso),
                durationMinutes,
              }
            : s
        ),
      }));
      setShiftWorkerName("");
      showToast(`יציאה ממשמרת נרשמה עבור ${existingOpen.worker_name}`);
    } else {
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

      setState((prev) => ({
        ...prev,
        shifts: [newShift, ...(prev.shifts || [])],
      }));
      setShiftWorkerName("");
      showToast(`כניסה למשמרת נרשמה עבור ${cleanName}`);
    }

    if (state.settings.auto_sync && state.settings.sheets_url) {
      syncStatePost(true);
    }
  };

  // ==========================================================================
  // נתוני סימולטור, היסטוריה, משמרות ודוחות
  // ==========================================================================
  const simulationResult = useMemo(() => {
    const start = new Date(simEntryVal);
    const end = new Date(simExitVal);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return { error: "יש לבחור שעת יציאה מאוחרת משעת הכניסה." };
    }
    return { data: calculateParkingCost(start.toISOString(), end.toISOString(), state.settings) };
  }, [simEntryVal, simExitVal, state.settings]);

  const applySimulatorPreset = (kind) => {
    const baseDay = new Date();
    baseDay.setHours(9, 0, 0, 0);

    if (kind === "short_free") {
      const freeM = Math.max(1, Number(state.settings.free_minutes) || 15);
      const testMins = Math.max(1, Math.min(freeM, 10));
      setSimEntryVal(toDateTimeLocalValue(baseDay));
      setSimExitVal(toDateTimeLocalValue(new Date(baseDay.getTime() + testMins * 60000)));
    } else if (kind === "day") {
      setSimEntryVal(toDateTimeLocalValue(baseDay));
      setSimExitVal(toDateTimeLocalValue(new Date(baseDay.getTime() + 140 * 60000)));
    } else if (kind === "overnight") {
      const nightStart = new Date(baseDay);
      nightStart.setHours(21, 30, 0, 0);
      setSimEntryVal(toDateTimeLocalValue(nightStart));
      setSimExitVal(toDateTimeLocalValue(new Date(nightStart.getTime() + 10 * 3600000)));
    } else if (kind === "multiday") {
      setSimEntryVal(toDateTimeLocalValue(baseDay));
      setSimExitVal(toDateTimeLocalValue(new Date(baseDay.getTime() + 30 * 3600000)));
    }
  };

  const reportPayload = useMemo(() => {
    const dateKey = state.selectedReportDate || getLocalDateKey(new Date());
    const monthKey = state.selectedReportMonth || getLocalMonthKey(new Date());

    let dailyCount = 0;
    let dailyLoss = 0;
    for (const exc of state.exceptions) {
      const key = exc.dateKey || getLocalDateKey(exc.cleaned_at || exc.exit_time || exc.entry_time);
      if (key === dateKey) {
        dailyCount += 1;
        dailyLoss += Number(exc.estimated_loss) || 0;
      }
    }

    let monthlyCount = 0;
    let monthlyLoss = 0;
    for (const exc of state.exceptions) {
      const key = exc.monthKey || getLocalMonthKey(exc.cleaned_at || exc.exit_time || exc.entry_time);
      if (key === monthKey) {
        monthlyCount += 1;
        monthlyLoss += Number(exc.estimated_loss) || 0;
      }
    }

    const dailyExc = {
      dateKey,
      count: dailyCount,
      estimatedLoss: Math.round(dailyLoss * 100) / 100,
      line: formatExceptionSummaryLine(dailyCount, dailyLoss),
    };

    const monthlyExc = {
      monthKey,
      count: monthlyCount,
      estimatedLoss: Math.round(monthlyLoss * 100) / 100,
      line: formatExceptionSummaryLine(monthlyCount, monthlyLoss),
    };

    const regularExits = state.history.filter((h) => !h.cleanup);
    const dailyRevenue = regularExits
      .filter((h) => (h.dateKey || getLocalDateKey(h.exit_time)) === dateKey)
      .reduce((sum, h) => sum + (Number(h.amount) || 0), 0);
    const monthlyRevenue = regularExits
      .filter((h) => (h.monthKey || getLocalMonthKey(h.exit_time)) === monthKey)
      .reduce((sum, h) => sum + (Number(h.amount) || 0), 0);

    const dailyShifts = state.shifts
      .filter((s) => getShiftDisplayDateKey(s, nowTick) === dateKey)
      .map((s) => {
        const startD = new Date(s.start_time);
        const endD = s.end_time ? new Date(s.end_time) : null;
        const mins = s.end_time
          ? Math.max(1, Number(s.durationMinutes) || Math.round((endD.getTime() - startD.getTime()) / 60000))
          : Math.max(0, Math.round((nowTick.getTime() - startD.getTime()) / 60000));

        return {
          ...s,
          startLabel: formatDateTimeFull(startD),
          endLabel: endD ? formatDateTimeFull(endD) : "טרם נסגרה",
          minutes: mins,
          isOpen: !s.end_time,
        };
      });

    const monthlyWorkerMap = new Map();
    for (const s of state.shifts) {
      const sMonth = s.monthKey || getLocalMonthKey(s.start_time);
      if (sMonth !== monthKey) continue;
      const startD = new Date(s.start_time);
      const mins = s.end_time
        ? Math.max(1, Number(s.durationMinutes) || Math.round((new Date(s.end_time).getTime() - startD.getTime()) / 60000))
        : Math.max(0, Math.round((nowTick.getTime() - startD.getTime()) / 60000));
      const key = s.worker_name.trim();
      const prev = monthlyWorkerMap.get(key) || { workerName: key, totalMinutes: 0, shiftsCount: 0, openCount: 0 };
      prev.totalMinutes += mins;
      prev.shiftsCount += 1;
      if (!s.end_time) prev.openCount += 1;
      monthlyWorkerMap.set(key, prev);
    }
    const monthlyWorkers = Array.from(monthlyWorkerMap.values());

    const dailyShiftsLines =
      dailyShifts.length === 0
        ? ["אין משמרות ליום זה."]
        : dailyShifts.map(
            (ds) =>
              `- ${ds.worker_name}: כניסה ${ds.startLabel} | יציאה ${ds.endLabel} | ${formatDurationMinutes(ds.minutes)}${ds.isOpen ? " (פתוחה)" : ""}`
          );

    const monthlyWorkersLines =
      monthlyWorkers.length === 0
        ? ["אין שעות עובדים לחודש זה."]
        : monthlyWorkers.map(
            (mw) =>
              `- ${mw.workerName}: ${formatDurationMinutes(mw.totalMinutes)} (${mw.shiftsCount} משמרות${mw.openCount > 0 ? `, ${mw.openCount} פתוחה` : ""})`
          );

    const text = [
      `דוח ניהול חניון חכם — הופק ב-${formatDateTimeFull(new Date())}`,
      `נמען: ${state.settings.report_email || "לא הוגדר"}`,
      ``,
      `[סיכום חריגים יומי — ${dateKey}]`,
      dailyExc.line,
      `הכנסות מיציאות רגילות ביום ${dateKey}: ${formatCurrency(dailyRevenue)}`,
      ``,
      `[דוח שעות עובדים יומי — ${dateKey}]`,
      ...dailyShiftsLines,
      ``,
      `[סיכום חריגים חודשי — ${monthKey}]`,
      monthlyExc.line,
      `סה"כ הכנסות מיציאות רגילות בחודש ${monthKey}: ${formatCurrency(monthlyRevenue)}`,
      ``,
      `[דוח שעות עובדים חודשי — ${monthKey}]`,
      ...monthlyWorkersLines,
      ``,
      `רכבים חונים כעת בחניון: ${state.activeCars.length} מתוך ${state.settings.total_spots}`,
    ].join("\n");

    return {
      dateKey,
      monthKey,
      dailyExc,
      monthlyExc,
      dailyRevenue,
      monthlyRevenue,
      dailyShifts,
      monthlyWorkers,
      text,
    };
  }, [state, nowTick]);

  const downloadFile = (filename, content, mimeType) => {
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`הקובץ ${filename} הורד`);
    } catch {
      showToast("שגיאה בהורדת הקובץ", true);
    }
  };

  const exportHistoryCsv = () => {
    const header = ["id", "plate", "entry_time", "exit_time", "status", "cleanup", "amount", "estimated_loss", "reason"];
    const rows = state.history.map((item) =>
      header
        .map((col) => {
          const val = item[col] === undefined || item[col] === null ? "" : String(item[col]);
          return `"${val.replace(/"/g, '""')}"`;
        })
        .join(",")
    );
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    downloadFile(`parking-report-${getLocalDateKey(new Date())}.csv`, csv, "text/csv;charset=utf-8;");
  };

  const exportStateJson = () => {
    const jsonStr = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        settings: state.settings,
        activeCars: state.activeCars,
        history: state.history,
        exceptions: state.exceptions,
        shifts: state.shifts,
      },
      null,
      2
    );
    downloadFile(`parking-state-${getLocalDateKey(new Date())}.json`, jsonStr, "application/json;charset=utf-8");
  };

  const breakdownCar = useMemo(
    () => state.activeCars.find((c) => c.id === breakdownCarId) || null,
    [state.activeCars, breakdownCarId]
  );

  const breakdownCalc = useMemo(() => {
    if (!breakdownCar) return null;
    return calculateParkingCost(breakdownCar.entry_time, nowTick.toISOString(), state.settings);
  }, [breakdownCar, nowTick, state.settings]);

  const activeCount = state.activeCars.length;
  const totalSpots = Math.max(0, Number(state.settings.total_spots) || 0);
  const freeSpots = Math.max(0, totalSpots - activeCount);
  const hasSheetsUrl = Boolean(String(state.settings.sheets_url || "").trim());

  const filteredHistoryRows = useMemo(() => {
    return state.history.filter((item) => {
      if (historyFilter === "completed") return !item.cleanup;
      if (historyFilter === "exceptions") return Boolean(item.cleanup);
      return true;
    });
  }, [state.history, historyFilter]);

  const mailtoHref = useMemo(() => {
    const emailVal = String(settingsForm.report_email || state.settings.report_email || "").trim();
    const subj = encodeURIComponent(`דוח ניהול חניון חכם (${reportPayload.dateKey})`);
    const body = encodeURIComponent(reportPayload.text);
    return `mailto:${encodeURIComponent(emailVal)}?subject=${subj}&body=${body}`;
  }, [settingsForm.report_email, state.settings.report_email, reportPayload]);

  return (
    <div dir="rtl" className="min-h-screen bg-[#f5f5f0] text-stone-900 antialiased">
      {/* כותרת עליונה וניווט */}
      <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-[#f5f5f0]/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-800 text-white shadow-sm">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M9 17V7h4a3 3 0 0 1 0 6H9" />
              </svg>
            </div>
            <div>
              <h1 className="text-base font-extrabold leading-tight text-stone-900 sm:text-lg">ניהול חניון חכם</h1>
              <p className="text-[11px] font-semibold text-stone-500">מערכת ניהול ודיווח חניון · סנכרון מלא מול Google Sheets</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-stone-700">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      !hasSheetsUrl
                        ? "bg-stone-400"
                        : state.syncStatus === "syncing"
                        ? "animate-pulse bg-amber-500"
                        : state.syncStatus === "connected"
                        ? "bg-emerald-600"
                        : "bg-amber-500"
                    }`}
                  />
                  <span>
                    {!hasSheetsUrl
                      ? "מצב מקומי (localStorage) · Google Sheets לא מחובר"
                      : state.syncStatus === "syncing"
                      ? "מסנכרן מול Google Sheets..."
                      : state.syncStatus === "connected"
                      ? `מחובר ל-Google Sheets${state.lastSyncAt ? ` (${formatTimeShort(state.lastSyncAt)})` : ""}`
                      : "גיבוי localStorage פעיל (Google Sheets)"}
                  </span>
                </span>
                <span className="rounded-full bg-stone-200/70 px-2 py-0.5 text-[10px] font-bold text-stone-600">
                  localStorage + Google Sheets
                </span>
                <span className="tabular-nums text-[11px] font-bold text-stone-500">{formatDateTimeFull(nowTick)}</span>
              </div>
            </div>
          </div>

          <nav aria-label="ניווט ראשי" className="flex flex-wrap items-center gap-1.5">
            {!isManager && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("operations")}
                  className={
                    activeTab === "operations"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  תפעול חניון
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("workerPricing")}
                  className={
                    activeTab === "workerPricing"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  מחירון
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("hoursReport")}
                  className={
                    activeTab === "hoursReport"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  דוח שעות
                </button>
              </>
            )}

            {isManager && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("operations")}
                  className={
                    activeTab === "operations"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  תפעול חניון
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("pricing")}
                  className={
                    activeTab === "pricing"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  מחירון וסימולטור
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("history")}
                  className={
                    activeTab === "history"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  היסטוריה וחריגים
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("reportSync")}
                  className={
                    activeTab === "reportSync"
                      ? "rounded-full bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs transition"
                      : "rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
                  }
                >
                  דוח וסנכרון
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsManager(false);
                    setActiveTab("operations");
                    showToast("יצאת ממצב מנהל");
                  }}
                  className="rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-stone-800"
                >
                  יציאה ממצב מנהל
                </button>
              </div>
            )}
          </nav>
        </div>
      </header>

      {/* אזור התוכן הראשי */}
      <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
        {activeTab === "operations" && (
          <section className="space-y-6">
            <div className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-2xs">
              <span className="text-xs font-bold text-stone-500">מקומות פנויים</span>
              <p className="tabular-nums mt-2 text-3xl font-extrabold text-emerald-800">{freeSpots}</p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
                <div>
                  <h2 className="text-lg font-extrabold text-stone-900">הכנסת רכב</h2>
                </div>

                <form onSubmit={handleEntrySubmit} className="mt-5 space-y-3">
                  <div>
                    <label htmlFor="plateInput" className="block text-xs font-bold text-stone-700">מספר רכב</label>
                    <input
                      id="plateInput"
                      type="text"
                      dir="ltr"
                      autoComplete="off"
                      value={plateInput}
                      onChange={(e) => {
                        setPlateInput(e.target.value);
                        if (plateEntryError) setPlateEntryError("");
                      }}
                      placeholder="הקלד מספר רכב (למשל 12345678)"
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50/80 px-4 py-3 text-center text-lg font-extrabold tracking-wider text-stone-900 outline-none transition placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-400 focus:border-emerald-700 focus:bg-white focus:ring-4 focus:ring-emerald-700/10"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-emerald-800 px-5 py-3.5 text-sm font-extrabold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99]"
                  >
                    הכנסת רכב
                  </button>
                </form>
                <p className="mt-2 min-h-[20px] text-xs font-bold text-red-600">{plateEntryError}</p>
              </div>

              <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
                <div>
                  <h2 className="text-lg font-extrabold text-stone-900">יציאת רכב</h2>
                  <p className="mt-0.5 text-xs text-stone-500">
                    חפש מספר רכב חונה לביצוע יציאה וחישוב חיוב מיידי, או לחץ <strong>יציאה</strong> ישירות ברשימה למטה.
                  </p>
                </div>

                <form onSubmit={handleManualExitLookup} className="mt-5 space-y-3">
                  <div>
                    <label htmlFor="exitLookupInput" className="block text-xs font-bold text-stone-700">מספר רכב ליציאה</label>
                    <input
                      id="exitLookupInput"
                      type="text"
                      dir="ltr"
                      autoComplete="off"
                      value={exitLookupInput}
                      onChange={(e) => {
                        setExitLookupInput(e.target.value);
                        if (exitLookupFeedback) setExitLookupFeedback("");
                      }}
                      placeholder="הזן מספר רכב לביצוע יציאה"
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50/80 px-4 py-3 text-center text-lg font-extrabold tracking-wider text-stone-900 outline-none transition placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-400 focus:border-stone-900 focus:bg-white focus:ring-4 focus:ring-stone-900/10"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-stone-900 px-5 py-3.5 text-sm font-extrabold text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.99]"
                  >
                    יציאת רכב
                  </button>
                </form>
                <p className="mt-2 min-h-[20px] text-xs font-bold text-red-600">{exitLookupFeedback}</p>
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="mb-4">
                <h2 className="text-lg font-extrabold text-stone-900">הרכבים בחניון</h2>
                <p className="text-xs text-stone-500">לחץ על <strong>יציאה</strong> ליד רכב כדי להוציאו ולחייב אותו מיד</p>
              </div>

              {state.activeCars.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 py-10 text-center text-sm font-semibold text-stone-500">
                  אין כרגע רכבים חונים בחניון.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[660px] border-collapse text-right">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-extrabold text-stone-500">
                        <th className="px-4 py-3">מספר רכב</th>
                        <th className="px-4 py-3">שעת כניסה</th>
                        <th className="px-4 py-3">זמן שהייה</th>
                        <th className="px-4 py-3">חיוב משוער</th>
                        <th className="px-4 py-3 text-left">פעולות</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-sm">
                      {state.activeCars.map((car) => {
                        const calc = calculateParkingCost(car.entry_time, nowTick.toISOString(), state.settings);
                        return (
                          <tr key={car.id} className="hover:bg-stone-50/80">
                            <td dir="ltr" className="tabular-nums px-4 py-3.5 text-right font-extrabold text-stone-900">{car.plate}</td>
                            <td className="tabular-nums px-4 py-3.5 text-xs font-semibold text-stone-600">{formatDateTimeFull(car.entry_time)}</td>
                            <td className="tabular-nums px-4 py-3.5 text-xs font-bold text-stone-800">{formatDurationMinutes(calc.totalMinutes)}</td>
                            <td className="tabular-nums px-4 py-3.5 font-extrabold text-emerald-900">{formatCurrency(calc.amount)}</td>
                            <td className="px-4 py-3 text-left">
                              <div className="inline-flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => executeVehicleExit(car.id)}
                                  className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-700"
                                >
                                  יציאה
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBreakdownCarId(car.id)}
                                  className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-700 transition hover:bg-stone-100"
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
          </section>
        )}

        {!isManager && activeTab === "workerPricing" && (
          <section className="space-y-6">
            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="border-b border-stone-200 pb-4">
                <span className="text-[11px] font-bold tracking-wider text-emerald-800">תצוגה בלבד</span>
                <h2 className="text-xl font-extrabold text-stone-900">מחירון חניון</h2>
                <p className="mt-1 text-xs text-stone-500">
                  זמן חינם בתחילת חנייה: <strong>{state.settings.free_minutes} דקות</strong>. בכל בלוק (יום או לילה): 60 דקות ראשונות לפי תעריף פתיחה, דקות נוספות לפי תעריף דקה, ועד תקרת המקסימום.
                </p>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                    <span className="tabular-nums rounded-full bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-950">
                      {state.settings.day_start} – {state.settings.day_end}
                    </span>
                  </div>
                  <dl className="mt-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between border-b border-amber-200/50 pb-2">
                      <dt className="font-bold text-stone-600">מחיר לדקה ב-60 דקות הראשונות</dt>
                      <dd className="tabular-nums font-extrabold text-stone-900">{formatCurrency(state.settings.day_first_hour_minute_rate)}</dd>
                    </div>
                    <div className="flex items-center justify-between border-b border-amber-200/50 pb-2">
                      <dt className="font-bold text-stone-600">מחיר לדקה מעבר ל-60 דקות</dt>
                      <dd className="tabular-nums font-extrabold text-stone-900">{formatCurrency(state.settings.day_additional_minute_rate)}</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="font-bold text-stone-600">תקרת מחיר לבלוק יום</dt>
                      <dd className="tabular-nums font-extrabold text-emerald-900">
                        {Number(state.settings.day_max_block_charge) > 0 ? formatCurrency(state.settings.day_max_block_charge) : "ללא תקרה"}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                    <span className="tabular-nums rounded-full bg-indigo-100 px-3 py-0.5 text-xs font-bold text-indigo-950">
                      {state.settings.day_end} – {state.settings.day_start}
                    </span>
                  </div>
                  <dl className="mt-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between border-b border-indigo-200/50 pb-2">
                      <dt className="font-bold text-stone-600">מחיר לדקה ב-60 דקות הראשונות</dt>
                      <dd className="tabular-nums font-extrabold text-stone-900">{formatCurrency(state.settings.night_first_hour_minute_rate)}</dd>
                    </div>
                    <div className="flex items-center justify-between border-b border-indigo-200/50 pb-2">
                      <dt className="font-bold text-stone-600">מחיר לדקה מעבר ל-60 דקות</dt>
                      <dd className="tabular-nums font-extrabold text-stone-900">{formatCurrency(state.settings.night_additional_minute_rate)}</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="font-bold text-stone-600">תקרת מחיר לבלוק לילה</dt>
                      <dd className="tabular-nums font-extrabold text-emerald-900">
                        {Number(state.settings.night_max_block_charge) > 0 ? formatCurrency(state.settings.night_max_block_charge) : "ללא תקרה"}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          </section>
        )}

        {!isManager && activeTab === "hoursReport" && (
          <section className="space-y-6">
            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div>
                <h2 className="text-xl font-extrabold text-stone-900">דוח שעות</h2>
                <p className="mt-1 text-xs text-stone-500">
                  הזן שם עובד ולחץ על הכפתור לרישום כניסה או יציאה ממשמרת (אפשרות לחפיפת עובדים).
                </p>
              </div>

              <form onSubmit={handleShiftToggle} className="mt-5 space-y-3">
                <div>
                  <label htmlFor="shiftWorkerNameInput" className="block text-xs font-bold text-stone-700">שם</label>
                  <input
                    id="shiftWorkerNameInput"
                    type="text"
                    value={shiftWorkerName}
                    onChange={(e) => {
                      setShiftWorkerName(e.target.value);
                      if (shiftError) setShiftError("");
                    }}
                    placeholder="הזן שם עובד"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50/80 px-4 py-3 text-sm font-bold text-stone-900 outline-none transition focus:border-emerald-700 focus:bg-white focus:ring-4 focus:ring-emerald-700/10"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-800 px-5 py-3.5 text-sm font-extrabold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99]"
                >
                  כניסה/יציאה ממשמרת
                </button>
              </form>
              <p className="mt-2 min-h-[20px] text-xs font-bold text-red-600">{shiftError}</p>

              <div className="mt-4 border-t border-stone-200 pt-4">
                <h3 className="text-xs font-extrabold text-stone-700">עובדים במשמרת כעת</h3>
                {openShifts.length === 0 ? (
                  <p className="mt-2 text-xs text-stone-500">אין כרגע עובדים במשמרת פתוחה.</p>
                ) : (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {openShifts.map((sh) => (
                      <span
                        key={sh.id}
                        className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-extrabold text-emerald-950"
                      >
                        <span className="h-2 w-2 rounded-full bg-emerald-600" />
                        <span>{sh.worker_name}</span>
                        <span className="tabular-nums text-[11px] font-bold text-emerald-800">
                          (כניסה: {formatTimeShort(sh.start_time)})
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {isManager && activeTab === "pricing" && (
          <section className="space-y-6">
            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-emerald-800">הגדרות מנהל</span>
                  <h2 className="text-xl font-extrabold text-stone-900">מנוע תמחור יום/לילה והגדרות חניון</h2>
                  <p className="mt-1 text-xs text-stone-500">
                    בכל בלוק (יום או לילה): 60 דקות ראשונות לפי תעריף פתיחה, דקות נוספות לפי תעריף דקה, ומוגבל בתקרת הבלוק.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={seedSampleActiveCars}
                    className="rounded-xl border border-emerald-700/30 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
                  >
                    טען רכבי דוגמה
                  </button>
                  <button
                    type="button"
                    onClick={resetAllStoredState}
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
                  >
                    אפס נתונים מקומיים
                  </button>
                </div>
              </div>

              <form onSubmit={handleSettingsSave} className="mt-6 space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="cfgTotalSpots" className="block text-xs font-bold text-stone-700">סה"כ מקומות חנייה</label>
                    <input
                      id="cfgTotalSpots"
                      type="number"
                      min="1"
                      required
                      value={settingsForm.total_spots}
                      onChange={(e) => setSettingsForm((p) => ({ ...p, total_spots: e.target.value }))}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-bold outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgFreeMinutes" className="block text-xs font-bold text-stone-700">דקות חינם כלליות (freeMinutes)</label>
                    <input
                      id="cfgFreeMinutes"
                      type="number"
                      min="0"
                      required
                      value={settingsForm.freeMinutes}
                      onChange={(e) => setSettingsForm((p) => ({ ...p, freeMinutes: e.target.value, free_minutes: e.target.value }))}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-bold outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgSecretPlate" className="block text-xs font-bold text-stone-700">מספר רכב סודי למנהל</label>
                    <input
                      id="cfgSecretPlate"
                      type="text"
                      dir="ltr"
                      required
                      value={settingsForm.secret_plate}
                      onChange={(e) => setSettingsForm((p) => ({ ...p, secret_plate: e.target.value }))}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-bold outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfgManagerPin" className="block text-xs font-bold text-stone-700">קוד PIN למנהל</label>
                    <input
                      id="cfgManagerPin"
                      type="text"
                      dir="ltr"
                      required
                      value={settingsForm.manager_pin}
                      onChange={(e) => setSettingsForm((p) => ({ ...p, manager_pin: e.target.value }))}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-bold outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <span className="block text-xs font-extrabold text-stone-800">
                    חישוב זמן כניסה ביציאה כאשר הרכב אינו מופיע בחניון
                  </span>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    בחר אפשרות אחת לקביעת נקודת ההתחלה לחישוב זמן השהייה והחיוב לרכב יוצא ללא כניסה רשומה.
                  </p>

                  <div role="radiogroup" aria-label="חישוב זמן כניסה לרכב ללא כניסה רשומה" className="mt-3 space-y-2.5">
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-extrabold text-stone-900">
                      <input
                        type="radio"
                        name="unregisteredExitStartMode"
                        value="last_shift_start"
                        checked={(settingsForm.unregistered_exit_start_mode || "last_shift_start") === "last_shift_start"}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, unregistered_exit_start_mode: e.target.value }))}
                        className="h-4 w-4 accent-emerald-800"
                      />
                      <span>תחילת משמרת של עובד אחרון</span>
                    </label>

                    <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-extrabold text-stone-900">
                      <input
                        type="radio"
                        name="unregisteredExitStartMode"
                        value="midnight_today"
                        checked={settingsForm.unregistered_exit_start_mode === "midnight_today"}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, unregistered_exit_start_mode: e.target.value }))}
                        className="h-4 w-4 accent-emerald-800"
                      />
                      <span>חצות</span>
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5">
                      <label className="flex cursor-pointer items-center gap-2.5 text-xs font-extrabold text-stone-900">
                        <input
                          type="radio"
                          name="unregisteredExitStartMode"
                          value="custom_time"
                          checked={settingsForm.unregistered_exit_start_mode === "custom_time"}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, unregistered_exit_start_mode: e.target.value }))}
                          className="h-4 w-4 accent-emerald-800"
                        />
                        <span>בחירת שעה</span>
                      </label>

                      <input
                        id="cfgUnregisteredExitCustomTime"
                        type="time"
                        disabled={settingsForm.unregistered_exit_start_mode !== "custom_time"}
                        value={settingsForm.unregistered_exit_custom_time || "07:00"}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, unregistered_exit_custom_time: e.target.value }))}
                        className="tabular-nums rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-extrabold text-stone-900 outline-none focus:border-emerald-700 focus:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 sm:p-5">
                    <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="cfgDayStart" className="block text-[11px] font-bold text-stone-600">שעת התחלה (HH:MM)</label>
                        <input
                          id="cfgDayStart"
                          type="time"
                          required
                          value={settingsForm.dayStart}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, dayStart: e.target.value, day_start: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label htmlFor="cfgDayEnd" className="block text-[11px] font-bold text-stone-600">שעת סיום (HH:MM)</label>
                        <input
                          id="cfgDayEnd"
                          type="time"
                          required
                          value={settingsForm.dayEnd}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, dayEnd: e.target.value, day_end: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label htmlFor="cfgDayFirstHourMinuteRate" className="block text-[11px] font-bold text-stone-600">מחיר לדקה ב-60 דקות הראשונות (₪)</label>
                        <input
                          id="cfgDayFirstHourMinuteRate"
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={settingsForm.dayFirstHourMinuteRate}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, dayFirstHourMinuteRate: e.target.value, day_first_hour_minute_rate: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label htmlFor="cfgDayNextMinuteRate" className="block text-[11px] font-bold text-stone-600">מחיר לדקה מעבר ל-60 דק׳ (₪)</label>
                        <input
                          id="cfgDayNextMinuteRate"
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={settingsForm.dayExtraMinuteRate}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, dayExtraMinuteRate: e.target.value, day_additional_minute_rate: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="cfgDayCap" className="block text-[11px] font-bold text-stone-600">מחיר מקסימלי לתעריף יום (₪, 0 = ללא תקרה)</label>
                        <input
                          id="cfgDayCap"
                          type="number"
                          min="0"
                          step="0.5"
                          required
                          value={settingsForm.dayMaxCap}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, dayMaxCap: e.target.value, day_max_block_charge: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                      <span className="tabular-nums rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-950">
                        {settingsForm.dayEnd} – {settingsForm.dayStart}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold text-indigo-900/80">
                      זמן הלילה נקבע אוטומטית בין שעת סיום תעריף היום לשעת תחילת תעריף היום.
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="cfgNightFirstHourMinuteRate" className="block text-[11px] font-bold text-stone-600">עלות דקה ב-60 דק׳ הראשונות (₪)</label>
                        <input
                          id="cfgNightFirstHourMinuteRate"
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={settingsForm.nightFirstHourMinuteRate}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, nightFirstHourMinuteRate: e.target.value, night_first_hour_minute_rate: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div>
                        <label htmlFor="cfgNightNextMinuteRate" className="block text-[11px] font-bold text-stone-600">עלות דקה מעבר ל-60 דק׳ הראשונות (₪)</label>
                        <input
                          id="cfgNightNextMinuteRate"
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={settingsForm.nightExtraMinuteRate}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, nightExtraMinuteRate: e.target.value, night_additional_minute_rate: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="cfgNightCap" className="block text-[11px] font-bold text-stone-600">מחיר מקסימלי לתעריף לילה (₪, 0 = ללא תקרה)</label>
                        <input
                          id="cfgNightCap"
                          type="number"
                          min="0"
                          step="0.5"
                          required
                          value={settingsForm.nightMaxCap}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, nightMaxCap: e.target.value, night_max_block_charge: e.target.value }))}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-emerald-700"
                  >
                    שמור הגדרות ומחירון
                  </button>
                </div>
              </form>
            </div>

            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-emerald-800">בדיקת תרחישים</span>
                  <h2 className="text-xl font-extrabold text-stone-900">סימולטור חישוב תעריף יום/לילה</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applySimulatorPreset("short_free")}
                    className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100"
                  >
                    חנייה קצרה חינם
                  </button>
                  <button
                    type="button"
                    onClick={() => applySimulatorPreset("day")}
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-950 hover:bg-amber-100"
                  >
                    חניית יום
                  </button>
                  <button
                    type="button"
                    onClick={() => applySimulatorPreset("overnight")}
                    className="rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-extrabold text-indigo-950 hover:bg-indigo-100"
                  >
                    חניית לילה
                  </button>
                  <button
                    type="button"
                    onClick={() => applySimulatorPreset("multiday")}
                    className="rounded-xl border border-stone-300 bg-stone-100 px-3 py-2 text-xs font-extrabold text-stone-800 hover:bg-stone-200"
                  >
                    חנייה רב-יומית
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="simEntryInput" className="block text-xs font-bold text-stone-700">כניסה</label>
                  <input
                    id="simEntryInput"
                    type="datetime-local"
                    dir="ltr"
                    value={simEntryVal}
                    onChange={(e) => setSimEntryVal(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="simExitInput" className="block text-xs font-bold text-stone-700">יציאה</label>
                  <input
                    id="simExitInput"
                    type="datetime-local"
                    dir="ltr"
                    value={simExitVal}
                    onChange={(e) => setSimExitVal(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                {simulationResult.error ? (
                  <p className="text-xs font-bold text-red-600">{simulationResult.error}</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-stone-600">
                        משך שהייה כולל: {formatDurationMinutes(simulationResult.data.totalMinutes)}
                      </span>
                      <span className="tabular-nums text-lg font-extrabold text-emerald-900">
                        סה"כ לתשלום: {formatCurrency(simulationResult.data.amount)}
                      </span>
                    </div>
                    {simulationResult.data.isFreeShortStay ? (
                      <p className="mt-2 text-xs font-bold text-emerald-900">{simulationResult.data.note}</p>
                    ) : (
                      <div className="mt-3 space-y-1.5">
                        {simulationResult.data.blocks.map((b) => (
                          <div
                            key={b.blockIndex}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs"
                          >
                            <span className="font-bold text-stone-800">
                              {b.periodLabel} #{b.blockIndex} ({b.fromLabel} ← {b.toLabel}) · {b.minutes} דק׳ ({b.first60Minutes} דק׳ ×{" "}
                              {formatCurrency(b.firstHourMinuteRate)} + {b.extraMinutes} דק׳ × {formatCurrency(b.extraRatePerMinute)})
                              {b.cap > 0 ? ` · מקס ${formatCurrency(b.cap)}` : ""}
                            </span>
                            <span className="tabular-nums font-extrabold text-emerald-900">{formatCurrency(b.charge)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isManager && activeTab === "history" && (
          <section className="space-y-6">
            <div className="rounded-3xl border border-amber-300/80 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-amber-800">ניקוי בוקר / איפוס חניון</span>
                  <h2 className="text-xl font-extrabold text-stone-900">ניקוי חניון ותיעוד חריגים</h2>
                  <p className="mt-1 text-xs text-stone-500">
                    סוגר את כל הרכבים החונים כעת עם חיוב 0 ₪ ומתעד כל רכב כחריג עם ההפסד הכספי המשוער בעת הניקוי.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCleanupModalOpen(true)}
                  className="rounded-xl bg-amber-700 px-5 py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-amber-800 active:scale-[0.99]"
                >
                  ניקוי חניון
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <span className="block text-[11px] font-extrabold text-amber-900">סיכום חריגים יומי ({reportPayload.dateKey})</span>
                  <p className="tabular-nums mt-1 text-xs font-extrabold text-stone-900">{reportPayload.dailyExc.line}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                  <span className="block text-[11px] font-extrabold text-stone-700">סיכום חריגים חודשי ({reportPayload.monthKey})</span>
                  <p className="tabular-nums mt-1 text-xs font-extrabold text-stone-900">{reportPayload.monthlyExc.line}</p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-stone-900">יומן יציאות וחריגים</h2>
                  <p className="text-xs text-stone-500">
                    סה"כ רשומות: {state.history.length} · חריגים: {state.exceptions.length} · מוצגות: {filteredHistoryRows.length}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 p-1">
                  <button
                    type="button"
                    onClick={() => setHistoryFilter("all")}
                    className={
                      historyFilter === "all"
                        ? "rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-extrabold text-white"
                        : "rounded-lg px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-200/70"
                    }
                  >
                    הכל
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter("completed")}
                    className={
                      historyFilter === "completed"
                        ? "rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-extrabold text-white"
                        : "rounded-lg px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-200/70"
                    }
                  >
                    יציאות רגילות
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter("exceptions")}
                    className={
                      historyFilter === "exceptions"
                        ? "rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-extrabold text-white"
                        : "rounded-lg px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-200/70"
                    }
                  >
                    חריגים
                  </button>
                </div>
              </div>

              {filteredHistoryRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 py-10 text-center text-sm font-semibold text-stone-500">
                  אין רשומות להצגה בסינון זה.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-right">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-extrabold text-stone-500">
                        <th className="px-4 py-3">מספר רכב</th>
                        <th className="px-4 py-3">כניסה</th>
                        <th className="px-4 py-3">יציאה / ניקוי</th>
                        <th className="px-4 py-3">סוג / הערה</th>
                        <th className="px-4 py-3">תשלום</th>
                        <th className="px-4 py-3">הפסד משוער</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-sm">
                      {filteredHistoryRows.map((row) => {
                        const isExc = Boolean(row.cleanup);
                        return (
                          <tr key={row.id} className="hover:bg-stone-50/80">
                            <td dir="ltr" className="tabular-nums px-4 py-3.5 text-right font-extrabold text-stone-900">{row.plate}</td>
                            <td className="tabular-nums px-4 py-3.5 text-xs font-semibold text-stone-600">{formatDateTimeFull(row.entry_time)}</td>
                            <td className="tabular-nums px-4 py-3.5 text-xs font-semibold text-stone-600">
                              {formatDateTimeFull(row.cleaned_at || row.exit_time)}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-col gap-1">
                                {isExc ? (
                                  <span className="inline-block w-fit rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                                    חריג · ניקוי חניון
                                  </span>
                                ) : (
                                  <span className="inline-block w-fit rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-900">
                                    יציאה רגילה
                                  </span>
                                )}
                                {row.reason && <span className="text-[11px] text-stone-500">{row.reason}</span>}
                              </div>
                            </td>
                            <td className={`tabular-nums px-4 py-3.5 font-extrabold ${isExc ? "text-stone-700" : "text-emerald-900"}`}>
                              {formatCurrency(row.amount)}
                            </td>
                            <td className={`tabular-nums px-4 py-3.5 font-extrabold ${isExc ? "text-amber-800" : "text-stone-400"}`}>
                              {isExc ? formatCurrency(row.estimated_loss) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {isManager && activeTab === "reportSync" && (
          <section className="space-y-6">
            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-emerald-800">דוחות והחלטות משמרות</span>
                  <h2 className="text-xl font-extrabold text-stone-900">דוח שעות, חריגים והפקת דוח</h2>
                  <p className="mt-1 text-xs text-stone-500">
                    בחר יום וחודש לבחינת שעות העובדים, החריגים והפסד משוער, או הפק דוח מלא להעתקה, מייל או ייצוא.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyTextToClipboard(reportPayload.text)}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    העתק דוח
                  </button>
                  <button
                    type="button"
                    onClick={exportHistoryCsv}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    ייצוא CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportStateJson}
                    className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    ייצוא JSON
                  </button>
                  <a
                    href={mailtoHref}
                    className="inline-flex items-center rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    שליחה במייל
                  </a>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="reportDatePicker" className="block text-xs font-bold text-stone-700">יום לסיכום יומי</label>
                  <input
                    id="reportDatePicker"
                    type="date"
                    dir="ltr"
                    value={reportPayload.dateKey}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        selectedReportDate: e.target.value || getLocalDateKey(new Date()),
                      }))
                    }
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="reportMonthPicker" className="block text-xs font-bold text-stone-700">חודש לסיכום חודשי</label>
                  <input
                    id="reportMonthPicker"
                    type="month"
                    dir="ltr"
                    value={reportPayload.monthKey}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        selectedReportMonth: e.target.value || getLocalMonthKey(new Date()),
                      }))
                    }
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="cfgReportEmail" className="block text-xs font-bold text-stone-700">כתובת מייל יעד לדוח</label>
                  <input
                    id="cfgReportEmail"
                    type="email"
                    dir="ltr"
                    value={settingsForm.report_email}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, report_email: e.target.value }))}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <span className="block text-[11px] font-extrabold text-amber-900">חריגים יומי ({reportPayload.dateKey})</span>
                  <p className="tabular-nums mt-1.5 text-xs font-extrabold text-stone-900">{reportPayload.dailyExc.line}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                  <span className="block text-[11px] font-extrabold text-stone-700">חריגים חודשי ({reportPayload.monthKey})</span>
                  <p className="tabular-nums mt-1.5 text-xs font-extrabold text-stone-900">{reportPayload.monthlyExc.line}</p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
                  <h3 className="text-xs font-extrabold text-stone-900">דוח שעות עובדים יומי ({reportPayload.dateKey})</h3>
                  {reportPayload.dailyShifts.length === 0 ? (
                    <p className="mt-2 text-xs text-stone-500">אין משמרות ליום זה.</p>
                  ) : (
                    <div className="mt-2.5 space-y-2 text-xs">
                      {reportPayload.dailyShifts.map((ds) => (
                        <div
                          key={ds.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5"
                        >
                          <div>
                            <span className="font-extrabold text-stone-900">{ds.worker_name}</span>
                            {ds.isOpen && (
                              <span className="mr-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-900">
                                משמרת פתוחה
                              </span>
                            )}
                            <p className="tabular-nums mt-0.5 text-[11px] text-stone-500">
                              כניסה: {ds.startLabel} · יציאה: {ds.endLabel}
                            </p>
                          </div>
                          <span className="tabular-nums font-extrabold text-emerald-900">{formatDurationMinutes(ds.minutes)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
                  <h3 className="text-xs font-extrabold text-stone-900">סיכום שעות עובדים חודשי ({reportPayload.monthKey})</h3>
                  {reportPayload.monthlyWorkers.length === 0 ? (
                    <p className="mt-2 text-xs text-stone-500">אין שעות עובדים לחודש זה.</p>
                  ) : (
                    <div className="mt-2.5 space-y-2 text-xs">
                      {reportPayload.monthlyWorkers.map((mw) => (
                        <div
                          key={mw.workerName}
                          className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5"
                        >
                          <div>
                            <span className="font-extrabold text-stone-900">{mw.workerName}</span>
                            <p className="mt-0.5 text-[11px] text-stone-500">
                              {mw.shiftsCount} משמרות{mw.openCount > 0 ? ` · ${mw.openCount} פתוחה` : ""}
                            </p>
                          </div>
                          <span className="tabular-nums font-extrabold text-emerald-900">{formatDurationMinutes(mw.totalMinutes)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <label htmlFor="reportTextBox" className="block text-xs font-bold text-stone-600">נוסח הדוח המלא</label>
                <textarea
                  id="reportTextBox"
                  rows="10"
                  readOnly
                  value={reportPayload.text}
                  className="mt-1.5 w-full rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs leading-relaxed text-stone-800 outline-none"
                />
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold tracking-wider text-emerald-800">סנכרון ענן</span>
                  <h2 className="text-xl font-extrabold text-stone-900">סנכרון Google Sheets (GET & POST syncState)</h2>
                  <p className="mt-1 text-xs text-stone-500">
                    חבר כתובת Google Apps Script Web App ושמור מצב מלא מול הגיליון עם גיבוי מקומי אוטומטי.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => testSheetsConnectionGet({ fromSave: false })}
                    className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-extrabold text-stone-800 hover:bg-stone-100"
                  >
                    בדוק חיבור (GET)
                  </button>
                  <button
                    type="button"
                    onClick={() => syncStatePost(false)}
                    className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    סנכרן כעת (POST syncState)
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-6">
                  <label htmlFor="cfgSheetsUrl" className="block text-xs font-bold text-stone-700">
                    כתובת Google Apps Script Web App URL
                  </label>
                  <input
                    id="cfgSheetsUrl"
                    type="url"
                    dir="ltr"
                    value={settingsForm.sheets_url}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, sheets_url: e.target.value }))}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs font-bold outline-none focus:border-emerald-700 focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="cfgSheetsPassword" className="block text-xs font-bold text-stone-700">סיסמת גישה ל-Google Sheets</label>
                  <input
                    id="cfgSheetsPassword"
                    type="password"
                    dir="ltr"
                    autoComplete="off"
                    value={settingsForm.sheets_password}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, sheets_password: e.target.value }))}
                    placeholder="הזן סיסמת סקריפט"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs font-bold outline-none focus:border-emerald-700 focus:bg-white"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:col-span-3 sm:justify-end">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs font-bold text-stone-800">
                    <input
                      type="checkbox"
                      checked={Boolean(settingsForm.auto_sync)}
                      onChange={(e) => setSettingsForm((p) => ({ ...p, auto_sync: e.target.checked }))}
                      className="h-4 w-4 rounded accent-emerald-800"
                    />
                    <span>סנכרון אוטומטי</span>
                  </label>
                  <button
                    type="button"
                    onClick={saveSheetsConnectionConfig}
                    className="rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    שמור חיבור
                  </button>
                </div>
              </div>

              <pre className="tabular-nums mt-4 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-stone-200 bg-stone-950 p-4 text-xs leading-relaxed text-emerald-300">
                {sheetsLogs.join("\n")}
              </pre>
            </div>
          </section>
        )}

        {/* חלונית פירוט חישוב חיוב */}
        {breakdownCar && breakdownCalc && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-stone-200 pb-3">
                <div>
                  <h2 className="text-lg font-extrabold text-stone-900">פירוט חישוב חיוב</h2>
                  <p className="text-xs text-stone-500">
                    רכב {breakdownCar.plate} · כניסה: {formatDateTimeFull(breakdownCar.entry_time)} · משך: {formatDurationMinutes(breakdownCalc.totalMinutes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBreakdownCarId(null)}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  ✕
                </button>
              </div>

              <div className="mt-4 max-h-72 space-y-2 overflow-y-auto text-xs">
                {breakdownCalc.isFreeShortStay ? (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 font-bold text-emerald-900">
                    {breakdownCalc.note}.
                  </div>
                ) : (
                  breakdownCalc.blocks.map((blk) => (
                    <div key={blk.blockIndex} className="flex items-center justify-between rounded-2xl border border-stone-200/80 bg-stone-50/75 px-4 py-3">
                      <div>
                        <span className="font-extrabold text-stone-900">{blk.periodLabel} #{blk.blockIndex}</span>
                        <p className="mt-0.5 text-[11px] text-stone-500">
                          {blk.fromLabel} ← {blk.toLabel} · {blk.minutes} דק׳ ({blk.first60Minutes} דק׳ × {formatCurrency(blk.firstHourMinuteRate)} + {blk.extraMinutes} דק׳ × {formatCurrency(blk.extraRatePerMinute)})
                          {blk.cap > 0 ? ` · מקס ${formatCurrency(blk.cap)}${blk.capped ? " (מוגבל במקסימום)" : ""}` : ""}
                        </p>
                      </div>
                      <div className="text-left">
                        <span className="tabular-nums text-sm font-extrabold text-emerald-900">{formatCurrency(blk.charge)}</span>
                        <p className="tabular-nums text-[10px] font-bold text-stone-400">מצטבר: {formatCurrency(blk.cumulativeAmount)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-4 flex items-center justify-between rounded-2xl bg-emerald-900 px-5 py-3.5 text-white">
                <span className="text-xs font-bold text-emerald-100">סה"כ חיוב משוער כעת</span>
                <span className="tabular-nums text-2xl font-extrabold">{formatCurrency(breakdownCalc.amount)}</span>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setBreakdownCarId(null)}
                  className="rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-stone-800"
                >
                  סגור
                </button>
              </div>
            </div>
          </div>
        )}

        {/* חלונית אימות קוד PIN למנהל */}
        {pinModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-labelledby="pinModalTitle">
            <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="rounded-xl bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-900">אימות מנהל</span>
                <button
                  type="button"
                  aria-label="סגור חלון"
                  onClick={() => {
                    setPinModalOpen(false);
                    setPinErrorMsg("");
                  }}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  ✕
                </button>
              </div>
              <h2 id="pinModalTitle" className="mt-3 text-lg font-extrabold text-stone-900">הזן קוד PIN למנהל</h2>
              <p className="mt-1 text-xs text-stone-500">זוהה מספר רכב ניהולי. הזן קוד PIN כדי להיכנס לאזור המנהל.</p>

              <form onSubmit={handlePinSubmit} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="pinModalInput" className="block text-xs font-bold text-stone-700">קוד PIN</label>
                  <input
                    id="pinModalInput"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value);
                      if (pinErrorMsg) setPinErrorMsg("");
                    }}
                    placeholder="••••"
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-center text-xl font-extrabold tracking-[0.35em] text-stone-900 outline-none focus:border-emerald-700 focus:bg-white"
                  />
                </div>
                <p className="min-h-[18px] text-xs font-bold text-red-600">{pinErrorMsg}</p>
                <div className="flex items-center gap-2 pt-1">
                  <button type="submit" className="flex-1 rounded-xl bg-emerald-800 px-4 py-3 text-sm font-extrabold text-white transition hover:bg-emerald-700">
                    אשר כניסה
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPinModalOpen(false);
                      setPinErrorMsg("");
                    }}
                    className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-bold text-stone-700 transition hover:bg-stone-100"
                  >
                    ביטול
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* חלונית אישור ניקוי חניון */}
        {cleanupModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
              <span className="rounded-xl bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">ניקוי חניון</span>
              <h2 className="mt-3 text-lg font-extrabold text-stone-900">לבצע ניקוי חניון ואיפוס לחיוב 0 ₪?</h2>
              <p className="mt-2 text-xs leading-relaxed text-stone-600">
                {state.activeCars.length === 0
                  ? "אין רכבים חונים כעת בחניון. אישור יבצע ניקוי של 0 רכבים."
                  : `ייסגרו ${state.activeCars.length} רכבים חונים עם חיוב 0 ₪ ויישמרו כחריגים. הפסד כספי מוערך כעת: ${formatCurrency(
                      state.activeCars.reduce(
                        (acc, car) => acc + calculateParkingCost(car.entry_time, nowTick.toISOString(), state.settings).amount,
                        0
                      )
                    )}.`}
              </p>

              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={performMorningCleanup}
                  className="flex-1 rounded-xl bg-amber-700 px-4 py-3 text-xs font-extrabold text-white transition hover:bg-amber-800"
                >
                  אשר ניקוי חניון
                </button>
                <button
                  type="button"
                  onClick={() => setCleanupModalOpen(false)}
                  className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-xs font-bold text-stone-700 hover:bg-stone-100"
                >
                  ביטול
                </button>
              </div>
            </div>
          </div>
        )}

        {/* חיווי הודעות צף */}
        {toast.visible && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-stone-900 px-5 py-3 text-xs font-bold text-white shadow-xl sm:text-sm"
          >
            <span className={`h-2.5 w-2.5 rounded-full ${toast.isError ? "bg-red-400" : "bg-emerald-400"}`} />
            <span>{toast.message}</span>
          </div>
        )}
      </main>
    </div>
  );
}
