// Desarrollo: compila el proceso principal, levanta Vite y abre Electron apuntando a él.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "vite";

const tsc = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.electron.json"], {
  stdio: "inherit",
});
if (tsc.status !== 0) process.exit(tsc.status ?? 1);

const server = await createServer();
await server.listen();
const url = server.resolvedUrls.local[0];
const electronPath = (await import("electron")).default;
const child = spawn(electronPath, ["."], { stdio: "inherit", env: { ...process.env, VITE_DEV_SERVER_URL: url } });
child.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
