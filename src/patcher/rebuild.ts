// Быстрая пересборка мода без повторного скачивания клиента Яндекс Музыки.
// Берёт последнюю версию из .versions/<version>/src (распакованный оригинал) и заново накладывает мод.
// Использование: bun run rebuild [версия]
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "url";
import { patchAndBuild } from "./patcher";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const versionsDir = path.resolve(__dirname, "..", "..", ".versions");

const compareVersions = (a: string, b: string) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const available = fs.existsSync(versionsDir)
  ? fs
      .readdirSync(versionsDir)
      .filter((name) => fs.existsSync(path.join(versionsDir, name, "src", "index.js")))
      .sort(compareVersions)
  : [];

const version = process.argv[2] ?? available.at(-1);

if (!version || !available.includes(version)) {
  console.error(`Нет распакованной версии${version ? ` ${version}` : ""}. Доступно: ${available.join(", ") || "ничего"}. Сначала выполните bun start.`);
  process.exit(1);
}

console.log(`Пересборка мода для версии ${version}`);
const result = await patchAndBuild(version);
if (!result) process.exit(1);
