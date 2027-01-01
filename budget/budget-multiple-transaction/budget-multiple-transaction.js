"use strict";

const {
  $, esc, today, loadBudgetGLAccounts, getBudgetGLAccounts,
  getBudgetTransactionGLAccounts, loadBudgetDeclarations, getBudgetDeclarations,
  saveBudgetTransaction, isGoogleSheetsReady,
} = TaskTracker;
const form = $("multiple-budget-transaction-form");
const monthSelect = $("multiple-budget-transaction-month");
const itemSelect = $("multiple-budget-transaction-item");
const itemPicker = $("multiple-budget-transaction-item-picker");
const itemTrigger = $("multiple-budget-transaction-item-trigger");
const itemPopup = $("multiple-budget-transaction-item-popup");
const itemSearch = $("multiple-budget-transaction-item-search");
const itemResults = $("multiple-budget-transaction-item-results");
const categoryInput = $("multiple-budget-transaction-category");
const dateInput = $("multiple-budget-transaction-date");
const descriptionInput = $("multiple-budget-transaction-description");
const amountInput = $("multiple-budget-transaction-amount");
const glSelect = $("multiple-budget-transaction-gl");
const glOptionsList = $("multiple-budget-transaction-gl-options");
const addButton = $("multiple-budget-transaction-add");
const saveButton = $("multiple-budget-transaction-save");
const importFile = $("multiple-budget-transaction-file");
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

function normalizeHeader(value) {
  return String(value ?? "").trim().toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') quoted = false;
      else field += character;
    } else if (character === '"') quoted = true;
    else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += character;
  }
  row.push(field.replace(/\r$/, ""));
  rows.push(row);
  return rows;
}

function parseXml(text) {
  const documentNode = new DOMParser().parseFromString(text, "application/xml");
  if (documentNode.querySelector("parsererror")) throw new Error("The Excel file contains invalid XML.");
  return documentNode;
}

function normalizeZipPath(path) {
  const parts = [];
  path.replace(/^\/+/, "").split("/").forEach((part) => {
    if (!part || part === ".") return;
    if (part === "..") parts.pop();
    else parts.push(part);
  });
  return parts.join("/");
}

function resolveXlsxTarget(target) {
  return target.startsWith("/") ? normalizeZipPath(target) : normalizeZipPath(`xl/${target}`);
}

function parseColumnNumber(reference) {
  const match = /^([A-Z]+)\d+$/i.exec(String(reference || ""));
  if (!match) return null;
  let number = 0;
  for (const character of match[1].toUpperCase()) {
    number = number * 26 + character.charCodeAt(0) - 64;
  }
  return number;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const sheet = parseXml(sheetXml);
  const rows = [];
  for (const rowElement of sheet.getElementsByTagName("row")) {
    const row = [];
    let sequentialColumn = 1;
    for (const cell of rowElement.getElementsByTagName("c")) {
      const column = parseColumnNumber(cell.getAttribute("r")) || sequentialColumn;
      const type = cell.getAttribute("t");
      const valueElement = cell.getElementsByTagName("v")[0];
      let value = valueElement ? valueElement.textContent : "";
      if (type === "s") value = sharedStrings[Number(value)] || "";
      else if (type === "inlineStr") value = cell.textContent;
      else if (type === "b") value = value === "1" ? "TRUE" : "FALSE";
      row[column - 1] = value;
      sequentialColumn = column + 1;
    }
    rows.push(row);
  }
  return rows;
}

function parseXlsx(arrayBuffer) {
  const fflate = globalThis.fflate;
  if (!fflate || !fflate.unzipSync || !fflate.strFromU8) {
    throw new Error("The Excel reader is unavailable. Reload the tracker and try again.");
  }
  const entries = fflate.unzipSync(new Uint8Array(arrayBuffer));
  const text = (path) => {
    if (!entries[path]) throw new Error(`The Excel file is missing ${path}.`);
    return fflate.strFromU8(entries[path]);
  };
  const workbook = parseXml(text("xl/workbook.xml"));
  const firstSheet = workbook.getElementsByTagName("sheet")[0];
  if (!firstSheet) throw new Error("The Excel workbook has no worksheets.");
  const relationshipId = firstSheet.getAttribute("r:id");
  const relationships = parseXml(text("xl/_rels/workbook.xml.rels"));
  let target = "";
  for (const relationship of relationships.getElementsByTagName("Relationship")) {
    if (relationship.getAttribute("Id") === relationshipId) {
      target = relationship.getAttribute("Target") || "";
      break;
    }
  }
  if (!target) throw new Error("The first Excel worksheet could not be found.");
  let sharedStrings = [];
  if (entries["xl/sharedStrings.xml"]) {
    const shared = parseXml(text("xl/sharedStrings.xml"));
    sharedStrings = [...shared.getElementsByTagName("si")].map((item) => item.textContent);
  }
  return parseWorksheetRows(text(resolveXlsxTarget(target)), sharedStrings);
}

