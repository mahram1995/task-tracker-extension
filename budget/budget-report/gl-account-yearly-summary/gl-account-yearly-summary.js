"use strict";

const {
  $, esc, loadBudgetDeclarations, getBudgetDeclarations,
  loadBudgetItems, getBudgetItems, loadBudgetGLAccounts, getBudgetGLAccounts,
  getBudgetItemGLNumber,
} = TaskTracker;
const REPORT_YEARS = Array.from({ length: 18 }, (_, index) => 2023 + index);
const YEAR_COUNT = REPORT_YEARS.length;
const NAME_COLUMN = { key: "name", label: "Account Name" };
const CODE_COLUMN = { key: "code", label: "Acc Number" };
const TOTAL_COLUMN = { key: "total", label: "Total" };
const head = $("budget-gl-yearly-report-head");
const rows = $("budget-gl-yearly-report-rows");
const totalRow = $("budget-gl-yearly-report-total");
const status = $("budget-gl-yearly-report-status");
const categorySelect = $("budget-gl-yearly-category");
const searchInput = $("budget-gl-yearly-search");
let declarations = [];
let budgetItems = [];
let glAccounts = [];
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

function populateCategoryOptions(glRows) {
  const selectedCategory = categorySelect.value;
  const categories = new Set(glAccounts
    .map((account) => account.category)
    .filter((category) => typeof category === "string" && category.trim()));
  if (glRows.some((gl) => gl.category === "Unassigned")) categories.add("Unassigned");
  const sortedCategories = [...categories].sort((first, second) =>
    first.localeCompare(second, undefined, { sensitivity: "base" }));
  categorySelect.innerHTML = `<option value="">All GL categories</option>${sortedCategories.map((category) =>
    `<option value="${esc(category)}">${esc(category)}</option>`
  ).join("")}`;
  categorySelect.value = categories.has(selectedCategory) ? selectedCategory : "";
}

function sortHeading(label, key) {
  const active = sortState.key === key;
  const nextDirection = active && sortState.direction === "asc" ? "descending" : "ascending";
  const indicator = active ? (sortState.direction === "asc" ? "▲" : "▼") : "↕";
  return `<th scope="col"${active ? ` aria-sort="${sortState.direction === "asc" ? "ascending" : "descending"}"` : ""}>
    <button class="budget-gl-yearly-sort" type="button" data-sort-key="${esc(key)}"
      aria-label="Sort by ${esc(label)} ${nextDirection}">${esc(label)}<span aria-hidden="true">${indicator}</span></button>
  </th>`;
}

function getGLYearTotals() {
  const itemsByCode = new Map(budgetItems.map((item) => [Number(item.itemCode), item]));
  const totalsByGL = new Map();
  declarations.forEach((declaration) => {
    const yearIndex = Number(declaration.year) - REPORT_YEARS[0];
    if (!Number.isInteger(yearIndex) || yearIndex < 0 || yearIndex >= YEAR_COUNT) return;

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
        category: account ? account.category : "Unassigned",
        yearlyAmounts: Array(YEAR_COUNT).fill(0),
        total: 0,
      };
      totalsByGL.set(key, gl);
    }

    const amount = Number(declaration.actualCost);
    if (!Number.isFinite(amount)) return;
    gl.yearlyAmounts[yearIndex] += amount;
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
      const yearIndex = Number(key.slice("year-".length)) - REPORT_YEARS[0];
      comparison = first.yearlyAmounts[yearIndex] - second.yearlyAmounts[yearIndex];
    }
    return direction === "asc" ? comparison : -comparison;
  });
}

function renderReport() {
  const allGLRows = getGLYearTotals();
  populateCategoryOptions(allGLRows);
  const category = categorySelect.value;
  const query = searchInput.value.trim().toLocaleLowerCase();
  const glRows = sortRows(allGLRows.filter((gl) =>
    (!category || gl.category === category) &&
    (!query || gl.glName.toLocaleLowerCase().includes(query))
  ));
  const yearTotals = Array(YEAR_COUNT).fill(0);
  glRows.forEach((gl) => gl.yearlyAmounts.forEach((amount, index) => {
    yearTotals[index] += amount;
  }));
  const grandTotal = yearTotals.reduce((sum, amount) => sum + amount, 0);

  head.innerHTML = `<tr>
    ${sortHeading(NAME_COLUMN.label, NAME_COLUMN.key)}
    ${sortHeading(CODE_COLUMN.label, CODE_COLUMN.key)}
    ${REPORT_YEARS.map((year) => sortHeading(String(year), `year-${year}`)).join("")}
    ${sortHeading(TOTAL_COLUMN.label, TOTAL_COLUMN.key)}
  </tr>`;
  rows.innerHTML = glRows.length
    ? glRows.map((gl) => `<tr tabindex="0">
        <td>${esc(gl.glName)}</td>
        <td>${gl.glCode == null ? "" : esc(gl.glCode)}</td>
        ${gl.yearlyAmounts.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
        <td><strong>${esc(formatAmount(gl.total))}</strong></td>
      </tr>`).join("")
    : `<tr><td class="budget-gl-yearly-empty" colspan="${YEAR_COUNT + 3}">
        ${category || query
          ? `No GL accounts match the selected filters${query ? ` and name "${esc(searchInput.value.trim())}"` : ""}.`
          : `No budget declarations were found from ${REPORT_YEARS[0]} through ${REPORT_YEARS[YEAR_COUNT - 1]}.`}
      </td></tr>`;
  totalRow.innerHTML = `<tr>
    <th scope="row">Total Amount</th>
    <td></td>
    ${yearTotals.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
    <td>${esc(formatAmount(grandTotal))}</td>
  </tr>`;
}

function selectReportRow(row) {
  if (!row || !rows.contains(row) || row.querySelector(".budget-gl-yearly-empty")) return;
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
    renderReport();
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

categorySelect.addEventListener("change", renderReport);
searchInput.addEventListener("input", renderReport);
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
  if (event.detail === "budget-gl-yearly-summary") void loadReportData();
});

if (new URL(window.location.href).searchParams.get("route") === "budget-gl-yearly-summary") {
  void loadReportData();
}
