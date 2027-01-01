"use strict";

const PAGE_SIZE = 15;
const {
  $, esc, BUDGET_ITEM_CATEGORIES, loadBudgetGLAccounts, loadBudgetItems, getBudgetItems,
  loadBudgetDeclarations, getBudgetDeclarations, previewBudgetDeclarationId,
  saveBudgetDeclaration, deleteBudgetDeclaration, isGoogleSheetsReady,
} = TaskTracker;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthSelect = $("budget-declaration-month");
const itemSelect = $("budget-declaration-item");
const itemPicker = $("budget-declaration-item-picker");
const itemTrigger = $("budget-declaration-item-trigger");
const itemPopup = $("budget-declaration-item-popup");
const itemSearch = $("budget-declaration-item-search");
const itemResults = $("budget-declaration-item-results");
const expectedCostInput = $("budget-declaration-expected-cost");
const form = $("budget-declaration-form");
const dialog = $("budget-declaration-dialog");
const saveButton = $("budget-declaration-save");
const saveSpinner = $("budget-declaration-save-spinner");
const saveButtonLabel = $("budget-declaration-save-label");
const cancelButton = $("budget-declaration-cancel");
const status = $("budget-declaration-status");
const pageStatus = $("budget-declaration-page-status");
const categoryFilter = $("budget-declaration-category-filter");
const nameFilter = $("budget-declaration-name-filter");
const yearFilter = $("budget-declaration-year-filter");
const monthFilter = $("budget-declaration-month-filter");
const tbody = $("budget-declarations-table").querySelector("tbody");
const summaryRows = $("budget-declaration-summary-rows");
const summaryBalance = $("budget-declaration-summary-balance-value");
const previousDialog = $("budget-declaration-previous-dialog");
const previousForm = $("budget-declaration-previous-form");
const targetMonthSelect = $("budget-declaration-target-month");
const previousMonthSelect = $("budget-declaration-previous-month");
const previousStatus = $("budget-declaration-previous-status");
const previousTbody = $("budget-declaration-previous-table").querySelector("tbody");
const previousEmpty = $("budget-declaration-previous-empty");
const previousSaveButton = $("budget-declaration-previous-save");
const previousCancelButton = $("budget-declaration-previous-cancel");
const previousSummaryRows = $("budget-declaration-previous-summary-rows");
const previousSummaryBalance = $("budget-declaration-previous-summary-balance");
let budgetItems = [];
let declarations = [];
let selectableBudgetItems = [];
let page = 1;
let editingBudgetId = null;
let savingDeclaration = false;
let dataReady = false;
let loadingPromise = null;
let previousRows = [];
let savingPrevious = false;
let fixedPreviousSummary = null;

function monthValue(year, month) {
  return `${String(month).padStart(2, "0")}-${year}`;
}

function monthLabel(year, month) {
  return monthValue(year, month);
}

function currentMonthValue() {
  const now = new Date();
  return monthValue(now.getFullYear(), now.getMonth() + 1);
}

function formatCost(value) {
  if (value == null || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : String(value);
}

function amountValue(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const text = String(value).trim();
  const parenthesizedNegative = /^\(.*\)$/.test(text);
  const numericText = text.replace(/,/g, "").replace(/[^0-9.-]/g, "");
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(numericText)) return 0;
  const amount = Number(numericText);
  if (!Number.isFinite(amount)) return 0;
  return parenthesizedNegative ? -Math.abs(amount) : amount;
}

function canDeleteDeclaration(declaration) {
  if (declaration.actualCost == null || String(declaration.actualCost).trim() === "") return true;
  const text = String(declaration.actualCost).trim();
  const numericText = text.replace(/,/g, "").replace(/[^0-9.-]/g, "");
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(numericText)) return false;
  const actualCost = Number(numericText);
  return Number.isFinite(actualCost) && actualCost === 0;
}

function categoryKey(value) {
  return String(value || "").trim().toLocaleLowerCase().replace(/[^a-z]/g, "");
}

function populateMonthOptions() {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const options = [];
  for (let year = 2023; year <= nextMonth.getFullYear(); year++) {
    const lastMonth = year === nextMonth.getFullYear() ? nextMonth.getMonth() + 1 : 12;
    for (let month = 1; month <= lastMonth; month++) {
      options.push(`<option value="${monthValue(year, month)}">${esc(monthLabel(year, month))}</option>`);
    }

  }
  monthSelect.innerHTML = options.join("");
  monthSelect.value = currentMonthValue();
}

