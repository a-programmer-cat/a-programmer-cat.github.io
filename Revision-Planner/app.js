const CLIENT_ID = "1026734575927-3tlj8598jm7641gihrn96nlq52ehtb6u.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/tasks";
const TASKS_API_BASE = "https://tasks.googleapis.com/tasks/v1";
const REVIEW_LIST_TITLE = "Revision Planner";
const STORAGE_LIST_ID_KEY = "rp_task_list_id";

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
    callback: (response) => {
      if (response.error || !response.access_token) {
        setStatus(`Authorization failed (${response.error || "no token"}).`);
        return;
      }

      accessToken = response.access_token;
      connectBtn.textContent = "Reconnect Google Account";
      setStatus("Connected to Google Tasks API.");
      console.log("Access token received:", accessToken);
    },
  });

  setStatus("Ready to connect.");
});

connectBtn.addEventListener("click", () => {
  if (!tokenClient) {
    setStatus("Auth client is not ready yet.");
    return;
  }
  tokenClient.requestAccessToken({ prompt: "" });
});
