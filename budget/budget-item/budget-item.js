"use strict";

const PAGE_SIZE = 15;
const {
  $, esc, BUDGET_ITEM_CATEGORIES, BUDGET_ITEM_TYPES, loadBudgetGLAccounts, getBudgetGLAccounts,
  getBudgetItemGLAccounts, loadBudgetItems, getBudgetItems, previewBudgetItemCode,
  saveBudgetItem, deleteBudgetItem, isGoogleSheetsReady,
} = TaskTracker;
const categorySelect = $("budget-item-category");
const itemTypeSelect = $("budget-item-type");
const categoryFilter = $("budget-item-category-filter");
const nameFilter = $("budget-item-name-filter");
const glSelect = $("budget-item-gl");
const itemCodeInput = $("budget-item-code");
const itemNameInput = $("budget-item-name");
const form = $("budget-item-form");
const dialog = $("budget-item-dialog");
const saveButton = $("budget-item-save");
const cancelButton = $("budget-item-cancel");
const status = $("budget-item-status");
const pageStatus = $("budget-item-page-status");
const tbody = $("budget-items-table").querySelector("tbody");
let accounts = [];
let items = [];
let page = 1;
let selectedItemCode = null;
let dialogReturnItemCode = null;
let mode = "new";
let dataReady = false;
let loadingPromise = null;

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

function isEditable() {
  return mode === "new" || mode === "edit";
}

function updateActions() {
  const editable = isEditable();
  const hasCategory = Boolean(categorySelect.value);
  const hasRequiredFields = Boolean(itemNameInput.value.trim() && hasCategory && itemTypeSelect.value);
  itemNameInput.disabled = !editable;
  categorySelect.disabled = !editable;
  itemTypeSelect.disabled = !editable;
  glSelect.disabled = !editable || !hasCategory || !getBudgetItemGLAccounts(categorySelect.value).length;
  saveButton.disabled = !dataReady || !editable || !hasRequiredFields;
}

function setGLOptions(category, selectedCode = "") {
  const matches = getBudgetItemGLAccounts(category);
  const selectedId = selectedCode == null || selectedCode === "" ? "" : Number(selectedCode);
  const options = matches.map((account) =>
    `<option value="${account.accountId}">${esc(Number(account.accountNumber).toLocaleString("en-US"))} — ${esc(account.accountName)}</option>`
  );
  if (selectedId && !matches.some((account) => account.accountId === selectedId)) {
    const current = items.find((item) => item.glCode === selectedId);
    const label = current
      ? `${Number(current.glNumber).toLocaleString("en-US")} — GL account unavailable`
      : `GL code ${selectedId} unavailable`;
    options.unshift(`<option value="${selectedId}">${esc(label)}</option>`);
  }
  glSelect.innerHTML = `<option value="">Select a GL account</option>${options.join("")}`;
  glSelect.value = selectedId ? String(selectedId) : "";
  updateActions();
}

function filteredItems() {
  const category = categoryFilter.value;
  const query = nameFilter.value.trim().toLocaleLowerCase();
  return items.filter((item) =>
    (!category || item.itemCategory === category) &&
    (!query || item.itemName.toLocaleLowerCase().includes(query)));
}

function renderItems() {
  const matchingItems = filteredItems();
  const pageCount = Math.max(1, Math.ceil(matchingItems.length / PAGE_SIZE));
  page = Math.min(page, pageCount);
  const pageItems = matchingItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  tbody.innerHTML = pageItems.map((item) => {
    const account = accounts.find((candidate) => candidate.accountId === item.glCode) ||
      accounts.find((candidate) => item.glNumber != null && candidate.accountNumber === item.glNumber);
    return `<tr>
      <td>${esc(item.itemCode)}</td>
      <td>${esc(item.itemName)}</td>
      <td>${esc(item.itemCategory)}</td>
      <td>${item.glNumber == null ? "" : esc(Number(item.glNumber).toLocaleString("en-US"))}</td>
      <td>${item.glCode == null ? "" : esc(item.glCode)}</td>
      <td>${esc(account ? account.accountName : item.glName || "")}</td>
      <td><div class="budget-item-row-actions">
        <button type="button" class="ghost" data-edit-item-code="${esc(item.itemCode)}">Edit</button>
        <button type="button" class="ghost danger" data-delete-item-code="${esc(item.itemCode)}">Delete</button>
      </div></td>
    </tr>`;
  }).join("");
  const emptyMessage = $("budget-items-empty");
  emptyMessage.hidden = matchingItems.length > 0;
  emptyMessage.textContent = items.length
    ? "No items match your filters."
    : "No budget items yet.";
  TaskTracker.updatePagination("budget-items-pagination", page, matchingItems.length, PAGE_SIZE);
}

