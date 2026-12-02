import { describe, expect, test } from "bun:test";
import {
  compareVersions,
  isUpdateAvailable,
  parseRelease,
  selectInstallerAsset,
} from "../src/mod/features/updates/github";

const asset = {
  name: "YandexMusicMod-Setup-5.124.1.exe",
  size: 145051245,
  digest: "sha256:09a0f279733f910ad6bfa924c7329f74da6b5868cf1241af821b84ad0bb3093d",
  browser_download_url:
    "https://github.com/Ic3V0ke/YandexMusicMod/releases/download/v5.124.1-mod/YandexMusicMod-Setup-5.124.1.exe",
};

describe("GitHub updater versions", () => {
  test("compares numeric versions", () => {
    expect(compareVersions("v2.3.0", "2.2.0")).toBe(1);
    expect(compareVersions("2.2.0", "2.2.0")).toBe(0);
    expect(compareVersions("2.1.9", "2.2.0")).toBe(-1);
    expect(compareVersions("2.10.0", "2.9.9")).toBe(1);
  });

  test("does not treat the current app-tagged release as a mod update", () => {
    expect(isUpdateAvailable("v5.124.1-mod", "2.2.0", "5.124.1")).toBeFalse();
    expect(isUpdateAvailable("v5.124.2-mod", "2.2.0", "5.124.1")).toBeTrue();
    expect(isUpdateAvailable("v2.3.0", "2.2.0", "5.124.1")).toBeTrue();
    expect(isUpdateAvailable("v2.2.0", "2.2.0", "5.124.1")).toBeFalse();
  });

  test("tracks YAVIBE versions independently of the desktop client version", () => {
    expect(isUpdateAvailable("v1.0.0", "1.0.0", "5.124.1")).toBeFalse();
    expect(isUpdateAvailable("v1.0.1", "1.0.0", "5.124.1")).toBeTrue();
  });
});

describe("GitHub release assets", () => {
  test("selects only the signed mod installer", () => {
    expect(selectInstallerAsset([asset])?.sha256).toBe(
      "09a0f279733f910ad6bfa924c7329f74da6b5868cf1241af821b84ad0bb3093d",
    );
    expect(selectInstallerAsset([{ ...asset, name: "YandexMusicMod-Setup-5.124.1.exe.blockmap" }])).toBeNull();
    expect(selectInstallerAsset([{ ...asset, browser_download_url: "https://example.com/update.exe" }])).toBeNull();
  });

  test("accepts the YAVIBE installer from the release repository", () => {
    const name = "YAVIBE-Setup-1.0.0.exe";
    const browser_download_url = `https://github.com/Ic3V0ke/YandexMusicMod/releases/download/v1.0.0/${name}`;
    expect(selectInstallerAsset([{ ...asset, name, browser_download_url }])).toMatchObject({
      name,
      url: browser_download_url,
    });
  });

  test("parses a stable release and rejects drafts and prereleases", () => {
    const release = parseRelease({
      tag_name: "v5.124.1-mod",
      name: "Новая версия",
      body: "Исправления и улучшения",
      html_url: "https://github.com/Ic3V0ke/YandexMusicMod/releases/tag/v5.124.1-mod",
      published_at: "2026-11-10T12:32:41Z",
      assets: [asset],
      draft: false,
      prerelease: false,
    });
    expect(release?.tag).toBe("v5.124.1-mod");
    expect(release?.body).toBe("Исправления и улучшения");
    expect(parseRelease({ tag_name: "v2.3.0", draft: true, assets: [asset] })).toBeNull();
    expect(parseRelease({ tag_name: "v2.3.0", prerelease: true, assets: [asset] })).toBeNull();
  });
});
