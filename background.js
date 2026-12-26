// Clicking the toolbar icon opens the tracker in a tab (or focuses it if already open).
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("app.html");
  const urls = [
    url,
    ...[
      "dashboard/dashboard.html",
      "tasks/tasks.html",
      "tasks/details.html",
      "reports/reports.html",
      "expenses/expenses.html",
      "settings/settings.html",
      "budget/budget-dashboard/budget-dashboard.html",
      "budget/budget-gl-account/budget-gl-account.html",
      "budget/budget-item/budget-item.html",
      "budget/budget-declaration/budget-declaration.html",
      "budget/budget-transaction/budget-transaction.html"
    ].map((page) => chrome.runtime.getURL(page))
  ];
  const [existing] = await chrome.tabs.query({ url: urls });
  if (existing) {
    if (!existing.url || !existing.url.startsWith(url)) {
      await chrome.tabs.update(existing.id, { url });
    }
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
});
