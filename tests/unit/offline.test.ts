import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addToOutbox,
  clearSnapshot,
  findOfflineAnimalByToken,
  getSnapshot,
  listOfflineAnimals,
  listOutbox,
  offlineDb,
  pendingCount,
  photosFor,
  removeFromOutbox,
  saveSnapshot,
  type OfflineAnimal,
} from "@/lib/offline/db";
import { syncOutbox } from "@/lib/offline/sync";

const ORG = "00000000-0000-4000-8000-000000000001";

function animal(i: number): OfflineAnimal {
  return {
    id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
    code: `DEMO-${i}`,
    name: `Animal ficticio ${i}`,
    species_id: "s",
    species_name: "Bovino",
    breed: null,
    sex: "female",
    birth_date: null,
    color: null,
    markings: null,
    tag_number: `T${i}`,
    microchip: null,
    establishment_id: null,
    establishment_name: null,
    health_status: "healthy",
    qr_token: `00000000-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`,
    last_inspection: null,
    open_incidents: 0,
    pending_tasks: [],
    recent_events: [],
  };
}

async function reset() {
  const db = await offlineDb();
  for (const s of ["meta", "animals", "outbox", "photos"] as const) await db.clear(s);
}

beforeEach(async () => {
  vi.stubGlobal("navigator", { onLine: true });
  await reset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copia de trabajo", () => {
  it("guarda, busca por token QR y reemplaza la copia", async () => {
    await saveSnapshot({ org_id: ORG, org_name: "Demo", synced_at: new Date().toISOString(), species: [], establishments: [], can_write: true }, [animal(1), animal(2)]);
    expect((await listOfflineAnimals()).length).toBe(2);
    expect((await findOfflineAnimalByToken(animal(2).qr_token))?.code).toBe("DEMO-2");
    await saveSnapshot({ org_id: ORG, org_name: "Demo", synced_at: new Date().toISOString(), species: [], establishments: [], can_write: true }, [animal(3)]);
    const all = await listOfflineAnimals();
    expect(all.map((a) => a.code)).toEqual(["DEMO-3"]);
    expect(all[0].org_id).toBe(ORG);
  });

  it("al cerrar sesión borra la copia pero conserva los pendientes", async () => {
    await saveSnapshot({ org_id: ORG, org_name: "Demo", synced_at: new Date().toISOString(), species: [], establishments: [], can_write: true }, [animal(1)]);
    await addToOutbox({ client_uuid: crypto.randomUUID(), org_id: ORG, type: "note", payload: { body: "x" }, label: "Obs" });
    await clearSnapshot();
    expect(await getSnapshot()).toBeNull();
    expect(await listOfflineAnimals()).toEqual([]);
    expect(await pendingCount()).toBe(1);
  });
});

describe("cola de envío", () => {
  it("guarda fotos asociadas y las borra junto con el registro", async () => {
    const uuid = crypto.randomUUID();
    await addToOutbox({ client_uuid: uuid, org_id: ORG, type: "inspection", payload: {}, label: "Insp" }, [{ blob: new Blob(["img"], { type: "image/jpeg" }), name: "a.jpg", type: "image/jpeg" }]);
    expect((await photosFor(uuid)).length).toBe(1);
    await removeFromOutbox(uuid);
    expect(await listOutbox()).toEqual([]);
    expect(await photosFor(uuid)).toEqual([]);
  });

  it("sincroniza: creados salen de la cola, conflictos quedan retenidos", async () => {
    const ok = crypto.randomUUID();
    const conflict = crypto.randomUUID();
    await addToOutbox({ client_uuid: ok, org_id: ORG, type: "note", payload: { body: "a" }, label: "A" });
    await addToOutbox({ client_uuid: conflict, org_id: ORG, type: "note", payload: { body: "b" }, label: "B" });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.org_id).toBe(ORG);
      return new Response(
        JSON.stringify({
          results: body.items.map((i: { client_uuid: string }) =>
            i.client_uuid === ok ? { client_uuid: ok, status: "created", id: "x" } : { client_uuid: i.client_uuid, status: "conflict", message: "El animal fue dado de baja." },
          ),
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await syncOutbox();
    expect(r).toMatchObject({ sent: 2, created: 1, conflicts: 1, errors: 0 });
    const left = await listOutbox();
    expect(left.map((i) => [i.client_uuid, i.status])).toEqual([[conflict, "conflict"]]);

    // Sin "enviar igual", el conflicto no se reenvía.
    fetchMock.mockClear();
    await syncOutbox();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("es idempotente: un duplicado también sale de la cola", async () => {
    const uuid = crypto.randomUUID();
    await addToOutbox({ client_uuid: uuid, org_id: ORG, type: "incident", payload: {}, label: "Caso" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [{ client_uuid: uuid, status: "duplicate", id: "y" }] }))));
    const r = await syncOutbox();
    expect(r.created).toBe(0);
    expect(await listOutbox()).toEqual([]);
  });

  it("sin red no pierde nada y una sesión vencida se informa", async () => {
    const uuid = crypto.randomUUID();
    await addToOutbox({ client_uuid: uuid, org_id: ORG, type: "note", payload: {}, label: "N" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network");
      }),
    );
    expect((await syncOutbox()).offline).toBe(true);
    expect((await listOutbox())[0].status).toBe("pending");

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "x" }), { status: 401 })));
    await syncOutbox();
    const item = (await listOutbox())[0];
    expect(item.status).toBe("error");
    expect(item.error).toMatch(/sesión expiró/);
  });

  it("sin conexión no intenta enviar", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await addToOutbox({ client_uuid: crypto.randomUUID(), org_id: ORG, type: "note", payload: {}, label: "N" });
    expect((await syncOutbox()).offline).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
