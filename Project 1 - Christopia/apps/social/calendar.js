export const WEEKDAY_LABELS = [
  { short: "Sun", full: "Sunday" },
  { short: "Mon", full: "Monday" },
  { short: "Tue", full: "Tuesday" },
  { short: "Wed", full: "Wednesday" },
  { short: "Thu", full: "Thursday" },
  { short: "Fri", full: "Friday" },
  { short: "Sat", full: "Saturday" },
];

export const RSVP_OPTIONS = [
  { value: "going", label: "Going" },
  { value: "maybe", label: "Maybe" },
  { value: "declined", label: "Declined" },
];

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatDayKey(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function parseDayKey(dayKey) {
  if (typeof dayKey !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  const check = new Date(year, monthIndex, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== monthIndex ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex, day };
}

export function getTodayDayKey() {
  const now = new Date();
  return formatDayKey(now.getFullYear(), now.getMonth(), now.getDate());
}

export function normalizeEventDateValue(rawDate) {
  if (typeof rawDate !== "string") return "";
  const trimmed = rawDate.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    return parsed ? formatDayKey(parsed.year, parsed.monthIndex, parsed.day) : "";
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

export function toLocalDayKey(dateStr) {
  if (typeof dateStr !== "string" || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    return parsed ? formatDayKey(parsed.year, parsed.monthIndex, parsed.day) : "";
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return formatDayKey(d.getFullYear(), d.getMonth(), d.getDate());
}

export function shiftDayKey(dayKey, deltaDays) {
  const parsed = parseDayKey(dayKey);
  if (!parsed) return getTodayDayKey();
  const d = new Date(parsed.year, parsed.monthIndex, parsed.day + deltaDays);
  return formatDayKey(d.getFullYear(), d.getMonth(), d.getDate());
}

export function shiftMonth(year, monthIndex, deltaMonths) {
  const d = new Date(year, monthIndex + deltaMonths, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

export function formatMonthTitle(year, monthIndex) {
  const d = new Date(year, monthIndex, 1);
  try {
    return d.toLocaleString(undefined, { month: "long", year: "numeric" });
  } catch {
    return `${year}-${pad2(monthIndex + 1)}`;
  }
}

export function formatDayHeading(dayKey) {
  const parsed = parseDayKey(dayKey);
  if (!parsed) return dayKey || "";
  const d = new Date(parsed.year, parsed.monthIndex, parsed.day);
  try {
    return d.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return dayKey;
  }
}

export function buildMonthGridDays(year, monthIndex) {
  const first = new Date(year, monthIndex, 1);
  const startWeekday = first.getDay();
  const days = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(year, monthIndex, 1 - startWeekday + i);
    const y = d.getFullYear();
    const m = d.getMonth();
    const day = d.getDate();
    days.push({
      dayKey: formatDayKey(y, m, day),
      year: y,
      monthIndex: m,
      day,
      weekday: d.getDay(),
      inMonth: y === year && m === monthIndex,
    });
  }
  return days;
}

export function formatTimestamp(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function formatEventDate(dateStr) {
  if (typeof dateStr !== "string" || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    if (!parsed) return dateStr;
    const d = new Date(parsed.year, parsed.monthIndex, parsed.day);
    try {
      return d.toLocaleDateString(undefined, {
        dateStyle: "medium",
      });
    } catch {
      return formatDayKey(parsed.year, parsed.monthIndex, parsed.day);
    }
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return dateStr;
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return dateStr;
  }
}
