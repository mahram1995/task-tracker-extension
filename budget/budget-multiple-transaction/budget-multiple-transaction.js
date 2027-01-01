"use strict";

const {
  $, esc, today, loadBudgetGLAccounts, getBudgetGLAccounts,
  getBudgetTransactionGLAccounts, loadBudgetDeclarations, getBudgetDeclarations,
  saveBudgetTransaction, isGoogleSheetsReady,
} = TaskTracker;
const form = $("multiple-budget-transaction-form");
const monthSelect = $("multiple-budget-transaction-month");
const itemSelect = $("multiple-budget-transaction-item");
const categoryInput = $("multiple-budget-transaction-category");
const dateInput = $("multiple-budget-transaction-date");
const descriptionInput = $("multiple-budget-transaction-description");
const amountInput = $("multiple-budget-transaction-amount");
const glSelect = $("multiple-budget-transaction-gl");
const addButton = $("multiple-budget-transaction-add");
const saveButton = $("multiple-budget-transaction-save");
const formStatus = $("multiple-budget-transaction-form-status");
const pageStatus = $("multiple-budget-transaction-page-status");
const tbody = $("multiple-budget-transaction-table").querySelector("tbody");
const emptyMessage = $("multiple-budget-transaction-empty");
let declarations = [];
let glAccounts = [];
let queuedTransactions = [];
let saving = false;
let editingQueuedId = null;

function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = "multiple-budget-transaction-status";
  if (kind) element.classList.add(kind);
  element.hidden = !message;
}

