"use strict";

const {
  $, esc, today, loadBudgetGLAccounts, getBudgetGLAccounts, getBudgetTransactionGLAccounts,
  loadBudgetDeclarations, getBudgetDeclarations, loadBudgetTransactions,
  getBudgetTransactions, saveBudgetTransaction, deleteBudgetTransaction,
  isGoogleSheetsReady,
} = TaskTracker;
const monthFilter = $("budget-transaction-month");
const budgetItemFilter = $("budget-transaction-item-filter");
const budgetItemFilterPicker = $("budget-transaction-item-filter-picker");
const budgetItemFilterTrigger = $("budget-transaction-item-filter-trigger");
const budgetItemFilterPopup = $("budget-transaction-item-filter-popup");
const budgetItemFilterSearch = $("budget-transaction-item-filter-search");
const budgetItemFilterResults = $("budget-transaction-item-filter-results");
const categoryFilter = $("budget-transaction-category-filter");
const descriptionFilter = $("budget-transaction-description-filter");
const formMonth = $("budget-transaction-form-month");
const itemSelect = $("budget-transaction-item");
const itemPicker = $("budget-transaction-item-picker");
const itemTrigger = $("budget-transaction-item-trigger");
const itemPopup = $("budget-transaction-item-popup");
const itemSearch = $("budget-transaction-item-search");
const itemResults = $("budget-transaction-item-results");
const categoryInput = $("budget-transaction-category");
const dateInput = $("budget-transaction-date");
const descriptionInput = $("budget-transaction-description");
const amountInput = $("budget-transaction-amount");
const glSelect = $("budget-transaction-gl");
const form = $("budget-transaction-form");
const dialog = $("budget-transaction-dialog");
const saveButton = $("budget-transaction-save");
const saveSpinner = $("budget-transaction-save-spinner");
const saveLabel = $("budget-transaction-save-label");
const cancelButton = $("budget-transaction-cancel");
const formStatus = $("budget-transaction-form-status");
const pageStatus = $("budget-transaction-page-status");
const refreshButton = $("budget-transaction-refresh");
const deleteSelectedButton = $("budget-transaction-delete-selected");
const tbody = $("budget-transactions-table").querySelector("tbody");
let declarations = [];
let transactions = [];
let glAccounts = [];
let selectableDeclarations = [];
let editingTransaction = null;
let loading = false;
let saving = false;
let refreshing = false;
const selectedTransactionIds = new Set();

function monthValue(date = new Date()) {
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()}`;
}

function setStatus(element, message, kind = "info") {
  element.textContent = message;
  element.classList.toggle("error", kind === "error");
  element.classList.toggle("password-success", kind === "success");
  element.hidden = !message;
}

function formatAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : String(value ?? "");
}

function formatDate(value) {
  const date = new Date(`${String(value || "").slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value ?? "")
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function categoryKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z]/g, "");
}

function transactionSignature(transaction) {
  const fields = [
    "budgetMonth", "itemCode", "txnDate", "description", "amount",
    "category", "creditGl", "debitGl", "budgetId", "year", "month",
  ];
  return JSON.stringify(fields.map((field) => {
    if (field === "txnDate") return String(transaction[field] ?? "").slice(0, 10);
    if (field === "amount") return Number(transaction[field]);
    if (["itemCode", "creditGl", "debitGl", "budgetId", "year", "month"].includes(field)) {
      return Number(transaction[field]);
    }
    return String(transaction[field] ?? "").trim();
  }));
}

function transactionCoreSignature(transaction) {
  return JSON.stringify([
    String(transaction.budgetMonth ?? "").trim(),
    Number(transaction.itemCode),
    String(transaction.txnDate ?? "").slice(0, 10),
    String(transaction.description ?? "").trim(),
    Number(transaction.amount),
    Number(transaction.budgetId),
  ]);
}

function selectedDeclaration() {
  return declarations.find((declaration) => declaration.budgetId === Number(itemSelect.value)) || null;
}

