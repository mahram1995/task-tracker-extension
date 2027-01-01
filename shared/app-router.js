const appRoot = new URL("../", import.meta.url);
const appUrl = new URL("app.html", appRoot);
const routes = {
  dashboard: {
    page: "dashboard/dashboard.html",
    module: "dashboard/dashboard.js",
    title: "Dashboard"
  },
  tasks: {
    page: "tasks/tasks.html",
    module: "tasks/tasks.js",
    title: "Tasks"
  },
  "task-details": {
    page: "tasks/details.html",
    module: "tasks/details.js",
    title: "Task details"
  },
  reports: {
    page: "reports/reports.html",
    module: "reports/reports.js",
    title: "Reports"
  },
  expenses: {
    page: "expenses/expenses.html",
    module: "expenses/expenses.js",
    title: "Expenses"
  },
  settings: {
    page: "settings/settings.html",
    module: "settings/settings.js",
    title: "Settings"
  },
  "budget-dashboard": {
    page: "budget/budget-dashboard/budget-dashboard.html",
    css: "budget/budget-dashboard/budget-dashboard.css",
    module: "budget/budget-dashboard/budget-dashboard.js",
    title: "Budget Dashboard"
  },
  "budget-gl": {
    page: "budget/budget-gl-account/budget-gl-account.html",
    css: "budget/budget-gl-account/budget-gl-account.css",
    module: "budget/budget-gl-account/budget-gl-account.js",
    title: "Budget GL"
  },
  "budget-item": {
    page: "budget/budget-item/budget-item.html",
    css: "budget/budget-item/budget-item.css",
    module: "budget/budget-item/budget-item.js",
    title: "Budget Item"
  },
  "budget-declaration": {
    page: "budget/budget-declaration/budget-declaration.html",
    css: "budget/budget-declaration/budget-declaration.css",
    module: "budget/budget-declaration/budget-declaration.js",
    title: "Budget Declaration"
  },
  "budget-transaction": {
    page: "budget/budget-transaction/budget-transaction.html",
    css: "budget/budget-transaction/budget-transaction.css",
    module: "budget/budget-transaction/budget-transaction.js",
    title: "Budget Transaction"
  },
  "budget-multiple-transaction": {
    page: "budget/budget-multiple-transaction/budget-multiple-transaction.html",
    css: "budget/budget-multiple-transaction/budget-multiple-transaction.css",
    module: "budget/budget-multiple-transaction/budget-multiple-transaction.js",
    title: "Multiple Budget Transaction Entry"
  },
  "budget-item-monthly-summary": {
    page: "budget/budget-report/item-wise-monthly-summary/item-wise-monthly-summary.html",
    css: "budget/budget-report/item-wise-monthly-summary/item-wise-monthly-summary.css",
    module: "budget/budget-report/item-wise-monthly-summary/item-wise-monthly-summary.js",
    title: "Item Wise Monthly Summary Report"
  },
  "budget-gl-monthly-summary": {
    page: "budget/budget-report/gl-wise-monthly-summary/gl-wise-monthly-summary.html",
    css: "budget/budget-report/gl-wise-monthly-summary/gl-wise-monthly-summary.css",
    module: "budget/budget-report/gl-wise-monthly-summary/gl-wise-monthly-summary.js",
    title: "GL Wise Monthly Summary Report"
  },
  "budget-gl-yearly-summary": {
    page: "budget/budget-report/gl-account-yearly-summary/gl-account-yearly-summary.html",
    css: "budget/budget-report/gl-account-yearly-summary/gl-account-yearly-summary.css",
    module: "budget/budget-report/gl-account-yearly-summary/gl-account-yearly-summary.js",
    title: "GL Account Wise Yearly Summary Report"
  },
  "budget-yearly-item-report": {
    page: "budget/budget-report/yearly-item-report/yearly-item-report.html",
    css: "budget/budget-report/yearly-item-report/yearly-item-report.css",
    module: "budget/budget-report/yearly-item-report/yearly-item-report.js",
    title: "Yearly Item Wise Report"
  },
  "budget-yearly-summary-report": {
    page: "budget/budget-report/yearly-summary-report/yearly-summary-report.html",
    css: "budget/budget-report/yearly-summary-report/yearly-summary-report.css",
    module: "budget/budget-report/yearly-summary-report/yearly-summary-report.js",
    title: "Yearly Summary Report"
  },
  "budget-cash-flow-forecast": {
    page: "budget/budget-report/cash-flow-forecast/cash-flow-forecast.html",
    css: "budget/budget-report/cash-flow-forecast/cash-flow-forecast.css",
    module: "budget/budget-report/cash-flow-forecast/cash-flow-forecast.js",
    title: "12-Month Cash Flow Forecast"
  },
  "budget-forecast-at-completion": {
    page: "budget/budget-report/forecast-at-completion/forecast-at-completion.html",
    css: "budget/budget-report/forecast-at-completion/forecast-at-completion.css",
    module: "budget/budget-report/forecast-at-completion/forecast-at-completion.js",
    title: "Forecast at Completion"
  },
  "budget-monthly-burn-rate": {
    page: "budget/budget-report/monthly-burn-rate/monthly-burn-rate.html",
    css: "budget/budget-report/monthly-burn-rate/monthly-burn-rate.css",
    module: "budget/budget-report/monthly-burn-rate/monthly-burn-rate.js",
    title: "Monthly Burn Rate"
  }
};
const pageRoutes = new Map(
  Object.entries(routes).map(([route, definition]) => [
    new URL(definition.page, appRoot).pathname,
    route
  ])
);
const viewsRoot = document.getElementById("app-views");
const views = new Map();
const routeStyles = new Map();
const navigationLinks = document.querySelectorAll("[data-app-route]");
const budgetMenu = document.getElementById("budget-menu");
const budgetReportMenu = document.getElementById("budget-report-menu");
const budgetReportRoutes = new Set([
  "budget-item-monthly-summary",
  "budget-gl-monthly-summary",
  "budget-gl-yearly-summary",
  "budget-yearly-item-report",
  "budget-yearly-summary-report",
  "budget-cash-flow-forecast",
  "budget-forecast-at-completion",
  "budget-monthly-burn-rate",
]);

