"use strict";

const { $, esc, BUDGET_ITEM_CATEGORIES, loadBudgetDeclarations, getBudgetDeclarations } = TaskTracker;
const REPORT_YEARS = Array.from({ length: 18 }, (_, index) => 2023 + index);
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const categorySelect = $("budget-yearly-summary-category");
const head = $("budget-yearly-summary-head");
const rows = $("budget-yearly-summary-rows");
const totalRow = $("budget-yearly-summary-total");
const status = $("budget-yearly-summary-status");
let declarations = [];
let loadingPromise = null;

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function renderReport() {
  const category = categorySelect.value;
  const yearlyTotals = new Map(REPORT_YEARS.map((year) => [year, Array(12).fill(0)]));
  declarations.filter((declaration) =>
    declaration.category === category && yearlyTotals.has(declaration.year)
  ).forEach((declaration) => {
    const amount = Number(declaration.actualCost);
    if (!Number.isFinite(amount) || declaration.month < 1 || declaration.month > 12) return;
    yearlyTotals.get(declaration.year)[declaration.month - 1] += amount;
  });

  const monthTotals = Array(12).fill(0);
  yearlyTotals.forEach((amounts) => amounts.forEach((amount, index) => {
    monthTotals[index] += amount;
  }));
  const grandTotal = monthTotals.reduce((sum, amount) => sum + amount, 0);

  head.innerHTML = `<tr>
    <th scope="col">Year</th>
    ${MONTH_NAMES.map((month) => `<th scope="col">${month}</th>`).join("")}
    <th scope="col">Total</th>
  </tr>`;
  rows.innerHTML = REPORT_YEARS.map((year) => {
    const amounts = yearlyTotals.get(year);
    const yearTotal = amounts.reduce((sum, amount) => sum + amount, 0);
    return `<tr>
      <th scope="row">${year}</th>
      ${amounts.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
      <td><strong>${esc(formatAmount(yearTotal))}</strong></td>
    </tr>`;
  }).join("");
  totalRow.innerHTML = `<tr>
    <th scope="row">Total</th>
    ${monthTotals.map((amount) => `<td>${esc(formatAmount(amount))}</td>`).join("")}
    <td>${esc(formatAmount(grandTotal))}</td>
  </tr>`;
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

categorySelect.innerHTML = BUDGET_ITEM_CATEGORIES.map((category) =>
  `<option value="${esc(category)}">${esc(category)}</option>`
).join("");
categorySelect.value = "Income";
categorySelect.addEventListener("change", renderReport);

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-yearly-summary-report") void loadReportData();
});

if (new URL(window.location.href).searchParams.get("route") === "budget-yearly-summary-report") {
  void loadReportData();
}
