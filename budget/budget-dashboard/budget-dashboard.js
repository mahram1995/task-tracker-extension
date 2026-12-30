"use strict";

const {
  $, loadBudgetDeclarations, getBudgetDeclarations, loadBudgetTransactions,
  getBudgetTransactions, loadBudgetGLAccounts, getBudgetGLAccounts,
  isGoogleSheetsReady, toast,
} = TaskTracker;
const yearSelect = $("budget-summary-year");
const monthSelect = $("budget-summary-month");
const rows = $("budget-summary-rows");
const debitItemRows = $("budget-debit-item-rows");
const creditItemRows = $("budget-credit-item-rows");
const glTransactionRows = $("budget-gl-transaction-summary-rows");
const glTransactionTotal = $("budget-gl-transaction-summary-total");
const syncButton = $("budget-dashboard-sync");
let declarations = [];
let transactions = [];
let glAccounts = [];
let loadingPromise = null;

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const categories = {
  expense: "Expense",
  asset: "Asset",
  liability: "Liability",
  income: "Income",
  ownersequity: "Owners Equity",
};
const GL_SUMMARY_ACCOUNTS = [
  { glCode: 10101001, glName: "Cash on hand" },
  { glCode: 10101002, glName: "AIBL - 0021130142166" },
  { glCode: 10101003, glName: "Bikash - 01710279904" },
  { glCode: 10101004, glName: "Bikash - 01303634515" },
  { glCode: 10101005, glName: "Nagod - 01303634515" },
  { glCode: 10101010, glName: "GL Account 10101010" },
];

function normalizeCategory(value) {
  return String(value || "").trim().toLocaleLowerCase().replace(/[^a-z]/g, "");
}

function includeInBudgetSummary(declaration) {
  return normalizeCategory(declaration.itemType) !== "glitem";
}

function categoryAmount(category, field) {
  return declarations.reduce((total, declaration) => {
    if (normalizeCategory(declaration.category) !== category) return total;
    return total + amountValue(declaration[field]);
  }, 0);
}

function amountValue(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const text = String(value).trim();
  const isParenthesizedNegative = /^\(.*\)$/.test(text);
  const numericText = text.replace(/,/g, "").replace(/[^\d.-]/g, "");
  const amount = Number(numericText);
  if (!Number.isFinite(amount)) return 0;
  return isParenthesizedNegative ? -Math.abs(amount) : amount;
}