function parseExcelDateSerial(value) {
  const serial = Number(value);
  if (!Number.isFinite(serial)) return "";
  const date = new Date((serial - 25569) * 86400000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function normalizeBudgetMonth(value) {
  const text = String(value ?? "").trim();
  let match = /^(\d{1,2})[-/](\d{4})$/.exec(text);
  if (match && Number(match[1]) >= 1 && Number(match[1]) <= 12) {
    return `${String(Number(match[1])).padStart(2, "0")}-${match[2]}`;
  }
  match = /^(\d{4})[-/](\d{1,2})$/.exec(text);
  if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) {
    return `${String(Number(match[2])).padStart(2, "0")}-${match[1]}`;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const date = parseExcelDateSerial(text);
    if (date) return `${date.slice(5, 7)}-${date.slice(0, 4)}`;
  }
  return "";
}

function normalizeTransactionDate(value) {
  const text = String(value ?? "").trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const serialDate = parseExcelDateSerial(text);
    if (serialDate) return serialDate;
  }
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (!Number.isNaN(date.getTime()) && date.getUTCFullYear() === Number(match[1]) &&
        date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3])) {
      return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
    }
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function importRows(rows) {
  if (!rows.length) throw new Error("The Excel file has no rows.");
  const headers = rows[0].map(normalizeHeader);
  const findHeader = (...names) => {
    const indexes = names.map((name) => headers.indexOf(normalizeHeader(name)));
    return indexes.find((index) => index >= 0) ?? -1;
  };
  const budgetMonthIndex = findHeader("BudgetMonth");
  const transactionDateIndex = findHeader("transactionDate");
  const itemCodeIndex = findHeader("itemCode");
  const categoryIndex = findHeader("Category");
  const descriptionIndex = findHeader("Description");
  const amountIndex = findHeader("Amunt", "Amount");
  const required = [
    ["BudgetMonth", budgetMonthIndex], ["transactionDate", transactionDateIndex],
    ["itemCode", itemCodeIndex], ["Category", categoryIndex],
    ["Description", descriptionIndex], ["Amunt", amountIndex],
  ].filter(([, index]) => index < 0).map(([name]) => name);
  if (required.length) throw new Error(`The Excel file is missing columns: ${required.join(", ")}.`);
  const imported = [];
  rows.slice(1).forEach((row, index) => {
    if (!row.some((value) => String(value ?? "").trim())) return;
    const budgetMonth = normalizeBudgetMonth(row[budgetMonthIndex]);
    const txnDate = normalizeTransactionDate(row[transactionDateIndex]);
    const itemCode = Number(row[itemCodeIndex]);
    const importedCategory = String(row[categoryIndex] ?? "").trim();
    const description = String(row[descriptionIndex] ?? "").trim();
    const amount = Number(row[amountIndex]);
    const declaration = declarations.find((item) =>
      item.budgetMonth === budgetMonth && item.itemCode === itemCode);
    const category = declaration ? declaration.category : importedCategory;
    const categoryMismatch = declaration && importedCategory &&
      normalizeHeader(importedCategory) !== normalizeHeader(declaration.category);
    const validDeclaration = Boolean(declaration);
    let status = validDeclaration ? "GL account required" : "No declaration for month/item code";
    if (!budgetMonth || !txnDate || !Number.isSafeInteger(itemCode) || !description ||
        !Number.isFinite(amount) || amount <= 0) status = "Invalid Excel row";
    else if (categoryMismatch) status = `GL account required; Excel category differs (${importedCategory})`;
    imported.push({
      id: `${Date.now()}-${index}-${Math.random()}`,
      budgetMonth,
      budgetId: declaration ? declaration.budgetId : "",
      itemCode,
      itemName: declaration ? declaration.itemName : `Item code ${String(row[itemCodeIndex] ?? "").trim() || "(invalid)"}`,
      category,
      importedCategory,
      txnDate,
      description,
      amount: Number.isFinite(amount) && amount > 0 ? amount : "",
      glNumber: "",
      status,
      statusKind: "error",
      validDeclaration,
    });
  });
  return imported;
}

