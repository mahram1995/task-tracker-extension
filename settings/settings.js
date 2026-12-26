"use strict";

(async function initSettingsPage() {
  await TaskTracker.init();
  const lockToggleForm = document.getElementById("lock-toggle-form");
  const lockToggleStatus = document.getElementById("lock-toggle-status");
  const lockToggleButton = document.getElementById("lock-toggle-button");
  const lockStateDescription = document.getElementById("lock-state-description");
  const renderLockState = () => {
    const enabled = TaskTracker.isLockEnabled();
    lockStateDescription.textContent = enabled
      ? "Password lock is on. It locks after 5 minutes of inactivity."
      : "Password lock is off. The tracker will not ask for a password.";
    lockToggleButton.textContent = enabled ? "Turn off password lock" : "Turn on password lock";
    lockToggleButton.className = enabled ? "ghost" : "primary";
  };
  renderLockState();
  document.addEventListener("tracker:lock-state-change", renderLockState);
  lockToggleForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = document.getElementById("lock-toggle-password").value;
    const enableLock = !TaskTracker.isLockEnabled();
    lockToggleButton.disabled = true;
    lockToggleStatus.hidden = true;
    try {
      await TaskTracker.setLockEnabled(password, enableLock);
      lockToggleStatus.textContent = enableLock
        ? "Password lock enabled. Your existing password is unchanged."
        : "Password lock disabled. Your password is saved and unchanged.";
      lockToggleStatus.className = "password-success";
      lockToggleForm.reset();
    } catch (error) {
      lockToggleStatus.textContent = error.message;
      lockToggleStatus.className = "error";
    } finally {
      lockToggleStatus.hidden = false;
      lockToggleButton.disabled = false;
    }
  });

  const form = document.getElementById("change-password-form");
  const status = document.getElementById("password-status");
  const hintForm = document.getElementById("update-password-hint-form");
  const hintStatus = document.getElementById("hint-status");
  document.getElementById("password-hint").value = TaskTracker.getPasswordHint();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currentPassword = document.getElementById("current-password").value;
    const newPassword = document.getElementById("new-password").value;
    const confirmPassword = document.getElementById("confirm-new-password").value;
    status.hidden = true;
    if (newPassword !== confirmPassword) {
      status.textContent = "The new passwords do not match.";
      status.className = "error";
      status.hidden = false;
      return;
    }

    const submitButton = form.querySelector("button[type=submit]");
    submitButton.disabled = true;
    try {
      await TaskTracker.changeLockPassword(currentPassword, newPassword);
      status.textContent = "Password changed successfully.";
      status.className = "password-success";
      form.reset();
    } catch (error) {
      status.textContent = error.message;
      status.className = "error";
    } finally {
      status.hidden = false;
      submitButton.disabled = false;
    }
  });
  hintForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currentPassword = document.getElementById("hint-current-password").value;
    const hint = document.getElementById("password-hint").value;
    const submitButton = hintForm.querySelector("button[type=submit]");
    submitButton.disabled = true;
    hintStatus.hidden = true;
    try {
      await TaskTracker.updatePasswordHint(currentPassword, hint);
      hintStatus.textContent = hint.trim() ? "Password hint saved." : "Password hint removed.";
      hintStatus.className = "password-success";
      hintForm.reset();
      document.getElementById("password-hint").value = TaskTracker.getPasswordHint();
    } catch (error) {
      hintStatus.textContent = error.message;
      hintStatus.className = "error";
    } finally {
      hintStatus.hidden = false;
      submitButton.disabled = false;
    }
  });
})();
