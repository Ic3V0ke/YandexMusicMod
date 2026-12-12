import { UpdateFailure } from "./errors";

export const UPDATE_REPOSITORY = "Ic3V0ke/YandexMusicMod";
export const RELEASES_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`;
export const DOWNLOAD_URL_PREFIX = `https://github.com/${UPDATE_REPOSITORY}/releases/download/`;
export const RELEASE_URL_PREFIX = `https://github.com/${UPDATE_REPOSITORY}/releases/`;

export type InstallerAsset = {
  url: string;
  name: string;
  size: number;
  sha256: string | null;
};

export type ReleaseInfo = {
  tag: string;
  name: string;
  body: string;
  url: string;
  publishedAt: string;
  asset: InstallerAsset;
};

export function compareVersions(left: string, right: string): number {
  const parse = (value: string) =>
    value
      .trim()
      .replace(/^v/i, "")
      .replace(/-mod$/i, "")
      .split(/[+-]/)[0]!
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

export function isUpdateAvailable(tag: string, currentModVersion: string, currentAppVersion: string): boolean {
  return /^v?\d+\.\d+\.\d+-mod$/i.test(tag)
    ? compareVersions(tag, currentAppVersion) > 0
    : compareVersions(tag, currentModVersion) > 0;
}

export function selectInstallerAsset(assets: any[]): InstallerAsset | null {
  const asset = assets.find(
    (item) =>
      typeof item?.name === "string" &&
      /^(?:YAVIBE|YandexMusicMod)-Setup-\d+\.\d+\.\d+\.exe$/i.test(item.name) &&
      typeof item.browser_download_url === "string" &&
      item.browser_download_url.startsWith(DOWNLOAD_URL_PREFIX),
  );
  if (!asset) return null;
  const digest = typeof asset.digest === "string" ? asset.digest : "";
  return {
    url: asset.browser_download_url,
    name: asset.name,
    size: Number(asset.size) || 0,
    sha256: /^sha256:[a-f0-9]{64}$/i.test(digest) ? digest.slice(7).toLowerCase() : null,
  };
}

export function parseRelease(value: any): ReleaseInfo | null {
  if (value?.draft || value?.prerelease || typeof value?.tag_name !== "string") return null;
  const asset = selectInstallerAsset(Array.isArray(value.assets) ? value.assets : []);
  if (!asset || typeof value.html_url !== "string" || !value.html_url.startsWith(RELEASE_URL_PREFIX)) return null;
  return {
    tag: value.tag_name,
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : value.tag_name,
    body: typeof value.body === "string" ? value.body.trim() : "Описание обновления не добавлено.",
    url: value.html_url,
    publishedAt: typeof value.published_at === "string" ? value.published_at : "",
    asset,
  };
}

export async function fetchLatestRelease(): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let response: Response;
    try {
      response = await fetch(RELEASES_URL, {
        headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new UpdateFailure("timeout");
      if (error instanceof TypeError) throw new UpdateFailure("network");
      throw error;
    }
    if (response.status !== 200) throw new UpdateFailure("http", response.status);
    let release: ReleaseInfo | null;
    try {
      release = parseRelease(await response.json());
    } catch (error) {
      if (controller.signal.aborted) throw new UpdateFailure("timeout");
      if (error instanceof SyntaxError) throw new UpdateFailure("invalid-release");
      throw error;
    }
    if (!release) throw new UpdateFailure("invalid-release");
    return release;
  } finally {
    clearTimeout(timer);
  }
}
