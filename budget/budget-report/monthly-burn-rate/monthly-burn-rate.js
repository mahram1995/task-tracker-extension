"use strict";

const {
  $, esc, loadBudgetDeclarations, getBudgetDeclarations,
  loadBudgetTransactions, getBudgetTransactions,
} = TaskTracker;
const monthSelect = $("monthly-burn-rate-month");
const categorySelect = $("monthly-burn-rate-category");
const rows = $("monthly-burn-rate-rows");
const status = $("monthly-burn-rate-status");
let declarations = [];
let transactions = [];
let loadingPromise = null;

function monthValue(date) {
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()}`;
}

function monthLabel(value) {
  const [month, year] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "long", year: "numeric",
  });
}

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function transactionMonth(transaction) {
  if (/^\d{2}-\d{4}$/.test(String(transaction.budgetMonth || ""))) {
    return transaction.budgetMonth;
  }

  function monthOrder(value) {
    const [month, year] = value.split("-").map(Number);
    return year * 12 + month;
  }
  const date = String(transaction.txnDate || "").slice(0, 10);
  return /^\d{4}-\d{2}/.test(date) ? `${date.slice(5, 7)}-${date.slice(0, 4)}` : "";
}

function populateMonthOptions(selected = monthSelect.value) {
  const months = new Set([
    monthValue(new Date()),
    ...declarations.map((item) => item.budgetMonth),
    ...transactions.map(transactionMonth),
  ]);
  const sorted = [...months].filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return firstYear - secondYear || firstMonth - secondMonth;
    });
  monthSelect.innerHTML = sorted.map((month) =>
    `<option value="${esc(month)}">${esc(monthLabel(month))}</option>`).join("");
  monthSelect.value = sorted.includes(selected) ? selected : monthValue(new Date());
}

function daysInMonth(value) {
  const [month, year] = value.split("-").map(Number);
  return new Date(year, month, 0).getDate();
}

function renderReport() {
  const selectedMonth = monthSelect.value;
  const category = categorySelect.value;
  if (!selectedMonth) return;
  const now = new Date();
  const currentMonth = monthValue(now);
  const [month, year] = selectedMonth.split("-").map(Number);
  const monthDays = daysInMonth(selectedMonth);
  const elapsed = monthOrder(selectedMonth) < monthOrder(currentMonth)
    ? monthDays
    : selectedMonth === currentMonth ? now.getDate() : 0;
  const remaining = monthOrder(selectedMonth) < monthOrder(currentMonth)
    ? 0
    : selectedMonth === currentMonth ? Math.max(monthDays - now.getDate(), 0) : monthDays;
  const itemTotals = new Map();
  declarations.filter((declaration) =>
    declaration.budgetMonth === selectedMonth && (!category || declaration.category === category)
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
  transactions.filter((transaction) =>
    transactionMonth(transaction) === selectedMonth
  ).forEach((transaction) => {
    const item = itemTotals.get(Number(transaction.itemCode));
    if (item) item.actual += Number(transaction.amount || 0);
  });
  const rowsHtml = [...itemTotals.values()].sort((first, second) =>
    first.itemCode - second.itemCode
  ).map((item) => {
    const averageDaily = elapsed ? item.actual / elapsed : 0;
    let projected;
    if (monthOrder(selectedMonth) < monthOrder(currentMonth)) projected = item.actual;
    else if (monthOrder(selectedMonth) > monthOrder(currentMonth)) projected = item.budget;
    else if (item.actual === 0) projected = item.budget;
    else projected = item.actual + averageDaily * remaining;
    const budgetRemaining = item.budget - item.actual;
    const variance = item.budget - projected;
    const statusText = variance < -0.005 ? "Over forecast" : variance > 0.005 ? "Under forecast" : "On budget";
    const statusClass = variance < -0.005
      ? "monthly-burn-rate-over"
      : variance > 0.005 ? "monthly-burn-rate-under" : "";
    return `<tr>
      <td>${esc(item.itemCode)}</td><td>${esc(item.itemName)}</td><td>${esc(item.category)}</td>
      <td>${esc(formatAmount(item.budget))}</td><td>${esc(formatAmount(item.actual))}</td>
      <td>${esc(formatAmount(averageDaily))}</td><td>${esc(elapsed)}</td><td>${esc(remaining)}</td>
      <td>${esc(formatAmount(projected))}</td><td>${esc(formatAmount(budgetRemaining))}</td>
      <td class="${statusClass}">${esc(formatAmount(variance))}</td>
      <td class="${statusClass}">${esc(statusText)}</td>
    </tr>`;
  }).join("");
  rows.innerHTML = rowsHtml || `<tr><td colspan="12">No declarations found for this month and category.</td></tr>`;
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
    populateMonthOptions();
    renderReport();
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

monthSelect.addEventListener("change", renderReport);
categorySelect.addEventListener("change", renderReport);
document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  populateMonthOptions();
  renderReport();
});
document.addEventListener("tracker:budget-transactions-changed", (event) => {
  transactions = event.detail.transactions;
  populateMonthOptions();
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-monthly-burn-rate") void loadReportData();
});
if (new URL(window.location.href).searchParams.get("route") === "budget-monthly-burn-rate") {
  void loadReportData();
}
