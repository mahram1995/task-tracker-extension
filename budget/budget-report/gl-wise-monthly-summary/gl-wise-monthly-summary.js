"use strict";

const {
  $, esc, loadBudgetDeclarations, getBudgetDeclarations,
  loadBudgetItems, getBudgetItems, loadBudgetGLAccounts, getBudgetGLAccounts,
  getBudgetItemGLNumber,
} = TaskTracker;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const NAME_COLUMN = { key: "name", label: "GL name" };
const CODE_COLUMN = { key: "code", label: "Code" };
const TOTAL_COLUMN = { key: "total", label: "Total" };
const DEFAULT_COLUMN_ORDER = [
  NAME_COLUMN.key,
  CODE_COLUMN.key,
  ...MONTH_NAMES.map((_, index) => `month-${index}`),
  TOTAL_COLUMN.key,
];
const COLUMN_LABELS = new Map([
  ...[[NAME_COLUMN.key, NAME_COLUMN.label], [CODE_COLUMN.key, CODE_COLUMN.label]],
  ...MONTH_NAMES.map((month, index) => [`month-${index}`, month]),
  [TOTAL_COLUMN.key, TOTAL_COLUMN.label],
]);
const yearSelect = $("budget-gl-monthly-report-year");
const title = $("budget-gl-monthly-report-title");
const head = $("budget-gl-monthly-report-head");
const rows = $("budget-gl-monthly-report-rows");
const totalRow = $("budget-gl-monthly-report-total");
const status = $("budget-gl-monthly-report-status");
const columnSelect = $("budget-gl-monthly-column");
const moveLeftButton = $("budget-gl-monthly-column-left");
const moveRightButton = $("budget-gl-monthly-column-right");
let declarations = [];
let budgetItems = [];
let glAccounts = [];
let columnOrder = [...DEFAULT_COLUMN_ORDER];
let loadingPromise = null;
let sortState = { key: TOTAL_COLUMN.key, direction: "desc" };

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function populateYearOptions(selectedYear = yearSelect.value) {
  const years = new Set([
    new Date().getFullYear(),
    ...declarations.map((declaration) => Number(declaration.year)),
  ]);
  if (selectedYear) years.add(Number(selectedYear));
  const sortedYears = [...years].filter(Number.isSafeInteger).sort((first, second) => second - first);
  yearSelect.innerHTML = sortedYears.map((year) =>
    `<option value="${year}">${year}</option>`
  ).join("");
  yearSelect.value = String(years.has(Number(selectedYear)) ? Number(selectedYear) : new Date().getFullYear());
}

function updateColumnControls() {
  const selectedColumn = columnSelect.value;
  columnSelect.innerHTML = columnOrder.map((key) =>
    `<option value="${esc(key)}">${esc(COLUMN_LABELS.get(key))}</option>`
  ).join("");
  columnSelect.value = columnOrder.includes(selectedColumn) ? selectedColumn : columnOrder[0];
  const selectedIndex = columnOrder.indexOf(columnSelect.value);
  moveLeftButton.disabled = selectedIndex <= 0;
  moveRightButton.disabled = selectedIndex < 0 || selectedIndex >= columnOrder.length - 1;
}

function sortHeading(key) {
  const label = COLUMN_LABELS.get(key);
  const active = sortState.key === key;
  const nextDirection = active && sortState.direction === "asc" ? "descending" : "ascending";
  const indicator = active ? (sortState.direction === "asc" ? "▲" : "▼") : "↕";
  return `<th scope="col"${active ? ` aria-sort="${sortState.direction === "asc" ? "ascending" : "descending"}"` : ""}>
    <button class="budget-gl-monthly-sort" type="button" data-sort-key="${esc(key)}"
      aria-label="Sort by ${esc(label)} ${nextDirection}">${esc(label)}<span aria-hidden="true">${indicator}</span></button>
  </th>`;
}

function getGLRows(year) {
  const itemsByCode = new Map(budgetItems.map((item) => [Number(item.itemCode), item]));
  const totalsByGL = new Map();
  declarations.filter((declaration) => Number(declaration.year) === year).forEach((declaration) => {
    const item = itemsByCode.get(Number(declaration.itemCode));
    const rawCode = item ? getBudgetItemGLNumber(item) : null;
    const glCode = rawCode == null || rawCode === "" ? null : Number(rawCode);
    const account = Number.isSafeInteger(glCode)
      ? glAccounts.find((candidate) => Number(candidate.accountNumber) === glCode)
      : null;
    const glName = account ? account.accountName : item && item.glName || "Unassigned GL";
    const key = Number.isSafeInteger(glCode) ? `code:${glCode}` : `name:${glName.toLocaleLowerCase()}`;
    let gl = totalsByGL.get(key);
    if (!gl) {
      gl = {
        glCode,
        glName: glName || (glCode == null ? "Unassigned GL" : `GL Account ${glCode}`),
        monthlyAmounts: Array(12).fill(0),
        total: 0,
      };
      totalsByGL.set(key, gl);
    }

    const month = Number(declaration.month);
    const amount = Number(declaration.actualCost);
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isFinite(amount)) return;
    gl.monthlyAmounts[month - 1] += amount;
    gl.total += amount;
  });
  return [...totalsByGL.values()];
}

