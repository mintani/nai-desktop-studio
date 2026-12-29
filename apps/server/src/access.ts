import { createMiddleware } from "hono/factory";

import { env } from "@nai-desktop-studio/env/server";

/** Both loopback addresses: "localhost" may resolve to either. */
const LOOPBACK = ["127.0.0.1", "::1"];

/** The addresses to listen on. Only this machine unless NAI_HOST opens it. */
export const listenAddresses = env.NAI_HOST ? [env.NAI_HOST] : LOOPBACK;

/**
 * The names this API answers to. The page's own hostname is included for when
 * NAI_HOST is set: another device reaches the page and the API under the same
 * name.
 */
const allowedHostnames = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
  new URL(env.CORS_ORIGIN).hostname,
]);

function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Turns away requests that a page other than this app's could have sent.
 *
 * The API has no login, and listening on loopback does not keep browsers out:
 * any site open on this machine can send requests to localhost. CORS only
 * hides the answer, so a disallowed Origin is refused before anything runs.
 * The Host check covers DNS rebinding, where a site points its own name at
 * 127.0.0.1 and its requests count as same-origin.
 *
 * A missing Origin is let through: images load without one, and browsers
 * always send it on requests that change something.
 */
export const guardAccess = createMiddleware(async (c, next) => {
  const hostname = hostnameOf(c.req.header("Host"));
  if (hostname === null || !allowedHostnames.has(hostname)) {
    return c.json({ error: "Host not allowed" }, 403);
  }
  // Compared as written: the macOS app's tauri://localhost has no origin that
  // URL can express, it parses to "null".
  const origin = c.req.header("Origin");
  if (origin !== undefined && origin !== env.CORS_ORIGIN) {
    return c.json({ error: "Origin not allowed" }, 403);
  }
  return next();
});
