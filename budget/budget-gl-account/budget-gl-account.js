"use strict";

const {
  $, GL_CATEGORIES, esc, loadBudgetGLAccounts, getBudgetGLAccounts,
  previewBudgetGLAccount, saveBudgetGLAccount, deleteBudgetGLAccount,
  isGoogleSheetsReady, toast,
} = TaskTracker;
let accounts = [];
let selectedAccountId = "";
let editingAccountId = "";
const collapsedAccountIds = new Set();

const tree = $("budget-gl-tree");
const emptyMessage = $("budget-gl-empty");
const form = $("budget-gl-form");
const parentSelect = $("gl-parent-account-id");
const categorySelect = $("gl-category");
const accountIdInput = $("gl-account-id");
const accountNumberInput = $("gl-account-number");
const status = $("budget-gl-status");

function accountLevel(account, accountList = accounts) {
  let level = 0;
  let parentId = account.parentAccountId;
  const visited = new Set([account.accountId]);
  while (parentId != null) {
    if (visited.has(parentId)) throw new Error("The Budget GL hierarchy contains a cycle.");
    visited.add(parentId);
    const parent = accountList.find((item) => item.accountId === parentId);
    if (!parent) throw new Error("A Budget GL parent account could not be found.");
    parentId = parent.parentAccountId;
    level++;
  }
  return level;
}

function formatAccountNumber(value) {
  return Number(value).toLocaleString("en-US");
}

function setStatus(message, kind = "info") {
  status.textContent = message;
  status.classList.toggle("error", kind === "error");
  status.classList.toggle("password-success", kind === "success");
  status.hidden = !message;
}

function renderTreeBranch(parentId, level) {
  const children = accounts
    .filter((account) => account.parentAccountId === parentId)
    .sort((first, second) => first.accountNumber - second.accountNumber || first.accountId - second.accountId);
  return children.map((account) => {
    const id = String(account.accountId);
    const selected = id === selectedAccountId;
    const nested = renderTreeBranch(account.accountId, level + 1);
    const collapsed = collapsedAccountIds.has(account.accountId);
    return `<li role="treeitem" aria-level="${level + 1}">
      <div class="budget-gl-tree-row">
        ${nested
          ? `<button type="button" class="budget-gl-tree-toggle" data-toggle-account-id="${id}"
            aria-label="${collapsed ? "Expand" : "Collapse"} ${esc(account.accountName)}"
            aria-expanded="${!collapsed}">${collapsed ? "▸" : "▾"}</button>`
          : `<span class="budget-gl-tree-toggle-spacer" aria-hidden="true"></span>`}
        <button type="button" class="budget-gl-tree-node${selected ? " selected" : ""}"
          data-account-id="${id}" aria-current="${selected ? "true" : "false"}">
          <span class="budget-gl-tree-name">${esc(formatAccountNumber(account.accountNumber))} — ${esc(account.accountName)}</span>
          <span class="budget-gl-tree-meta">${esc(account.category)}</span>
        </button>
      </div>
      ${nested ? `<ul role="group"${collapsed ? " hidden" : ""}>${nested}</ul>` : ""}
    </li>`;
  }).join("");
}

function renderTree() {
  tree.innerHTML = renderTreeBranch(null, 0);
  emptyMessage.hidden = accounts.length > 0;
  $("budget-gl-add-child").disabled = !accounts.some(
    (account) => String(account.accountId) === selectedAccountId
  );
}

function collapseTree() {
  collapsedAccountIds.clear();
  accounts.forEach((account) => {
    if (account.parentAccountId != null) collapsedAccountIds.add(account.parentAccountId);
  });
}

function refreshDeleteAvailability() {
  const button = $("budget-gl-delete");
  if (button.hidden || !editingAccountId) return;
  button.disabled = accounts.some((item) => item.parentAccountId === Number(editingAccountId));
  button.title = button.disabled
    ? "Delete this account's child accounts before deleting it."
    : "";
}

