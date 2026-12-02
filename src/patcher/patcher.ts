import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "url";
import asar from "asar";
import { prettifyDirectory } from "./prettier";
const _7z = require("7zip-min");
import { $ } from "bun";

import { downloadBuild } from "./api";
import type { AppBuild } from "~/types/AppBuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const __projectRoot = path.resolve(__dirname, "..", "..");

export async function processBuild(build: AppBuild) {
  const buildDir = path.resolve(path.join(__projectRoot, ".versions", build.version));
  const tempDir = path.join(buildDir, "temp");
  const buildBinaryPath = path.join(tempDir, "build.bin");
  const extractDir = path.join(tempDir, "extracted");
  const buildSourceDir = path.join(buildDir, "src");
  const buildModdedDir = path.join(buildDir, "mod");
  const modSorcesDir = path.join(__projectRoot, "src/mod");
  const modCompiledDir = path.join(__projectRoot, "src/mod/dist");
  const progressArray: string[] = [];

  const logProgress = (message: string) => {
    progressArray.push(message);
    console.log(progressArray.at(-1));
  };

  if (fs.existsSync(buildDir)) {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }

  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(extractDir, { recursive: true });
  fs.mkdirSync(buildSourceDir, { recursive: true });
  fs.mkdirSync(buildModdedDir, { recursive: true });

  logProgress(`[1] Downloading build ${build.version}`);

  const downloadResult = await downloadBuild(build, buildBinaryPath);

  if (downloadResult.isErr()) {
    logProgress(`❌ Failed to download build ${build.version}: ${downloadResult.error}`);
    return;
  } else {
    logProgress(`✔️   Done`);
  }

  logProgress(`[2] Extracting build ${build.version} to ${extractDir}`);

  try {
    await _7z.unpack(buildBinaryPath, extractDir);
    logProgress(`✔️   Done`);
  } catch (error) {
    logProgress(`❌ Failed to extract build ${build.version}: ${error}`);
    return;
  }

  logProgress(`[3] Find and extract app.asar`);

  const appAsarPath = path.resolve(path.join(extractDir, "resources", "app.asar"));
  const appIconPath = path.resolve(path.join(extractDir, "resources", "assets", "icon.ico"));

  if (appAsarPath) {
    logProgress(`✔️   Found app.asar`);
  } else {
    logProgress(`❌ app.asar was not found inside the extracted installer for ${build.version}`);
    return;
  }

  if (appIconPath) {
    logProgress(`✔️   Found app icon`);
    fs.copyFileSync(appIconPath, path.join(buildDir, "icon.ico"));
  } else {
    logProgress(`❌ app icon was not found inside the extracted installer for ${build.version}`);
    return;
  }

  try {
    asar.extractAll(appAsarPath, buildSourceDir);
    logProgress(`✔️   Extracted app.asar`);
  } catch (error) {
    logProgress(`❌ Failed to extract app.asar: ${error}`);
    return;
  }

  try {
    fs.mkdirSync(path.join(buildDir, "src", "assets"));
    fs.copyFileSync(appIconPath, path.join(buildDir, "src", "assets", "icon.ico"));
    fs.copyFileSync(path.join(__projectRoot, "yaicon.png"), path.join(buildDir, "src", "assets", "icon.png"));
    logProgress(`✔️   Extracted app icons`);
  } catch (error) {
    logProgress(`❌ Failed to extract app.asar: ${error}`);
    return;
  }

  logProgress(`[4] Cleaning up temporary files`);

  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
    logProgress(`✔️   Done`);
  } catch (error) {
    logProgress(`❌ Failed to clean up temporary files: ${error}`);
    return;
  }

  return patchAndBuild(build.version, logProgress, progressArray);
}

/**
 * Шаги 5+ : наложение мода на уже распакованные исходники .versions/<version>/src и сборка установщика.
 * Используется и полной сборкой, и быстрой пересборкой без скачивания клиента (bun run rebuild).
 */