function resolveRoute(url) {
  if (url.origin !== appUrl.origin) return null;

  if (url.pathname === appUrl.pathname) {
    const route = url.searchParams.get("route") || "dashboard";
    if (!routes[route]) return null;
    const params = new URLSearchParams(url.search);
    params.delete("route");
    return { route, params };
  }

  const route = pageRoutes.get(url.pathname);
  return route ? { route, params: new URLSearchParams(url.search) } : null;
}

function appRouteUrl(route, params) {
  const url = new URL(appUrl.href);
  url.searchParams.set("route", route);
  params.forEach((value, key) => {
    if (key !== "route") url.searchParams.append(key, value);
  });
  return url;
}

async function loadView(route, definition) {
  const pageUrl = new URL(definition.page, appRoot);
  if (definition.css && !routeStyles.has(route)) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL(definition.css, appRoot).href;
    document.head.appendChild(stylesheet);
    routeStyles.set(route, stylesheet);
  }
  const response = await fetch(pageUrl);
  if (!response.ok) {
    throw new Error(`Could not load ${definition.page} (${response.status}).`);
  }

  const pageDocument = new DOMParser().parseFromString(await response.text(), "text/html");
  const pageMain = pageDocument.querySelector("main");
  if (!pageMain) throw new Error(`The ${definition.page} page has no main content.`);

  const view = document.createElement("div");
  view.className = "spa-view";
  view.id = `view-${route}`;
  view.hidden = true;

  const main = document.importNode(pageMain, true);
  main.querySelectorAll("a[href]").forEach((link) => {
    link.href = new URL(link.getAttribute("href"), pageUrl).href;
  });
  view.appendChild(main);

  pageDocument.querySelectorAll("dialog").forEach((dialog) => {
    view.appendChild(document.importNode(dialog, true));
  });

  viewsRoot.appendChild(view);
  views.set(route, view);
}