function descendantIds(accountId) {
  const ids = new Set([accountId]);
  let changed = true;
  while (changed) {
    changed = false;
    accounts.forEach((account) => {
      if (!ids.has(account.accountId) && ids.has(account.parentAccountId)) {
        ids.add(account.accountId);
        changed = true;
      }
    });
  }
  return ids;
}

function renderParentOptions(selectedParentId) {
  const excluded = editingAccountId ? descendantIds(Number(editingAccountId)) : new Set();
  const choices = accounts
    .filter((account) => !excluded.has(account.accountId))
    .sort((first, second) =>
      accountLevel(first) - accountLevel(second) ||
      first.accountNumber - second.accountNumber ||
      first.accountId - second.accountId);
  parentSelect.innerHTML = `<option value="">Top-level account</option>${choices.map((account) =>
    `<option value="${account.accountId}">${esc(formatAccountNumber(account.accountNumber))} — ${esc(account.accountName)}</option>`
  ).join("")}`;
  parentSelect.value = selectedParentId == null ? "" : String(selectedParentId);
}

function refreshAccountIdPreview() {
  try {
    const preview = previewBudgetGLAccount(editingAccountId);
    accountIdInput.value = String(preview.accountId);
    $("budget-gl-save").disabled = false;
  } catch (error) {
    accountIdInput.value = "";
    $("budget-gl-save").disabled = true;
    setStatus(error.message, "error");
  }
}

function startNewAccount(parentAccountId = null) {
  editingAccountId = "";
  selectedAccountId = parentAccountId == null ? "" : String(parentAccountId);
  form.reset();
  $("budget-gl-form-title").textContent = parentAccountId == null ? "New GL account" : "New child account";
  $("budget-gl-form-help").textContent = "Account IDs are assigned automatically. Enter the account number.";
  $("budget-gl-cancel").hidden = true;
  $("budget-gl-delete").hidden = true;
  categorySelect.innerHTML = `<option value="">Select a category</option>${GL_CATEGORIES.map((category) =>
    `<option value="${esc(category)}">${esc(category)}</option>`
  ).join("")}`;
  renderParentOptions(parentAccountId);
  refreshAccountIdPreview();
  setStatus("");
  renderTree();
  $("gl-account-name").focus();
}

function editAccount(accountId) {
  const account = accounts.find((item) => item.accountId === Number(accountId));
  if (!account) return;
  editingAccountId = String(account.accountId);
  selectedAccountId = editingAccountId;
  form.reset();
  $("budget-gl-form-title").textContent = "Edit GL account";
  $("budget-gl-form-help").textContent = "Account ID is fixed. Enter the account number. Accounts with children cannot be deleted.";
  $("budget-gl-cancel").hidden = false;
  const deleteButton = $("budget-gl-delete");
  deleteButton.hidden = false;
  refreshDeleteAvailability();
  $("gl-account-name").value = account.accountName;
  accountNumberInput.value = String(account.accountNumber);
  categorySelect.innerHTML = GL_CATEGORIES.map((category) =>
    `<option value="${esc(category)}">${esc(category)}</option>`
  ).join("");
  categorySelect.value = account.category;
  renderParentOptions(account.parentAccountId);
  refreshAccountIdPreview();
  setStatus("");
  renderTree();
}

tree.addEventListener("click", (event) => {
  const toggle = event.target.closest("button[data-toggle-account-id]");
  if (toggle) {
    const accountId = Number(toggle.dataset.toggleAccountId);
    if (collapsedAccountIds.has(accountId)) collapsedAccountIds.delete(accountId);
    else collapsedAccountIds.add(accountId);
    renderTree();
    return;
  }
  const button = event.target.closest("button[data-account-id]");
  if (button) editAccount(button.dataset.accountId);
});

