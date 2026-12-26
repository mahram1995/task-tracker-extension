"use strict";

const { $, pretty, esc, badge } = TaskTracker;
const noteSubmitButton = $("note-form").querySelector('button[type="submit"]');
let task;
let editingNoteId = null;
let taskLoadId = 0;
noteSubmitButton.disabled = true;

function showNoteStatus(message, isError) {
  const status = $("notes-status");
  status.textContent = message;
  status.classList.toggle("error", Boolean(isError));
}

function renderTaskDetails() {
  $("task-detail-title").textContent = task.taskName;
  $("task-detail-date").textContent = `Task date: ${pretty(task.date)}`;
  const fields = [
    ["Client", esc(task.client) || "—"],
    ["Start date", pretty(task.startDate)],
    ["End date", pretty(task.endDate)],
    ["Status", badge(task.taskStatus)],
    ["Completed date", pretty(task.taskCompletedDate)],
    ["Internal MITS", esc(task.internalMits) || "—"],
    ["External MITS", esc(task.externalMits) || "—"],
  ];
  $("task-properties").innerHTML = fields.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
}

function renderNotes() {
  const notes = TaskTracker.getTaskNotesForTask(task.id);
  $("notes-empty").hidden = notes.length > 0;
  $("notes-list").innerHTML = notes.map((note) => {
    const noteKey = esc(note.noteId);
    const content = editingNoteId === note.noteId
      ? `<form class="note-edit-form" data-note-id="${noteKey}">
          <textarea rows="4" maxlength="4000" required aria-label="Edit note">${esc(note.note)}</textarea>
          <div class="actions">
            <button type="submit" class="primary">Save changes</button>
            <button type="button" class="ghost" data-note-action="cancel">Cancel</button>
          </div>
        </form>`
      : `<p>${esc(note.note).replace(/\r?\n/g, "<br>")}</p>
        <div class="note-actions">
          <button type="button" class="ghost" data-note-action="edit" data-note-id="${noteKey}">Edit</button>
          <button type="button" class="ghost danger" data-note-action="delete" data-note-id="${noteKey}">Delete</button>
        </div>`;
    return `<article class="note-item">
      <time datetime="${esc(note.noteDate)}">${pretty(note.noteDate)}</time>
      ${content}
    </article>`;
  }).join("");
}

function showMutationResult(action, result) {
  if (result.error) {
    showNoteStatus(`Note ${action} on this device, but Sheet2 sync failed: ${result.error.message}`, true);
  } else if (result.synced) {
    showNoteStatus(`Note ${action} and synced with Sheet2.`);
  } else {
    showNoteStatus(`Note ${action} on this device. It will sync to Sheet2 when Google Sheets is connected.`);
  }
}

$("note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("note-text");
  noteSubmitButton.disabled = true;
  try {
    const result = await TaskTracker.addTaskNote(task.id, input.value);
    input.value = "";
    renderNotes();
    showMutationResult("added", result);
  } catch (error) {
    showNoteStatus(error.message, true);
  } finally {
    noteSubmitButton.disabled = false;
  }
});

$("notes-list").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-note-action]");
  if (!button) return;
  const { noteAction, noteId } = button.dataset;
  if (noteAction === "edit") {
    editingNoteId = noteId;
    renderNotes();
    $("notes-list").querySelector(".note-edit-form textarea").focus();
    return;
  }
  if (noteAction === "cancel") {
    editingNoteId = null;
    renderNotes();
    return;
  }
  if (noteAction !== "delete" || !window.confirm("Delete this note?")) return;

  button.disabled = true;
  try {
    const result = await TaskTracker.deleteTaskNote(noteId);
    editingNoteId = null;
    renderNotes();
    showMutationResult("deleted", result);
  } catch (error) {
    showNoteStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("notes-list").addEventListener("submit", async (event) => {
  const form = event.target.closest(".note-edit-form");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await TaskTracker.updateTaskNote(form.dataset.noteId, form.querySelector("textarea").value);
    editingNoteId = null;
    renderNotes();
    showMutationResult("updated", result);
  } catch (error) {
    showNoteStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

async function openTaskDetails(taskId) {
  const loadId = ++taskLoadId;
  await TaskTracker.init();
  if (loadId !== taskLoadId) return;

  task = TaskTracker.getTasks().find((item) => String(item.id) === String(taskId || ""));
  editingNoteId = null;
  noteSubmitButton.disabled = true;
  $("note-text").value = "";
  if (!task) {
    $("task-not-found").hidden = false;
    $("task-detail-content").hidden = true;
    showNoteStatus("");
    return;
  }
  $("task-not-found").hidden = true;
  $("task-detail-content").hidden = false;
  renderTaskDetails();
  showNoteStatus("Loading notes…");
  try {
    await TaskTracker.loadTaskNotes();
    if (loadId !== taskLoadId) return;
    renderNotes();
    showNoteStatus(TaskTracker.isGoogleSheetsReady()
      ? "Notes are synced with Google Sheets."
      : "Notes are stored on this device until Google Sheets is connected.");
  } catch (error) {
    if (loadId !== taskLoadId) return;
    console.error("Could not load task notes:", error);
    renderNotes();
    showNoteStatus(`Could not sync notes with Sheet2: ${error.message}`, true);
  } finally {
    if (loadId === taskLoadId) noteSubmitButton.disabled = false;
  }
}

window.addEventListener("tracker:task-detail", (event) => {
  openTaskDetails(event.detail).catch((error) => {
    console.error("Could not load task details:", error);
    showNoteStatus(`Could not load task details: ${error.message}`, true);
    noteSubmitButton.disabled = true;
  });
});

if (!document.body.classList.contains("spa-app")) {
  openTaskDetails(new URLSearchParams(window.location.search).get("id")).catch((error) => {
    console.error("Could not load task details:", error);
    showNoteStatus(`Could not load task details: ${error.message}`, true);
  });
}
