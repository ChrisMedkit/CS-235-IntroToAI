import {
  WEEKDAY_LABELS,
  RSVP_OPTIONS,
  pad2,
  formatDayKey,
  parseDayKey,
  getTodayDayKey,
  normalizeEventDateValue,
  toLocalDayKey,
  shiftDayKey,
  shiftMonth,
  formatMonthTitle,
  formatDayHeading,
  buildMonthGridDays,
  formatEventDate
} from "./calendar.js";
import { el, LIMITS } from "./sharing-common.js";

export function renderEventsSection(me, friends, items, {
  sharing, drafts, signal, inFlightKeys, pendingRsvps, safeNotify,
  submitCreate, submitRsvp, buildRemoveButton, rerender,
}) {
  const section = el("div", { className: "os-section" });
  const busy = inFlightKeys.has("event");
  const cal = drafts.calendar;
  const todayKey = getTodayDayKey();

  function focusCalendarDay(dayKey) {
    const btn = sharing.querySelector(`[data-draft-key="cal-day-${dayKey}"]`);
    if (btn && typeof btn.focus === "function") {
      btn.focus({ preventScroll: true });
    }
  }

  function selectCalendarDay(dayKey) {
    const parsed = parseDayKey(dayKey);
    if (!parsed) return;
    cal.selectedDate = dayKey;
    cal.focusedDate = dayKey;
    cal.viewYear = parsed.year;
    cal.viewMonth = parsed.monthIndex;
    cal.agendaMode = "day";
    rerender();
    focusCalendarDay(dayKey);
  }

  function moveCalendarFocus(nextDayKey) {
    const parsed = parseDayKey(nextDayKey);
    if (!parsed) return;
    cal.focusedDate = nextDayKey;
    cal.viewYear = parsed.year;
    cal.viewMonth = parsed.monthIndex;
    rerender();
    focusCalendarDay(nextDayKey);
  }

  const titleInput = el("input", {
    id: "os-event-title",
    type: "text",
    className: "os-input",
    maxLength: LIMITS.eventTitle,
    placeholder: "Event title",
    value: drafts.event.title,
    dataset: { draftKey: "event-title" },
  });
  titleInput.addEventListener(
    "input",
    () => {
      drafts.event.title = titleInput.value;
      drafts.event.error = "";
    },
    { signal },
  );

  const dateInput = el("input", {
    id: "os-event-date",
    type: "datetime-local",
    className: "os-input",
    maxLength: LIMITS.eventDate,
    value: drafts.event.date,
    dataset: { draftKey: "event-date" },
  });
  dateInput.addEventListener(
    "input",
    () => {
      drafts.event.date = dateInput.value;
      drafts.event.error = "";
    },
    { signal },
  );

  const textInput = el("textarea", {
    id: "os-event-text",
    className: "os-textarea",
    rows: 2,
    maxLength: LIMITS.eventText,
    placeholder: "Optional details or meetup notes",
    value: drafts.event.text,
    dataset: { draftKey: "event-text" },
  });
  textInput.addEventListener(
    "input",
    () => {
      drafts.event.text = textInput.value;
      drafts.event.error = "";
    },
    { signal },
  );

  const useDateBtn = el("button", {
    id: "os-event-use-selected-date",
    type: "button",
    className: "os-btn",
    textContent: `Use ${cal.selectedDate}`,
    dataset: { draftKey: "event-use-date" },
  });
  useDateBtn.addEventListener(
    "click",
    () => {
      drafts.event.date = `${cal.selectedDate}T12:00`;
      drafts.event.error = "";
      rerender();
    },
    { signal },
  );

  const form = el(
    "form",
    { className: "os-panel os-composer" },
    el("h4", { className: "os-subheading", textContent: "Send Calendar / Event Invite" }),
    el("label", { className: "os-label", for: "os-event-title", textContent: "Event title" }),
    titleInput,
    el("label", { className: "os-label", for: "os-event-date", textContent: "Date & time" }),
    dateInput,
    el("label", { className: "os-label", for: "os-event-text", textContent: "Notes (optional)" }),
    textInput,
    drafts.event.error
      ? el("p", { className: "os-error", role: "alert", textContent: drafts.event.error })
      : null,
    el(
      "div",
      { className: "os-composer-actions" },
      useDateBtn,
      el("button", {
        id: "os-event-submit",
        type: "submit",
        className: "os-btn os-btn-primary",
        textContent: busy ? "Sending..." : drafts.event.error ? "Retry Invite" : "Send Event Invite",
        disabled: busy || friends.length === 0,
      }),
    ),
  );

  form.addEventListener(
    "submit",
    (ev) => {
      ev.preventDefault();
      if (!drafts.sharingFriend) {
        drafts.event.error = "Select a friend first.";
        safeNotify(drafts.event.error);
        rerender();
        return;
      }
      if (!drafts.event.title.trim()) {
        drafts.event.error = "Event title is required.";
        safeNotify(drafts.event.error);
        rerender();
        return;
      }
      const rawDate = drafts.event.date.trim();
      const isoDate = normalizeEventDateValue(rawDate);
      if (!isoDate) {
        drafts.event.error = "Enter a valid event date and time.";
        safeNotify(drafts.event.error);
        rerender();
        return;
      }
      const payload = {
        op: "create",
        kind: "event",
        to: drafts.sharingFriend,
        title: drafts.event.title,
        date: isoDate,
      };
      if (drafts.event.text.trim()) {
        payload.text = drafts.event.text;
      }
      submitCreate({
        draftObj: drafts.event,
        flightKey: "event",
        payload,
        resetDraft: () => {
          drafts.event = { title: "", date: "", text: "", mutationId: null, payloadKey: "", error: "" };
        },
        successMessage: `Sent event invite to ${drafts.sharingFriend}.`,
      });
    },
    { signal },
  );

  const events = items
    .filter((it) => it.kind === "event")
    .sort((a, b) => (Date.parse(a.date || "") || 0) - (Date.parse(b.date || "") || 0));

  const eventsByDay = new Map();
  for (const evItem of events) {
    const dk = toLocalDayKey(evItem.date);
    if (!dk) continue;
    const arr = eventsByDay.get(dk) || [];
    arr.push(evItem);
    eventsByDay.set(dk, arr);
  }

  const monthTitle = formatMonthTitle(cal.viewYear, cal.viewMonth);
  const prevBtn = el("button", {
    id: "os-cal-prev",
    type: "button",
    className: "os-btn os-cal-nav",
    ariaLabel: "Previous month",
    textContent: "◀ Prev",
    dataset: { draftKey: "cal-prev" },
  });
  prevBtn.addEventListener(
    "click",
    () => {
      const next = shiftMonth(cal.viewYear, cal.viewMonth, -1);
      cal.viewYear = next.year;
      cal.viewMonth = next.monthIndex;
      cal.focusedDate = formatDayKey(next.year, next.monthIndex, 1);
      rerender();
    },
    { signal },
  );

  const todayBtn = el("button", {
    id: "os-cal-today",
    type: "button",
    className: "os-btn os-cal-today",
    textContent: "Today",
    dataset: { draftKey: "cal-today" },
  });
  todayBtn.addEventListener(
    "click",
    () => {
      const nowKey = getTodayDayKey();
      const parsed = parseDayKey(nowKey);
      cal.viewYear = parsed.year;
      cal.viewMonth = parsed.monthIndex;
      cal.selectedDate = nowKey;
      cal.focusedDate = nowKey;
      cal.agendaMode = "day";
      rerender();
    },
    { signal },
  );

  const nextBtn = el("button", {
    id: "os-cal-next",
    type: "button",
    className: "os-btn os-cal-nav",
    ariaLabel: "Next month",
    textContent: "Next ▶",
    dataset: { draftKey: "cal-next" },
  });
  nextBtn.addEventListener(
    "click",
    () => {
      const next = shiftMonth(cal.viewYear, cal.viewMonth, 1);
      cal.viewYear = next.year;
      cal.viewMonth = next.monthIndex;
      cal.focusedDate = formatDayKey(next.year, next.monthIndex, 1);
      rerender();
    },
    { signal },
  );

  const monthLabelEl = el("h4", {
    id: "os-cal-month-label",
    className: "os-subheading os-cal-title",
    ariaLive: "polite",
    textContent: monthTitle,
  });

  const toolbar = el(
    "div",
    { className: "os-cal-toolbar" },
    el("div", { className: "os-cal-nav-group" }, prevBtn, todayBtn, nextBtn),
    monthLabelEl,
  );

  const gridDays = buildMonthGridDays(cal.viewYear, cal.viewMonth);
  const hasFocusedInGrid = gridDays.some((d) => d.dayKey === cal.focusedDate);
  const activeTabStopKey = hasFocusedInGrid
    ? cal.focusedDate
    : formatDayKey(cal.viewYear, cal.viewMonth, 1);

  const weekdayRow = el("div", { className: "os-cal-weekdays", role: "row" });
  for (const wd of WEEKDAY_LABELS) {
    weekdayRow.append(
      el("div", {
        className: "os-cal-weekday",
        role: "columnheader",
        ariaLabel: wd.full,
        textContent: wd.short,
      }),
    );
  }

  const gridEl = el(
    "div",
    {
      className: "os-cal-grid",
      role: "grid",
      ariaLabelledby: "os-cal-month-label",
    },
    weekdayRow,
  );

  for (let week = 0; week < 6; week++) {
    const weekRow = el("div", { className: "os-cal-week", role: "row" });
    for (let col = 0; col < 7; col++) {
      const cell = gridDays[week * 7 + col];
      const dayEvents = eventsByDay.get(cell.dayKey) || [];
      const isToday = cell.dayKey === todayKey;
      const isSelected = cell.dayKey === cal.selectedDate;
      const isTabStop = cell.dayKey === activeTabStopKey;

      const dayClasses = ["os-cal-day"];
      if (!cell.inMonth) dayClasses.push("is-outside-month");
      if (isToday) dayClasses.push("is-today");
      if (isSelected) dayClasses.push("is-selected");
      if (dayEvents.length > 0) dayClasses.push("has-events");

      const countText =
        dayEvents.length === 0
          ? "no events"
          : dayEvents.length === 1
            ? "1 event"
            : `${dayEvents.length} events`;

      const dayBtn = el(
        "button",
        {
          type: "button",
          className: dayClasses.join(" "),
          tabIndex: isTabStop ? 0 : -1,
          ariaPressed: isSelected ? "true" : "false",
          ariaCurrent: isToday ? "date" : undefined,
          ariaLabel: `${formatDayHeading(cell.dayKey)}, ${countText}`,
          dataset: {
            date: cell.dayKey,
            draftKey: `cal-day-${cell.dayKey}`,
          },
        },
        el("span", { className: "os-cal-day-num", textContent: String(cell.day) }),
        dayEvents.length > 0
          ? el("span", {
              className: "os-cal-day-count",
              ariaHidden: "true",
              textContent: String(dayEvents.length),
            })
          : null,
      );

      dayBtn.addEventListener(
        "click",
        () => {
          selectCalendarDay(cell.dayKey);
        },
        { signal },
      );

      dayBtn.addEventListener(
        "keydown",
        (ev) => {
          let nextKey = "";
          switch (ev.key) {
            case "ArrowLeft":
              nextKey = shiftDayKey(cell.dayKey, -1);
              break;
            case "ArrowRight":
              nextKey = shiftDayKey(cell.dayKey, 1);
              break;
            case "ArrowUp":
              nextKey = shiftDayKey(cell.dayKey, -7);
              break;
            case "ArrowDown":
              nextKey = shiftDayKey(cell.dayKey, 7);
              break;
            case "Home":
              nextKey = shiftDayKey(cell.dayKey, -cell.weekday);
              break;
            case "End":
              nextKey = shiftDayKey(cell.dayKey, 6 - cell.weekday);
              break;
            case "PageUp": {
              const prevM = shiftMonth(cell.year, cell.monthIndex, -1);
              nextKey = formatDayKey(prevM.year, prevM.monthIndex, 1);
              break;
            }
            case "PageDown": {
              const nextM = shiftMonth(cell.year, cell.monthIndex, 1);
              nextKey = formatDayKey(nextM.year, nextM.monthIndex, 1);
              break;
            }
            case "Enter":
            case " ":
              ev.preventDefault();
              selectCalendarDay(cell.dayKey);
              return;
            default:
              return;
          }
          if (nextKey) {
            ev.preventDefault();
            moveCalendarFocus(nextKey);
          }
        },
        { signal },
      );

      weekRow.append(el("div", { className: "os-cal-cell", role: "gridcell" }, dayBtn));
    }
    gridEl.append(weekRow);
  }

  const calendarPanel = el(
    "section",
    { className: "os-panel os-cal", ariaLabel: "Shared Monthly Calendar" },
    toolbar,
    gridEl,
  );

  const viewMonthPrefix = `${cal.viewYear}-${pad2(cal.viewMonth + 1)}-`;
  const filteredEvents = events.filter((evItem) => {
    if (cal.agendaMode === "day") {
      return toLocalDayKey(evItem.date) === cal.selectedDate;
    }
    if (cal.agendaMode === "month") {
      return toLocalDayKey(evItem.date).startsWith(viewMonthPrefix);
    }
    return true;
  });

  const agendaTitleText =
    cal.agendaMode === "day"
      ? `Agenda · ${formatDayHeading(cal.selectedDate)}`
      : cal.agendaMode === "month"
        ? `Agenda · ${monthTitle}`
        : "Agenda · All Shared Events";

  const agendaFilters = el("div", {
    className: "os-cal-agenda-filters",
    role: "group",
    ariaLabel: "Agenda view filter",
  });

  for (const mode of [
    { id: "day", label: "Day" },
    { id: "month", label: "Month" },
    { id: "all", label: "All" },
  ]) {
    const active = cal.agendaMode === mode.id;
    const modeBtn = el("button", {
      id: `os-cal-mode-${mode.id}`,
      type: "button",
      className: `os-btn os-cal-mode-btn${active ? " is-active" : ""}`,
      ariaPressed: active ? "true" : "false",
      textContent: mode.label,
      dataset: { draftKey: `cal-mode-${mode.id}` },
    });
    modeBtn.addEventListener(
      "click",
      () => {
        cal.agendaMode = mode.id;
        rerender();
      },
      { signal },
    );
    agendaFilters.append(modeBtn);
  }

  const listEl = el("div", { className: "os-feed os-cal-agenda-list" });
  if (filteredEvents.length === 0) {
    const emptyMsg =
      cal.agendaMode === "day"
        ? "No events on this day."
        : cal.agendaMode === "month"
          ? "No events this month."
          : "No calendar invites yet.";
    listEl.append(el("p", { className: "os-muted os-empty-inline", textContent: emptyMsg }));
  } else {
    for (const item of filteredEvents) {
      const currentRsvp = typeof item.rsvp === "string" ? item.rsvp.trim().toLowerCase() : "";
      const canRsvp = item.to === me || (item.from && item.from !== me);
      const rsvpBusy = pendingRsvps.has(item.id);

      const card = el(
        "article",
        { className: "os-card os-panel os-event-card", dataset: { eventId: item.id } },
        el(
          "div",
          { className: "os-card-head" },
          el("strong", { className: "os-event-title", textContent: item.title || "Event" }),
          el("span", { className: "os-badge", textContent: formatEventDate(item.date) }),
        ),
        el(
          "div",
          { className: "os-event-meta-row" },
          el("span", { className: "os-meta", textContent: `${item.from} → ${item.to}` }),
          currentRsvp
            ? el("span", {
                className: `os-badge os-rsvp-status is-${currentRsvp}`,
                textContent: `RSVP: ${currentRsvp}`,
              })
            : null,
        ),
        item.text ? el("p", { className: "os-card-body", textContent: item.text }) : null,
      );

      if (canRsvp) {
        const rsvpGroup = el("div", {
          className: "os-rsvp-group",
          role: "group",
          ariaLabel: `RSVP for ${item.title || "event"}`,
        });
        for (const opt of RSVP_OPTIONS) {
          const active = currentRsvp === opt.value;
          const rsvpBtn = el("button", {
            type: "button",
            className: `os-btn os-rsvp-btn${active ? " is-active" : ""}`,
            ariaPressed: active ? "true" : "false",
            disabled: rsvpBusy,
            textContent: opt.label,
            dataset: {
              rsvp: opt.value,
              eventId: item.id,
              draftKey: `rsvp-${item.id}-${opt.value}`,
            },
          });
          rsvpBtn.addEventListener(
            "click",
            () => {
              submitRsvp(item, opt.value);
            },
            { signal },
          );
          rsvpGroup.append(rsvpBtn);
        }
        card.append(rsvpGroup);
      }

      if (item.from === me) {
        card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(item, "Revoke Invite")));
      }
      listEl.append(card);
    }
  }

  const agendaPanel = el(
    "section",
    { className: "os-panel os-cal-agenda", ariaLabel: "Event Agenda" },
    el(
      "div",
      { className: "os-cal-agenda-head" },
      el("h4", { className: "os-subheading os-cal-agenda-title", textContent: agendaTitleText }),
      agendaFilters,
    ),
    listEl,
  );

  section.append(form, calendarPanel, agendaPanel);
  return section;
}