function applyItemFilters() {
  page = 1;
  if (selectedItemCode != null) {
    selectedItemCode = null;
    if (mode === "view") mode = "new";
    updateActions();
  }
  renderItems();
}

function resetNewItem() {
  mode = "new";
  selectedItemCode = null;
  form.reset();
  $("budget-item-form-title").textContent = "New budget item";
  $("budget-item-form-help").textContent = "Item codes are assigned automatically. GL account is optional.";
  itemCodeInput.value = "";
  try {
    itemCodeInput.value = String(previewBudgetItemCode());
    setStatus("");
  } catch (error) {
    setStatus(error.message, "error");
  }
  setGLOptions("", "");
  renderItems();
  updateActions();
}

function openNewItem() {
  dialogReturnItemCode = selectedItemCode;
  setPageStatus("");
  resetNewItem();
  dialog.showModal();
}

function selectItem(itemCode) {
  const item = items.find((candidate) => candidate.itemCode === Number(itemCode));
  if (!item) return;
  selectedItemCode = item.itemCode;
  mode = "view";
  form.reset();
  itemCodeInput.value = String(item.itemCode);
  itemNameInput.value = item.itemName;
  categorySelect.value = item.itemCategory;
  itemTypeSelect.value = item.itemType || "";
  const matchingGLAccount = accounts.find((account) => account.accountId === item.glCode) ||
    accounts.find((account) => item.glNumber != null && account.accountNumber === item.glNumber);
  setGLOptions(item.itemCategory, matchingGLAccount ? matchingGLAccount.accountId : item.glCode);
  $("budget-item-form-title").textContent = "Budget item";
  $("budget-item-form-help").textContent = "Select Edit to change this item.";
  setStatus("");
  renderItems();
  updateActions();
}

function openEditItem(itemCode) {
  selectItem(itemCode);
  if (selectedItemCode == null) return;
  dialogReturnItemCode = selectedItemCode;
  mode = "edit";
  setPageStatus("");
  $("budget-item-form-title").textContent = "Edit budget item";
  $("budget-item-form-help").textContent = "Item code cannot be changed.";
  setStatus("");
  updateActions();
  dialog.showModal();
}

