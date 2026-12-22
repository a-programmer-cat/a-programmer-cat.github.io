const CLIENT_ID = "1026734575927-3tlj8598jm7641gihrn96nlq52ehtb6u.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/tasks";
const TASKS_API_BASE = "https://tasks.googleapis.com/tasks/v1";
const REVIEW_LIST_TITLE = "Revision Planner";
const STORAGE_LIST_ID_KEY = "rp_task_list_id";
const REVIEW_INTERVALS = [1, 3, 7, 30];
const META_PREFIX = "@RP_META:";

const studyForm = document.getElementById("studyForm");
const topicInput = document.getElementById("topicInput");
const notesInput = document.getElementById("notesInput");
const addStudyBtn = document.getElementById("addStudyBtn");
const studyDateInput = document.getElementById("studyDateInput");
const overdueList = document.getElementById("overdueList");
const connectBtn = document.getElementById("connectBtn");
const statusText = document.getElementById("statusText");
const refreshBtn = document.getElementById("refreshBtn");
const dueTodayList = document.getElementById("dueTodayList");

let reviewTaskListId = localStorage.getItem(STORAGE_LIST_ID_KEY) || null;
let tokenClient = null;
let accessToken = null;




function setStatus(message) {
  statusText.textContent = `Status: ${message}`;
}

window.addEventListener("load", () => {
  resetStudyDateToToday();

  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    setStatus("Failed to load Google Identity Services script.");
    return;
  }

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    callback: async (response) => {
      if (response.error || !response.access_token) {
        setStatus(`Authorization failed (${response.error || "no token"}).`);
        return;
      }

      accessToken = response.access_token;
      connectBtn.textContent = "Reconnect Google Account";
      setStatus("Connected. Preparing review task list...");

      try {
        const listId = await ensureReviewTaskList();
        setStatus(`Ready. Review list synced (ID: ${listId.slice(0, 8)}...).`);
        await refreshReviewLists();
      } catch (error) {
        setStatus(error.message);
      }
    },
  });

  setStatus("Ready to connect.");
});

async function tasksApiRequest(path, options = {}) {
  if (!accessToken) {
    throw new Error("Not authenticated.");
  }

  const method = (options.method || "GET").toUpperCase();
  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  if (method !== "GET" && method !== "HEAD") {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(`${TASKS_API_BASE}${path}`, {
      method,
      headers,
      ...(options.body ? { body: options.body } : {}),
    });
  } catch (networkError) {
    throw new Error(`Network request failed: ${networkError.message || "Failed to fetch"}`);
  }

  if (response.status === 401) {
    accessToken = null;
    throw new Error("Access token expired. Please reconnect.");
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`API error (${response.status}): ${errorText}`);
  }

  return response.json();
}

async function ensureReviewTaskList() {
  if (reviewTaskListId) {
    try {
      await tasksApiRequest(`/users/@me/lists/${encodeURIComponent(reviewTaskListId)}`);
      return reviewTaskListId;
    } catch (error) {
      reviewTaskListId = null;
      localStorage.removeItem(STORAGE_LIST_ID_KEY);
    }
  }

  const listResponse = await tasksApiRequest("/users/@me/lists?maxResults=100");
  const existingList = (listResponse.items || []).find(
    (item) => item.title === REVIEW_LIST_TITLE
  );

  if (existingList) {
    reviewTaskListId = existingList.id;
    localStorage.setItem(STORAGE_LIST_ID_KEY, reviewTaskListId);
    return reviewTaskListId;
  }

  const createdList = await tasksApiRequest("/users/@me/lists", {
    method: "POST",
    body: JSON.stringify({ title: REVIEW_LIST_TITLE }),
  });

  reviewTaskListId = createdList.id;
  localStorage.setItem(STORAGE_LIST_ID_KEY, reviewTaskListId);
  return reviewTaskListId;
}

