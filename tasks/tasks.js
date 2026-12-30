"use strict";

const { STATUSES, $, today, pretty, esc, isOverdue, badge, toast, download } = TaskTracker;
const ADD_CLIENT_VALUE = "__add_new_client__";
const PAGE_SIZE = 15;
let tasks = [];
let editingId = null;
let taskPage = 1;
let taskNotesReady = false;
let refreshing = false;
const dlg = $("dlg");

function fillStatusSelects() {
  $("f-status").innerHTML = `<option value="">All statuses</option>` + STATUSES.map((status) => `<option>${status}</option>`).join("");
  $("t-status").innerHTML = STATUSES.map((status) => `<option>${status}</option>`).join("");
  refreshClientLists();
}

function refreshClientLists() {
  const clients = [...new Set(tasks.map((task) => task.client).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filterClient = $("f-client").value;
  const taskClient = $("t-client").value;
  $("f-client").innerHTML = `<option value="">All clients</option>` +
    clients.map((client) => `<option value="${esc(client)}">${esc(client)}</option>`).join("");
  $("t-client").innerHTML = `<option value="">No client</option>` +
    clients.map((client) => `<option value="${esc(client)}">${esc(client)}</option>`).join("") +
    `<option value="${ADD_CLIENT_VALUE}">Add new client…</option>`;
  if (clients.includes(filterClient)) $("f-client").value = filterClient;
  if (clients.includes(taskClient) || taskClient === ADD_CLIENT_VALUE) $("t-client").value = taskClient;
}

const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0);

function renderTasks() {
  refreshClientLists();
  const query = $("f-search").value.trim().toLowerCase();
  const status = $("f-status").value;
  const client = $("f-client").value;
  const matchesQuery = (value) => String(value ?? "").toLowerCase().includes(query);
  const rows = tasks
    .filter((task) => (!status || task.taskStatus === status) && (!client || task.client === client) &&
      (!query || matchesQuery(task.taskName) || matchesQuery(task.client) ||
        matchesQuery(task.internalMits) || matchesQuery(task.externalMits)))
    .sort(byNewest);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  taskPage = Math.min(taskPage, pageCount);
  const pageRows = rows.slice((taskPage - 1) * PAGE_SIZE, taskPage * PAGE_SIZE);

  $("tasks-table").querySelector("tbody").innerHTML = pageRows.map((task) => {
    const noteExists = TaskTracker.hasTaskNotes(task.id);
    const cannotDelete = !taskNotesReady || noteExists;
    const deleteTitle = noteExists
      ? "Delete the task's notes before deleting this task."
      : "Task notes could not be verified.";
    return `
    <tr>
      <td>${pretty(task.date)}</td>
      <td class="name">${esc(task.taskName)}${isOverdue(task) ? '<span class="overdue">Overdue</span>' : ""}</td>
      <td>${esc(task.client) || '<span class="muted">—</span>'}</td>
      <td class="muted">${pretty(task.startDate)}</td>
      <td class="muted">${pretty(task.endDate)}</td>
      <td>${badge(task.taskStatus)}</td>
      <td class="muted">${pretty(task.taskCompletedDate)}</td>
      <td class="mits-cell">${esc(task.internalMits)}</td>
      <td class="mits-cell">${esc(task.externalMits)}</td>
      <td class="act">
        <details class="task-row-menu">
          <summary aria-label="Task actions" title="Task actions"><span aria-hidden="true">⋮</span></summary>
          <div class="task-row-menu-items">
            <button type="button" class="ghost" data-act="details" data-id="${task.id}">Details</button>
            <button type="button" class="ghost" data-act="edit" data-id="${task.id}">Edit</button>
            <button type="button" class="ghost danger" data-act="del" data-id="${task.id}" ${cannotDelete ? `disabled title="${deleteTitle}"` : ""}>Delete</button>
          </div>
        </details>
      </td>
    </tr>`;
  }).join("");

  const empty = $("tasks-empty");
  empty.hidden = rows.length > 0;
  empty.textContent = tasks.length ? "No tasks match your filters." : "No tasks yet. Select Add task to log your first one.";
  TaskTracker.updatePagination("tasks-pagination", taskPage, rows.length, PAGE_SIZE);
}

function openDialog(task) {
  editingId = task ? task.id : null;
  $("dlg-title").textContent = task ? "Edit task" : "Add task";
  $("t-date").value = task ? task.date : today();
  $("t-name").value = task ? task.taskName : "";
  $("t-client").value = task ? task.client : "";
  $("t-client-new").value = "";
  $("t-client-new").hidden = true;
  $("t-client-new").required = false;
  $("t-start").value = task ? task.startDate : "";
  $("t-end").value = task ? task.endDate : "";
  $("t-status").value = task ? task.taskStatus : "Not Started";
  $("t-completed-date").value = task ? task.taskCompletedDate || "" : "";
  $("t-internal-mits").value = task ? task.internalMits ?? "" : "";
  $("t-external-mits").value = task ? task.externalMits ?? "" : "";
  $("completed-date-label").hidden = $("t-status").value !== "Completed";
  $("form-error").hidden = true;
  dlg.showModal();
  $("t-name").focus();
}

["f-search", "f-status", "f-client"].forEach((id) => $(id).addEventListener("input", () => {
  taskPage = 1;
  renderTasks();
}));
$("tasks-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  taskPage += action === "next" ? 1 : -1;
  renderTasks();
});
$("btn-add").addEventListener("click", () => openDialog(null));
$("btn-back").addEventListener("click", () => {
  if (typeof TaskTracker.navigate === "function") TaskTracker.navigate("app.html?route=dashboard");
  else window.location.href = "../app.html?route=dashboard";
});
$("btn-refresh").addEventListener("click", async () => {
  if (refreshing) return;
  refreshing = true;
  $("btn-refresh").disabled = true;
  $("btn-refresh").textContent = "Refreshing...";
  try {
    await TaskTracker.refreshTasks();
    tasks = TaskTracker.getTasks();
    let noteError = null;
    try {
      await TaskTracker.loadTaskNotes();
      taskNotesReady = true;
    } catch (error) {
      console.error("Could not refresh task notes:", error);
      noteError = error;
    }
    taskPage = 1;
    renderTasks();
    toast(noteError
      ? `Tasks refreshed, but task notes could not be verified: ${noteError.message}`
      : `Refreshed ${tasks.length} task(s) from Google Sheets.`);
  } catch (error) {
    console.error("Could not refresh tasks:", error);
    toast(error.message);
  } finally {
    refreshing = false;
    $("btn-refresh").disabled = false;
    $("btn-refresh").textContent = "Refresh";
  }
});
$("dlg-cancel").addEventListener("click", () => dlg.close());
$("t-client").addEventListener("change", () => {
  const addNew = $("t-client").value === ADD_CLIENT_VALUE;
  $("t-client-new").hidden = !addNew;
  $("t-client-new").required = addNew;
  if (addNew) $("t-client-new").focus();
  else $("t-client-new").value = "";
});
$("t-status").addEventListener("change", () => {
  const completed = $("t-status").value === "Completed";
  $("completed-date-label").hidden = !completed;
  $("t-completed-date").value = completed ? ($("t-completed-date").value || today()) : "";
});

