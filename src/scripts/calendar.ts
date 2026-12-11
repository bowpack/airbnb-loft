type BusyRange = { start: string; end: string; source: string };

type AvailabilityResponse = {
  calendarsConnected: boolean;
  connected: { airbnb: boolean; vrbo: boolean };
  busy: BusyRange[];
  nightlyRate: number;
  warnings: string[];
};

const DEFAULT_NIGHTLY_RATE = 99;
const MIN_NIGHTS = 3;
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

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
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

// Valid stay span requires checkOut > checkIn and every night d in [checkIn, checkOut) open and not past.
function spanHasConflict(checkIn: string, checkOut: string, busy: BusyRange[], today: string): boolean {
  if (checkOut <= checkIn) return true;
  const [y, m, d] = checkIn.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  while (true) {
    const iso = cur.toISOString().slice(0, 10);
    if (iso >= checkOut) break;
    if (iso < today || isDateBooked(iso, busy)) return true;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return false;
}

function nightsBetween(checkIn: string, checkOut: string): number {
  const a = new Date(`${checkIn}T12:00:00Z`);
  const b = new Date(`${checkOut}T12:00:00Z`);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function formatShortDate(iso: string, includeYear = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  return includeYear ? `${SHORT_MONTHS[m - 1]} ${d}, ${y}` : `${SHORT_MONTHS[m - 1]} ${d}`;
}

function formatDateRange(checkIn: string, checkOut: string): string {
  const y1 = checkIn.slice(0, 4);
  const y2 = checkOut.slice(0, 4);
  const crossYear = y1 !== y2;
  return `${formatShortDate(checkIn, crossYear)} – ${formatShortDate(checkOut, crossYear)}`;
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
  const tallyEl = root.querySelector<HTMLElement>("[data-calendar-tally]");
  const prevBtn = root.querySelector<HTMLButtonElement>("[data-calendar-prev]");
  const nextBtn = root.querySelector<HTMLButtonElement>("[data-calendar-next]");
  const rangeLabelEl = root.querySelector<HTMLElement>("[data-calendar-range]");

  if (!statusEl || !monthsEl || !prevBtn || !nextBtn) return;

  const today = localTodayISO();
  const baseYear = Number(today.slice(0, 4));
  const baseMonth = Number(today.slice(5, 7)) - 1;
  let offsetMonths = 0;

  let busyRanges: BusyRange[] = [];
  let nightlyRate = DEFAULT_NIGHTLY_RATE;
  let checkIn: string | null = null;
  let checkOut: string | null = null;
  let hoverDate: string | null = null;
  let feedbackMessage: string | null = null;

  const twoMonthQuery = window.matchMedia("(min-width: 900px)");
  const finePointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");

  function setStatus(kind: "ok" | "offline" | "error", message: string) {
    statusEl!.dataset.state = kind;
    statusEl!.textContent = message;
  }

  function clearSelection() {
    checkIn = null;
    checkOut = null;
    hoverDate = null;
    feedbackMessage = null;
    render();
  }

  function handleDayClick(iso: string) {
    const isPast = iso < today;
    const isBooked = isDateBooked(iso, busyRanges);

    if (isPast) return;

    const selectingCheckOut = Boolean(checkIn && !checkOut);

    if (!selectingCheckOut) {
      // Starting fresh (either nothing selected or a complete range already selected)
      if (isBooked) return;
      checkIn = iso;
      checkOut = null;
      hoverDate = null;
      feedbackMessage = null;
      render();
      return;
    }

    // Selecting check-out while checkIn is set
    if (iso <= checkIn!) {
      if (isBooked) return;
      checkIn = iso;
      checkOut = null;
      hoverDate = null;
      feedbackMessage = null;
      render();
      return;
    }

    // Later than checkIn: enforce minimum stay first, then check booked overlap in [checkIn, iso)
    const nights = nightsBetween(checkIn!, iso);
    if (nights < MIN_NIGHTS) {
      feedbackMessage = `Minimum stay is ${MIN_NIGHTS} nights — please choose a check-out at least ${MIN_NIGHTS} nights after check-in.`;
      hoverDate = null;
      render();
      return;
    }

    if (spanHasConflict(checkIn!, iso, busyRanges, today)) {
      feedbackMessage = "Those dates include booked nights. Please pick another range.";
      hoverDate = null;
      render();
      return;
    }

    checkOut = iso;
    hoverDate = null;
    feedbackMessage = null;
    render();
  }

  function updateHoverPreview() {
    const buttons = monthsEl!.querySelectorAll<HTMLButtonElement>("button.cal-day[data-date]");
    const activePreviewEnd =
      checkIn &&
      !checkOut &&
      hoverDate &&
      hoverDate > checkIn &&
      nightsBetween(checkIn, hoverDate) >= MIN_NIGHTS &&
      !spanHasConflict(checkIn, hoverDate, busyRanges, today)
        ? hoverDate
        : null;

    for (const btn of buttons) {
      const iso = btn.dataset.date!;
      const inPreview = Boolean(activePreviewEnd && iso > checkIn! && iso <= activePreviewEnd);
      btn.classList.toggle("cal-day--preview", inPreview);
    }
  }

  function renderTally() {
    if (!tallyEl) return;

    if (!checkIn && !feedbackMessage) {
      tallyEl.hidden = true;
      tallyEl.replaceChildren();
      return;
    }

    tallyEl.hidden = false;
    tallyEl.replaceChildren();

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "cal-clear-btn";
    clearBtn.dataset.calendarClear = "";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", clearSelection);

    if (checkIn && checkOut) {
      const nights = nightsBetween(checkIn, checkOut);
      const total = nights * nightlyRate;
      const nightWord = nights === 1 ? "night" : "nights";

      tallyEl.dataset.tallyState = "ready";

      const info = document.createElement("div");
      info.className = "cal-tally__info";

      const rangeEl = document.createElement("p");
      rangeEl.className = "cal-tally__range";
      rangeEl.dataset.tallyRange = "";
      rangeEl.textContent = formatDateRange(checkIn, checkOut);

      const mathEl = document.createElement("p");
      mathEl.className = "cal-tally__math";
      mathEl.dataset.tallyMath = "";
      mathEl.append(
        document.createTextNode(`${nights} ${nightWord} × $${nightlyRate} = `),
      );
      const totalStrong = document.createElement("strong");
      totalStrong.className = "cal-tally__total";
      totalStrong.textContent = `$${total}`;
      mathEl.append(totalStrong);

      const noteEl = document.createElement("p");
      noteEl.className = "cal-tally__note";
      const callLink = document.createElement("a");
      callLink.href = PHONE_TEL;
      callLink.textContent = "Call";
      const textLink = document.createElement("a");
      textLink.href = PHONE_SMS;
      textLink.textContent = "text Matt";
      noteEl.append(
        callLink,
        document.createTextNode(" or "),
        textLink,
        document.createTextNode(` at ${PHONE_DISPLAY} to confirm your stay.`),
      );

      info.append(rangeEl, mathEl, noteEl);
      tallyEl.append(info, clearBtn);
      return;
    }

    // Check-in picked, awaiting check-out (with optional conflict message)
    tallyEl.dataset.tallyState = feedbackMessage ? "error" : "prompt";

    const info = document.createElement("div");
    info.className = "cal-tally__info";

    const promptEl = document.createElement("p");
    promptEl.className = "cal-tally__prompt";
    promptEl.dataset.tallyPrompt = "";
    promptEl.textContent = checkIn
      ? `Check-in: ${formatShortDate(checkIn)} — select a check-out date (${MIN_NIGHTS}-night minimum).`
      : "Select a check-in date.";
    info.append(promptEl);

    if (feedbackMessage) {
      const errEl = document.createElement("p");
      errEl.className = "cal-tally__error";
      errEl.dataset.tallyError = "";
      errEl.setAttribute("role", "alert");
      errEl.textContent = feedbackMessage;
      info.append(errEl);
    }

    tallyEl.append(info, clearBtn);
  }

  function buildMonthEl(year: number, monthIndex: number): HTMLElement {
    const monthName = MONTH_NAMES[monthIndex];
    const headingText = `${monthName} ${year}`;
    const selectingCheckOut = Boolean(checkIn && !checkOut);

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
          cell.className = "cal-cell cal-cell--empty";
          cell.setAttribute("aria-hidden", "true");
          weekRow.append(cell);
          continue;
        }

        cell.className = "cal-cell";

        const iso = toISODate(year, monthIndex, dayNum);
        const isPast = iso < today;
        const isToday = iso === today;
        const isBooked = isDateBooked(iso, busyRanges);

        const isStart = checkIn === iso;
        const isEnd = checkOut === iso;
        const isInRange = Boolean(checkIn && checkOut && iso > checkIn && iso < checkOut);

        // Booked dates can never be selected as check-in, but while picking a check-out date
        // later dates can be tapped (allowing checkout on the morning a booked range begins,
        // and showing friendly conflict feedback if the span crosses booked nights).
        const isCheckoutCandidate = Boolean(selectingCheckOut && !isPast && iso > checkIn!);
        const isValidCheckoutOnly =
          isCheckoutCandidate &&
          isBooked &&
          nightsBetween(checkIn!, iso) >= MIN_NIGHTS &&
          !spanHasConflict(checkIn!, iso, busyRanges, today);
        const isSelectable = !isPast && (!isBooked || isCheckoutCandidate);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cal-day";
        btn.dataset.date = iso;
        btn.dataset.booked = isBooked ? "true" : "false";
        btn.dataset.past = isPast ? "true" : "false";

        if (isPast) btn.classList.add("cal-day--past");
        if (isBooked) {
          btn.classList.add("cal-day--booked");
        } else if (!isPast) {
          btn.classList.add("cal-day--available");
        }
        if (isToday) {
          btn.classList.add("cal-day--today");
          btn.dataset.today = "true";
          btn.setAttribute("aria-current", "date");
        }
        if (isValidCheckoutOnly) {
          btn.classList.add("cal-day--checkout-only");
        }
        if (isStart) {
          btn.classList.add("cal-day--start");
          btn.dataset.selected = "start";
          btn.setAttribute("aria-pressed", "true");
        } else if (isEnd) {
          btn.classList.add("cal-day--end");
          btn.dataset.selected = "end";
          btn.setAttribute("aria-pressed", "true");
        } else if (isInRange) {
          btn.classList.add("cal-day--in-range");
          btn.dataset.selected = "in-range";
        }

        if (!isSelectable) {
          btn.disabled = true;
        } else {
          btn.addEventListener("click", () => handleDayClick(iso));
          if (finePointerQuery.matches) {
            btn.addEventListener("mouseenter", () => {
              if (checkIn && !checkOut && iso > checkIn) {
                hoverDate = iso;
                updateHoverPreview();
              }
            });
          }
        }

        const stateLabel = isStart
          ? "selected check-in"
          : isEnd
            ? "selected check-out"
            : isInRange
              ? "in selected stay"
              : isValidCheckoutOnly
                ? "check-out only"
                : isBooked
                  ? "booked"
                  : isPast
                    ? "past"
                    : "available";
        const todayPart = isToday ? ", today" : "";
        btn.setAttribute("aria-label", `${monthName} ${dayNum}, ${year}${todayPart}, ${stateLabel}`);

        const numSpan = document.createElement("span");
        numSpan.className = "cal-day__num";
        numSpan.setAttribute("aria-hidden", "true");
        numSpan.textContent = String(dayNum);

        btn.append(numSpan);
        cell.append(btn);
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

    renderTally();
    updateHoverPreview();
  }

  monthsEl.addEventListener("mouseleave", () => {
    if (hoverDate !== null) {
      hoverDate = null;
      updateHoverPreview();
    }
  });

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

  // Render initial calendar immediately while availability loads
  render();

  async function loadAvailability() {
    setStatus("ok", "Checking live availability…");
    try {
      const res = await fetch("/api/availability");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AvailabilityResponse;

      busyRanges = Array.isArray(data.busy) ? data.busy : [];
      if (typeof data.nightlyRate === "number" && data.nightlyRate > 0) {
        nightlyRate = data.nightlyRate;
        if (rateEl) rateEl.textContent = `$${nightlyRate}`;
      }

      // Re-validate any early user selection once live busy dates arrive
      if (checkIn && isDateBooked(checkIn, busyRanges)) {
        checkIn = null;
        checkOut = null;
        feedbackMessage = null;
      } else if (checkIn && checkOut && spanHasConflict(checkIn, checkOut, busyRanges, today)) {
        checkOut = null;
        feedbackMessage = "Those dates include booked nights. Please pick another range.";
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