function updateItemOptions() {
  const matches = declarations.filter((declaration) =>
    declaration.budgetMonth === monthSelect.value);
  itemSelect.innerHTML = `<option value="">Select a declared budget item</option>` +
    matches.map((declaration) =>
      `<option value="${esc(declaration.budgetId)}">${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}</option>`
    ).join("");
  itemSelect.value = "";
  itemTrigger.textContent = matches.length
    ? "Select a declared budget item"
    : "No declarations for this month";
  itemTrigger.disabled = saving || !matches.length;
  itemSearch.value = "";
  renderItemResults();
  updateGLOptions();
}

function renderItemResults() {
  const query = itemSearch.value.trim().toLocaleLowerCase();
  const matches = declarations
    .filter((declaration) => declaration.budgetMonth === monthSelect.value)
    .filter((declaration) => {
      const text = `${declaration.budgetId} ${declaration.itemCode} ${declaration.itemName}`.toLocaleLowerCase();
      return !query || text.includes(query);
    });
  itemResults.innerHTML = matches.length
    ? matches.map((declaration) => `<button type="button"
      class="multiple-budget-transaction-item-option" role="option"
      aria-selected="${String(declaration.budgetId) === itemSelect.value}"
      data-budget-id="${esc(declaration.budgetId)}">
      ${esc(declaration.budgetId)} — ${esc(declaration.itemCode)} — ${esc(declaration.itemName)}
    </button>`).join("")
    : '<p class="multiple-budget-transaction-item-empty" role="option" aria-disabled="true">No matching budget items.</p>';
}

function closeItemPicker(returnFocus = false) {
  itemPopup.hidden = true;
  itemTrigger.setAttribute("aria-expanded", "false");
  if (returnFocus) itemTrigger.focus();
}

function updateGLOptions() {
  const declaration = selectedDeclaration();
  const accounts = declaration ? getBudgetTransactionGLAccounts(declaration.category) : [];
  const sorted = [...accounts].sort((first, second) =>
    first.accountNumber - second.accountNumber ||
    first.accountName.localeCompare(second.accountName));
  glOptionsList.innerHTML = sorted.map((account) =>
    `<option value="${esc(account.accountNumber)} — ${esc(account.accountName)}"></option>`
  ).join("");
  glSelect.value = "";
  categoryInput.value = declaration ? declaration.category : "";
  glSelect.disabled = saving || !declaration || !sorted.length;
  glSelect.placeholder = sorted.length ? "Type GL number or account name" : "No GL accounts available";
}