$("tasks-table").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const menu = button.closest(".task-row-menu");
  if (menu) menu.open = false;
  const task = tasks.find((item) => String(item.id) === button.dataset.id);
  if (!task) return;
  if (button.dataset.act === "details") {
    const detailUrl = `tasks/details.html?id=${encodeURIComponent(task.id)}`;
    if (typeof TaskTracker.navigate === "function") TaskTracker.navigate(detailUrl);
    else window.location.href = `details.html?id=${encodeURIComponent(task.id)}`;
    return;
  }
  if (button.dataset.act === "edit") openDialog(task);
  if (button.dataset.act === "del" && confirm(`Delete "${task.taskName}"?`)) {
    try {
      const synced = await TaskTracker.saveTasks(tasks.filter((item) => item.id !== task.id));
      toast(synced ? "Task deleted" : "Deleted locally; Google Sheets sync failed.");
    } catch (error) {
      toast(error.message);
    }
  }
});
document.addEventListener("click", (event) => {
  const currentMenu = event.target.closest(".task-row-menu");
  document.querySelectorAll(".task-row-menu[open]").forEach((menu) => {
    if (menu !== currentMenu) menu.open = false;
  });
});

$("task-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = {
    date: $("t-date").value,
    taskName: $("t-name").value.trim(),
    client: $("t-client").value === ADD_CLIENT_VALUE ? $("t-client-new").value.trim() : $("t-client").value,
    startDate: $("t-start").value,
    endDate: $("t-end").value,
    taskStatus: $("t-status").value,
    taskCompletedDate: $("t-completed-date").value,
    internalMits: $("t-internal-mits").value.trim(),
    externalMits: $("t-external-mits").value.trim(),
  };
  let error = "";
  if (!data.date) error = "Choose a date.";
  else if (!data.taskName) error = "Enter a task name.";
  else if (data.startDate && data.endDate && data.endDate < data.startDate) error = "End date can't be before the start date.";
  if (error) { $("form-error").textContent = error; $("form-error").hidden = false; return; }

  const wasEditing = Boolean(editingId);
  let nextTasks;
  if (editingId) {
    nextTasks = tasks.map((task) => task.id === editingId ? { ...task, ...data } : task);
  } else {
    nextTasks = [...tasks, { id: TaskTracker.nextTaskId(), createdAt: Date.now(), ...data }];
  }
  const synced = await TaskTracker.saveTasks(nextTasks);
  dlg.close();
  toast(synced ? (wasEditing ? "Task updated" : "Task added") : "Saved locally; Google Sheets sync failed.");
});

