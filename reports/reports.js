"use strict";

const {
  $, STATUSES, today, addDays, weekStart, monthStart, monthEnd, shiftMonth,
  pretty, dayCount, esc, isOverdue, badge, download, toast,
} = TaskTracker;
const rep = { type: "daily", anchor: today(), from: monthStart(today()), to: today() };
const statusVar = {
  "Not Started": "--s-notstarted",
  "In Progress": "--s-inprogress",
  "On Hold": "--s-onhold",
  "Completed": "--s-completed",
};
let tasks = [];
let reportRows = [];
let reportRange = [today(), today()];
let reportPage = 1;
const PAGE_SIZE = 15;

function getRange() {
  const anchor = rep.anchor;
  if (rep.type === "daily") return [anchor, anchor];
  if (rep.type === "weekly") {
    const start = weekStart(anchor);
    return [start, addDays(start, 6)];
  }
  if (rep.type === "monthly") return [monthStart(anchor), monthEnd(anchor)];
  let [from, to] = [rep.from || today(), rep.to || today()];
  if (from > to) [from, to] = [to, from];
  return [from, to];
}

function stepAnchor(direction) {
  if (rep.type === "daily") rep.anchor = addDays(rep.anchor, direction);
  else if (rep.type === "weekly") rep.anchor = addDays(rep.anchor, 7 * direction);
  else if (rep.type === "monthly") rep.anchor = shiftMonth(rep.anchor, direction);
}

function inRange(task, from, to, mode) {
  if (mode === "completion") {
    return task.taskStatus === "Completed" && task.taskCompletedDate >= from && task.taskCompletedDate <= to;
  }
  if (mode === "overlap") {
    const start = task.startDate || task.endDate || task.date;
    const end = task.endDate || task.startDate || task.date;
    return start <= to && end >= from;
  }
  return task.date >= from && task.date <= to;
}

function bars(entries, colorFn) {
  const max = Math.max(0, ...entries.map((entry) => entry[1]));
  if (!max) return '<p class="muted-note">Nothing to show.</p>';
  return entries.map(([label, count, raw]) => `
    <div class="bar-row" ${colorFn ? `style="--c:var(${colorFn(raw ?? label)})"` : ""}>
      <span class="lbl" title="${esc(label)}">${esc(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(count / max) * 100}%"></div></div>
      <span class="n">${count}</span>
    </div>`).join("");
}

