import React, { useState, useEffect, useMemo } from "react";

// ============================================================================
// מפתחות אחסון מקומי והגדרות ברירת מחדל
// ============================================================================
const STORAGE_KEY = "parking_smart_app_v4_multilot";
const LOCAL_SHIFT_KEY = "parking_smart_local_worker_shift_v2";

const PAYMENT_LABELS = {
  credit: "כרטיס אשראי",
  bit: "ביט",
  cash: "מזומן",
};

function createDefaultPricing() {
  return {
    freeMinutes: 15,
    dayStart: "07:00",
    dayEnd: "19:00",
    dayFirstRate: 0.35,
    dayNextRate: 0.2,
    dayCap: 60,
    nightFirstRate: 0.25,
    nightNextRate: 0.15,
    nightCap: 40,
  };
}

function createDefaultLotSettings(overrides = {}) {
  return {
    totalSpots: 80,
    secretPlate: "99999999",
    managerPin: "1234",
    unregExitMode: "last_shift_start", // "last_shift_start" | "midnight_today" | "custom_time"
    unregCustomTime: "07:00",
    enabledPayments: ["credit"],
    defaultPayment: "credit",
    activePricing: createDefaultPricing(),
    pendingPricing: null,
    autoSync: true,
    reportEmail: "manager@parking.co.il",
    reportSubject: "דוח ניהול חניון חכם",
    ...overrides,
  };
}

function createLotObject(id, name, sheetsUrl = "", sheetsPassword = "", settingsOverrides = {}) {
  return {
    id,
    name,
    sheetsUrl,
    sheetsPassword,
    settings: createDefaultLotSettings({
      reportSubject: `דוח ${name}`,
      ...settingsOverrides,
    }),
    workers: ["עובד משמרת"],
    activeCars: [],
    history: [],
    shifts: [],
  };
}

// ============================================================================
// פונקציות עזר לתאריך, שעה בפורמט 24 שעות, ומחירים
// ============================================================================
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

