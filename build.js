import * as esbuild from "esbuild";
import ffmpegPath from "ffmpeg-static";
import * as fs from "node:fs";
import * as path from "node:path";

const isDev = process.argv.includes("--dev");

function getEntryPoints(dir, fileList = []) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      getEntryPoints(filePath, fileList);
    } else if (filePath.endsWith(".js")) {
      fileList.push(filePath);
    }
  }
  return fileList;
}

function copyRecursiveSync(src, dest) {
  if (!fs.existsSync(src)) return;

  if (fs.statSync(src).isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((child) => {
      copyRecursiveSync(path.join(src, child), path.join(dest, child));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

const buildMain = esbuild.build({
  entryPoints: ["main.ts"],
  bundle: true,
  outdir: "dist",
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: `
import { fileURLToPath as __fileURLToPath } from 'node:url';
import { dirname as __dirnameFunc } from 'node:path';
import { createRequire as __createRequire } from 'node:module';

const require = __createRequire(import.meta.url);
const __dirname = __dirnameFunc(require.resolve("socket.io"));
    `,
  },
  external: [
    "electron",
    "loudness",
    "systeminformation",
    "kuroshiro-analyzer-kuromoji",
    "electron-squirrel-startup",
  ],
  minify: !isDev,
  sourcemap: isDev,
});

const buildPreload = esbuild.build({
  entryPoints: ["preload.js"],
  bundle: true,
  outdir: "dist",
  platform: "node",
  target: "node24",
  format: "cjs",
  external: ["electron"],
  minify: !isDev,
  sourcemap: isDev,
});

const osEntryPoints = ["src/core.js", ...getEntryPoints("src/pkgs")];
const buildOS = esbuild.build({
  entryPoints: osEntryPoints,
  bundle: true,
  outdir: "dist/resources/static",
  format: "esm",
  splitting: true,
  minify: !isDev,
  sourcemap: isDev,
  target: ["es2022"],
  logLevel: "debug",
});

const windowEntryPoints = [];
if (fs.existsSync("src/windows/titlebar.js"))
  windowEntryPoints.push("src/windows/titlebar.js");
if (fs.existsSync("src/windows/library-manager/library-manager.js"))
  windowEntryPoints.push("src/windows/library-manager/library-manager.js");

let buildWindows = Promise.resolve();
if (windowEntryPoints.length > 0) {
  buildWindows = esbuild.build({
    entryPoints: windowEntryPoints,
    bundle: true,
    outdir: "dist/resources",
    format: "iife",
    minify: !isDev,
    sourcemap: isDev,
    target: ["es2022"],
    logLevel: "info",
  });
}

const buildCSS = esbuild.build({
  entryPoints: ["src/style.css"],
  bundle: true,
  outfile: "dist/resources/static/style.css",
  external: ["*.woff2", "*.woff", "*.ttf"],
  minify: !isDev,
  sourcemap: isDev,
});

Promise.all([buildMain, buildPreload, buildOS, buildWindows, buildCSS])
  .then(() => {
    console.log("Copying static assets...");
    copyRecursiveSync("src/libs", "dist/resources/static/libs");
    if (fs.existsSync("node_modules/peerjs/dist/peerjs.min.js")) {
      copyRecursiveSync(
        "node_modules/peerjs/dist/peerjs.min.js",
        "dist/resources/static/libs/peerjs.min.js",
      );
    }
    copyRecursiveSync("src/assets", "dist/resources/static/assets");
    copyRecursiveSync("src/remote", "dist/resources/static/remote");
    copyRecursiveSync("src/control", "dist/resources/static/control");
    copyRecursiveSync("src/games", "dist/resources/static/games");
    copyRecursiveSync("src/cashier", "dist/resources/static/cashier");

    const binDir = path.join("dist", "resources", "bin");
    if (!fs.existsSync(binDir)) {
      fs.mkdirSync(binDir, { recursive: true });
    }

    if (ffmpegPath && fs.existsSync(ffmpegPath)) {
      const binaryName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
      const targetPath = path.join(binDir, binaryName);

      fs.copyFileSync(ffmpegPath, targetPath);

      if (process.platform !== "win32") {
        fs.chmodSync(targetPath, 0o755);
      }
      console.log(`FFmpeg binary staged to ${targetPath}`);
    } else {
      console.warn("WARNING: ffmpeg-static binary not found!");
    }

    if (fs.existsSync("src/index.html"))
      fs.copyFileSync("src/index.html", "dist/resources/static/index.html");

    const windowsDir = "src/windows";
    if (fs.existsSync(windowsDir)) {
      fs.readdirSync(windowsDir).forEach((file) => {
        if (file.endsWith(".html") || file.endsWith(".css")) {
          fs.copyFileSync(
            path.join(windowsDir, file),
            path.join("dist/resources", file),
          );
        }
      });
    }

    const lmDir = path.join(windowsDir, "library-manager");
    if (fs.existsSync(lmDir)) {
      fs.readdirSync(lmDir).forEach((file) => {
        if (file.endsWith(".html") || file.endsWith(".css")) {
          fs.copyFileSync(
            path.join(lmDir, file),
            path.join("dist/resources", file),
          );
        }
      });
    }

    const iconsDir = "src/icons";
    if (fs.existsSync(iconsDir)) {
      fs.readdirSync(iconsDir).forEach((file) => {
        if (
          file.endsWith(".ico") ||
          file.endsWith(".png") ||
          file.endsWith(".icns")
        ) {
          fs.copyFileSync(
            path.join(iconsDir, file),
            path.join("dist/resources", file),
          );
        }
      });
    }

    console.log("Build complete!");
  })
  .catch((err) => {
    console.error("Build failed:", err);
    process.exit(1);
  });
