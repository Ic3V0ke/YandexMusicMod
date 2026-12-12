export type TogetherProfile = {
  code: string;
  name: string;
};

export type FriendRelation = "friend" | "incoming" | "outgoing";

export type FriendRecord = {
  code: string;
  name: string;
  relation: FriendRelation;
  addedAt: number;
};

export type FriendView = FriendRecord & {
  online: boolean;
  canJoin: boolean;
};

export type TogetherSettings = {
  enabled: boolean;
  sharing: boolean;
  profanity: boolean;
};

export type NetworkStatus = "starting" | "online" | "reconnecting" | "offline" | "error";

export type SessionInvite = {
  sessionId: string;
  host: TogetherProfile;
  track: SessionTrack | null;
  createdAt: number;
};

export type SessionTrack = {
  id: string;
  albumId: string | null;
  title: string;
  artists: string;
  cover: string | null;
  duration: number;
};

export type SessionPlaybackState = {
  sessionId: string;
  revision: number;
  rate?: number;
  host: TogetherProfile;
  members: TogetherProfile[];
  track: SessionTrack | null;
  playing: boolean;
  position: number;
  sentAt: number;
};

export type SessionRole = "host" | "listener";
export type SessionConnectionStatus = "connecting" | "active" | "reconnecting";

export type SessionView = {
  role: SessionRole;
  rate: number;
  legacyRate: boolean;
  status: SessionConnectionStatus;
  sessionId: string;
  host: TogetherProfile;
  members: TogetherProfile[];
  track: SessionTrack | null;
  playing: boolean;
  position: number;
  updatedAt: number;
};

export type SessionNotice = {
  id: number;
  text: string;
};

export type TogetherSnapshot = {
  ready: boolean;
  profile: TogetherProfile;
  network: NetworkStatus;
  networkError: string | null;
  friends: FriendView[];
  settings: TogetherSettings;
  invite: SessionInvite | null;
  session: SessionView | null;
  notice: SessionNotice | null;
};

export type ClockPingMessage = {
  v: 1;
  type: "clock-ping";
  t0: number;
};

export type ClockPongMessage = {
  v: 1;
  type: "clock-pong";
  t0: number;
  t1: number;
  t2: number;
};

export type SessionCommand =
  | { action: "toggle" }
  | { action: "next" }
  | { action: "previous" }
  | { action: "seek"; position: number }
  | { action: "play-track"; trackId: string; albumId: string | null };

export type WireMessage =
  | { v: 1; type: "friend-request"; profile: TogetherProfile }
  | { v: 1; type: "friend-accepted"; profile: TogetherProfile }
  | { v: 1; type: "friend-rejected" }
  | { v: 1; type: "friend-remove" }
  | { v: 1; type: "presence"; profile: TogetherProfile; invite: SessionInvite | null }
  | ClockPingMessage
  | ClockPongMessage
  | { v: 1; type: "session-invite"; invite: SessionInvite }
  | { v: 1; type: "session-join"; supportsRate?: boolean; sessionId: string }
  | { v: 1; type: "session-decline"; sessionId: string }
  | { v: 1; type: "session-state"; state: SessionPlaybackState }
  | { v: 1; type: "session-command"; sessionId: string; commandId: string; command: SessionCommand }
  | { v: 1; type: "session-leave"; sessionId: string }
  | { v: 1; type: "session-end"; sessionId: string; reason: "host-left" | "pause-timeout" | "sharing-disabled" }
  | { v: 1; type: "session-error"; sessionId: string; message: string };

export function isWireMessage(value: unknown): value is WireMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<WireMessage>;
  return message.v === 1 && typeof message.type === "string";
}