function glNumberFromValue(value) {
  const match = /^(\d+)/.exec(String(value ?? "").trim());
  return match ? match[1] : "";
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
  const selectedOption = selectedMonth === ""
    ? '<option value="" selected>Select month</option>'
    : selectedMonth && !/^\d{2}-\d{4}$/.test(selectedMonth)
      ? `<option value="${esc(selectedMonth)}" selected>Invalid: ${esc(selectedMonth)}</option>`
      : "";
  return selectedOption + months.map((month) =>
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
  const selected = sorted.find((account) =>
    String(account.accountNumber) === String(transaction.glNumber));
  const listId = `multiple-budget-transaction-row-gl-${transaction.id}`;
  return `<input type="text" list="${listId}" data-row-gl="${esc(transaction.id)}"
      value="${esc(selected ? `${selected.accountNumber} — ${selected.accountName}` : "")}"
      placeholder="${sorted.length ? "Type GL number or account name" : "No GL accounts available"}"
      autocomplete="off"><datalist id="${listId}">${sorted.map((account) =>
    `<option value="${esc(account.accountNumber)} — ${esc(account.accountName)}"></option>`
  ).join("")}</datalist>`;
}

function renderEditor(transaction) {
  return `<tr class="multiple-budget-transaction-editor">
    <td><select data-row-month="${esc(transaction.id)}">${monthOptions(transaction.budgetMonth)}</select></td>
    <td><input type="date" data-row-date="${esc(transaction.id)}" value="${esc(transaction.txnDate)}" required></td>
    <td><select data-row-item="${esc(transaction.id)}">${itemOptions(transaction)}</select></td>
    <td><input type="text" data-row-category="${esc(transaction.id)}" value="${esc(transaction.category)}" readonly></td>
    <td><input type="text" data-row-description="${esc(transaction.id)}" value="${esc(transaction.description)}" maxlength="500" required></td>
    <td><input type="number" data-row-amount="${esc(transaction.id)}" value="${esc(transaction.amount)}" min="0.01" step="any" required></td>
    <td>${glOptions(transaction)}</td>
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
  saveButton.disabled = saving || !allRowsReady();
  saveButton.textContent = saving ? "Saving transactions..." : "Save all transactions";
  form.setAttribute("aria-busy", String(saving));
  addButton.disabled = saving;
  monthSelect.disabled = saving;
  itemSelect.disabled = saving;
  itemTrigger.disabled = saving || !declarations.some((declaration) =>
    declaration.budgetMonth === monthSelect.value);
  dateInput.disabled = saving;
  descriptionInput.disabled = saving;
  amountInput.disabled = saving;
}

function allRowsReady() {
  return queuedTransactions.length > 0 && queuedTransactions.every((transaction) =>
    transaction.validDeclaration === true && Boolean(transaction.glNumber));
}

function resetEntryFields() {
  itemSelect.value = "";
  itemTrigger.textContent = "Select a declared budget item";
  categoryInput.value = "";
  descriptionInput.value = "";
  amountInput.value = "";
  updateGLOptions();
}

monthSelect.addEventListener("change", updateItemOptions);
itemSelect.addEventListener("change", updateGLOptions);
itemTrigger.addEventListener("click", () => {
  if (itemTrigger.disabled) return;
  itemPopup.hidden = false;
  itemTrigger.setAttribute("aria-expanded", "true");
  itemSearch.value = "";
  renderItemResults();
  itemSearch.focus();
});
itemSearch.addEventListener("input", renderItemResults);
itemSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeItemPicker(true);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    itemResults.querySelector(".multiple-budget-transaction-item-option")?.focus();
  }
});
itemResults.addEventListener("click", (event) => {
  const option = event.target.closest("button[data-budget-id]");
  if (!option) return;
  itemSelect.value = option.dataset.budgetId;
  const declaration = selectedDeclaration();
  itemTrigger.textContent = declaration
    ? `${declaration.budgetId} — ${declaration.itemCode} — ${declaration.itemName}`
    : "Select a declared budget item";
  closeItemPicker(true);
  updateGLOptions();
});
document.addEventListener("click", (event) => {
  if (!itemPicker.contains(event.target)) closeItemPicker();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (saving || !form.reportValidity()) return;
  const declaration = selectedDeclaration();
  if (!declaration) {
    setStatus(formStatus, "Select a declared budget item.", "error");
    return;
  }
  const glNumber = glNumberFromValue(glSelect.value);
  if (!glNumber) {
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
    glNumber,
    status: "Ready",
    statusKind: "",
    validDeclaration: true,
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
    const glNumber = glNumberFromValue(row.querySelector("[data-row-gl]").value);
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
      validDeclaration: true,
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
  transaction.validDeclaration = false;
  renderQueuedTransactions();
});

saveButton.addEventListener("click", async () => {
  if (saving || !allRowsReady()) return;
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

importFile.addEventListener("change", async () => {
  const file = importFile.files && importFile.files[0];
  if (!file) return;
  const extension = file.name.split(".").pop().toLocaleLowerCase();
  setStatus(pageStatus, "Importing Excel transactions...");
  try {
    let rows;
    if (extension === "xlsx") rows = parseXlsx(await file.arrayBuffer());
    else if (extension === "csv") rows = parseCsv(await file.text());
    else if (extension === "xls") {
      throw new Error("Old binary .xls files are not supported. Save the file as .xlsx and try again.");
    } else throw new Error("Choose a .xlsx or .csv Excel file.");
    const imported = importRows(rows);
    if (!imported.length) throw new Error("The Excel file has no transaction rows.");
    queuedTransactions.push(...imported);
    editingQueuedId = null;
    renderQueuedTransactions();
    const invalidCount = imported.filter((transaction) =>
      transaction.validDeclaration !== true || transaction.status === "Invalid Excel row").length;
    setStatus(pageStatus,
      `${imported.length} transaction(s) imported.${invalidCount ? ` ${invalidCount} row(s) require editing.` : " Edit each row to select a GL account."}`,
      invalidCount ? "error" : "success");
  } catch (error) {
    console.error("Could not import budget transactions:", error);
    setStatus(pageStatus, error.message, "error");
  } finally {
    importFile.value = "";
  }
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
