"use strict";

window.TaskTracker = (() => {
  const STATUSES = ["Not Started", "Backlog", "In Progress", "On Hold", "Completed" ];
  const SHEET_HEADERS = ["id", "date", "createdAt", "taskName", "client", "startDate", "endDate", "taskStatus", "taskCompletedDate", "internalMits", "externalMits"];
  const PREVIOUS_SHEET_HEADERS = SHEET_HEADERS.slice(0, 9);
  const LEGACY_SHEET_HEADERS = SHEET_HEADERS.slice(0, 8);
  const NOTE_HEADERS = ["taskId", "noteDate", "note", "noteId"];
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  function parseCreatedAt(value) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric || 0;
    const timestamp = Date.parse(String(value ?? ""));
    return Number.isFinite(timestamp) ? timestamp : 0;
  }
  function formatCreatedAt(value) {
    const timestamp = parseCreatedAt(value);
    return timestamp > 0 ? new Date(timestamp).toISOString() : "";
  }
  const numericTaskId = (id) => {
    const text = String(id);
    if (!/^[1-9]\d*$/.test(text)) return null;
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : null;
  };
  function nextTaskId(list) {
    const maxId = (list || tasks).reduce((max, task) => Math.max(max, numericTaskId(task.id) || 0), 0);
    if (maxId >= Number.MAX_SAFE_INTEGER) throw new Error("No more safe numeric task IDs are available.");
    return maxId + 1;
  }
  function assignNumericTaskIds(list, existingTasks) {
    let nextId = nextTaskId([...(existingTasks || []), ...list]);
    return list.map((task) => {
      const id = numericTaskId(task.id);
      if (id !== null) return { ...task, id };
      if (nextId > Number.MAX_SAFE_INTEGER) throw new Error("No more safe numeric task IDs are available.");
      return { ...task, id: nextId++ };
    });
  }
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const today = () => fmt(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
  const weekStart = (s) => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return fmt(d); };
  const monthStart = (s) => s.slice(0, 7) + "-01";
  const monthEnd = (s) => { const d = parse(monthStart(s)); d.setMonth(d.getMonth() + 1, 0); return fmt(d); };
  const shiftMonth = (s, n) => { const d = parse(monthStart(s)); d.setMonth(d.getMonth() + n); return fmt(d); };
  const pretty = (s, opts) => s ? parse(s).toLocaleDateString(undefined, opts || { day: "numeric", month: "short", year: "numeric" }) : "—";
  const dayCount = (s, e) => (s && e) ? Math.round((parse(e) - parse(s)) / 86400000) + 1 : null;
  const statusClass = (s) => "st-" + s.toLowerCase().replace(/\s/g, "");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isOverdue = (t) => t.endDate && t.endDate < today() && t.taskStatus !== "Completed";
  const badge = (s) => `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;
  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  const listeners = new Set();
  let tasks = [];
  let taskNotes = [];
  let googleSheetId = "";
  let notesSheetReadyId = "";
  let sheetRowCount = 0;
  let deletedTaskIds = new Set();
  let sheetsReady = false;
  let sheetsBusy = false;
  let initialized = false;
  let sheetRequestCount = 0;
  let sheetLoader;

  const store = {
    async get() {
      if (hasChrome) return (await chrome.storage.local.get("tasks")).tasks || [];
      return JSON.parse(localStorage.getItem("tasks") || "[]");
    },
    async getTaskNotes() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("taskNotes");
        return Array.isArray(data.taskNotes) ? data.taskNotes : [];
      }
      return JSON.parse(localStorage.getItem("taskNotes") || "[]");
    },
    async getSheetId() {
      if (!hasChrome) return "";
      return (await chrome.storage.local.get("googleSheetId")).googleSheetId || "";
    },
    async getSheetSnapshot() {
      if (!hasChrome) return null;
      const data = await chrome.storage.local.get("googleSheetSnapshot");
      return Array.isArray(data.googleSheetSnapshot) ? data.googleSheetSnapshot : null;
    },
    async getDeletedTaskIds() {
      if (!hasChrome) return [];
      const data = await chrome.storage.local.get("googleSheetDeletedTaskIds");
      return Array.isArray(data.googleSheetDeletedTaskIds) ? data.googleSheetDeletedTaskIds : [];
    },
    async setSheetId(sheetId) {
      if (hasChrome) await chrome.storage.local.set({ googleSheetId: sheetId });
    },
    async setSheetSnapshot(snapshot) {
      if (hasChrome) await chrome.storage.local.set({ googleSheetSnapshot: snapshot });
    },
    async setDeletedTaskIds(ids) {
      if (hasChrome) await chrome.storage.local.set({ googleSheetDeletedTaskIds: ids });
    },
    async set(list) {
      if (hasChrome) await chrome.storage.local.set({ tasks: list });
      else localStorage.setItem("tasks", JSON.stringify(list));
    },
    async setTaskNotes(list) {
      if (hasChrome) await chrome.storage.local.set({ taskNotes: list });
      else localStorage.setItem("taskNotes", JSON.stringify(list));
    },
  };

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function notifyTasks() {
    listeners.forEach((listener) => listener(tasks.slice()));
  }

  function sameTask(first, second) {
    return SHEET_HEADERS.every((field) => String(first[field] ?? "") === String(second[field] ?? ""));
  }

  function sameTaskLists(first, second) {
    if (first.length !== second.length) return false;
    const secondById = new Map(second.map((task) => [task.id, task]));
    return first.every((task) => secondById.has(task.id) && sameTask(task, secondById.get(task.id)));
  }

  function setSyncStatus(text) {
    const status = $("sync-status");
    const syncButton = $("btn-sync-sheet");
    if (status) status.textContent = text;
    if (syncButton) syncButton.hidden = !googleSheetId;
  }

  function updatePagination(containerId, page, totalItems, pageSize) {
    const container = $(containerId);
    const pageCount = Math.max(1, Math.ceil(totalItems / pageSize));
    const start = totalItems ? (page - 1) * pageSize + 1 : 0;
    const end = Math.min(page * pageSize, totalItems);
    container.hidden = pageCount <= 1;
    container.querySelector(".pagination-info").textContent = `Showing ${start}–${end} of ${totalItems}`;
    container.querySelector('[data-page="prev"]').disabled = page <= 1;
    container.querySelector('[data-page="next"]').disabled = page >= pageCount;
    return pageCount;
  }

  function updateSheetLoader(message) {
    if (!sheetLoader) {
      sheetLoader = document.createElement("div");
      sheetLoader.className = "sheet-loader";
      sheetLoader.setAttribute("role", "status");
      sheetLoader.setAttribute("aria-live", "polite");
      sheetLoader.innerHTML = '<div class="sheet-loader-card"><span class="sheet-loader-spinner" aria-hidden="true"></span><span class="sheet-loader-message"></span></div>';
      document.body.appendChild(sheetLoader);
    }
    sheetLoader.querySelector(".sheet-loader-message").textContent = sheetRequestCount
      ? (message || "Working with Google Sheets…")
      : "";
    sheetLoader.hidden = sheetRequestCount === 0;
    if (sheetRequestCount) document.body.setAttribute("aria-busy", "true");
    else document.body.removeAttribute("aria-busy");
  }

  function normalizeSheetId(value) {
    const urlMatch = value.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    const id = (urlMatch ? urlMatch[1] : value).trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Enter a valid Google Sheets URL or spreadsheet ID.");
    return id;
  }

  function getGoogleToken(interactive) {
    return new Promise((resolve, reject) => {
      chrome.identity.getAuthToken({ interactive }, (token) => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else if (!token) reject(new Error("Google sign-in did not return an access token."));
        else resolve(token);
      });
    });
  }

  async function sheetsApiRequest(sheetId, path, options) {
    sheetRequestCount++;
    updateSheetLoader(options && options.method !== "GET" ? "Saving data to Google Sheets…" : "Loading data from Google Sheets…");
    try {
      const token = await getGoogleToken(false);
      const { apiSuffix, querySuffix, ...fetchOptions } = options || {};
      const query = querySuffix || (fetchOptions.method === "PUT" ? "?valueInputOption=RAW" : "");
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}${path}${apiSuffix || ""}${query}`;
      const response = await fetch(url, {
        ...fetchOptions,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(options && options.headers),
        },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error && body.error.message ? body.error.message : `Google Sheets request failed (${response.status}).`);
      }
      return response.status === 204 ? null : response.json();
    } finally {
      sheetRequestCount--;
      updateSheetLoader("");
    }
  }

  function sheetsRequest(sheetId, range, options) {
    return sheetsApiRequest(sheetId, `/values/${encodeURIComponent(range)}`, options);
  }

  async function sheetTitles(sheetId) {
    const fields = encodeURIComponent("sheets.properties(title)");
    const result = await sheetsApiRequest(sheetId, "", { method: "GET", querySuffix: `?fields=${fields}` });
    return (result.sheets || []).map((sheet) => sheet.properties && sheet.properties.title).filter(Boolean);
  }

  async function ensureTaskNotesSheet(sheetId) {
    if (notesSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes("task_notes")) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: "task_notes" } } }] }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes("task_notes")) throw error;
      }
    }
    notesSheetReadyId = sheetId;
  }

  async function getTaskNotesSheetId(sheetId) {
    const fields = encodeURIComponent("sheets.properties(sheetId,title)");
    const result = await sheetsApiRequest(sheetId, "", { method: "GET", querySuffix: `?fields=${fields}` });
    const sheet = (result.sheets || []).find((item) => item.properties && item.properties.title === "task_notes");
    if (!sheet) throw new Error("task_notes sheet was not found in the connected spreadsheet.");
    return sheet.properties.sheetId;
  }

  async function readSheetTaskNotes(sheetId) {
    const result = await sheetsRequest(sheetId, "'task_notes'!A:D", { method: "GET" });
    const values = result.values || [];
    if (!values.length) {
      await sheetsRequest(sheetId, "'task_notes'!A1:D", {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [NOTE_HEADERS] }),
      });
      return [];
    }
    const header = values[0].map((cell) => String(cell).trim());
    if (!NOTE_HEADERS.every((name, index) => header[index] === name)) {
      throw new Error(`task_notes sheet must have these columns in row 1: ${NOTE_HEADERS.join(", ")}.`);
    }
    const noteRows = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell).trim() !== ""));
    const ids = new Set();
    return noteRows.map(({ row, rowNumber }) => {
      const [taskId, noteDate, note, noteId] = row.map((cell) => String(cell ?? ""));
      if (!noteId || !taskId || !noteDate || !note.trim()) {
        throw new Error(`task_notes sheet has an incomplete note on row ${rowNumber}. Fix it before syncing.`);
      }
      if (ids.has(noteId)) throw new Error(`task_notes sheet has a duplicate note ID on row ${rowNumber}. Fix it before syncing.`);
      ids.add(noteId);
      return { noteId, taskId, noteDate, note, rowNumber, synced: true };
    });
  }

  async function appendSheetTaskNote(sheetId, note) {
    await sheetsRequest(sheetId, "'task_notes'!A:D", {
      method: "POST",
      apiSuffix: ":append",
      querySuffix: "?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: [[note.taskId, note.noteDate, note.note, note.noteId]],
      }),
    });
  }

  async function updateSheetTaskNote(sheetId, note, rowNumber) {
    await sheetsRequest(sheetId, `'task_notes'!A${rowNumber}:D${rowNumber}`, {
      method: "PUT",
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: [[note.taskId, note.noteDate, note.note, note.noteId]],
      }),
    });
  }

  async function deleteSheetTaskNotes(sheetId, rowNumbers) {
    if (!rowNumbers.length) return;
    const sheetNumericId = await getTaskNotesSheetId(sheetId);
    const requests = rowNumbers.sort((first, second) => second - first).map((rowNumber) => ({
      deleteDimension: {
        range: { sheetId: sheetNumericId, dimension: "ROWS", startIndex: rowNumber - 1, endIndex: rowNumber },
      },
    }));
    await sheetsApiRequest(sheetId, ":batchUpdate", {
      method: "POST",
      body: JSON.stringify({ requests }),
    });
  }

  async function readSheetTasks(sheetId) {
    const result = await sheetsRequest(sheetId, "A:K", { method: "GET" });
    const values = result.values || [];
    if (!values.length) return { tasks: [], rowCount: 0, isCurrentFormat: false, hasNumericCreatedAt: false };
    const header = values[0].map((cell) => String(cell).trim());
    const isCurrentFormat = SHEET_HEADERS.every((name, index) => header[index] === name);
    const isPreviousFormat = PREVIOUS_SHEET_HEADERS.every((name, index) => header[index] === name);
    const isLegacyFormat = LEGACY_SHEET_HEADERS.every((name, index) => header[index] === name);
    if (!isCurrentFormat && !isPreviousFormat && !isLegacyFormat) {
      throw new Error(`The first sheet must be empty or have these columns in row 1: ${SHEET_HEADERS.join(", ")}.`);
    }
    const oldColumnCount = isPreviousFormat ? PREVIOUS_SHEET_HEADERS.length : LEGACY_SHEET_HEADERS.length;
    if (!isCurrentFormat && values.some((row) =>
      row.slice(oldColumnCount).some((cell) => String(cell).trim() !== ""))) {
      const firstExtraColumn = String.fromCharCode(65 + oldColumnCount);
      throw new Error(`The first sheet has data in column ${firstExtraColumn} or later. Move or back it up before adding the MITS columns.`);
    }
    const taskRows = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell).trim() !== ""));
    const hasNumericCreatedAt = taskRows.some(({ row }) => {
      const value = String(row[2] ?? "").trim();
      return value !== "" && Number.isFinite(Number(value));
    });
    const ids = new Set();
    const tasks = taskRows.map(({ row, rowNumber }) => {
      const task = Object.fromEntries(SHEET_HEADERS.map((name, column) => [name, row[column] ?? ""]));
      if (!task.id || !task.date || !task.taskName) {
        throw new Error(`The sheet has an incomplete task on row ${rowNumber}. Fix it before syncing.`);
      }
      const id = numericTaskId(task.id) ?? String(task.id);
      if (ids.has(String(id))) throw new Error(`The sheet has a duplicate task ID on row ${rowNumber}. Fix it before syncing.`);
      ids.add(String(id));
      if (!STATUSES.includes(String(task.taskStatus))) {
        throw new Error(`The sheet has an invalid status on row ${rowNumber}. Use one of: ${STATUSES.join(", ")}.`);
      }
      return {
        id,
        date: String(task.date),
        createdAt: parseCreatedAt(task.createdAt),
        taskName: String(task.taskName),
        client: String(task.client),
        startDate: String(task.startDate),
        endDate: String(task.endDate),
        taskStatus: String(task.taskStatus),
        taskCompletedDate: String(task.taskCompletedDate || ""),
        internalMits: String(task.internalMits ?? ""),
        externalMits: String(task.externalMits ?? ""),
      };
    });
    return { tasks, rowCount: values.length, isCurrentFormat, hasNumericCreatedAt };
  }

  async function writeSheetTasks(sheetId, list, existingRowCount) {
    const values = [SHEET_HEADERS, ...list.map((task) => SHEET_HEADERS.map((field) =>
      field === "id" ? (numericTaskId(task.id) ?? task.id)
        : field === "createdAt" ? formatCreatedAt(task.createdAt)
          : task[field] ?? ""))];
    while (values.length < existingRowCount) values.push(Array(SHEET_HEADERS.length).fill(""));
    await sheetsRequest(sheetId, "A1:K", {
      method: "PUT",
      body: JSON.stringify({ majorDimension: "ROWS", values }),
    });
  }

  function reconcileTasks(snapshot, localTasks, remoteTasks, tombstones) {
    const baseline = new Map(snapshot.map((task) => [task.id, task]));
    const local = new Map(localTasks.map((task) => [task.id, task]));
    const merged = new Map(remoteTasks.map((task) => [task.id, task]));
    baseline.forEach((oldTask, id) => {
      const localTask = local.get(id);
      if (!merged.has(id)) merged.set(id, oldTask);
      if (localTask && !sameTask(localTask, oldTask)) merged.set(id, localTask);
    });
    localTasks.forEach((task) => {
      if (!baseline.has(task.id)) merged.set(task.id, task);
    });
    tombstones.forEach((id) => merged.delete(id));
    return [...merged.values()];
  }

  async function persist() {
    await store.set(tasks);
    await store.setDeletedTaskIds([...deletedTaskIds]);
    notifyTasks();
    if (!googleSheetId) return true;
    if (!sheetsReady) return false;
    try {
      await writeSheetTasks(googleSheetId, tasks, sheetRowCount);
      sheetRowCount = tasks.length + 1;
      await store.setSheetSnapshot(tasks);
      deletedTaskIds.clear();
      await store.setDeletedTaskIds([]);
      setSyncStatus("Connected — changes are syncing to Google Sheets.");
      return true;
    } catch (error) {
      console.error("Google Sheets sync failed:", error);
      setSyncStatus("Saved on this device; Google Sheets sync failed.");
      return false;
    }
  }

  async function connectGoogleSheet(sheetId, interactive) {
    if (!hasChrome || !chrome.identity) throw new Error("Google Sheets sync requires the installed Chrome extension.");
    sheetsBusy = true;
    setSyncStatus("Connecting to Google Sheets…");
    try {
      if (interactive) await getGoogleToken(true);
      const sheet = await readSheetTasks(sheetId);
      const snapshot = await store.getSheetSnapshot();
      const savedDeletedIds = await store.getDeletedTaskIds();
      const tombstones = new Set([...deletedTaskIds, ...savedDeletedIds]);
      const mergedTasks = assignNumericTaskIds(reconcileTasks(snapshot || [], tasks, sheet.tasks, tombstones));
      if (!sheet.isCurrentFormat || sheet.hasNumericCreatedAt || !sameTaskLists(sheet.tasks, mergedTasks)) {
        await writeSheetTasks(sheetId, mergedTasks, sheet.rowCount);
      }
      sheetRowCount = mergedTasks.length + 1;
      await store.set(mergedTasks);
      await store.setSheetSnapshot(mergedTasks);
      deletedTaskIds.clear();
      await store.setDeletedTaskIds([]);
      await store.setSheetId(sheetId);
      googleSheetId = sheetId;
      tasks = mergedTasks;
      sheetsReady = true;
      const sheetIdInput = $("sheet-id");
      if (sheetIdInput) sheetIdInput.value = sheetId;
      setSyncStatus(`Connected — ${tasks.length} task(s) synced.`);
      notifyTasks();
    } finally {
      sheetsBusy = false;
    }
  }

  async function syncTaskNotes() {
    await ensureTaskNotesSheet(googleSheetId);
    const remoteNotes = await readSheetTaskNotes(googleSheetId);
    const notesById = new Map(remoteNotes.map((note) => [note.noteId, note]));
    taskNotes.forEach((note) => {
      if (!note.synced || note.deleted) {
        const remoteNote = notesById.get(note.noteId);
        notesById.set(note.noteId, { ...note, rowNumber: remoteNote && remoteNote.rowNumber });
      }
    });
    taskNotes = [...notesById.values()];
    await store.setTaskNotes(taskNotes);

    for (const note of taskNotes) {
      if (note.synced || note.deleted) continue;
      const remoteNote = remoteNotes.find((item) => item.noteId === note.noteId);
      if (remoteNote) await updateSheetTaskNote(googleSheetId, note, remoteNote.rowNumber);
      else await appendSheetTaskNote(googleSheetId, note);
      note.synced = true;
      await store.setTaskNotes(taskNotes);
    }

    const deletedRows = taskNotes
      .filter((note) => note.deleted)
      .map((note) => notesById.get(note.noteId))
      .filter(Boolean)
      .map((note) => note.rowNumber)
      .filter(Boolean);
    await deleteSheetTaskNotes(googleSheetId, deletedRows);
    taskNotes = taskNotes.filter((note) => !note.deleted);
    await store.setTaskNotes(taskNotes);
  }

  async function loadTaskNotes() {
    taskNotes = await store.getTaskNotes();
    if (googleSheetId && sheetsReady) await syncTaskNotes();
    return taskNotes.filter((note) => !note.deleted);
  }

  async function addTaskNote(taskId, text) {
    const content = String(text ?? "").trim();
    if (!content) throw new Error("Enter a note before saving.");
    taskNotes = await store.getTaskNotes();
    const note = {
      noteId: crypto.randomUUID(),
      taskId: String(taskId),
      noteDate: today(),
      note: content,
      synced: false,
    };
    taskNotes.push(note);
    await store.setTaskNotes(taskNotes);
    if (!googleSheetId || !sheetsReady) return { synced: false };

    try {
      await syncTaskNotes();
      return { synced: true };
    } catch (error) {
      console.error("Task note sync failed:", error);
      return { synced: false, error };
    }
  }

  async function updateTaskNote(noteId, text) {
    const content = String(text ?? "").trim();
    if (!content) throw new Error("Enter a note before saving.");
    taskNotes = await store.getTaskNotes();
    const note = taskNotes.find((item) => item.noteId === noteId && !item.deleted);
    if (!note) throw new Error("This note could not be found.");
    note.note = content;
    note.synced = false;
    await store.setTaskNotes(taskNotes);
    if (!googleSheetId || !sheetsReady) return { synced: false };

    try {
      await syncTaskNotes();
      return { synced: true };
    } catch (error) {
      console.error("Task note update failed:", error);
      return { synced: false, error };
    }
  }

  async function deleteTaskNote(noteId) {
    taskNotes = await store.getTaskNotes();
    const note = taskNotes.find((item) => item.noteId === noteId && !item.deleted);
    if (!note) throw new Error("This note could not be found.");
    note.deleted = true;
    await store.setTaskNotes(taskNotes);
    if (!googleSheetId || !sheetsReady) return { synced: false };

    try {
      await syncTaskNotes();
      return { synced: true };
    } catch (error) {
      console.error("Task note deletion failed:", error);
      return { synced: false, error };
    }
  }

  function bindSyncControls() {
    if (!$("btn-connect-sheet") || !$("btn-sync-sheet")) return;
    $("btn-connect-sheet").addEventListener("click", async () => {
      try {
        const id = normalizeSheetId($("sheet-id").value);
        await connectGoogleSheet(id, true);
        toast(`Connected and synced ${tasks.length} task(s).`);
      } catch (error) {
        sheetsReady = false;
        setSyncStatus("Google Sheets connection failed.");
        console.error("Google Sheets connection failed:", error);
        toast(error.message);
      }
    });

    $("btn-sync-sheet").addEventListener("click", async () => {
      if (!googleSheetId || sheetsBusy) return;
      try {
        await connectGoogleSheet(googleSheetId, true);
        toast(`Synced ${tasks.length} task(s).`);
      } catch (error) {
        sheetsReady = false;
        setSyncStatus("Google Sheets sync failed. Your local tasks are unchanged.");
        console.error("Google Sheets sync failed:", error);
        toast(error.message);
      }
    });
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    bindSyncControls();
    tasks = await store.get();
    taskNotes = await store.getTaskNotes();
    googleSheetId = await store.getSheetId();
    deletedTaskIds = new Set(await store.getDeletedTaskIds());
    if (googleSheetId) {
      const sheetIdInput = $("sheet-id");
      if (sheetIdInput) sheetIdInput.value = googleSheetId;
      setSyncStatus("Saved on this device; reconnecting to Google Sheets…");
    }
    if (hasChrome) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local") {
          if (changes.tasks) {
            tasks = changes.tasks.newValue || [];
            notifyTasks();
          }
          if (changes.googleSheetDeletedTaskIds) {
            deletedTaskIds = new Set(changes.googleSheetDeletedTaskIds.newValue || []);
          }
        }
      });
    }
    if (googleSheetId) {
      try {
        await connectGoogleSheet(googleSheetId, false);
      } catch (error) {
        sheetsReady = false;
        setSyncStatus("Could not reconnect. Your local tasks are safe; use Connect or Sync now.");
        console.error("Google Sheets reconnect failed:", error);
      }
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async function saveTasks(nextTasks) {
    const retainedIds = new Set(nextTasks.map((task) => task.id));
    const removedTasks = tasks.filter((task) => !retainedIds.has(task.id));
    if (removedTasks.length) {
      if (googleSheetId && !sheetsReady) {
        throw new Error("Reconnect to Google Sheets to verify task notes before deleting tasks.");
      }
      await loadTaskNotes();
      const tasksWithNotes = removedTasks.filter((task) =>
        taskNotes.some((note) => !note.deleted && String(note.taskId) === String(task.id)));
      if (tasksWithNotes.length) {
        throw new Error("Tasks with notes cannot be deleted. Delete their notes first.");
      }
    }
    tasks.forEach((task) => {
      if (!retainedIds.has(task.id)) deletedTaskIds.add(task.id);
    });
    retainedIds.forEach((id) => deletedTaskIds.delete(id));
    tasks = nextTasks;
    return persist();
  }

  return {
    STATUSES, $, fmt, today, addDays, weekStart, monthStart, monthEnd, shiftMonth,
    nextTaskId, assignNumericTaskIds, updatePagination,
    pretty, dayCount, esc, isOverdue, badge, toast, download,
    init, subscribe, getTasks: () => tasks.slice(), saveTasks,
    loadTaskNotes, getTaskNotesForTask: (taskId) =>
      taskNotes.filter((note) => !note.deleted && String(note.taskId) === String(taskId)),
    hasTaskNotes: (taskId) => taskNotes.some((note) =>
      !note.deleted && String(note.taskId) === String(taskId)),
    addTaskNote, updateTaskNote, deleteTaskNote,
    isGoogleSheetsReady: () => Boolean(googleSheetId && sheetsReady),
  };
})();
