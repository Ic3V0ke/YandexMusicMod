import { describe, expect, test } from "bun:test";
import { PreviewReleases } from "../src/mod/features/transition-engine/preview-releases";

describe("preview releases and playback ownership", () => {
  test("different or unidentified recordings never wait for a retiring preview", async () => {
    const releases=new PreviewReleases();
    let done!:()=>void;
    releases.retire("42",new Promise<void>(r=>{done=r}));
    expect(releases.busy).toBe(true);
    expect(releases.forTrack("43")).toBeUndefined();
    expect(releases.forTrack(undefined)).toBeUndefined();
    const matching=releases.forTrack(42);
    expect(matching).toBeDefined();
    done();
    await matching;
    expect(releases.busy).toBe(false);
  });
  test("failed or overlapping releases clear only their own recording", async () => {
    const releases=new PreviewReleases();
    let done!:()=>void;
    releases.retire("X",Promise.reject(new Error("Native adapter detached")));
    releases.retire("X",new Promise<void>(r=>{done=r}));
    await Promise.resolve();
    expect(releases.forTrack("X")).toBeDefined();
    const wait=releases.forTrack("X");
    done();
    await wait;
    expect(releases.forTrack("X")).toBeUndefined();
  });
});
