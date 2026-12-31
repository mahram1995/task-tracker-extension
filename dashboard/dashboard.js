"use strict";

const { $, STATUSES, today, pretty, esc, isOverdue, badge } = TaskTracker;
const statusVar = {
  "Not Started": "--s-notstarted",
  "In Progress": "--s-inprogress",
  "On Hold": "--s-onhold",
  "Completed": "--s-completed",
};
const PAGE_SIZE = 15;
let tasks = [];
let taskPage = 1;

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
  const taskPercentage = (count) => tasks.length ? Math.round((count / tasks.length) * 100) : 0;
  const completed = tasks.filter((task) => task.taskStatus === "Completed").length;
  const backlog = tasks.filter((task) => task.taskStatus === "Backlog").length;
  const inProgress = tasks.filter((task) => task.taskStatus === "In Progress").length;
  $("dashboard-date").textContent = pretty(today(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("dashboard-stats").innerHTML = [
    ["main", todayTasks.length, `Tasks today ${taskPercentage(todayTasks.length)}%`],
    ["", tasks.length, `All tasks ${taskPercentage(tasks.length)}%`],
    ["", completed, `Completed tasks ${taskPercentage(completed)}%`],
    ["", backlog, `Backlog ${taskPercentage(backlog)}%`],
    ["", inProgress, `In progress ${taskPercentage(inProgress)}%`],
    ["", overdue, `Overdue ${taskPercentage(overdue)}%`],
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

  const recent = [...tasks].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  const pageCount = Math.max(1, Math.ceil(recent.length / PAGE_SIZE));
  taskPage = Math.min(taskPage, pageCount);
  const pageTasks = recent.slice((taskPage - 1) * PAGE_SIZE, taskPage * PAGE_SIZE);
  $("dashboard-recent").querySelector("tbody").innerHTML = pageTasks.map((task) => `
    <tr>
      <td>${pretty(task.date)}</td>
      <td class="name">${esc(task.taskName)}${isOverdue(task) ? '<span class="overdue">Overdue</span>' : ""}</td>
      <td>${badge(task.taskStatus)}</td>
      <td class="muted">${pretty(task.taskCompletedDate)}</td>
      <td class="mits-cell">${esc(task.internalMits)}</td>
      <td class="mits-cell">${esc(task.externalMits)}</td>
    </tr>`).join("");
  $("dashboard-empty").hidden = recent.length > 0;
  $("dashboard-recent").hidden = recent.length === 0;
  TaskTracker.updatePagination("dashboard-pagination", taskPage, recent.length, PAGE_SIZE);
}

$("dashboard-pagination").addEventListener("click", (event) => {
  const action = event.target.closest("[data-page]")?.dataset.page;
  if (!action) return;
  taskPage += action === "next" ? 1 : -1;
  renderDashboard();
});

(async function initDashboard() {
  await TaskTracker.init();
  tasks = TaskTracker.getTasks();
  TaskTracker.subscribe((updatedTasks) => {
    tasks = updatedTasks;
    taskPage = 1;
    renderDashboard();
  });
  renderDashboard();
})();
