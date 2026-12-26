"use strict";

(async function initSettingsPage() {
  await TaskTracker.init();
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
