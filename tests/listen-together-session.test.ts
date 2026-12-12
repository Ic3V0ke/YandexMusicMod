import { beforeEach, describe, expect, mock, test } from "bun:test";
import { PAUSE_TIMEOUT_MS } from "../src/mod/features/listen-together/sync";
import type {
  FriendRecord,
  SessionInvite,
  TogetherProfile,
  WireMessage,
} from "../src/mod/features/listen-together/types";

const hostProfile: TogetherProfile = { code: "YM-111111-111111-111111-111111", name: "Ведущий" };
const friendProfile: TogetherProfile = { code: "YM-222222-222222-222222-222222", name: "Друг" };
let nowPlaying: any;
let sent: Array<{ code: string; message: WireMessage }>;

const sonata: any = {
  state: {
    playerState: { status: { value: "playing" }, progress: { value: { position: 0, duration: 200 } } },
    queueState: {
      currentEntity: { value: { entity: { data: { meta: { id: "42", albums: [{ id: 7 }] } } } } },
    },
  },
  togglePause() {
    nowPlaying.playing = !nowPlaying.playing;
  },
  moveForward() {
    nowPlaying.id = "next";
  },
  moveBackward() {
    nowPlaying.id = "previous";
  },
  setProgress(position: number) {
    nowPlaying.position = position;
  },
  playContext(context: any) {
    nowPlaying.id = String(context.contextData.meta.id).split(":")[0];
    nowPlaying.playing = true;
  },
};

mock.module("~/mod/features/stats/playback", () => ({
  getSonata: () => sonata,
  readNowPlaying: () => nowPlaying,
  playTrackById: (id: string) => {
    nowPlaying.id = id;
    nowPlaying.playing = true;
    return true;
  },
  seekTo: (position: number) => {
    nowPlaying.position = position;
    return true;
  },
  skipNext: () => sonata.moveForward(),
  skipPrevious: () => sonata.moveBackward(),
  togglePlayback: () => sonata.togglePause(),
}));

mock.module("~/mod/features/lyrics/playback", () => ({
  getPlayback: () => ({
    position: nowPlaying.position,
    duration: nowPlaying.duration,
    playing: nowPlaying.playing,
    canSeek: true,
  }),
  seekTo: (position: number) => {
    nowPlaying.position = position;
    return true;
  },
}));

const { TogetherPlayback } = await import("../src/mod/features/listen-together/session");

function makePlayback(getRate = () => 1) {
  const friends: FriendRecord[] = [{ ...friendProfile, relation: "friend", addedAt: Date.now() }];
  const bridge = {
    getRate,
    getProfile: () => hostProfile,
    getSettings: () => ({ enabled: true, sharing: true, profanity: false }),
    getOnlineFriends: () => friends,
    isFriend: (code: string) => code === friendProfile.code,
    send: (code: string, message: WireMessage) => {
      sent.push({ code, message });
      return true;
    },
    getClockOffset: () => 0,
    onChanged: () => {},
  };
  return new TogetherPlayback(bridge);
}

function invite(): SessionInvite {
  return { sessionId: "session-1", host: friendProfile, track: null, createdAt: Date.now() };
}

beforeEach(() => {
  sent = [];
  nowPlaying = { id: "42", title: "Трек", artists: "Артист", cover: null, duration: 200, position: 10, playing: true };
  delete sonata.__listenTogetherPatched;
});

describe("listen together hosted room", () => {
  test("invites friends, accepts members and closes after ten paused minutes", async () => {
    const playback = makePlayback() as any;
    playback.tick();

    expect(playback.session.role).toBe("host");
    expect(sent.some((packet) => packet.message.type === "session-invite")).toBeTrue();

    playback.handleMessage(friendProfile.code, { v: 1, type: "session-join", sessionId: playback.session.sessionId });
    expect(playback.session.members).toHaveLength(2);
    expect(sent.some((packet) => packet.message.type === "session-state")).toBeTrue();

    playback.handleMessage(friendProfile.code, {
      v: 1,
      type: "session-command",
      sessionId: playback.session.sessionId,
      commandId: "command-1",
      command: { action: "toggle" },
    });
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(nowPlaying.playing).toBeFalse();

    playback.host.pauseStartedAt = Date.now() - PAUSE_TIMEOUT_MS - 1;
    playback.tick();
    expect(playback.session).toBeNull();
    expect(
      sent.some((packet) => packet.message.type === "session-end" && packet.message.reason === "pause-timeout"),
    ).toBeTrue();
  });
});

describe("listen together listener", () => {
  test("joins, applies remote playback and routes native controls to the host", async () => {
    const playback = makePlayback() as any;
    const invitation = invite();
    playback.handleMessage(friendProfile.code, { v: 1, type: "session-invite", invite: invitation });
    playback.acceptInvite();
    expect(sent.some((packet) => packet.message.type === "session-join")).toBeTrue();

    playback.handleMessage(friendProfile.code, {
      v: 1,
      type: "session-state",
      state: {
        sessionId: invitation.sessionId,
        revision: 1,
        host: friendProfile,
        members: [friendProfile, hostProfile],
        track: { id: "42", albumId: "7", title: "Трек", artists: "Артист", cover: null, duration: 200 },
        playing: true,
        position: 40,
        sentAt: Date.now(),
      },
    });
    await playback.applyChain;
    expect(nowPlaying.position).toBeGreaterThanOrEqual(40);

    nowPlaying.position = 40;
    playback.tick();
    const playingBefore = nowPlaying.playing;
    sonata.togglePause();
    expect(nowPlaying.playing).toBe(playingBefore);
    expect(
      sent.some((packet) => packet.message.type === "session-command" && packet.message.command.action === "toggle"),
    ).toBeTrue();
  });

  test("does not spam a declined invite but allows an explicit manual join", () => {
    const playback = makePlayback() as any;
    const invitation = invite();
    playback.handleMessage(friendProfile.code, { v: 1, type: "session-invite", invite: invitation });
    playback.declineInvite();
    expect(playback.invite).toBeNull();

    playback.handleMessage(friendProfile.code, { v: 1, type: "session-invite", invite: invitation });
    expect(playback.invite).toBeNull();
    expect(playback.getAvailableInvite(friendProfile.code)?.sessionId).toBe(invitation.sessionId);

    playback.joinFriend(friendProfile.code);
    expect(sent.filter((packet) => packet.message.type === "session-join")).toHaveLength(1);
  });
});

test("tempo changes immediately, falls back for legacy peers and restores on leave", () => {
  let rate = 1.4;
  const room = makePlayback(() => rate) as any;
  room.tick();
  const sessionId = room.session.sessionId;
  const join = { v: 1, type: "session-join", sessionId };
  room.handleMessage(friendProfile.code, { ...join, supportsRate: true });
  expect(room.session.rate).toBe(1.4);
  rate = .85;
  room.rateChanged();
  expect(sent.at(-1)?.message).toMatchObject({ type: "session-state", state: { rate } });
  room.handleMessage(friendProfile.code, join);
  expect(room.session.rate).toBe(1);
  room.handleMessage(friendProfile.code, { v: 1, type: "session-leave", sessionId });
  expect(room.session.rate).toBe(.85);
});
