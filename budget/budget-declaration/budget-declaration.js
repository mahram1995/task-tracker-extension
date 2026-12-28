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
let budgetItems = [];
let declarations = [];
let selectableBudgetItems = [];
let page = 1;
let editingBudgetId = null;
let savingDeclaration = false;
let dataReady = false;
let loadingPromise = null;
let fallbackItemDeclaration = null;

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

<<<<<<< HEAD
=======
function updateItemDetails(fallbackDeclaration = null) {
  const item = selectedItem();
  $("budget-declaration-category").value = item
    ? item.itemCategory
    : fallbackDeclaration ? fallbackDeclaration.category : "";
}

>>>>>>> df82ee001969b874148d5e9adcda7578e05a28f7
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
<<<<<<< HEAD
  fallbackItemDeclaration = fallbackDeclaration;
  const selectedNumber = selectedCode === "" ? null : Number(selectedCode);
  const selectedItemRecord = budgetItems.find((item) => item.itemCode === selectedNumber);
  const options = budgetItems.map((item) =>
    `<option value="${item.itemCode}">${esc(item.itemCode)} — ${esc(item.itemName)}</option>`
  );
  if (selectedNumber != null && !selectedItemRecord) {
=======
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
>>>>>>> df82ee001969b874148d5e9adcda7578e05a28f7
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
<<<<<<< HEAD
  itemSelect.innerHTML = `<option value="">Select an item</option>${options.join("")}`;
  itemSelect.value = selectedNumber == null ? "" : String(selectedNumber);
=======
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
>>>>>>> df82ee001969b874148d5e9adcda7578e05a28f7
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
<<<<<<< HEAD
monthSelect.addEventListener("change", updateActions);

=======
monthSelect.addEventListener("change", () => {
  const fallbackDeclaration = editingBudgetId == null
    ? null
    : declarations.find((declaration) => declaration.budgetId === editingBudgetId) || null;
  setItemOptions(itemSelect.value, fallbackDeclaration);
});
>>>>>>> df82ee001969b874148d5e9adcda7578e05a28f7
itemSelect.addEventListener("change", () => {
  fallbackItemDeclaration = null;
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

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedItem()) {
    setStatus("Select a budget item.", "error");
    return;
  }
  if (!form.reportValidity()) return;
<<<<<<< HEAD
  if (!selectedItem()) {
    setStatus("Select an item from the suggestions.", "error");
    return;
  }
  saveButton.disabled = true;
=======
  savingDeclaration = true;
  closeBudgetItemPicker();
  updateActions();
>>>>>>> df82ee001969b874148d5e9adcda7578e05a28f7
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
