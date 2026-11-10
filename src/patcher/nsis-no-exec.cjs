// Подключается к electron-builder через NODE_OPTIONS=--require (см. patcher.ts).
//
// Собирая NSIS-установщик, electron-builder на Windows запускает временную неподписанную заглушку,
// чтобы та выписала деинсталлятор. Smart App Control такой exe блокирует, и сборка падает с "spawn UNKNOWN".
// На macOS electron-builder вместо запуска читает деинсталлятор прямо из файла (UninstallerReader, чистый JS).
// Здесь этот путь включается и на Windows. Если чтение не удастся, electron-builder сам вернётся к запуску exe.

if (process.platform === "win32") {
  const Module = require("module");
  const originalLoad = Module._load;

  Module._load = function (request, parent, isMain) {
    const exports = originalLoad.apply(this, arguments);
    if (
      typeof request === "string" &&
      /[\\/]macosVersion(\.js)?$/.test(request) &&
      exports &&
      typeof exports.isMacOsCatalina === "function" &&
      parent &&
      /[\\/]nsis[\\/]/.test(parent.filename || "")
    ) {
      exports.isMacOsCatalina = () => true;
    }
    return exports;
  };
}
