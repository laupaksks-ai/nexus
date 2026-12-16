// Captura del micrófono a 16 kHz mono. Mientras existe un MicCapture abierto el
// micrófono está en uso (Windows muestra su indicador); `close()` lo libera del todo.

export const CAPTURE_RATE = 16000;

export class MicError extends Error {
  constructor(
    message: string,
    readonly denied = false,
  ) {
    super(message);
  }
}

export class MicCapture {
  private constructor(
    private readonly stream: MediaStream,
    private readonly ctx: AudioContext,
    private readonly nodes: AudioNode[],
  ) {}

  static async open(onFrame: (frame: Float32Array) => void): Promise<MicCapture> {
    if (!navigator.mediaDevices?.getUserMedia) throw new MicError("Este equipo no ofrece acceso al micrófono.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (e) {
      const name = (e as DOMException).name;
      if (name === "NotAllowedError" || name === "SecurityError")
        throw new MicError("Windows no permite usar el micrófono. Revisá Configuración › Privacidad › Micrófono.", true);
      if (name === "NotFoundError") throw new MicError("No se encontró ningún micrófono.");
      throw new MicError(`No se pudo abrir el micrófono (${name || "error"}).`);
    }
    const ctx = new AudioContext({ sampleRate: CAPTURE_RATE });
    try {
      const source = ctx.createMediaStreamSource(stream);
      let node: AudioNode;
      try {
        await ctx.audioWorklet.addModule(new URL("voice-capture-worklet.js", document.baseURI).href);
        const worklet = new AudioWorkletNode(ctx, "jarvis-capture");
        worklet.port.onmessage = (ev: MessageEvent<Float32Array>) => onFrame(ev.data);
        node = worklet;
      } catch {
        // Respaldo si el worklet no carga: ScriptProcessor (obsoleto pero disponible en Chromium).
        const proc = ctx.createScriptProcessor(512, 1, 1);
        proc.onaudioprocess = (ev) => onFrame(new Float32Array(ev.inputBuffer.getChannelData(0)));
        node = proc;
      }
      // Se conecta a un destino mudo para que el grafo procese sin reproducir el micrófono.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      return new MicCapture(stream, ctx, [source, node, mute]);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      throw new MicError(`No se pudo procesar el audio del micrófono: ${(e as Error).message}`);
    }
  }

  close(): void {
    for (const n of this.nodes) n.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
    void this.ctx.close();
  }
}
