import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(frontendDir, "..");
const target = process.argv[2];
const expectedPlatforms = { "--win": "win32", "--mac": "darwin", "--linux": "linux" };
const platform = expectedPlatforms[target];

if (!platform) {
  console.error("Choose one target: --win, --mac, or --linux.");
  process.exit(2);
}
if (process.platform !== platform) {
  console.error(`Build the ${target.slice(2)} installer on that operating system so the bundled Python backend matches the target.`);
  process.exit(2);
}

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error("Run this script through an npm package script.");
  process.exit(2);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const python = process.platform === "win32" ? "python" : "python3";
const backendDist = path.join(frontendDir, "backend-dist");

try {
  run(python, ["-m", "pip", "install", "-r", path.join(repoRoot, "backend", "requirements-build.txt")], repoRoot);
  run(process.execPath, [npmCli, "run", "build"], frontendDir);
  rmSync(backendDist, { recursive: true, force: true });
  run(python, [
    "-m", "PyInstaller", "--clean", "--noconfirm", "--onefile",
    "--name", "UniMindBackend", "--distpath", backendDist,
    "--workpath", path.join(frontendDir, "build", "pyinstaller"),
    "--specpath", path.join(frontendDir, "build", "pyinstaller"),
    "--paths", repoRoot, "--collect-all", "fpdf", "--collect-all", "pypdf",
    path.join(repoRoot, "backend", "desktop_entry.py"),
  ], repoRoot);

  const builderTargets = {
    "--win": ["--win", "nsis"],
    "--mac": ["--mac", "dmg", "zip"],
    "--linux": ["--linux", "AppImage", "deb"],
  };
  run(process.execPath, [npmCli, "exec", "--", "electron-builder", ...builderTargets[target], "--publish", "never"], frontendDir);
} catch (error) {
  console.error(`Desktop packaging failed: ${error.message}`);
  process.exit(1);
}
