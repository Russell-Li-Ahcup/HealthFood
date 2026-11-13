const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const standaloneDir = path.join(root, ".next", "standalone");
const releaseDir = path.join(root, "release");
const args = new Set(process.argv.slice(2));

function command(name) {
  return process.platform === "win32" ? `${name}.cmd` : name;
}

function run(name, commandArgs, env = process.env) {
  const executable = name === "node" ? process.execPath : command(name);
  const result = spawnSync(executable, commandArgs, {
    cwd: root,
    env,
    stdio: "inherit",
    shell: name !== "node" && process.platform === "win32",
  });
  if (result.status !== 0) {
    const error =
      result.error ||
      new Error(
        `${name} ${commandArgs.join(" ")} 失败（${result.signal ? `信号 ${result.signal}` : `退出码 ${result.status ?? 1}`}）`,
      );
    error.exitCode = result.status ?? 1;
    throw error;
  }
}

function prepareStandaloneBundle() {
  const serverJs = path.join(standaloneDir, "server.js");
  if (!fs.existsSync(serverJs)) {
    throw new Error("未找到 .next/standalone/server.js，桌面版构建未完成");
  }
  const staticSrc = path.join(root, ".next", "static");
  const staticDst = path.join(standaloneDir, ".next", "static");
  const publicSrc = path.join(root, "public");
  const publicDst = path.join(standaloneDir, "public");
  if (fs.existsSync(staticSrc)) {
    fs.rmSync(staticDst, { recursive: true, force: true });
    fs.cpSync(staticSrc, staticDst, { recursive: true });
  }
  if (fs.existsSync(publicSrc)) {
    fs.rmSync(publicDst, { recursive: true, force: true });
    fs.cpSync(publicSrc, publicDst, { recursive: true });
  }
}

function main() {
  run("node", ["scripts/build-icons.cjs"]);
  console.log("构建 HealthFood 桌面版（内嵌 Next 服务，保留云同步 API）...");
  fs.rmSync(path.join(root, ".next"), { recursive: true, force: true });
  run("npx", ["next", "build"], {
    ...process.env,
    BUILD_TARGET: "desktop",
  });
  prepareStandaloneBundle();

  if (args.has("--installer")) {
    console.log("生成 Windows 安装器（NSIS）...");
    try {
      fs.rmSync(releaseDir, { recursive: true, force: true });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : "";
      if (code === "EPERM" || code === "EBUSY") {
        console.warn("无法清空 release/（可能有 HealthFood 正在运行）。将尝试覆盖输出；若失败请先关闭应用并删除 release/。");
      } else {
        throw error;
      }
    }
    run("npx", ["electron-builder", "--win", "nsis"]);
    console.log("安装包已生成：release/HealthFood Setup *.exe");
  } else if (args.has("--run")) {
    console.log("启动 HealthFood 桌面版（未打包）...");
    const child = spawn(command("electron"), ["."], {
      cwd: root,
      env: process.env,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("exit", (code) => process.exit(code ?? 0));
  } else {
    console.log("standalone 已就绪。运行 npm run desktop:run 试跑，或 npm run desktop:installer 生成安装包。");
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = typeof error?.exitCode === "number" ? error.exitCode : 1;
}
