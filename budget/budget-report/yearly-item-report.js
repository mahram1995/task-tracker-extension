"use strict";

const { $, esc, loadBudgetDeclarations, getBudgetDeclarations } = TaskTracker;
const REPORT_YEARS = Array.from({ length: 18 }, (_, index) => 2023 + index);
const head = $("budget-yearly-item-report-head");
const rows = $("budget-yearly-item-report-rows");
const status = $("budget-yearly-item-report-status");
let declarations = [];
let loadingPromise = null;
let sortState = { key: "total", direction: "desc" };

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function sortHeading(label, key, isFirst = false) {
  const active = sortState.key === key;
  const nextDirection = active && sortState.direction === "asc" ? "descending" : "ascending";
  const indicator = active ? (sortState.direction === "asc" ? "▲" : "▼") : "↕";
  const firstClass = isFirst ? ' class="budget-yearly-item-name-heading"' : "";
  return `<th scope="col"${firstClass}${active ? ` aria-sort="${sortState.direction === "asc" ? "ascending" : "descending"}"` : ""}>
    <button class="budget-yearly-item-sort" type="button" data-sort-key="${key}"
      aria-label="Sort by ${esc(label)} ${nextDirection}">${esc(label)}<span aria-hidden="true">${indicator}</span></button>
  </th>`;
}

function sortItems(items) {
  const { key, direction } = sortState;
  return items.sort((first, second) => {
    let comparison;
    if (key === "name") {
      comparison = first.itemName.localeCompare(second.itemName, undefined, { numeric: true, sensitivity: "base" });
    } else if (key === "total") {
      comparison = first.total - second.total;
    } else {
      const year = Number(key.slice("year-".length));
      const yearIndex = year - REPORT_YEARS[0];
      comparison = first.yearlyAmounts[yearIndex] - second.yearlyAmounts[yearIndex];
    }
    return direction === "asc" ? comparison : -comparison;
  });
}

function renderReport() {
  const itemTotals = new Map();
  declarations.forEach((declaration) => {
    if (!REPORT_YEARS.includes(declaration.year)) return;
    const itemCode = Number(declaration.itemCode);
    let item = itemTotals.get(itemCode);
    if (!item) {
      item = { itemCode, itemName: declaration.itemName, yearlyAmounts: Array(REPORT_YEARS.length).fill(0) };
      itemTotals.set(itemCode, item);
    }
    const amount = Number(declaration.actualCost);
    const yearIndex = declaration.year - REPORT_YEARS[0];
    if (!Number.isFinite(amount) || yearIndex < 0 || yearIndex >= REPORT_YEARS.length) return;
    item.yearlyAmounts[yearIndex] += amount;
  });

  const items = sortItems([...itemTotals.values()]
    .map((item) => ({
      ...item,
      total: item.yearlyAmounts.reduce((sum, amount) => sum + amount, 0),
    })));
  head.innerHTML = `<tr>
    ${sortHeading("Year", "name", true)}
    ${REPORT_YEARS.map((year) => sortHeading(String(year), `year-${year}`)).join("")}
    ${sortHeading("Total", "total")}
  </tr>`;
  rows.innerHTML = items.length
    ? items.map((item) => {
        return `<tr tabindex="0">
          <td>${esc(item.itemName)}</td>
          ${item.yearlyAmounts.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
          <td>${esc(formatAmount(item.total))}</td>
        </tr>`;
      }).join("")
    : `<tr><td class="budget-yearly-item-empty" colspan="${REPORT_YEARS.length + 2}">
        No budget declarations were found from 2023 through 2040.
      </td></tr>`;
}

function selectReportRow(row) {
  if (!row || !rows.contains(row) || row.querySelector(".budget-yearly-item-empty")) return;
  rows.querySelectorAll(".is-selected").forEach((selectedRow) =>
    selectedRow.classList.remove("is-selected")
  );
  row.classList.add("is-selected");
}

async function loadReportData() {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    try {
      await TaskTracker.init();
      declarations = await loadBudgetDeclarations();
      setStatus("");
    } catch (error) {
      declarations = getBudgetDeclarations();
      setStatus(`Could not refresh budget declarations: ${error.message}. Showing locally saved data.`, true);
    }
    renderReport();
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  renderReport();
});
head.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-sort-key]");
  if (!button) return;
  const key = button.dataset.sortKey;
  sortState = {
    key,
    direction: sortState.key === key && sortState.direction === "asc" ? "desc" : "asc",
  };
  renderReport();
});
rows.addEventListener("click", (event) => selectReportRow(event.target.closest("tr")));
rows.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("tr");
  if (!row) return;
  event.preventDefault();
  selectReportRow(row);
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-yearly-item-report") void loadReportData();
});

if (new URL(window.location.href).searchParams.get("route") === "budget-yearly-item-report") {
  void loadReportData();
}