function setMonthOptions(select, selectedValue) {
  const months = [...new Set(declarations.map((declaration) => declaration.budgetMonth))]
    .filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return firstYear - secondYear || firstMonth - secondMonth;
    });
  const currentMonth = monthValue();
  if (select === monthFilter && !months.includes(currentMonth)) months.push(currentMonth);
  if (!months.length) months.push(currentMonth);
  select.innerHTML = months.map((month) =>
    `<option value="${esc(month)}">${esc(month)}</option>`
  ).join("");
  select.value = months.includes(selectedValue)
    ? selectedValue
    : months.includes(currentMonth) ? currentMonth : months[months.length - 1];
}

function setBudgetItemFilterOptions(selectedValue = budgetItemFilter.value) {
  const monthItems = declarations
    .filter((declaration) => declaration.budgetMonth === monthFilter.value);
  budgetItemFilter.innerHTML = `<option value="">All budget items</option>` +
    monthItems.map((declaration) =>
      `<option value="${esc(declaration.budgetId)}">${esc(declaration.itemName)}</option>`
    ).join("");
  budgetItemFilter.value = monthItems.some((declaration) =>
    String(declaration.budgetId) === String(selectedValue)) ? String(selectedValue) : "";
  const selectedDeclaration = monthItems.find((declaration) =>
    String(declaration.budgetId) === budgetItemFilter.value);
  budgetItemFilterTrigger.textContent = selectedDeclaration
    ? selectedDeclaration.itemName
    : "All budget items";
  renderBudgetItemFilterResults();
}

function renderBudgetItemFilterResults() {
  const query = budgetItemFilterSearch.value.trim().toLocaleLowerCase();
  const monthItems = declarations.filter((declaration) =>
    declaration.budgetMonth === monthFilter.value);
  const matches = monthItems.filter((declaration) => {
    return !query || declaration.itemName.toLocaleLowerCase().includes(query);
  });
  budgetItemFilterResults.innerHTML = `<button type="button"
    class="budget-transaction-item-option" role="option"
    aria-selected="${!budgetItemFilter.value}" data-budget-filter-id="">All budget items</button>` +
    (matches.length
      ? matches.map((declaration) => `<button type="button" class="budget-transaction-item-option"
        role="option" aria-selected="${String(declaration.budgetId) === budgetItemFilter.value}"
        data-budget-filter-id="${esc(declaration.budgetId)}">
        ${esc(declaration.itemName)}
      </button>`).join("")
      : '<p class="budget-transaction-item-empty" role="option" aria-disabled="true">No matching budget items.</p>');
}

function closeBudgetItemFilterPicker(returnFocus = false) {
  budgetItemFilterPopup.hidden = true;
  budgetItemFilterTrigger.setAttribute("aria-expanded", "false");
  if (returnFocus) budgetItemFilterTrigger.focus();
}

function renderItemResults() {
  const query = itemSearch.value.trim().toLocaleLowerCase();
  const matches = selectableDeclarations.filter((declaration) => {
    const text = `${declaration.budgetId} ${declaration.itemCode} ${declaration.itemName}`.toLocaleLowerCase();
    return !query || text.includes(query);
  });
  itemResults.innerHTML = matches.length
    ? matches.map((declaration) => `<button type="button" class="budget-transaction-item-option" role="option"
      aria-selected="${String(declaration.budgetId) === itemSelect.value}"
      data-budget-id="${esc(declaration.budgetId)}">
      ${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}
    </button>`).join("")
    : '<p class="budget-transaction-item-empty" role="option" aria-disabled="true">No matching budget items.</p>';
}

function closeItemPicker(returnFocus = false) {
  itemPopup.hidden = true;
  itemTrigger.setAttribute("aria-expanded", "false");
  if (returnFocus) itemTrigger.focus();
}

function selectedGlNumberFromTransaction(transaction, declaration) {
  if (!transaction || !declaration) return "";
  return String(categoryKey(declaration.category) === "asset"
    ? transaction.creditGl
    : transaction.debitGl);
}

