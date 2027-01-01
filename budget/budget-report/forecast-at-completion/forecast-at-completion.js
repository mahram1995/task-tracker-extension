"use strict";

const {
  $, esc, loadBudgetDeclarations, getBudgetDeclarations,
  loadBudgetTransactions, getBudgetTransactions,
} = TaskTracker;
const yearSelect = $("forecast-at-completion-year");
const categorySelect = $("forecast-at-completion-category");
const rows = $("forecast-at-completion-rows");
const status = $("forecast-at-completion-status");
let declarations = [];
let transactions = [];
let loadingPromise = null;

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function transactionYear(transaction) {
  const year = Number(transaction.year);
  if (Number.isSafeInteger(year)) return year;
  const month = String(transaction.budgetMonth || "");
  const match = /^(\d{2})-(\d{4})$/.exec(month);
  return match ? Number(match[2]) : Number(String(transaction.txnDate || "").slice(0, 4));
}

function transactionMonthNumber(transaction) {
  const month = Number(transaction.month);
  if (month >= 1 && month <= 12) return month;
  const budgetMonth = String(transaction.budgetMonth || "");
  const match = /^(\d{2})-\d{4}$/.exec(budgetMonth);
  if (match) return Number(match[1]);
  return Number(String(transaction.txnDate || "").slice(5, 7));
}

function populateYearOptions(selected = yearSelect.value) {
  const years = new Set([new Date().getFullYear(), ...declarations.map((item) => item.year)]);
  if (selected) years.add(Number(selected));
  const sorted = [...years].filter(Number.isSafeInteger).sort((first, second) => second - first);
  yearSelect.innerHTML = sorted.map((year) =>
    `<option value="${year}">${year}</option>`).join("");
  yearSelect.value = sorted.includes(Number(selected)) ? String(selected) : String(new Date().getFullYear());
}

function renderReport() {
  const year = Number(yearSelect.value);
  const category = categorySelect.value;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const elapsedMonths = year < currentYear ? 12 : year === currentYear ? currentMonth : 0;
  const remainingMonths = Math.max(12 - elapsedMonths, 0);
  const itemTotals = new Map();
  declarations.filter((declaration) =>
    declaration.year === year && (!category || declaration.category === category)
  ).forEach((declaration) => {
    const code = Number(declaration.itemCode);
    let item = itemTotals.get(code);
    if (!item) {
      item = {
        itemCode: code, itemName: declaration.itemName, category: declaration.category,
        budget: 0, actual: 0,
      };
      itemTotals.set(code, item);
    }
    item.budget += Number(declaration.expectedCost || 0);
  });
  transactions.forEach((transaction) => {
    if (transactionYear(transaction) !== year) return;
    if (year === currentYear && transactionMonthNumber(transaction) > currentMonth) return;
    const code = Number(transaction.itemCode);
    const item = itemTotals.get(code);
    if (item) item.actual += Number(transaction.amount || 0);
  });
  const rowsHtml = [...itemTotals.values()].sort((first, second) =>
    first.itemCode - second.itemCode
  ).map((item) => {
    let projected;
    if (year < currentYear) projected = item.actual;
    else if (year > currentYear) projected = item.budget;
    else if (item.actual === 0) projected = item.budget;
    else {
      const average = item.actual / elapsedMonths;
      projected = item.actual + average * remainingMonths;
    }
    const variance = item.budget - projected;
    const statusText = variance < -0.005 ? "Over forecast" : variance > 0.005 ? "Under forecast" : "On budget";
    const statusClass = variance < -0.005
      ? "forecast-at-completion-over"
      : variance > 0.005 ? "forecast-at-completion-under" : "";
    return `<tr>
      <td>${esc(item.itemCode)}</td><td>${esc(item.itemName)}</td><td>${esc(item.category)}</td>
      <td>${esc(formatAmount(item.budget))}</td><td>${esc(formatAmount(item.actual))}</td>
      <td>${esc(formatAmount(elapsedMonths ? item.actual / elapsedMonths : 0))}</td>
      <td>${esc(remainingMonths)}</td><td>${esc(formatAmount(projected))}</td>
      <td class="${statusClass}">${esc(formatAmount(variance))}</td>
      <td class="${statusClass}">${esc(statusText)}</td>
    </tr>`;
  }).join("");
  rows.innerHTML = rowsHtml || `<tr><td colspan="10">No declarations found for this year and category.</td></tr>`;
}

async function loadReportData() {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    try {
      await TaskTracker.init();
      [declarations, transactions] = await Promise.all([
        loadBudgetDeclarations(), loadBudgetTransactions(),
      ]);
      setStatus("");
    } catch (error) {
      declarations = getBudgetDeclarations();
      transactions = getBudgetTransactions();
      setStatus(`Could not refresh data: ${error.message}. Showing locally saved data.`, true);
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

yearSelect.addEventListener("change", renderReport);
categorySelect.addEventListener("change", renderReport);
document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  populateYearOptions();
  renderReport();
});
document.addEventListener("tracker:budget-transactions-changed", (event) => {
  transactions = event.detail.transactions;
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-forecast-at-completion") void loadReportData();
});
if (new URL(window.location.href).searchParams.get("route") === "budget-forecast-at-completion") {
  void loadReportData();
}
