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

let reviewTaskListId = localStorage.getItem(STORAGE_LIST_ID_KEY) || null;

const connectBtn = document.getElementById("connectBtn");
const statusText = document.getElementById("statusText");

let tokenClient = null;
let accessToken = null;

function setStatus(message) {
  statusText.textContent = `Status: ${message}`;
}

window.addEventListener("load", () => {
  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    setStatus("Failed to load Google Identity Services script.");
    return;
  }

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    callback: async (response) => {
      console.log("GIS response:", response);
      if (response.error || !response.access_token) {
        setStatus(`Authorization failed (${response.error || "no token"}).`);
        return;
      }

      accessToken = response.access_token;
      connectBtn.textContent = "Reconnect Google Account";
      setStatus("Token received. Testing Tasks API...");

      try {
        const res = await fetch("https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10", {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });
        console.log("Fetch status:", res.status, res.statusText);
        const text = await res.text();
        console.log("Fetch body:", text);
        setStatus(`HTTP ${res.status}: ${res.statusText}`);
      } catch (err) {
        console.error("Fetch threw:", err);
        setStatus(`Fetch error: ${err.message}`);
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

function addDaysToDate(dateStr, days) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const nextDate = new Date(year, month - 1, day + days);
  return formatLocalDate(nextDate);
}

function dateStrToDueIso(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0)).toISOString();
}

function buildTaskNotes(meta, userNotes) {
  const metaLine = `${META_PREFIX}${JSON.stringify(meta)}`;
  return userNotes ? `${metaLine}\n---\n${userNotes}` : metaLine;
}

async function createSpacedTasks(topic, userNotes) {
  const listId = await ensureReviewTaskList();
  const learnedDate = formatLocalDate();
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
    await createSpacedTasks(topic, userNotes);
    topicInput.value = "";
    notesInput.value = "";
    setStatus(`Created Day 1, Day 3, Day 7, and Day 30 tasks for "${topic}".`);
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

async function fetchDueTodayTasks() {
  const listId = await ensureReviewTaskList();
  const todayStr = formatLocalDate();
  const dueMin = dateStrToDueIso(addDaysToDate(todayStr, -1));
  const dueMax = dateStrToDueIso(addDaysToDate(todayStr, 1));

  const query = new URLSearchParams({
    showCompleted: "true",
    showHidden: "true",
    maxResults: "100",
    dueMin,
    dueMax,
  });

  const data = await tasksApiRequest(
    `/lists/${encodeURIComponent(listId)}/tasks?${query.toString()}`
  );

return (data.items || [])
  .map((task) => {
    const dueDateStr = (task.due || "").slice(0, 10);
    const { meta, userNotes } = parseTaskNotes(task.notes);
    const fallbackTitle = task.title.replace(/^\[\+(\d+)d\]\s*/, "Day $1 - ");

    return {
      id: task.id,
      title: meta?.topic || fallbackTitle,
      rawTitle: task.title,
      dueDateStr,
      completed: task.status === "completed",
      meta,
      userNotes,
    };
  })
  .filter((item) => item.dueDateStr === todayStr);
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

function renderDueTodayTasks(items) {
  if (!items.length) {
    dueTodayList.innerHTML = `<p class="empty-text">No review tasks due today.</p>`;
    return;
  }

  dueTodayList.innerHTML = items
    .map((item) => {
      const intervalLabel = item.meta?.interval? `Day ${item.meta.interval} review` : "Review task";
      const learnedLabel = item.meta?.learnedDate ? ` · Studied on ${item.meta.learnedDate}` : "";
      const metaLine = `${intervalLabel}${learnedLabel}`;

      return `
        <div class="task-item ${item.completed ? "completed" : ""}">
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

  dueTodayList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener("change", async (event) => {
      const target = event.target;
      const taskId = target.getAttribute("data-task-id");
      const nextCompleted = target.checked;

      target.disabled = true;
      setStatus(nextCompleted ? "Marking task as completed..." : "Reopening task...");

      try {
        await toggleTaskCompleted(taskId, nextCompleted);
        await refreshDueToday();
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

async function refreshDueToday() {
  if (!accessToken) {
    dueTodayList.innerHTML = `<p class="empty-text">Connect your Google account to view today's reviews.</p>`;
    return;
  }

  refreshBtn.disabled = true;
  try {
    const items = await fetchDueTodayTasks();
    renderDueTodayTasks(items);
  } catch (error) {
    setStatus(error.message);
  } finally {
    refreshBtn.disabled = false;
  }
}