async function loadBudgetItemData() {
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    dataReady = false;
    updateActions();
    let glError = null;
    let itemError = null;
    try {
      accounts = await loadBudgetGLAccounts();
    } catch (error) {
      glError = error;
      accounts = getBudgetGLAccounts();
    }
    try {
      items = await loadBudgetItems();
      dataReady = true;
    } catch (error) {
      itemError = error;
      items = getBudgetItems();
    }
    renderItems();
    if (selectedItemCode != null && items.some((item) => item.itemCode === selectedItemCode)) {
      selectItem(selectedItemCode);
    } else {
      resetNewItem();
    }
    if (itemError) {
      setPageStatus(`Could not load budget_items: ${itemError.message}`, "error");
    } else if (glError) {
      setPageStatus(`Could not load budget_gl: ${glError.message}`, "error");
    } else {
      setPageStatus(isGoogleSheetsReady()
        ? `${items.length} budget item(s) loaded from Google Sheets.`
        : "Items are stored on this device until Google Sheets is connected.");
    }
  })();
  try {
    await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

categorySelect.innerHTML = `<option value="">Select a category</option>${BUDGET_ITEM_CATEGORIES.map((category) =>
  `<option value="${esc(category)}">${esc(category)}</option>`
).join("")}`;
itemTypeSelect.innerHTML = `<option value="">Select an item type</option>${BUDGET_ITEM_TYPES.map((itemType) =>
  `<option value="${esc(itemType)}">${esc(itemType)}</option>`
).join("")}`;
categoryFilter.insertAdjacentHTML("beforeend", BUDGET_ITEM_CATEGORIES.map((category) =>
  `<option value="${esc(category)}">${esc(category)}</option>`
).join(""));
setGLOptions("", "");

categoryFilter.addEventListener("change", applyItemFilters);
nameFilter.addEventListener("input", applyItemFilters);
itemNameInput.addEventListener("input", updateActions);
itemTypeSelect.addEventListener("change", updateActions);
categorySelect.addEventListener("change", () => {
  setGLOptions(categorySelect.value);
  if (categorySelect.value && !getBudgetItemGLAccounts(categorySelect.value).length) {
    setStatus("No matching GL accounts are available; you can save without one.");
  } else {
    setStatus("");
  }
});

$("budget-items-table").addEventListener("click", (event) => {
  const edit = event.target.closest("button[data-edit-item-code]");
  const remove = event.target.closest("button[data-delete-item-code]");
  if (edit) openEditItem(edit.dataset.editItemCode);
  else if (remove) void removeBudgetItem(remove.dataset.deleteItemCode);
});

$("budget-item-new").addEventListener("click", openNewItem);
$("budget-items-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  page += action === "next" ? 1 : -1;
  renderItems();
});
function closeItemDialog() {
  const returnItemCode = dialogReturnItemCode;
  dialogReturnItemCode = null;
  dialog.close();
  if (returnItemCode == null) resetNewItem();
  else selectItem(returnItemCode);
}
cancelButton.addEventListener("click", closeItemDialog);
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeItemDialog();
});
$("budget-item-back").addEventListener("click", () => {
  TaskTracker.navigate("app.html?route=budget-dashboard");
});

async function removeBudgetItem(itemCode) {
  const item = items.find((current) => current.itemCode === Number(itemCode));
  if (!item || !window.confirm(`Delete budget item "${item.itemName}"? Items used by declarations or transactions cannot be deleted.`)) {
    return;
  }
  try {
    const result = await deleteBudgetItem(item.itemCode);
    items = getBudgetItems();
    if (selectedItemCode === item.itemCode) {
      selectedItemCode = null;
      mode = "new";
    }
    renderItems();
    updateActions();
    if (result.error) {
      setPageStatus(`Deleted on this device, but Google Sheets sync failed: ${result.error.message}`, "error");
    } else if (result.synced) {
      setPageStatus("Budget item deleted from Google Sheets.", "success");
    } else {
      setPageStatus("Budget item deleted on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setPageStatus(error.message, "error");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  saveButton.disabled = true;
  try {
    const result = await saveBudgetItem({
      itemCode: mode === "edit" ? String(selectedItemCode) : "",
      itemName: itemNameInput.value,
      itemCategory: categorySelect.value,
      itemType: itemTypeSelect.value,
      glCode: glSelect.value,
    });
    items = getBudgetItems();
    categoryFilter.value = "";
    nameFilter.value = "";
    const savedIndex = items.findIndex((item) => item.itemCode === result.item.itemCode);
    if (savedIndex >= 0) page = Math.floor(savedIndex / PAGE_SIZE) + 1;
    dialogReturnItemCode = null;
    dialog.close();
    selectItem(result.item.itemCode);
    if (result.error) {
      setPageStatus(`Saved on this device, but Google Sheets sync failed: ${result.error.message}`, "error");
    } else if (result.synced) {
      setPageStatus("Budget item saved to Google Sheets.", "success");
    } else {
      setPageStatus("Budget item saved on this device; it will sync when Google Sheets is connected.");
    }
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    updateActions();
  }
});

document.addEventListener("tracker:budget-items-changed", (event) => {
  items = event.detail.items;
  renderItems();
  if (mode === "view" && selectedItemCode != null) selectItem(selectedItemCode);
});

document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-item") void loadBudgetItemData();
});

(async function initBudgetItemPage() {
  try {
    await TaskTracker.init();
    await loadBudgetItemData();
  } catch (error) {
    setStatus(error.message, "error");
  }
})();
