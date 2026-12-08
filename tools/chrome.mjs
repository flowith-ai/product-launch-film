// Find a Chrome binary for the headless tools, and the flags they share.
// Order: --chrome <path>, $CHROME_PATH, $CHROME_BIN, Chrome for Testing installed by `npm run chrome` (.chrome/),
// then the usual install locations on macOS, Linux and Windows.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fromCache() {
  // @puppeteer/browsers layout: .chrome/chrome/<platform>-<version>/chrome-<platform>/...
  const base = join(ROOT, ".chrome", "chrome");
  if (!existsSync(base)) return null;
  const builds = readdirSync(base).filter((d) => statSync(join(base, d)).isDirectory()).sort().reverse();
  for (const b of builds) {
    for (const rel of [
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-linux64/chrome",
      "chrome-win64/chrome.exe",
    ]) {
      const p = join(base, b, rel);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

export function findChrome(explicit) {
  const cands = [explicit, process.env.CHROME_PATH, process.env.CHROME_BIN, fromCache(),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"];
  const hit = cands.find((p) => p && existsSync(p));
  if (!hit) {
    console.error("Chrome not found. Run `npm run chrome` (downloads Chrome for Testing into .chrome/), or set CHROME_PATH.");
    process.exit(2);
  }
  return hit;
}

// GPU: Metal through ANGLE on macOS; elsewhere Chrome picks its own backend (SwiftShader when there is no GPU).
export const gpuFlags = process.platform === "darwin"
  ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
  : ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"];