function populatePreviousMonthOptions() {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const targetOptions = [];
  for (let year = 2023; year <= nextMonth.getFullYear(); year++) {
    const lastMonth = year === nextMonth.getFullYear() ? nextMonth.getMonth() + 1 : 12;
    for (let month = 1; month <= lastMonth; month++) {
      targetOptions.push(`<option value="${monthValue(year, month)}">${esc(monthLabel(year, month))}</option>`);
    }
  }
  targetMonthSelect.innerHTML = targetOptions.join("");
  targetMonthSelect.value = currentMonthValue();
  const previousMonths = [...new Set(declarations.map((declaration) => declaration.budgetMonth))]
    .filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return secondYear - firstYear || secondMonth - firstMonth;
    });
  previousMonthSelect.innerHTML = previousMonths.length
    ? previousMonths.map((month) => `<option value="${esc(month)}">${esc(month)}</option>`).join("")
    : '<option value="">No previous declaration month</option>';
  previousMonthSelect.value = previousMonths.find((month) =>
    month !== targetMonthSelect.value) || previousMonths[0] || "";
}

function previousStatusText(element, message, kind = "") {
  element.textContent = message;
  element.className = "budget-declaration-status";
  if (kind) element.classList.add(kind);
  element.hidden = !message;
}

function previousRowsReady() {
  return previousRows.some((row) => row.status !== "Already declared" &&
    row.status !== "Saved" && row.status !== "Saved locally" &&
    row.status !== "Saved locally; sync pending");
}

function previousChange(row) {
  const previous = amountValue(row.previousExpected);
  const current = row.newAmount === "" ? NaN : Number(row.newAmount);
  return Number.isFinite(current) ? current - previous : NaN;
}

function renderPreviousSummary() {
  const totals = {
    previous: { expense: 0, asset: 0, liability: 0, income: 0, ownersequity: 0 },
    new: { expense: 0, asset: 0, liability: 0, income: 0, ownersequity: 0 },
  };
  previousRows.forEach((row) => {
    const category = categoryKey(row.category);
    if (!(category in totals.previous)) return;
    totals.previous[category] += amountValue(row.previousExpected);
    const current = row.newAmount === "" ? NaN : Number(row.newAmount);
    if (Number.isFinite(current)) totals.new[category] += current;
  });
  const previousValues = fixedPreviousSummary
    ? fixedPreviousSummary.slice()
    : rowValuesFromTotals(totals.previous);
  const previousCodes = new Set(previousRows.map((row) => row.itemCode));
  declarations
    .filter((declaration) => declaration.budgetMonth === targetMonthSelect.value &&
      !previousCodes.has(declaration.itemCode))
    .forEach((declaration) => {
      const category = categoryKey(declaration.category);
      if (category in totals.new) totals.new[category] += amountValue(declaration.expectedCost);
    });
  const rowValues = (kind) => {
    const values = totals[kind];
    return [
      values.expense, values.asset, values.expense + values.asset,
      values.liability, values.income, values.ownersequity,
      values.liability + values.income + values.ownersequity,
    ];
  };
  const newValues = rowValues("new");
  const differenceValues = newValues.map((value, index) => value - previousValues[index]);
  const cell = (value, total = false) =>
    `<td${total ? ' class="summary-total"' : ""}>${esc(value.toLocaleString("en-US", { maximumFractionDigits: 2 }))}</td>`;
  const row = (label, values) => `<tr><th scope="row">${esc(label)}</th>` +
    values.map((value, index) => cell(value, index === 2 || index === 6)).join("") + "</tr>";
  previousSummaryRows.innerHTML =
    row("Previous", previousValues) +
    row("New", newValues) +
    row("Difference", differenceValues);
  const newBalance = newValues[6] - newValues[2];
  previousSummaryBalance.textContent = newBalance.toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
}

function rowValuesFromTotals(values) {
  return [
    values.expense, values.asset, values.expense + values.asset,
    values.liability, values.income, values.ownersequity,
    values.liability + values.income + values.ownersequity,
  ];
}