function formatTime24(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDateIL(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatDateTimeIL(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return `${formatDateIL(d)} ${formatTime24(d)}`;
}

function isoYMDToIL(ymd) {
  const parts = String(ymd || "").split("-");
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatCurrency(val) {
  const rounded = Math.round((Number(val) || 0) * 100) / 100;
  const formatted = rounded.toLocaleString("he-IL", {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ₪`;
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

function copyTextFallback(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

// ============================================================================
// מנוע תמחור יום / לילה מצטבר (בלוקים נפרדים עם תקרה לכל בלוק)
// ============================================================================
function parseMinutesOfDay(hhmm, fallbackMinutes) {
  const parts = String(hhmm || "").split(":");
  if (parts.length !== 2) return fallbackMinutes;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return fallbackMinutes;
  return h * 60 + m;
}

function isDaytimeAtMinute(dateObj, pricing) {
  const minOfDay = dateObj.getHours() * 60 + dateObj.getMinutes();
  const dayStart = parseMinutesOfDay(pricing.dayStart, 7 * 60);
  const dayEnd = parseMinutesOfDay(pricing.dayEnd, 19 * 60);
  if (dayStart === dayEnd) return true;
  if (dayStart < dayEnd) return minOfDay >= dayStart && minOfDay < dayEnd;
  return minOfDay >= dayStart || minOfDay < dayEnd;
}

function scoreBlock(minutesInBlock, period, pricing) {
  const firstRate = period === "day" ? Number(pricing.dayFirstRate) || 0 : Number(pricing.nightFirstRate) || 0;
  const nextRate = period === "day" ? Number(pricing.dayNextRate) || 0 : Number(pricing.nightNextRate) || 0;
  const cap = period === "day" ? Number(pricing.dayCap) || 0 : Number(pricing.nightCap) || 0;

  if (minutesInBlock <= 0) {
    return { charge: 0, first60Minutes: 0, extraMinutes: 0, capped: false };
  }
  const first60Minutes = Math.min(60, minutesInBlock);
  const extraMinutes = Math.max(0, minutesInBlock - 60);
  const rawCharge = first60Minutes * firstRate + extraMinutes * nextRate;
  const capped = cap > 0 && rawCharge > cap;
  const finalVal = cap > 0 ? Math.min(rawCharge, cap) : rawCharge;
  return {
    charge: Math.round(finalVal * 100) / 100,
    first60Minutes,
    extraMinutes,
    capped,
  };
}

function calculateParkingCost(entryIso, exitIso, pricingOverride) {
  const pricing = { ...createDefaultPricing(), ...(pricingOverride || {}) };
  const start = new Date(entryIso);
  const end = new Date(exitIso);
  const freeMins = Math.max(0, Number(pricing.freeMinutes) || 0);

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
    const period = isDaytimeAtMinute(tick, pricing) ? "day" : "night";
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
    const scored = scoreBlock(blk.minutes, blk.period, pricing);
    cumulativeAmount = Math.round((cumulativeAmount + scored.charge) * 100) / 100;
    return {
      blockIndex: idx + 1,
      period: blk.period,
      periodLabel: blk.periodLabel,
      fromLabel: formatDateTimeIL(blk.startDate),
      toLabel: formatDateTimeIL(blk.endDate),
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
function mergeCloudIntoLot(localLot, cloudState) {
  if (!cloudState || typeof cloudState !== "object") return localLot;

  const mergedHistoryMap = new Map();
  [...(cloudState.history || []), ...(localLot.history || [])].forEach((item) => {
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
  [...(cloudState.activeCars || []), ...(localLot.activeCars || [])].forEach((car) => {
    if (!car || !car.plate) return;
    const normPlate = normalizePlate(car.plate);
    if (!exitedOrCleanedPlates.has(normPlate) && !activeMap.has(normPlate)) {
      activeMap.set(normPlate, car);
    }
  });

  const shiftsMap = new Map();
  [...(cloudState.shifts || []), ...(localLot.shifts || [])].forEach((s) => {
    if (!s || !s.id) return;
    const existing = shiftsMap.get(s.id);
    if (!existing || (!existing.end_time && s.end_time)) {
      shiftsMap.set(s.id, s);
    }
  });

  const mergedSettings = createDefaultLotSettings({
    ...(localLot.settings || {}),
    ...(cloudState.settings || {}),
  });

  return {
    ...localLot,
    settings: mergedSettings,
    workers: Array.isArray(cloudState.workers) && cloudState.workers.length ? cloudState.workers : localLot.workers,
    activeCars: Array.from(activeMap.values()),
    history: mergedHistory,
    shifts: Array.from(shiftsMap.values()).sort(
      (a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime()
    ),
  };
}

// קריאת קישור התקנה מהיר לעובדים (?cfg=...)
function parseMagicLinkConfig() {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawCfg = params.get("cfg");
    if (!rawCfg) return null;
    const decoded = JSON.parse(decodeURIComponent(escape(atob(rawCfg))));
    if (decoded && decoded.url) {
      return {
        lotName: String(decoded.lotName || "חניון ראשי").trim(),
        url: String(decoded.url || "").trim(),
        pass: String(decoded.pass || "").trim(),
      };
    }
  } catch (e) {
    console.error("Failed to parse magic link cfg:", e);
  }
  return null;
}

export default function ParkingApp() {
  const [appData, setAppData] = useState(() => {
    const magicCfg = parseMagicLinkConfig();
    let loaded = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }

    if (magicCfg) {
      const existingLots = Array.isArray(loaded?.lots) ? loaded.lots : [];
      const match = existingLots.find((l) => l.sheetsUrl === magicCfg.url);
      if (match) {
        return {
          activeLotId: match.id,
          lots: existingLots.map((l) =>
            l.id === match.id
              ? { ...l, name: magicCfg.lotName || l.name, sheetsUrl: magicCfg.url, sheetsPassword: magicCfg.pass }
              : l
          ),
          syncStatus: "connecting",
          lastSyncAt: "",
        };
      }
      const newLot = createLotObject(`lot_${Date.now()}`, magicCfg.lotName, magicCfg.url, magicCfg.pass);
      return {
        activeLotId: newLot.id,
        lots: [...existingLots, newLot],
        syncStatus: "connecting",
        lastSyncAt: "",
      };
    }

    if (loaded && Array.isArray(loaded.lots) && loaded.lots.length > 0) {
      return {
        activeLotId: loaded.activeLotId || loaded.lots[0].id,
        lots: loaded.lots,
        syncStatus: loaded.syncStatus || "disconnected",
        lastSyncAt: loaded.lastSyncAt || "",
      };
    }

    const initialLot = createLotObject("lot_main", "חניון ראשי");
    return {
      activeLotId: initialLot.id,
      lots: [initialLot],
      syncStatus: "disconnected",
      lastSyncAt: "",
    };
  });

  const activeLot = useMemo(
    () => appData.lots.find((l) => l.id === appData.activeLotId) || appData.lots[0],
    [appData.lots, appData.activeLotId]
  );

  // משמרת מקומית של העובד במכשיר הנוכחי בלבד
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
  const [lastMidnightDateKey, setLastMidnightDateKey] = useState(() => getLocalDateKey(new Date()));

  // תפעול חניון
  const [entryPlate, setEntryPlate] = useState("");
  const [exitPlate, setExitPlate] = useState("");
  const [carsSortMode, setCarsSortMode] = useState("newest"); // "newest" | "longest" | "plate"

  // חלונית סיכום יציאה קופצת + תשלום + צ'ק-בוקס בטיחות 0 ₪
  const [exitModalContext, setExitModalContext] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("credit");
  const [zeroExitSafetyChecked, setZeroExitSafetyChecked] = useState(false);

  // משמרת עובד
  const [selectedWorkerName, setSelectedWorkerName] = useState("");

  // מודאל PIN מנהל
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  // הגדרות מנהל & סימולטור
  const [pricingDraft, setPricingDraft] = useState(() => ({ ...activeLot.settings.activePricing }));
  const [totalSpotsDraft, setTotalSpotsDraft] = useState(() => activeLot.settings.totalSpots);
  const [unregModeDraft, setUnregModeDraft] = useState(() => activeLot.settings.unregExitMode);
  const [unregCustomDraft, setUnregCustomDraft] = useState(() => activeLot.settings.unregCustomTime);
  const [secretPlateDraft, setSecretPlateDraft] = useState(() => activeLot.settings.secretPlate);
  const [pinDraft, setPinDraft] = useState(() => activeLot.settings.managerPin);
  const [enabledPaymentsDraft, setEnabledPaymentsDraft] = useState(() => [...activeLot.settings.enabledPayments]);
  const [defaultPaymentDraft, setDefaultPaymentDraft] = useState(() => activeLot.settings.defaultPayment);
  const [emailDraft, setEmailDraft] = useState(() => activeLot.settings.reportEmail);
  const [subjectDraft, setSubjectDraft] = useState(() => activeLot.settings.reportSubject);
  const [lotUrlDraft, setLotUrlDraft] = useState(() => activeLot.sheetsUrl);
  const [lotPassDraft, setLotPassDraft] = useState(() => activeLot.sheetsPassword);

  // הוספת חניון חדש
  const [newLotName, setNewLotName] = useState("");
  const [newLotUrl, setNewLotUrl] = useState("");
  const [newLotPass, setNewLotPass] = useState("");

  // הוספת עובד מורשה
  const [newAuthorizedWorker, setNewAuthorizedWorker] = useState("");

  // איפוס סלקטיבי
  const [resetParkingChecked, setResetParkingChecked] = useState(false);
  const [resetShiftsChecked, setResetShiftsChecked] = useState(false);
  const [showSelectiveResetModal, setShowSelectiveResetModal] = useState(false);

  // סימולטור
  const [simStart, setSimStart] = useState(() => toDateTimeLocalValue(new Date(Date.now() - 90 * 60000)));
  const [simEnd, setSimEnd] = useState(() => toDateTimeLocalValue(new Date()));

  // היסטוריה, סטטיסטיקה ודוחות
  const [historyFilter, setHistoryFilter] = useState("all");
  const [statsStartDate, setStatsStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [statsEndDate, setStatsEndDate] = useState(() => getLocalDateKey(new Date()));
  const [statsSendEmail, setStatsSendEmail] = useState(false);

  const [lotReportStartDate, setLotReportStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [lotReportEndDate, setLotReportEndDate] = useState(() => getLocalDateKey(new Date()));
  const [lotReportSendEmail, setLotReportSendEmail] = useState(false);

  const [hoursReportStartDate, setHoursReportStartDate] = useState(() => `${getLocalMonthKey(new Date())}-01`);
  const [hoursReportEndDate, setHoursReportEndDate] = useState(() => getLocalDateKey(new Date()));
  const [hoursReportSendEmail, setHoursReportSendEmail] = useState(false);
  const [selectedPayslipWorker, setSelectedPayslipWorker] = useState("ALL");

  // חלונית תצוגת דוח על הטלפון
  const [reportViewer, setReportViewer] = useState(null);

  // Toast
  const [toast, setToast] = useState({ visible: false, message: "", isError: false });
  const showToast = (message, isError = false) => {
    setToast({ visible: true, message, isError });
    setTimeout(() => setToast((prev) => ({ ...prev, visible: false })), 3400);
  };

  // סנכרון שדות הטפסים כשעוברים חניון
  useEffect(() => {
    if (!activeLot) return;
    setPricingDraft({ ...activeLot.settings.activePricing });
    setTotalSpotsDraft(activeLot.settings.totalSpots);
    setUnregModeDraft(activeLot.settings.unregExitMode);
    setUnregCustomDraft(activeLot.settings.unregCustomTime);
    setSecretPlateDraft(activeLot.settings.secretPlate);
    setPinDraft(activeLot.settings.managerPin);
    setEnabledPaymentsDraft([...activeLot.settings.enabledPayments]);
    setDefaultPaymentDraft(activeLot.settings.defaultPayment);
    setEmailDraft(activeLot.settings.reportEmail);
    setSubjectDraft(activeLot.settings.reportSubject);
    setLotUrlDraft(activeLot.sheetsUrl || "");
    setLotPassDraft(activeLot.sheetsPassword || "");
  }, [activeLot]);

  // שמירה מקומית
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    } catch (e) {
      console.error(e);
    }
  }, [appData]);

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

  // שעון וריענון זמני שהייה + החלת מחירון ממתין בחצות (00:00)
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setNowTick(now);
      const todayKey = getLocalDateKey(now);
      if (todayKey !== lastMidnightDateKey) {
        setLastMidnightDateKey(todayKey);
        setAppData((prev) => ({
          ...prev,
          lots: prev.lots.map((l) => {
            if (!l.settings.pendingPricing) return l;
            return {
              ...l,
              settings: {
                ...l.settings,
                activePricing: { ...l.settings.pendingPricing },
                pendingPricing: null,
              },
            };
          }),
        }));
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [lastMidnightDateKey]);

  // עדכון חניון ספציפי בתוך appData
  const updateLotById = (lotId, updaterFn, shouldPostSync = false) => {
    setAppData((prev) => {
      let updatedLotRef = null;
      const nextLots = prev.lots.map((l) => {
        if (l.id !== lotId) return l;
        updatedLotRef = updaterFn(l);
        return updatedLotRef;
      });
      if (shouldPostSync && updatedLotRef && updatedLotRef.sheetsUrl) {
        syncLotPost(updatedLotRef, true);
      }
      return { ...prev, lots: nextLots };
    });
  };

  // ==========================================================================
  // סנכרון דו-כיווני מול Google Sheets (GET + POST) לחניון הפעיל
  // ==========================================================================
  const pullLotGet = async (targetLot = activeLot, silent = false) => {
    const url = String(targetLot?.sheetsUrl || "").trim();
    const password = String(targetLot?.sheetsPassword || "").trim();
    if (!url) {
      if (!silent) showToast("לא הוגדרה כתובת Google Sheets לחניון זה", true);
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
        setAppData((prev) => ({ ...prev, syncStatus: "fallback" }));
        if (!silent) showToast("החיבור ל-Google Sheets נכשל — בדוק כתובת וסיסמה", true);
        return false;
      }

      setAppData((prev) => ({
        ...prev,
        syncStatus: "connected",
        lastSyncAt: new Date().toISOString(),
        lots: prev.lots.map((l) =>
          l.id === targetLot.id && data && data.state ? mergeCloudIntoLot(l, data.state) : l
        ),
      }));

      if (!silent) showToast(`החיבור תקין והנתונים סונכרנו עבור ${targetLot.name}`);
      return true;
    } catch {
      setAppData((prev) => ({ ...prev, syncStatus: "fallback" }));
      if (!silent) showToast("שגיאת רשת בחיבור ל-Google Sheets", true);
      return false;
    }
  };

  const syncLotPost = async (targetLot = activeLot, silent = false) => {
    const url = String(targetLot?.sheetsUrl || "").trim();
    const password = String(targetLot?.sheetsPassword || "").trim();
    if (!url) {
      if (!silent) showToast("לא הוגדרה כתובת Google Sheets לחניון זה", true);
      return false;
    }

    try {
      const payload = {
        action: "syncState",
        lotName: targetLot.name,
        password,
        token: password,
        timestamp: new Date().toISOString(),
        state: {
          settings: targetLot.settings,
          workers: targetLot.workers,
          activeCars: targetLot.activeCars,
          history: targetLot.history,
          shifts: targetLot.shifts,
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
        setAppData((prev) => ({ ...prev, syncStatus: "fallback" }));
        if (!silent) showToast("שגיאה בסנכרון ל-Google Sheets", true);
        return false;
      }

      setAppData((prev) => ({
        ...prev,
        syncStatus: "connected",
        lastSyncAt: new Date().toISOString(),
      }));
      if (!silent) showToast(`הנתונים סונכרנו ל-Google Sheets (${targetLot.name})`);
      return true;
    } catch {
      setAppData((prev) => ({ ...prev, syncStatus: "fallback" }));
      if (!silent) showToast("שגיאת תקשורת מול Google Sheets", true);
      return false;
    }
  };

  // משיכת נתונים אוטומטית מהענן בפתיחה וסנכרון רקע
  useEffect(() => {
    if (!activeLot?.sheetsUrl) return;
    pullLotGet(activeLot, true);

    const bgTimer = setInterval(() => {
      if (activeLot.settings.autoSync && activeLot.sheetsUrl) {
        pullLotGet(activeLot, true);
      }
    }, 20000);
    return () => clearInterval(bgTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLot?.id, activeLot?.sheetsUrl]);

  // ==========================================================================
  // זיהוי מבצע הפעולה (עובד במשמרת / מנהל)
  // ==========================================================================
  const currentOperatorName = useMemo(() => {
    if (isManager) return "מנהל";
    if (localWorkerShift && localWorkerShift.lotId === activeLot.id && localWorkerShift.worker_name) {
      return localWorkerShift.worker_name;
    }
    return null;
  }, [isManager, localWorkerShift, activeLot.id]);

  // ==========================================================================
  // כניסה ויציאה של רכבים (כולל חלונית סיכום קופצת ואמצעי תשלום)
  // ==========================================================================
  const handleEntrySubmit = (e) => {
    e.preventDefault();
    const plate = normalizePlate(entryPlate);
    const secretPlate = normalizePlate(activeLot.settings.secretPlate) || "99999999";

    if (!plate) return;

    // קוד סודי לכניסת מנהל (עובד תמיד, גם בלי משמרת)
    if (plate === secretPlate) {
      if (isManager) {
        showToast("מספר רכב לא חוקי", true);
        return;
      }
      setPinInput("");
      setPinError("");
      setShowPinModal(true);
      return;
    }

    if (!currentOperatorName) {
      showToast("יש להיכנס למשמרת בדוח שעות לפני הכנסת רכב", true);
      return;
    }

    if (plate.length < 4) {
      showToast("מספר רכב חייב להכיל לפחות 4 תווים", true);
      return;
    }

    if (activeLot.activeCars.some((c) => normalizePlate(c.plate) === plate)) {
      showToast(`רכב ${plate} כבר נמצא בחניון כעת`, true);
      return;
    }

    const newCar = {
      id: `car_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate,
      entry_time: new Date().toISOString(),
      operator: currentOperatorName,
      status: "parked",
    };

    updateLotById(
      activeLot.id,
      (lot) => ({ ...lot, activeCars: [newCar, ...lot.activeCars] }),
      true
    );
    setEntryPlate("");
    showToast(`נרשמה כניסת רכב ${plate} (ע"י ${currentOperatorName})`);
  };

  const resolveUnregisteredEntryIso = (exitDate) => {
    const mode = activeLot.settings.unregExitMode || "last_shift_start";
    if (mode === "last_shift_start") {
      const openShifts = (activeLot.shifts || []).filter((s) => !s.end_time);
      const latestShift = openShifts[0] || (activeLot.shifts || [])[0];
      if (latestShift && latestShift.start_time) {
        const sDate = new Date(latestShift.start_time);
        if (!Number.isNaN(sDate.getTime()) && sDate <= exitDate) {
          return { entryIso: sDate.toISOString(), sourceLabel: `תחילת משמרת (${formatTime24(sDate)})` };
        }
      }
    }
    if (mode === "custom_time") {
      const [hh, mm] = String(activeLot.settings.unregCustomTime || "07:00").split(":").map(Number);
      const custom = new Date(exitDate);
      custom.setHours(Number.isFinite(hh) ? hh : 7, Number.isFinite(mm) ? mm : 0, 0, 0);
      if (custom > exitDate) custom.setDate(custom.getDate() - 1);
      return { entryIso: custom.toISOString(), sourceLabel: `שעה מוגדרת (${formatTime24(custom)})` };
    }
    const midnight = new Date(exitDate);
    midnight.setHours(0, 0, 0, 0);
    return { entryIso: midnight.toISOString(), sourceLabel: "חצות (00:00)" };
  };

  const openExitModalForCar = (car) => {
    if (!currentOperatorName) {
      showToast("יש להיכנס למשמרת בדוח שעות לפני הוצאת רכב", true);
      return;
    }
    const exitIso = new Date().toISOString();
    const calc = calculateParkingCost(car.entry_time, exitIso, activeLot.settings.activePricing);
    const activeMethods = activeLot.settings.enabledPayments.length ? activeLot.settings.enabledPayments : ["credit"];
    const defPay = activeMethods.includes(activeLot.settings.defaultPayment)
      ? activeLot.settings.defaultPayment
      : activeMethods[0];

    setSelectedPaymentMethod(defPay);
    setZeroExitSafetyChecked(false);
    setExitModalContext({
      carId: car.id,
      plate: car.plate,
      entryTime: car.entry_time,
      exitTime: exitIso,
      mins: calc.totalMinutes,
      amount: calc.amount,
      operator: currentOperatorName,
      unregistered: false,
      sourceLabel: "",
    });
  };

  const handleManualExitSubmit = (e) => {
    e.preventDefault();
    if (!currentOperatorName) {
      showToast("יש להיכנס למשמרת בדוח שעות לפני הוצאת רכב", true);
      return;
    }
    const plate = normalizePlate(exitPlate);
    if (!plate) return;
    setExitPlate("");

    const existing = activeLot.activeCars.find((c) => normalizePlate(c.plate) === plate);
    if (existing) {
      openExitModalForCar(existing);
      return;
    }

    const now = new Date();
    const exitIso = now.toISOString();
    const { entryIso, sourceLabel } = resolveUnregisteredEntryIso(now);
    const calc = calculateParkingCost(entryIso, exitIso, activeLot.settings.activePricing);
    const activeMethods = activeLot.settings.enabledPayments.length ? activeLot.settings.enabledPayments : ["credit"];
    const defPay = activeMethods.includes(activeLot.settings.defaultPayment)
      ? activeLot.settings.defaultPayment
      : activeMethods[0];

    setSelectedPaymentMethod(defPay);
    setZeroExitSafetyChecked(false);
    setExitModalContext({
      carId: null,
      plate,
      entryTime: entryIso,
      exitTime: exitIso,
      mins: calc.totalMinutes,
      amount: calc.amount,
      operator: currentOperatorName,
      unregistered: true,
      sourceLabel,
    });
  };

  const confirmExitFromModal = () => {
    if (!exitModalContext) return;
    const ctx = exitModalContext;
    const isZeroOverride = ctx.amount > 0 && zeroExitSafetyChecked;
    const payMethod = ctx.amount === 0 ? "free" : isZeroOverride ? "zero_override" : selectedPaymentMethod;

    const record = {
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      plate: ctx.plate,
      entry_time: ctx.entryTime,
      exit_time: ctx.exitTime,
      mins: ctx.mins,
      amount: isZeroOverride ? 0 : ctx.amount,
      estimated_loss: isZeroOverride ? ctx.amount : 0,
      paymentMethod: payMethod,
      operator: ctx.operator,
      cleanup: isZeroOverride,
      dateKey: getLocalDateKey(ctx.exitTime),
      monthKey: getLocalMonthKey(ctx.exitTime),
      reason: isZeroOverride
        ? "יציאה בסכום 0 ₪ (חריג)"
        : ctx.amount === 0
        ? "חנייה קצרה חינם"
        : ctx.unregistered
        ? `יציאה ללא כניסה (${ctx.sourceLabel})`
        : "יציאה רגילה",
    };

    updateLotById(
      activeLot.id,
      (lot) => ({
        ...lot,
        activeCars: ctx.carId ? lot.activeCars.filter((c) => c.id !== ctx.carId) : lot.activeCars,
        history: [record, ...lot.history],
      }),
      true
    );

    setExitModalContext(null);
    showToast(
      isZeroOverride
        ? `רכב ${ctx.plate} שוחרר ב-0 ₪ ותועד כחריג (${ctx.operator})`
        : ctx.amount === 0
        ? `יציאת רכב ${ctx.plate} (חינם)`
        : `יציאת רכב ${ctx.plate} · ${formatCurrency(ctx.amount)} (${PAYMENT_LABELS[payMethod]})`
    );
  };

  // ==========================================================================
  // משמרות עובדים (בחירה מרשימה מורשית + נעילת מסך + מניעת כפילות)
  // ==========================================================================
  const handleWorkerStartShift = async (e) => {
    e.preventDefault();
    if (!selectedWorkerName) {
      showToast("יש לבחור את שמך מתוך הרשימה", true);
      return;
    }

    if (activeLot.sheetsUrl) {
      await pullLotGet(activeLot, true);
    }

    const alreadyActive = (activeLot.shifts || []).some((s) => !s.end_time && s.worker_name === selectedWorkerName);
    if (alreadyActive) {
      showToast(`העובד/ת ${selectedWorkerName} כבר נמצא/ת במשמרת פעילה במכשיר אחר`, true);
      return;
    }

    const nowIso = new Date().toISOString();
    const newShift = {
      id: `shift_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      lotId: activeLot.id,
      worker_name: selectedWorkerName,
      start_time: nowIso,
      end_time: null,
      startDateKey: getLocalDateKey(nowIso),
      monthKey: getLocalMonthKey(nowIso),
      durationMinutes: 0,
    };

    setLocalWorkerShift(newShift);
    setSelectedWorkerName("");
    updateLotById(
      activeLot.id,
      (lot) => ({ ...lot, shifts: [newShift, ...(lot.shifts || [])] }),
      true
    );
    showToast(`כניסה למשמרת נרשמה עבור ${newShift.worker_name}`);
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
    updateLotById(
      activeLot.id,
      (lot) => {
        const exists = (lot.shifts || []).some((s) => s.id === closedShift.id);
        return {
          ...lot,
          shifts: exists
            ? lot.shifts.map((s) => (s.id === closedShift.id ? closedShift : s))
            : [closedShift, ...(lot.shifts || [])],
        };
      },
      true
    );
    showToast(`יציאה ממשמרת נרשמה עבור ${closedShift.worker_name}`);
  };

  // ==========================================================================
  // כניסה ויציאה ממצב מנהל
  // ==========================================================================
  const handlePinSubmit = (e) => {
    e.preventDefault();
    if (String(pinInput || "").trim() !== String(activeLot.settings.managerPin || "1234").trim()) {
      setPinError("קוד PIN שגוי. נסה שוב.");
      setPinInput("");
      return;
    }
    setIsManager(true);
    setShowPinModal(false);
    setEntryPlate("");
    setActiveTab("currentStatus");
    showToast("מצב מנהל נפתח בהצלחה");
  };

  const handleExitManager = () => {
    setIsManager(false);
    setActiveTab("operations");
    showToast("יצאת ממצב מנהל");
  };

  // ==========================================================================
  // חישובים מרוכזים לתפעול, סטטיסטיקה ודוחות
  // ==========================================================================
  const freeSpots = Math.max(0, (Number(activeLot.settings.totalSpots) || 80) - activeLot.activeCars.length);

  const sortedActiveCars = useMemo(() => {
    return [...activeLot.activeCars].sort((a, b) => {
      if (carsSortMode === "longest") {
        return new Date(a.entry_time).getTime() - new Date(b.entry_time).getTime();
      }
      if (carsSortMode === "plate") {
        return String(a.plate).localeCompare(String(b.plate), "he", { numeric: true });
      }
      return new Date(b.entry_time).getTime() - new Date(a.entry_time).getTime();
    });
  }, [activeLot.activeCars, carsSortMode]);

  const over24Cars = useMemo(() => {
    return activeLot.activeCars
      .map((c) => {
        const mins = Math.max(1, Math.round((nowTick - new Date(c.entry_time)) / 60000));
        return { ...c, mins, hoursOver: Math.floor(mins / 60) };
      })
      .filter((c) => c.hoursOver >= 24);
  }, [activeLot.activeCars, nowTick]);

  const openShifts = useMemo(() => (activeLot.shifts || []).filter((s) => !s.end_time), [activeLot.shifts]);

  const openReportViewer = (title, subject, text, sendEmail) => {
    setReportViewer({ title, text });
    if (sendEmail) {
      const mailto = `mailto:${encodeURIComponent(activeLot.settings.reportEmail || "")}?subject=${encodeURIComponent(
        subject
      )}&body=${encodeURIComponent(text)}`;
      window.location.href = mailto;
    }
  };

  const lotRangeReport = useMemo(() => {
    const inRange = activeLot.history.filter((h) => {
      const d = h.dateKey || getLocalDateKey(h.exit_time || h.entry_time);
      return d >= lotReportStartDate && d <= lotReportEndDate;
    });
    const regular = inRange.filter((h) => !h.cleanup);
    const exceptions = inRange.filter((h) => Boolean(h.cleanup));
    const revenue = regular.reduce((sum, h) => sum + (Number(h.amount) || 0), 0);
    const loss = exceptions.reduce((sum, h) => sum + (Number(h.estimated_loss) || 0), 0);

    const creditRev = regular.filter((h) => h.paymentMethod === "credit").reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const bitRev = regular.filter((h) => h.paymentMethod === "bit").reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const cashRev = regular.filter((h) => h.paymentMethod === "cash").reduce((a, b) => a + (Number(b.amount) || 0), 0);

    const startIL = isoYMDToIL(lotReportStartDate);
    const endIL = isoYMDToIL(lotReportEndDate);
    const subject = `${activeLot.settings.reportSubject} — סיכום ${activeLot.name} (${startIL} עד ${endIL})`;
    const text = [
      subject,
      `==================================================`,
      `סה"כ הכנסות בטווח: ${formatCurrency(revenue)}`,
      `אשראי: ${formatCurrency(creditRev)} | ביט: ${formatCurrency(bitRev)} | מזומן: ${formatCurrency(cashRev)}`,
      `יציאות רגילות: ${regular.length}`,
      `חריגים (ניקוי / פטור 0 ₪): ${exceptions.length} רכבים | הפסד משוער: ${formatCurrency(loss)}`,
      `רכבים בחניון כעת: ${activeLot.activeCars.length} מתוך ${activeLot.settings.totalSpots}`,
    ].join("\n");

    return {
      title: `דוח סיכום חניון (${startIL} – ${endIL})`,
      subject,
      text,
      revenue,
      regularCount: regular.length,
      exceptionCount: exceptions.length,
      loss,
      creditRev,
      bitRev,
      cashRev,
    };
  }, [activeLot, lotReportStartDate, lotReportEndDate]);

  const hoursRangeReport = useMemo(() => {
    const allWorkers = [...new Set((activeLot.shifts || []).map((s) => s.worker_name).filter(Boolean))];
    const targets = selectedPayslipWorker === "ALL" ? allWorkers : [selectedPayslipWorker];
    const startIL = isoYMDToIL(hoursReportStartDate);
    const endIL = isoYMDToIL(hoursReportEndDate);

    const lines = [
      selectedPayslipWorker === "ALL"
        ? `דוח שעות מפורט לכל העובדים — ${activeLot.name} (${startIL} עד ${endIL})`
        : `דוח שעות אישי לתלוש שכר — ${selectedPayslipWorker} (${startIL} עד ${endIL})`,
      `==================================================`,
    ];

    if (targets.length === 0) {
      lines.push("אין משמרות רשומות בחניון זה.");
    } else {
      targets.forEach((worker) => {
        const wShifts = (activeLot.shifts || []).filter((s) => {
          if (s.worker_name !== worker) return false;
          const d = s.startDateKey || getLocalDateKey(s.start_time);
          return d >= hoursReportStartDate && d <= hoursReportEndDate;
        });
        let totalMins = 0;
        lines.push(`\nעובד/ת: ${worker}`);
        if (wShifts.length === 0) {
          lines.push("  • אין משמרות בטווח התאריכים שנבחר.");
        } else {
          wShifts.forEach((s) => {
            const mins = s.end_time
              ? s.durationMinutes || Math.max(1, Math.round((new Date(s.end_time) - new Date(s.start_time)) / 60000))
              : Math.max(1, Math.round((nowTick - new Date(s.start_time)) / 60000));
            totalMins += mins;
            lines.push(
              `  • תאריך ${formatDateIL(s.start_time)} | ${formatTime24(s.start_time)} – ${
                s.end_time ? formatTime24(s.end_time) : "פתוחה כעת"
              } | משך: ${formatDurationMinutes(mins)}`
            );
          });
        }
        lines.push(`  סה"כ שעות לעובד/ת ${worker}: ${formatDurationMinutes(totalMins)} (${wShifts.length} משמרות)`);
      });
    }

    const subject =
      selectedPayslipWorker === "ALL"
        ? `${activeLot.settings.reportSubject} — דוח שעות עובדים (${startIL} עד ${endIL})`
        : `${activeLot.settings.reportSubject} — דוח שעות לתלוש שכר: ${selectedPayslipWorker} (${startIL} עד ${endIL})`;

    return {
      title: selectedPayslipWorker === "ALL" ? `דוח שעות לכל העובדים (${startIL} – ${endIL})` : `דוח שעות: ${selectedPayslipWorker}`,
      subject,
      text: lines.join("\n"),
    };
  }, [activeLot, selectedPayslipWorker, hoursReportStartDate, hoursReportEndDate, nowTick]);

  const statsReport = useMemo(() => {
    const inRange = activeLot.history.filter((h) => {
      const d = h.dateKey || getLocalDateKey(h.exit_time || h.entry_time);
      return d >= statsStartDate && d <= statsEndDate;
    });
    const regular = inRange.filter((h) => !h.cleanup);
    const totalRevenue = regular.reduce((sum, h) => sum + (Number(h.amount) || 0), 0);
    const totalMins = inRange.reduce(
      (sum, h) => sum + Math.max(1, Math.round((new Date(h.exit_time) - new Date(h.entry_time)) / 60000)),
      0
    );
    const avgMinutes = inRange.length ? Math.round(totalMins / inRange.length) : 0;
    const freeCount = regular.filter((h) => (Number(h.amount) || 0) === 0).length;
    const freePct = regular.length ? Math.round((freeCount / regular.length) * 100) : 0;

    const startIL = isoYMDToIL(statsStartDate);
    const endIL = isoYMDToIL(statsEndDate);
    const subject = `${activeLot.settings.reportSubject} — סטטיסטיקה (${startIL} עד ${endIL})`;
    const text = [
      `דוח סטטיסטיקה ותפוסה — ${activeLot.name} (${startIL} עד ${endIL})`,
      `==================================================`,
      `סה"כ הכנסות בטווח: ${formatCurrency(totalRevenue)}`,
      `יציאות רגילות: ${regular.length} | יציאות בזמן חינם: ${freePct}%`,
      `משך חנייה ממוצע: ${formatDurationMinutes(avgMinutes)}`,
    ].join("\n");

    return {
      title: `דוח סטטיסטיקה ותפוסה (${startIL} – ${endIL})`,
      subject,
      text,
      totalRevenue,
      regularCount: regular.length,
      avgMinutes,
      freePct,
    };
  }, [activeLot, statsStartDate, statsEndDate]);

  // ==========================================================================
  // רינדור ממשק המשתמש
  // ==========================================================================
  return (
    <div dir="rtl" className="min-h-screen bg-[#f5f5f0] text-stone-900 antialiased">
      {/* כותרת עליונה */}
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#f5f5f0]/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-800 text-white shadow-sm">
              <span className="text-base font-extrabold">P</span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold text-stone-900">ניהול חניון חכם</h1>
                {!isManager ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-900">
                    {activeLot.name}
                  </span>
                ) : (
                  <select
                    value={activeLot.id}
                    onChange={(e) => setAppData((prev) => ({ ...prev, activeLotId: e.target.value }))}
                    className="rounded-full border border-emerald-300 bg-emerald-50 px-3 py-0.5 text-xs font-extrabold text-emerald-950 outline-none"
                  >
                    {appData.lots.map((l) => (
                      <option key={l.id} value={l.id}>
                        📍 {l.name} ({l.activeCars.length}/{l.settings.totalSpots})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <p className="text-[11px] font-bold text-stone-500">
                {isManager
                  ? `מצב מנהל · ${activeLot.name}`
                  : currentOperatorName
                  ? `עובד במשמרת: ${currentOperatorName}`
                  : "ממתין לכניסה למשמרת"}
              </p>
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
                      ? "rounded-full bg-emerald-800 px-3.5 py-1.5 text-xs font-extrabold text-white"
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
                { id: "staff", label: "כוח אדם" },
                { id: "reports", label: "דוחות" },
                { id: "settings", label: "הגדרות" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={
                    activeTab === t.id
                      ? "rounded-full bg-emerald-800 px-3 py-1.5 text-xs font-extrabold text-white"
                      : "rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
                  }
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleExitManager}
                className="rounded-full bg-stone-900 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-stone-800"
              >
                יציאה ממצב מנהל
              </button>
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-3 px-4 pb-16 pt-3 sm:space-y-5 sm:px-6 sm:pt-5">
        {/* ==================== 1. תפעול חניון ==================== */}
        {activeTab === "operations" && (
          <div className="space-y-3 sm:space-y-4">
            {/* באנר מקומות פנויים + שם חניון ממורכז */}
            <div className="relative flex items-center justify-center rounded-2xl border border-stone-200 bg-white px-5 py-2.5 shadow-2xs sm:py-3.5">
              <div className="text-center">
                <span className="block text-sm font-extrabold text-emerald-800">{activeLot.name}</span>
                <span className="text-sm font-extrabold text-stone-700">מקומות פנויים בחניון</span>
              </div>
              <span className="tabular-nums absolute left-5 text-2xl font-extrabold text-emerald-800 sm:text-3xl">
                {freeSpots}
              </span>
            </div>

            {!isManager && !currentOperatorName && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950">
                <span>שים לב: יש להיכנס למשמרת לפני הכנסה או הוצאה של רכבים.</span>
                <button
                  type="button"
                  onClick={() => setActiveTab("hoursReport")}
                  className="rounded-lg bg-amber-800 px-3 py-1 text-xs font-extrabold text-white hover:bg-amber-900"
                >
                  מעבר לדוח שעות
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs sm:p-5">
                <h2 className="text-base font-extrabold text-stone-900">הכנסת רכב</h2>
                <form onSubmit={handleEntrySubmit} autoComplete="off" className="mt-2 space-y-2.5">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">מספר רכב לכניסה</label>
                    <input
                      type="text"
                      dir="rtl"
                      autoComplete="off"
                      value={entryPlate}
                      onChange={(e) => setEntryPlate(e.target.value)}
                      placeholder="הזן מספר רכב לכניסה"
                      className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-2.5 text-center text-base font-extrabold text-stone-900 outline-none focus:border-emerald-700 focus:bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700"
                  >
                    הכנסת רכב
                  </button>
                </form>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs sm:p-5">
                <h2 className="text-base font-extrabold text-stone-900">יציאת רכב</h2>
                <form onSubmit={handleManualExitSubmit} autoComplete="off" className="mt-2 space-y-2.5">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">מספר רכב ליציאה</label>
                    <input
                      type="text"
                      dir="rtl"
                      autoComplete="off"
                      value={exitPlate}
                      onChange={(e) => setExitPlate(e.target.value)}
                      placeholder="הזן מספר רכב ליציאה"
                      className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-2.5 text-center text-base font-extrabold text-stone-900 outline-none focus:border-stone-900 focus:bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-stone-800"
                  >
                    יציאת רכב
                  </button>
                </form>
              </div>
            </div>

            {/* הרכבים בחניון */}
            <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold text-stone-900">הרכבים בחניון</h2>
                  {over24Cars.length > 0 && (
                    <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-extrabold text-red-800">
                      ⚠️ {over24Cars.length} רכבים מעל 24 שעות
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-bold text-stone-500">מיון:</span>
                  {[
                    { id: "newest", label: "כניסה אחרונה" },
                    { id: "longest", label: "זמן שהייה (הארוך)" },
                    { id: "plate", label: "מספר רכב" },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setCarsSortMode(s.id)}
                      className={
                        carsSortMode === s.id
                          ? "rounded-xl bg-emerald-800 px-3 py-1.5 font-extrabold text-white"
                          : "rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 font-bold text-stone-700 hover:bg-stone-100"
                      }
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {sortedActiveCars.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50 py-8 text-center text-xs font-bold text-stone-500">
                  אין כרגע רכבים חונים בחניון.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-right text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-xs font-extrabold text-stone-500">
                        <th className="px-4 py-2.5">מספר רכב</th>
                        <th className="px-4 py-2.5">כניסה</th>
                        <th className="px-4 py-2.5">זמן שהייה</th>
                        <th className="px-4 py-2.5">חיוב משוער</th>
                        <th className="px-4 py-2.5">נקלט ע"י</th>
                        <th className="px-4 py-2.5 text-left">פעולה</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {sortedActiveCars.map((c) => {
                        const calc = calculateParkingCost(c.entry_time, nowTick.toISOString(), activeLot.settings.activePricing);
                        const hoursOver = Math.floor(calc.totalMinutes / 60);
                        const isOver24 = hoursOver >= 24;
                        const isExtremeOver = hoursOver >= 48;
                        return (
                          <tr key={c.id} className={isExtremeOver ? "bg-red-100/80" : isOver24 ? "bg-red-50/70" : ""}>
                            <td className="tabular-nums px-4 py-3 font-extrabold text-stone-900">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{c.plate}</span>
                                {isOver24 && (
                                  <span
                                    className={`rounded-full ${
                                      isExtremeOver ? "bg-red-800" : "bg-red-600"
                                    } px-2 py-0.5 text-[10px] font-extrabold text-white`}
                                  >
                                    מעל {hoursOver} שעות!
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="tabular-nums px-4 py-3 text-xs font-bold text-stone-600">
                              {formatDateTimeIL(c.entry_time)}
                            </td>
                            <td className={`tabular-nums px-4 py-3 text-xs font-bold ${isOver24 ? "text-red-800" : "text-stone-800"}`}>
                              {formatDurationMinutes(calc.totalMinutes)}
                            </td>
                            <td className="tabular-nums px-4 py-3 font-extrabold text-emerald-900">
                              {formatCurrency(calc.amount)}
                            </td>
                            <td className="px-4 py-3 text-xs font-bold text-stone-600">{c.operator || "—"}</td>
                            <td className="px-4 py-3 text-left">
                              <button
                                type="button"
                                onClick={() => openExitModalForCar(c)}
                                className="rounded-xl bg-emerald-800 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                              >
                                יציאה
                              </button>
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
            <h2 className="text-xl font-extrabold text-stone-900">מחירון חניון — {activeLot.name}</h2>
            <p className="mt-1 text-sm text-stone-600">
              זמן חינם בתחילת חנייה: <strong>{activeLot.settings.activePricing.freeMinutes} דקות</strong>.
            </p>
            <div className="mt-5 grid gap-4 md:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                  <span className="tabular-nums rounded-full bg-amber-100 px-3 py-0.5 font-bold text-amber-950">
                    {activeLot.settings.activePricing.dayStart} – {activeLot.settings.activePricing.dayEnd}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="flex justify-between border-b border-amber-200/60 pb-1.5">
                    <span>60 דקות ראשונות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(activeLot.settings.activePricing.dayFirstRate)}</strong>
                  </div>
                  <div className="flex justify-between border-b border-amber-200/60 pb-1.5">
                    <span>מעבר ל-60 דקות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(activeLot.settings.activePricing.dayNextRate)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>תקרת מקסימום לבלוק יום</span>
                    <strong className="tabular-nums text-emerald-900">{formatCurrency(activeLot.settings.activePricing.dayCap)}</strong>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                  <span className="tabular-nums rounded-full bg-indigo-100 px-3 py-0.5 font-bold text-indigo-950">
                    {activeLot.settings.activePricing.dayEnd} – {activeLot.settings.activePricing.dayStart}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="flex justify-between border-b border-indigo-200/60 pb-1.5">
                    <span>60 דקות ראשונות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(activeLot.settings.activePricing.nightFirstRate)}</strong>
                  </div>
                  <div className="flex justify-between border-b border-indigo-200/60 pb-1.5">
                    <span>מעבר ל-60 דקות (לדקה)</span>
                    <strong className="tabular-nums">{formatCurrency(activeLot.settings.activePricing.nightNextRate)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>תקרת מקסימום לבלוק לילה</span>
                    <strong className="tabular-nums text-emerald-900">{formatCurrency(activeLot.settings.activePricing.nightCap)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 3. דוח שעות לעובד ==================== */}
        {activeTab === "hoursReport" && !isManager && (
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
            <h2 className="text-xl font-extrabold text-stone-900">דוח שעות אישי — {activeLot.name}</h2>

            {!localWorkerShift || localWorkerShift.lotId !== activeLot.id ? (
              <form onSubmit={handleWorkerStartShift} className="mt-4 space-y-3">
                <p className="text-xs text-stone-500">בחר את שמך מתוך רשימת העובדים שהוגדרה על-ידי המנהל ולחץ כניסה למשמרת.</p>
                <div>
                  <label className="block text-xs font-bold text-stone-700">בחירת עובד/ת</label>
                  <select
                    value={selectedWorkerName}
                    onChange={(e) => setSelectedWorkerName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm font-extrabold text-stone-900 outline-none focus:border-emerald-700 focus:bg-white"
                  >
                    <option value="">-- בחר את שמך מהרשימה --</option>
                    {activeLot.workers
                      .filter((w) => !openShifts.some((s) => s.worker_name === w))
                      .map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-800 px-5 py-3.5 text-sm font-extrabold text-white hover:bg-emerald-700"
                >
                  כניסה למשמרת
                </button>
              </form>
            ) : (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">משמרת פעילה במכשיר זה</span>
                  <p className="text-lg font-extrabold text-stone-900">{localWorkerShift.worker_name}</p>
                  <p className="tabular-nums text-xs font-semibold text-stone-600">
                    כניסה למשמרת: {formatDateTimeIL(localWorkerShift.start_time)} · משך נוכחי:{" "}
                    {formatDurationMinutes(Math.max(1, Math.round((nowTick - new Date(localWorkerShift.start_time)) / 60000)))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleWorkerEndLocalShift}
                  className="rounded-xl bg-stone-900 px-5 py-3 text-xs font-extrabold text-white hover:bg-stone-800"
                >
                  יציאה ממשמרת
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== 4. מצב נוכחי (מנהל) ==================== */}
        {activeTab === "currentStatus" && isManager && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">תפוסת חניון בזמן אמת</span>
              <h2 className="text-xl font-extrabold text-stone-900">רכבים בחניון כעת ({activeLot.name})</h2>
              {(() => {
                const total = Math.max(1, Number(activeLot.settings.totalSpots) || 80);
                const active = activeLot.activeCars.length;
                const pct = Math.round((active / total) * 100);
                return (
                  <div className="mt-4 space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-5">
                    <div className="flex items-baseline justify-between">
                      <span className="tabular-nums text-3xl font-extrabold text-emerald-900">
                        {active} / {total}
                      </span>
                      <span className="tabular-nums rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900">
                        {pct}% תפוסה
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-stone-200">
                      <div className="h-full rounded-full bg-emerald-700" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                    <p className="text-xs font-bold text-stone-600">מקומות פנויים כעת: {Math.max(0, total - active)}</p>
                    {over24Cars.length > 0 && (
                      <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-extrabold text-red-800">
                        ⚠️ התראה: {over24Cars.length} רכבים חונים מעל 24 שעות (
                        {over24Cars.map((c) => `${c.plate} — מעל ${c.hoursOver} שעות`).join(", ")})
                      </div>
                    )}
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
                          <p className="tabular-nums text-xs text-stone-600">כניסה למשמרת: {formatDateTimeIL(s.start_time)}</p>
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
                <span className="text-[11px] font-bold text-emerald-800">תמחור וקיבולת — {activeLot.name}</span>
                <h2 className="text-xl font-extrabold text-stone-900">מנוע תמחור יום/לילה (תחולה בחצות)</h2>
                <p className="mt-1 text-xs text-stone-500">עדכון תעריפים נכנס לתוקף אוטומטית בחצות (00:00) כדי לא לשנות תעריף לרכבים באמצע יום חנייה.</p>
              </div>

              {activeLot.settings.pendingPricing && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs">
                  <div>
                    <span className="font-extrabold text-amber-950">ממתין מחירון חדש לתחולה בחצות (00:00)</span>
                    <p className="mt-0.5 text-amber-900">
                      דקות חינם: {activeLot.settings.pendingPricing.freeMinutes} | יום:{" "}
                      {activeLot.settings.pendingPricing.dayFirstRate}/{activeLot.settings.pendingPricing.dayNextRate} ₪ (תקרה{" "}
                      {activeLot.settings.pendingPricing.dayCap} ₪)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateLotById(
                        activeLot.id,
                        (lot) => ({
                          ...lot,
                          settings: {
                            ...lot.settings,
                            activePricing: { ...lot.settings.pendingPricing },
                            pendingPricing: null,
                          },
                        }),
                        true
                      );
                      showToast("המחירון החדש הוחל מיידית");
                    }}
                    className="rounded-xl bg-amber-800 px-3.5 py-2 font-extrabold text-white hover:bg-amber-900"
                  >
                    החל מחירון כעת מיידית
                  </button>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateLotById(
                    activeLot.id,
                    (lot) => ({
                      ...lot,
                      settings: {
                        ...lot.settings,
                        totalSpots: Math.max(1, Number(totalSpotsDraft) || 80),
                        unregExitMode: unregModeDraft,
                        unregCustomTime: unregCustomDraft,
                        pendingPricing: { ...pricingDraft },
                      },
                    }),
                    true
                  );
                  showToast("המחירון החדש נשמר וייכנס לתוקף בחצות (00:00)");
                }}
                className="mt-5 space-y-5"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-stone-700">סה"כ מקומות חנייה (מיידי)</label>
                    <input
                      type="number"
                      min="1"
                      value={totalSpotsDraft}
                      onChange={(e) => setTotalSpotsDraft(Number(e.target.value))}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-700">דקות חינם בתחילת חנייה</label>
                    <input
                      type="number"
                      min="0"
                      value={pricingDraft.freeMinutes}
                      onChange={(e) => setPricingDraft({ ...pricingDraft, freeMinutes: Number(e.target.value) })}
                      className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
                  <span className="block font-extrabold text-stone-800">חישוב זמן כניסה ביציאה כאשר הרכב אינו מופיע בחניון</span>
                  <div className="mt-3 space-y-2">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <input
                        type="radio"
                        checked={unregModeDraft === "last_shift_start"}
                        onChange={() => setUnregModeDraft("last_shift_start")}
                        className="accent-emerald-800"
                      />
                      <span>תחילת משמרת של עובד אחרון</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <input
                        type="radio"
                        checked={unregModeDraft === "midnight_today"}
                        onChange={() => setUnregModeDraft("midnight_today")}
                        className="accent-emerald-800"
                      />
                      <span>חצות (00:00)</span>
                    </label>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-bold">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="radio"
                          checked={unregModeDraft === "custom_time"}
                          onChange={() => setUnregModeDraft("custom_time")}
                          className="accent-emerald-800"
                        />
                        <span>בחירת שעה</span>
                      </label>
                      <input
                        type="time"
                        value={unregCustomDraft}
                        onChange={(e) => setUnregCustomDraft(e.target.value)}
                        className="tabular-nums rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2 text-xs">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
                    <h3 className="text-sm font-extrabold text-amber-950">תעריף יום</h3>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-stone-600">שעת התחלה</label>
                        <input
                          type="time"
                          value={pricingDraft.dayStart}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, dayStart: e.target.value })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">שעת סיום</label>
                        <input
                          type="time"
                          value={pricingDraft.dayEnd}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, dayEnd: e.target.value })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה ב-60 דק׳ ראשונות (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pricingDraft.dayFirstRate}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, dayFirstRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה מעבר ל-60 דק׳ (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pricingDraft.dayNextRate}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, dayNextRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-stone-600">תקרת מקסימום יום (₪)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingDraft.dayCap}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, dayCap: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-indigo-950">תעריף לילה</h3>
                      <span className="tabular-nums rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-950">
                        {pricingDraft.dayEnd} – {pricingDraft.dayStart}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-stone-600">דקה ב-60 דק׳ ראשונות (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pricingDraft.nightFirstRate}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, nightFirstRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-stone-600">דקה מעבר ל-60 דק׳ (₪)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pricingDraft.nightNextRate}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, nightNextRate: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-stone-600">תקרת מקסימום לילה (₪)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingDraft.nightCap}
                          onChange={(e) => setPricingDraft({ ...pricingDraft, nightCap: Number(e.target.value) })}
                          className="tabular-nums mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="submit" className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-extrabold text-white hover:bg-emerald-700">
                    שמור מחירון (לתחולה בחצות)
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
                const res = calculateParkingCost(simStart, simEnd, pricingDraft);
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
                  onClick={() => {
                    const nowIso = new Date().toISOString();
                    const cleaned = activeLot.activeCars.map((c) => {
                      const calc = calculateParkingCost(c.entry_time, nowIso, activeLot.settings.activePricing);
                      return {
                        id: `exc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                        plate: c.plate,
                        entry_time: c.entry_time,
                        exit_time: nowIso,
                        amount: 0,
                        estimated_loss: calc.amount,
                        paymentMethod: "zero_override",
                        operator: "מנהל",
                        cleanup: true,
                        dateKey: getLocalDateKey(nowIso),
                        monthKey: getLocalMonthKey(nowIso),
                        reason: "ניקוי חניון",
                      };
                    });
                    updateLotById(
                      activeLot.id,
                      (lot) => ({ ...lot, activeCars: [], history: [...cleaned, ...lot.history] }),
                      true
                    );
                    showToast(`בוצע ניקוי חניון ל-${cleaned.length} רכבים`);
                  }}
                  className="rounded-xl bg-amber-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-amber-800"
                >
                  ניקוי חניון כעת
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
                    { id: "exceptions", label: "חריגים (כולל יציאות ב-0 ₪)" },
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
                <table className="w-full min-w-[680px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 font-extrabold text-stone-500">
                      <th className="px-3 py-2.5">מספר רכב</th>
                      <th className="px-3 py-2.5">כניסה</th>
                      <th className="px-3 py-2.5">יציאה</th>
                      <th className="px-3 py-2.5">סוג</th>
                      <th className="px-3 py-2.5">תשלום</th>
                      <th className="px-3 py-2.5">אמצעי</th>
                      <th className="px-3 py-2.5">מבצע</th>
                      <th className="px-3 py-2.5">הפסד משוער</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {activeLot.history
                      .filter((h) => (historyFilter === "regular" ? !h.cleanup : historyFilter === "exceptions" ? Boolean(h.cleanup) : true))
                      .map((h) => (
                        <tr key={h.id}>
                          <td className="tabular-nums px-3 py-3 font-extrabold text-stone-900">{h.plate}</td>
                          <td className="tabular-nums px-3 py-3 text-stone-600">{formatDateTimeIL(h.entry_time)}</td>
                          <td className="tabular-nums px-3 py-3 text-stone-600">{formatDateTimeIL(h.exit_time)}</td>
                          <td className="px-3 py-3">
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-extrabold ${
                                h.cleanup ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"
                              }`}
                            >
                              {h.reason}
                            </span>
                          </td>
                          <td className="tabular-nums px-3 py-3 font-extrabold">{formatCurrency(h.amount)}</td>
                          <td className="px-3 py-3 font-bold text-stone-700">
                            {h.paymentMethod === "free"
                              ? "חינם"
                              : h.paymentMethod === "zero_override"
                              ? "פטור (0 ₪)"
                              : PAYMENT_LABELS[h.paymentMethod] || "—"}
                          </td>
                          <td className="px-3 py-3 font-bold text-stone-700">{h.operator || "—"}</td>
                          <td className="tabular-nums px-3 py-3 font-extrabold text-amber-800">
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
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-700">
                  <input
                    type="checkbox"
                    checked={statsSendEmail}
                    onChange={(e) => setStatsSendEmail(e.target.checked)}
                    className="h-4 w-4 accent-emerald-800"
                  />
                  <span>שלח דוח גם במייל</span>
                </label>
                <button
                  type="button"
                  onClick={() => openReportViewer(statsReport.title, statsReport.subject, statsReport.text, statsSendEmail)}
                  className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  הצג דוח
                </button>
              </div>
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
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-emerald-900">{formatCurrency(statsReport.totalRevenue)}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">יציאות רגילות</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-stone-900">{statsReport.regularCount}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">משך חנייה ממוצע</span>
                <p className="tabular-nums mt-1 text-lg font-extrabold text-stone-900">{formatDurationMinutes(statsReport.avgMinutes)}</p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <span className="text-[11px] font-bold text-stone-500">יציאות בזמן חינם</span>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-emerald-800">{statsReport.freePct}%</p>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 8. כוח אדם (מנהל) ==================== */}
        {activeTab === "staff" && isManager && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">ניהול רשימת עובדים מורשים</span>
              <h2 className="text-xl font-extrabold text-stone-900">עובדים מורשים ({activeLot.name})</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = String(newAuthorizedWorker || "").trim();
                  if (!clean) return;
                  if (activeLot.workers.includes(clean)) {
                    showToast("עובד/ת בשם זה כבר קיים/ת ברשימה", true);
                    return;
                  }
                  updateLotById(activeLot.id, (lot) => ({ ...lot, workers: [...lot.workers, clean] }), true);
                  setNewAuthorizedWorker("");
                  showToast(`העובד/ת ${clean} נוסף/ה לרשימה`);
                }}
                className="mt-4 flex gap-2"
              >
                <input
                  type="text"
                  value={newAuthorizedWorker}
                  onChange={(e) => setNewAuthorizedWorker(e.target.value)}
                  placeholder="הזן שם עובד/ת חדש/ה"
                  className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs font-bold"
                />
                <button type="submit" className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700">
                  הוסף עובד
                </button>
              </form>

              <div className="mt-4 space-y-2">
                {activeLot.workers.map((w, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs">
                    <span className="font-extrabold text-stone-900">{w}</span>
                    <button
                      type="button"
                      onClick={() => {
                        updateLotById(
                          activeLot.id,
                          (lot) => ({ ...lot, workers: lot.workers.filter((_, i) => i !== idx) }),
                          true
                        );
                        showToast(`העובד/ת ${w} הוסר/ה מהרשימה`);
                      }}
                      className="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-bold text-red-700 hover:bg-red-50"
                    >
                      הסר
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">בקרת נוכחות</span>
              <h2 className="text-xl font-extrabold text-stone-900">ניהול משמרות פתוחות כעת</h2>
              <div className="mt-4 space-y-2.5">
                {openShifts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50 py-6 text-center text-xs font-bold text-stone-500">
                    אין כרגע משמרות פתוחות.
                  </div>
                ) : (
                  openShifts.map((s) => {
                    const mins = Math.max(1, Math.round((nowTick - new Date(s.start_time)) / 60000));
                    return (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs">
                        <div>
                          <p className="text-sm font-extrabold text-stone-900">{s.worker_name}</p>
                          <p className="tabular-nums text-stone-600">
                            כניסה: {formatDateTimeIL(s.start_time)} ({formatDurationMinutes(mins)})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nowIso = new Date().toISOString();
                            updateLotById(
                              activeLot.id,
                              (lot) => ({
                                ...lot,
                                shifts: lot.shifts.map((sh) =>
                                  sh.id === s.id
                                    ? {
                                        ...sh,
                                        end_time: nowIso,
                                        durationMinutes: Math.max(1, Math.round((new Date(nowIso) - new Date(sh.start_time)) / 60000)),
                                      }
                                    : sh
                                ),
                              }),
                              true
                            );
                            if (localWorkerShift && localWorkerShift.id === s.id) setLocalWorkerShift(null);
                            showToast(`משמרת של ${s.worker_name} נסגרה יזומה`);
                          }}
                          className="rounded-xl bg-stone-900 px-3.5 py-2 font-extrabold text-white hover:bg-stone-800"
                        >
                          סגור משמרת יזומה
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 9. דוחות (מנהל) ==================== */}
        {activeTab === "reports" && isManager && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">הכנסות, אמצעי תשלום וחריגים</span>
                  <h2 className="text-xl font-extrabold text-stone-900">דוח סיכום חניון לפי טווח תאריכים</h2>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-700">
                    <input
                      type="checkbox"
                      checked={lotReportSendEmail}
                      onChange={(e) => setLotReportSendEmail(e.target.checked)}
                      className="h-4 w-4 accent-emerald-800"
                    />
                    <span>שלח דוח גם במייל</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => openReportViewer(lotRangeReport.title, lotRangeReport.subject, lotRangeReport.text, lotReportSendEmail)}
                    className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    הצג דוח
                  </button>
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
                  <span className="text-[11px] font-bold text-amber-900">חריגים</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-amber-900">{lotRangeReport.exceptionCount}</p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <span className="text-[11px] font-bold text-amber-900">הפסד משוער</span>
                  <p className="tabular-nums mt-1 text-xl font-extrabold text-amber-900">{formatCurrency(lotRangeReport.loss)}</p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">צירוף לתלוש שכר</span>
                  <h2 className="text-xl font-extrabold text-stone-900">דוח שעות לעובד לפי טווח תאריכים</h2>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-700">
                    <input
                      type="checkbox"
                      checked={hoursReportSendEmail}
                      onChange={(e) => setHoursReportSendEmail(e.target.checked)}
                      className="h-4 w-4 accent-emerald-800"
                    />
                    <span>שלח דוח גם במייל</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => openReportViewer(hoursRangeReport.title, hoursRangeReport.subject, hoursRangeReport.text, hoursReportSendEmail)}
                    className="rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    הצג דוח
                  </button>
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
                    {[...new Set((activeLot.shifts || []).map((s) => s.worker_name).filter(Boolean))].map((w) => (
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
            </div>
          </div>
        )}

        {/* ==================== 10. הגדרות (מנהל — ניהול רשת חניונים + חיבור + Magic Link) ==================== */}
        {activeTab === "settings" && isManager && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-emerald-300 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">ניהול רשת חניונים וחיבור Google Sheets</span>
                  <h2 className="text-xl font-extrabold text-stone-900">חניונים מנוהלים, חיבור ענן וקישור לעובדים</h2>
                  <p className="mt-1 text-xs text-stone-500">כל חניון עצמאי לחלוטין בהגדרות ובגיליון שלו. לחץ על קישור התקנה מהיר כדי לחבר עובדים תוך שניות.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => pullLotGet(activeLot, false)}
                    className="rounded-xl border border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100"
                  >
                    בדוק חיבור וסנכרן כעת
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cfgPayload = btoa(
                        unescape(
                          encodeURIComponent(
                            JSON.stringify({
                              lotName: activeLot.name,
                              url: activeLot.sheetsUrl,
                              pass: activeLot.sheetsPassword,
                            })
                          )
                        )
                      );
                      const baseUrl = `${window.location.origin}${window.location.pathname}`;
                      const magicUrl = `${baseUrl}?cfg=${cfgPayload}`;
                      copyTextFallback(magicUrl);
                      showToast(`קישור התקנה מהיר עבור "${activeLot.name}" הועתק ללוח!`);
                    }}
                    className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    📋 העתק קישור התקנה מהיר לעובדים
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {appData.lots.map((l) => {
                  const isCurrent = l.id === activeLot.id;
                  return (
                    <div
                      key={l.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border ${
                        isCurrent ? "border-emerald-600 bg-emerald-50/70" : "border-stone-200 bg-stone-50"
                      } p-3.5 text-xs`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-stone-900">{l.name}</span>
                          {isCurrent && (
                            <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-[10px] font-extrabold text-white">
                              חניון פעיל כעת
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-stone-600">
                          תפוסה: <strong>{l.activeCars.length} / {l.settings.totalSpots}</strong> · עובדים: {l.workers.length}
                        </p>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppData((prev) => ({ ...prev, activeLotId: l.id }));
                            showToast(`עברת לניהול: ${l.name}`);
                          }}
                          className="rounded-xl bg-stone-900 px-3 py-1.5 font-extrabold text-white hover:bg-stone-800"
                        >
                          עבור לחניון
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* עריכת חיבור Google Sheets של החניון הפעיל */}
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                <span className="block text-xs font-extrabold text-emerald-950">
                  חיבור Google Sheets לחניון הפעיל: {activeLot.name}
                </span>
                <div className="mt-3 grid gap-3 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-bold text-stone-700">Google Apps Script Web App URL</label>
                    <input
                      type="url"
                      dir="ltr"
                      value={lotUrlDraft}
                      onChange={(e) => setLotUrlDraft(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-bold text-stone-700">סיסמת גישה לגיליון</label>
                    <input
                      type="password"
                      dir="ltr"
                      value={lotPassDraft}
                      onChange={(e) => setLotPassDraft(e.target.value)}
                      placeholder="••••"
                      className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...activeLot, sheetsUrl: lotUrlDraft.trim(), sheetsPassword: lotPassDraft.trim() };
                        updateLotById(activeLot.id, () => updated, false);
                        if (updated.sheetsUrl) pullLotGet(updated, false);
                        else showToast("כתובת החיבור עודכנה");
                      }}
                      className="w-full rounded-xl bg-emerald-800 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                    >
                      עדכן חיבור
                    </button>
                  </div>
                </div>
              </div>

              {/* הוספת חניון חדש */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = newLotName.trim();
                  const url = newLotUrl.trim();
                  if (!name || !url) {
                    showToast("יש להזין שם חניון וכתובת Google Sheets URL", true);
                    return;
                  }
                  const created = createLotObject(`lot_${Date.now()}`, name, url, newLotPass.trim());
                  setAppData((prev) => ({
                    ...prev,
                    activeLotId: created.id,
                    lots: [...prev.lots, created],
                  }));
                  setNewLotName("");
                  setNewLotUrl("");
                  setNewLotPass("");
                  pullLotGet(created, false);
                }}
                className="mt-4 rounded-2xl border border-stone-200 bg-stone-50/80 p-4"
              >
                <span className="block text-xs font-extrabold text-stone-800">+ הוסף חניון חדש לרשת</span>
                <div className="mt-3 grid gap-3 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-stone-700">שם החניון</label>
                    <input
                      type="text"
                      value={newLotName}
                      onChange={(e) => setNewLotName(e.target.value)}
                      placeholder="למשל: חניון דרום"
                      className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-bold text-stone-700">כתובת Google Sheets URL</label>
                    <input
                      type="url"
                      dir="ltr"
                      value={newLotUrl}
                      onChange={(e) => setNewLotUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-stone-700">סיסמת גיליון</label>
                    <input
                      type="password"
                      dir="ltr"
                      value={newLotPass}
                      onChange={(e) => setNewLotPass(e.target.value)}
                      placeholder="••••"
                      className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button type="submit" className="w-full rounded-xl bg-stone-900 px-3 py-2 text-xs font-extrabold text-white hover:bg-stone-800">
                      הוסף והתחבר
                    </button>
                  </div>
                </div>
              </form>
            </div>

            {/* אבטחה וקוד סודי לחניון הפעיל */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">אבטחה וגישה — {activeLot.name}</span>
              <h2 className="text-xl font-extrabold text-stone-900">קוד סודי וסיסמת PIN למנהל</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-bold text-stone-700">מספר רכב סודי למנהל</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={secretPlateDraft}
                    onChange={(e) => setSecretPlateDraft(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-bold text-stone-700">סיסמת PIN למנהל</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    onClick={() => {
                      updateLotById(
                        activeLot.id,
                        (lot) => ({
                          ...lot,
                          settings: {
                            ...lot.settings,
                            secretPlate: normalizePlate(secretPlateDraft) || "99999999",
                            managerPin: String(pinDraft || "1234").trim(),
                          },
                        }),
                        true
                      );
                      showToast("הגדרות האבטחה נשמרו לחניון זה");
                    }}
                    className="w-full rounded-xl bg-stone-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    שמור וסנכרן מיידית
                  </button>
                </div>
              </div>
            </div>

            {/* אמצעי תשלום וברירת מחדל לחניון הפעיל */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">גמישות מלאה ברמת חניון — {activeLot.name}</span>
              <h2 className="text-xl font-extrabold text-stone-900">אמצעי תשלום פעילים וברירת מחדל לעובדים</h2>
              <div className="mt-4 grid gap-4 md:grid-cols-2 text-xs">
                <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
                  <span className="block font-extrabold text-stone-800">אמצעי תשלום פעילים בחניון</span>
                  <div className="mt-3 space-y-2">
                    {["credit", "bit", "cash"].map((m) => (
                      <label key={m} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 font-bold">
                        <input
                          type="checkbox"
                          checked={enabledPaymentsDraft.includes(m)}
                          onChange={(e) => {
                            if (!e.target.checked && enabledPaymentsDraft.length === 1) {
                              showToast("חובה להשאיר לפחות אמצעי תשלום אחד פעיל", true);
                              return;
                            }
                            const next = e.target.checked
                              ? [...enabledPaymentsDraft, m]
                              : enabledPaymentsDraft.filter((x) => x !== m);
                            setEnabledPaymentsDraft(next);
                            if (!next.includes(defaultPaymentDraft)) setDefaultPaymentDraft(next[0]);
                          }}
                          className="h-4 w-4 accent-emerald-800"
                        />
                        <span>{PAYMENT_LABELS[m]}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <span className="block font-extrabold text-emerald-950">ברירת מחדל שתסומן לעובדים ביציאה</span>
                  <div className="mt-3 space-y-2">
                    {enabledPaymentsDraft.map((m) => (
                      <label key={m} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 font-bold">
                        <input
                          type="radio"
                          checked={defaultPaymentDraft === m}
                          onChange={() => setDefaultPaymentDraft(m)}
                          className="h-4 w-4 accent-emerald-800"
                        />
                        <span>{PAYMENT_LABELS[m]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    updateLotById(
                      activeLot.id,
                      (lot) => ({
                        ...lot,
                        settings: {
                          ...lot.settings,
                          enabledPayments: enabledPaymentsDraft,
                          defaultPayment: defaultPaymentDraft,
                        },
                      }),
                      true
                    );
                    showToast("הגדרות אמצעי התשלום נשמרו לחניון זה");
                  }}
                  className="rounded-xl bg-emerald-800 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  שמור הגדרות תשלום
                </button>
              </div>
            </div>

            {/* הגדרות שליחה במייל לחניון הפעיל */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-emerald-800">הגדרות דיוור — {activeLot.name}</span>
              <h2 className="text-xl font-extrabold text-stone-900">הגדרות שליחה במייל</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-bold text-stone-700">כתובת מייל יעד לדוחות</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={emailDraft}
                    onChange={(e) => setEmailDraft(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-bold text-stone-700">כותרת המייל לדוחות</label>
                  <input
                    type="text"
                    value={subjectDraft}
                    onChange={(e) => setSubjectDraft(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    onClick={() => {
                      updateLotById(
                        activeLot.id,
                        (lot) => ({
                          ...lot,
                          settings: {
                            ...lot.settings,
                            reportEmail: emailDraft.trim(),
                            reportSubject: subjectDraft.trim(),
                          },
                        }),
                        true
                      );
                      showToast("הגדרות המייל נשמרו לחניון זה");
                    }}
                    className="w-full rounded-xl bg-stone-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-stone-800"
                  >
                    שמור הגדרות מייל
                  </button>
                </div>
              </div>
            </div>

            {/* איפוס סלקטיבי מבוקר */}
            <div className="rounded-3xl border border-red-200 bg-white p-6 shadow-2xs">
              <span className="text-[11px] font-bold text-red-700">ניהול מחזור חיים ונתונים</span>
              <h2 className="text-xl font-extrabold text-stone-900">איפוס נתונים סלקטיבי מבוקר ({activeLot.name})</h2>
              <p className="mt-1 text-xs text-stone-500">עדכוני גרסה לעולם אינם מוחקים היסטוריה אוטומטית. כאן תוכל לאפס רק את החלק שתבחר:</p>
              <div className="mt-4 space-y-2.5 text-xs">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 font-bold text-stone-800">
                  <input
                    type="checkbox"
                    checked={resetParkingChecked}
                    onChange={(e) => setResetParkingChecked(e.target.checked)}
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>איפוס היסטוריית חניות ונתוני חניון (שומר מחירון והגדרות)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 font-bold text-stone-800">
                  <input
                    type="checkbox"
                    checked={resetShiftsChecked}
                    onChange={(e) => setResetShiftsChecked(e.target.checked)}
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>איפוס היסטוריית משמרות עובדים (שומר את רשימת העובדים המורשים)</span>
                </label>
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (!resetParkingChecked && !resetShiftsChecked) {
                      showToast("יש לסמן לפחות אפשרות אחת לאיפוס", true);
                      return;
                    }
                    setShowSelectiveResetModal(true);
                  }}
                  className="rounded-xl bg-red-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-red-800"
                >
                  איפוס נתונים שנבחרו
                </button>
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
            <form onSubmit={handlePinSubmit} autoComplete="off" className="mt-4 space-y-3">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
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

      {/* מודאל סיכום חנייה קופץ ביציאת רכב */}
      {exitModalContext && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <span className="text-[11px] font-bold text-emerald-800">אישור יציאת רכב ותשלום</span>
                <h2 className="text-lg font-extrabold text-stone-900">סיכום חנייה — רכב {exitModalContext.plate}</h2>
              </div>
              <button type="button" onClick={() => setExitModalContext(null)} className="rounded-lg p-1 text-stone-400 hover:bg-stone-100">
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs">
              {exitModalContext.mins >= 1440 && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 font-extrabold text-red-800">
                  ⚠️ שים לב: הרכב חנה בחניון מעל 24 שעות
                </div>
              )}
              <div className="space-y-1.5 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                <div className="flex justify-between">
                  <span className="text-stone-500">שעת כניסה:</span>
                  <strong className="tabular-nums">{formatDateTimeIL(exitModalContext.entryTime)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500">שעת יציאה:</span>
                  <strong className="tabular-nums">{formatDateTimeIL(exitModalContext.exitTime)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500">משך שהייה:</span>
                  <strong className="tabular-nums">{formatDurationMinutes(exitModalContext.mins)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500">מבצע הפעולה:</span>
                  <strong>{exitModalContext.operator}</strong>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-emerald-900 px-4 py-3 text-white">
                <span className="font-bold text-emerald-100">סה"כ לתשלום:</span>
                <span className="tabular-nums text-2xl font-extrabold">{formatCurrency(exitModalContext.amount)}</span>
              </div>
            </div>

            {exitModalContext.amount > 0 && !zeroExitSafetyChecked && (
              <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                <span className="block text-xs font-extrabold text-stone-800">בחר אמצעי תשלום (בחירה יחידה):</span>
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(activeLot.settings.enabledPayments.length ? activeLot.settings.enabledPayments : ["credit"]).map((m) => (
                    <label
                      key={m}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-extrabold text-stone-900"
                    >
                      <input
                        type="radio"
                        checked={selectedPaymentMethod === m}
                        onChange={() => setSelectedPaymentMethod(m)}
                        className="h-4 w-4 accent-emerald-800"
                      />
                      <span>{PAYMENT_LABELS[m]}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4">
              <button
                type="button"
                onClick={confirmExitFromModal}
                className={`w-full rounded-xl ${
                  exitModalContext.amount > 0 && zeroExitSafetyChecked
                    ? "bg-amber-700 hover:bg-amber-800"
                    : "bg-emerald-800 hover:bg-emerald-700"
                } px-4 py-3 text-sm font-extrabold text-white`}
              >
                {exitModalContext.amount === 0
                  ? "אשר יציאה (חינם — בזמן חסד)"
                  : zeroExitSafetyChecked
                  ? "אשר יציאה בסכום 0 ₪ (חריג לניטור)"
                  : `אשר יציאה ותשלום (${formatCurrency(exitModalContext.amount)})`}
              </button>
            </div>

            {exitModalContext.amount > 0 && (
              <div className="mt-3.5 border-t border-stone-200 pt-3">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs font-extrabold text-amber-950">
                  <input
                    type="checkbox"
                    checked={zeroExitSafetyChecked}
                    onChange={(e) => setZeroExitSafetyChecked(e.target.checked)}
                    className="h-4 w-4 accent-amber-700"
                  />
                  <span>שחרר רכב זה ללא חיוב (סכום 0 ₪ — יתועד כחריג)</span>
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {/* מודאל אישור איפוס סלקטיבי */}
      {showSelectiveResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-6 shadow-2xl">
            <span className="rounded-xl bg-red-100 px-3 py-1 text-xs font-extrabold text-red-800">אישור מחיקת נתונים</span>
            <h2 className="mt-3 text-lg font-extrabold text-stone-900">האם לבצע איפוס לנתונים שנבחרו?</h2>
            <p className="mt-2 text-xs leading-relaxed text-stone-600">
              {resetParkingChecked && "• היסטוריית חניות, רכבים חונים וחריגים\n"}
              {resetShiftsChecked && "• היסטוריית משמרות עובדים (רשימת העובדים תישמר)"}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  updateLotById(
                    activeLot.id,
                    (lot) => ({
                      ...lot,
                      activeCars: resetParkingChecked ? [] : lot.activeCars,
                      history: resetParkingChecked ? [] : lot.history,
                      shifts: resetShiftsChecked ? [] : lot.shifts,
                    }),
                    true
                  );
                  if (resetShiftsChecked) setLocalWorkerShift(null);
                  setResetParkingChecked(false);
                  setResetShiftsChecked(false);
                  setShowSelectiveResetModal(false);
                  showToast("האיפוס הסלקטיבי בוצע וסונכרן");
                }}
                className="flex-1 rounded-xl bg-red-700 px-4 py-3 text-xs font-extrabold text-white hover:bg-red-800"
              >
                כן, בצע איפוס כעת
              </button>
              <button
                type="button"
                onClick={() => setShowSelectiveResetModal(false)}
                className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-xs font-bold text-stone-700"
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}

      {/* חלונית צפייה בדוח על הטלפון */}
      {reportViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <span className="text-[11px] font-bold text-emerald-800">תצוגת דוח מפורטת</span>
                <h2 className="text-lg font-extrabold text-stone-900">{reportViewer.title}</h2>
              </div>
              <button type="button" onClick={() => setReportViewer(null)} className="rounded-lg p-1 text-stone-400 hover:bg-stone-100">
                ✕
              </button>
            </div>
            <pre className="tabular-nums mt-4 flex-1 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs leading-relaxed text-stone-900">
              {reportViewer.text}
            </pre>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  copyTextFallback(reportViewer.text);
                  showToast("הדוח הועתק ללוח");
                }}
                className="flex-1 rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
              >
                העתק דוח ללוח
              </button>
              <button
                type="button"
                onClick={() => setReportViewer(null)}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
              >
                סגור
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
