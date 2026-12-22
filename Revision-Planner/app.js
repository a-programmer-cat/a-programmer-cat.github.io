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

