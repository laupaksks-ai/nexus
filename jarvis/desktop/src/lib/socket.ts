import type { ClientMessage, ServerEvent } from "./protocol";

export type SocketStatus = "connecting" | "open" | "closed";

/** WebSocket con reconexión exponencial al núcleo. */
export class CoreSocket {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly url: string,
    private readonly onEvent: (event: ServerEvent) => void,
    private readonly onStatus: (status: SocketStatus) => void,
  ) {
    this.connect();
  }

  private connect(): void {
    if (this.disposed) return;
    this.onStatus("connecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus("open");
    };
    ws.onmessage = (msg) => {
      try {
        this.onEvent(JSON.parse(msg.data as string) as ServerEvent);
      } catch {
        /* mensaje malformado: se ignora */
      }
    };
    ws.onclose = () => {
      this.ws = null;
      this.onStatus("closed");
      if (this.disposed) return;
      const delay = Math.min(10_000, 500 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  send(message: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(message));
    return true;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
  }
}
