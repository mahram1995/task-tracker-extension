"use strict";

const { $, today, pretty, esc, toast } = TaskTracker;
const PAGE_SIZE = 15;
const amountFields = [
  ["breakfast", "expense-breakfast"],
  ["lunch", "expense-lunch"],
  ["conveyance", "expense-conveyance"],
  ["dinner", "expense-dinner"],
  ["nightAllowance", "expense-night-allowance"],
];
let entries = [];
let page = 1;
let editingEntryId = null;
let pendingImport = null;
const dialog = $("expense-dialog");

const importAliases = {
  date: ["date", "expensedate"],
  breakfast: ["breakfast"],
  lunch: ["lunch"],
  conveyance: ["conveyance", "convence", "convenience", "transport"],
  dinner: ["dinner"],
  nightAllowance: ["nightallowance", "nightallow", "nitghallowance"],
  details: ["details", "description"],
  isBilled: ["isbilled", "billed", "submitted"],
  paymentStatus: ["paymentstatus"],
  isReplacementLeave: ["isreplacementleave", "replacementleave"],
  client: ["client"],
  remark: ["remark", "remarks"],
  outTime: ["outtime", "timeout"],
};

const decodeXml = (value) => new DOMParser().parseFromString(value, "application/xml");
const xmlItems = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
const columnIndex = (reference) => {
  const letters = reference.match(/[A-Z]+/i)?.[0].toUpperCase() || "";
  return [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
};

function resolveWorkbookPath(target) {
  const segments = (target.startsWith("/") ? target.slice(1) : `xl/${target}`).split("/");
  const resolved = [];
  segments.forEach((segment) => {
    if (segment === "..") resolved.pop();
    else if (segment && segment !== ".") resolved.push(segment);
  });
  return resolved.join("/");
}

function worksheetRows(xml, sharedStrings) {
  const document = decodeXml(xml);
  return xmlItems(document, "row").map((rowNode, fallbackIndex) => {
    const rowValues = [];
    for (const cell of xmlItems(rowNode, "c")) {
      const index = columnIndex(cell.getAttribute("r"));
      const type = cell.getAttribute("t");
      const valueNode = xmlItems(cell, "v")[0];
      let value = valueNode ? valueNode.textContent : "";
      if (type === "s" && value !== "") value = sharedStrings[Number(value)] || "";
      else if (type === "inlineStr") {
        value = xmlItems(cell, "t").map((text) => text.textContent).join("");
      } else if (type === "b") value = value === "1" ? "TRUE" : "FALSE";
      rowValues[index] = value;
    }
    return { rowNumber: Number(rowNode.getAttribute("r")) || fallbackIndex + 1, values: rowValues };
  });
}

function excelDate(value, date1904) {
  if (value === "" || value == null) return "";
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const serial = Number(value);
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const date = new Date(epoch + Math.floor(serial) * 86400000);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }
  const text = String(value).trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

function excelTime(value) {
  if (value === "" || value == null) return "";
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const fraction = ((Number(value) % 1) + 1) % 1;
    const minutes = Math.round(fraction * 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const text = String(value).trim();
  const match = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return text;
  let hours = Number(match[1]);
  if (match[3]) hours = (hours % 12) + (match[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

function excelAmount(value) {
  if (value === "" || value == null) return "";
  if (typeof value === "number") return value;
  const text = String(value).trim().replace(/,/g, "").replace(/[^\d.-]/g, "");
  const amount = Number(text);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function excelBoolean(value) {
  return ["true", "yes", "y", "1", "x", "checked", "billed"].includes(String(value).trim().toLowerCase());
}

function normalizePaymentStatus(value) {
  const status = String(value || "").trim();
  return ["paid", "received"].includes(status.toLowerCase()) ? "Received" : status;
}

function excelPaymentStatus(value) {
  const status = String(value || "").trim();
  const normalized = status.toLowerCase();
  if (!status || /pending|unpaid|not.?submitted|awaiting/.test(normalized)) return "Pending";
  if (/reject/.test(normalized)) return "Rejected";
  if (/paid|received/.test(normalized)) return "Received";
  return status;
}

async function fileFingerprint(file) {
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const fingerprint = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { bytes: new Uint8Array(bytes), fingerprint };
}

async function parseExpenseWorkbook(file) {
  const { bytes, fingerprint } = await fileFingerprint(file);
  const archive = fflate.unzipSync(bytes);
  const text = (path) => {
    if (!archive[path]) throw new Error(`The workbook is missing ${path}.`);
    return new TextDecoder("utf-8").decode(archive[path]);
  };
  const workbook = decodeXml(text("xl/workbook.xml"));
  const sheetNode = xmlItems(workbook, "sheet")[0];
  if (!sheetNode) throw new Error("The workbook does not contain a worksheet.");
  const relationshipId = sheetNode.getAttribute("r:id") || sheetNode.getAttributeNS(
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const relationships = decodeXml(text("xl/_rels/workbook.xml.rels"));
  const relationship = xmlItems(relationships, "Relationship")
    .find((item) => item.getAttribute("Id") === relationshipId);
  if (!relationship) throw new Error("The workbook's first worksheet could not be located.");
  const sheetPath = resolveWorkbookPath(relationship.getAttribute("Target"));
  const sharedStrings = archive["xl/sharedStrings.xml"]
    ? xmlItems(decodeXml(text("xl/sharedStrings.xml")), "si")
      .map((item) => xmlItems(item, "t").map((node) => node.textContent).join(""))
    : [];
  const rows = worksheetRows(text(sheetPath), sharedStrings);
  const headerRowIndex = rows.findIndex((row) => row.values.some((value) => String(value || "").trim()));
  if (headerRowIndex < 0) throw new Error("The first worksheet is empty.");
  const headers = rows[headerRowIndex].values.map((value) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, ""));
  const columns = {};
  Object.entries(importAliases).forEach(([field, aliases]) => {
    columns[field] = headers.findIndex((header) => aliases.includes(header));
  });
  if (columns.date < 0 || columns.client < 0) {
    throw new Error("The workbook must include Date and Client columns.");
  }
  const date1904 = xmlItems(workbook, "workbookPr")[0]?.getAttribute("date1904") === "1";
  const amountColumns = ["breakfast", "lunch", "conveyance", "dinner", "nightAllowance"];
  const records = [];
  const missingClientRecords = [];
  const errors = [];
  rows.slice(headerRowIndex + 1).forEach((row) => {
    if (!row.values.some((value) => String(value || "").trim())) return;
    const get = (field) => columns[field] < 0 ? "" : row.values[columns[field]] ?? "";
    const date = excelDate(get("date"), date1904);
    const client = String(get("client")).trim();
    const entry = {
      entryId: `import-${fingerprint}-${row.rowNumber}`,
      date,
      client,
      details: String(get("details")).trim(),
      isBilled: excelBoolean(get("isBilled")),
      paymentStatus: excelPaymentStatus(get("paymentStatus")),
      isReplacementLeave: excelBoolean(get("isReplacementLeave")),
      remark: String(get("remark")).trim(),
      outTime: excelTime(get("outTime")),
    };
    let invalid = "";
    if (!date) invalid = "invalid or missing date";
    for (const field of amountColumns) {
      const amount = excelAmount(get(field));
      if (amount === null) invalid = `invalid ${field} amount`;
      else entry[field] = amount;
    }
    if (invalid) errors.push(`Row ${row.rowNumber}: ${invalid}`);
    else if (!client) missingClientRecords.push(entry);
    else records.push(entry);
  });
  return {
    sheetName: sheetNode.getAttribute("name") || "first worksheet",
    totalRows: records.length + missingClientRecords.length + errors.length,
    records,
    missingClientRecords,
    errors,
  };
}

function refreshClients(selectedClient) {
  const taskClients = TaskTracker.getTasks().map((task) => task.client);
  const expenseClients = entries.map((entry) => entry.client);
  const clients = [...new Set([...taskClients, ...expenseClients].filter(Boolean))]
    .sort((first, second) => first.localeCompare(second));
  $("expense-client").innerHTML = `<option value="">Select a client</option>` +
    clients.map((client) => `<option value="${esc(client)}">${esc(client)}</option>`).join("") +
    `<option value="__add_client__">Add new client…</option>`;
  if (selectedClient && clients.includes(selectedClient)) $("expense-client").value = selectedClient;
}

function refreshExpenseFilters() {
  const paymentFilter = $("payment-status-filter");
  const clientFilter = $("expense-client-filter");
  const selectedStatus = paymentFilter.value;
  const selectedClient = clientFilter.value;
  const statuses = [...new Set(entries.map((entry) => normalizePaymentStatus(entry.paymentStatus)).filter(Boolean))]
    .sort((first, second) => first.localeCompare(second));
  const clients = [...new Set(entries.map((entry) => String(entry.client || "").trim()).filter(Boolean))]
    .sort((first, second) => first.localeCompare(second));
  paymentFilter.innerHTML = `<option value="">All payment statuses</option>` +
    statuses.map((status) => `<option value="${esc(status)}">${esc(status)}</option>`).join("");
  clientFilter.innerHTML = `<option value="">All clients</option>` +
    clients.map((client) => `<option value="${esc(client)}">${esc(client)}</option>`).join("");
  if (statuses.includes(selectedStatus)) paymentFilter.value = selectedStatus;
  if (clients.includes(selectedClient)) clientFilter.value = selectedClient;
}

function renderExpenseSummary() {
  const totals = {
    lunch: 0, dinner: 0, conveyance: 0, nightAllowance: 0,
    expenses: 0, billed: 0, received: 0, unbilled: 0, replacementLeaveCount: 0,
  };
  entries.forEach((entry) => {
    const entryTotal = amountFields.reduce((total, [field]) => {
      const amount = Number(entry[field]);
      return total + (Number.isFinite(amount) ? amount : 0);
    }, 0);
    totals.expenses += entryTotal;
    if (entry.isBilled) totals.billed += entryTotal;
    else totals.unbilled += entryTotal;
    if (["paid", "received"].includes(String(entry.paymentStatus || "").trim().toLowerCase())) {
      totals.received += entryTotal;
    }
    if (entry.isReplacementLeave) totals.replacementLeaveCount += 1;
    ["lunch", "dinner", "conveyance", "nightAllowance"].forEach((field) => {
      const amount = Number(entry[field]);
      if (Number.isFinite(amount)) totals[field] += amount;
    });
  });
  const format = (amount) => amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  $("summary-lunch").textContent = format(totals.lunch);
  $("summary-dinner").textContent = format(totals.dinner);
  $("summary-conveyance").textContent = format(totals.conveyance);
  $("summary-night-allowance").textContent = format(totals.nightAllowance);
  $("summary-total").textContent = format(totals.expenses);
  $("summary-billed").textContent = format(totals.billed);
  $("summary-received").textContent = format(totals.received);
  $("summary-unbilled").textContent = format(totals.unbilled);
  $("summary-replacement-leave-count").textContent = String(totals.replacementLeaveCount + 'Days');
}

function renderEntries() {
  refreshClients($("expense-client").value);
  refreshExpenseFilters();
  const query = $("expense-search").value.trim().toLowerCase();
  const billedFilter = $("billed-filter").value;
  const paymentStatusFilter = $("payment-status-filter").value;
  const replacementLeaveFilter = $("expense-replacement-filter").value;
  const clientFilter = $("expense-client-filter").value;
  const matches = entries
    .filter((entry) => (billedFilter === "" || String(entry.isBilled) === billedFilter) &&
      (!paymentStatusFilter || normalizePaymentStatus(entry.paymentStatus) === paymentStatusFilter) &&
      (!replacementLeaveFilter || String(Boolean(entry.isReplacementLeave)) === replacementLeaveFilter) &&
      (!clientFilter || String(entry.client || "").trim() === clientFilter) &&
      (!query || [entry.client, entry.details, entry.remark, normalizePaymentStatus(entry.paymentStatus)]
        .some((value) => String(value || "").toLowerCase().includes(query))))
    .sort((first, second) =>
      excelDate(second.date, false).localeCompare(excelDate(first.date, false)));
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  page = Math.min(page, pageCount);
  const pageEntries = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  $("expenses-table").querySelector("tbody").innerHTML = pageEntries.map((entry) => `
    <tr>
      <td>${pretty(entry.date)}</td>
      <td class="amount">${esc(entry.breakfast) || "—"}</td>
      <td class="amount">${esc(entry.lunch) || "—"}</td>
      <td class="amount">${esc(entry.conveyance) || "—"}</td>
      <td class="amount">${esc(entry.dinner) || "—"}</td>
      <td class="amount">${esc(entry.nightAllowance) || "—"}</td>
      <td class="details">${esc(entry.details) || "—"}</td>
      <td class="bill-flag">${entry.isBilled ? "Yes" : "No"}</td>
      <td>${esc(normalizePaymentStatus(entry.paymentStatus))}</td>
      <td class="client" title="${esc(entry.client)}">${esc(entry.client)}</td>
      <td class="actions-cell">
        <button type="button" class="ghost icon-button" data-action="edit" data-id="${esc(entry.entryId)}" aria-label="Edit expense" title="Edit expense">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
        </button>
        <button type="button" class="ghost danger icon-button" data-action="delete" data-id="${esc(entry.entryId)}" aria-label="Delete expense" title="Delete expense">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg>
        </button>
      </td>
    </tr>`).join("");
  $("expenses-empty").hidden = matches.length > 0;
  $("expenses-empty").textContent = entries.length
    ? "No expenses match your filters."
    : "No expenses recorded yet. Select Add expense to start.";
  renderExpenseSummary();
  TaskTracker.updatePagination("expenses-pagination", page, matches.length, PAGE_SIZE);
}

function showClientInput(show) {
  $("expense-client-new").hidden = !show;
  $("expense-client-new").required = show;
  if (show) $("expense-client-new").focus();
  else $("expense-client-new").value = "";
}

function openEntry(entry) {
  editingEntryId = entry ? entry.entryId : null;
  $("expense-dialog-title").textContent = entry ? "Edit expense" : "Add expense";
  $("expense-date").value = entry ? entry.date : today();
  amountFields.forEach(([field, id]) => { $(id).value = entry ? entry[field] : ""; });
  $("expense-out-time").value = entry ? entry.outTime : "";
  $("expense-details").value = entry ? entry.details : "";
  $("expense-is-billed").checked = Boolean(entry && entry.isBilled);
  const paymentStatus = $("expense-payment-status");
  const selectedPaymentStatus = entry ? normalizePaymentStatus(entry.paymentStatus) : "Pending";
  if (entry && !Array.from(paymentStatus.options).some((option) => option.value === selectedPaymentStatus)) {
    const option = document.createElement("option");
    option.value = selectedPaymentStatus;
    option.textContent = selectedPaymentStatus;
    paymentStatus.appendChild(option);
  }
  paymentStatus.value = selectedPaymentStatus;
  $("expense-replacement-leave").checked = Boolean(entry && entry.isReplacementLeave);
  $("expense-remark").value = entry ? entry.remark : "";
  $("expense-client-new").value = "";
  $("expense-form-error").hidden = true;
  refreshClients(entry && entry.client);
  showClientInput(false);
  dialog.showModal();
}

$("add-expense").addEventListener("click", () => openEntry(null));
$("import-expenses").addEventListener("click", () => $("expense-file").click());
$("expense-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const parsed = await parseExpenseWorkbook(file);
    const existingIds = new Set(TaskTracker.getExpenseEntries().map((entry) => entry.entryId));
    const alreadyImported = [...parsed.records, ...parsed.missingClientRecords]
      .filter((entry) => existingIds.has(entry.entryId)).length;
    pendingImport = parsed;
    $("import-summary").textContent =
      `${file.name} · worksheet "${parsed.sheetName}" · ${parsed.totalRows} data row(s), ` +
      `${parsed.records.length} ready, ${parsed.missingClientRecords.length} need a client, ` +
      `${parsed.errors.length} invalid, ${alreadyImported} already imported.`;
    const clientLabel = $("import-client-label");
    clientLabel.hidden = parsed.missingClientRecords.length === 0;
    $("import-default-client").value = "";
    $("import-client-options").innerHTML = [...new Set([
      ...TaskTracker.getTasks().map((task) => task.client),
      ...entries.map((entry) => entry.client),
    ].filter(Boolean))].sort().map((client) => `<option value="${esc(client)}">`).join("");
    const errors = parsed.errors.slice(0, 12);
    $("import-errors").innerHTML = errors.map((error) => `<li>${esc(error)}</li>`).join("") +
      (parsed.errors.length > errors.length ? `<li>And ${parsed.errors.length - errors.length} more invalid row(s).</li>` : "");
    $("confirm-import").disabled = parsed.records.length === 0 &&
      (parsed.missingClientRecords.length === 0 || !$("import-default-client").value.trim());
    $("import-dialog").showModal();
  } catch (error) {
    console.error("Could not read expense workbook:", error);
    toast(`Could not read this Excel workbook: ${error.message}`);
  }
});
$("import-default-client").addEventListener("input", () => {
  if (!pendingImport) return;
  $("confirm-import").disabled = pendingImport.records.length === 0 &&
    (pendingImport.missingClientRecords.length === 0 || !$("import-default-client").value.trim());
});
$("cancel-import").addEventListener("click", () => {
  pendingImport = null;
  $("import-dialog").close();
});
$("confirm-import").addEventListener("click", async () => {
  if (!pendingImport) return;
  const defaultClient = $("import-default-client").value.trim();
  const records = [
    ...pendingImport.records,
    ...(defaultClient
      ? pendingImport.missingClientRecords.map((entry) => ({ ...entry, client: defaultClient }))
      : []),
  ];
  if (!records.length) return;
  const button = $("confirm-import");
  button.disabled = true;
  try {
    const invalidCount = pendingImport.errors.length;
    const result = await TaskTracker.importExpenseEntries(records);
    entries = TaskTracker.getExpenseEntries();
    $("import-dialog").close();
    pendingImport = null;
    renderEntries();
    const message = result.error
      ? `Imported ${result.added} locally; skipped ${result.skipped} already imported and ${invalidCount} invalid. Google Sheets sync failed: ${result.error.message}`
      : result.synced
        ? `Imported ${result.added} expense(s); skipped ${result.skipped} already imported and ${invalidCount} invalid.`
        : `Imported ${result.added} on this device; skipped ${result.skipped} already imported and ${invalidCount} invalid. They will sync when Google Sheets is connected.`;
    toast(message);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
$("expense-cancel").addEventListener("click", () => dialog.close());
$("expense-client").addEventListener("change", () => {
  showClientInput($("expense-client").value === "__add_client__");
});
$("expense-search").addEventListener("input", () => { page = 1; renderEntries(); });
$("billed-filter").addEventListener("change", () => { page = 1; renderEntries(); });
["payment-status-filter", "expense-replacement-filter", "expense-client-filter"].forEach((id) => {
  $(id).addEventListener("change", () => { page = 1; renderEntries(); });
});
$("expenses-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  page += action === "next" ? 1 : -1;
  renderEntries();
});

$("expenses-table").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const entry = entries.find((item) => item.entryId === button.dataset.id);
  if (!entry) return;
  if (button.dataset.action === "edit") openEntry(entry);
  if (button.dataset.action === "delete" && confirm(`Delete the expense for ${pretty(entry.date)}?`)) {
    button.disabled = true;
    try {
      const result = await TaskTracker.deleteExpenseEntry(entry.entryId);
      entries = TaskTracker.getExpenseEntries();
      renderEntries();
      toast(result.error
        ? `Deleted locally, but Google Sheets sync failed: ${result.error.message}`
        : result.synced ? "Expense deleted." : "Expense deleted on this device; it will sync when Google Sheets is connected.");
    } catch (error) {
      button.disabled = false;
      toast(error.message);
    }
  }
});

$("expense-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!$("expense-form").reportValidity()) return;
  const client = $("expense-client").value === "__add_client__"
    ? $("expense-client-new").value.trim()
    : $("expense-client").value;
  if (!client) {
    $("expense-form-error").textContent = "Choose or enter a client.";
    $("expense-form-error").hidden = false;
    return;
  }
  const input = {
    entryId: editingEntryId,
    date: $("expense-date").value,
    client,
    details: $("expense-details").value,
    isBilled: $("expense-is-billed").checked,
    paymentStatus: $("expense-payment-status").value,
    isReplacementLeave: $("expense-replacement-leave").checked,
    remark: $("expense-remark").value,
    outTime: $("expense-out-time").value,
  };
  amountFields.forEach(([field, id]) => { input[field] = $(id).value; });
  const submitButton = $("expense-form").querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await TaskTracker.saveExpenseEntry(input);
    entries = TaskTracker.getExpenseEntries();
    dialog.close();
    renderEntries();
    toast(result.error
      ? `Saved locally, but Google Sheets sync failed: ${result.error.message}`
      : result.synced ? "Expense saved to Google Sheets." : "Expense saved on this device; it will sync when Google Sheets is connected.");
  } catch (error) {
    $("expense-form-error").textContent = error.message;
    $("expense-form-error").hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});

async function loadAndRenderExpenses() {
  try {
    await TaskTracker.loadExpenseEntries();
  } catch (error) {
    console.error("Could not sync expense entries:", error);
    toast(`Showing saved expenses; Google Sheets sync failed: ${error.message}`);
  }
  entries = TaskTracker.getExpenseEntries();
  renderEntries();
}

document.addEventListener("tracker:route-change", (event) => {
  if (event.detail === "expenses") void loadAndRenderExpenses();
});

(async function initExpensePage() {
  await TaskTracker.init();
  await loadAndRenderExpenses();
})();
