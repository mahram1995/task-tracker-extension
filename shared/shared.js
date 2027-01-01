"use strict";

window.TaskTracker = (() => {
  const STATUSES = ["Not Started", "Backlog", "In Progress", "On Hold", "Completed" ];
  const SHEET_HEADERS = ["id", "date", "createdAt", "taskName", "client", "startDate", "endDate", "taskStatus", "taskCompletedDate", "internalMits", "externalMits"];
  const PREVIOUS_SHEET_HEADERS = SHEET_HEADERS.slice(0, 9);
  const LEGACY_SHEET_HEADERS = SHEET_HEADERS.slice(0, 8);
  const NOTE_HEADERS = ["taskId", "noteDate", "note", "noteId"];
  const EXPENSE_SHEET_NAME = "Convence_and_Lunch";
  const BUDGET_GL_SHEET_NAME = "budget_gl";
  const BUDGET_GL_ROOT_PARENT_ID = 10000;
  const BUDGET_GL_HEADERS = ["accountId", "accountNumber", "accountName", "parentAccountId", "category", "amount"];
  const GL_CATEGORIES = Object.freeze(["Assets", "Liabilities", "Equity", "Income", "Expenses"]);
  const BUDGET_ITEM_SHEET_NAME = "budget_items";
  const BUDGET_ITEM_REQUIRED_HEADERS = ["itemCode", "itemName", "itemCategory"];
  const BUDGET_ITEM_OPTIONAL_HEADERS = ["itemType", "glNumber", "glName", "glCode"];
  const BUDGET_ITEM_HEADERS = ["itemCode", "itemName", "itemCategory", "itemType", "glNumber", "glCode"];
  const BUDGET_ITEM_TYPES = Object.freeze(["BUDGTE_ITEM", "GL_ITEM"]);
  const BUDGET_ITEM_CATEGORIES = Object.freeze(["Asset", "Liability", "Expense", "Income", "Owners Equity"]);
  const BUDGET_ITEM_GL_CATEGORIES = Object.freeze({
    Asset: "Assets",
    Liability: "Liabilities",
    Expense: "Expenses",
    Income: "Income",
    "Owners Equity": "Equity",
  });
  const BUDGET_ITEM_PARENT_GL_CODES = new Set([10000000, 20000000, 30000000, 40000000, 50000000]);
  const BUDGET_DECLARATION_SHEET_NAME = "budget";
  const BUDGET_DECLARATION_HEADERS = [
    "budgetId", "budgetMonth", "itemCode", "itemType", "glNumber", "itemName",
    "category", "expectedCost", "actualCost", "year", "month",
  ];
  const BUDGET_TRANSACTION_SHEET_NAME = "budget_transaction";
  const BUDGET_TRANSACTION_HEADERS = [
    "budgetMonth", "itemCode", "txnDate", "itemName", "description", "amount",
    "category", "creditGl", "debitGl", "budgetId", "createDate", "year", "month",
  ];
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
  let budgetGLAccounts = [];
  let budgetItems = [];
  let budgetDeclarations = [];
  let budgetTransactions = [];
  let budgetTransactionPendingChanges = [];
  let deletedBudgetGLAccountIds = new Set();
  let deletedBudgetItemCodes = new Set();
  let deletedBudgetDeclarationIds = new Set();
  let googleSheetId = "";
  let notesSheetReadyId = "";
  let expenseSheetReadyId = "";
  let budgetGLSheetReadyId = "";
  let budgetItemSheetReadyId = "";
  let budgetDeclarationSheetReadyId = "";
  let budgetTransactionSheetReadyId = "";
  let budgetTransactionMutationInProgress = false;
  let budgetTransactionSyncPromise = null;
  let sheetRowCount = 0;
  let deletedTaskIds = new Set();
  let sheetsReady = false;
  let sheetsBusy = false;
  let initialized = false;
  let sheetRequestCount = 0;
  let sheetLoader;
  const LOCK_CONFIG_KEY = "taskTrackerPasswordLock";
  const LOCK_ENABLED_KEY = "taskTrackerPasswordLockEnabled";
  const LOCK_ACTIVITY_KEY = "taskTrackerLockActivity";
  const LOCK_TIMEOUT_MS = 5 * 60 * 1000;
  const PASSWORD_ITERATIONS = 310000;
  let lockConfig = null;
  let lockEnabled = true;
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

  async function readLockEnabled() {
    if (hasChrome) {
      const data = await chrome.storage.local.get(LOCK_ENABLED_KEY);
      return data[LOCK_ENABLED_KEY] !== false;
    }
    const value = localStorage.getItem(LOCK_ENABLED_KEY);
    return value === null || value !== "false";
  }

  async function writeLockEnabled(enabled) {
    if (hasChrome) await chrome.storage.local.set({ [LOCK_ENABLED_KEY]: enabled });
    else localStorage.setItem(LOCK_ENABLED_KEY, String(enabled));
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
    if (!lockEnabled || !lockConfig) {
      $("tracker-lock-button")?.remove();
      return;
    }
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

  function applyLockEnabled(enabled) {
    lockEnabled = enabled;
    if (!lockEnabled && lockConfig && !unlocked) {
      markUnlocked(Date.now());
    } else if (lockEnabled && !unlocked && lockConfig) {
      showLockScreen(false);
    } else {
      addLockButton();
    }
    document.dispatchEvent(new CustomEvent("tracker:lock-state-change", {
      detail: { enabled: lockEnabled }
    }));
  }

  function lockLocally(message = "") {
    if (!lockEnabled || !unlocked) return;
    showLockScreen(Boolean(message && !lockConfig), message);
  }

  async function checkLockTimeout() {
    if (!lockEnabled || !unlocked || idleCheckRunning) return;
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
    if (!lockEnabled || !unlocked) return;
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
      if (area === "local") {
        if (changes[LOCK_CONFIG_KEY]) {
          lockConfig = changes[LOCK_CONFIG_KEY].newValue || null;
          if (lockConfig && lockEnabled && !unlocked) showLockScreen(false);
        }
        if (changes[LOCK_ENABLED_KEY]) {
          applyLockEnabled(changes[LOCK_ENABLED_KEY].newValue !== false);
        }
        return;
      }
      if (area !== "session" || !changes[LOCK_ACTIVITY_KEY]) return;
      if (!lockEnabled) return;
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
          const storedEnabled = await readLockEnabled();
          lockEnabled = !lockConfig || storedEnabled;
          if (!lockConfig && !storedEnabled) await writeLockEnabled(true);
          if (lockConfig && !lockEnabled) {
            markUnlocked(Date.now());
            return;
          }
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

  async function setLockEnabled(currentPassword, enabled) {
    if (!unlocked || !lockConfig) throw new Error("Unlock the tracker before changing its lock setting.");
    const nextEnabled = Boolean(enabled);
    if (nextEnabled === lockEnabled) return;

    const salt = hexToBytes(lockConfig.salt);
    const expected = hexToBytes(lockConfig.verifier);
    const actual = await passwordHash(currentPassword, salt);
    if (!equalBytes(actual, expected)) throw new Error("Current password is incorrect.");

    await writeLockEnabled(nextEnabled);
    applyLockEnabled(nextEnabled);
    if (nextEnabled) await activateUnlock();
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
    async getBudgetGLAccounts() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("budgetGLAccounts");
        return Array.isArray(data.budgetGLAccounts) ? data.budgetGLAccounts : [];
      }
      return JSON.parse(localStorage.getItem("budgetGLAccounts") || "[]");
    },
    async getBudgetItems() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("budgetItems");
        return Array.isArray(data.budgetItems) ? data.budgetItems : [];
      }
      return JSON.parse(localStorage.getItem("budgetItems") || "[]");
    },
    async getBudgetDeclarations() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("budgetDeclarations");
        return Array.isArray(data.budgetDeclarations) ? data.budgetDeclarations : [];
      }
      return JSON.parse(localStorage.getItem("budgetDeclarations") || "[]");
    },
    async getBudgetTransactions() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("budgetTransactions");
        return Array.isArray(data.budgetTransactions) ? data.budgetTransactions : [];
      }
      return JSON.parse(localStorage.getItem("budgetTransactions") || "[]");
    },
    async getBudgetTransactionPendingChanges() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("budgetTransactionPendingChanges");
        return Array.isArray(data.budgetTransactionPendingChanges) ? data.budgetTransactionPendingChanges : [];
      }
      return JSON.parse(localStorage.getItem("budgetTransactionPendingChanges") || "[]");
    },
    async getDeletedBudgetGLAccountIds() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("deletedBudgetGLAccountIds");
        return Array.isArray(data.deletedBudgetGLAccountIds) ? data.deletedBudgetGLAccountIds : [];
      }
      return JSON.parse(localStorage.getItem("deletedBudgetGLAccountIds") || "[]");
    },
    async getDeletedBudgetItemCodes() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("deletedBudgetItemCodes");
        return Array.isArray(data.deletedBudgetItemCodes) ? data.deletedBudgetItemCodes : [];
      }
      return JSON.parse(localStorage.getItem("deletedBudgetItemCodes") || "[]");
    },
    async getDeletedBudgetDeclarationIds() {
      if (hasChrome) {
        const data = await chrome.storage.local.get("deletedBudgetDeclarationIds");
        return Array.isArray(data.deletedBudgetDeclarationIds) ? data.deletedBudgetDeclarationIds : [];
      }
      return JSON.parse(localStorage.getItem("deletedBudgetDeclarationIds") || "[]");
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
    async setBudgetGLAccounts(list) {
      if (hasChrome) await chrome.storage.local.set({ budgetGLAccounts: list });
      else localStorage.setItem("budgetGLAccounts", JSON.stringify(list));
    },
    async setBudgetItems(list) {
      if (hasChrome) await chrome.storage.local.set({ budgetItems: list });
      else localStorage.setItem("budgetItems", JSON.stringify(list));
    },
    async setBudgetItemState(items, deletedCodes) {
      if (hasChrome) {
        await chrome.storage.local.set({
          budgetItems: items,
          deletedBudgetItemCodes: deletedCodes,
        });
        return;
      }
      localStorage.setItem("budgetItems", JSON.stringify(items));
      localStorage.setItem("deletedBudgetItemCodes", JSON.stringify(deletedCodes));
    },
    async setBudgetDeclarations(list) {
      if (hasChrome) await chrome.storage.local.set({ budgetDeclarations: list });
      else localStorage.setItem("budgetDeclarations", JSON.stringify(list));
    },
    async setBudgetTransactions(list) {
      if (hasChrome) await chrome.storage.local.set({ budgetTransactions: list });
      else localStorage.setItem("budgetTransactions", JSON.stringify(list));
    },
    async setBudgetTransactionPendingChanges(list) {
      if (hasChrome) await chrome.storage.local.set({ budgetTransactionPendingChanges: list });
      else localStorage.setItem("budgetTransactionPendingChanges", JSON.stringify(list));
    },
    async setBudgetTransactionState(transactions, pendingChanges, declarations) {
      if (hasChrome) {
        await chrome.storage.local.set({
          budgetTransactions: transactions,
          budgetTransactionPendingChanges: pendingChanges,
          budgetDeclarations: declarations,
        });
        return;
      }
      localStorage.setItem("budgetTransactions", JSON.stringify(transactions));
      localStorage.setItem("budgetTransactionPendingChanges", JSON.stringify(pendingChanges));
      localStorage.setItem("budgetDeclarations", JSON.stringify(declarations));
    },
    async setDeletedBudgetGLAccountIds(list) {
      if (hasChrome) await chrome.storage.local.set({ deletedBudgetGLAccountIds: list });
      else localStorage.setItem("deletedBudgetGLAccountIds", JSON.stringify(list));
    },
    async setDeletedBudgetItemCodes(list) {
      if (hasChrome) await chrome.storage.local.set({ deletedBudgetItemCodes: list });
      else localStorage.setItem("deletedBudgetItemCodes", JSON.stringify(list));
    },
    async setDeletedBudgetDeclarationIds(list) {
      if (hasChrome) await chrome.storage.local.set({ deletedBudgetDeclarationIds: list });
      else localStorage.setItem("deletedBudgetDeclarationIds", JSON.stringify(list));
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
        const message = body.error && body.error.message;
        if (response.status === 403 && message === "The caller does not have permission") {
          throw new Error("The Google account used by this extension needs Editor access to this spreadsheet. Share it with that account, then reconnect.");
        }
        throw new Error(message || `Google Sheets request failed (${response.status}).`);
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
      if (budgetTransactionPendingChanges.length) {
        try {
          budgetDeclarations = await store.getBudgetDeclarations();
          await syncBudgetTransactionChanges();
          setSyncStatus(`Connected — ${tasks.length} task(s) and queued budget transactions synced.`);
        } catch (error) {
          console.error("Queued budget transaction sync failed:", error);
          setSyncStatus(`Connected, but queued budget transactions could not sync: ${error.message}`);
        }
      }
    } finally {
      sheetsBusy = false;
    }
  }

  async function refreshTasks() {
    if (sheetsBusy) {
      throw new Error("Google Sheets sync is already in progress. Try again in a moment.");
    }
    const sheetId = googleSheetId || await store.getSheetId();
    if (!sheetId) throw new Error("Connect Google Sheets before refreshing tasks.");
    await connectGoogleSheet(sheetId, true);
    return tasks.slice();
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

  async function ensureBudgetGLSheet(sheetId) {
    if (budgetGLSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes(BUDGET_GL_SHEET_NAME)) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: BUDGET_GL_SHEET_NAME } } }] }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes(BUDGET_GL_SHEET_NAME)) throw error;
      }
    }
    budgetGLSheetReadyId = sheetId;
  }

  function validateBudgetGLAccounts(accounts) {
    const byId = new Map();
    accounts.forEach((account) => {
      if (!Number.isSafeInteger(account.accountId) || account.accountId < 1) {
        throw new Error("Budget GL accounts must have positive numeric account IDs.");
      }
      if (!Number.isSafeInteger(account.accountNumber) || account.accountNumber < 1) {
        throw new Error(`Budget GL account ${account.accountId} must have a positive numeric account number.`);
      }
      if (!String(account.accountName || "").trim()) {
        throw new Error(`Budget GL account ${account.accountId} has a blank account name.`);
      }
      if (!GL_CATEGORIES.includes(account.category)) {
        throw new Error(`Budget GL account ${account.accountId} has an unsupported category.`);
      }
      if (byId.has(account.accountId)) {
        throw new Error(`Budget GL has duplicate account ID ${account.accountId}.`);
      }
      if (account.parentAccountId != null &&
          (!Number.isSafeInteger(account.parentAccountId) || account.parentAccountId < 1)) {
        throw new Error(`Budget GL account ${account.accountId} has an invalid parent account ID.`);
      }
      byId.set(account.accountId, account);
    });

    accounts.forEach((account) => {
      if (account.parentAccountId != null && !byId.has(account.parentAccountId)) {
        throw new Error(`Budget GL account ${account.accountId} has a missing parent account.`);
      }
      const seen = new Set([account.accountId]);
      let parentId = account.parentAccountId;
      while (parentId != null) {
        if (seen.has(parentId)) {
          throw new Error(`Budget GL account ${account.accountId} has a parent cycle.`);
        }
        seen.add(parentId);
        const parent = byId.get(parentId);
        if (!parent) throw new Error(`Budget GL account ${account.accountId} has a missing parent account.`);
        parentId = parent.parentAccountId;
      }
    });

    const levelNumbers = new Set();
    accounts.forEach((account) => {
      const key = `${budgetGLAccountLevel(account, accounts)}:${account.accountNumber}`;
      if (levelNumbers.has(key)) {
        throw new Error(`Budget GL has a duplicate account number at the same hierarchy level: ${account.accountNumber}.`);
      }
      levelNumbers.add(key);
    });
  }

  function parseBudgetGLInteger(value) {
    const text = String(value ?? "").trim();
    if (!/^\d+$/.test(text) && !/^\d{1,3}(,\d{3})+$/.test(text)) return NaN;
    return Number(text.replace(/,/g, ""));
  }

  function parseBudgetAmount(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
    const text = String(value ?? "").trim();
    if (!text) return NaN;
    const parenthesizedNegative = /^\(.*\)$/.test(text);
    const numericText = text.replace(/,/g, "").replace(/[^0-9.-]/g, "");
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(numericText)) return NaN;
    const amount = Number(numericText);
    if (!Number.isFinite(amount)) return NaN;
    return parenthesizedNegative ? -Math.abs(amount) : amount;
  }

  function normalizeBudgetGLCategory(value, rowNumber) {
    const normalized = String(value ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
    const categories = {
      asset: "Assets",
      assets: "Assets",
      liability: "Liabilities",
      liabilities: "Liabilities",
      equity: "Equity",
      ownersequity: "Equity",
      ownerssequity: "Equity",
      income: "Income",
      expense: "Expenses",
      expenses: "Expenses",
    };
    const category = categories[normalized];
    if (!category) {
      throw new Error(`${BUDGET_GL_SHEET_NAME} has an unsupported GL category on row ${rowNumber}.`);
    }
    return category;
  }

  async function readSheetBudgetGL(sheetId) {
    const result = await sheetsRequest(sheetId, `'${BUDGET_GL_SHEET_NAME}'!A:F`, { method: "GET" });
    const values = result.values || [];
    if (!values.length) {
      await sheetsRequest(sheetId, `'${BUDGET_GL_SHEET_NAME}'!A1:F`, {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [BUDGET_GL_HEADERS] }),
      });
      return { accounts: [], rowCount: 1 };
    }

    const header = values[0].map((cell) => String(cell).trim());
    const requiredHeaders = BUDGET_GL_HEADERS.slice(0, 5);
    if (!requiredHeaders.every((name, index) => header[index] === name) ||
        (header.length > requiredHeaders.length && header[requiredHeaders.length] !== BUDGET_GL_HEADERS[requiredHeaders.length])) {
      throw new Error(`${BUDGET_GL_SHEET_NAME} must have these columns in row 1: ${requiredHeaders.join(", ")} (amount is optional).`);
    }

    const ids = new Set();
    const rows = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell ?? "").trim() !== ""));
    const firstRow = rows[0] && rows[0].row;
    const reversedNameAndNumber = firstRow &&
      Number.isNaN(parseBudgetGLInteger(firstRow[1])) &&
      !Number.isNaN(parseBudgetGLInteger(firstRow[2]));
    const accounts = rows.map(({ row, rowNumber }) => {
      const accountId = parseBudgetGLInteger(row[0]);
      const accountNumber = parseBudgetGLInteger(row[reversedNameAndNumber ? 2 : 1]);
      const accountName = String(row[reversedNameAndNumber ? 1 : 2] ?? "").trim();
      const rawParentId = String(row[3] ?? "").trim();
      const parentAccountId = rawParentId ? parseBudgetGLInteger(rawParentId) : null;
      const category = normalizeBudgetGLCategory(row[4], rowNumber);
      if (!Number.isSafeInteger(accountId) || accountId < 1) {
        throw new Error(`${BUDGET_GL_SHEET_NAME} has an invalid account ID on row ${rowNumber}.`);
      }
      if (ids.has(accountId)) {
        throw new Error(`${BUDGET_GL_SHEET_NAME} has a duplicate account ID on row ${rowNumber}.`);
      }
      if (!Number.isSafeInteger(accountNumber) || accountNumber < 1) {
        throw new Error(`${BUDGET_GL_SHEET_NAME} has an invalid account number on row ${rowNumber}.`);
      }
      if (!accountName) throw new Error(`${BUDGET_GL_SHEET_NAME} has a blank account name on row ${rowNumber}.`);
      if (parentAccountId != null && (!Number.isSafeInteger(parentAccountId) || parentAccountId < 1)) {
        throw new Error(`${BUDGET_GL_SHEET_NAME} has an invalid parent account ID on row ${rowNumber}.`);
      }
      if (!GL_CATEGORIES.includes(category)) {
        throw new Error(`${BUDGET_GL_SHEET_NAME} has an unsupported GL category on row ${rowNumber}.`);
      }
      ids.add(accountId);
      return {
        accountId,
        accountNumber,
        accountName,
        parentAccountId,
        category,
        amount: String(row[5] ?? ""),
        synced: true,
      };
    });
    if (!ids.has(BUDGET_GL_ROOT_PARENT_ID)) {
      accounts.forEach((account) => {
        if (account.parentAccountId === BUDGET_GL_ROOT_PARENT_ID) account.parentAccountId = null;
      });
    }
    validateBudgetGLAccounts(accounts);
    return { accounts, rowCount: values.length };
  }

  async function writeSheetBudgetGL(sheetId, accounts, existingRowCount) {
    const values = [
      BUDGET_GL_HEADERS,
      ...accounts.map((account) => [
        account.accountId,
        account.accountNumber,
        account.accountName,
        account.parentAccountId ?? "",
        account.category,
        account.amount ?? "",
      ]),
    ];
    while (values.length < existingRowCount) values.push(Array(BUDGET_GL_HEADERS.length).fill(""));
    await sheetsRequest(sheetId, `'${BUDGET_GL_SHEET_NAME}'!A1:F`, {
      method: "PUT",
      body: JSON.stringify({ majorDimension: "ROWS", values }),
    });
  }

  function getBudgetGLAccounts() {
    return budgetGLAccounts.map((account) => ({ ...account }));
  }

  function getBudgetItemGLNumber(item) {
    if (item && item.glNumber != null) return item.glNumber;
    const glCode = item && item.glCode != null && item.glCode !== "" ? Number(item.glCode) : NaN;
    let account = Number.isSafeInteger(glCode)
      ? budgetGLAccounts.find((candidate) => candidate.accountId === glCode) ||
        budgetGLAccounts.find((candidate) => candidate.accountNumber === glCode)
      : null;
    if (!account && item && item.glName) {
      const matchingAccounts = budgetGLAccounts.filter((candidate) =>
        candidate.accountName.trim().toLocaleLowerCase() === String(item.glName).trim().toLocaleLowerCase());
      if (matchingAccounts.length === 1) account = matchingAccounts[0];
    }
    return account ? account.accountNumber : null;
  }

  function notifyBudgetGLAccounts() {
    document.dispatchEvent(new CustomEvent("tracker:budget-gl-changed", {
      detail: { accounts: getBudgetGLAccounts() },
    }));
  }

  async function syncBudgetGLAccounts() {
    await ensureBudgetGLSheet(googleSheetId);
    const sheet = await readSheetBudgetGL(googleSheetId);
    const accountsById = new Map(sheet.accounts.map((account) => [account.accountId, account]));
    let needsWrite = false;

    deletedBudgetGLAccountIds.forEach((accountId) => {
      if (accountsById.delete(accountId)) needsWrite = true;
    });
    budgetGLAccounts.forEach((account) => {
      if (deletedBudgetGLAccountIds.has(account.accountId)) return;
      const remote = accountsById.get(account.accountId);
      if (account.synced && remote) accountsById.set(account.accountId, remote);
      else {
        accountsById.set(account.accountId, { ...account, synced: false });
        needsWrite = true;
      }
    });

    const mergedAccounts = [...accountsById.values()].sort((first, second) => first.accountId - second.accountId);
    validateBudgetGLAccounts(mergedAccounts);
    if (needsWrite || mergedAccounts.length !== sheet.accounts.length) {
      await writeSheetBudgetGL(googleSheetId, mergedAccounts, sheet.rowCount);
    }
    budgetGLAccounts = mergedAccounts.map((account) => ({ ...account, synced: true }));
    await store.setBudgetGLAccounts(budgetGLAccounts);
    notifyBudgetGLAccounts();
    return getBudgetGLAccounts();
  }

  async function loadBudgetGLAccounts() {
    budgetGLAccounts = await store.getBudgetGLAccounts();
    validateBudgetGLAccounts(budgetGLAccounts);
    if (googleSheetId && sheetsReady) return syncBudgetGLAccounts();
    return getBudgetGLAccounts();
  }

  function budgetGLAccountLevel(account, accounts) {
    const byId = new Map(accounts.map((item) => [item.accountId, item]));
    let parentId = account.parentAccountId;
    let level = 0;
    const seen = new Set([account.accountId]);
    while (parentId != null) {
      if (seen.has(parentId)) throw new Error("A parent cycle exists in the Budget GL accounts.");
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) throw new Error("A Budget GL parent account could not be found.");
      parentId = parent.parentAccountId;
      level++;
    }
    return level;
  }

  function previewBudgetGLAccount(existingAccountId = "") {
    const existingId = existingAccountId === "" ? null : Number(existingAccountId);
    const existing = existingId == null
      ? null
      : budgetGLAccounts.find((account) => account.accountId === existingId);
    const maxId = [...budgetGLAccounts.map((account) => account.accountId), ...deletedBudgetGLAccountIds]
      .reduce((max, accountId) => Math.max(max, accountId), 0);
    const accountId = existing ? existing.accountId : maxId + 1;
    if (!Number.isSafeInteger(accountId)) throw new Error("No more safe numeric account IDs are available.");
    return { accountId };
  }

  async function saveBudgetGLAccount(input) {
    let previousSyncError = null;
    if (googleSheetId && sheetsReady) {
      try {
        await syncBudgetGLAccounts();
      } catch (error) {
        previousSyncError = error;
        budgetGLAccounts = await store.getBudgetGLAccounts();
      }
    } else {
      budgetGLAccounts = await store.getBudgetGLAccounts();
    }

    const accountName = String(input.accountName || "").trim();
    if (!accountName) throw new Error("Enter an account name.");
    if (accountName.length > 120) throw new Error("Account names must be 120 characters or fewer.");
    const category = String(input.category || "").trim();
    if (!GL_CATEGORIES.includes(category)) throw new Error("Choose a valid GL category.");
    const accountNumber = Number(input.accountNumber);
    if (!Number.isSafeInteger(accountNumber) || accountNumber < 1) {
      throw new Error("Enter a positive whole-number account number.");
    }

    const editing = input.accountId !== "" && input.accountId != null;
    const accountId = editing ? Number(input.accountId) : Math.max(
      0,
      ...budgetGLAccounts.map((account) => Number(account.accountId) || 0),
      ...deletedBudgetGLAccountIds
    ) + 1;
    if (!Number.isSafeInteger(accountId) || accountId < 1) {
      throw new Error("No more safe numeric account IDs are available.");
    }
    const existing = editing
      ? budgetGLAccounts.find((account) => account.accountId === accountId)
      : null;
    if (editing && !existing) throw new Error("The selected Budget GL account could not be found.");

    const rawParentId = String(input.parentAccountId ?? "").trim();
    const parentAccountId = rawParentId ? Number(rawParentId) : null;
    if (parentAccountId != null && (!Number.isSafeInteger(parentAccountId) || parentAccountId < 1)) {
      throw new Error("Choose a valid parent account.");
    }
    if (parentAccountId != null && !budgetGLAccounts.some((account) => account.accountId === parentAccountId)) {
      throw new Error("The selected parent account could not be found.");
    }

    let ancestorId = parentAccountId;
    const ancestors = new Set();
    while (ancestorId != null) {
      if (ancestorId === accountId) throw new Error("An account cannot be its own parent or descendant.");
      if (ancestors.has(ancestorId)) throw new Error("A parent cycle exists in the Budget GL accounts.");
      ancestors.add(ancestorId);
      const ancestor = budgetGLAccounts.find((account) => account.accountId === ancestorId);
      if (!ancestor) throw new Error("The selected parent account could not be found.");
      ancestorId = ancestor.parentAccountId;
    }

    const account = {
      accountId,
      accountNumber,
      accountName,
      parentAccountId,
      category,
      amount: existing ? existing.amount : "",
      synced: false,
    };
    const nextAccounts = existing
      ? budgetGLAccounts.map((item) => item.accountId === accountId ? account : item)
      : [...budgetGLAccounts, account];
    const savedAccount = nextAccounts.find((item) => item.accountId === accountId);
    validateBudgetGLAccounts(nextAccounts);
    budgetGLAccounts = nextAccounts;
    await store.setBudgetGLAccounts(budgetGLAccounts);
    notifyBudgetGLAccounts();

    if (!googleSheetId || !sheetsReady) return { account: savedAccount, synced: false };
    try {
      await syncBudgetGLAccounts();
      return { account: savedAccount, synced: true };
    } catch (error) {
      return { account: savedAccount, synced: false, error: previousSyncError || error };
    }
  }

  async function deleteBudgetGLAccount(accountId) {
    if (googleSheetId) {
      if (!sheetsReady) {
        throw new Error("Reconnect to Google Sheets before deleting an account so its child accounts can be checked.");
      }
      try {
        await syncBudgetGLAccounts();
      } catch (error) {
        throw new Error(`Could not verify the account hierarchy. Nothing was deleted: ${error.message}`);
      }
    } else {
      budgetGLAccounts = await store.getBudgetGLAccounts();
    }

    const normalizedId = Number(accountId);
    const account = budgetGLAccounts.find((item) => item.accountId === normalizedId);
    if (!account) throw new Error("The selected Budget GL account could not be found.");
    if (budgetGLAccounts.some((item) => item.parentAccountId === normalizedId)) {
      throw new Error("Delete this account's child accounts before deleting it.");
    }

    deletedBudgetGLAccountIds.add(normalizedId);
    budgetGLAccounts = budgetGLAccounts.filter((item) => item.accountId !== normalizedId);
    await store.setDeletedBudgetGLAccountIds([...deletedBudgetGLAccountIds]);
    await store.setBudgetGLAccounts(budgetGLAccounts);
    notifyBudgetGLAccounts();

    if (!googleSheetId || !sheetsReady) return { synced: false };
    try {
      await syncBudgetGLAccounts();
      return { synced: true };
    } catch (error) {
      return { synced: false, error };
    }
  }

  async function ensureBudgetItemSheet(sheetId) {
    if (budgetItemSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes(BUDGET_ITEM_SHEET_NAME)) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: BUDGET_ITEM_SHEET_NAME } } }] }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes(BUDGET_ITEM_SHEET_NAME)) throw error;
      }
    }
    budgetItemSheetReadyId = sheetId;
  }

  function budgetItemGLAccounts(category) {
    const glCategory = BUDGET_ITEM_GL_CATEGORIES[category];
    if (!glCategory) return [];
    return budgetGLAccounts.filter((account) =>
      account.category === glCategory &&
      !BUDGET_ITEM_PARENT_GL_CODES.has(Number(account.accountNumber)) &&
      !BUDGET_ITEM_PARENT_GL_CODES.has(Number(account.accountId)));
  }

  function validateBudgetItems(items) {
    const codes = new Set();
    const names = new Set();
    items.forEach((item) => {
      if (!Number.isSafeInteger(item.itemCode) || item.itemCode < 1) {
        throw new Error("Budget item codes must be positive whole numbers.");
      }
      if (!String(item.itemName || "").trim()) {
        throw new Error(`Budget item ${item.itemCode} has a blank name.`);
      }
      if (!BUDGET_ITEM_CATEGORIES.includes(item.itemCategory)) {
        throw new Error(`Budget item ${item.itemCode} has an unsupported category.`);
      }
      if (item.itemType != null && item.itemType !== "" && !BUDGET_ITEM_TYPES.includes(item.itemType)) {
        throw new Error(`Budget item ${item.itemCode} has an unsupported item type.`);
      }
      ["glNumber", "glCode"].forEach((field) => {
        const value = item[field];
        if (value != null && value !== "" && (!Number.isSafeInteger(value) || value < 1)) {
          throw new Error(`Budget item ${item.itemCode} has an invalid ${field}.`);
        }
      });
      if (codes.has(item.itemCode)) throw new Error(`Budget Items has duplicate item code ${item.itemCode}.`);
      const normalizedName = item.itemName.trim().toLocaleLowerCase();
      if (names.has(normalizedName)) throw new Error(`Budget Items has duplicate item name "${item.itemName}".`);
      codes.add(item.itemCode);
      names.add(normalizedName);
    });
  }

  async function readSheetBudgetItems(sheetId) {
    const result = await sheetsRequest(sheetId, `'${BUDGET_ITEM_SHEET_NAME}'!A:Z`, { method: "GET" });
    const values = result.values || [];
    if (!values.length) {
      await sheetsRequest(sheetId, `'${BUDGET_ITEM_SHEET_NAME}'!A1:F`, {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [BUDGET_ITEM_HEADERS] }),
      });
      return { items: [], rowCount: 1, headers: BUDGET_ITEM_HEADERS };
    }
    const header = values[0].map((cell) => String(cell).trim());
    const normalizeHeader = (value) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const headerIndexes = new Map();
    header.forEach((name, index) => {
      const normalizedName = normalizeHeader(name);
      if (![...BUDGET_ITEM_REQUIRED_HEADERS, ...BUDGET_ITEM_OPTIONAL_HEADERS]
        .some((known) => normalizeHeader(known) === normalizedName)) return;
      if (headerIndexes.has(normalizedName)) {
        throw new Error(`${BUDGET_ITEM_SHEET_NAME} has a duplicate "${name}" column in row 1.`);
      }
      headerIndexes.set(normalizedName, index);
    });
    const missingHeaders = BUDGET_ITEM_REQUIRED_HEADERS
      .filter((name) => !headerIndexes.has(normalizeHeader(name)));
    if (missingHeaders.length) {
      throw new Error(
        `${BUDGET_ITEM_SHEET_NAME} is missing required columns in row 1: ${missingHeaders.join(", ")}. ` +
        `Found: ${header.filter(Boolean).join(", ") || "(none)"}.`
      );
    }
    const column = (name) => headerIndexes.get(normalizeHeader(name));
    const optionalInteger = (row, name) => {
      const index = column(name);
      if (index == null || String(row[index] ?? "").trim() === "") return null;
      return parseBudgetGLInteger(row[index]);
    };
    const rows = values.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell ?? "").trim() !== ""));
    const items = rows.map(({ row, rowNumber }) => {
      const itemCode = parseBudgetGLInteger(row[column("itemCode")]);
      const itemName = String(row[column("itemName")] ?? "").trim();
      const rawItemCategory = String(row[column("itemCategory")] ?? "").trim();
      const normalizedCategory = BUDGET_ITEM_CATEGORIES.find((category) =>
        category.toLocaleLowerCase() === rawItemCategory.toLocaleLowerCase());
      const itemCategory = normalizedCategory || rawItemCategory;
      const itemTypeIndex = column("itemType");
      const itemType = itemTypeIndex == null ? "" : String(row[itemTypeIndex] ?? "").trim();
      const glNumber = optionalInteger(row, "glNumber");
      const glNameIndex = column("glName");
      const glName = glNameIndex == null ? "" : String(row[glNameIndex] ?? "").trim();
      const glCode = optionalInteger(row, "glCode");
      if (!Number.isSafeInteger(itemCode) || itemCode < 1) {
        throw new Error(`${BUDGET_ITEM_SHEET_NAME} has an invalid item code on row ${rowNumber}.`);
      }
      if (!itemName) throw new Error(`${BUDGET_ITEM_SHEET_NAME} has a blank item name on row ${rowNumber}.`);
      if (!BUDGET_ITEM_CATEGORIES.includes(itemCategory)) {
        throw new Error(
          `${BUDGET_ITEM_SHEET_NAME} has unsupported item category "${itemCategory || "(blank)"}" ` +
          `on row ${rowNumber}. Use one of: ${BUDGET_ITEM_CATEGORIES.join(", ")}.`
        );
      }
      return { itemCode, itemName, itemCategory, itemType, glNumber, glName, glCode, synced: true };
    });
    validateBudgetItems(items);
    return { items, rowCount: values.length, headers: header };
  }

  async function writeSheetBudgetItems(sheetId, items, existingRowCount, existingHeaders) {
    const headers = [...existingHeaders];
    const normalizeHeader = (value) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const presentHeaders = new Set(headers.map(normalizeHeader));
    BUDGET_ITEM_OPTIONAL_HEADERS.forEach((name) => {
      if (!presentHeaders.has(normalizeHeader(name)) &&
          items.some((item) => item[name] != null && item[name] !== "")) {
        headers.push(name);
      }
    });
    const values = [
      headers,
      ...items.map((item) => headers.map((name) => {
        switch (normalizeHeader(name)) {
          case "itemcode": return item.itemCode;
          case "itemname": return item.itemName;
          case "itemcategory": return item.itemCategory;
          case "itemtype": return item.itemType || "";
          case "glnumber": return item.glNumber ?? "";
          case "glname": return item.glName || "";
          case "glcode": return item.glCode ?? "";
          default: return "";
        }
      })),
    ];
    while (values.length < existingRowCount) values.push(Array(headers.length).fill(""));
    const endColumn = String.fromCharCode(64 + headers.length);
    await sheetsRequest(sheetId, `'${BUDGET_ITEM_SHEET_NAME}'!A1:${endColumn}`, {
      method: "PUT",
      body: JSON.stringify({ majorDimension: "ROWS", values }),
    });
  }

  function getBudgetItems() {
    return budgetItems.map((item) => ({ ...item }));
  }

  function notifyBudgetItems() {
    document.dispatchEvent(new CustomEvent("tracker:budget-items-changed", {
      detail: { items: getBudgetItems() },
    }));
  }

  async function syncBudgetItems() {
    await ensureBudgetItemSheet(googleSheetId);
    const sheet = await readSheetBudgetItems(googleSheetId);
    const itemsByCode = new Map(sheet.items
      .filter((item) => !deletedBudgetItemCodes.has(item.itemCode))
      .map((item) => [item.itemCode, item]));
    let needsWrite = sheet.items.some((item) => deletedBudgetItemCodes.has(item.itemCode));
    let maxCode = Math.max(
      0,
      ...sheet.items.map((item) => item.itemCode),
      ...budgetItems.map((item) => item.itemCode)
    );
    const localItems = [];
    budgetItems.forEach((storedItem) => {
      if (deletedBudgetItemCodes.has(storedItem.itemCode)) return;
      let item = storedItem;
      if (item.isNew && itemsByCode.has(item.itemCode)) {
        if (maxCode >= Number.MAX_SAFE_INTEGER) {
          throw new Error("No more safe numeric item codes are available.");
        }
        item = { ...item, itemCode: ++maxCode };
      }
      localItems.push(item);
      const remote = itemsByCode.get(item.itemCode);
      if (item.synced && remote) itemsByCode.set(item.itemCode, remote);
      else {
        itemsByCode.set(item.itemCode, { ...item, synced: false });
        needsWrite = true;
      }
    });
    const mergedItems = [...itemsByCode.values()].sort((first, second) => first.itemCode - second.itemCode);
    validateBudgetItems(mergedItems);
    budgetItems = localItems;
    await store.setBudgetItems(budgetItems);
    if (needsWrite || mergedItems.length !== sheet.items.length) {
      await writeSheetBudgetItems(googleSheetId, mergedItems, sheet.rowCount, sheet.headers);
    }
    budgetItems = mergedItems.map((item) => ({ ...item, synced: true, isNew: false }));
    await store.setBudgetItems(budgetItems);
    notifyBudgetItems();
    return getBudgetItems();
  }

  async function loadBudgetItems() {
    budgetItems = await store.getBudgetItems();
    validateBudgetItems(budgetItems);
    if (googleSheetId && sheetsReady) return syncBudgetItems();
    return getBudgetItems();
  }

  function previewBudgetItemCode(existingItemCode = "") {
    if (existingItemCode !== "") return Number(existingItemCode);
    const maxCode = [...budgetItems.map((item) => item.itemCode), ...deletedBudgetItemCodes]
      .reduce((max, itemCode) => Math.max(max, itemCode), 0);
    if (maxCode >= Number.MAX_SAFE_INTEGER) throw new Error("No more safe numeric item codes are available.");
    return maxCode + 1;
  }

  async function saveBudgetItem(input) {
    let previousSyncError = null;
    if (googleSheetId && sheetsReady) {
      try {
        await syncBudgetItems();
      } catch (error) {
        previousSyncError = error;
        budgetItems = await store.getBudgetItems();
      }
    } else {
      budgetItems = await store.getBudgetItems();
    }

    const itemName = String(input.itemName || "").trim();
    if (!itemName) throw new Error("Enter a budget item name.");
    if (itemName.length > 120) throw new Error("Budget item names must be 120 characters or fewer.");
    const itemCategory = String(input.itemCategory || "").trim();
    if (!BUDGET_ITEM_CATEGORIES.includes(itemCategory)) throw new Error("Choose a valid item category.");
    const itemType = String(input.itemType || "").trim();
    if (!BUDGET_ITEM_TYPES.includes(itemType)) throw new Error("Choose a valid item type.");
    const editing = input.itemCode !== "" && input.itemCode != null;
    const itemCode = editing ? Number(input.itemCode) : previewBudgetItemCode();
    if (!Number.isSafeInteger(itemCode) || itemCode < 1) throw new Error("The selected item code is invalid.");
    const existing = editing ? budgetItems.find((item) => item.itemCode === itemCode) : null;
    if (editing && !existing) throw new Error("The selected budget item could not be found.");
    if (budgetItems.some((item) =>
      item.itemCode !== itemCode && item.itemName.trim().toLocaleLowerCase() === itemName.toLocaleLowerCase())) {
      throw new Error("Budget item names must be unique.");
    }

    const glCode = String(input.glCode || "").trim() === "" ? null : Number(input.glCode);
    const glAccount = glCode == null
      ? null
      : budgetItemGLAccounts(itemCategory).find((account) => account.accountId === glCode);
    if (glCode != null && !glAccount) {
      throw new Error("Choose a GL account that matches the selected item category.");
    }
    const item = {
      itemCode,
      itemName,
      itemCategory,
      itemType,
      glNumber: glAccount ? glAccount.accountNumber : null,
      glName: glAccount ? glAccount.accountName : "",
      glCode: glAccount ? glAccount.accountId : null,
      synced: false,
      isNew: existing ? Boolean(existing.isNew) : true,
    };
    const nextItems = existing
      ? budgetItems.map((current) => current.itemCode === itemCode ? item : current)
      : [...budgetItems, item];
    validateBudgetItems(nextItems);
    budgetItems = nextItems;
    await store.setBudgetItems(budgetItems);

    if (!googleSheetId || !sheetsReady) return { item: { ...item }, synced: false };
    try {
      const syncedItems = await syncBudgetItems();
      const syncedItem = syncedItems.find((current) =>
        current.itemName.toLocaleLowerCase() === itemName.toLocaleLowerCase());
      return { item: syncedItem || { ...item }, synced: true };
    } catch (error) {
      return { item: { ...item }, synced: false, error: previousSyncError || error };
    }
  }

  async function deleteBudgetItem(itemCode) {
    const normalizedCode = Number(itemCode);
    if (!Number.isSafeInteger(normalizedCode) || normalizedCode < 1) {
      throw new Error("The selected budget item code is invalid.");
    }
    if (googleSheetId && !sheetsReady) {
      throw new Error("Reconnect to Google Sheets before deleting a budget item so its references can be checked.");
    }

    if (googleSheetId) {
      try {
        await syncBudgetItems();
      } catch (error) {
        throw new Error(`Could not verify the budget item. Nothing was deleted: ${error.message}`);
      }
    } else {
      budgetItems = await store.getBudgetItems();
    }

    const item = budgetItems.find((current) => current.itemCode === normalizedCode);
    if (!item) throw new Error("The selected budget item could not be found.");

    let declarations;
    let transactions;
    try {
      if (googleSheetId && sheetsReady) {
        [declarations, transactions] = await Promise.all([
          loadBudgetDeclarations(),
          loadBudgetTransactions(),
        ]);
      } else {
        [declarations, transactions] = await Promise.all([
          store.getBudgetDeclarations(),
          store.getBudgetTransactions(),
        ]);
      }
    } catch (error) {
      throw new Error(`Could not verify references to this budget item. Nothing was deleted: ${error.message}`);
    }

    const hasDeclarations = declarations.some((declaration) =>
      Number(declaration.itemCode) === normalizedCode);
    const hasTransactions = transactions.some((transaction) =>
      Number(transaction.itemCode) === normalizedCode);
    if (hasDeclarations || hasTransactions) {
      const recordTypes = [
        ...(hasDeclarations ? ["budget declarations"] : []),
        ...(hasTransactions ? ["budget transactions"] : []),
      ].join(" and ");
      throw new Error(`Cannot delete "${item.itemName}" because it is used by existing ${recordTypes}.`);
    }

    deletedBudgetItemCodes.add(normalizedCode);
    budgetItems = budgetItems.filter((current) => current.itemCode !== normalizedCode);
    await store.setBudgetItemState(budgetItems, [...deletedBudgetItemCodes]);
    notifyBudgetItems();

    if (!googleSheetId || !sheetsReady) return { synced: false };
    try {
      await syncBudgetItems();
      return { synced: true };
    } catch (error) {
      return { synced: false, error };
    }
  }

  async function ensureBudgetDeclarationSheet(sheetId) {
    if (budgetDeclarationSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes(BUDGET_DECLARATION_SHEET_NAME)) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({
            requests: [{ addSheet: { properties: { title: BUDGET_DECLARATION_SHEET_NAME } } }],
          }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes(BUDGET_DECLARATION_SHEET_NAME)) throw error;
      }
    }
    budgetDeclarationSheetReadyId = sheetId;
  }

  function sheetColumnName(columnNumber) {
    let name = "";
    let number = columnNumber;
    while (number > 0) {
      const remainder = (number - 1) % 26;
      name = String.fromCharCode(65 + remainder) + name;
      number = Math.floor((number - 1) / 26);
    }
    return name;
  }

  async function ensureBudgetTransactionSheet(sheetId) {
    if (budgetTransactionSheetReadyId === sheetId) return;
    let titles = await sheetTitles(sheetId);
    if (!titles.includes(BUDGET_TRANSACTION_SHEET_NAME)) {
      try {
        await sheetsApiRequest(sheetId, ":batchUpdate", {
          method: "POST",
          body: JSON.stringify({
            requests: [{ addSheet: { properties: { title: BUDGET_TRANSACTION_SHEET_NAME } } }],
          }),
        });
      } catch (error) {
        titles = await sheetTitles(sheetId);
        if (!titles.includes(BUDGET_TRANSACTION_SHEET_NAME)) throw error;
      }
    }
    budgetTransactionSheetReadyId = sheetId;
  }

  function normalizeTransactionDate(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
      return date.toISOString().slice(0, 10);
    }
    const text = String(value ?? "").trim();
    const isoDate = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
    if (isoDate) {
      const normalized = `${isoDate[1]}-${String(Number(isoDate[2])).padStart(2, "0")}-${String(Number(isoDate[3])).padStart(2, "0")}`;
      const date = new Date(`${normalized}T00:00:00Z`);
      return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized ? "" : normalized;
    }
    const usDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (usDate) {
      return normalizeTransactionDate(`${usDate[3]}-${usDate[1]}-${usDate[2]}`);
    }
    const parsedDate = new Date(text);
    return Number.isNaN(parsedDate.getTime()) ? "" : parsedDate.toISOString().slice(0, 10);
  }

  function transactionDateSerial(value) {
    const date = normalizeTransactionDate(value);
    if (!date) throw new Error("Enter a valid transaction date.");
    const [year, month, day] = date.split("-").map(Number);
    return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
  }

  function transactionMonthParts(value) {
    const text = String(value ?? "").trim();
    const monthYear = /^(\d{1,2})-(\d{4})$/.exec(text);
    const yearMonth = /^(\d{4})-(\d{1,2})$/.exec(text);
    const month = monthYear ? Number(monthYear[1]) : yearMonth ? Number(yearMonth[2]) : NaN;
    const year = monthYear ? Number(monthYear[2]) : yearMonth ? Number(yearMonth[1]) : NaN;
    if (!Number.isSafeInteger(year) || year < 2023 ||
        !Number.isSafeInteger(month) || month < 1 || month > 12) return null;
    return { month, year, budgetMonth: `${String(month).padStart(2, "0")}-${year}` };
  }

  async function readSheetBudgetTransactions(sheetId) {
    const result = await sheetsRequest(
      sheetId,
      `'${BUDGET_TRANSACTION_SHEET_NAME}'!A:Z`,
      { method: "GET", querySuffix: "?valueRenderOption=UNFORMATTED_VALUE" }
    );
    const values = result.values || [];
    if (!values.length) {
      await sheetsRequest(
        sheetId,
        `'${BUDGET_TRANSACTION_SHEET_NAME}'!A1:${sheetColumnName(BUDGET_TRANSACTION_HEADERS.length)}`,
        {
          method: "PUT",
          body: JSON.stringify({ majorDimension: "ROWS", values: [BUDGET_TRANSACTION_HEADERS] }),
        }
      );
      return { transactions: [], rowCount: 1, headers: BUDGET_TRANSACTION_HEADERS };
    }

    const headers = values[0].map((cell) => String(cell).trim());
    const normalizeHeader = (value) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const expectedHeaders = BUDGET_TRANSACTION_HEADERS.map(normalizeHeader);
    if (headers.length !== expectedHeaders.length ||
        headers.some((header, index) => normalizeHeader(header) !== expectedHeaders[index])) {
      throw new Error(
        `${BUDGET_TRANSACTION_SHEET_NAME} must use these columns in order: ${BUDGET_TRANSACTION_HEADERS.join(", ")}.`
      );
    }
    const columns = {};
    BUDGET_TRANSACTION_HEADERS.forEach((field) => {
      const matches = headers
        .map((header, index) => ({ header, index }))
        .filter(({ header }) => normalizeHeader(header) === normalizeHeader(field));
      if (matches.length > 1) {
        throw new Error(`${BUDGET_TRANSACTION_SHEET_NAME} has duplicate "${field}" columns in row 1.`);
      }
      if (matches.length === 1) columns[field] = matches[0].index;
    });
    const missingHeaders = BUDGET_TRANSACTION_HEADERS.filter((field) => columns[field] == null);
    if (missingHeaders.length) {
      throw new Error(
        `${BUDGET_TRANSACTION_SHEET_NAME} is missing required columns in row 1: ${missingHeaders.join(", ")}. ` +
        `Found: ${headers.filter(Boolean).join(", ") || "(none)"}.`
      );
    }

    const rows = values.slice(1)
      .map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell ?? "").trim() !== ""));
    const transactions = rows.map(({ row, rowNumber }) => {
      const cell = (field) => row[columns[field]];
      const monthParts = transactionMonthParts(cell("budgetMonth"));
      const budgetId = parseBudgetGLInteger(cell("budgetId"));
      const itemCode = parseBudgetGLInteger(cell("itemCode"));
      const amount = parseBudgetAmount(cell("amount"));
      const creditGl = parseBudgetGLInteger(cell("creditGl"));
      const debitGl = parseBudgetGLInteger(cell("debitGl"));
      const txnDate = normalizeTransactionDate(cell("txnDate"));
      const transaction = {
        transactionId: `sheet-${rowNumber}`,
        sheetRow: rowNumber,
        budgetMonth: monthParts ? monthParts.budgetMonth : String(cell("budgetMonth") ?? "").trim(),
        itemCode,
        txnDate,
        txnDateValue: cell("txnDate"),
        itemName: String(cell("itemName") ?? "").trim(),
        description: String(cell("description") ?? "").trim(),
        amount,
        category: String(cell("category") ?? "").trim(),
        creditGl,
        debitGl,
        budgetId,
        createDate: String(cell("createDate") ?? "").trim(),
        year: monthParts ? monthParts.year : parseBudgetGLInteger(cell("year")),
        month: monthParts ? monthParts.month : parseBudgetGLInteger(cell("month")),
        synced: true,
      };
      if (!monthParts || !Number.isSafeInteger(budgetId) || budgetId < 1 ||
          !Number.isSafeInteger(itemCode) || itemCode < 1 ||
          !Number.isFinite(amount) || amount <= 0 ||
          !Number.isSafeInteger(creditGl) || creditGl < 1 ||
          !Number.isSafeInteger(debitGl) || debitGl < 1 ||
          !txnDate || !transaction.itemName || !transaction.category) {
        throw new Error(`The budget transaction on row ${rowNumber} contains invalid or missing data.`);
      }
      return transaction;
    });
    return { transactions, rowCount: values.length, headers };
  }

  function transactionSignature(transaction) {
    return JSON.stringify(BUDGET_TRANSACTION_HEADERS.map((field) => {
      if (field === "txnDate") return normalizeTransactionDate(transaction[field]);
      if (["amount"].includes(field)) return Number(transaction[field]);
      if (["itemCode", "creditGl", "debitGl", "budgetId", "year", "month"].includes(field)) {
        return Number(transaction[field]);
      }
      return String(transaction[field] ?? "").trim();
    }));
  }

  function buildBudgetTransactionValues(transactions, headers, minimumRowCount) {
    const normalizedHeaders = headers.map((header) => String(header).replace(/[^a-z0-9]/gi, "").toLowerCase());
    const values = [
      headers,
      ...transactions.map((transaction) => headers.map((header, index) => {
        const field = normalizedHeaders[index];
        switch (field) {
          case "budgetmonth": return transaction.budgetMonth;
          case "itemcode": return transaction.itemCode;
          case "txndate": return transaction.txnDateValue ?? transaction.txnDate;
          case "itemname": return transaction.itemName;
          case "description": return transaction.description;
          case "amount": return transaction.amount;
          case "category": return transaction.category;
          case "creditgl": return transaction.creditGl;
          case "debitgl": return transaction.debitGl;
          case "budgetid": return transaction.budgetId;
          case "createdate": return transaction.createDate;
          case "year": return transaction.year;
          case "month": return transaction.month;
          default: return "";
        }
      })),
    ];
    while (values.length < minimumRowCount) values.push(Array(headers.length).fill(""));
    return values;
  }

  function buildBudgetDeclarationValues(declarations, sheetHeaders, minimumRowCount) {
    const headers = [...sheetHeaders];
    const normalizeHeader = (value) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    if (!headers.some((name) => normalizeHeader(name) === "month")) headers.push("month");
    if (!headers.some((name) => normalizeHeader(name) === "itemtype") &&
        declarations.some((declaration) => declaration.itemType)) {
      headers.push("itemType");
    }
    const values = [
      headers,
      ...declarations.map((declaration) => headers.map((name) => {
        switch (normalizeHeader(name)) {
          case "budgetid": return declaration.budgetId;
          case "budgetmonth": return declaration.budgetMonth;
          case "itemcode": return declaration.itemCode;
          case "itemtype": return declaration.itemType || "";
          case "itemname": return declaration.itemName;
          case "glnumber": return declaration.glNumber ?? "";
          case "category":
          case "itemcategory": return declaration.category;
          case "expectedcost":
          case "expectedcode": return declaration.expectedCost;
          case "actualcost": return declaration.actualCost ?? "";
          case "year": return declaration.year;
          case "month": return declaration.month;
          default: return "";
        }
      })),
    ];
    while (values.length < minimumRowCount) values.push(Array(headers.length).fill(""));
    return values;
  }

  function validateBudgetDeclarations(declarations) {
    const ids = new Set();
    declarations.forEach((declaration) => {
      if (!Number.isSafeInteger(declaration.budgetId) || declaration.budgetId < 1) {
        throw new Error("Budget declaration IDs must be positive whole numbers.");
      }
      if (!Number.isSafeInteger(declaration.itemCode) || declaration.itemCode < 1) {
        throw new Error(`Budget declaration ${declaration.budgetId} has an invalid item code.`);
      }
      if (!String(declaration.itemName || "").trim()) {
        throw new Error(`Budget declaration ${declaration.budgetId} has a blank item name.`);
      }
      if (!String(declaration.category || "").trim()) {
        throw new Error(`Budget declaration ${declaration.budgetId} has a blank category.`);
      }
      if (!String(declaration.budgetMonth || "").trim()) {
        throw new Error(`Budget declaration ${declaration.budgetId} has a blank budget month.`);
      }
      if (declaration.glNumber != null &&
          (!Number.isSafeInteger(declaration.glNumber) || declaration.glNumber < 1)) {
        throw new Error(`Budget declaration ${declaration.budgetId} has an invalid GL number.`);
      }
      if (!Number.isFinite(declaration.expectedCost)) {
        throw new Error(`Budget declaration ${declaration.budgetId} has an invalid expected cost.`);
      }
      if (!Number.isSafeInteger(declaration.year) || declaration.year < 2023 ||
          !Number.isSafeInteger(declaration.month) || declaration.month < 1 || declaration.month > 12) {
        throw new Error(`Budget declaration ${declaration.budgetId} has an invalid month or year.`);
      }
      if (ids.has(declaration.budgetId)) {
        throw new Error(`Budget declarations has duplicate ID ${declaration.budgetId}.`);
      }
      ids.add(declaration.budgetId);
    });
  }

  async function readSheetBudgetDeclarations(sheetId) {
    const result = await sheetsRequest(
      sheetId,
      `'${BUDGET_DECLARATION_SHEET_NAME}'!A:Z`,
      { method: "GET", querySuffix: "?valueRenderOption=UNFORMATTED_VALUE" }
    );
    const values = result.values || [];
    if (!values.length) {
      const endColumn = String.fromCharCode(64 + BUDGET_DECLARATION_HEADERS.length);
      await sheetsRequest(sheetId, `'${BUDGET_DECLARATION_SHEET_NAME}'!A1:${endColumn}`, {
        method: "PUT",
        body: JSON.stringify({ majorDimension: "ROWS", values: [BUDGET_DECLARATION_HEADERS] }),
      });
      return { declarations: [], rowCount: 1, headers: BUDGET_DECLARATION_HEADERS };
    }

    const header = values[0].map((cell) => String(cell).trim());
    const normalizeHeader = (value) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    const aliases = {
      budgetId: ["budgetId"],
      budgetMonth: ["budgetMonth"],
      itemCode: ["itemCode"],
      itemType: ["itemType"],
      itemName: ["itemName"],
      glNumber: ["glNumber"],
      category: ["category", "itemCategory"],
      expectedCost: ["expectedCost", "expectedCode"],
      actualCost: ["actualCost"],
      year: ["year"],
      month: ["month"],
    };
    const columns = {};
    Object.entries(aliases).forEach(([field, names]) => {
      const matches = header
        .map((name, index) => ({ name, index, normalized: normalizeHeader(name) }))
        .filter((column) => names.some((alias) => normalizeHeader(alias) === column.normalized));
      if (matches.length > 1) {
        throw new Error(`${BUDGET_DECLARATION_SHEET_NAME} has duplicate columns for "${field}" in row 1.`);
      }
      if (matches.length === 1) columns[field] = matches[0].index;
    });
    const requiredFields = [
      "budgetId", "budgetMonth", "itemCode", "itemName", "glNumber",
      "category", "expectedCost", "year",
    ];
    const missingHeaders = requiredFields.filter((field) => columns[field] == null);
    if (missingHeaders.length) {
      throw new Error(
        `${BUDGET_DECLARATION_SHEET_NAME} is missing required columns in row 1: ${missingHeaders.join(", ")}. ` +
        `Found: ${header.filter(Boolean).join(", ") || "(none)"}.`
      );
    }
    const rows = values.slice(1)
      .map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(({ row }) => row.some((cell) => String(cell ?? "").trim() !== ""));
    const declarations = rows.map(({ row, rowNumber }) => {
      const cell = (field) => row[columns[field]];
      const budgetId = parseBudgetGLInteger(cell("budgetId"));
      const itemCode = parseBudgetGLInteger(cell("itemCode"));
      const itemType = columns.itemType == null ? "" : String(cell("itemType") ?? "").trim();
      const itemName = String(cell("itemName") ?? "").trim();
      const glNumberText = String(cell("glNumber") ?? "").trim();
      const glNumber = glNumberText ? parseBudgetGLInteger(glNumberText) : null;
      const expectedCost = parseBudgetAmount(cell("expectedCost"));
      const year = parseBudgetGLInteger(cell("year"));
      const budgetMonth = String(cell("budgetMonth") ?? "").trim();
      const explicitMonth = columns.month == null ? "" : String(cell("month") ?? "").trim();
      const isoMonthMatch = /^(\d{4})-(\d{1,2})$/.exec(budgetMonth);
      const numericMonthMatch = /^(\d{1,2})[/-](\d{4})$/.exec(budgetMonth);
      const parsedDate = new Date(budgetMonth);
      const parsedBudgetMonth = isoMonthMatch
        ? Number(isoMonthMatch[2])
        : numericMonthMatch
          ? Number(numericMonthMatch[1])
          : Number.isNaN(parsedDate.getTime()) ? NaN : parsedDate.getMonth() + 1;
      const month = explicitMonth ? parseBudgetGLInteger(explicitMonth) : parsedBudgetMonth;
      const normalizedBudgetMonth = Number.isSafeInteger(year) &&
        Number.isSafeInteger(month) && month >= 1 && month <= 12
        ? `${String(month).padStart(2, "0")}-${year}`
        : budgetMonth;
      const actualCost = columns.actualCost == null ? null : cell("actualCost") ?? "";
      const declaration = {
        budgetId,
        budgetMonth: normalizedBudgetMonth,
        itemCode,
        itemType,
        itemName,
        glNumber,
        category: String(cell("category") ?? "").trim(),
        expectedCost,
        actualCost,
        year,
        month,
        synced: true,
      };
      try {
        validateBudgetDeclarations([declaration]);
      } catch (error) {
        throw new Error(`${error.message} (row ${rowNumber})`);
      }
      return declaration;
    });
    validateBudgetDeclarations(declarations);
    return { declarations, rowCount: values.length, headers: header };
  }

  async function writeSheetBudgetDeclarations(sheetId, declarations, existingRowCount, sheetHeaders) {
    const values = buildBudgetDeclarationValues(declarations, sheetHeaders, existingRowCount);
    const endColumn = sheetColumnName(values[0].length);
    await sheetsRequest(sheetId, `'${BUDGET_DECLARATION_SHEET_NAME}'!A1:${endColumn}`, {
      method: "PUT",
      body: JSON.stringify({ majorDimension: "ROWS", values }),
    });
  }

  function getBudgetDeclarations() {
    return budgetDeclarations.map((declaration) => ({ ...declaration }));
  }

  function notifyBudgetDeclarations() {
    document.dispatchEvent(new CustomEvent("tracker:budget-declarations-changed", {
      detail: { declarations: getBudgetDeclarations() },
    }));
  }

  async function syncBudgetDeclarations() {
    await ensureBudgetDeclarationSheet(googleSheetId);
    const sheet = await readSheetBudgetDeclarations(googleSheetId);
    const blockedDeletions = sheet.declarations.filter((declaration) =>
      deletedBudgetDeclarationIds.has(declaration.budgetId) &&
      declaration.actualCost != null &&
      String(declaration.actualCost).trim() !== "" &&
      parseBudgetAmount(declaration.actualCost) !== 0);
    if (blockedDeletions.length) {
      blockedDeletions.forEach((declaration) => deletedBudgetDeclarationIds.delete(declaration.budgetId));
      budgetDeclarations = [
        ...budgetDeclarations.filter((declaration) =>
          !blockedDeletions.some((blocked) => blocked.budgetId === declaration.budgetId)),
        ...blockedDeletions,
      ].sort((first, second) => first.budgetId - second.budgetId);
      await store.setDeletedBudgetDeclarationIds([...deletedBudgetDeclarationIds]);
      await store.setBudgetDeclarations(budgetDeclarations);
      notifyBudgetDeclarations();
      const ids = blockedDeletions.map((declaration) => declaration.budgetId).join(", ");
      throw new Error(`Budget declaration ${ids} could not be deleted because its actual cost is not zero or blank.`);
    }
    const declarationsById = new Map(sheet.declarations
      .filter((declaration) => !deletedBudgetDeclarationIds.has(declaration.budgetId))
      .map((declaration) => [declaration.budgetId, declaration]));
    let maxId = Math.max(
      0,
      ...sheet.declarations.map((declaration) => declaration.budgetId),
      ...budgetDeclarations.map((declaration) => declaration.budgetId)
    );
    let needsWrite = false;
    const localDeclarations = [];
    budgetDeclarations.forEach((storedDeclaration) => {
      if (deletedBudgetDeclarationIds.has(storedDeclaration.budgetId)) return;
      let declaration = storedDeclaration;
      if (declaration.isNew && declarationsById.has(declaration.budgetId)) {
        if (maxId >= Number.MAX_SAFE_INTEGER) {
          throw new Error("No more safe numeric budget IDs are available.");
        }
        declaration = { ...declaration, budgetId: ++maxId };
      }
      const remote = declarationsById.get(declaration.budgetId);
      if (remote && remote.actualCost != null) {
        declaration = { ...declaration, actualCost: remote.actualCost };
      }
      localDeclarations.push(declaration);
      if (declaration.synced && remote) declarationsById.set(declaration.budgetId, remote);
      else {
        declarationsById.set(declaration.budgetId, { ...declaration, synced: false });
        needsWrite = true;
      }
    });
    const mergedDeclarations = [...declarationsById.values()]
      .sort((first, second) => first.budgetId - second.budgetId);
    validateBudgetDeclarations(mergedDeclarations);
    budgetDeclarations = localDeclarations;
    await store.setBudgetDeclarations(budgetDeclarations);
    if (needsWrite || mergedDeclarations.length !== sheet.declarations.length) {
      await writeSheetBudgetDeclarations(
        googleSheetId, mergedDeclarations, sheet.rowCount, sheet.headers
      );
    }
    budgetDeclarations = mergedDeclarations.map((declaration) => ({
      ...declaration,
      synced: true,
      isNew: false,
    }));
    deletedBudgetDeclarationIds.clear();
    await store.setDeletedBudgetDeclarationIds([]);
    await store.setBudgetDeclarations(budgetDeclarations);
    notifyBudgetDeclarations();
    return getBudgetDeclarations();
  }

  async function loadBudgetDeclarations() {
    budgetDeclarations = await store.getBudgetDeclarations();
    validateBudgetDeclarations(budgetDeclarations);
    if (googleSheetId && sheetsReady) return syncBudgetDeclarations();
    return getBudgetDeclarations();
  }

  function getBudgetTransactions() {
    return budgetTransactions.map((transaction) => ({ ...transaction }));
  }

  function notifyBudgetTransactions() {
    document.dispatchEvent(new CustomEvent("tracker:budget-transactions-changed", {
      detail: { transactions: getBudgetTransactions() },
    }));
  }

  function normalizeStoredBudgetTransactions(transactions) {
    return transactions.map((transaction, index) => {
      const oldRow = typeof transaction.transactionId === "number"
        ? transaction.transactionId
        : Number(transaction.sheetRow) || null;
      const transactionId = transaction.transactionId == null
        ? oldRow ? `sheet-${oldRow}` : `local-legacy-${index}-${Date.now()}`
        : typeof transaction.transactionId === "number"
          ? `sheet-${transaction.transactionId}`
          : String(transaction.transactionId);
      return {
        ...transaction,
        transactionId,
        sheetRow: transaction.sheetRow == null ? oldRow : Number(transaction.sheetRow) || null,
      };
    });
  }

  async function loadBudgetTransactions() {
    budgetTransactions = normalizeStoredBudgetTransactions(await store.getBudgetTransactions());
    budgetTransactionPendingChanges = await store.getBudgetTransactionPendingChanges();
    if (!googleSheetId || !sheetsReady) {
      await store.setBudgetTransactions(budgetTransactions);
      return getBudgetTransactions();
    }
    if (budgetTransactionPendingChanges.length) {
      await syncBudgetTransactionChanges();
      return getBudgetTransactions();
    }
    await ensureBudgetTransactionSheet(googleSheetId);
    const sheet = await readSheetBudgetTransactions(googleSheetId);
    budgetTransactions = sheet.transactions;
    await store.setBudgetTransactions(budgetTransactions);
    notifyBudgetTransactions();
    return getBudgetTransactions();
  }

  function validateTransactionDate(value) {
    const normalized = normalizeTransactionDate(value);
    if (!normalized || normalized !== String(value ?? "").trim()) {
      throw new Error("Enter a valid transaction date.");
    }
    return normalized;
  }

  function budgetTransactionGLAccounts(category) {
    const categoryKey = String(category || "").toLowerCase().replace(/[^a-z]/g, "");
    const categories = categoryKey === "asset" ? ["Owners Equity", "Asset"] : ["Asset"];
    return [...new Map(categories.flatMap((glCategory) =>
      budgetItemGLAccounts(glCategory)).map((account) =>
      [Number(account.accountNumber), account])).values()];
  }

  function transactionFromInput(input, declaration, existingTransaction) {
    const monthParts = transactionMonthParts(input.budgetMonth);
    if (!monthParts || monthParts.budgetMonth !== String(input.budgetMonth || "")) {
      throw new Error("Select a valid budget month.");
    }
    if (declaration.budgetMonth !== monthParts.budgetMonth) {
      throw new Error("Select a budget item declared for the selected budget month.");
    }
    const txnDate = validateTransactionDate(input.txnDate);
    const description = String(input.description ?? "").trim();
    if (!description) throw new Error("Enter a transaction description.");
    const amountText = String(input.amount ?? "").trim();
    const amount = amountText === "" ? NaN : Number(amountText);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Enter an amount greater than zero.");
    }
    const categoryKey = String(declaration.category || "").toLowerCase().replace(/[^a-z]/g, "");
    if (!["asset", "liability", "expense", "income", "ownersequity"].includes(categoryKey)) {
      throw new Error("The selected budget declaration has an unsupported category.");
    }
    const selectedGLNumber = parseBudgetGLInteger(input.glNumber);
    const glAccounts = budgetTransactionGLAccounts(declaration.category);
    const selectedAccount = glAccounts.find((account) => account.accountNumber === selectedGLNumber);
    if (!selectedAccount) throw new Error("Select a valid GL account for this budget item category.");
    const itemGLNumber = Number(declaration.glNumber);
    if (!Number.isSafeInteger(itemGLNumber) || itemGLNumber < 1) {
      throw new Error("The selected budget declaration does not have a valid budget GL number.");
    }
    const isDebitCategory = categoryKey === "asset" || categoryKey === "expense";
    return {
      transactionId: existingTransaction ? existingTransaction.transactionId : null,
      sheetRow: existingTransaction ? existingTransaction.sheetRow : null,
      budgetMonth: monthParts.budgetMonth,
      itemCode: declaration.itemCode,
      txnDate,
      itemName: declaration.itemName,
      description,
      amount,
      category: declaration.category,
      creditGl: isDebitCategory ? selectedGLNumber : itemGLNumber,
      debitGl: isDebitCategory ? itemGLNumber : selectedGLNumber,
      txnDateValue: existingTransaction && typeof existingTransaction.txnDateValue === "number"
        ? transactionDateSerial(txnDate)
        : existingTransaction ? txnDate : null,
      budgetId: declaration.budgetId,
      createDate: existingTransaction ? existingTransaction.createDate : new Date().toISOString(),
      year: monthParts.year,
      month: monthParts.month,
      synced: false,
    };
  }

  function reconcileDeclarationActualCosts(declarations, transactions, affectedBudgetIds) {
    const actualByBudgetId = new Map();
    transactions.forEach((transaction) => {
      const actualCost = (actualByBudgetId.get(transaction.budgetId) || 0) + transaction.amount;
      if (!Number.isFinite(actualCost) || actualCost < 0) {
        throw new Error(`Budget transactions for declaration ${transaction.budgetId} have an invalid total.`);
      }
      actualByBudgetId.set(transaction.budgetId, actualCost);
    });
    const updatedDeclarations = declarations.map((declaration) => {
      if (!affectedBudgetIds.has(declaration.budgetId)) return declaration;
      const actualCost = actualByBudgetId.get(declaration.budgetId) || 0;
      return { ...declaration, actualCost, synced: true, isNew: false };
    });
    affectedBudgetIds.forEach((budgetId) => {
      if (!updatedDeclarations.some((declaration) => declaration.budgetId === budgetId)) {
        throw new Error(`Budget declaration ${budgetId} could not be found to update its actual cost.`);
      }
    });
    return updatedDeclarations;
  }

  function createBudgetTransactionId() {
    const id = typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return `local-${id}`;
  }

  function pendingTransactionIndex(transactions, expectedTransaction) {
    const signature = transactionSignature(expectedTransaction);
    const matching = transactions
      .map((transaction, index) => ({ transaction, index }))
      .filter(({ transaction }) => transactionSignature(transaction) === signature);
    const expectedRow = Number(expectedTransaction.sheetRow) ||
      Number(/^sheet-(\d+)$/.exec(String(expectedTransaction.transactionId || ""))?.[1]);
    const rowMatch = matching.find(({ transaction }) => transaction.sheetRow === expectedRow);
    if (rowMatch) return rowMatch.index;
    if (matching.length === 1) return matching[0].index;
    if (matching.length > 1) {
      throw new Error("A pending transaction matches multiple Google Sheets rows. Resolve the duplicate rows before syncing.");
    }
    return -1;
  }

  async function syncBudgetTransactionChanges() {
    if (budgetTransactionSyncPromise) return budgetTransactionSyncPromise;
    budgetTransactionSyncPromise = (async () => {
      if (!googleSheetId || !sheetsReady || !budgetTransactionPendingChanges.length) return false;
      await Promise.all([
        ensureBudgetTransactionSheet(googleSheetId),
        ensureBudgetDeclarationSheet(googleSheetId),
      ]);
      const [transactionSheet, declarationSheet] = await Promise.all([
        readSheetBudgetTransactions(googleSheetId),
        readSheetBudgetDeclarations(googleSheetId),
      ]);
      if (!declarationSheet.headers.some((header) =>
        String(header).replace(/[^a-z0-9]/gi, "").toLowerCase() === "actualcost")) {
        throw new Error("The budget sheet is missing the actualCost column required to update transaction totals.");
      }

      const nextTransactions = transactionSheet.transactions.slice();
      const locallyKnownTransactions = normalizeStoredBudgetTransactions(
        await store.getBudgetTransactions()
      );
      const declarations = declarationSheet.declarations.slice();
      const affectedBudgetIds = new Set();
      const pendingChanges = budgetTransactionPendingChanges.slice();

      for (const change of pendingChanges) {
        if (change.action === "create") {
          const matches = nextTransactions.filter((transaction) =>
            transactionSignature(transaction) === transactionSignature(change.transaction));
          if (matches.length > 1) {
            throw new Error("A queued transaction matches multiple Google Sheets rows. Resolve the duplicate rows before syncing.");
          }
          if (matches.length === 1) {
            matches[0].transactionId = change.transactionId;
          } else {
            nextTransactions.push({ ...change.transaction, sheetRow: null });
          }
          affectedBudgetIds.add(change.transaction.budgetId);
          continue;
        }

        const expected = change.expectedTransaction;
        let index = pendingTransactionIndex(nextTransactions, expected);
        if (change.action === "delete") {
          const expectedRow = Number(expected.sheetRow) ||
            Number(/^sheet-(\d+)$/.exec(String(expected.transactionId || ""))?.[1]);
          const rowAtExpectedPosition = nextTransactions.find((transaction) =>
            transaction.sheetRow === expectedRow);
          const knownShiftedTransaction = rowAtExpectedPosition &&
            locallyKnownTransactions.some((transaction) =>
              Number(transaction.sheetRow) > expectedRow &&
              transactionSignature(transaction) === transactionSignature(rowAtExpectedPosition));
          if (index < 0 && rowAtExpectedPosition && !knownShiftedTransaction) {
            throw new Error("A transaction row changed in Google Sheets before its queued deletion could sync.");
          }
          if (index >= 0) nextTransactions.splice(index, 1);
          affectedBudgetIds.add(expected.budgetId);
          continue;
        }

        if (index < 0) {
          const alreadyUpdated = nextTransactions.filter((transaction) =>
            transactionSignature(transaction) === transactionSignature(change.transaction));
          if (alreadyUpdated.length !== 1) {
            throw new Error("A transaction changed in Google Sheets before its queued edit could sync. Reload the sheet and resolve the conflict.");
          }
          alreadyUpdated[0].transactionId = change.transactionId;
          affectedBudgetIds.add(expected.budgetId);
          affectedBudgetIds.add(change.transaction.budgetId);
          continue;
        }

        const previous = nextTransactions[index];
        nextTransactions[index] = {
          ...change.transaction,
          transactionId: change.transactionId,
          sheetRow: previous.sheetRow,
        };
        affectedBudgetIds.add(previous.budgetId);
        affectedBudgetIds.add(change.transaction.budgetId);
      }

      const nextDeclarations = reconcileDeclarationActualCosts(
        declarations, nextTransactions, affectedBudgetIds
      );
      const transactionValues = buildBudgetTransactionValues(
        nextTransactions,
        transactionSheet.headers,
        Math.max(transactionSheet.rowCount, nextTransactions.length + 1)
      );
      const declarationValues = buildBudgetDeclarationValues(
        nextDeclarations,
        declarationSheet.headers,
        declarationSheet.rowCount
      );
      const transactionRange = `'${BUDGET_TRANSACTION_SHEET_NAME}'!A1:${sheetColumnName(transactionValues[0].length)}${transactionValues.length}`;
      const declarationRange = `'${BUDGET_DECLARATION_SHEET_NAME}'!A1:${sheetColumnName(declarationValues[0].length)}${declarationValues.length}`;
      await sheetsApiRequest(googleSheetId, "/values:batchUpdate", {
        method: "POST",
        body: JSON.stringify({
          valueInputOption: "RAW",
          data: [
            { range: transactionRange, majorDimension: "ROWS", values: transactionValues },
            { range: declarationRange, majorDimension: "ROWS", values: declarationValues },
          ],
        }),
      });

      const syncedTransactions = nextTransactions.map((transaction, index) => ({
        ...transaction,
        sheetRow: index + 2,
        synced: true,
      }));
      const syncedDeclarations = nextDeclarations.map((declaration) => ({
        ...declaration,
        synced: true,
        isNew: false,
      }));
      await store.setBudgetTransactionState(syncedTransactions, [], syncedDeclarations);
      budgetTransactions = syncedTransactions;
      budgetTransactionPendingChanges = [];
      budgetDeclarations = syncedDeclarations;
      notifyBudgetTransactions();
      notifyBudgetDeclarations();
      return true;
    })();
    try {
      return await budgetTransactionSyncPromise;
    } finally {
      budgetTransactionSyncPromise = null;
    }
  }

  async function mutateBudgetTransaction(action, input) {
    if (budgetTransactionMutationInProgress) {
      throw new Error("Another budget transaction change is already in progress. Try again when it finishes.");
    }
    budgetTransactionMutationInProgress = true;
    try {
      budgetGLAccounts = await store.getBudgetGLAccounts();
      budgetDeclarations = await store.getBudgetDeclarations();
      validateBudgetDeclarations(budgetDeclarations);
      budgetTransactions = normalizeStoredBudgetTransactions(await store.getBudgetTransactions());
      budgetTransactionPendingChanges = await store.getBudgetTransactionPendingChanges();
      const editing = action !== "create";
      const transactionId = editing ? String(input.transactionId) : null;
      const transactionIndex = editing
        ? budgetTransactions.findIndex((transaction) =>
          String(transaction.transactionId) === transactionId)
        : -1;
      if (editing && transactionIndex < 0) {
        throw new Error("This budget transaction could not be found. Reload the page and try again.");
      }
      const existingTransaction = editing ? budgetTransactions[transactionIndex] : null;
      if (editing && (!input.expectedTransaction ||
          transactionSignature(existingTransaction) !== transactionSignature(input.expectedTransaction))) {
        throw new Error("This budget transaction changed on this device. Reload the page before editing it.");
      }

      const nextTransactions = budgetTransactions.slice();
      const nextPendingChanges = budgetTransactionPendingChanges.slice();
      const affectedBudgetIds = new Set();
      let updatedTransaction = null;
      const pendingIndex = editing
        ? nextPendingChanges.findIndex((change) => String(change.transactionId) === transactionId)
        : -1;
      const existingPending = pendingIndex >= 0 ? nextPendingChanges[pendingIndex] : null;

      if (action === "delete") {
        nextTransactions.splice(transactionIndex, 1);
        affectedBudgetIds.add(existingTransaction.budgetId);
        if (existingPending && existingPending.action === "create") {
          nextPendingChanges.splice(pendingIndex, 1);
        } else {
          const expectedTransaction = existingPending
            ? existingPending.expectedTransaction
            : existingTransaction;
          const deletion = {
            action: "delete",
            transactionId,
            expectedTransaction,
          };
          if (pendingIndex >= 0) nextPendingChanges[pendingIndex] = deletion;
          else nextPendingChanges.push(deletion);
        }
      } else {
        const budgetId = Number(input.budgetId);
        const monthParts = transactionMonthParts(input.budgetMonth);
        const declaration = budgetDeclarations.find((item) =>
          item.budgetId === budgetId && monthParts &&
          item.budgetMonth === monthParts.budgetMonth);
        if (!declaration) {
          throw new Error("Select a valid budget declaration for the selected budget month.");
        }
        updatedTransaction = transactionFromInput(input, declaration, existingTransaction);
        if (!existingTransaction) {
          updatedTransaction.transactionId = createBudgetTransactionId();
          updatedTransaction.txnDateValue = budgetTransactions[0] &&
            typeof budgetTransactions[0].txnDateValue === "number"
            ? transactionDateSerial(updatedTransaction.txnDate)
            : updatedTransaction.txnDate;
        }
        if (existingTransaction) affectedBudgetIds.add(existingTransaction.budgetId);
        affectedBudgetIds.add(updatedTransaction.budgetId);
        if (existingTransaction) nextTransactions[transactionIndex] = updatedTransaction;
        else nextTransactions.push(updatedTransaction);

        if (existingPending && existingPending.action === "create") {
          nextPendingChanges[pendingIndex] = {
            ...existingPending,
            transaction: updatedTransaction,
          };
        } else {
          const expectedTransaction = existingPending
            ? existingPending.expectedTransaction
            : existingTransaction;
          const update = {
            action: existingTransaction ? "update" : "create",
            transactionId: updatedTransaction.transactionId,
            ...(existingTransaction ? { expectedTransaction } : {}),
            transaction: updatedTransaction,
          };
          if (pendingIndex >= 0) nextPendingChanges[pendingIndex] = update;
          else nextPendingChanges.push(update);
        }
      }

      const nextDeclarations = reconcileDeclarationActualCosts(
        budgetDeclarations, nextTransactions, affectedBudgetIds
      );
      await store.setBudgetTransactionState(
        nextTransactions, nextPendingChanges, nextDeclarations
      );
      budgetTransactions = nextTransactions;
      budgetTransactionPendingChanges = nextPendingChanges;
      budgetDeclarations = nextDeclarations;
      notifyBudgetTransactions();
      notifyBudgetDeclarations();

      let synced = false;
      let syncError = null;
      if (googleSheetId && sheetsReady && budgetTransactionPendingChanges.length) {
        try {
          synced = await syncBudgetTransactionChanges();
        } catch (error) {
          syncError = error;
          console.error("Budget transaction sync failed:", error);
        }
      }
      if (action === "delete") return {
        deleted: true,
        synced,
        queued: budgetTransactionPendingChanges.length > 0,
        error: syncError,
      };
      return {
        transaction: budgetTransactions.find((transaction) =>
          String(transaction.transactionId) === String(updatedTransaction.transactionId)) || updatedTransaction,
        synced,
        queued: budgetTransactionPendingChanges.length > 0,
        error: syncError,
      };
    } finally {
      budgetTransactionMutationInProgress = false;
    }
  }

  function saveBudgetTransaction(input) {
    return mutateBudgetTransaction(input.transactionId == null ? "create" : "edit", input);
  }

  function deleteBudgetTransaction(input) {
    return mutateBudgetTransaction("delete", input);
  }

  function previewBudgetDeclarationId() {
    const maxId = budgetDeclarations.reduce((max, declaration) =>
      Math.max(max, declaration.budgetId), 0);
    if (maxId >= Number.MAX_SAFE_INTEGER) throw new Error("No more safe numeric budget IDs are available.");
    return maxId + 1;
  }

  async function saveBudgetDeclaration(input) {
    let previousSyncError = null;
    if (googleSheetId && sheetsReady) {
      try {
        await syncBudgetDeclarations();
      } catch (error) {
        previousSyncError = error;
        budgetDeclarations = await store.getBudgetDeclarations();
      }
    } else {
      budgetDeclarations = await store.getBudgetDeclarations();
    }

    const editing = input.budgetId !== "" && input.budgetId != null;
    const budgetId = editing ? Number(input.budgetId) : previewBudgetDeclarationId();
    if (!Number.isSafeInteger(budgetId) || budgetId < 1) {
      throw new Error("The selected budget ID is invalid.");
    }
    const existing = editing
      ? budgetDeclarations.find((declaration) => declaration.budgetId === budgetId)
      : null;
    if (editing && !existing) throw new Error("The selected budget declaration could not be found.");

    const itemCode = Number(input.itemCode);
    const item = budgetItems.find((budgetItem) => budgetItem.itemCode === itemCode);
    if (!item) throw new Error("Select a valid budget item.");
    const monthMatch = /^(\d{2})-(\d{4})$/.exec(String(input.selectedMonth || ""));
    if (!monthMatch) throw new Error("Select a valid budget month.");
    const month = Number(monthMatch[1]);
    const year = Number(monthMatch[2]);
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const selectedMonth = new Date(year, month - 1, 1);
    const isBeyondNextMonth = selectedMonth > nextMonth;
    if (year < 2023 || month < 1 || month > 12 || isBeyondNextMonth) {
      throw new Error("Choose a budget month from January 2023 through next month.");
    }
    const expectedCostText = String(input.expectedCost ?? "").trim();
    const expectedCost = expectedCostText === "" ? NaN : Number(expectedCostText);
    if (!Number.isFinite(expectedCost)) throw new Error("Enter a valid number for expected cost.");
    const budgetMonth = `${String(month).padStart(2, "0")}-${year}`;
    const duplicate = budgetDeclarations.find((declaration) =>
      declaration.budgetId !== budgetId &&
      declaration.budgetMonth === budgetMonth &&
      declaration.itemCode === item.itemCode);
    if (duplicate) {
      throw new Error(`${item.itemName} is already declared for ${budgetMonth}. Each budget item can only be declared once per month.`);
    }
    const declaration = {
      budgetId,
      budgetMonth,
      itemCode: item.itemCode,
      itemType: item.itemType || "",
      itemName: item.itemName,
      glNumber: getBudgetItemGLNumber(item),
      category: item.itemCategory,
      expectedCost,
      actualCost: existing && existing.actualCost != null ? existing.actualCost : null,
      year,
      month,
      synced: false,
      isNew: existing ? Boolean(existing.isNew) : true,
    };
    const nextDeclarations = existing
      ? budgetDeclarations.map((current) => current.budgetId === budgetId ? declaration : current)
      : [...budgetDeclarations, declaration];
    validateBudgetDeclarations(nextDeclarations);
    budgetDeclarations = nextDeclarations;
    await store.setBudgetDeclarations(budgetDeclarations);

    if (!googleSheetId || !sheetsReady) return { declaration: { ...declaration }, synced: false };
    try {
      const syncedDeclarations = await syncBudgetDeclarations();
      const syncedDeclaration = syncedDeclarations.find((current) =>
        current.budgetMonth === budgetMonth &&
        current.itemCode === item.itemCode &&
        current.expectedCost === expectedCost);
      return { declaration: syncedDeclaration || { ...declaration }, synced: true };
    } catch (error) {
      return {
        declaration: { ...declaration },
        synced: false,
        error: previousSyncError || error,
      };
    }
  }

  async function deleteBudgetDeclaration(budgetId) {
    if (googleSheetId) {
      if (!sheetsReady) {
        throw new Error("Reconnect to Google Sheets before deleting a budget declaration so its actual cost can be verified.");
      }
      try {
        await syncBudgetDeclarations();
      } catch (error) {
        throw new Error(`Could not verify the budget declaration. Nothing was deleted: ${error.message}`);
      }
    } else {
      budgetDeclarations = await store.getBudgetDeclarations();
    }

    const normalizedId = Number(budgetId);
    const declaration = budgetDeclarations.find((item) => item.budgetId === normalizedId);
    if (!declaration) throw new Error("The selected budget declaration could not be found.");
    const actualText = declaration.actualCost == null ? "" : String(declaration.actualCost).trim();
    const actualCost = actualText === "" ? 0 : parseBudgetAmount(actualText);
    if (!Number.isFinite(actualCost) || actualCost !== 0) {
      throw new Error("Only declarations with an actual cost of zero or blank can be deleted.");
    }

    deletedBudgetDeclarationIds.add(normalizedId);
    budgetDeclarations = budgetDeclarations.filter((item) => item.budgetId !== normalizedId);
    await store.setDeletedBudgetDeclarationIds([...deletedBudgetDeclarationIds]);
    await store.setBudgetDeclarations(budgetDeclarations);
    notifyBudgetDeclarations();

    if (!googleSheetId || !sheetsReady) return { synced: false };
    try {
      await syncBudgetDeclarations();
      return { synced: true };
    } catch (error) {
      return { synced: false, error };
    }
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
    budgetGLAccounts = await store.getBudgetGLAccounts();
    budgetTransactions = await store.getBudgetTransactions();
    budgetTransactionPendingChanges = await store.getBudgetTransactionPendingChanges();
    deletedBudgetGLAccountIds = new Set(await store.getDeletedBudgetGLAccountIds());
    deletedBudgetItemCodes = new Set(await store.getDeletedBudgetItemCodes());
    deletedBudgetDeclarationIds = new Set(await store.getDeletedBudgetDeclarationIds());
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
          if (changes.budgetGLAccounts) {
            budgetGLAccounts = Array.isArray(changes.budgetGLAccounts.newValue)
              ? changes.budgetGLAccounts.newValue
              : [];
            notifyBudgetGLAccounts();
          }
          if (changes.deletedBudgetGLAccountIds) {
            deletedBudgetGLAccountIds = new Set(changes.deletedBudgetGLAccountIds.newValue || []);
          }
          if (changes.deletedBudgetItemCodes) {
            deletedBudgetItemCodes = new Set(changes.deletedBudgetItemCodes.newValue || []);
          }
          if (changes.budgetItems) {
            budgetItems = Array.isArray(changes.budgetItems.newValue)
              ? changes.budgetItems.newValue
              : [];
            notifyBudgetItems();
          }
          if (changes.deletedBudgetDeclarationIds) {
            deletedBudgetDeclarationIds = new Set(changes.deletedBudgetDeclarationIds.newValue || []);
          }
          if (changes.budgetDeclarations) {
            budgetDeclarations = Array.isArray(changes.budgetDeclarations.newValue)
              ? changes.budgetDeclarations.newValue
              : [];
            notifyBudgetDeclarations();
          }
          if (changes.budgetTransactions) {
            budgetTransactions = Array.isArray(changes.budgetTransactions.newValue)
              ? changes.budgetTransactions.newValue
              : [];
            notifyBudgetTransactions();
          }
          if (changes.budgetTransactionPendingChanges) {
            budgetTransactionPendingChanges = Array.isArray(changes.budgetTransactionPendingChanges.newValue)
              ? changes.budgetTransactionPendingChanges.newValue
              : [];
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

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const currentTabMenu = event.target.closest("details.tab-menu");
    const currentTaskMenu = event.target.closest(".task-row-menu");
    document.querySelectorAll("details.tab-menu[open]").forEach((menu) => {
      if (menu !== currentTabMenu) menu.open = false;
    });
    document.querySelectorAll(".task-row-menu[open]").forEach((menu) => {
      if (menu !== currentTaskMenu) menu.open = false;
    });
  });

  return {
    STATUSES, GL_CATEGORIES, BUDGET_ITEM_CATEGORIES, BUDGET_ITEM_TYPES, $, fmt, today, addDays, weekStart, monthStart, monthEnd, shiftMonth,
    nextTaskId, assignNumericTaskIds, updatePagination,
    pretty, dayCount, esc, isOverdue, badge, toast, download,
    init, subscribe, getTasks: () => tasks.slice(), saveTasks, refreshTasks,
    loadTaskNotes, getTaskNotesForTask: (taskId) =>
      taskNotes.filter((note) => !note.deleted && String(note.taskId) === String(taskId)),
    hasTaskNotes: (taskId) => taskNotes.some((note) =>
      !note.deleted && String(note.taskId) === String(taskId)),
    addTaskNote, updateTaskNote, deleteTaskNote,
    loadExpenseEntries, getExpenseEntries, saveExpenseEntry, importExpenseEntries, deleteExpenseEntry,
    loadBudgetGLAccounts, getBudgetGLAccounts, previewBudgetGLAccount, saveBudgetGLAccount,
    deleteBudgetGLAccount,
    loadBudgetItems, getBudgetItems,
    getBudgetItemGLNumber,
    getBudgetItemGLAccounts: (category) => budgetItemGLAccounts(category).map((account) => ({ ...account })),
    getBudgetTransactionGLAccounts: (category) =>
      budgetTransactionGLAccounts(category).map((account) => ({ ...account })),
    previewBudgetItemCode, saveBudgetItem, deleteBudgetItem,
    loadBudgetDeclarations, getBudgetDeclarations,
    previewBudgetDeclarationId, saveBudgetDeclaration, deleteBudgetDeclaration,
    loadBudgetTransactions, getBudgetTransactions, saveBudgetTransaction, deleteBudgetTransaction,
    setLockEnabled, isLockEnabled: () => lockEnabled,
    changeLockPassword, updatePasswordHint,
    getPasswordHint: () => lockConfig && lockConfig.hint || "",
    isGoogleSheetsReady: () => Boolean(googleSheetId && sheetsReady),
  };
})();
