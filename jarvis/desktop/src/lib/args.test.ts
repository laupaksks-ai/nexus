import { describe, expect, it } from "vitest";
import { splitArgs } from "./args";

describe("splitArgs", () => {
  it("respeta comillas y rutas de Windows", () => {
    expect(splitArgs('git -C "C:\\Mis proyectos\\tienda" pull')).toEqual(["git", "-C", "C:\\Mis proyectos\\tienda", "pull"]);
    expect(splitArgs("  npm   run  build ")).toEqual(["npm", "run", "build"]);
    expect(splitArgs("echo 'hola mundo'")).toEqual(["echo", "hola mundo"]);
    expect(splitArgs("")).toEqual([]);
  });
});
