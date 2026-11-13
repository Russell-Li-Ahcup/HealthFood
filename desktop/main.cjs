const { app, BrowserWindow, dialog, ipcMain, net, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { requestWebDav } = require("./webdav-network.cjs");

const APP_DATA_NAME = "HealthFood";
const DEFAULT_PORT = 43100;

app.setAppUserModelId("app.healthfood.desktop.v1");
app.setPath("userData", path.join(app.getPath("appData"), APP_DATA_NAME));

let mainWindow = null;
let serverProcess = null;
let activePort = DEFAULT_PORT;
let quitting = false;
let logFd = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

function getServerRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "healthfood-server");
  }
  return path.join(__dirname, "..", ".next", "standalone");
}

function getLogPath() {
  return path.join(app.getPath("userData"), "server.log");
}

function getPreloadPath() {
  return path.join(__dirname, "preload.cjs");
}

function requireLocalSender(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || event.sender !== mainWindow?.webContents) {
    throw new Error("只允许 HealthFood 本地页面访问云盘");
  }
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(frame.url)) {
    throw new Error("只允许 HealthFood 本地页面访问云盘");
  }
}

function registerIpcHandlers() {
  ipcMain.handle("healthfood:webdav-request", (event, payload) => {
    requireLocalSender(event);
    return requestWebDav(net, payload, session.fromPartition("healthfood-network"));
  });
}

function getWindowIcon() {
  const candidates = [
    path.join(__dirname, "..", "public", "icons", "icon.ico"),
    path.join(process.resourcesPath, "healthfood-server", "public", "icons", "icon.ico"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function findAvailablePort(start) {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", (err) => {
      if (err.code === "EADDRINUSE") resolve(findAvailablePort(start + 1));
      else reject(err);
    });
    server.listen(start, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : start;
      server.close(() => resolve(port));
    });
  });
}

function startNextServer(port) {
  const root = getServerRoot();
  const serverJs = path.join(root, "server.js");
  const nodeModules = path.join(root, "node_modules", "next");
  if (!fs.existsSync(serverJs)) {
    throw new Error(`找不到内置服务（${serverJs}）。请重新安装 HealthFood。`);
  }
  if (!fs.existsSync(nodeModules)) {
    throw new Error(`内置服务缺少依赖（${nodeModules}）。请重新安装 HealthFood。`);
  }
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  const logPath = getLogPath();
  logFd = fs.openSync(logPath, "w");
  const child = spawn(process.execPath, [serverJs], {
    cwd: root,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
    },
    stdio: ["ignore", logFd, logFd],
    windowsHide: true,
  });
  child.on("exit", (code, signal) => {
    if (!quitting && code && code !== 0) {
      console.error("HealthFood 内置服务退出", { code, signal });
    }
  });
  return child;
}

function waitForServer(port, child) {
  return new Promise((resolve, reject) => {
    let left = 90;
    let settled = false;
    const fail = (message) => {
      if (settled) return;
      settled = true;
      const tail = readLogTail();
      reject(new Error([message, tail && `日志：\n${tail}`].filter(Boolean).join("\n\n")));
    };
    child.once("exit", (code, signal) => {
      if (quitting || settled) return;
      fail(`内置服务启动失败（退出码 ${code ?? "?"}，信号 ${signal ?? "无"}）`);
    });
    const tick = () => {
      if (settled) return;
      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          settled = true;
          resolve();
        } else if (--left <= 0) fail("内置服务启动超时");
        else setTimeout(tick, 400);
      });
      req.on("error", () => {
        if (settled) return;
        if (--left <= 0) fail("内置服务启动超时");
        else setTimeout(tick, 400);
      });
      req.end();
    };
    tick();
  });
}

function readLogTail() {
  try {
    const text = fs.readFileSync(getLogPath(), "utf8").trim();
    return text.slice(-1800);
  } catch {
    return "";
  }
}

async function createWindow() {
  activePort = await findAvailablePort(DEFAULT_PORT);
  serverProcess = startNextServer(activePort);
  await waitForServer(activePort, serverProcess);

  const icon = getWindowIcon();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#f8fafc",
    title: "HealthFood 营养搭配",
    show: false,
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: getPreloadPath(),
      partition: "persist:healthfood-v1",
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "deny" };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${activePort}/`);
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow().catch((error) => {
    console.error(error);
    dialogAndQuit(error instanceof Error ? error.message : String(error));
  });
});

function dialogAndQuit(message) {
  dialog.showErrorBox("HealthFood 无法启动", `${message}\n\n完整日志：${getLogPath()}`);
  app.quit();
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});

app.on("before-quit", () => {
  quitting = true;
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
  if (logFd != null) {
    try {
      fs.closeSync(logFd);
    } catch {
      /* ignore */
    }
    logFd = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
