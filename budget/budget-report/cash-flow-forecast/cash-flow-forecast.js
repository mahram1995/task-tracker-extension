"use strict";

const {
  $, esc, loadBudgetDeclarations, getBudgetDeclarations,
  loadBudgetTransactions, getBudgetTransactions,
} = TaskTracker;
const startSelect = $("cash-flow-forecast-start");
const openingInput = $("cash-flow-forecast-opening");
const rows = $("cash-flow-forecast-rows");
const status = $("cash-flow-forecast-status");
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

function shiftMonth(value, offset) {
  const [month, year] = value.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return monthValue(date);
}

function monthOrder(value) {
  const [month, year] = value.split("-").map(Number);
  return year * 12 + month;
}

function formatAmount(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.hidden = !message;
}

function categoryKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z]/g, "");
}

function transactionMonth(transaction) {
  if (/^\d{2}-\d{4}$/.test(String(transaction.budgetMonth || ""))) {
    return transaction.budgetMonth;
  }
  const date = String(transaction.txnDate || "").slice(0, 10);
  if (/^\d{4}-\d{2}/.test(date)) {
    return `${date.slice(5, 7)}-${date.slice(0, 4)}`;
  }
  return "";
}

function populateStartOptions(selected = startSelect.value) {
  const months = new Set([
    monthValue(new Date()),
    ...declarations.map((declaration) => declaration.budgetMonth),
    ...transactions.map(transactionMonth),
  ]);
  const sorted = [...months].filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return firstYear - secondYear || firstMonth - secondMonth;
    });
  startSelect.innerHTML = sorted.map((month) =>
    `<option value="${esc(month)}">${esc(monthLabel(month))}</option>`).join("");
  startSelect.value = sorted.includes(selected) ? selected : monthValue(new Date());
}

function renderReport() {
  const start = startSelect.value;
  if (!start) return;
  const now = new Date();
  const currentMonth = monthValue(now);
  let closingCash = Number(openingInput.value);
  if (!Number.isFinite(closingCash)) closingCash = 0;
  const cells = [];
  for (let offset = 0; offset < 12; offset++) {
    const month = shiftMonth(start, offset);
    const plannedIncome = declarations
      .filter((declaration) => declaration.budgetMonth === month &&
        categoryKey(declaration.category) === "income")
      .reduce((sum, declaration) => sum + Number(declaration.expectedCost || 0), 0);
    const plannedExpense = declarations
      .filter((declaration) => declaration.budgetMonth === month &&
        categoryKey(declaration.category) === "expense")
      .reduce((sum, declaration) => sum + Number(declaration.expectedCost || 0), 0);
    const actualIncome = transactions
      .filter((transaction) => transactionMonth(transaction) === month &&
        categoryKey(transaction.category) === "income")
      .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    const actualExpense = transactions
      .filter((transaction) => transactionMonth(transaction) === month &&
        categoryKey(transaction.category) === "expense")
      .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    let forecastIncome;
    let forecastExpense;
    if (monthOrder(month) < monthOrder(currentMonth)) {
      forecastIncome = actualIncome;
      forecastExpense = actualExpense;
    } else if (monthOrder(month) === monthOrder(currentMonth)) {
      forecastIncome = actualIncome + Math.max(plannedIncome - actualIncome, 0);
      forecastExpense = actualExpense + Math.max(plannedExpense - actualExpense, 0);
    } else {
      forecastIncome = plannedIncome;
      forecastExpense = plannedExpense;
    }
    const net = forecastIncome - forecastExpense;
    closingCash += net;
    cells.push(`<tr>
      <td>${esc(monthLabel(month))}</td>
      <td>${esc(formatAmount(plannedIncome))}</td>
      <td>${esc(formatAmount(actualIncome))}</td>
      <td>${esc(formatAmount(forecastIncome))}</td>
      <td>${esc(formatAmount(plannedExpense))}</td>
      <td>${esc(formatAmount(actualExpense))}</td>
      <td>${esc(formatAmount(forecastExpense))}</td>
      <td class="${net < 0 ? "cash-flow-forecast-negative" : ""}">${esc(formatAmount(net))}</td>
      <td class="${closingCash < 0 ? "cash-flow-forecast-negative" : ""}">${esc(formatAmount(closingCash))}</td>
    </tr>`);
  }
  rows.innerHTML = cells.join("");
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
    populateStartOptions();
    renderReport();
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

startSelect.addEventListener("change", renderReport);
openingInput.addEventListener("input", renderReport);
document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  populateStartOptions();
  renderReport();
});
document.addEventListener("tracker:budget-transactions-changed", (event) => {
  transactions = event.detail.transactions;
  populateStartOptions();
  renderReport();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-cash-flow-forecast") void loadReportData();
});
if (new URL(window.location.href).searchParams.get("route") === "budget-cash-flow-forecast") {
  void loadReportData();
}
