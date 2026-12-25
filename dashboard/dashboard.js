"use strict";

const { $, STATUSES, today, pretty, esc, isOverdue, badge } = TaskTracker;
const statusVar = {
  "Not Started": "--s-notstarted",
  "In Progress": "--s-inprogress",
  "On Hold": "--s-onhold",
  "Completed": "--s-completed",
};
let tasks = [];

function bars(entries, colorFn) {
  const max = Math.max(0, ...entries.map((entry) => entry[1]));
  if (!max) return '<p class="muted-note">No tasks yet.</p>';
  return entries.map(([label, count, raw]) => `
    <div class="bar-row" ${colorFn ? `style="--c:var(${colorFn(raw ?? label)})"` : ""}>
      <span class="lbl">${esc(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(count / max) * 100}%"></div></div>
      <span class="n">${count}</span>
    </div>`).join("");
}

function renderDashboard() {
  const todayTasks = tasks.filter((task) => task.date === today());
  const active = tasks.filter((task) => task.taskStatus !== "Completed").length;
  const overdue = tasks.filter(isOverdue).length;
  $("dashboard-date").textContent = pretty(today(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("dashboard-stats").innerHTML = [
    ["main", todayTasks.length, "Tasks today"],
    ["", tasks.length, "All tasks"],
    ["", tasks.filter((task) => task.taskStatus === "Completed").length, "Completed tasks"],
    ["", tasks.filter((task) => task.taskStatus === "In Progress").length, "In progress"],
    ["", overdue, "Overdue"],
  ].map(([style, value, label]) => `<div class="stat ${style}"><b>${value}</b><span>${label}</span></div>`).join("");

  $("dashboard-status").innerHTML = bars(STATUSES.map((status) => [
    status, tasks.filter((task) => task.taskStatus === status).length, status,
  ]), (status) => statusVar[status]);

  const clientCounts = new Map();
  tasks.forEach((task) => {
    const client = task.client || "No client";
    clientCounts.set(client, (clientCounts.get(client) || 0) + 1);
  });
  $("dashboard-client").innerHTML = bars([...clientCounts.entries()].sort((a, b) => b[1] - a[1]));

  const recent = [...tasks].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6);
  $("dashboard-recent").querySelector("tbody").innerHTML = recent.map((task) => `
    <tr>
      <td>${pretty(task.date)}</td>
      <td class="name">${esc(task.taskName)}${isOverdue(task) ? '<span class="overdue">Overdue</span>' : ""}</td>
      <td>${badge(task.taskStatus)}</td>
      <td class="muted">${pretty(task.taskCompletedDate)}</td>
    </tr>`).join("");
  $("dashboard-empty").hidden = recent.length > 0;
  $("dashboard-recent").hidden = recent.length === 0;
}

(async function initDashboard() {
  await TaskTracker.init();
  tasks = TaskTracker.getTasks();
  TaskTracker.subscribe((updatedTasks) => {
    tasks = updatedTasks;
    renderDashboard();
  });
  renderDashboard();
})();