function renderPreviousRows() {
  previousTbody.innerHTML = previousRows.map((row) => {
    const disabled = row.status === "Already declared" || row.status === "Saved" ||
      row.status === "Saved locally" || row.status === "Saved locally; sync pending" ||
      savingPrevious;
    const statusClass = row.statusKind === "error"
      ? "budget-declaration-previous-row-error"
      : row.statusKind === "success" ? "budget-declaration-previous-row-success" : "";
    const change = previousChange(row);
    const changeClass = Number.isFinite(change) && change > 0
      ? "budget-declaration-previous-change-increase"
      : Number.isFinite(change) && change < 0
        ? "budget-declaration-previous-change-decrease" : "";
    return `<tr>
      <td>${esc(row.itemCode)}</td>
      <td>${esc(row.itemName)}</td>
      <td>${esc(row.category)}</td>
      <td>${esc(row.glNumber == null ? "" : Number(row.glNumber).toLocaleString("en-US"))}</td>
      <td>${esc(formatCost(row.previousExpected))}</td>
      <td>${esc(formatCost(row.previousActual))}</td>
      <td><input type="number" step="any" data-previous-amount="${esc(row.budgetId)}"
        value="${esc(row.newAmount)}"${disabled ? " disabled" : ""}></td>
      <td class="${changeClass}">${esc(Number.isFinite(change)
        ? `${change > 0 ? "+" : ""}${change.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
        : "—")}</td>
      <td class="${statusClass}">${esc(row.status || "Ready")}</td>
      <td><div class="budget-declaration-previous-row-actions">
        <button type="button" class="ghost danger" data-remove-previous="${esc(row.budgetId)}"${savingPrevious || row.status === "Saved" || row.status === "Saved locally" || row.status === "Saved locally; sync pending" ? " disabled" : ""}>Remove</button>
      </div></td>
    </tr>`;
  }).join("");
  previousEmpty.hidden = previousRows.length > 0;
  previousEmpty.textContent = previousRows.length ? "" : "No declarations in the selected previous month.";
  previousSaveButton.disabled = savingPrevious || !previousRowsReady();
  previousSaveButton.textContent = savingPrevious ? "Saving declarations..." : "Save declarations";
  renderPreviousSummary();
}

function loadPreviousRows() {
  const previousMonth = previousMonthSelect.value;
  const targetMonth = targetMonthSelect.value;
  const targetDeclarations = new Map(declarations
    .filter((declaration) => declaration.budgetMonth === targetMonth)
    .map((declaration) => [declaration.itemCode, declaration]));
  previousRows = declarations
    .filter((declaration) => declaration.budgetMonth === previousMonth)
    .sort((first, second) => first.itemCode - second.itemCode)
    .map((declaration) => ({
      budgetId: declaration.budgetId,
      itemCode: declaration.itemCode,
      itemName: declaration.itemName,
      category: declaration.category,
      glNumber: declaration.glNumber,
      previousExpected: declaration.expectedCost,
      previousActual: declaration.actualCost,
      newAmount: targetDeclarations.has(declaration.itemCode)
        ? targetDeclarations.get(declaration.itemCode).expectedCost ?? ""
        : declaration.expectedCost ?? "",
      status: targetDeclarations.has(declaration.itemCode) ? "Already declared" : "Ready",
      statusKind: targetDeclarations.has(declaration.itemCode) ? "error" : "",
    }));
  const previousTotals = {
    expense: 0, asset: 0, liability: 0, income: 0, ownersequity: 0,
  };
  declarations
    .filter((declaration) => declaration.budgetMonth === previousMonth)
    .forEach((declaration) => {
      const category = categoryKey(declaration.category);
      if (category in previousTotals) {
        previousTotals[category] += amountValue(declaration.expectedCost);
      }
    });
  fixedPreviousSummary = rowValuesFromTotals(previousTotals);
  renderPreviousRows();
}

function openPreviousDeclarationDialog() {
  populatePreviousMonthOptions();
  loadPreviousRows();
  previousStatusText(previousStatus, "");
  previousDialog.showModal();
}

function populatePeriodFilters() {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const years = [];
  for (let year = 2023; year <= nextMonth.getFullYear(); year++) {
    years.push(`<option value="${year}">${year}</option>`);
  }
  yearFilter.innerHTML = years.join("");
  monthFilter.innerHTML = MONTH_NAMES.map((month, index) =>
    `<option value="${index + 1}">${month}</option>`
  ).join("");
  yearFilter.value = String(now.getFullYear());
  monthFilter.value = String(now.getMonth() + 1);
}

function setStatus(message, kind = "info") {
  status.textContent = message;
  status.classList.toggle("error", kind === "error");
  status.classList.toggle("password-success", kind === "success");
  status.hidden = !message;
}

function setPageStatus(message, kind = "info") {
  pageStatus.textContent = message;
  pageStatus.classList.toggle("error", kind === "error");
  pageStatus.classList.toggle("password-success", kind === "success");
  pageStatus.hidden = !message;
}

function selectedItem() {
  return budgetItems.find((item) => item.itemCode === Number(itemSelect.value)) || null;
}

function updateItemDetails(fallbackDeclaration = null) {
  const item = selectedItem();
  $("budget-declaration-category").value = item
    ? item.itemCategory
    : fallbackDeclaration ? fallbackDeclaration.category : "";
}

function updateActions() {
  const hasItem = Boolean(selectedItem());
  monthSelect.disabled = savingDeclaration;
  itemSearch.disabled = savingDeclaration;
  expectedCostInput.disabled = savingDeclaration;
  cancelButton.disabled = savingDeclaration;
  itemTrigger.disabled = savingDeclaration || !dataReady ||
    (!selectableBudgetItems.some((item) => !item.unavailable) &&
      !selectableBudgetItems.some((item) => item.itemCode === Number(itemSelect.value)));
  saveButton.disabled = !dataReady || !hasItem ||
    !monthSelect.value || expectedCostInput.value.trim() === "" || savingDeclaration;
  saveSpinner.hidden = !savingDeclaration;
  saveButtonLabel.textContent = savingDeclaration
    ? "Saving..."
    : editingBudgetId == null ? "Save declaration" : "Update declaration";
  form.setAttribute("aria-busy", String(savingDeclaration));
  form.classList.toggle("is-saving", savingDeclaration);
}

function renderBudgetItemResults() {
  const query = itemSearch.value.trim().toLocaleLowerCase();
  const matches = selectableBudgetItems.filter((item) =>
    !query || item.itemName.toLocaleLowerCase().includes(query) ||
      String(item.itemCode).includes(query));
  itemResults.innerHTML = matches.length
    ? matches.map((item) => `<button type="button" class="budget-declaration-item-option" role="option"
      aria-selected="${String(item.itemCode) === itemSelect.value}" data-budget-item-code="${esc(item.itemCode)}"
      ${item.unavailable ? "disabled" : ""}>${esc(item.itemCode)} — ${esc(item.itemName)}${item.unavailable ? " (unavailable)" : ""}</button>`
    ).join("")
    : '<p class="budget-declaration-item-empty" role="option" aria-disabled="true">No matching budget items.</p>';
}

function closeBudgetItemPicker(returnFocus = false) {
  itemPopup.hidden = true;
  itemTrigger.setAttribute("aria-expanded", "false");
  if (returnFocus) itemTrigger.focus();
}

function setItemOptions(selectedCode = "", fallbackDeclaration = null) {
  const selectedMonth = monthSelect.value;
  const usedItemCodes = new Set(declarations
    .filter((declaration) =>
      declaration.budgetMonth === selectedMonth &&
      declaration.budgetId !== editingBudgetId)
    .map((declaration) => String(declaration.itemCode)));
  const availableItems = budgetItems.filter((item) => !usedItemCodes.has(String(item.itemCode)));
  const selectedNumber = selectedCode === "" ? null : Number(selectedCode);
  const selectedIsUsed = selectedNumber != null && usedItemCodes.has(String(selectedNumber));
  const options = availableItems.map((item) =>
    `<option value="${item.itemCode}">${esc(item.itemCode)} — ${esc(item.itemName)}</option>`
  );
  selectableBudgetItems = availableItems.slice();
  if (selectedNumber != null && !selectedIsUsed &&
      !availableItems.some((item) => item.itemCode === selectedNumber)) {
    const label = fallbackDeclaration
      ? `${fallbackDeclaration.itemCode} — ${fallbackDeclaration.itemName} (unavailable)`
      : `${selectedNumber} — Item unavailable`;
    options.unshift(`<option value="${selectedNumber}">${esc(label)}</option>`);
    if (fallbackDeclaration) {
      selectableBudgetItems.unshift({
        itemCode: selectedNumber,
        itemName: fallbackDeclaration.itemName,
        unavailable: true,
      });
    }
  }
  const placeholder = availableItems.length
    ? "Select a budget item"
    : budgetItems.length ? "All budget items already declared for this month" : "No budget items available";
  itemSelect.innerHTML = `<option value="">${placeholder}</option>${options.join("")}`;
  const selectedAvailable = selectedNumber != null && !selectedIsUsed &&
    (availableItems.some((item) => item.itemCode === selectedNumber) ||
      Boolean(fallbackDeclaration && Number(fallbackDeclaration.itemCode) === selectedNumber));
  itemSelect.value = selectedAvailable ? String(selectedNumber) : "";
  const chosenItem = selectedAvailable
    ? availableItems.find((item) => item.itemCode === selectedNumber) || fallbackDeclaration
    : null;
  itemTrigger.textContent = chosenItem
    ? `${chosenItem.itemCode} — ${chosenItem.itemName}`
    : placeholder;
  itemTrigger.disabled = !dataReady || (!availableItems.length && !chosenItem);
  renderBudgetItemResults();
  updateItemDetails(itemSelect.value ? fallbackDeclaration : null);
  updateActions();
}

function selectedPeriodDeclarations() {
  return declarations.filter((declaration) =>
    declaration.year === Number(yearFilter.value) &&
    declaration.month === Number(monthFilter.value));
}

function filteredDeclarations() {
  const category = categoryFilter.value;
  const query = nameFilter.value.trim().toLocaleLowerCase();
  return selectedPeriodDeclarations().filter((declaration) => {
    const searchableText = [
      declaration.itemCode,
      declaration.itemName,
      declaration.glNumber,
    ].join(" ").toLocaleLowerCase();
    return (!category || declaration.category === category) &&
      (!query || searchableText.includes(query));
  });
}

function renderDeclarationSummary() {
  const totals = {
    expense: { planned: 0, actual: 0 },
    asset: { planned: 0, actual: 0 },
    liability: { planned: 0, actual: 0 },
    income: { planned: 0, actual: 0 },
    ownersequity: { planned: 0, actual: 0 },
  };
  selectedPeriodDeclarations().forEach((declaration) => {
    const category = categoryKey(declaration.category);
    if (!totals[category]) return;
    totals[category].planned += amountValue(declaration.expectedCost);
    totals[category].actual += amountValue(declaration.actualCost);
  });
  const plannedDebit = totals.expense.planned + totals.asset.planned;
  const plannedCredit = totals.liability.planned + totals.income.planned + totals.ownersequity.planned;
  const actualDebit = totals.expense.actual + totals.asset.actual;
  const actualCredit = totals.liability.actual + totals.income.actual + totals.ownersequity.actual;
  const cell = (value, total = false) =>
    `<td${total ? ' class="summary-total"' : ""}>${esc(value.toLocaleString("en-US", { maximumFractionDigits: 2 }))}</td>`;
  summaryRows.innerHTML = `<tr>
    <th scope="row">Planned Budget</th>
    ${cell(totals.expense.planned)}
    ${cell(totals.asset.planned)}
    ${cell(plannedDebit, true)}
    ${cell(totals.liability.planned)}
    ${cell(totals.income.planned)}
    ${cell(totals.ownersequity.planned)}
    ${cell(plannedCredit, true)}
  </tr>`;
  summaryBalance.textContent = (plannedCredit - plannedDebit).toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
}

function renderDeclarations() {
  renderDeclarationSummary();
  const matches = filteredDeclarations();
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  page = Math.min(page, pageCount);
  const pageDeclarations = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  tbody.innerHTML = pageDeclarations.map((declaration) => {
    return `<tr>
      <td>${esc(declaration.budgetId)}</td>
      <td>${esc(declaration.budgetMonth)}</td>
      <td>${esc(declaration.itemCode)}</td>
      <td>${esc(declaration.itemName)}</td>
      <td>${declaration.glNumber == null ? "" : esc(Number(declaration.glNumber).toLocaleString("en-US"))}</td>
      <td>${esc(declaration.category)}</td>
      <td>${esc(formatCost(declaration.expectedCost))}</td>
      <td>${esc(formatCost(declaration.actualCost))}</td>
      <td>${esc(declaration.year)}</td>
      <td>${esc(String(declaration.month).padStart(2, "0"))}</td>
      <td><div class="budget-declaration-row-actions">
        <button type="button" class="ghost" data-edit-budget-id="${esc(declaration.budgetId)}"${!dataReady ? " disabled" : ""}>Edit</button>
        <button type="button" class="ghost danger" data-delete-budget-id="${esc(declaration.budgetId)}"${!dataReady || !canDeleteDeclaration(declaration) ? ' disabled title="Only declarations with actual cost 0 or blank can be deleted."' : ""}>Delete</button>
      </div></td>
    </tr>`;
  }).join("");
  const emptyMessage = $("budget-declarations-empty");
  emptyMessage.hidden = matches.length > 0;
  emptyMessage.textContent = declarations.length
    ? "No declarations match the selected month, year, and filters."
    : "No budget declarations yet.";
  TaskTracker.updatePagination("budget-declarations-pagination", page, matches.length, PAGE_SIZE);
}

function applyFilters() {
  page = 1;
  renderDeclarations();
}

function resetNewDeclaration() {
  editingBudgetId = null;
  form.reset();
  $("budget-declaration-form-title").textContent = "New budget declaration";
  $("budget-declaration-form-help").textContent = "Budget IDs are assigned automatically.";
  try {
    $("budget-declaration-id").value = String(previewBudgetDeclarationId());
    setStatus("");
  } catch (error) {
    $("budget-declaration-id").value = "";
    setStatus(error.message, "error");
  }
  monthSelect.value = monthValue(Number(yearFilter.value), Number(monthFilter.value));
  setItemOptions();
  renderDeclarations();
  updateActions();
}

function openNewDeclaration() {
  setPageStatus("");
  resetNewDeclaration();
  dialog.showModal();
}

function openEditDeclaration(budgetId) {
  const declaration = declarations.find((item) => item.budgetId === Number(budgetId));
  if (!declaration) return;
  editingBudgetId = declaration.budgetId;
  form.reset();
  $("budget-declaration-form-title").textContent = "Edit budget declaration";
  $("budget-declaration-form-help").textContent = "Update the budget month, item, or expected cost.";
  $("budget-declaration-id").value = String(declaration.budgetId);
  monthSelect.value = monthValue(declaration.year, declaration.month);
  expectedCostInput.value = String(declaration.expectedCost ?? "");
  setItemOptions(declaration.itemCode, declaration);
  setStatus("");
  setPageStatus("");
  updateActions();
  dialog.showModal();
}

async function loadBudgetDeclarationData() {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    dataReady = false;
    updateActions();
    let itemError = null;
    let declarationError = null;
    let glError = null;
    try {
      budgetItems = await loadBudgetItems();
    } catch (error) {
      itemError = error;
      budgetItems = getBudgetItems();
    }
    try {
      await loadBudgetGLAccounts();
    } catch (error) {
      glError = error;
    }
    try {
      declarations = await loadBudgetDeclarations();
    } catch (error) {
      declarationError = error;
      declarations = getBudgetDeclarations();
    }
    dataReady = !itemError && !declarationError;
    setItemOptions();
    resetNewDeclaration();
    if (itemError) {
      setPageStatus(`Could not load budget_items: ${itemError.message}`, "error");
    } else if (declarationError) {
      setPageStatus(`Could not load budget: ${declarationError.message}`, "error");
    } else if (glError) {
      setPageStatus(`Could not load budget_gl: ${glError.message}`, "error");
    } else if (isGoogleSheetsReady()) {
      setPageStatus(`${declarations.length} budget declaration(s) loaded from Google Sheets.`);
    } else {
      setPageStatus("");
    }
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

populateMonthOptions();
populatePeriodFilters();
categoryFilter.insertAdjacentHTML("beforeend", BUDGET_ITEM_CATEGORIES.map((category) =>
  `<option value="${esc(category)}">${esc(category)}</option>`
).join(""));
setItemOptions();

categoryFilter.addEventListener("change", applyFilters);
nameFilter.addEventListener("input", applyFilters);
yearFilter.addEventListener("change", applyFilters);
monthFilter.addEventListener("change", applyFilters);
monthSelect.addEventListener("change", () => {
  const fallbackDeclaration = editingBudgetId == null
    ? null
    : declarations.find((declaration) => declaration.budgetId === editingBudgetId) || null;
  setItemOptions(itemSelect.value, fallbackDeclaration);
});
itemSelect.addEventListener("change", () => {
  updateItemDetails();
  updateActions();
});
expectedCostInput.addEventListener("input", updateActions);
itemTrigger.addEventListener("click", () => {
  if (itemTrigger.disabled) return;
  itemPopup.hidden = false;
  itemTrigger.setAttribute("aria-expanded", "true");
  itemSearch.focus();
});
itemSearch.addEventListener("input", renderBudgetItemResults);
itemSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeBudgetItemPicker(true);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    itemResults.querySelector(".budget-declaration-item-option:not(:disabled)")?.focus();
  }
});
itemResults.addEventListener("click", (event) => {
  const option = event.target.closest("button[data-budget-item-code]");
  if (!option || option.disabled) return;
  itemSelect.value = option.dataset.budgetItemCode;
  itemSearch.value = "";
  updateItemDetails();
  updateActions();
  setItemOptions(itemSelect.value);
  closeBudgetItemPicker(true);
});
itemResults.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeBudgetItemPicker(true);
  }
});
document.addEventListener("click", (event) => {
  if (!itemPicker.contains(event.target)) closeBudgetItemPicker();
});

$("budget-declarations-table").addEventListener("click", (event) => {
  const edit = event.target.closest("button[data-edit-budget-id]");
  const remove = event.target.closest("button[data-delete-budget-id]");
  if (edit) openEditDeclaration(edit.dataset.editBudgetId);
  else if (remove) void removeDeclaration(remove);
});

async function removeDeclaration(button) {
  const declaration = declarations.find((item) => item.budgetId === Number(button.dataset.deleteBudgetId));
  if (!declaration || button.disabled || !canDeleteDeclaration(declaration)) return;
  if (!window.confirm(`Delete budget declaration ${declaration.budgetId}? This cannot be undone.`)) return;

  button.disabled = true;
  setPageStatus("");
  try {
    const result = await deleteBudgetDeclaration(declaration.budgetId);
    declarations = getBudgetDeclarations();
    renderDeclarations();
    if (result.synced) {
      setPageStatus("Budget declaration deleted from Google Sheets.", "success");
    } else if (result.error) {
      setPageStatus(`Budget declaration deleted on this device, but Google Sheets sync failed: ${result.error.message}`, "error");
    } else {
      setPageStatus("Budget declaration deleted on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setPageStatus(error.message, "error");
    renderDeclarations();
  }
}

$("budget-declaration-new").addEventListener("click", openNewDeclaration);
$("budget-declaration-from-previous").addEventListener("click", openPreviousDeclarationDialog);
$("budget-declarations-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  page += action === "next" ? 1 : -1;
  renderDeclarations();
});

function closeDeclarationDialog() {
  if (savingDeclaration) return;
  dialog.close();
  resetNewDeclaration();
}

cancelButton.addEventListener("click", closeDeclarationDialog);
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (savingDeclaration) return;
  closeDeclarationDialog();
});
$("budget-declaration-back").addEventListener("click", () => {
  TaskTracker.navigate("app.html?route=budget-dashboard");
});

targetMonthSelect.addEventListener("change", loadPreviousRows);
previousMonthSelect.addEventListener("change", loadPreviousRows);
previousCancelButton.addEventListener("click", () => {
  if (!savingPrevious) previousDialog.close();
});
previousDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!savingPrevious) previousDialog.close();
});
previousTbody.addEventListener("input", (event) => {
  const input = event.target.closest("input[data-previous-amount]");
  if (!input) return;
  const row = previousRows.find((item) =>
    String(item.budgetId) === input.dataset.previousAmount);
  if (row) {
    row.newAmount = input.value;
    renderPreviousSummary();
    const change = previousChange(row);
    const changeCell = input.closest("tr").querySelector("td:nth-child(8)");
    changeCell.className = Number.isFinite(change) && change > 0
      ? "budget-declaration-previous-change-increase"
      : Number.isFinite(change) && change < 0
        ? "budget-declaration-previous-change-decrease" : "";
    changeCell.textContent = Number.isFinite(change)
      ? `${change > 0 ? "+" : ""}${change.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
      : "—";
  }
});
previousTbody.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-remove-previous]");
  if (!button || savingPrevious || button.disabled) return;
  previousRows = previousRows.filter((row) =>
    String(row.budgetId) !== button.dataset.removePrevious);
  renderPreviousRows();
});
previousSaveButton.addEventListener("click", async () => {
  if (savingPrevious || !previousRowsReady()) return;
  const rowsToSave = previousRows.filter((row) =>
    row.status !== "Already declared" && row.status !== "Saved" &&
    row.status !== "Saved locally" && row.status !== "Saved locally; sync pending");
  if (!rowsToSave.length) return;
  savingPrevious = true;
  renderPreviousRows();
  previousStatusText(previousStatus, "Saving declarations one by one...");
  let savedCount = 0;
  let pendingSyncCount = 0;
  let failedCount = 0;
  for (const row of rowsToSave) {
    const amount = Number(row.newAmount);
    if (row.newAmount === "" || !Number.isFinite(amount)) {
      failedCount++;
      row.status = "Enter a valid new amount";
      row.statusKind = "error";
      continue;
    }
    row.status = "Saving...";
    row.statusKind = "";
    renderPreviousRows();
    try {
      const result = await saveBudgetDeclaration({
        budgetId: "",
        selectedMonth: targetMonthSelect.value,
        itemCode: String(row.itemCode),
        expectedCost: String(row.newAmount),
      });
      declarations = getBudgetDeclarations();
      savedCount++;
      if (result.error) {
        pendingSyncCount++;
        row.status = "Saved locally; sync pending";
        row.statusKind = "error";
      } else if (result.synced) {
        row.status = "Saved";
        row.statusKind = "success";
      } else {
        row.status = "Saved locally";
        row.statusKind = "success";
      }
    } catch (error) {
      failedCount++;
      row.status = error.message;
      row.statusKind = "error";
    }
  }
  savingPrevious = false;
  renderPreviousRows();
  const parts = [`${savedCount} declaration(s) saved.`];
  if (pendingSyncCount) parts.push(`${pendingSyncCount} saved locally with sync pending.`);
  if (failedCount) parts.push(`${failedCount} declaration(s) failed.`);
  previousStatusText(previousStatus, parts.join(" "), failedCount ? "error" : "password-success");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedItem()) {
    setStatus("Select a budget item.", "error");
    return;
  }
  if (!form.reportValidity()) return;
  savingDeclaration = true;
  closeBudgetItemPicker();
  updateActions();
  try {
    const result = await saveBudgetDeclaration({
      budgetId: editingBudgetId == null ? "" : String(editingBudgetId),
      selectedMonth: monthSelect.value,
      itemCode: itemSelect.value,
      expectedCost: expectedCostInput.value,
    });
    declarations = getBudgetDeclarations();
    categoryFilter.value = "";
    nameFilter.value = "";
    yearFilter.value = String(result.declaration.year);
    monthFilter.value = String(result.declaration.month);
    const savedIndex = filteredDeclarations()
      .findIndex((item) => item.budgetId === result.declaration.budgetId);
    if (savedIndex >= 0) page = Math.floor(savedIndex / PAGE_SIZE) + 1;
    dialog.close();
    resetNewDeclaration();
    if (result.error) {
      setPageStatus(`Saved on this device, but Google Sheets sync failed: ${result.error.message}`, "error");
    } else if (result.synced) {
      setPageStatus("Budget declaration saved to Google Sheets.", "success");
    } else {
      setPageStatus("Budget declaration saved on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    savingDeclaration = false;
    updateActions();
  }
});

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  renderDeclarations();
});
document.addEventListener("tracker:budget-items-changed", (event) => {
  budgetItems = event.detail.items;
  setItemOptions(itemSelect.value);
  renderDeclarations();
});
document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-declaration") void loadBudgetDeclarationData();
});

(async function initBudgetDeclarationPage() {
  try {
    await TaskTracker.init();
    await loadBudgetDeclarationData();
  } catch (error) {
    setStatus(error.message, "error");
  }
})();
