import { describe, expect, it } from "vitest";
import { chatReducer, initialChat, type ChatState } from "./chat";
import type { ServerEvent } from "./protocol";

const run = (events: ServerEvent[], start: ChatState = initialChat) =>
  events.reduce((s, event) => chatReducer(s, { type: "event", event, now: 0 }), start);

describe("chatReducer", () => {
  it("acumula deltas en una sola burbuja y la cierra al terminar", () => {
    const s = run([
      { type: "conversation", conversation_id: "c1", title: "Hola" },
      { type: "assistant_delta", conversation_id: "c1", text: "Buenos " },
      { type: "assistant_delta", conversation_id: "c1", text: "días." },
      { type: "assistant_done", conversation_id: "c1", stop_reason: "end_turn", usage: {} },
    ]);
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ kind: "assistant", text: "Buenos días.", streaming: false });
  });

  it("separa el texto antes y después de una herramienta y adjunta el resultado", () => {
    const s = run([
      { type: "conversation", conversation_id: "c1", title: "x" },
      { type: "assistant_delta", conversation_id: "c1", text: "Reviso." },
      { type: "tool_call", call_id: "t1", tool: "get_datetime", agent: "system", input: {}, decision: "allowed", reason: "" },
      { type: "tool_result", call_id: "t1", ok: true, summary: "10:00" },
      { type: "assistant_delta", conversation_id: "c1", text: "Son las diez." },
    ]);
    expect(s.items.map((i) => i.kind)).toEqual(["assistant", "tool", "assistant"]);
    expect(s.items[1]).toMatchObject({ result: { ok: true, summary: "10:00" } });
  });

  it("abre y cierra confirmaciones; un error las descarta", () => {
    const opened = run([
      {
        type: "confirm_request",
        request_id: "r1",
        tool: "open_app",
        agent: "computer",
        description: "Abrir Chrome",
        input: {},
        risk: "action",
        timeout_s: 120,
      },
    ]);
    expect(opened.confirm?.deadline).toBe(120_000);
    expect(run([{ type: "confirm_closed", request_id: "r1" }], opened).confirm).toBeNull();
    const errored = run([{ type: "error", code: "cancelled", message: "Detenido." }], opened);
    expect(errored.confirm).toBeNull();
    expect(errored.items.at(-1)).toMatchObject({ kind: "notice", level: "info" });
  });

  it("ignora deltas de otra conversación y muestra el aviso busy como información", () => {
    const s = run([
      { type: "conversation", conversation_id: "c1", title: "x" },
      { type: "assistant_delta", conversation_id: "c2", text: "ajeno" },
      { type: "error", code: "busy", message: "Estoy ejecutando la rutina «Resumen»" },
    ]);
    expect(s.items).toEqual([expect.objectContaining({ kind: "notice", level: "info" })]);
  });

  it("los turnos de rutinas no entran al chat pero sí sus autorizaciones", () => {
    const bg = { background: true, routine: "Resumen" } as const;
    const s = run([
      { type: "conversation", conversation_id: "c1", title: "Mío" },
      { type: "status", state: "thinking", ...bg },
      { type: "conversation", conversation_id: "r1", title: "Rutina · Resumen", ...bg },
      { type: "assistant_delta", conversation_id: "r1", text: "ajeno", ...bg },
      { type: "tool_call", call_id: "t1", tool: "x", agent: "system", input: {}, decision: "confirm", reason: "",
        ...bg },
      { type: "confirm_request", request_id: "q1", tool: "x", agent: "system", description: "d", input: {},
        risk: "action", timeout_s: 60, ...bg },
    ]);
    expect(s.conversationId).toBe("c1");
    expect(s.items).toHaveLength(0);
    expect(s.background).toBe("Resumen");
    expect(s.status).toBe("thinking");
    expect(s.confirm).toMatchObject({ requestId: "q1", routine: "Resumen" });
    const end = run(
      [
        { type: "confirm_closed", request_id: "q1", ...bg },
        { type: "status", state: "idle", ...bg },
        {
          type: "routine_run",
          notify: true,
          run: { id: 1, routine_id: 1, routine: "Resumen", trigger: "schedule", status: "done",
            conversation_id: "r1", summary: "ok", started_at: "", finished_at: "" },
        },
      ],
      s,
    );
    expect(end).toMatchObject({ confirm: null, background: null, status: "idle", conversationId: "c1" });
  });

  it("carga una conversación guardada", () => {
    const s = chatReducer(initialChat, {
      type: "load",
      conversationId: "c9",
      title: "Antigua",
      messages: [
        { id: 1, role: "user", display_text: "hola" },
        { id: 2, role: "assistant", display_text: "buenas" },
      ],
    });
    expect(s.conversationId).toBe("c9");
    expect(s.items.map((i) => i.kind)).toEqual(["user", "assistant"]);
  });

  it("adjunta fuentes y miniaturas reales a la respuesta y la herramienta", () => {
    const src = [{ url: "https://example.org/a", title: "A" }];
    const s = run([
      { type: "conversation", conversation_id: "c1", title: "t" },
      { type: "tool_call", call_id: "w1", tool: "web_search", agent: "research", input: {}, decision: "allowed", reason: "" },
      { type: "tool_result", call_id: "w1", ok: true, summary: "3 resultados", sources: src, preview: "data:image/jpeg;base64,AA" },
      { type: "assistant_delta", conversation_id: "c1", text: "Según A..." },
      { type: "assistant_done", conversation_id: "c1", stop_reason: "end_turn", usage: {}, sources: src },
    ]);
    const tool = s.items[0];
    const answer = s.items[1];
    expect(tool.kind === "tool" && tool.result?.sources).toEqual(src);
    expect(tool.kind === "tool" && tool.result?.preview).toBe("data:image/jpeg;base64,AA");
    expect(answer.kind === "assistant" && answer.sources).toEqual(src);
  });
});
