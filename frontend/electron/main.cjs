const { app, BrowserWindow, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..", "..");
let backendProcess;

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isBackendReady() {
  return new Promise((resolve) => {
    const request = http.get("http://127.0.0.1:8000/health", (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(1000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

async function waitForBackend() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await isBackendReady()) return;
    await wait(500);
  }
  console.error("UniMind backend did not become ready within 120 seconds.");
}

function startBackend() {
  const userData = app.getPath("userData");
  const dataDirectories = {
    WORKSPACE_DIR: path.join(userData, "workspace"),
    MATERIALS_DIR: path.join(userData, "materials"),
    RAG_INDEX_DIR: path.join(userData, "rag_index"),
  };
  for (const directory of Object.values(dataDirectories)) {
    fs.mkdirSync(directory, { recursive: true });
  }

  const env = { ...process.env, ...dataDirectories };
  if (app.isPackaged) {
    const executableName = process.platform === "win32" ? "UniMindBackend.exe" : "UniMindBackend";
    const executable = path.join(process.resourcesPath, "backend", executableName);
    backendProcess = spawn(executable, [], { cwd: userData, env, windowsHide: true });
  } else {
    const python = process.env.PYTHON_EXECUTABLE || "python";
    backendProcess = spawn(
      python,
      ["-m", "uvicorn", "backend.api:app", "--host", "127.0.0.1", "--port", "8000"],
      { cwd: repoRoot, env, windowsHide: true },
    );
  }
  backendProcess.on("error", (error) => console.error("Unable to start UniMind backend:", error));
  backendProcess.on("exit", (code) => {
    if (code !== null && code !== 0 && !app.isQuitting) {
      console.error(`UniMind backend exited with code ${code}.`);
    }
  });
}

function createWindow() {
  const iconPath = path.join(
    __dirname,
    "..",
    app.isPackaged ? "dist" : "public",
    "unimind-logo.png",
  );
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "UniMind",
    icon: iconPath,
    backgroundColor: "#11131a",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#171a23",
      symbolColor: "#e8eaf1",
      height: 42,
    },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  if (app.isPackaged) {
    void window.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  } else {
    void window.loadURL(process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5173");
  }
}

app.whenReady().then(async () => {
  app.isQuitting = false;
  startBackend();
  await waitForBackend();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  app.isQuitting = true;
  if (backendProcess && !backendProcess.killed) backendProcess.kill();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