function sortRows(glRows) {
  const { key, direction } = sortState;
  return glRows.sort((first, second) => {
    let comparison;
    if (key === NAME_COLUMN.key) {
      comparison = first.glName.localeCompare(second.glName, undefined, { numeric: true, sensitivity: "base" });
    } else if (key === CODE_COLUMN.key) {
      comparison = (first.glCode ?? Infinity) - (second.glCode ?? Infinity);
    } else if (key === TOTAL_COLUMN.key) {
      comparison = first.total - second.total;
    } else {
      comparison = first.monthlyAmounts[Number(key.slice("month-".length))] -
        second.monthlyAmounts[Number(key.slice("month-".length))];
    }
    return direction === "asc" ? comparison : -comparison;
  });
}

function cellValue(gl, key) {
  if (key === NAME_COLUMN.key) {
    return `<td class="budget-gl-monthly-name">${esc(gl.glName)}</td>`;
  }
  if (key === CODE_COLUMN.key) {
    return `<td class="budget-gl-monthly-code">${gl.glCode == null ? "" : esc(gl.glCode)}</td>`;
  }
  if (key === TOTAL_COLUMN.key) return `<td><strong>${esc(formatAmount(gl.total))}</strong></td>`;
  const monthIndex = Number(key.slice("month-".length));
  return `<td>${esc(formatAmount(gl.monthlyAmounts[monthIndex]))}</td>`;
}

function renderReport() {
  const year = Number(yearSelect.value);
  title.textContent = `GL Wise Monthly Summary Report - ${year}`;
  const glRows = sortRows(getGLRows(year));
  const monthlyTotals = Array(12).fill(0);
  glRows.forEach((gl) => gl.monthlyAmounts.forEach((amount, index) => {
    monthlyTotals[index] += amount;
  }));
  const grandTotal = monthlyTotals.reduce((sum, amount) => sum + amount, 0);

  head.innerHTML = `<tr>${columnOrder.map(sortHeading).join("")}</tr>`;
  rows.innerHTML = glRows.length
    ? glRows.map((gl) => `<tr tabindex="0">${columnOrder.map((key) => cellValue(gl, key)).join("")}</tr>`).join("")
    : `<tr><td class="budget-gl-monthly-empty" colspan="${columnOrder.length}">
        No budget declarations found for ${esc(year)}.
      </td></tr>`;
  totalRow.innerHTML = `<tr>${columnOrder.map((key, index) => {
    if (key === NAME_COLUMN.key) return "<th scope=\"row\">Total Amount</th>";
    if (key === CODE_COLUMN.key) return "<td></td>";
    if (key === TOTAL_COLUMN.key) return `<td>${esc(formatAmount(grandTotal))}</td>`;
    const monthIndex = Number(key.slice("month-".length));
    return `<td>${esc(formatAmount(monthlyTotals[monthIndex]))}</td>`;
  }).join("")}</tr>`;
  updateColumnControls();
}

function moveSelectedColumn(offset) {
  const index = columnOrder.indexOf(columnSelect.value);
  const nextIndex = index + offset;
  if (index < 0 || nextIndex < 0 || nextIndex >= columnOrder.length) return;
  [columnOrder[index], columnOrder[nextIndex]] = [columnOrder[nextIndex], columnOrder[index]];
  renderReport();
  columnSelect.value = columnOrder[nextIndex];
  updateColumnControls();
}

function selectReportRow(row) {
  if (!row || !rows.contains(row) || row.querySelector(".budget-gl-monthly-empty")) return;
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
      [declarations, budgetItems, glAccounts] = await Promise.all([
        loadBudgetDeclarations(),
        loadBudgetItems(),
        loadBudgetGLAccounts(),
      ]);
      setStatus("");
    } catch (error) {
      declarations = getBudgetDeclarations();
      budgetItems = getBudgetItems();
      glAccounts = getBudgetGLAccounts();
      setStatus(`Could not refresh budget report data: ${error.message}. Showing locally saved data.`, true);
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

populateYearOptions(String(new Date().getFullYear()));
columnSelect.value = NAME_COLUMN.key;
updateColumnControls();
yearSelect.addEventListener("change", renderReport);
columnSelect.addEventListener("change", updateColumnControls);
moveLeftButton.addEventListener("click", () => moveSelectedColumn(-1));
moveRightButton.addEventListener("click", () => moveSelectedColumn(1));
$("budget-gl-monthly-column-reset").addEventListener("click", () => {
  columnOrder = [...DEFAULT_COLUMN_ORDER];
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

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  populateYearOptions();
  renderReport();
});
document.addEventListener("tracker:budget-items-changed", (event) => {
  budgetItems = event.detail.items;
  renderReport();
});
document.addEventListener("tracker:budget-gl-changed", (event) => {
  glAccounts = event.detail.accounts;
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-gl-monthly-summary") void loadReportData();
});

if (new URL(window.location.href).searchParams.get("route") === "budget-gl-monthly-summary") {
  void loadReportData();
}