function updateGLOptions(selectedNumber = "") {
  const declaration = selectedDeclaration();
  const accounts = declaration ? getBudgetTransactionGLAccounts(declaration.category) : [];
  const sorted = accounts.sort((first, second) =>
    first.accountNumber - second.accountNumber ||
    first.accountName.localeCompare(second.accountName));
  glSelect.innerHTML = `<option value="">${sorted.length ? "Select a GL account" : "No GL accounts available"}</option>` +
    sorted.map((account) =>
      `<option value="${esc(account.accountNumber)}">${esc(account.accountNumber)} — ${esc(account.accountName)}</option>`
    ).join("");
  glSelect.value = sorted.some((account) => String(account.accountNumber) === String(selectedNumber))
    ? String(selectedNumber)
    : "";
}

function updatePicker(selectedBudgetId = "") {
  const selectedMonth = formMonth.value;
  selectableDeclarations = declarations.filter((declaration) =>
    declaration.budgetMonth === selectedMonth);
  itemSelect.innerHTML = `<option value="">Select a declared budget item</option>` +
    selectableDeclarations.map((declaration) =>
      `<option value="${esc(declaration.budgetId)}">${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}</option>`
    ).join("");
  const chosen = selectableDeclarations.find((declaration) =>
    String(declaration.budgetId) === String(selectedBudgetId));
  itemSelect.value = chosen ? String(chosen.budgetId) : "";
  itemTrigger.textContent = chosen
    ? `${chosen.budgetId} — ${chosen.itemCode} — ${chosen.itemName}`
    : selectableDeclarations.length ? "Select a declared budget item" : "No declarations for this month";
  categoryInput.value = chosen ? chosen.category : "";
  updateGLOptions(editingTransaction ? selectedGlNumberFromTransaction(editingTransaction, chosen) : "");
  itemSearch.value = "";
  renderItemResults();
  updateActions();
}

function updateActions() {
  const declaration = selectedDeclaration();
  $("budget-transaction-new").disabled = saving;
  refreshButton.disabled = saving || loading;
  refreshButton.textContent = refreshing ? "Refreshing..." : "Refresh";
  deleteSelectedButton.disabled = saving || selectedTransactionIds.size === 0;
  deleteSelectedButton.hidden = selectedTransactionIds.size === 0;
  deleteSelectedButton.textContent = selectedTransactionIds.size
    ? `Delete selected (${selectedTransactionIds.size})`
    : "Delete selected";
  formMonth.disabled = saving;
  itemSearch.disabled = saving;
  dateInput.disabled = saving;
  descriptionInput.disabled = saving;
  amountInput.disabled = saving;
  glSelect.disabled = saving || !declaration;
  cancelButton.disabled = saving;
  itemTrigger.disabled = saving || !selectableDeclarations.length;
  saveButton.disabled = saving || !declaration || !formMonth.value ||
    !dateInput.value || !descriptionInput.value.trim() || !amountInput.value ||
    !glSelect.value;
  saveSpinner.hidden = !saving;
  saveLabel.textContent = saving
    ? "Saving..."
    : editingTransaction ? "Update transaction" : "Save transaction";
  form.setAttribute("aria-busy", String(saving));
  form.classList.toggle("is-saving", saving);
}

function glLabel(glNumber) {
  const account = glAccounts.find((item) => item.accountNumber === Number(glNumber));
  return account
    ? `${account.accountNumber} — ${account.accountName}`
    : glNumber == null ? "" : String(glNumber);
}

function filteredTransactions() {
  const itemId = budgetItemFilter.value;
  const category = categoryFilter.value;
  const description = descriptionFilter.value.trim().toLocaleLowerCase();
  return transactions
    .filter((transaction) => transaction.budgetMonth === monthFilter.value)
    .filter((transaction) => !itemId || String(transaction.budgetId) === itemId)
    .filter((transaction) => !category || categoryKey(transaction.category) === category)
    .filter((transaction) => !description ||
      String(transaction.description || "").toLocaleLowerCase().includes(description))
    .sort((first, second) =>
      String(second.txnDate).localeCompare(String(first.txnDate)) ||
      String(second.transactionId).localeCompare(String(first.transactionId)));
}

