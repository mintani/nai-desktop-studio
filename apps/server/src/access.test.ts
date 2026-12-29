import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Runs the real server and checks who can reach it, the way the desktop app
 * and the dev setup start it.
 */

const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((item) => item && !item.internal && item.family === "IPv4")?.address;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function startServer(env: Record<string, string>) {
  const configDir = await mkdtemp(join(tmpdir(), "nai-access-"));
  const port = await freePort();
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, "index.ts")],
    {
      // Away from apps/server, so a developer's .env is not picked up.
      cwd: configDir,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: configDir,
        PORT: String(port),
        NAI_CONFIG_DIR: configDir,
        ...env,
      },
      stdout: "ignore",
      stderr: "ignore",
    }
  );
  const stop = async () => {
    child.kill();
    await child.exited;
    await rm(configDir, { recursive: true, force: true });
  };
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(`http://127.0.0.1:${port}/`).catch(() => null)) {
      return { port, stop };
    }
    await Bun.sleep(50);
  }
  await stop();
  throw new Error("The server did not start listening");
}

type Running = Awaited<ReturnType<typeof startServer>>;

describe.each([
  ["dev", "http://localhost:3001"],
  ["desktop on Windows", "http://tauri.localhost"],
  ["desktop on macOS", "tauri://localhost"],
])("%s", (_name, appOrigin) => {
  let server: Running;
  beforeAll(async () => {
    server = await startServer({ CORS_ORIGIN: appOrigin, NAI_HOST: "" });
  });
  afterAll(() => server.stop());

  const request = (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${server.port}${path}`, init);

  test("answers this machine", async () => {
    expect((await request("/settings")).status).toBe(200);
    const byName = await fetch(`http://localhost:${server.port}/settings`);
    expect(byName.status).toBe(200);
  });

  test.skipIf(!lanAddress)("is not listening on the LAN address", async () => {
    const attempt = fetch(`http://${lanAddress}:${server.port}/settings`);
    await expect(attempt).rejects.toThrow();
  });

  test("answers the app's own origin", async () => {
    const response = await request("/settings", {
      headers: { Origin: appOrigin },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(appOrigin);

    const preflight = await request("/images", {
      method: "OPTIONS",
      headers: { Origin: appOrigin, "Access-Control-Request-Method": "DELETE" },
    });
    expect(preflight.status).toBe(204);
  });

  test.each(["https://evil.example", "http://localhost:9999", "null"])(
    "refuses origin %s before running anything",
    async (origin) => {
      const headers = { Origin: origin };
      expect((await request("/settings", { headers })).status).toBe(403);
      // Reaches the handler as a 404 for the unknown model when let through.
      const post = await request("/analysis/models/unknown/download", {
        method: "POST",
        headers,
      });
      expect(post.status).toBe(403);
      const preflight = await request("/images", {
        method: "OPTIONS",
        headers: { ...headers, "Access-Control-Request-Method": "DELETE" },
      });
      expect(preflight.status).toBe(403);
    }
  );

  test.each(["evil.example", "localhost.evil.example", "192.0.2.1"])(
    "refuses host %s",
    async (host) => {
      const response = await request("/settings", {
        headers: { Host: `${host}:${server.port}` },
      });
      expect(response.status).toBe(403);
    }
  );
});

test.skipIf(!lanAddress)(
  "NAI_HOST opens the LAN address, for the configured page only",
  async () => {
    const appOrigin = `http://${lanAddress}:3001`;
    const server = await startServer({
      CORS_ORIGIN: appOrigin,
      NAI_HOST: "0.0.0.0",
    });
    try {
      const url = `http://${lanAddress}:${server.port}/settings`;
      const ask = (origin: string) =>
        fetch(url, { headers: { Origin: origin } });
      expect((await ask(appOrigin)).status).toBe(200);
      expect((await ask("https://evil.example")).status).toBe(403);
    } finally {
      await server.stop();
    }
  }
);