$("budget-gl-new-root").addEventListener("click", () => startNewAccount());
$("budget-gl-add-child").addEventListener("click", () => {
  if (selectedAccountId) startNewAccount(Number(selectedAccountId));
});
$("budget-gl-cancel").addEventListener("click", () => startNewAccount());
parentSelect.addEventListener("change", refreshAccountIdPreview);

$("budget-gl-delete").addEventListener("click", async () => {
  const account = accounts.find((item) => item.accountId === Number(editingAccountId));
  if (!account || $("budget-gl-delete").disabled) return;
  if (!window.confirm(`Delete "${account.accountName}"? This cannot be undone.`)) return;

  const button = $("budget-gl-delete");
  button.disabled = true;
  $("budget-gl-save").disabled = true;
  setStatus("");
  try {
    const result = await deleteBudgetGLAccount(account.accountId);
    accounts = getBudgetGLAccounts();
    startNewAccount();
    if (result.synced) {
      setStatus("Account deleted from the Google Sheet budget_gl tab.", "success");
      toast("Budget GL account deleted.");
    } else if (result.error) {
      setStatus(`Account deleted locally, but Google Sheets sync failed: ${result.error.message}`, "error");
      toast("Budget GL account deleted locally; Google Sheets sync failed.");
    } else {
      setStatus("Account deleted on this device. Connect Google Sheets in Settings to sync the deletion.");
      toast("Budget GL account deleted locally.");
    }
  } catch (error) {
    setStatus(error.message, "error");
    toast(error.message);
  } finally {
    refreshDeleteAvailability();
    refreshAccountIdPreview();
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  $("budget-gl-save").disabled = true;
  setStatus("");
  try {
    const result = await saveBudgetGLAccount({
      accountId: editingAccountId,
      accountNumber: accountNumberInput.value,
      accountName: $("gl-account-name").value,
      parentAccountId: parentSelect.value,
      category: categorySelect.value,
    });
    accounts = getBudgetGLAccounts();
    editAccount(result.account.accountId);
    if (result.synced) {
      setStatus("Account saved to the Google Sheet budget_gl tab.", "success");
      toast("Budget GL account saved.");
    } else if (result.error) {
      setStatus(`Account saved locally, but Google Sheets sync failed: ${result.error.message}`, "error");
      toast("Budget GL account saved locally; Google Sheets sync failed.");
    } else {
      setStatus("Account saved on this device. Connect Google Sheets in Settings to sync budget_gl.");
      toast("Budget GL account saved locally.");
    }
  } catch (error) {
    setStatus(error.message, "error");
    toast(error.message);
  } finally {
    refreshAccountIdPreview();
  }
});

document.addEventListener("tracker:budget-gl-changed", (event) => {
  accounts = event.detail.accounts;
  renderTree();
  refreshDeleteAvailability();
  refreshAccountIdPreview();
});

async function loadAndRenderBudgetGLAccounts() {
  try {
    accounts = await loadBudgetGLAccounts();
    collapseTree();
    renderTree();
    refreshAccountIdPreview();
    setStatus(isGoogleSheetsReady()
      ? "Budget GL is connected to Google Sheets."
      : "Connect Google Sheets in Settings to sync the budget_gl tab.");
  } catch (error) {
    accounts = getBudgetGLAccounts();
    collapseTree();
    renderTree();
    refreshAccountIdPreview();
    setStatus(`Could not load Budget GL from Google Sheets: ${error.message}`, "error");
  }
}

document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "budget-gl") void loadAndRenderBudgetGLAccounts();
});

(async function initBudgetGLPage() {
  $("budget-gl-add-child").disabled = true;
  categorySelect.innerHTML = `<option value="">Select a category</option>${GL_CATEGORIES.map((category) =>
    `<option value="${esc(category)}">${esc(category)}</option>`
  ).join("")}`;
  try {
    await TaskTracker.init();
    await loadAndRenderBudgetGLAccounts();
  } catch (error) {
    setStatus(`Could not initialize Budget GL: ${error.message}`, "error");
  }
})();
