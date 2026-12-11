type BusyRange = { start: string; end: string; source: string };

type AvailabilityResponse = {
  calendarsConnected: boolean;
  connected: { airbnb: boolean; vrbo: boolean };
  busy: BusyRange[];
  nightlyRate: number;
  warnings: string[];
};

const MAX_MONTHS_AHEAD = 18;
const PHONE_DISPLAY = "(425) 941-9563";
const PHONE_TEL = "tel:+14259419563";
const PHONE_SMS = "sms:+14259419563";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = [
  { short: "Su", full: "Sunday" },
  { short: "Mo", full: "Monday" },
  { short: "Tu", full: "Tuesday" },
  { short: "We", full: "Wednesday" },
  { short: "Th", full: "Thursday" },
  { short: "Fr", full: "Friday" },
  { short: "Sa", full: "Saturday" },
];

function localTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toISODate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addMonths(year: number, monthIndex: number, delta: number): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + delta;
  return {
    year: Math.floor(total / 12),
    monthIndex: ((total % 12) + 12) % 12,
  };
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function firstWeekdaySundayZero(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
}

// A night d is booked when start <= d < end (end is the exclusive checkout day).
function isDateBooked(iso: string, busy: BusyRange[]): boolean {
  return busy.some((range) => iso >= range.start && iso < range.end);
}

function setFallbackStatus(statusEl: HTMLElement, state: "offline" | "error", leadText: string) {
  statusEl.dataset.state = state;
  statusEl.replaceChildren();

  const wrap = document.createElement("span");
  wrap.append(document.createTextNode(`${leadText} Please `));

  const callLink = document.createElement("a");
  callLink.href = PHONE_TEL;
  callLink.textContent = "call";

  const smsLink = document.createElement("a");
  smsLink.href = PHONE_SMS;
  smsLink.textContent = "text Matt";

  wrap.append(
    callLink,
    document.createTextNode(" or "),
    smsLink,
    document.createTextNode(` at ${PHONE_DISPLAY} to check open dates.`),
  );
  statusEl.append(wrap);
}