function activateRoute(route, params, notify = true) {
  if (!routes[route] || !views.has(route)) {
    throw new Error(`The tracker route "${route}" is unavailable.`);
  }

  for (const [viewRoute, view] of views) {
    view.hidden = viewRoute !== route;
  }
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  document.body.classList.toggle("expenses-page", route === "expenses");
  document.title = `${routes[route].title} - Daily Task Tracker`;
  document.dispatchEvent(new CustomEvent("tracker:route-change", { detail: route }));

  const activeNavigationRoute = route === "task-details" ? "tasks" : route;
  navigationLinks.forEach((link) => {
    const active = link.dataset.appRoute === activeNavigationRoute;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (budgetMenu) {
    budgetMenu.classList.toggle("active", route.startsWith("budget-") && !budgetReportRoutes.has(route));
    budgetMenu.open = false;
  }
  if (budgetReportMenu) {
    budgetReportMenu.classList.toggle("active", budgetReportRoutes.has(route));
    budgetReportMenu.open = false;
  }

  if (notify && route === "task-details") {
    window.dispatchEvent(new CustomEvent("tracker:task-detail", {
      detail: params.get("id")
    }));
  }
}

function navigate(routeInfo, replace = false) {
  const targetUrl = appRouteUrl(routeInfo.route, routeInfo.params);
  if (targetUrl.href !== window.location.href) {
    if (replace) window.history.replaceState({ route: routeInfo.route }, "", targetUrl);
    else window.history.pushState({ route: routeInfo.route }, "", targetUrl);
  }
  activateRoute(routeInfo.route, routeInfo.params);
  window.scrollTo(0, 0);
}

function showStartupError(error) {
  console.error("Could not start the task tracker app:", error);
  const overlay = document.getElementById("tracker-lock-overlay");
  const card = overlay && overlay.querySelector(".tracker-lock-card");

  if (card) {
    const heading = document.createElement("h2");
    heading.textContent = "Tracker could not load";
    const message = document.createElement("p");
    message.setAttribute("role", "alert");
    message.textContent = error instanceof Error ? error.message : String(error);
    card.replaceChildren(heading, message);
    overlay.hidden = false;
  } else {
    window.alert(`Tracker could not load: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function startApp() {
  if (!viewsRoot) throw new Error("The tracker app view container is missing.");

  const initialRoute = resolveRoute(new URL(window.location.href));
  if (!initialRoute) throw new Error("The requested tracker page is not recognized.");

  await Promise.all(
    Object.entries(routes).map(([route, definition]) => loadView(route, definition))
  );

  navigate(initialRoute, true);
  for (const definition of Object.values(routes)) {
    if (definition.module) await import(new URL(definition.module, appRoot).href);
  }
  if (initialRoute.route === "task-details") {
    window.dispatchEvent(new CustomEvent("tracker:task-detail", {
      detail: initialRoute.params.get("id")
    }));
  }
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || anchor.target && anchor.target !== "_self" || anchor.hasAttribute("download")) return;

  const routeInfo = resolveRoute(new URL(anchor.href));
  if (!routeInfo) return;

  event.preventDefault();
  navigate(routeInfo);
});

window.addEventListener("popstate", () => {
  const routeInfo = resolveRoute(new URL(window.location.href));
  if (!routeInfo) {
    showStartupError(new Error("The requested tracker page is not recognized."));
    return;
  }
  navigate(routeInfo, true);
});

window.TaskTracker.navigate = (href) => {
  const routeInfo = resolveRoute(new URL(href, appRoot));
  if (!routeInfo) throw new Error(`Cannot navigate to "${href}" inside the tracker app.`);
  navigate(routeInfo);
};

startApp().catch(showStartupError);
