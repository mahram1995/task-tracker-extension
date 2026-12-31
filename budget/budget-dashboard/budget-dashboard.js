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
const statementOfAffairsRows = $("statement-of-affairs-rows");
const statementOfAffairsTotal = $("statement-of-affairs-total");
const statementOfAffairsAsAt = $("statement-of-affairs-as-at");
const incomeExpenseStatementRows = $("budget-income-expense-statement-rows");
const incomeExpenseStatementPeriod = $("budget-income-expense-statement-period");
const itemActualChartTitle = $("budget-item-actual-chart-title");
const itemActualChartPeriod = $("budget-item-actual-chart-period");
const itemActualChartCategories = $("budget-item-actual-chart-categories");
const itemActualChartRows = $("budget-item-actual-chart-rows");
const itemActualComparisonCategories = $("budget-item-actual-comparison-categories");
const itemActualComparisonTitle = $("budget-item-actual-comparison-title");
const itemActualComparisonPeriod = $("budget-item-actual-comparison-period");
const itemActualComparisonLegend = $("budget-item-actual-comparison-legend");
const itemActualComparisonRows = $("budget-item-actual-comparison-rows");
const itemComparisonDialog = $("budget-item-comparison-dialog");
const itemComparisonDialogTitle = $("budget-item-comparison-dialog-title");
const itemComparisonPreviousTitle = $("budget-item-comparison-previous-title");
const itemComparisonSelectedTitle = $("budget-item-comparison-selected-title");
const itemComparisonPreviousRows = $("budget-item-comparison-previous-rows");
const itemComparisonSelectedRows = $("budget-item-comparison-selected-rows");
const incomeExpenseDialog = $("budget-income-expense-dialog");
const incomeExpenseDialogTitle = $("budget-income-expense-dialog-title");
const incomeExpenseDialogRows = $("budget-income-expense-dialog-rows");
const incomeExpenseDialogTotal = $("budget-income-expense-dialog-total");
const syncButton = $("budget-dashboard-sync");
let declarations = [];
let allBudgetDeclarations = [];
let transactions = [];
let glAccounts = [];
let loadingPromise = null;
let selectedChartCategory = "expense";
let selectedComparisonCategory = "expense";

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

