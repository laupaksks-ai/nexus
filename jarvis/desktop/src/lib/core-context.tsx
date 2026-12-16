// Conexión con el núcleo compartida por toda la interfaz.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Api } from "./api";
import { bridge, resolveConnection } from "./bridge";
import { chatReducer, initialChat, type ChatState } from "./chat";
import type { ServerEvent, StatePayload } from "./protocol";
import { notify, runNotification } from "./notify";
import { CoreSocket, type SocketStatus } from "./socket";

export type Link = "booting" | "connecting" | "online" | "offline";

interface CoreContextValue {
  api: Api | null;
  link: Link;
  linkError: string;
  state: StatePayload | null;
  chat: ChatState;
  refreshState: () => Promise<void>;
  send: (text: string) => boolean;
  stop: () => void;
  answerConfirm: (approved: boolean) => void;
  newConversation: () => void;
  openConversation: (id: string) => Promise<void>;
  restartCore: (() => Promise<void>) | null;
  // Cambia cada vez que termina una rutina (las vistas lo usan para recargar).
  routineTick: number;
  /** Escucha los eventos crudos del núcleo; devuelve la función para dejar de escuchar. */
  subscribe: (listener: (event: ServerEvent) => void) => () => void;
}

const CoreContext = createContext<CoreContextValue | null>(null);

export function CoreProvider({ children }: { children: ReactNode }) {
  const [api, setApi] = useState<Api | null>(null);
  const [link, setLink] = useState<Link>("booting");
  const [linkError, setLinkError] = useState("");
  const [state, setState] = useState<StatePayload | null>(null);
  const [chat, dispatch] = useReducer(chatReducer, initialChat);
  const socketRef = useRef<CoreSocket | null>(null);
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const [attempt, setAttempt] = useState(0);
  const [routineTick, setRoutineTick] = useState(0);
  const listeners = useRef(new Set<(event: ServerEvent) => void>());

  // Conexión: espera a que el proceso principal declare el núcleo listo.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tryConnect = async () => {
      const conn = await resolveConnection();
      if (cancelled) return;
      if (conn.status !== "ready") {
        setLink(conn.status === "starting" ? "connecting" : "offline");
        setLinkError(conn.error);
        timer = setTimeout(tryConnect, 800);
        return;
      }
      const client = new Api(conn.baseUrl, conn.token);
      setApi(client);
      const wsUrl = `${conn.baseUrl.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(conn.token)}`;
      socketRef.current?.dispose();
      socketRef.current = new CoreSocket(
        wsUrl,
        (event: ServerEvent) => {
          if (event.type === "hello") setState(event.state);
          if (event.type === "routine_run") {
            setRoutineTick((n) => n + 1);
            if (event.notify) {
              const n = runNotification(event.run);
              notify(n.title, n.body);
            }
          }
          if (event.type === "notification") notify(event.title, event.body);
          dispatch({ type: "event", event });
          for (const fn of listeners.current) fn(event);
        },
        (status: SocketStatus) => {
          setLink(status === "open" ? "online" : status === "connecting" ? "connecting" : "offline");
          if (status === "open") setLinkError("");
        },
      );
    };
    void tryConnect();
    const off = bridge?.onCoreStatus(() => setAttempt((n) => n + 1));
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      off?.();
      socketRef.current?.dispose();
      socketRef.current = null;
    };
  }, [attempt]);

  const refreshState = useCallback(async () => {
    if (!api) return;
    try {
      setState(await api.state());
    } catch {
      /* el indicador de enlace ya refleja el problema */
    }
  }, [api]);

  const send = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || !socketRef.current) return false;
    const ok = socketRef.current.send({
      type: "user_message",
      conversation_id: chatRef.current.conversationId,
      text: clean,
    });
    if (ok) dispatch({ type: "local_user", text: clean, id: `u-${Date.now()}` });
    return ok;
  }, []);

  const stop = useCallback(() => {
    socketRef.current?.send({ type: "stop" });
  }, []);

  const answerConfirm = useCallback((approved: boolean) => {
    const pending = chatRef.current.confirm;
    if (!pending) return;
    socketRef.current?.send({ type: "confirm_response", request_id: pending.requestId, approved });
  }, []);

  const newConversation = useCallback(() => dispatch({ type: "reset" }), []);

  const openConversation = useCallback(
    async (id: string) => {
      if (!api) return;
      const conv = await api.conversation(id);
      dispatch({ type: "load", conversationId: conv.id, title: conv.title, messages: conv.messages });
    },
    [api],
  );

  const restartCore = useMemo(
    () =>
      bridge
        ? async () => {
            setLink("connecting");
            await bridge!.restartCore();
            setAttempt((n) => n + 1);
          }
        : null,
    [],
  );

  const subscribe = useCallback((listener: (event: ServerEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const value: CoreContextValue = {
    api,
    link,
    linkError,
    state,
    chat,
    refreshState,
    send,
    stop,
    answerConfirm,
    newConversation,
    openConversation,
    restartCore,
    routineTick,
    subscribe,
  };
  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

export function useCore(): CoreContextValue {
  const ctx = useContext(CoreContext);
  if (!ctx) throw new Error("useCore fuera de CoreProvider");
  return ctx;
}