$("btn-backup").addEventListener("click", () => {
  download(`task-backup-${today()}.json`, JSON.stringify(tasks, null, 2), "application/json");
});

$("file-restore").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  let list;
  try {
    list = JSON.parse(await file.text());
    if (!Array.isArray(list)) throw new Error();
  } catch {
    toast("That file isn't a valid backup");
    return;
  }
  const clean = list.filter((task) => task && task.taskName && task.date).map((task) => {
    const taskStatus = STATUSES.includes(task.taskStatus) ? task.taskStatus : "Not Started";
    return {
      id: task.id || crypto.randomUUID(), createdAt: task.createdAt || Date.now(),
      date: task.date, taskName: String(task.taskName), client: task.client || "",
      startDate: task.startDate || "", endDate: task.endDate || "",
      taskStatus,
      taskCompletedDate: taskStatus === "Completed" ? task.taskCompletedDate || "" : "",
      internalMits: String(task.internalMits ?? ""),
      externalMits: String(task.externalMits ?? ""),
    };
  });
  if (!confirm(`Replace your current ${tasks.length} task(s) with ${clean.length} task(s) from this file?`)) return;
  try {
    const synced = await TaskTracker.saveTasks(TaskTracker.assignNumericTaskIds(clean, tasks));
    toast(synced ? "Backup restored" : "Restored locally; Google Sheets sync failed.");
  } catch (error) {
    toast(error.message);
  }
});

(async function initTasksPage() {
  fillStatusSelects();
  await TaskTracker.init();
  tasks = TaskTracker.getTasks();
  try {
    await TaskTracker.loadTaskNotes();
    taskNotesReady = true;
  } catch (error) {
    console.error("Could not verify task notes:", error);
    toast(`Task deletion is disabled because notes could not be verified: ${error.message}`);
  }
  TaskTracker.subscribe((updatedTasks) => {
    tasks = updatedTasks;
    taskPage = 1;
    renderTasks();
  });
  renderTasks();
})();