connectBtn.addEventListener("click", () => {
  if (!tokenClient) {
    setStatus("Auth client is not ready yet.");
    return;
  }
  tokenClient.requestAccessToken({ prompt: "" });
});

function formatLocalDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resetStudyDateToToday() {
  if (studyDateInput) {
    studyDateInput.value = formatLocalDate();
  }
}

function parseIsoDateParts(dateStr) {
  if (typeof dateStr !== "string") {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function addDaysToDate(dateStr, days) {
  const parts = parseIsoDateParts(dateStr) || parseIsoDateParts(formatLocalDate());
  const nextDate = new Date(parts.year, parts.month - 1, parts.day + Number(days || 0));
  return formatLocalDate(nextDate);
}

function dateStrToDueIso(dateStr) {
  const parts = parseIsoDateParts(dateStr) || parseIsoDateParts(formatLocalDate());
  const utcDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0));
  return utcDate.toISOString();
}

function buildTaskNotes(meta, userNotes) {
  const metaLine = `${META_PREFIX}${JSON.stringify(meta)}`;
  return userNotes ? `${metaLine}\n---\n${userNotes}` : metaLine;
}

async function createSpacedTasks(topic, learnedDate, userNotes) {
  const listId = await ensureReviewTaskList();
  const topicId = `topic_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  for (const interval of REVIEW_INTERVALS) {
    const dueDateStr = addDaysToDate(learnedDate, interval);
    const meta = {
      app: "revision-planner",
      topicId,
      learnedDate,
      interval,
      topic,
    };

    await tasksApiRequest(`/lists/${encodeURIComponent(listId)}/tasks`, {
      method: "POST",
      body: JSON.stringify({
        title: `[Day${interval}] ${topic}`,
        notes: buildTaskNotes(meta, userNotes),
        due: dateStrToDueIso(dueDateStr),
        status: "needsAction",
      }),
    });
  }
}

studyForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const topic = topicInput.value.trim();
  const rawDate = studyDateInput ? studyDateInput.value : "";
  const learnedDate = parseIsoDateParts(rawDate) ? rawDate.trim() : formatLocalDate();
  const userNotes = notesInput.value.trim();

  if (!topic) {
    setStatus("Please enter a topic.");
    return;
  }

  if (!accessToken) {
    setStatus("Please connect your Google account first.");
    return;
  }

  addStudyBtn.disabled = true;
  setStatus("Creating 1-3-7-30 review tasks...");

  try {
    await createSpacedTasks(topic, learnedDate, userNotes);
    topicInput.value = "";
    notesInput.value = "";
    resetStudyDateToToday();
    setStatus(`Created Day 1, Day 3, Day 7, and Day 30 tasks for "${topic}" (from ${learnedDate}).`);
    await refreshReviewLists();
  } catch (error) {
    setStatus(error.message);
  } finally {
    addStudyBtn.disabled = false;
  }
});

function escapeHtml(text = "") {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseTaskNotes(rawNotes = "") {
  const lines = rawNotes.split("\n");
  if (!lines[0].startsWith(META_PREFIX)) {
    return { meta: null, userNotes: rawNotes };
  }

  try {
    const meta = JSON.parse(lines[0].slice(META_PREFIX.length));
    const separator = "\n---\n";
    const idx = rawNotes.indexOf(separator);
    const userNotes = idx >= 0 ? rawNotes.slice(idx + separator.length) : "";
    return { meta, userNotes };
  } catch (error) {
    return { meta: null, userNotes: rawNotes };
  }
}

async function toggleTaskCompleted(taskId, completed) {
  const listId = await ensureReviewTaskList();
  await tasksApiRequest(
    `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        status: completed ? "completed" : "needsAction",
        completed: completed ? new Date().toISOString() : null,
      }),
    }
  );
}