function transactionDetailsButton(glCode, glName) {
  return `<button type="button" class="gl-transaction-details-button"
    data-gl-transaction-account="${TaskTracker.esc(glCode)}"
    aria-label="View transactions for ${TaskTracker.esc(glName)}"
    title="View transactions">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"></path>
      <circle cx="12" cy="12" r="3"></circle>
    </svg>
  </button>`;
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

function renderItemActualChart(year, month) {
  const category = categories[selectedChartCategory];
  const items = declarations
    .filter((declaration) => normalizeCategory(declaration.category) === selectedChartCategory)
    .map((declaration) => ({
      ...declaration,
      actualAmount: amountValue(declaration.actualCost),
    }))
    .filter((item) => item.actualAmount !== 0)
    .sort((first, second) =>
      second.actualAmount - first.actualAmount ||
      first.itemName.localeCompare(second.itemName) ||
      first.itemCode - second.itemCode);
  const maxAmount = Math.max(...items.map((item) => Math.abs(item.actualAmount)), 0);

  itemActualChartTitle.textContent = `Item Wise ${category}`;
  itemActualChartPeriod.textContent = `${months[month - 1]} ${year}`;
  itemActualChartRows.innerHTML = items.length
    ? items.map((item) => {
      const barWidth = Math.abs(item.actualAmount) / maxAmount * 100;
      const negativeClass = item.actualAmount < 0 ? " is-negative" : "";
      return `<li class="budget-item-actual-chart-row">
        <span class="budget-item-actual-chart-name">${TaskTracker.esc(item.itemName)}</span>
        <span class="budget-item-actual-chart-track">
          <span class="budget-item-actual-chart-bar${negativeClass}" style="width: ${barWidth}%"></span>
        </span>
        <span class="budget-item-actual-chart-value">${TaskTracker.esc(formatAmount(item.actualAmount))}</span>
      </li>`;
    }).join("")
    : '<li class="budget-item-actual-chart-empty">No actual amounts for this category in the selected month.</li>';
}

function renderItemActualComparisonChart(year, month) {
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const category = categories[selectedComparisonCategory];
  itemActualComparisonTitle.textContent = `Item Wise ${category} Actual Comparison`;
  const itemTotals = new Map();
  allBudgetDeclarations
    .filter((declaration) =>
      includeInBudgetSummary(declaration) &&
      normalizeCategory(declaration.category) === selectedComparisonCategory &&
      ((Number(declaration.year) === year && Number(declaration.month) === month) ||
        (Number(declaration.year) === previousYear && Number(declaration.month) === previousMonth)))
    .forEach((declaration) => {
      const itemCode = Number(declaration.itemCode);
      let item = itemTotals.get(itemCode);
      if (!item) {
        item = {
          itemCode,
          itemName: declaration.itemName,
          selectedAmount: 0,
          previousAmount: 0,
        };
        itemTotals.set(itemCode, item);
      }
      const amount = amountValue(declaration.actualCost);
      if (Number(declaration.year) === year && Number(declaration.month) === month) {
        item.selectedAmount += amount;
      } else {
        item.previousAmount += amount;
      }
    });

  const items = [...itemTotals.values()]
    .filter((item) => item.selectedAmount !== 0 || item.previousAmount !== 0)
    .sort((first, second) =>
      Math.abs(second.selectedAmount) - Math.abs(first.selectedAmount) ||
      first.itemName.localeCompare(second.itemName) ||
      first.itemCode - second.itemCode);
  const maxAmount = Math.max(...items.flatMap((item) =>
    [Math.abs(item.selectedAmount), Math.abs(item.previousAmount)]), 0);
  const selectedLabel = `${months[month - 1]} ${year}`;
  const previousLabel = `${months[previousMonth - 1]} ${previousYear}`;

  itemActualComparisonPeriod.textContent = `${selectedLabel} vs ${previousLabel}`;
  itemActualComparisonLegend.innerHTML = `
    <span class="budget-item-actual-comparison-legend-item">
      <span class="budget-item-actual-comparison-swatch" aria-hidden="true"></span>${TaskTracker.esc(selectedLabel)}
    </span>
    <span class="budget-item-actual-comparison-legend-item">
      <span class="budget-item-actual-comparison-swatch is-previous" aria-hidden="true"></span>${TaskTracker.esc(previousLabel)}
    </span>`;
  itemActualComparisonRows.innerHTML = items.length
    ? items.map((item) => {
      const selectedWidth = maxAmount ? Math.abs(item.selectedAmount) / maxAmount * 100 : 0;
      const previousWidth = maxAmount ? Math.abs(item.previousAmount) / maxAmount * 100 : 0;
      const selectedNegative = item.selectedAmount < 0 ? " is-negative" : "";
      const previousNegative = item.previousAmount < 0 ? " is-negative" : "";
      return `<li class="budget-item-actual-comparison-row">
        <span class="budget-item-actual-comparison-name">
          <button type="button" class="gl-transaction-details-button budget-item-comparison-details-button"
            data-item-transaction-details="${TaskTracker.esc(item.itemCode)}"
            data-item-name="${TaskTracker.esc(item.itemName)}"
            aria-label="Compare ${TaskTracker.esc(item.itemName)} transactions for ${TaskTracker.esc(previousLabel)} and ${TaskTracker.esc(selectedLabel)}"
            title="View transaction comparison">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </button>
          <span>${TaskTracker.esc(item.itemName)}</span>
        </span>
        <span class="budget-item-actual-comparison-series" aria-label="${TaskTracker.esc(selectedLabel)}: ${TaskTracker.esc(formatAmount(item.selectedAmount))}">
          <span class="budget-item-actual-comparison-track">
            <span class="budget-item-actual-comparison-bar${selectedNegative}" style="width: ${selectedWidth}%"></span>
          </span>
          <span class="budget-item-actual-comparison-value">${TaskTracker.esc(formatAmount(item.selectedAmount))}</span>
        </span>
        <span class="budget-item-actual-comparison-series" aria-label="${TaskTracker.esc(previousLabel)}: ${TaskTracker.esc(formatAmount(item.previousAmount))}">
          <span class="budget-item-actual-comparison-track">
            <span class="budget-item-actual-comparison-bar is-previous${previousNegative}" style="width: ${previousWidth}%"></span>
          </span>
          <span class="budget-item-actual-comparison-value">${TaskTracker.esc(formatAmount(item.previousAmount))}</span>
        </span>
      </li>`;
    }).join("")
    : `<li class="budget-item-actual-comparison-empty">
        No actual amounts for ${TaskTracker.esc(category)} in ${TaskTracker.esc(selectedLabel)} or ${TaskTracker.esc(previousLabel)}.
      </li>`;
}

function formatTransactionDate(value) {
  const dateText = String(value ?? "").slice(0, 10);
  const date = new Date(`${dateText}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value ?? "")
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function renderItemComparisonTransactions(target, itemCode, budgetMonth) {
  const itemTransactions = transactions
    .filter((transaction) =>
      Number(transaction.itemCode) === itemCode &&
      String(transaction.budgetMonth) === budgetMonth)
    .sort((first, second) =>
      String(first.txnDate).localeCompare(String(second.txnDate)) ||
      String(first.transactionId).localeCompare(String(second.transactionId)));
  target.innerHTML = itemTransactions.length
    ? itemTransactions.map((transaction) => `<tr>
        <td>${TaskTracker.esc(formatTransactionDate(transaction.txnDate))}</td>
        <td>${TaskTracker.esc(transaction.description || "")}</td>
        <td>${TaskTracker.esc(formatAmount(transaction.amount))}</td>
      </tr>`).join("")
    : '<tr><td class="budget-item-comparison-dialog-empty" colspan="3">No transactions for this item in this month.</td></tr>';
}

function openItemComparisonTransactions(itemCode, itemName) {
  const year = Number(yearSelect.value);
  const month = Number(monthSelect.value);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const selectedBudgetMonth = `${String(month).padStart(2, "0")}-${year}`;
  const previousBudgetMonth = `${String(previousMonth).padStart(2, "0")}-${previousYear}`;
  const selectedLabel = `${months[month - 1]} ${year}`;
  const previousLabel = `${months[previousMonth - 1]} ${previousYear}`;

  itemComparisonDialogTitle.textContent = `${itemName} — Transaction Comparison`;
  itemComparisonPreviousTitle.textContent = `Previous Month: ${previousLabel}`;
  itemComparisonSelectedTitle.textContent = `Selected Month: ${selectedLabel}`;
  renderItemComparisonTransactions(itemComparisonPreviousRows, itemCode, previousBudgetMonth);
  renderItemComparisonTransactions(itemComparisonSelectedRows, itemCode, selectedBudgetMonth);
  itemComparisonDialog.showModal();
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
        <td class="gl-account-name"><span>${TaskTracker.esc(account.glName)}</span>
          ${transactionDetailsButton(account.glCode, account.glName)}
        </td>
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

function calculateIncomeExpenseStatement(year, month) {
  const budgetMonth = `${String(month).padStart(2, "0")}-${year}`;
  const accountTotals = new Map();
  glAccounts.forEach((account) => {
    const category = normalizeCategory(account.category);
    if (category !== "expense" && category !== "expenses" && category !== "income") return;
    accountTotals.set(String(account.accountNumber), {
      ...account,
      category: category === "expenses" ? "expense" : category,
      debit: 0,
      credit: 0,
    });
  });

  transactions.filter((transaction) => transaction.budgetMonth === budgetMonth)
    .forEach((transaction) => {
      const amount = amountValue(transaction.amount);
      [[transaction.debitGl, "debit"], [transaction.creditGl, "credit"]]
        .forEach(([code, side]) => {
          const account = accountTotals.get(String(Number(code)));
          if (account) account[side] += amount;
        });
    });

  const statementAccounts = [...accountTotals.values()]
    .filter((account) => account.debit !== 0 || account.credit !== 0)
    .map((account) => ({
      ...account,
      balance: account.category === "expense"
        ? account.debit - account.credit
        : account.credit - account.debit,
    }))
    .sort((first, second) => first.accountNumber - second.accountNumber);
  const incomeAccounts = statementAccounts.filter((account) => account.category === "income");
  const expenseAccounts = statementAccounts.filter((account) => account.category === "expense");
  const totalIncome = incomeAccounts.reduce((total, account) => total + account.balance, 0);
  const totalExpense = expenseAccounts.reduce((total, account) => total + account.balance, 0);
  return {
    incomeAccounts,
    expenseAccounts,
    totalIncome,
    totalExpense,
    netIncome: totalIncome - totalExpense,
  };
}

function renderStatementOfAffairs(year, month, netIncome, incomeExpenseRowCount) {
  const budgetMonth = `${String(month).padStart(2, "0")}-${year}`;
  const assetTotals = new Map();
  const creditTotals = new Map();

  glAccounts.forEach((account) => {
    const category = normalizeCategory(account.category);
    const isAsset = category === "asset" || category === "assets";
    const isLiabilityOrEquity = category === "liability" || category === "liabilities" ||
      category === "equity" || category === "ownersequity";
    if (isAsset) {
      assetTotals.set(String(account.accountNumber), {
        accountNumber: account.accountNumber,
        accountName: account.accountName,
        category: "Assets",
        debit: 0,
        credit: 0,
      });
    } else if (isLiabilityOrEquity) {
      creditTotals.set(String(account.accountNumber), {
        accountNumber: account.accountNumber,
        accountName: account.accountName,
        category: category.startsWith("liab") ? "Liabilities" : "Owner's Equity",
        debit: 0,
        credit: 0,
      });
    }
  });

  transactions.filter((transaction) => transaction.budgetMonth === budgetMonth)
    .forEach((transaction) => {
      const amount = amountValue(transaction.amount);
      [[transaction.debitGl, "debit"], [transaction.creditGl, "credit"]].forEach(([code, side]) => {
        const codeStr = String(Number(code));
        if (assetTotals.has(codeStr)) assetTotals.get(codeStr)[side] += amount;
        if (creditTotals.has(codeStr)) creditTotals.get(codeStr)[side] += amount;
      });
    });

  const assets = [...assetTotals.values()]
    .map((account) => ({
      ...account,
      balance: account.debit - account.credit,
    }))
    .filter((account) => account.debit !== 0 || account.credit !== 0 || account.balance !== 0)
    .sort((a, b) => a.accountNumber - b.accountNumber);

  const liabilitiesAndEquity = [...creditTotals.values()]
    .map((account) => ({
      ...account,
      balance: account.credit - account.debit,
    }))
    .filter((account) => account.debit !== 0 || account.credit !== 0 || account.balance !== 0)
    .sort((a, b) => a.accountNumber - b.accountNumber);

  const openingOwnersEquity = 0;
  const liabilitiesAndEquityRows = [
    ...liabilitiesAndEquity,
    { type: "spacer" },
    { type: "opening-equity", accountName: "Opening Balance of OE", balance: openingOwnersEquity },
    { type: "net-income", accountName: "+ Net Income", balance: netIncome },
  ];
  const totalAssets = assets.reduce((sum, item) => sum + item.balance, 0);
  const totalLiabilitiesAndEquity = liabilitiesAndEquity.reduce((sum, item) => sum + item.balance, 0) +
    openingOwnersEquity + netIncome;

  const monthLastDay = new Date(year, month, 0).getDate();
  if (statementOfAffairsAsAt) {
    statementOfAffairsAsAt.textContent = `as at ${monthLastDay} ${months[month - 1]} ${year}`;
  }

  const maxRows = Math.max(assets.length, liabilitiesAndEquityRows.length, incomeExpenseRowCount - 1);
  const rowList = [];
  for (let i = 0; i < maxRows; i++) {
    const asset = assets[i];
    const liab = liabilitiesAndEquityRows[i];

    const assetCell = asset
      ? `<td class="soa-name-cell"><div class="soa-name-content"><span>${TaskTracker.esc(asset.accountName)}</span>${transactionDetailsButton(asset.accountNumber, asset.accountName)}</div></td><td class="soa-amount-cell">${TaskTracker.esc(formatAmount(asset.balance))}</td>`
      : i === 0 && !assets.length
        ? '<td colspan="2" class="soa-empty-row">No asset transactions for this period.</td>'
        : '<td></td><td></td>';

    let liabCell = '<td></td><td></td>';
    if (liab && liab.type === "spacer") {
      liabCell = '<td colspan="2" class="soa-equity-spacer"></td>';
    } else if (liab && liab.type === "opening-equity") {
      liabCell = `<td class="soa-name-cell"><div class="soa-name-content"><span>${TaskTracker.esc(liab.accountName)}</span><span class="soa-equity-inline-amount">${TaskTracker.esc(formatAmount(liab.balance))}</span></div></td><td class="soa-amount-cell"></td>`;
    } else if (liab && liab.type === "net-income") {
      const netIncomeAmount = TaskTracker.esc(formatAmount(liab.balance));
      liabCell = `<td class="soa-name-cell"><div class="soa-name-content"><span>${TaskTracker.esc(liab.accountName)}</span><span class="soa-equity-inline-amount">${netIncomeAmount}</span></div></td><td class="soa-amount-cell">${netIncomeAmount}</td>`;
    } else if (liab) {
      liabCell = `<td class="soa-name-cell"><div class="soa-name-content"><span>${TaskTracker.esc(liab.accountName)}</span>${transactionDetailsButton(liab.accountNumber, liab.accountName)}</div></td><td class="soa-amount-cell">${TaskTracker.esc(formatAmount(liab.balance))}</td>`;
    }

    const rowClass = !asset && !liab ? ' class="soa-padding-row"' : "";
    rowList.push(`<tr${rowClass}>${assetCell}${liabCell}</tr>`);
  }

  if (statementOfAffairsRows) {
    statementOfAffairsRows.innerHTML = rowList.join("");
  }

  if (statementOfAffairsTotal) {
    statementOfAffairsTotal.innerHTML = `<tr>
      <th scope="row">Total Assets</th>
      <td class="soa-total-amount">${TaskTracker.esc(formatAmount(totalAssets))}</td>
      <th scope="row">Total Liabilities &amp; Owner's Equity</th>
      <td class="soa-total-amount">${TaskTracker.esc(formatAmount(totalLiabilitiesAndEquity))}</td>
    </tr>`;
  }
  return maxRows;
}

function renderIncomeExpenseStatement(year, month, statement, affairsRowCount) {
  const { incomeAccounts, expenseAccounts, totalIncome, totalExpense, netIncome } = statement;
  const statementRowCount = incomeAccounts.length + expenseAccounts.length + 5;
  const blankRowsNeeded = Math.max(0, affairsRowCount + 1 - statementRowCount);
  const incomeBlankRowCount = Math.ceil(blankRowsNeeded / 2);
  const expenseBlankRowCount = Math.floor(blankRowsNeeded / 2);
  const blankRows = (count) => Array.from({ length: count }, () =>
    '<tr class="income-expense-padding-row"><td colspan="4"></td></tr>'
  ).join("");
  const accountRows = (accounts) => accounts.map((account) => `<tr>
    <td>${TaskTracker.esc(account.accountNumber)}</td>
    <td class="income-expense-account-name"><div class="income-expense-account-content">
      <span>${TaskTracker.esc(account.accountName)}</span>
      ${transactionDetailsButton(account.accountNumber, account.accountName)}
    </div></td>
    <td>${TaskTracker.esc(formatAmount(account.balance))}</td>
    <td></td>
  </tr>`).join("");
  const spacerRow = '<tr class="income-expense-spacer"><td colspan="4"></td></tr>';

  incomeExpenseStatementPeriod.textContent =
    `for the month of ${months[month - 1]}-${year}`;
  incomeExpenseStatementRows.innerHTML = [
    accountRows(incomeAccounts),
    blankRows(incomeBlankRowCount),
    `<tr class="income-expense-total"><td></td><th scope="row">Total Income</th><td></td><td>${TaskTracker.esc(formatAmount(totalIncome))}</td></tr>`,
    spacerRow,
    accountRows(expenseAccounts),
    blankRows(expenseBlankRowCount),
    `<tr class="income-expense-total"><td></td><th scope="row">Total Expense</th><td></td><td>${TaskTracker.esc(formatAmount(totalExpense))}</td></tr>`,
    spacerRow,
    `<tr class="income-expense-net"><td></td><th scope="row" colspan="2">Net Income (total income-total expense)</th><td>${TaskTracker.esc(formatAmount(netIncome))}</td></tr>`,
  ].join("");
}

function openGLTransactionDetails(glCode) {
  const accountNumber = Number(glCode);
  const summaryAccount = GL_SUMMARY_ACCOUNTS.find((item) => item.glCode === accountNumber);
  const account = glAccounts.find((item) => item.accountNumber === accountNumber) ||
    (summaryAccount
      ? {
        accountNumber,
        accountName: summaryAccount.glName,
        category: "Assets",
      }
      : null);
  if (!account) return;
  const budgetMonth = `${String(Number(monthSelect.value)).padStart(2, "0")}-${yearSelect.value}`;
  const accountTransactions = transactions
    .filter((transaction) => transaction.budgetMonth === budgetMonth &&
      (Number(transaction.debitGl) === account.accountNumber ||
        Number(transaction.creditGl) === account.accountNumber))
    .sort((first, second) => String(first.txnDate).localeCompare(String(second.txnDate)));
  let totalDebit = 0;
  let totalCredit = 0;
  incomeExpenseDialogRows.innerHTML = accountTransactions.length
    ? accountTransactions.map((transaction) => {
      const amount = amountValue(transaction.amount);
      const debit = Number(transaction.debitGl) === account.accountNumber ? amount : 0;
      const credit = Number(transaction.creditGl) === account.accountNumber ? amount : 0;
      totalDebit += debit;
      totalCredit += credit;
      return `<tr>
        <td>${TaskTracker.esc(transaction.txnDate || "")}</td>
        <td>${TaskTracker.esc(transaction.itemName || "")}</td>
        <td>${TaskTracker.esc(transaction.description || "")}</td>
        <td>${debit ? TaskTracker.esc(formatAmount(debit)) : ""}</td>
        <td>${credit ? TaskTracker.esc(formatAmount(credit)) : ""}</td>
      </tr>`;
    }).join("")
    : '<tr><td class="income-expense-dialog-empty" colspan="5">No transactions for this GL account in the selected month.</td></tr>';

  const category = normalizeCategory(account.category);
  const creditNormalCategory = ["income", "liability", "liabilities", "equity", "ownersequity"];
  const balance = creditNormalCategory.includes(category)
    ? totalCredit - totalDebit
    : totalDebit - totalCredit;
  incomeExpenseDialogTitle.textContent =
    `${account.accountNumber} — ${account.accountName} · ${months[Number(monthSelect.value) - 1].slice(0, 3)}-${yearSelect.value}`;
  incomeExpenseDialogTotal.innerHTML = `<tr>
    <th scope="row" colspan="3">Total</th>
    <td>${TaskTracker.esc(formatAmount(totalDebit))}</td>
    <td>${TaskTracker.esc(formatAmount(totalCredit))}</td>
  </tr>
  <tr>
    <th scope="row" colspan="4">Balance</th>
    <td>${TaskTracker.esc(formatAmount(balance))}</td>
  </tr>`;
  incomeExpenseDialog.showModal();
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
  const incomeExpenseStatement = calculateIncomeExpenseStatement(year, month);
  const incomeExpenseRowCount = incomeExpenseStatement.incomeAccounts.length +
    incomeExpenseStatement.expenseAccounts.length + 5;
  renderGLTransactionSummary(year, month);
  const affairsRowCount = renderStatementOfAffairs(
    year, month, incomeExpenseStatement.netIncome, incomeExpenseRowCount
  );
  renderIncomeExpenseStatement(year, month, incomeExpenseStatement, affairsRowCount);
  renderItemActualChart(year, month);
  renderItemActualComparisonChart(year, month);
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
      allBudgetDeclarations = await loadBudgetDeclarations();
    } catch (error) {
      console.error("Could not load budget declarations:", error);
      allBudgetDeclarations = getBudgetDeclarations();
      declarations = allBudgetDeclarations.filter((declaration) =>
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
itemActualChartCategories.addEventListener("change", (event) => {
  if (!event.target.matches('input[name="budget-item-actual-category"]')) return;
  selectedChartCategory = event.target.value;
  renderItemActualChart(Number(yearSelect.value), Number(monthSelect.value));
});
itemActualComparisonCategories.addEventListener("change", (event) => {
  if (!event.target.matches('input[name="budget-item-actual-comparison-category"]')) return;
  selectedComparisonCategory = event.target.value;
  renderItemActualComparisonChart(Number(yearSelect.value), Number(monthSelect.value));
});
itemActualComparisonRows.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-item-transaction-details]");
  if (!button) return;
  openItemComparisonTransactions(Number(button.dataset.itemTransactionDetails), button.dataset.itemName);
});
incomeExpenseStatementRows.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-gl-transaction-account]");
  if (button) openGLTransactionDetails(button.dataset.glTransactionAccount);
});
glTransactionRows.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-gl-transaction-account]");
  if (button) openGLTransactionDetails(button.dataset.glTransactionAccount);
});
if (statementOfAffairsRows) {
  statementOfAffairsRows.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-gl-transaction-account]");
    if (button) openGLTransactionDetails(button.dataset.glTransactionAccount);
  });
}
$("budget-income-expense-dialog-close").addEventListener("click", () => incomeExpenseDialog.close());
$("budget-item-comparison-dialog-close").addEventListener("click", () => itemComparisonDialog.close());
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
  allBudgetDeclarations = event.detail.declarations;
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