function renderTransactions() {
  selectedTransactionIds.forEach((id) => {
    if (!transactions.some((transaction) => String(transaction.transactionId) === id)) {
      selectedTransactionIds.delete(id);
    }
  });
  const visible = filteredTransactions();
  tbody.innerHTML = visible.map((transaction) => `<tr>
    <td><input type="checkbox" data-select-transaction="${esc(transaction.transactionId)}"${selectedTransactionIds.has(String(transaction.transactionId)) ? " checked" : ""}${saving ? " disabled" : ""} aria-label="Select transaction ${esc(transaction.description)}"></td>
    <td>${esc(formatDate(transaction.txnDate))}</td>
    <td>${esc(transaction.description)}</td>
    <td>${esc(transaction.itemName)}</td>
    <td>${esc(transaction.category)}</td>
    <td>${esc(formatAmount(transaction.amount))}</td>
    <td>${esc(glLabel(transaction.debitGl))}</td>
    <td>${esc(glLabel(transaction.creditGl))}</td>
    <td><div class="budget-transaction-row-actions">
      <button type="button" class="ghost" data-edit-transaction="${esc(transaction.transactionId)}"${saving ? " disabled" : ""}>Edit</button>
      <button type="button" class="ghost danger" data-delete-transaction="${esc(transaction.transactionId)}"${saving ? " disabled" : ""}>Delete</button>
    </div></td>
  </tr>`).join("");
  const empty = $("budget-transactions-empty");
  empty.hidden = visible.length > 0;
  const hasMonthTransactions = transactions.some((transaction) =>
    transaction.budgetMonth === monthFilter.value);
  empty.textContent = hasMonthTransactions
    ? "No transactions match the selected filters."
    : transactions.length
      ? "No budget transactions for this month."
      : "No budget transactions have been recorded.";
  const selectAll = $("budget-transaction-select-all");
  const visibleSelectedCount = visible.filter((transaction) =>
    selectedTransactionIds.has(String(transaction.transactionId))).length;
  selectAll.checked = visible.length > 0 && visibleSelectedCount === visible.length;
  selectAll.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visible.length;
  selectAll.disabled = saving || visible.length === 0;
  updateActions();
}

function openNewTransaction() {
  editingTransaction = null;
  form.reset();
  $("budget-transaction-form-title").textContent = "New budget transaction";
  setMonthOptions(formMonth, monthFilter.value);
  dateInput.value = today();
  updatePicker();
  setStatus(formStatus, "");
  setStatus(pageStatus, "");
  dialog.showModal();
}

function openEditTransaction(transactionId) {
  const transaction = transactions.find((item) =>
    String(item.transactionId) === String(transactionId));
  if (!transaction) return;
  editingTransaction = { ...transaction };
  form.reset();
  $("budget-transaction-form-title").textContent = "Edit budget transaction";
  setMonthOptions(formMonth, transaction.budgetMonth);
  dateInput.value = transaction.txnDate;
  descriptionInput.value = transaction.description;
  amountInput.value = String(transaction.amount);
  updatePicker(transaction.budgetId);
  updateGLOptions(selectedGlNumberFromTransaction(transaction, selectedDeclaration()));
  setStatus(formStatus, "");
  setStatus(pageStatus, "");
  dialog.showModal();
}

async function loadData({ refresh = false } = {}) {
  if (loading) return;
  loading = true;
  updateActions();
  let glError = null;
  let declarationError = null;
  let transactionError = null;
  try {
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
    try {
      transactions = await loadBudgetTransactions();
    } catch (error) {
      transactionError = error;
      transactions = getBudgetTransactions();
    }
    glAccounts = getBudgetGLAccounts();
    setMonthOptions(monthFilter, monthFilter.value || monthValue());
    setBudgetItemFilterOptions();
    setMonthOptions(formMonth, monthFilter.value);
    updatePicker();
    renderTransactions();
    if (declarationError) {
      setStatus(pageStatus, `Could not load budget declarations: ${declarationError.message}`, "error");
    } else if (transactionError) {
      setStatus(pageStatus, `Could not load budget_transaction: ${transactionError.message}`, "error");
    } else if (glError) {
      setStatus(pageStatus, `Could not load budget_gl: ${glError.message}`, "error");
    } else if (!isGoogleSheetsReady()) {
      setStatus(pageStatus, "Offline mode: transactions are saved on this device and will sync when Google Sheets is connected.");
    } else {
      setStatus(pageStatus, refresh
        ? `${transactions.length} budget transaction(s) refreshed from Google Sheets.`
        : `${transactions.length} budget transaction(s) loaded from Google Sheets.`);
    }
  } finally {
    loading = false;
    updateActions();
  }
}

