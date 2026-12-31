"use strict";

const { $, esc, BUDGET_ITEM_CATEGORIES, loadBudgetDeclarations, getBudgetDeclarations } = TaskTracker;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const yearSelect = $("budget-item-monthly-report-year");
const categorySelect = $("budget-item-monthly-report-category");
const title = $("budget-item-monthly-report-title");
const head = $("budget-item-monthly-report-head");
const rows = $("budget-item-monthly-report-rows");
const status = $("budget-item-monthly-report-status");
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

function populateYearOptions(selectedYear = yearSelect.value) {
  const years = new Set([new Date().getFullYear(), ...declarations.map((declaration) => declaration.year)]);
  if (selectedYear) years.add(Number(selectedYear));
  const sortedYears = [...years].filter(Number.isSafeInteger).sort((first, second) => second - first);
  yearSelect.innerHTML = sortedYears.map((year) =>
    `<option value="${year}">${year}</option>`
  ).join("");
  yearSelect.value = String(years.has(Number(selectedYear)) ? Number(selectedYear) : new Date().getFullYear());
}

function sortHeading(label, key, attributes = "") {
  const active = sortState.key === key;
  const nextDirection = active && sortState.direction === "asc" ? "descending" : "ascending";
  const indicator = active ? (sortState.direction === "asc" ? "▲" : "▼") : "↕";
  return `<th scope="col"${attributes}${active ? ` aria-sort="${sortState.direction === "asc" ? "ascending" : "descending"}"` : ""}>
    <button class="budget-item-monthly-sort" type="button" data-sort-key="${key}"
      aria-label="Sort by ${esc(label)} ${nextDirection}">${esc(label)}<span aria-hidden="true">${indicator}</span></button>
  </th>`;
}

function sortItems(items) {
  const { key, direction } = sortState;
  return items.sort((first, second) => {
    let comparison;
    if (key === "name") {
      comparison = first.itemName.localeCompare(second.itemName, undefined, { numeric: true, sensitivity: "base" });
    } else if (key === "code") {
      comparison = first.itemCode - second.itemCode;
    } else if (key === "total") {
      comparison = first.total - second.total;
    } else {
      const monthIndex = Number(key.slice("month-".length));
      comparison = first.monthlyAmounts[monthIndex] - second.monthlyAmounts[monthIndex];
    }
    return direction === "asc" ? comparison : -comparison;
  });
}

function renderReport() {
  const year = Number(yearSelect.value);
  const category = categorySelect.value;
  title.textContent = `Item Wise Monthly Summary Report - ${year}`;

  const itemTotals = new Map();
  declarations.filter((declaration) =>
    declaration.year === year && declaration.category === category
  ).forEach((declaration) => {
    const itemCode = Number(declaration.itemCode);
    let item = itemTotals.get(itemCode);
    if (!item) {
      item = {
        itemCode,
        itemName: declaration.itemName,
        monthlyAmounts: Array(12).fill(0),
        total: 0,
      };
      itemTotals.set(itemCode, item);
    }
    const amount = Number(declaration.actualCost);
    if (!Number.isFinite(amount) || declaration.month < 1 || declaration.month > 12) return;
    item.monthlyAmounts[declaration.month - 1] += amount;
    item.total += amount;
  });

  const items = sortItems([...itemTotals.values()]);
  const monthlyTotals = Array(12).fill(0);
  items.forEach((item) => item.monthlyAmounts.forEach((amount, index) => {
    monthlyTotals[index] += amount;
  }));
  const yearTotal = monthlyTotals.reduce((total, amount) => total + amount, 0);

  head.innerHTML = `<tr>
    ${sortHeading("Name", "name", ' class="budget-item-monthly-name" rowspan="2"')}
    ${sortHeading("Item Code", "code")}
    ${MONTH_NAMES.map((month, index) => sortHeading(month, `month-${index}`)).join("")}
    ${sortHeading("Total", "total")}
  </tr>
  <tr>
    <th scope="row">Total Amount</th>
    ${monthlyTotals.map((amount) =>
      `<th class="budget-item-monthly-total">${esc(formatAmount(amount))}</th>`
    ).join("")}
    <th class="budget-item-monthly-total">${esc(formatAmount(yearTotal))}</th>
  </tr>`;

  rows.innerHTML = items.length
    ? items.map((item) => `<tr tabindex="0">
        <td class="budget-item-monthly-name">${esc(item.itemName)}</td>
        <td class="budget-item-monthly-code">${esc(item.itemCode)}</td>
        ${item.monthlyAmounts.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
        <td><strong>${esc(formatAmount(item.total))}</strong></td>
      </tr>`).join("")
    : `<tr><td class="budget-item-monthly-empty" colspan="15">
        No budget declarations found for ${esc(category)} in ${esc(year)}.
      </td></tr>`;
}

function selectReportRow(row) {
  if (!row || !rows.contains(row) || row.querySelector(".budget-item-monthly-empty")) return;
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
    populateYearOptions();
    renderReport();
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

categorySelect.innerHTML = BUDGET_ITEM_CATEGORIES.map((category) =>
  `<option value="${esc(category)}">${esc(category)}</option>`
).join("");
categorySelect.value = "Expense";
populateYearOptions(String(new Date().getFullYear()));
yearSelect.addEventListener("change", renderReport);
categorySelect.addEventListener("change", renderReport);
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

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  populateYearOptions();
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-item-monthly-summary") void loadReportData();
});

if (new URL(window.location.href).searchParams.get("route") === "budget-item-monthly-summary") {
  void loadReportData();
}