function monthValue(date = new Date()) {
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()}`;
}

function setMonthOptions(selectedValue) {
  const months = [...new Set(declarations.map((declaration) => declaration.budgetMonth))]
    .filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return firstYear - secondYear || firstMonth - secondMonth;
    });
  const currentMonth = monthValue();
  if (!months.includes(currentMonth)) months.push(currentMonth);
  monthSelect.innerHTML = months.map((month) =>
    `<option value="${esc(month)}">${esc(month)}</option>`).join("");
  monthSelect.value = months.includes(selectedValue)
    ? selectedValue
    : months.includes(currentMonth) ? currentMonth : months[months.length - 1];
}

function selectedDeclaration() {
  return declarations.find((declaration) =>
    String(declaration.budgetId) === itemSelect.value) || null;
}

function updateItemOptions() {
  const matches = declarations.filter((declaration) =>
    declaration.budgetMonth === monthSelect.value);
  itemSelect.innerHTML = `<option value="">Select a declared budget item</option>` +
    matches.map((declaration) =>
      `<option value="${esc(declaration.budgetId)}">${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}</option>`
    ).join("");
  itemSelect.value = "";
  updateGLOptions();
}

function updateGLOptions() {
  const declaration = selectedDeclaration();
  const accounts = declaration ? getBudgetTransactionGLAccounts(declaration.category) : [];
  const sorted = [...accounts].sort((first, second) =>
    first.accountNumber - second.accountNumber ||
    first.accountName.localeCompare(second.accountName));
  glSelect.innerHTML = `<option value="">${sorted.length ? "Select a GL account" : "No GL accounts available"}</option>` +
    sorted.map((account) =>
      `<option value="${esc(account.accountNumber)}">${esc(account.accountNumber)} — ${esc(account.accountName)}</option>`
    ).join("");
  categoryInput.value = declaration ? declaration.category : "";
  glSelect.disabled = saving || !declaration || !sorted.length;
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

function glLabel(glNumber) {
  const account = glAccounts.find((item) => item.accountNumber === Number(glNumber));
  return account ? `${account.accountNumber} — ${account.accountName}` : String(glNumber ?? "");
}

function monthOptions(selectedMonth) {
  const months = [...new Set([
    ...declarations.map((declaration) => declaration.budgetMonth),
    selectedMonth,
  ])].filter((value) => /^\d{2}-\d{4}$/.test(value))
    .sort((first, second) => {
      const [firstMonth, firstYear] = first.split("-").map(Number);
      const [secondMonth, secondYear] = second.split("-").map(Number);
      return firstYear - secondYear || firstMonth - secondMonth;
    });
  return months.map((month) =>
    `<option value="${esc(month)}"${month === selectedMonth ? " selected" : ""}>${esc(month)}</option>`
  ).join("");
}

function itemOptions(transaction) {
  const matches = declarations.filter((declaration) =>
    declaration.budgetMonth === transaction.budgetMonth);
  return `<option value="">Select a declared budget item</option>` +
    matches.map((declaration) =>
      `<option value="${esc(declaration.budgetId)}"${String(declaration.budgetId) === String(transaction.budgetId) ? " selected" : ""}>${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}</option>`
    ).join("");
}

function glOptions(transaction) {
  const accounts = transaction.category
    ? getBudgetTransactionGLAccounts(transaction.category)
    : [];
  const sorted = [...accounts].sort((first, second) =>
    first.accountNumber - second.accountNumber ||
    first.accountName.localeCompare(second.accountName));
  return `<option value="">${sorted.length ? "Select a GL account" : "No GL accounts available"}</option>` +
    sorted.map((account) =>
      `<option value="${esc(account.accountNumber)}"${String(account.accountNumber) === String(transaction.glNumber) ? " selected" : ""}>${esc(account.accountNumber)} — ${esc(account.accountName)}</option>`
    ).join("");
}

function renderEditor(transaction) {
  return `<tr class="multiple-budget-transaction-editor">
    <td><select data-row-month="${esc(transaction.id)}">${monthOptions(transaction.budgetMonth)}</select></td>
    <td><input type="date" data-row-date="${esc(transaction.id)}" value="${esc(transaction.txnDate)}" required></td>
    <td><select data-row-item="${esc(transaction.id)}">${itemOptions(transaction)}</select></td>
    <td><input type="text" data-row-category="${esc(transaction.id)}" value="${esc(transaction.category)}" readonly></td>
    <td><input type="text" data-row-description="${esc(transaction.id)}" value="${esc(transaction.description)}" maxlength="500" required></td>
    <td><input type="number" data-row-amount="${esc(transaction.id)}" value="${esc(transaction.amount)}" min="0.01" step="any" required></td>
    <td><select data-row-gl="${esc(transaction.id)}">${glOptions(transaction)}</select></td>
    <td><span class="multiple-budget-transaction-row-error">Editing</span></td>
    <td><div class="multiple-budget-transaction-row-actions">
      <button type="button" class="primary" data-save-queued="${esc(transaction.id)}">Update</button>
    </div></td>
  </tr>`;
}

function renderQueuedTransactions() {
  tbody.innerHTML = queuedTransactions.map((transaction) => {
    if (transaction.id === editingQueuedId) return renderEditor(transaction);
    const statusClass = transaction.statusKind === "error"
      ? "multiple-budget-transaction-row-error"
      : transaction.statusKind === "success" ? "multiple-budget-transaction-row-success" : "";
    return `<tr>
      <td>${esc(transaction.budgetMonth)}</td>
      <td>${esc(formatDate(transaction.txnDate))}</td>
      <td>${esc(transaction.itemName)}</td>
      <td>${esc(transaction.category)}</td>
      <td>${esc(transaction.description)}</td>
      <td>${esc(formatAmount(transaction.amount))}</td>
      <td>${esc(glLabel(transaction.glNumber))}</td>
      <td class="${statusClass}">${esc(transaction.status || "Ready")}</td>
      <td><div class="multiple-budget-transaction-row-actions">
        <button type="button" class="ghost" data-edit-queued="${esc(transaction.id)}"${saving ? " disabled" : ""}>Edit</button>
        <button type="button" class="ghost danger" data-remove-queued="${esc(transaction.id)}"${saving ? " disabled" : ""}>Remove</button>
      </div></td>
    </tr>`;
  }).join("");
  emptyMessage.hidden = queuedTransactions.length > 0;
  saveButton.disabled = saving || queuedTransactions.length === 0;
  saveButton.textContent = saving ? "Saving transactions..." : "Save all transactions";
  form.setAttribute("aria-busy", String(saving));
  addButton.disabled = saving;
  monthSelect.disabled = saving;
  itemSelect.disabled = saving;
  dateInput.disabled = saving;
  descriptionInput.disabled = saving;
  amountInput.disabled = saving;
}

function resetEntryFields() {
  itemSelect.value = "";
  categoryInput.value = "";
  descriptionInput.value = "";
  amountInput.value = "";
  updateGLOptions();
}

monthSelect.addEventListener("change", updateItemOptions);
itemSelect.addEventListener("change", updateGLOptions);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (saving || !form.reportValidity()) return;
  const declaration = selectedDeclaration();
  if (!declaration) {
    setStatus(formStatus, "Select a declared budget item.", "error");
    return;
  }
  if (!glSelect.value) {
    setStatus(formStatus, "Select a GL account.", "error");
    return;
  }
  queuedTransactions.push({
    id: `${Date.now()}-${queuedTransactions.length}-${Math.random()}`,
    budgetMonth: monthSelect.value,
    budgetId: declaration.budgetId,
    itemName: declaration.itemName,
    category: declaration.category,
    txnDate: dateInput.value,
    description: descriptionInput.value.trim(),
    amount: amountInput.value,
    glNumber: glSelect.value,
    status: "Ready",
    statusKind: "",
  });
  setStatus(formStatus, "Transaction added to the temporary list.");
  resetEntryFields();
  renderQueuedTransactions();
});

tbody.addEventListener("click", (event) => {
  const editButton = event.target.closest("button[data-edit-queued]");
  const removeButton = event.target.closest("button[data-remove-queued]");
  const saveButton = event.target.closest("button[data-save-queued]");
  if (saving) return;
  if (editButton) {
    editingQueuedId = editButton.dataset.editQueued;
    renderQueuedTransactions();
    return;
  }
  if (removeButton) {
    queuedTransactions = queuedTransactions.filter((transaction) =>
      transaction.id !== removeButton.dataset.removeQueued);
    if (editingQueuedId === removeButton.dataset.removeQueued) editingQueuedId = null;
    renderQueuedTransactions();
    return;
  }
  if (saveButton) {
    const id = saveButton.dataset.saveQueued;
    const row = saveButton.closest("tr");
    const transaction = queuedTransactions.find((item) => item.id === id);
    const declaration = declarations.find((item) =>
      item.budgetMonth === row.querySelector("[data-row-month]").value &&
      String(item.budgetId) === row.querySelector("[data-row-item]").value);
    const date = row.querySelector("[data-row-date]").value;
    const description = row.querySelector("[data-row-description]").value.trim();
    const amount = row.querySelector("[data-row-amount]").value;
    const glNumber = row.querySelector("[data-row-gl]").value;
    if (!transaction || !declaration) {
      setStatus(pageStatus, "Select a valid budget declaration for the selected month.", "error");
      return;
    }
    if (!date || !description || !amount || Number(amount) <= 0 || !glNumber) {
      setStatus(pageStatus, "Complete date, description, amount, and GL account before saving the row.", "error");
      return;
    }
    Object.assign(transaction, {
      budgetMonth: declaration.budgetMonth,
      budgetId: declaration.budgetId,
      itemName: declaration.itemName,
      category: declaration.category,
      txnDate: date,
      description,
      amount,
      glNumber,
      status: "Ready",
      statusKind: "",
    });
    editingQueuedId = null;
    setStatus(pageStatus, "Temporary transaction row updated.");
    renderQueuedTransactions();
  }
});

tbody.addEventListener("change", (event) => {
  const monthSelect = event.target.closest("[data-row-month]");
  const itemSelect = event.target.closest("[data-row-item]");
  if (!monthSelect && !itemSelect) return;
  const id = (monthSelect || itemSelect).dataset.rowMonth || (monthSelect || itemSelect).dataset.rowItem;
  const transaction = queuedTransactions.find((item) => item.id === id);
  if (!transaction) return;
  if (monthSelect) {
    transaction.budgetMonth = monthSelect.value;
    transaction.budgetId = "";
    transaction.itemName = "";
    transaction.category = "";
    transaction.glNumber = "";
  } else {
    const declaration = declarations.find((item) =>
      item.budgetMonth === transaction.budgetMonth &&
      String(item.budgetId) === itemSelect.value);
    transaction.budgetId = declaration ? declaration.budgetId : "";
    transaction.itemName = declaration ? declaration.itemName : "";
    transaction.category = declaration ? declaration.category : "";
    transaction.glNumber = "";
  }
  transaction.status = "Ready";
  transaction.statusKind = "";
  renderQueuedTransactions();
});

saveButton.addEventListener("click", async () => {
  if (saving || !queuedTransactions.length) return;
  saving = true;
  setStatus(pageStatus, "Saving transactions one by one...");
  renderQueuedTransactions();
  let savedCount = 0;
  let pendingSyncCount = 0;
  let failedCount = 0;
  const remaining = [];
  for (const transaction of queuedTransactions) {
    transaction.status = "Saving...";
    transaction.statusKind = "";
    renderQueuedTransactions();
    try {
      const result = await saveBudgetTransaction({
        transactionId: null,
        expectedTransaction: null,
        budgetMonth: transaction.budgetMonth,
        budgetId: transaction.budgetId,
        txnDate: transaction.txnDate,
        description: transaction.description,
        amount: transaction.amount,
        glNumber: transaction.glNumber,
      });
      savedCount++;
      if (result.error) {
        pendingSyncCount++;
        transaction.status = "Saved locally; sync pending";
        transaction.statusKind = "error";
      } else if (result.synced) {
        transaction.status = "Saved to Google Sheets";
        transaction.statusKind = "success";
      } else {
        transaction.status = "Saved on this device";
        transaction.statusKind = "success";
      }
    } catch (error) {
      failedCount++;
      transaction.status = error.message;
      transaction.statusKind = "error";
      remaining.push(transaction);
    }
  }
  queuedTransactions = remaining;
  saving = false;
  renderQueuedTransactions();
  const parts = [`${savedCount} transaction(s) saved.`];
  if (pendingSyncCount) parts.push(`${pendingSyncCount} saved locally with sync pending.`);
  if (failedCount) parts.push(`${failedCount} transaction(s) failed and remain in the list.`);
  setStatus(pageStatus, parts.join(" "), failedCount ? "error" : "success");
});

$("multiple-budget-transaction-back").addEventListener("click", () =>
  TaskTracker.navigate("app.html?route=budget-dashboard"));

document.addEventListener("tracker:budget-declarations-changed", (event) => {
  declarations = event.detail.declarations;
  setMonthOptions(monthSelect.value);
  updateItemOptions();
});

async function init() {
  try {
    await TaskTracker.init();
    await loadBudgetGLAccounts();
    glAccounts = getBudgetGLAccounts();
    declarations = await loadBudgetDeclarations();
    setMonthOptions(monthValue());
    updateItemOptions();
    dateInput.value = today();
    if (!isGoogleSheetsReady()) {
      setStatus(pageStatus, "Offline mode: transactions are saved on this device and will sync when Google Sheets is connected.");
    }
  } catch (error) {
    console.error("Could not initialize multiple budget transactions:", error);
    setStatus(pageStatus, `Could not initialize: ${error.message}`, "error");
  }
}

init();