export function initAvailabilityCalendar(root: HTMLElement) {
  const statusEl = root.querySelector<HTMLElement>("[data-calendar-status]");
  const rateEl = root.querySelector<HTMLElement>("[data-rate]");
  const monthsEl = root.querySelector<HTMLElement>("[data-calendar-months]");
  const prevBtn = root.querySelector<HTMLButtonElement>("[data-calendar-prev]");
  const nextBtn = root.querySelector<HTMLButtonElement>("[data-calendar-next]");
  const rangeLabelEl = root.querySelector<HTMLElement>("[data-calendar-range]");

  if (!statusEl || !monthsEl || !prevBtn || !nextBtn) return;

  const today = localTodayISO();
  const baseYear = Number(today.slice(0, 4));
  const baseMonth = Number(today.slice(5, 7)) - 1;
  let offsetMonths = 0;

  let busyRanges: BusyRange[] = [];

  const twoMonthQuery = window.matchMedia("(min-width: 900px)");

  function setStatus(kind: "ok" | "offline" | "error", message: string) {
    statusEl!.dataset.state = kind;
    statusEl!.textContent = message;
  }

  function buildMonthEl(year: number, monthIndex: number): HTMLElement {
    const monthName = MONTH_NAMES[monthIndex];
    const headingText = `${monthName} ${year}`;

    const monthWrap = document.createElement("div");
    monthWrap.className = "cal-month";
    monthWrap.dataset.month = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

    const title = document.createElement("h3");
    title.className = "cal-month__title";
    title.textContent = headingText;
    monthWrap.append(title);

    const grid = document.createElement("div");
    grid.className = "cal-grid";
    grid.setAttribute("role", "grid");
    grid.setAttribute("aria-label", `${headingText} availability`);

    const headerRow = document.createElement("div");
    headerRow.className = "cal-row cal-row--head";
    headerRow.setAttribute("role", "row");

    for (const day of WEEKDAYS) {
      const cell = document.createElement("div");
      cell.className = "cal-weekday";
      cell.setAttribute("role", "columnheader");
      cell.setAttribute("aria-label", day.full);
      cell.textContent = day.short;
      headerRow.append(cell);
    }
    grid.append(headerRow);

    const totalDays = daysInMonth(year, monthIndex);
    const leadingBlanks = firstWeekdaySundayZero(year, monthIndex);
    const totalSlots = Math.ceil((leadingBlanks + totalDays) / 7) * 7;

    for (let slot = 0; slot < totalSlots; slot += 7) {
      const weekRow = document.createElement("div");
      weekRow.className = "cal-row";
      weekRow.setAttribute("role", "row");

      for (let col = 0; col < 7; col++) {
        const dayNum = slot + col - leadingBlanks + 1;
        const cell = document.createElement("div");
        cell.setAttribute("role", "gridcell");

        if (dayNum < 1 || dayNum > totalDays) {
          cell.className = "cal-day cal-day--empty";
          cell.setAttribute("aria-hidden", "true");
          weekRow.append(cell);
          continue;
        }

        const iso = toISODate(year, monthIndex, dayNum);
        const isPast = iso < today;
        const isToday = iso === today;
        const isBooked = isDateBooked(iso, busyRanges);

        cell.className = "cal-day";
        cell.dataset.date = iso;
        cell.dataset.booked = isBooked ? "true" : "false";
        cell.dataset.past = isPast ? "true" : "false";

        if (isPast) {
          cell.classList.add("cal-day--past");
        }
        if (isBooked) {
          cell.classList.add("cal-day--booked");
        } else if (!isPast) {
          cell.classList.add("cal-day--available");
        }
        if (isToday) {
          cell.classList.add("cal-day--today");
          cell.dataset.today = "true";
          cell.setAttribute("aria-current", "date");
        }

        const numSpan = document.createElement("span");
        numSpan.className = "cal-day__num";
        numSpan.setAttribute("aria-hidden", "true");
        numSpan.textContent = String(dayNum);

        const stateLabel = isBooked ? "booked" : isPast ? "past" : "available";
        const todayNote = isToday ? ", today" : "";
        const srSpan = document.createElement("span");
        srSpan.className = "sr-only";
        srSpan.textContent = `${monthName} ${dayNum}, ${year}${todayNote} — ${stateLabel}`;

        cell.append(numSpan, srSpan);
        weekRow.append(cell);
      }

      grid.append(weekRow);
    }

    monthWrap.append(grid);
    return monthWrap;
  }

  function render() {
    const visibleCount = twoMonthQuery.matches ? 2 : 1;
    const first = addMonths(baseYear, baseMonth, offsetMonths);
    const second = addMonths(baseYear, baseMonth, offsetMonths + 1);

    monthsEl!.replaceChildren(buildMonthEl(first.year, first.monthIndex));
    if (visibleCount === 2) {
      monthsEl!.append(buildMonthEl(second.year, second.monthIndex));
    }

    prevBtn!.disabled = offsetMonths <= 0;
    nextBtn!.disabled = offsetMonths >= MAX_MONTHS_AHEAD;

    if (rangeLabelEl) {
      if (visibleCount === 2) {
        const leftLabel =
          first.year === second.year
            ? MONTH_NAMES[first.monthIndex]
            : `${MONTH_NAMES[first.monthIndex]} ${first.year}`;
        rangeLabelEl.textContent = `${leftLabel} – ${MONTH_NAMES[second.monthIndex]} ${second.year}`;
      } else {
        rangeLabelEl.textContent = `${MONTH_NAMES[first.monthIndex]} ${first.year}`;
      }
    }
  }

  prevBtn.addEventListener("click", () => {
    if (offsetMonths > 0) {
      offsetMonths -= 1;
      render();
    }
  });

  nextBtn.addEventListener("click", () => {
    if (offsetMonths < MAX_MONTHS_AHEAD) {
      offsetMonths += 1;
      render();
    }
  });

  twoMonthQuery.addEventListener("change", render);

  // Render initial calendar structure immediately while availability loads
  render();

  async function loadAvailability() {
    setStatus("ok", "Checking live availability…");
    try {
      const res = await fetch("/api/availability");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AvailabilityResponse;

      busyRanges = Array.isArray(data.busy) ? data.busy : [];
      if (rateEl && typeof data.nightlyRate === "number" && data.nightlyRate > 0) {
        rateEl.textContent = `$${data.nightlyRate}`;
      }

      if (!data.calendarsConnected) {
        setFallbackStatus(
          statusEl!,
          "offline",
          "Live calendar sync is temporarily unavailable.",
        );
      } else if (data.warnings?.length) {
        const parts = [
          data.connected.airbnb ? "Airbnb" : null,
          data.connected.vrbo ? "VRBO" : null,
        ]
          .filter(Boolean)
          .join(" & ");
        setStatus(
          "offline",
          `Live availability synced with ${parts} — some updates may be momentarily delayed.`,
        );
      } else {
        const parts = [
          data.connected.airbnb ? "Airbnb" : null,
          data.connected.vrbo ? "VRBO" : null,
        ]
          .filter(Boolean)
          .join(" & ");
        if (data.connected.airbnb && data.connected.vrbo) {
          setStatus("ok", "Live availability synced with Airbnb & VRBO");
        } else {
          setStatus(
            "ok",
            `Live availability synced with ${parts} — check with Matt to confirm dates.`,
          );
        }
      }
    } catch {
      setFallbackStatus(
        statusEl!,
        "error",
        "Couldn’t load live availability right now.",
      );
    }

    render();
  }

  void loadAvailability();
}