async function fetchReviewBuckets() {
  const listId = await ensureReviewTaskList();
  const todayStr = formatLocalDate();
  const dueMax = dateStrToDueIso(addDaysToDate(todayStr, 1));

  const query = new URLSearchParams({
    showCompleted: "true",
    showHidden: "true",
    maxResults: "100",
    dueMax,
  });

  const data = await tasksApiRequest(
    `/lists/${encodeURIComponent(listId)}/tasks?${query.toString()}`
  );

  const dueToday = [];
  const overdue = [];

  for (const task of data.items || []) {
    if (!task.due) continue;
    const dueDateStr = task.due.slice(0, 10);
    const completed = task.status === "completed";
    const { meta, userNotes } = parseTaskNotes(task.notes);
    const fallbackTitle = task.title.replace(/^\[Day(\d+)\]\s*/, "Day $1 - ");

    const item = {
      id: task.id,
      title: meta?.topic || fallbackTitle,
      rawTitle: task.title,
      dueDateStr,
      completed,
      meta,
      userNotes,
    };

    if (dueDateStr === todayStr) {
      dueToday.push(item);
    } else if (dueDateStr < todayStr && !completed) {
      overdue.push(item);
    }
  }

  overdue.sort((a, b) => a.dueDateStr.localeCompare(b.dueDateStr));

  return { dueToday, overdue };
}

function renderTaskList(container, items, options = {}) {
  const { emptyMessage = "No tasks.", isOverdue = false } = options;

  if (!items.length) {
    container.innerHTML = `<p class="empty-text">${escapeHtml(emptyMessage)}</p>`;
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const intervalLabel = item.meta?.interval
        ? `Day ${item.meta.interval} review`
        : "Review task";
      const learnedLabel = item.meta?.learnedDate
        ? ` · Studied on ${item.meta.learnedDate}`
        : "";
      const dueLabel = isOverdue ? ` · Due ${item.dueDateStr}` : "";
      const metaLine = `${intervalLabel}${learnedLabel}${dueLabel}`;

      return `
        <div class="task-item ${item.completed ? "completed" : ""} ${isOverdue ? "overdue" : ""}">
          <input
            type="checkbox"
            data-task-id="${escapeHtml(item.id)}"
            ${item.completed ? "checked" : ""}
          />
          <div class="task-content">
            <div class="task-title">${escapeHtml(item.title)}</div>
            <div class="task-meta">${escapeHtml(metaLine)}</div>
            ${item.userNotes ? `<div class="task-notes">${escapeHtml(item.userNotes)}</div>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener("change", async (event) => {
      const target = event.target;
      const taskId = target.getAttribute("data-task-id");
      const nextCompleted = target.checked;

      target.disabled = true;
      setStatus(nextCompleted ? "Marking task as completed..." : "Reopening task...");

      try {
        await toggleTaskCompleted(taskId, nextCompleted);
        await refreshReviewLists();
        setStatus(nextCompleted ? "Task marked as completed." : "Task marked as active.");
      } catch (error) {
        target.checked = !nextCompleted;
        setStatus(error.message);
      } finally {
        target.disabled = false;
      }
    });
  });
}

async function refreshReviewLists() {
  if (!accessToken) {
    dueTodayList.innerHTML = `<p class="empty-text">Connect your Google account to view today's reviews.</p>`;
    overdueList.innerHTML = `<p class="empty-text">Connect your Google account to view overdue reviews.</p>`;
    return;
  }

  refreshBtn.disabled = true;
  try {
    const { dueToday, overdue } = await fetchReviewBuckets();
    renderTaskList(dueTodayList, dueToday, {
      emptyMessage: "No review tasks due today.",
      isOverdue: false,
    });
    renderTaskList(overdueList, overdue, {
      emptyMessage: "No overdue reviews.",
      isOverdue: true,
    });
  } catch (error) {
    setStatus(error.message);
  } finally {
    refreshBtn.disabled = false;
  }
}

refreshBtn.addEventListener("click", () => {
  refreshReviewLists();
});
