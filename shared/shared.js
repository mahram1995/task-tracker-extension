"use strict";

window.TaskTracker = (() => {
  const STATUSES = ["Not Started", "Backlog", "In Progress", "On Hold", "Completed" ];
  const SHEET_HEADERS = ["id", "date", "createdAt", "taskName", "client", "startDate", "endDate", "taskStatus", "taskCompletedDate", "internalMits", "externalMits"];
  const PREVIOUS_SHEET_HEADERS = SHEET_HEADERS.slice(0, 9);
  const LEGACY_SHEET_HEADERS = SHEET_HEADERS.slice(0, 8);
  const NOTE_HEADERS = ["taskId", "noteDate", "note", "noteId"];
  const EXPENSE_SHEET_NAME = "Convence_and_Lunch";
  const EXPENSE_HEADERS = [
    "Date", "Breakfast", "Lunch", "Conveyance", "Dinner", "Night Allowance",
    "Details", "IsBilled", "Payment Status", "Is Replacement Leave", "Client",
    "Remark", "Out time", "Entry ID",
  ];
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
  let expenseEntries = [];
  let googleSheetId = "";
  let notesSheetReadyId = "";
  let expenseSheetReadyId = "";
  let sheetRowCount = 0;
  let deletedTaskIds = new Set();
  let sheetsReady = false;
  let sheetsBusy = false;
  let initialized = false;
  let sheetRequestCount = 0;
  let sheetLoader;
  const LOCK_CONFIG_KEY = "taskTrackerPasswordLock";
  const LOCK_ACTIVITY_KEY = "taskTrackerLockActivity";
  const LOCK_TIMEOUT_MS = 5 * 60 * 1000;
  const PASSWORD_ITERATIONS = 310000;
  let lockConfig = null;
  let unlocked = false;
  let lockInitPromise = null;
  let lastActivity = 0;
  let lastActivityPersisted = 0;
  let idleCheckRunning = false;
  const unlockWaiters = [];

  const lockOverlay = document.createElement("div");
  lockOverlay.id = "tracker-lock-overlay";
  lockOverlay.className = "tracker-lock-overlay";
  lockOverlay.hidden = true;
  lockOverlay.innerHTML = `
    <section class="tracker-lock-card" aria-labelledby="tracker-lock-title">
      <h2 id="tracker-lock-title">Tracker locked</h2>
      <p id="tracker-lock-description">Enter your password to continue.</p>
      <form id="tracker-lock-form">
        <label for="tracker-lock-password">Password
          <input id="tracker-lock-password" type="password" autocomplete="current-password" required>
        </label>
        <label id="tracker-lock-confirm-label" for="tracker-lock-confirm" hidden>Confirm password
          <input id="tracker-lock-confirm" type="password" autocomplete="new-password">
        </label>
        <label id="tracker-lock-hint-label" for="tracker-lock-hint" hidden>Password hint (optional)
          <input id="tracker-lock-hint" type="text" maxlength="120" autocomplete="off">
        </label>
        <p id="tracker-lock-error" class="error" role="alert" hidden></p>
        <button id="tracker-lock-show-hint" type="button" class="ghost" hidden>Show password hint</button>
        <p id="tracker-lock-hint-display" class="tracker-lock-hint" hidden></p>
        <button id="tracker-lock-submit" type="submit" class="primary">Unlock</button>
      </form>
    </section>`;
  document.body.appendChild(lockOverlay);

  function bytesToHex(bytes) {
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    if (typeof hex !== "string" || !/^(?:[0-9a-f]{2})+$/i.test(hex)) {
      throw new Error("The saved password lock is invalid. Contact support before clearing extension data.");
    }
    return Uint8Array.from(hex.match(/.{2}/g), (byte) => Number.parseInt(byte, 16));
  }

  async function passwordHash(password, salt) {
    if (!globalThis.crypto || !crypto.subtle) {
      throw new Error("Password locking requires Web Crypto support in this browser.");
    }
    const material = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt,
      iterations: PASSWORD_ITERATIONS,
      hash: "SHA-256",
    }, material, 256);
    return new Uint8Array(bits);
  }

  async function createPasswordLock(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const verifier = await passwordHash(password, salt);
    return { salt: bytesToHex(salt), verifier: bytesToHex(verifier) };
  }

  function equalBytes(first, second) {
    if (first.length !== second.length) return false;
    let difference = 0;
    first.forEach((byte, index) => { difference |= byte ^ second[index]; });
    return difference === 0;
  }

  async function readLockConfig() {
    if (hasChrome) {
      const data = await chrome.storage.local.get(LOCK_CONFIG_KEY);
      return data[LOCK_CONFIG_KEY] || null;
    }
    const value = localStorage.getItem(LOCK_CONFIG_KEY);
    return value ? JSON.parse(value) : null;
  }

  async function writeLockConfig(config) {
    if (hasChrome) await chrome.storage.local.set({ [LOCK_CONFIG_KEY]: config });
    else localStorage.setItem(LOCK_CONFIG_KEY, JSON.stringify(config));
  }

  async function readLockActivity() {
    if (hasChrome && chrome.storage.session) {
      const data = await chrome.storage.session.get(LOCK_ACTIVITY_KEY);
      return Number(data[LOCK_ACTIVITY_KEY]) || 0;
    }
    return Number(sessionStorage.getItem(LOCK_ACTIVITY_KEY)) || 0;
  }

  async function writeLockActivity(timestamp) {
    if (hasChrome && chrome.storage.session) {
      await chrome.storage.session.set({ [LOCK_ACTIVITY_KEY]: timestamp });
    } else {
      sessionStorage.setItem(LOCK_ACTIVITY_KEY, String(timestamp));
    }
  }

  function showLockScreen(setup, message = "") {
    unlocked = false;
    document.body.classList.add("tracker-locked");
    document.body.classList.remove("tracker-unlocked");
    lockOverlay.hidden = false;
    $("tracker-lock-title").textContent = setup ? "Set a tracker password" : "Tracker locked";
    $("tracker-lock-description").textContent = setup
      ? "Create a password to protect all tracker pages. Use at least 8 characters."
      : "Enter your password to continue. The tracker locks after 5 minutes of inactivity.";
    $("tracker-lock-password").autocomplete = setup ? "new-password" : "current-password";
    $("tracker-lock-password").minLength = setup ? 8 : 0;
    $("tracker-lock-confirm-label").hidden = !setup;
    $("tracker-lock-confirm").required = setup;
    $("tracker-lock-hint-label").hidden = !setup;
    $("tracker-lock-show-hint").hidden = setup || !lockConfig || !lockConfig.hint;
    $("tracker-lock-show-hint").textContent = "Show password hint";
    $("tracker-lock-hint-display").hidden = true;
    $("tracker-lock-submit").textContent = setup ? "Set password" : "Unlock";
    $("tracker-lock-error").textContent = message;
    $("tracker-lock-error").hidden = !message;
    $("tracker-lock-form").reset();
    $("tracker-lock-password").focus();
  }

  function addLockButton() {
    const header = document.querySelector("header.top");
    if (!header || $("tracker-lock-button")) return;
    const button = document.createElement("button");
    button.id = "tracker-lock-button";
    button.type = "button";
    button.className = "tracker-lock-button";
    button.textContent = "Lock";
    button.setAttribute("aria-label", "Lock the task tracker");
    button.addEventListener("click", async () => {
      try {
        await writeLockActivity(0);
        showLockScreen(false);
      } catch (error) {
        console.error("Could not lock the tracker session:", error);
        showLockScreen(false, `Could not update the lock session: ${error.message}`);
      }
    });
    header.appendChild(button);
  }

  async function activateUnlock() {
    const timestamp = Date.now();
    await writeLockActivity(timestamp);
    lastActivity = timestamp;
    lastActivityPersisted = timestamp;
    markUnlocked(timestamp);
  }

  function markUnlocked(timestamp) {
    unlocked = true;
    lastActivity = timestamp;
    lastActivityPersisted = timestamp;
    addLockButton();
    document.body.classList.remove("tracker-locked");
    lockOverlay.hidden = true;
    document.body.classList.add("tracker-unlocked");
    unlockWaiters.splice(0).forEach((resolve) => resolve());
  }

  function lockLocally(message = "") {
    if (!unlocked) return;
    showLockScreen(Boolean(message && !lockConfig), message);
  }

  async function checkLockTimeout() {
    if (!unlocked || idleCheckRunning) return;
    idleCheckRunning = true;
    try {
      const activity = await readLockActivity();
      if (!activity || Date.now() - activity >= LOCK_TIMEOUT_MS) {
        if (lastActivity && Date.now() - lastActivity < LOCK_TIMEOUT_MS) {
          await writeLockActivity(lastActivity);
          lastActivityPersisted = lastActivity;
        } else {
          await writeLockActivity(0);
          lockLocally();
        }
      } else {
        lastActivity = activity;
      }
    } catch (error) {
      console.error("Could not verify tracker lock timeout:", error);
      lockLocally(`Could not verify the unlock session: ${error.message}`);
    } finally {
      idleCheckRunning = false;
    }
  }

  function recordLockActivity(event) {
    if (!unlocked) return;
    if (event.target instanceof Element && event.target.closest("#tracker-lock-button")) return;
    lastActivity = Date.now();
    if (lastActivity - lastActivityPersisted < 10000) return;
    lastActivityPersisted = lastActivity;
    writeLockActivity(lastActivity).catch((error) => {
      console.error("Could not refresh tracker unlock session:", error);
      lockLocally(`Could not refresh the unlock session: ${error.message}`);
    });
  }

  document.getElementById("tracker-lock-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = $("tracker-lock-submit");
    const password = $("tracker-lock-password").value;
    submitButton.disabled = true;
    $("tracker-lock-error").hidden = true;
    try {
      if (!lockConfig) {
        if (password.length < 8) throw new Error("Use a password with at least 8 characters.");
        if (password !== $("tracker-lock-confirm").value) throw new Error("The passwords do not match.");
        lockConfig = await createPasswordLock(password);
        lockConfig.hint = $("tracker-lock-hint").value.trim();
        await writeLockConfig(lockConfig);
      } else {
        const salt = hexToBytes(lockConfig.salt);
        const expected = hexToBytes(lockConfig.verifier);
        const actual = await passwordHash(password, salt);
        if (!equalBytes(actual, expected)) throw new Error("Incorrect password. Try again.");
      }
      await activateUnlock();
    } catch (error) {
      $("tracker-lock-error").textContent = error.message;
      $("tracker-lock-error").hidden = false;
      $("tracker-lock-password").select();
    } finally {
      submitButton.disabled = false;
    }
  });

  $("tracker-lock-show-hint").addEventListener("click", () => {
    const hintDisplay = $("tracker-lock-hint-display");
    const showingHint = hintDisplay.hidden;
    hintDisplay.textContent = showingHint ? lockConfig.hint : "";
    hintDisplay.hidden = !showingHint;
    $("tracker-lock-show-hint").textContent = showingHint ? "Hide password hint" : "Show password hint";
  });

  document.addEventListener("keydown", recordLockActivity, true);
  document.addEventListener("mousemove", recordLockActivity, true);
  document.addEventListener("pointerdown", recordLockActivity, true);
  document.addEventListener("wheel", recordLockActivity, true);
  document.addEventListener("scroll", recordLockActivity, true);
  document.addEventListener("input", recordLockActivity, true);
  document.addEventListener("change", recordLockActivity, true);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkLockTimeout();
  });
  setInterval(checkLockTimeout, 10000);
  if (hasChrome) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[LOCK_CONFIG_KEY]) {
        lockConfig = changes[LOCK_CONFIG_KEY].newValue || null;
        if (lockConfig && !unlocked) showLockScreen(false);
        return;
      }
      if (area !== "session" || !changes[LOCK_ACTIVITY_KEY]) return;
      const timestamp = Number(changes[LOCK_ACTIVITY_KEY].newValue) || 0;
      if (!timestamp || Date.now() - timestamp >= LOCK_TIMEOUT_MS) lockLocally();
      else if (unlocked) lastActivity = timestamp;
      else if (lockConfig) {
        lastActivity = timestamp;
        lastActivityPersisted = timestamp;
        markUnlocked(timestamp);
      }
    });
  }

  async function ensureTrackerUnlocked() {
    if (unlocked) return;
    if (!lockInitPromise) {
      lockInitPromise = (async () => {
        try {
          lockConfig = await readLockConfig();
          if (lockConfig) {
            hexToBytes(lockConfig.salt);
            hexToBytes(lockConfig.verifier);
            const activity = await readLockActivity();
            if (activity && Date.now() - activity < LOCK_TIMEOUT_MS) {
              await activateUnlock();
              return;
            }
          }
          showLockScreen(!lockConfig);
        } catch (error) {
          showLockScreen(Boolean(lockConfig), `Could not load password lock: ${error.message}`);
        }
      })();
    }
    await lockInitPromise;
    if (!unlocked) await new Promise((resolve) => unlockWaiters.push(resolve));
  }

  async function changeLockPassword(currentPassword, newPassword) {
    if (!unlocked || !lockConfig) throw new Error("Unlock the tracker before changing its password.");
    if (newPassword.length < 8) throw new Error("Use a new password with at least 8 characters.");
    const salt = hexToBytes(lockConfig.salt);
    const expected = hexToBytes(lockConfig.verifier);
    const actual = await passwordHash(currentPassword, salt);
    if (!equalBytes(actual, expected)) throw new Error("Current password is incorrect.");
    lockConfig = await createPasswordLock(newPassword);
    await writeLockConfig(lockConfig);
  }

  async function updatePasswordHint(currentPassword, hint) {
    if (!unlocked || !lockConfig) throw new Error("Unlock the tracker before changing its password hint.");
    const salt = hexToBytes(lockConfig.salt);
    const expected = hexToBytes(lockConfig.verifier);
    const actual = await passwordHash(currentPassword, salt);
    if (!equalBytes(actual, expected)) throw new Error("Current password is incorrect.");
    lockConfig.hint = hint.trim();
    await writeLockConfig(lockConfig);
  }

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
    async getExpenseEntries() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("expenseEntries");
        return Array.isArray(data.expenseEntries) ? data.expenseEntries : [];
      }
      return JSON.parse(localStorage.getItem("expenseEntries") || "[]");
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
    async setExpenseEntries(list) {
      if (hasChrome) await chrome.storage.local.set({ expenseEntries: list });
      else localStorage.setItem("expenseEntries", JSON.stringify(list));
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

  async function getSheetIdByTitle(sheetId, title) {
    const fields = encodeURIComponent("sheets.properties(sheetId,title)");
    const result = await sheetsApiRequest(sheetId, "", { method: "GET", querySuffix: `?fields=${fields}` });
    const sheet = (result.sheets || []).find((item) => item.properties && item.properties.title === title);
    if (!sheet) throw new Error(`${title} sheet was not found in the connected spreadsheet.`);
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

  async function deleteSheetRows(sheetId, title, rowNumbers) {
    if (!rowNumbers.length) return;
    const sheetNumericId = await getSheetIdByTitle(sheetId, title);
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
    await deleteSheetRows(googleSheetId, "task_notes", deletedRows);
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

  async function ensureExpenseSheet(sheetId) {
    if (expenseSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes(EXPENSE_SHEET_NAME)) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: EXPENSE_SHEET_NAME } } }] }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes(EXPENSE_SHEET_NAME)) throw error;
      }
    }
    expenseSheetReadyId = sheetId;
  }

  function expenseEntryValues(entry) {
    const amount = (value) => value === "" || value == null ? "" : Number(value);
    return [
      entry.date,
      amount(entry.breakfast),
      amount(entry.lunch),
      amount(entry.conveyance),
      amount(entry.dinner),
      amount(entry.nightAllowance),
      entry.details,
      entry.isBilled ? "TRUE" : "FALSE",
      entry.paymentStatus,
      entry.isReplacementLeave ? "TRUE" : "FALSE",
      entry.client,
      entry.remark,
      entry.outTime,
      entry.entryId,
    ];
  }

  async function readSheetExpenseEntries(sheetId) {
    const result = await sheetsRequest(sheetId, `'${EXPENSE_SHEET_NAME}'!A:N`, { method: "GET" });
    const values = result.values || [];
    if (!values.length) {
      await sheetsRequest(sheetId, `'${EXPENSE_SHEET_NAME}'!A1:N`, {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [EXPENSE_HEADERS] }),
      });
      return [];
    }
    const header = values[0].map((cell) => String(cell).trim());
    if (!EXPENSE_HEADERS.every((name, index) => header[index] === name)) {
      throw new Error(`${EXPENSE_SHEET_NAME} must have these columns in row 1: ${EXPENSE_HEADERS.join(", ")}.`);
    }
    const rows = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell).trim() !== ""));
    const ids = new Set();
    return rows.map(({ row, rowNumber }) => {
      const value = (index) => String(row[index] ?? "");
      const entryId = value(13);
      if (!entryId || !value(0)) throw new Error(`${EXPENSE_SHEET_NAME} has an incomplete entry on row ${rowNumber}.`);
      if (ids.has(entryId)) throw new Error(`${EXPENSE_SHEET_NAME} has a duplicate entry ID on row ${rowNumber}.`);
      ids.add(entryId);
      return {
        entryId,
        date: value(0),
        breakfast: value(1),
        lunch: value(2),
        conveyance: value(3),
        dinner: value(4),
        nightAllowance: value(5),
        details: value(6),
        isBilled: value(7).toLowerCase() === "true",
        paymentStatus: value(8),
        isReplacementLeave: value(9).toLowerCase() === "true",
        client: value(10),
        remark: value(11),
        outTime: value(12),
        rowNumber,
        synced: true,
      };
    });
  }

  async function appendSheetExpenseEntries(sheetId, entries) {
    await sheetsRequest(sheetId, `'${EXPENSE_SHEET_NAME}'!A:N`, {
      method: "POST",
      apiSuffix: ":append",
      querySuffix: "?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: entries.map(expenseEntryValues),
      }),
    });
  }

  async function updateSheetExpenseEntries(sheetId, updates) {
    if (!updates.length) return;
    await sheetsApiRequest(sheetId, "/values:batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: updates.map(({ entry, rowNumber }) => ({
          range: `'${EXPENSE_SHEET_NAME}'!A${rowNumber}:N${rowNumber}`,
          majorDimension: "ROWS",
          values: [expenseEntryValues(entry)],
        })),
      }),
    });
  }

  async function syncExpenseEntries() {
    await ensureExpenseSheet(googleSheetId);
    const remoteEntries = await readSheetExpenseEntries(googleSheetId);
    const entriesById = new Map(remoteEntries.map((entry) => [entry.entryId, entry]));
    expenseEntries.forEach((entry) => {
      if (!entry.synced || entry.deleted) {
        const remoteEntry = entriesById.get(entry.entryId);
        entriesById.set(entry.entryId, { ...entry, rowNumber: remoteEntry && remoteEntry.rowNumber });
      }
    });
    expenseEntries = [...entriesById.values()];
    await store.setExpenseEntries(expenseEntries);

    const updates = [];
    const additions = [];
    for (const entry of expenseEntries) {
      if (entry.synced || entry.deleted) continue;
      const remoteEntry = remoteEntries.find((item) => item.entryId === entry.entryId);
      if (remoteEntry) updates.push({ entry, rowNumber: remoteEntry.rowNumber });
      else additions.push(entry);
    }
    await updateSheetExpenseEntries(googleSheetId, updates);
    updates.forEach(({ entry }) => { entry.synced = true; });
    if (updates.length) await store.setExpenseEntries(expenseEntries);
    if (additions.length) {
      await appendSheetExpenseEntries(googleSheetId, additions);
      additions.forEach((entry) => { entry.synced = true; });
      await store.setExpenseEntries(expenseEntries);
    }

    const deletedRows = expenseEntries
      .filter((entry) => entry.deleted)
      .map((entry) => entriesById.get(entry.entryId))
      .filter(Boolean)
      .map((entry) => entry.rowNumber)
      .filter(Boolean);
    await deleteSheetRows(googleSheetId, EXPENSE_SHEET_NAME, deletedRows);
    expenseEntries = expenseEntries.filter((entry) => !entry.deleted);
    await store.setExpenseEntries(expenseEntries);
  }

  async function loadExpenseEntries() {
    expenseEntries = await store.getExpenseEntries();
    if (googleSheetId && sheetsReady) await syncExpenseEntries();
    return expenseEntries.filter((entry) => !entry.deleted);
  }

  function getExpenseEntries() {
    return expenseEntries.filter((entry) => !entry.deleted);
  }

  async function saveExpenseEntry(input) {
    if (!input.date) throw new Error("Choose an expense date.");
    if (!String(input.client || "").trim()) throw new Error("Choose or enter a client.");
    const fields = ["breakfast", "lunch", "conveyance", "dinner", "nightAllowance"];
    const amounts = {};
    fields.forEach((field) => {
      const raw = input[field] == null ? "" : String(input[field]).trim();
      const amount = raw === "" ? "" : Number(raw);
      if (amount !== "" && (!Number.isFinite(amount) || amount < 0)) {
        throw new Error(`${field} must be a non-negative amount.`);
      }
      amounts[field] = amount;
    });

    expenseEntries = await store.getExpenseEntries();
    const entryId = input.entryId || crypto.randomUUID();
    const existingIndex = expenseEntries.findIndex((entry) => entry.entryId === entryId && !entry.deleted);
    if (input.entryId && existingIndex < 0) throw new Error("This expense entry could not be found.");
    const entry = {
      entryId,
      date: String(input.date),
      ...amounts,
      details: String(input.details || "").trim(),
      isBilled: Boolean(input.isBilled),
      paymentStatus: String(input.paymentStatus || "Pending"),
      isReplacementLeave: Boolean(input.isReplacementLeave),
      client: String(input.client).trim(),
      remark: String(input.remark || "").trim(),
      outTime: String(input.outTime || ""),
      synced: false,
    };
    if (existingIndex < 0) expenseEntries.push(entry);
    else expenseEntries[existingIndex] = entry;
    await store.setExpenseEntries(expenseEntries);
    if (!googleSheetId || !sheetsReady) return { synced: false };

    try {
      await syncExpenseEntries();
      return { synced: true };
    } catch (error) {
      console.error("Expense entry sync failed:", error);
      return { synced: false, error };
    }
  }

  async function importExpenseEntries(importedEntries) {
    expenseEntries = await store.getExpenseEntries();
    const knownIds = new Set(expenseEntries.map((entry) => entry.entryId));
    const additions = [];
    importedEntries.forEach((input) => {
      if (!input.entryId || knownIds.has(input.entryId)) return;
      if (!input.date || !String(input.client || "").trim()) {
        throw new Error("Imported expenses must include a date and client.");
      }
      const fields = ["breakfast", "lunch", "conveyance", "dinner", "nightAllowance"];
      const amounts = {};
      fields.forEach((field) => {
        const raw = input[field] == null ? "" : String(input[field]).trim();
        const amount = raw === "" ? "" : Number(raw);
        if (amount !== "" && (!Number.isFinite(amount) || amount < 0)) {
          throw new Error(`Imported ${field} must be a non-negative amount.`);
        }
        amounts[field] = amount;
      });
      const entry = {
        entryId: String(input.entryId),
        date: String(input.date),
        ...amounts,
        details: String(input.details || "").trim(),
        isBilled: Boolean(input.isBilled),
        paymentStatus: String(input.paymentStatus || "Pending"),
        isReplacementLeave: Boolean(input.isReplacementLeave),
        client: String(input.client).trim(),
        remark: String(input.remark || "").trim(),
        outTime: String(input.outTime || ""),
        synced: false,
      };
      knownIds.add(entry.entryId);
      additions.push(entry);
    });

    if (!additions.length) return { added: 0, skipped: importedEntries.length, synced: true };
    expenseEntries.push(...additions);
    await store.setExpenseEntries(expenseEntries);
    if (!googleSheetId || !sheetsReady) {
      return { added: additions.length, skipped: importedEntries.length - additions.length, synced: false };
    }

    try {
      await syncExpenseEntries();
      return { added: additions.length, skipped: importedEntries.length - additions.length, synced: true };
    } catch (error) {
      console.error("Expense import sync failed:", error);
      return { added: additions.length, skipped: importedEntries.length - additions.length, synced: false, error };
    }
  }

  async function deleteExpenseEntry(entryId) {
    expenseEntries = await store.getExpenseEntries();
    const entry = expenseEntries.find((item) => item.entryId === entryId && !item.deleted);
    if (!entry) throw new Error("This expense entry could not be found.");
    entry.deleted = true;
    await store.setExpenseEntries(expenseEntries);
    if (!googleSheetId || !sheetsReady) return { synced: false };

    try {
      await syncExpenseEntries();
      return { synced: true };
    } catch (error) {
      console.error("Expense entry deletion failed:", error);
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
    await ensureTrackerUnlocked();
    if (initialized) return;
    initialized = true;
    bindSyncControls();
    tasks = await store.get();
    taskNotes = await store.getTaskNotes();
    expenseEntries = await store.getExpenseEntries();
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
    loadExpenseEntries, getExpenseEntries, saveExpenseEntry, importExpenseEntries, deleteExpenseEntry,
    changeLockPassword, updatePasswordHint,
    getPasswordHint: () => lockConfig && lockConfig.hint || "",
    isGoogleSheetsReady: () => Boolean(googleSheetId && sheetsReady),
  };
})();