function renderReports() {
  document.querySelectorAll("#r-type button").forEach((button) => button.classList.toggle("on", button.dataset.type === rep.type));
  const custom = rep.type === "custom";
  $("r-nav").hidden = custom;
  $("r-custom").hidden = !custom;
  if (rep.type === "monthly") {
    $("r-anchor").type = "month";
    $("r-anchor").value = rep.anchor.slice(0, 7);
  } else {
    $("r-anchor").type = "date";
    $("r-anchor").value = rep.anchor;
  }
  $("r-from").value = rep.from;
  $("r-to").value = rep.to;

  const [from, to] = getRange();
  reportRange = [from, to];
  const mode = $("r-match").value;
  const reportBasis = mode === "completion" ? "completion date" : mode === "overlap" ? "date overlap" : "task date";
  const reportDate = (task) => mode === "completion" ? task.taskCompletedDate : task.date;
  const rows = tasks.filter((task) => inRange(task, from, to, mode))
    .sort((a, b) => reportDate(a).localeCompare(reportDate(b)) || (a.createdAt || 0) - (b.createdAt || 0));
  reportRows = rows;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  reportPage = Math.min(reportPage, pageCount);

  const fullDate = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
  if (rep.type === "daily") {
    $("r-title").textContent = pretty(from, fullDate);
    const matchLabel = mode === "completion" ? "tasks completed on this date"
      : mode === "overlap" ? "tasks overlapping this date"
        : "tasks with this task date";
    $("r-range").textContent = `Daily report · ${matchLabel}`;
  } else if (rep.type === "weekly") {
    $("r-title").textContent = `Week of ${pretty(from, { day: "numeric", month: "short" })}`;
    $("r-range").textContent = `Weekly report · ${pretty(from)} to ${pretty(to)} · by ${reportBasis}`;
  } else if (rep.type === "monthly") {
    $("r-title").textContent = pretty(from, { month: "long", year: "numeric" });
    $("r-range").textContent = `Monthly report · by ${reportBasis}`;
  } else {
    $("r-title").textContent = "Custom range";
    $("r-range").textContent = `${pretty(from)} to ${pretty(to)} · by ${reportBasis}`;
  }

  const count = (status) => rows.filter((task) => task.taskStatus === status).length;
  const completed = count("Completed");
  const percentage = (value) => rows.length ? Math.round((value / rows.length) * 100) : 0;
  const completionRate = percentage(completed);
  const overdue = rows.filter(isOverdue).length;
  $("r-stats").innerHTML = [
    ["main", rows.length, `Total tasks ${percentage(rows.length)}%`],
    ["", completed, `Completed tasks ${completionRate}%`],
    ["", count("In Progress"), `In progress ${percentage(count("In Progress"))}%`],
    ["", count("Backlog"), `Backlog ${percentage(count("Backlog"))}%`],
    ["", count("Not Started"), `Not started ${percentage(count("Not Started"))}%`],
    ["", count("On Hold"), `On hold ${percentage(count("On Hold"))}%`],
    ["", overdue, `Overdue ${percentage(overdue)}%`],
  ].map(([style, value, label]) => `<div class="stat ${style}"><b>${value}</b><span>${label}</span></div>`).join("");

  $("r-by-status").innerHTML = bars(STATUSES.map((status) => [status, count(status)]), (status) => statusVar[status]);
  const clientMap = {};
  rows.forEach((task) => {
    const client = task.client || "No client";
    clientMap[client] = (clientMap[client] || 0) + 1;
  });
  $("r-by-client").innerHTML = bars(Object.entries(clientMap).sort((a, b) => b[1] - a[1]));
  $("r-days-panel").hidden = rep.type === "daily";
  const dayMap = {};
  rows.forEach((task) => {
    const date = reportDate(task);
    dayMap[date] = (dayMap[date] || 0) + 1;
  });
  const dayEntries = Object.entries(dayMap).sort();
  let dayColumns;
  if (rep.type === "monthly") {
    dayColumns = [dayEntries.slice(0, 10), dayEntries.slice(10, 20), dayEntries.slice(20)];
  } else {
    let start = 0;
    dayColumns = Array.from({ length: 3 }, (_, index) => {
      const length = Math.floor(dayEntries.length / 3) + (index < dayEntries.length % 3 ? 1 : 0);
      const column = dayEntries.slice(start, start + length);
      start += length;
      return column;
    });
  }
  const filledDayColumns = dayColumns.filter((column) => column.length);
  $("r-by-day").innerHTML = dayEntries.length
    ? `<div class="day-columns">${filledDayColumns.map((column) => `
        <div class="day-column">${bars(column.map(([date, value]) => [
          pretty(date, { weekday: "short", day: "numeric", month: "short" }), value,
        ]))}</div>`).join("")}</div>`
    : bars([]);

  const pageRows = rows.slice((reportPage - 1) * PAGE_SIZE, reportPage * PAGE_SIZE);
  $("r-table").querySelector("tbody").innerHTML = pageRows.map((task) => `
    <tr>
      <td>${pretty(task.date)}</td>
      <td class="name">${esc(task.taskName)}${isOverdue(task) ? '<span class="overdue">Overdue</span>' : ""}</td>
      <td>${esc(task.client) || "—"}</td>
      <td class="muted">${pretty(task.startDate)}</td>
      <td class="muted">${pretty(task.endDate)}</td>
      <td class="muted">${dayCount(task.startDate, task.endDate) ?? "—"}</td>
      <td>${badge(task.taskStatus)}</td>
      <td class="muted">${pretty(task.taskCompletedDate)}</td>
      <td class="mits-cell">${esc(task.internalMits)}</td>
      <td class="mits-cell">${esc(task.externalMits)}</td>
    </tr>`).join("");
  $("r-empty").hidden = rows.length > 0;
  if (!tasks.length) {
    $("r-empty").textContent = "No tasks have loaded. Check the Tasks page and Google Sheets sync.";
  } else if (mode === "completion") {
    $("r-empty").textContent = `No tasks were completed during ${pretty(from)}${from === to ? "" : ` to ${pretty(to)}`}.`;
  } else {
    $("r-empty").textContent = `No tasks match ${pretty(from)}${from === to ? "" : ` to ${pretty(to)}`}. Select another date or report filter.`;
  }
  $("r-table").hidden = rows.length === 0;
  TaskTracker.updatePagination("reports-pagination", reportPage, rows.length, PAGE_SIZE);
}

document.querySelectorAll("#r-type button").forEach((button) =>
  button.addEventListener("click", () => { rep.type = button.dataset.type; reportPage = 1; renderReports(); })
);
$("r-prev").addEventListener("click", () => { stepAnchor(-1); reportPage = 1; renderReports(); });
$("r-next").addEventListener("click", () => { stepAnchor(1); reportPage = 1; renderReports(); });
$("r-today").addEventListener("click", () => { rep.anchor = today(); reportPage = 1; renderReports(); });
$("r-anchor").addEventListener("change", (event) => {
  const value = event.target.value;
  if (!value) return;
  rep.anchor = value.length === 7 ? value + "-01" : value;
  reportPage = 1;
  renderReports();
});
$("r-from").addEventListener("change", (event) => { rep.from = event.target.value; reportPage = 1; renderReports(); });
$("r-to").addEventListener("change", (event) => { rep.to = event.target.value; reportPage = 1; renderReports(); });
$("r-match").addEventListener("change", () => { reportPage = 1; renderReports(); });
$("reports-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  reportPage += action === "next" ? 1 : -1;
  renderReports();
});
$("r-print").addEventListener("click", () => window.print());
$("r-csv").addEventListener("click", () => {
  const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const header = ["Task date", "Task name", "Client", "Start date", "End date", "Status", "Completed date", "Internal MITS", "External MITS"];
  const lines = [header.map(quote).join(",")].concat(
    reportRows.map((task) => [
      task.date, task.taskName, task.client, task.startDate, task.endDate, task.taskStatus,
      task.taskCompletedDate, task.internalMits, task.externalMits,
    ].map(quote).join(","))
  );
  download(`tasks_${reportRange[0]}_to_${reportRange[1]}.csv`, "\uFEFF" + lines.join("\r\n"), "text/csv;charset=utf-8");
  toast("CSV exported");
});

(async function initReportsPage() {
  await TaskTracker.init();
  tasks = TaskTracker.getTasks();
  TaskTracker.subscribe((updatedTasks) => {
    tasks = updatedTasks;
    reportPage = 1;
    renderReports();
  });
  renderReports();
})();