monthFilter.addEventListener("change", () => {
  setBudgetItemFilterOptions("");
  renderTransactions();
  if (dialog.open && !editingTransaction) {
    setMonthOptions(formMonth, monthFilter.value);
    updatePicker();
  }
});
budgetItemFilter.addEventListener("change", renderTransactions);
categoryFilter.addEventListener("change", renderTransactions);
descriptionFilter.addEventListener("input", renderTransactions);
budgetItemFilterTrigger.addEventListener("click", () => {
  budgetItemFilterPopup.hidden = false;
  budgetItemFilterTrigger.setAttribute("aria-expanded", "true");
  budgetItemFilterSearch.value = "";
  renderBudgetItemFilterResults();
  budgetItemFilterSearch.focus();
});
budgetItemFilterSearch.addEventListener("input", renderBudgetItemFilterResults);
budgetItemFilterSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeBudgetItemFilterPicker(true);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    budgetItemFilterResults.querySelector(".budget-transaction-item-option")?.focus();
  }
});
budgetItemFilterResults.addEventListener("click", (event) => {
  const option = event.target.closest("button[data-budget-filter-id]");
  if (!option) return;
  budgetItemFilter.value = option.dataset.budgetFilterId;
  budgetItemFilterSearch.value = "";
  setBudgetItemFilterOptions(budgetItemFilter.value);
  closeBudgetItemFilterPicker(true);
  renderTransactions();
});
formMonth.addEventListener("change", () => updatePicker());
itemSelect.addEventListener("change", () => updatePicker(itemSelect.value));
glSelect.addEventListener("change", updateActions);
[dateInput, descriptionInput, amountInput].forEach((input) =>
  input.addEventListener("input", updateActions));
itemTrigger.addEventListener("click", () => {
  if (itemTrigger.disabled) return;
  itemPopup.hidden = false;
  itemTrigger.setAttribute("aria-expanded", "true");
  itemSearch.focus();
});
itemSearch.addEventListener("input", renderItemResults);
itemSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeItemPicker(true);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    itemResults.querySelector(".budget-transaction-item-option")?.focus();
  }
});
itemResults.addEventListener("click", (event) => {
  const option = event.target.closest("button[data-budget-id]");
  if (!option) return;
  updatePicker(option.dataset.budgetId);
  closeItemPicker(true);
});
document.addEventListener("click", (event) => {
  if (!itemPicker.contains(event.target)) closeItemPicker();
  if (!budgetItemFilterPicker.contains(event.target)) closeBudgetItemFilterPicker();
});
$("budget-transaction-new").addEventListener("click", () => {
  if (!saving) openNewTransaction();
});
refreshButton.addEventListener("click", async () => {
  if (loading || saving) return;
  if (!isGoogleSheetsReady()) {
    setStatus(pageStatus, "Connect Google Sheets before refreshing transactions.", "error");
    return;
  }
  refreshing = true;
  setStatus(pageStatus, "Refreshing transactions from Google Sheets...");
  updateActions();
  try {
    await loadData({ refresh: true });
  } catch (error) {
    console.error("Could not refresh budget transactions:", error);
    setStatus(pageStatus, `Could not refresh from Google Sheets: ${error.message}`, "error");
  } finally {
    refreshing = false;
    updateActions();
  }
});
$("budget-transaction-back").addEventListener("click", () =>
  TaskTracker.navigate("app.html?route=budget-dashboard"));