function formatAmount(value) {
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatPercent(value, total) {
  const percent = total === 0 ? 0 : value / total * 100;
  return `${percent.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function amountCell(value, total = false) {
  return `<td${total ? ' class="summary-total"' : ""}>${TaskTracker.esc(formatAmount(value))}</td>`;
}

function renderItemTable(target, includedCategories, budgetTotal, actualTotal) {
  const items = declarations
    .filter((declaration) => includedCategories.includes(normalizeCategory(declaration.category)))
    .map((declaration) => ({
      ...declaration,
      budgetAmount: amountValue(declaration.expectedCost),
      actualAmount: amountValue(declaration.actualCost),
    }))
    .sort((first, second) =>
      second.actualAmount - first.actualAmount ||
      first.itemName.localeCompare(second.itemName) ||
      first.itemCode - second.itemCode);

  target.innerHTML = items.length
    ? items.map((item, index) => `<tr>
        <td>${index + 1}</td>
        <td>${TaskTracker.esc(item.itemCode)}</td>
        <td class="item-name-cell">${TaskTracker.esc(item.itemName)}</td>
        <td>${TaskTracker.esc(item.category)}</td>
        <td>${TaskTracker.esc(formatAmount(item.budgetAmount))}</td>
        <td>${TaskTracker.esc(formatAmount(item.actualAmount))}</td>
        <td>${TaskTracker.esc(formatAmount(item.budgetAmount - item.actualAmount))}</td>
        <td>${formatPercent(item.budgetAmount, budgetTotal)}</td>
        <td>${formatPercent(item.actualAmount, actualTotal)}</td>
      </tr>`).join("")
    : '<tr><td class="empty-item-row" colspan="9">No budget items for this period.</td></tr>';
}

function renderGLTransactionSummary(year, month) {
  const budgetMonth = `${String(month).padStart(2, "0")}-${year}`;
  const accountTotals = new Map(GL_SUMMARY_ACCOUNTS.map(({ glCode, glName }) => {
    const account = glAccounts.find((item) => item.accountNumber === glCode);
    return [String(glCode), {
      glCode,
      glName: account ? account.accountName : glName,
      debit: 0,
      credit: 0,
    }];
  }));
  transactions.filter((transaction) => transaction.budgetMonth === budgetMonth)
    .forEach((transaction) => {
      const debitCode = Number(transaction.debitGl);
      const creditCode = Number(transaction.creditGl);
      const amount = amountValue(transaction.amount);
      [
        [debitCode, "debit"],
        [creditCode, "credit"],
      ].forEach(([code, side]) => {
        if (!Number.isSafeInteger(code) || code < 1) return;
        const total = accountTotals.get(String(code));
        if (!total) return;
        total[side] += amount;
      });
    });

  const accounts = [...accountTotals.values()];
  const totalDebit = accounts.reduce((total, account) => total + account.debit, 0);
  const totalCredit = accounts.reduce((total, account) => total + account.credit, 0);
  glTransactionRows.innerHTML = accounts.length
    ? accounts.map((account) => `<tr>
        <td>${TaskTracker.esc(account.glCode.toLocaleString("en-US"))}</td>
        <td class="gl-account-name">${TaskTracker.esc(account.glName)}</td>
        <td>${TaskTracker.esc(formatAmount(account.debit))}</td>
        <td>${TaskTracker.esc(formatAmount(account.credit))}</td>
        <td>${TaskTracker.esc(formatAmount(account.debit - account.credit))}</td>
      </tr>`).join("")
    : '<tr><td class="empty-gl-transaction-row" colspan="5">No budget transactions for this period.</td></tr>';
  glTransactionTotal.innerHTML = `<tr>
    <th scope="row" colspan="2">Total</th>
    <td>${TaskTracker.esc(formatAmount(totalDebit))}</td>
    <td>${TaskTracker.esc(formatAmount(totalCredit))}</td>
    <td>${TaskTracker.esc(formatAmount(totalDebit - totalCredit))}</td>
  </tr>`;
}

function renderSummary() {
  const year = Number(yearSelect.value);
  const month = Number(monthSelect.value);
  const selectedDeclarations = getBudgetDeclarations().filter((declaration) =>
    declaration.year === year && declaration.month === month &&
    includeInBudgetSummary(declaration));
  declarations = selectedDeclarations;

  const planned = {};
  const actual = {};
  Object.keys(categories).forEach((category) => {
    planned[category] = categoryAmount(category, "expectedCost");
    actual[category] = categoryAmount(category, "actualCost");
  });
  const plannedDebit = planned.expense + planned.asset;
  const plannedCredit = planned.liability + planned.income + planned.ownersequity;
  const actualDebit = actual.expense + actual.asset;
  const actualCredit = actual.liability + actual.income + actual.ownersequity;
  const balance = {};
  Object.keys(categories).forEach((category) => {
    balance[category] = planned[category] - actual[category];
  });
  const debitBalance = balance.expense + balance.asset;
  const creditBalance = balance.liability + balance.income + balance.ownersequity;

  rows.innerHTML = [
    `<tr>
      <th scope="row">Planned Budget</th>
      ${amountCell(planned.expense)}
      ${amountCell(planned.asset)}
      ${amountCell(plannedDebit, true)}
      ${amountCell(planned.liability)}
      ${amountCell(planned.income)}
      ${amountCell(planned.ownersequity)}
      ${amountCell(plannedCredit, true)}
    </tr>`,
    `<tr>
      <th scope="row">Total Actual</th>
      ${amountCell(actual.expense)}
      ${amountCell(actual.asset)}
      ${amountCell(actualDebit, true)}
      ${amountCell(actual.liability)}
      ${amountCell(actual.income)}
      ${amountCell(actual.ownersequity)}
      ${amountCell(actualCredit, true)}
    </tr>`,
    `<tr class="balance-row">
      <th scope="row">Balance</th>
      ${amountCell(balance.expense)}
      ${amountCell(balance.asset)}
      ${amountCell(debitBalance, true)}
      ${amountCell(balance.liability)}
      ${amountCell(balance.income)}
      ${amountCell(balance.ownersequity)}
      ${amountCell(creditBalance, true)}
    </tr>`,
  ].join("");

  $("budget-balance-value").textContent = formatAmount(actualCredit - actualDebit);
  $("budget-planned-balance").textContent = formatAmount(plannedCredit - plannedDebit);
  renderGLTransactionSummary(year, month);
  renderItemTable(debitItemRows, ["expense", "asset"], plannedDebit, actualDebit);
  renderItemTable(creditItemRows, ["liability", "income", "ownersequity"], plannedCredit, actualCredit);
}

function populatePeriodOptions() {
  const now = new Date();
  const years = [];
  for (let year = 2023; year <= now.getFullYear(); year++) {
    years.push(`<option value="${year}">${year}</option>`);
  }
  yearSelect.innerHTML = years.join("");
  monthSelect.innerHTML = months.map((month, index) =>
    `<option value="${index + 1}">${month}</option>`
  ).join("");
  yearSelect.value = String(now.getFullYear());
  monthSelect.value = String(now.getMonth() + 1);
}

async function loadSummaryData() {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    let loaded = true;
    try {
      declarations = await loadBudgetDeclarations();
    } catch (error) {
      console.error("Could not load budget declarations:", error);
      declarations = getBudgetDeclarations().filter((declaration) =>
        declaration.year === Number(yearSelect.value) &&
        declaration.month === Number(monthSelect.value));
      toast(`Could not load budget declarations: ${error.message}`);
      loaded = false;
    }
    try {
      transactions = await loadBudgetTransactions();
    } catch (error) {
      console.error("Could not load budget transactions:", error);
      transactions = getBudgetTransactions();
      toast(`Could not load budget transactions: ${error.message}`);
      loaded = false;
    }
    try {
      glAccounts = await loadBudgetGLAccounts();
    } catch (error) {
      console.error("Could not load budget GL accounts:", error);
      glAccounts = getBudgetGLAccounts();
      toast(`Could not load budget GL accounts: ${error.message}`);
      loaded = false;
    }
    renderSummary();
    return loaded;
  })();
  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

populatePeriodOptions();
renderSummary();
yearSelect.addEventListener("change", renderSummary);
monthSelect.addEventListener("change", renderSummary);
syncButton.addEventListener("click", async () => {
  if (!isGoogleSheetsReady()) {
    toast("Connect Google Sheets in Settings before syncing budget data.");
    return;
  }
  syncButton.disabled = true;
  syncButton.textContent = "Syncing...";
  try {
    if (await loadSummaryData()) toast("Budget data synced from Google Sheets.");
  } finally {
    syncButton.disabled = false;
    syncButton.textContent = "Sync Sheet Data";
  }
});
document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  renderSummary();
});
document.addEventListener("tracker:budget-transactions-changed", (event) => {
  transactions = event.detail.transactions;
  renderSummary();
});
document.addEventListener("tracker:budget-gl-changed", (event) => {
  glAccounts = event.detail.accounts;
  renderSummary();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-dashboard") void loadSummaryData();
});

(async function initBudgetDashboard() {
  try {
    await TaskTracker.init();
    await loadSummaryData();
  } catch (error) {
    console.error("Could not initialize the budget summary:", error);
    toast(`Could not initialize the budget summary: ${error.message}`);
  }
})();