export async function patchAndBuild(
  version: string,
  logProgress: (message: string) => void = console.log,
  progressArray: string[] = [],
) {
  const buildDir = path.resolve(path.join(__projectRoot, ".versions", version));
  const buildSourceDir = path.join(buildDir, "src");
  const buildModdedDir = path.join(buildDir, "mod");
  const modSorcesDir = path.join(__projectRoot, "src/mod");
  const modCompiledDir = path.join(__projectRoot, "src/mod/dist");

  if (!fs.existsSync(path.join(buildSourceDir, "index.js"))) {
    logProgress(`❌ Original sources were not found in ${buildSourceDir}`);
    return;
  }

  if (fs.existsSync(buildModdedDir)) {
    fs.rmSync(buildModdedDir, { recursive: true, force: true });
  }
  fs.mkdirSync(buildModdedDir, { recursive: true });

  logProgress(`[5] Copy sources before modding`);

  try {
    fs.cpSync(buildSourceDir, buildModdedDir, { recursive: true });
    logProgress(`✔️   Done`);
  } catch (error) {
    logProgress(`❌ Failed to copy sources before modding: ${error}`);
    return;
  }

  logProgress(`[6] Patching app.asar`);

  // Key files for patching
  const staticFiles = {
    packageJson: path.join(buildModdedDir, "package.json"),
    indexJs: path.join(buildModdedDir, "index.js"),
    preloadJs: path.join(buildModdedDir, "preload.js"),
  };

  logProgress(`🛠️  Locate static files [${Object.keys(staticFiles).join(", ")}]`);

  for (const file of Object.keys(staticFiles) as (keyof typeof staticFiles)[]) {
    if (fs.existsSync(staticFiles[file])) {
      logProgress(`✔️   Found ${file}`);
    } else {
      logProgress(`❌ ${file} was not found inside the sources for ${build.version}`);
      return;
    }
  }

  logProgress(`🛠️  Patch package.json`);

  let packageJsonContents = JSON.parse(fs.readFileSync(staticFiles.packageJson, "utf8"));
  const rootPackageJsonContents = JSON.parse(fs.readFileSync(path.join(__projectRoot, "package.json"), "utf8"));

  packageJsonContents.dependencies = packageJsonContents.dependencies || {};
  packageJsonContents.devDependencies = packageJsonContents.devDependencies || {};

  const bannedDependencies = ["@yandex-chats/signer"];
  packageJsonContents.dependencies = Object.fromEntries(
    Object.entries(packageJsonContents.dependencies).filter(([key]) => !bannedDependencies.includes(key)),
  );
  packageJsonContents.devDependencies = Object.fromEntries(
    Object.entries(packageJsonContents.devDependencies).filter(([key]) => !bannedDependencies.includes(key)),
  );
  packageJsonContents.name = "YandexMusicMod";
  packageJsonContents.author = "Stephanzion [github.com/Stephanzion]";
  packageJsonContents.build = {
    appId: "ru.yandex.desktop.music.mod",
    productName: "YAVIBE",
    win: {
      icon: "assets/icon.ico",
      requestedExecutionLevel: "requireAdministrator",
    },
    nsis: {
      artifactName: `YAVIBE-Setup-${rootPackageJsonContents.version}.exe`,
    },
    mac: {
      icon: "assets/icon.ico",
    },
    linux: {
      icon: "assets/icon.png",
    },
    extraResources: [
      {
        from: "assets/",
        to: "assets/",
        filter: ["**/*"],
      },
    ],
  };

  logProgress(`🛠️  Merge dependencies`);

  if (!packageJsonContents.dependencies) packageJsonContents.dependencies = {};
  for (const key of Object.keys(rootPackageJsonContents.dependencies)) {
    packageJsonContents.dependencies[key] = rootPackageJsonContents.dependencies[key];
  }

  if (!packageJsonContents.devDependencies) packageJsonContents.devDependencies = {};
  for (const key of Object.keys(rootPackageJsonContents.devDependencies)) {
    packageJsonContents.devDependencies[key] = rootPackageJsonContents.devDependencies[key];
  }

  // Приватные пакеты Яндекса недоступны в npm: берём их из node_modules оригинальной сборки
  // и подключаем как локальные (file:), чтобы bun install и electron-builder их не искали в реестре
  for (const name of Object.keys(packageJsonContents.dependencies)) {
    if (!name.startsWith("@yandex-music-int/")) continue;

    const bundledPackageDir = path.join(buildSourceDir, "node_modules", name);
    if (!fs.existsSync(bundledPackageDir)) {
      logProgress(`❌ Private dependency ${name} was not found in the original node_modules`);
      return;
    }

    const vendorDir = path.join(buildModdedDir, "vendor", name.replace("/", "__"));
    fs.cpSync(bundledPackageDir, vendorDir, { recursive: true });
    packageJsonContents.dependencies[name] = `file:./vendor/${name.replace("/", "__")}`;
    logProgress(`✔️   Vendored private dependency ${name}`);
  }

  fs.writeFileSync(staticFiles.packageJson, JSON.stringify(packageJsonContents, null, 2));

  logProgress(`✔️   Done`);

  logProgress(`🛠️  Apply patches to index.js`);

  let indexJsContents = fs.readFileSync(staticFiles.indexJs, "utf8");

  indexJsContents =
    `
    const yandexMusicMod_fs = require("fs");
    const yandexMusicMod_path = require("path");
    const yandexMusicMod_electron = require("electron");
    const yandexMusicMod_appFolder = yandexMusicMod_electron.app.getPath("userData");
    const yandexMusicMod_settingsFilePath = yandexMusicMod_path.join(yandexMusicMod_appFolder, "mod_settings.json");
    let enableSystemToolbar = false;
    try {
      enableSystemToolbar = JSON.parse(yandexMusicMod_fs.readFileSync(yandexMusicMod_settingsFilePath, "utf8"))["devtools/systemToolbar"];
    } catch (e) {}\n\n` + indexJsContents;

  const nativeUpdater = "updater = new Updater();";
  if (!indexJsContents.includes(nativeUpdater)) {
    logProgress(`❌ Updater factory is not found in index.js`);
    return;
  }
  // YAVIBE checks GitHub Releases. Keep the native updater session available for certificate verification.
  indexJsContents = indexJsContents.replace(
    nativeUpdater,
    `updater = new class extends Updater {
      constructor() {
        super();
        electronUpdater.autoUpdater.autoInstallOnAppQuit = false;
      }

      start() {}
      async check() {}
      install() {}
    }();`,
  );

  if (/minWidth:\s768/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(/minWidth:\s768/g, "minWidth: 360");
  } else {
    logProgress(`❌ "minWidth: 768" is not found in index.js`);
    return;
  }

  if (/minHeight:\s650/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(/minHeight:\s650/g, "minHeight: 550");
  } else {
    logProgress(`❌ "minHeight: 650" is not found in index.js`);
    return;
  }

  if (/titleBarStyle:\s"hidden"/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(
      /titleBarStyle:\s"hidden"/g,
      "titleBarStyle: !enableSystemToolbar ? 'hidden' : 'default'",
    );
  } else {
    logProgress(`❌ "titleBarStyle: 'hidden'" is not found in index.js`);
    return;
  }

  if (/const window = new electron.BrowserWindow\({\s+show: false/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(
      /const window = new electron.BrowserWindow\({\s+show: false/g,
      "const window = new electron.BrowserWindow({\n show: true",
    );
  } else {
    logProgress(`❌ "const window = new electron.BrowserWindow({ show: false" is not found in index.js`);
    return;
  }

  if (/const webPreferences = {/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(
      /const webPreferences = {/g,
      "const webPreferences = {\n devTools: true, \n",
    );
  } else {
    logProgress(`❌ "const webPreferences = {" is not found in index.js`);
    return;
  }

  if (/webSecurity: true/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(/webSecurity: true/g, "webSecurity: false \n");
  } else {
    logProgress(`❌ "webSecurity: true" is not found in index.js`);
    return;
  }

  // Автоматически открывать devtools при запуске приложения
  if (/return window/g.test(indexJsContents)) {
    if (process.env.AUTO_OPEN_DEVTOOLS?.toLowerCase() === "true")
      indexJsContents = indexJsContents.replace(
        /return window/g,
        "window.webContents.openDevTools();\n" + "return window",
      );
  } else {
    logProgress(`❌ "return window" is not found in index.js`);
    return;
  }

  if (/window.once\("ready-to-show", \(\) => {/g.test(indexJsContents)) {
    indexJsContents = indexJsContents.replace(
      /window.once\("ready-to-show", \(\) => {/g,
      'window.once("ready-to-show", () => {' +
        `
           // Register Ctrl+Shift+I to open DevTools
            electron.globalShortcut.register("CommandOrControl+Shift+I", () => {
              const focusedWindow = electron.BrowserWindow.getFocusedWindow();
              if (focusedWindow) {
                focusedWindow.webContents.toggleDevTools();
              }
            });
          `,
    );
  } else {
    logProgress(`❌ "window.once("ready-to-show", () => {" is not found in index.js`);
    return;
  }

  // Отключить аналитику
  if (/return window/g.test(indexJsContents)) {
    const blockedAnalyticsUrls = [
      "https://yandex.ru/clck/*",
      "https://mc.yandex.ru/*",
      "https://api.music.yandex.net/dynamic-pages/trigger/*",
      "https://api.music.yandex.net/lyric-views",
      "https://log.strm.yandex.ru/*",
      "https://api.acquisition-gwe.plus.yandex.net/*",
      "https://api.events.plus.yandex.net/*",
      "https://events.plus.yandex.net/*",
      "https://plus.yandex.net/*",
      "https://yandex.ru/ads/*",
      "https://strm.yandex.ru/ping",
    ];

    indexJsContents = indexJsContents.replace(
      /return window/g,
      `
      window.webContents.session.webRequest.onBeforeRequest(
        {
          urls: ${JSON.stringify(blockedAnalyticsUrls)},
        },
        (details, callback) => {
          callback({ cancel: true });
        },
      );

      window.webContents.session.webRequest.onBeforeSendHeaders(
      {
        urls: ["https://api.music.yandex.net/*"],
      },
      (details, callback) => {
        const bannedHeaders = ["x-yandex-music-device", "x-request-id"];
        bannedHeaders.forEach((header) => {
          details.requestHeaders[header] = undefined;
        });
        callback({ requestHeaders: details.requestHeaders });
      },
    );` + "return window",
    );
  } else {
    logProgress(`❌ "return window" is not found in index.js`);
    return;
  }

  fs.writeFileSync(staticFiles.indexJs, indexJsContents);

  logProgress(`✔️   Done`);

  logProgress(`🛠️  Remove startup video intro`);

  const splashScreenPath = path.join(buildModdedDir, "app", "media", "splash_screen");
  if (fs.existsSync(splashScreenPath)) {
    fs.rmSync(splashScreenPath, { recursive: true, force: true });
    logProgress(`✔️   Done`);
  } else {
    logProgress(`❌ Splash screen was not found inside the sources for ${build.version}`);
    return;
  }

  logProgress(`🛠️  Copy mods to build`);

  const modPreloadScript = path.join(modSorcesDir, "preload.ts");
  const modMainScript = path.join(modSorcesDir, "main.js");

  console.log(`\n---- 🚧 Building renderer.js ----`);

  // Не через `bun ui:build`: тот запускает ярлык node_modules/.bin/vite.exe,
  // а Smart App Control блокирует неподписанные exe ("bun: unknown error")
  await $`bun ./node_modules/vite/bin/vite.js build`;

  console.log(`\n---- 🚧 Building preload.js ----`);

  let buildResult = await Bun.build({
    target: "browser",
    format: "cjs",
    sourcemap: "linked",
    minify: false,
    entrypoints: [modPreloadScript],
    outdir: modCompiledDir,
  });

  let preloadJsContents =
    fs.readFileSync(staticFiles.preloadJs, "utf8") +
    `\n\n// yandexMusicMod preload.js\n(async () => {
        ${fs.readFileSync(path.join(modCompiledDir, "preload.js"), "utf8")}
      })();`;

  indexJsContents += `\n\n// yandexMusicMod main.js\n(async () => { 
        ${fs.readFileSync(modMainScript, "utf8")}
      })();`;

  logProgress(`🛠️  Copy discordRPC script to index.js`);

  indexJsContents = indexJsContents.replaceAll(
    'mod_require("discordRPC");',
    `\n\n// yandexMusicMod preload.js\n(async () => {
        ${fs.readFileSync(path.join(__projectRoot, "src/mod/features/utils/discordRPC.js"), "utf8")} 
      })();`,
  );

  logProgress(`✔️   Done`);

  fs.cpSync(path.join(modCompiledDir), path.join(buildModdedDir, "app", "yandexMusicMod"), {
    recursive: true,
  });
  fs.copyFileSync(path.join(modSorcesDir, "lyrics-codec.cjs"), path.join(buildModdedDir, "lyrics-codec.cjs"));

  let modRendererContents = fs.readFileSync(path.join(buildModdedDir, "app", "yandexMusicMod", "renderer.js"), "utf8");

  modRendererContents = `(function () {\n${modRendererContents}\n})()`;

  fs.writeFileSync(path.join(buildModdedDir, "app", "yandexMusicMod", "renderer.js"), modRendererContents);

  const appPath = path.join(buildModdedDir, "app");
  const htmlFiles = (fs.readdirSync(appPath, { recursive: true }) as string[]).filter((file) => file.endsWith(".html"));

  for (const htmlFile of htmlFiles) {
    const fullHtmlPath = path.join(appPath, htmlFile);
    console.log("patching html file", fullHtmlPath);
    const htmlFileContents = fs.readFileSync(fullHtmlPath, "utf8");
    fs.writeFileSync(
      fullHtmlPath,
      htmlFileContents.replace(
        "<head>",
        `<head><script src="/yandexMusicMod/renderer.js"></script>
        <link rel="stylesheet" href="/yandexMusicMod/renderer.css">`,
      ),
    );
  }

  fs.writeFileSync(staticFiles.indexJs, indexJsContents);
  fs.writeFileSync(staticFiles.preloadJs, preloadJsContents);

  logProgress(`✔️   Done`);

  logProgress(`🛠️  Prettify all files in ${buildModdedDir}`);

  await prettifyDirectory(buildModdedDir);

  logProgress(`✔️   Done`);

  logProgress(`🛠️  Build modded app`);

  await $`bun install`.cwd(buildModdedDir);

  // await $`bunx electron .`.cwd(buildModdedDir);

  // Без nsis-no-exec.cjs Smart App Control блокирует временный exe, который запускает electron-builder
  // В NODE_OPTIONS обратная косая черта считается экранированием, поэтому путь с прямыми
  const preload = path.join(__dirname, "nsis-no-exec.cjs").replaceAll("\\", "/");
  const nodeOptions = [process.env.NODE_OPTIONS, `--require "${preload}"`].filter(Boolean).join(" ");
  await $`bun x electron-builder`.cwd(buildModdedDir).env({ ...process.env, NODE_OPTIONS: nodeOptions });

  logProgress(`✔️   Done`);

  return progressArray;
}