$("budget-transactions-table").addEventListener("click", (event) => {
  const edit = event.target.closest("button[data-edit-transaction]");
  const remove = event.target.closest("button[data-delete-transaction]");
  if (edit && !edit.disabled) openEditTransaction(edit.dataset.editTransaction);
  else if (remove && !remove.disabled) void removeTransaction(remove);
});

$("budget-transactions-table").addEventListener("change", (event) => {
  const rowCheckbox = event.target.closest("input[data-select-transaction]");
  if (rowCheckbox) {
    const id = rowCheckbox.dataset.selectTransaction;
    if (rowCheckbox.checked) selectedTransactionIds.add(id);
    else selectedTransactionIds.delete(id);
    renderTransactions();
    return;
  }
  if (event.target.id === "budget-transaction-select-all") {
    const visible = filteredTransactions();
    visible.forEach((transaction) => {
      const id = String(transaction.transactionId);
      if (event.target.checked) selectedTransactionIds.add(id);
      else selectedTransactionIds.delete(id);
    });
    renderTransactions();
  }
});

async function removeTransaction(button) {
  const transaction = transactions.find((item) =>
    String(item.transactionId) === String(button.dataset.deleteTransaction));
  if (!transaction || saving) return;
  if (!window.confirm(`Delete this ${formatAmount(transaction.amount)} budget transaction? Its actual cost will be reduced.`)) return;
  saving = true;
  updateActions();
  renderTransactions();
  setStatus(pageStatus, "");
  try {
    const result = await deleteOneTransaction(transaction);
    if (result.error) {
      setStatus(pageStatus, `Deleted locally; Google Sheets sync is pending: ${result.error.message}`, "error");
    } else if (result.synced) {
      setStatus(pageStatus, "Budget transaction deleted from Google Sheets and actual cost updated.", "success");
    } else {
      setStatus(pageStatus, "Budget transaction deleted on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setStatus(pageStatus, error.message, "error");
  } finally {
    saving = false;
    renderTransactions();
  }
}

async function deleteOneTransaction(transaction) {
  const currentTransactions = getBudgetTransactions();
  const signature = transactionSignature(transaction);
  const matches = currentTransactions.filter((item) =>
    transactionSignature(item) === signature);
  let currentTransaction = matches.length === 1 ? matches[0] : null;
  if (!currentTransaction && matches.length === 0) {
    const coreSignature = transactionCoreSignature(transaction);
    const coreMatches = currentTransactions.filter((item) =>
      transactionCoreSignature(item) === coreSignature);
    if (coreMatches.length === 1) currentTransaction = coreMatches[0];
    else if (coreMatches.length > 1) {
      throw new Error(`Budget transaction ${transaction.transactionId} matches multiple current rows. It could not be deleted safely.`);
    }
  }
  if (!currentTransaction && matches.length > 1) {
    const exactIdTransaction = currentTransactions.find((item) =>
      String(item.transactionId) === String(transaction.transactionId));
    if (exactIdTransaction && transactionSignature(exactIdTransaction) === signature) {
      currentTransaction = exactIdTransaction;
    }
  }
  if (!currentTransaction && matches.length === 0) {
    const exactIdTransaction = currentTransactions.find((item) =>
      String(item.transactionId) === String(transaction.transactionId));
    if (exactIdTransaction && transactionSignature(exactIdTransaction) === signature) {
      currentTransaction = exactIdTransaction;
    }
  }
  if (!currentTransaction) {
    throw new Error(matches.length > 1
      ? `Budget transaction ${transaction.transactionId} matches multiple current rows. It could not be deleted safely.`
      : `Budget transaction ${transaction.transactionId} could not be found. It may already be deleted.`);
  }
  const result = await deleteBudgetTransaction({
    transactionId: currentTransaction.transactionId,
    expectedTransaction: currentTransaction,
  });
  transactions = getBudgetTransactions();
  declarations = getBudgetDeclarations();
  selectedTransactionIds.delete(String(transaction.transactionId));
  selectedTransactionIds.delete(String(currentTransaction.transactionId));
  renderTransactions();
  return result;
}

deleteSelectedButton.addEventListener("click", async () => {
  if (saving || selectedTransactionIds.size === 0) return;
  const selectedTransactions = transactions
    .filter((transaction) => selectedTransactionIds.has(String(transaction.transactionId)))
    .sort((first, second) =>
      String(second.txnDate).localeCompare(String(first.txnDate)) ||
      String(second.transactionId).localeCompare(String(first.transactionId)))
    .reverse();
  if (!selectedTransactions.length) return;
  if (!window.confirm(`Delete ${selectedTransactions.length} selected budget transaction(s)? Their actual costs will be reduced.`)) return;
  saving = true;
  updateActions();
  renderTransactions();
  setStatus(pageStatus, "Deleting selected transactions one by one...");
  let deletedCount = 0;
  let pendingSyncCount = 0;
  let failedCount = 0;
  let firstError = "";
  for (const transaction of selectedTransactions) {
    try {
      const result = await deleteOneTransaction(transaction);
      deletedCount++;
      if (result.error) pendingSyncCount++;
    } catch (error) {
      failedCount++;
      if (!firstError) firstError = error instanceof Error ? error.message : String(error);
      console.error(`Could not delete budget transaction ${transaction.transactionId}:`, error);
    }
  }
  saving = false;
  renderTransactions();
  const parts = [`${deletedCount} transaction(s) deleted.`];
  if (pendingSyncCount) parts.push(`${pendingSyncCount} deleted locally with Google Sheets sync pending.`);
  if (failedCount) parts.push(`${failedCount} transaction(s) could not be deleted.`);
  if (firstError) parts.push(`First error: ${firstError}`);
  setStatus(pageStatus, parts.join(" "), failedCount || pendingSyncCount ? "error" : "success");
});

function closeTransactionDialog() {
  if (saving) return;
  dialog.close();
  editingTransaction = null;
  form.reset();
  updatePicker();
}

cancelButton.addEventListener("click", closeTransactionDialog);
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeTransactionDialog();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const declaration = selectedDeclaration();
  if (!declaration) {
    setStatus(formStatus, "Select a declared budget item.", "error");
    return;
  }
  saving = true;
  closeItemPicker();
  updateActions();
  renderTransactions();
  try {
    const result = await saveBudgetTransaction({
      transactionId: editingTransaction ? editingTransaction.transactionId : null,
      expectedTransaction: editingTransaction,
      budgetMonth: formMonth.value,
      budgetId: declaration.budgetId,
      txnDate: dateInput.value,
      description: descriptionInput.value,
      amount: amountInput.value,
      glNumber: glSelect.value,
    });
    transactions = getBudgetTransactions();
    declarations = getBudgetDeclarations();
    monthFilter.value = result.transaction.budgetMonth;
    renderTransactions();
    dialog.close();
    editingTransaction = null;
    if (result.error) {
      setStatus(pageStatus, `Saved locally; Google Sheets sync is pending: ${result.error.message}`, "error");
    } else if (result.synced) {
      setStatus(pageStatus, "Budget transaction saved to Google Sheets and actual cost updated.", "success");
    } else {
      setStatus(pageStatus, "Budget transaction saved on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setStatus(formStatus, error.message, "error");
  } finally {
    saving = false;
    renderTransactions();
    updateActions();
  }
});
document.addEventListener("tracker:budget-transactions-changed", (event) => {
  transactions = event.detail.transactions;
  renderTransactions();
});
document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  setBudgetItemFilterOptions();
  if (dialog.open && !editingTransaction) updatePicker(itemSelect.value);
});

setMonthOptions(monthFilter, monthValue());
setMonthOptions(formMonth, monthValue());

(async function initBudgetTransactions() {
  try {
    await TaskTracker.init();
    await loadData();
  } catch (error) {
    console.error("Could not initialize budget transactions:", error);
    updateActions();
    setStatus(pageStatus, `Could not initialize budget transactions: ${error.message}`, "error");
  }
})();
