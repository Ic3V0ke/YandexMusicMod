import mqtt, { type MqttClient } from "mqtt";
import { decryptRelayMessage, encryptRelayMessage, relayTopic, type RelayEnvelope } from "./relay-crypto";
import type { WireMessage } from "./types";

const BROKER_URL = "wss://broker.emqx.io:8084/mqtt";

export class TogetherRelay {
  private client: MqttClient | null = null;
  private ready = false;
  private readonly sendQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly ownCode: string,
    private readonly callbacks: {
      onStatus: (connected: boolean) => void;
      onMessage: (code: string, message: WireMessage) => void;
    },
  ) {}

  start(): void {
    if (this.client) return;
    const client = mqtt.connect(BROKER_URL, {
      clientId: `ymmod-${crypto.getRandomValues(new Uint32Array(4)).join("")}`,
      clean: true,
      keepalive: 30,
      connectTimeout: 12000,
      reconnectPeriod: 5000,
    });
    this.client = client;

    client.on("connect", () => {
      client.subscribe(relayTopic(this.ownCode), { qos: 0 }, (error) => {
        this.ready = !error;
        this.callbacks.onStatus(this.ready);
      });
    });
    client.on("message", (topic, payload) => {
      if (topic !== relayTopic(this.ownCode)) return;
      void this.decode(payload);
    });
    client.on("close", () => {
      this.ready = false;
      this.callbacks.onStatus(false);
    });
    client.on("offline", () => {
      this.ready = false;
      this.callbacks.onStatus(false);
    });
    client.on("error", () => {
      this.ready = false;
      this.callbacks.onStatus(false);
    });
  }

  send(code: string, message: WireMessage): boolean {
    if (!this.client || !this.ready || !this.client.connected) return false;
    const client = this.client;
    const previous = this.sendQueues.get(code) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(() => encryptRelayMessage(code, this.ownCode, message))
      .then(async (envelope) => {
        if (!client.connected || !this.ready) return;
        await client.publishAsync(relayTopic(code), JSON.stringify(envelope), { qos: 0, retain: false });
      })
      .then(() => {});
    this.sendQueues.set(code, next);
    void next
      .catch(() => {})
      .finally(() => {
        if (this.sendQueues.get(code) === next) this.sendQueues.delete(code);
      });
    return true;
  }

  destroy(): void {
    this.ready = false;
    const client = this.client;
    this.client = null;
    this.sendQueues.clear();
    if (client) void client.endAsync(true).catch(() => {});
    this.callbacks.onStatus(false);
  }

  private async decode(payload: Uint8Array): Promise<void> {
    try {
      const envelope = JSON.parse(new TextDecoder().decode(payload)) as RelayEnvelope;
      const message = await decryptRelayMessage(this.ownCode, envelope);
      if (message) this.callbacks.onMessage(envelope.from, message);
    } catch {}
  }
}
