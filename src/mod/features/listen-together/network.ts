import Peer, { type DataConnection } from "peerjs";
import { createIceConfig } from "./ice";
import { codeToPeerId, peerIdToCode } from "./identity";
import { TogetherRelay } from "./relay";
import { isWireMessage, type NetworkStatus, type WireMessage } from "./types";

type ConnectionRecord = {
  connection: DataConnection;
  outgoing: boolean;
};

export type NetworkCallbacks = {
  onStatus: (status: NetworkStatus, error?: string) => void;
  onOpen: (code: string) => void;
  onClose: (code: string) => void;
  onMessage: (code: string, message: WireMessage) => void;
};

export class TogetherNetwork {
  private peer: Peer | null = null;
  private readonly connections = new Map<string, ConnectionRecord>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private starting = false;
  private peerConnected = false;
  private relayReady = false;
  private readonly relay: TogetherRelay;
  private readonly relayLastSeen = new Map<string, number>();
  private relayOfflineTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly ownCode: string,
    private readonly callbacks: NetworkCallbacks,
  ) {
    this.relay = new TogetherRelay(ownCode, {
      onStatus: (connected) => {
        this.relayReady = connected;
        if (connected) this.callbacks.onStatus("online");
        else if (!this.peerConnected && !this.stopped) this.callbacks.onStatus("reconnecting");
      },
      onMessage: (code, message) => this.onRelayMessage(code, message),
    });
  }

  async start(): Promise<void> {
    if (this.starting || (this.peer && !this.peer.destroyed)) return;
    this.stopped = false;
    this.starting = true;
    this.callbacks.onStatus("starting");
    this.relay.start();
    if (!this.relayOfflineTimer) this.relayOfflineTimer = setInterval(() => this.pruneRelayContacts(), 5000);

    try {
      const config = await createIceConfig();
      if (this.stopped) return;
      this.peer = new Peer(codeToPeerId(this.ownCode), { debug: 0, config });
      this.bindPeer(this.peer);
    } catch (error) {
      this.callbacks.onStatus("error", error instanceof Error ? error.message : String(error));
    } finally {
      this.starting = false;
    }
  }

  connect(code: string): void {
    if (this.stopped || !this.peer || this.peer.destroyed || this.peer.disconnected) return;
    if (this.connections.has(code)) return;

    try {
      const connection = this.peer.connect(codeToPeerId(code), {
        label: "listen-together-v1",
        metadata: { code: this.ownCode },
        serialization: "json",
        reliable: true,
      });
      this.bindConnection(connection, code, true);
    } catch {}
  }

  send(code: string, message: WireMessage): boolean {
    const record = this.connections.get(code);
    if (record?.connection.open) {
      try {
        record.connection.send(message);
        return true;
      } catch {}
    }
    const accepted = this.relay.send(code, message);
    return accepted && this.relayLastSeen.has(code);
  }

  isOnline(code: string): boolean {
    return !!this.connections.get(code)?.connection.open || this.relayLastSeen.has(code);
  }

  close(code: string): void {
    const record = this.connections.get(code);
    const wasOnline = this.isOnline(code);
    this.relayLastSeen.delete(code);
    this.connections.delete(code);
    if (record) {
      try {
        record.connection.close();
      } catch {}
    }
    if (wasOnline) this.callbacks.onClose(code);
  }

  destroy(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.relayOfflineTimer) clearInterval(this.relayOfflineTimer);
    this.relayOfflineTimer = null;

    const codes = new Set([...this.connections.keys(), ...this.relayLastSeen.keys()]);
    this.connections.clear();
    this.relayLastSeen.clear();
    this.relay.destroy();
    this.peerConnected = false;
    for (const code of codes) this.callbacks.onClose(code);

    try {
      this.peer?.destroy();
    } catch {}
    this.peer = null;
    this.callbacks.onStatus("offline");
  }

  private bindPeer(peer: Peer): void {
    peer.on("open", () => {
      if (this.stopped) return;
      this.peerConnected = true;
      this.callbacks.onStatus("online");
    });

    peer.on("connection", (connection) => {
      const code = peerIdToCode(connection.peer);
      if (!code || code === this.ownCode) {
        connection.close();
        return;
      }
      this.bindConnection(connection, code, false);
    });

    peer.on("disconnected", () => {
      if (this.stopped) return;
      this.peerConnected = false;
      if (!this.relayReady) this.callbacks.onStatus("reconnecting");
      this.scheduleReconnect();
    });

    peer.on("close", () => {
      this.peerConnected = false;
      if (!this.stopped && !this.relayReady) this.callbacks.onStatus("offline");
    });

    peer.on("error", (error) => {
      if (this.stopped) return;
      const type = String((error as { type?: unknown }).type ?? "");
      if (type === "peer-unavailable" || type === "webrtc") return;
      if (type === "network" || type === "socket-error" || type === "socket-closed") {
        this.peerConnected = false;
        if (!this.relayReady) this.callbacks.onStatus("reconnecting");
        this.scheduleReconnect();
        return;
      }
      if (!this.relayReady) this.callbacks.onStatus("error", error.message || type || "Ошибка P2P-соединения");
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.stopped) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped || !this.peer || this.peer.destroyed) return;
      try {
        if (this.peer.disconnected) this.peer.reconnect();
      } catch {}
      if (this.peer.disconnected) this.scheduleReconnect();
    }, 4000);
  }

  private bindConnection(connection: DataConnection, code: string, outgoing: boolean): void {
    const previous = this.connections.get(code);
    if (previous) {
      const keepPrevious = previous.outgoing ? this.ownCode < code : this.ownCode > code;
      if (previous.connection.open && keepPrevious) {
        connection.close();
        return;
      }
      this.connections.delete(code);
      try {
        previous.connection.close();
      } catch {}
    }

    this.connections.set(code, { connection, outgoing });

    connection.on("open", () => {
      if (this.connections.get(code)?.connection !== connection) return;
      this.callbacks.onOpen(code);
    });

    connection.on("data", (data) => {
      if (this.connections.get(code)?.connection !== connection || !isWireMessage(data)) return;
      this.callbacks.onMessage(code, data);
    });

    const handleClose = () => {
      if (this.connections.get(code)?.connection !== connection) return;
      this.connections.delete(code);
      if (!this.relayLastSeen.has(code)) this.callbacks.onClose(code);
    };
    connection.on("close", handleClose);
    connection.on("error", handleClose);
  }

  private onRelayMessage(code: string, message: WireMessage): void {
    if (code === this.ownCode) return;
    const wasOnline = this.isOnline(code);
    this.relayLastSeen.set(code, Date.now());
    if (!wasOnline) this.callbacks.onOpen(code);
    this.callbacks.onMessage(code, message);
  }

  private pruneRelayContacts(): void {
    const now = Date.now();
    for (const [code, lastSeen] of this.relayLastSeen) {
      if (now - lastSeen < 30000) continue;
      this.relayLastSeen.delete(code);
      if (!this.connections.get(code)?.connection.open) this.callbacks.onClose(code);
    }
  }
}
