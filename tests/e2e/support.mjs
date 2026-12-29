import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Busca un Chrome/Chromium instalado en el sistema (la prueba no descarga navegadores). */
export function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const E2E_USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "e2e@racha.local",
  email_confirmed_at: "2026-01-01T00:00:00.000000Z",
  phone: "",
  confirmed_at: "2026-01-01T00:00:00.000000Z",
  last_sign_in_at: "2026-01-01T00:00:00.000000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
  created_at: "2026-01-01T00:00:00.000000Z",
  updated_at: "2026-01-01T00:00:00.000000Z",
  is_anonymous: false,
};

/**
 * Datos mínimos para que /cuentas cargue y el modal de creación tenga un
 * cuerpo largo y desplazable (varios sistemas con pares Activo + Sesión).
 */
const FIXTURES = {
  portfolios: [],
  assets: [
    { id: 1, simbolo: "XAUUSD" },
    { id: 2, simbolo: "JP225" },
    { id: 3, simbolo: "HK50" },
    { id: 4, simbolo: "UK100" },
  ],
  systems: [
    {
      id: "sys-1",
      nombre: "Sistema 1:0.5",
      rr_objetivo: 0.5,
      activo: true,
      created_at: "2026-01-01T00:00:00.000000Z",
    },
    {
      id: "sys-2",
      nombre: "Sistema 1:0.75",
      rr_objetivo: 0.75,
      activo: true,
      created_at: "2026-01-01T00:00:00.000000Z",
    },
  ],
  system_assets: [
    {
      id: 1,
      system_id: "sys-1",
      asset_id: 1,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 1,
      asset: { id: 1, simbolo: "XAUUSD" },
    },
    {
      id: 2,
      system_id: "sys-1",
      asset_id: 2,
      sesion: "Noche (Asia)",
      desplazamiento_dia: 1,
      orden_intradia: 2,
      asset: { id: 2, simbolo: "JP225" },
    },
    {
      id: 3,
      system_id: "sys-1",
      asset_id: 3,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 3,
      asset: { id: 3, simbolo: "HK50" },
    },
    {
      id: 4,
      system_id: "sys-1",
      asset_id: 4,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 4,
      asset: { id: 4, simbolo: "UK100" },
    },
    {
      id: 5,
      system_id: "sys-2",
      asset_id: 1,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 1,
      asset: { id: 1, simbolo: "XAUUSD" },
    },
    {
      id: 6,
      system_id: "sys-2",
      asset_id: 2,
      sesion: "Noche (Asia)",
      desplazamiento_dia: 1,
      orden_intradia: 2,
      asset: { id: 2, simbolo: "JP225" },
    },
    {
      id: 7,
      system_id: "sys-2",
      asset_id: 3,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 3,
      asset: { id: 3, simbolo: "HK50" },
    },
    {
      id: 8,
      system_id: "sys-2",
      asset_id: 4,
      sesion: "Única",
      desplazamiento_dia: 0,
      orden_intradia: 4,
      asset: { id: 4, simbolo: "UK100" },
    },
  ],
  portfolio_rules: [],
  trades: [],
};

/**
 * Supabase falso local: responde a GoTrue (`/auth/v1/user`) y a PostgREST
 * (`/rest/v1/*`) con datos de ejemplo. Permite probar la UI real sin red ni
 * credenciales del proyecto.
 */
export async function startFakeSupabase(overrides = {}) {
  const fixtures = { ...FIXTURES, ...overrides };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "content-type": "application/json",
      "content-range": "*/0",
    };

    if (request.method === "OPTIONS") {
      response.writeHead(204, headers);
      response.end();
      return;
    }

    const send = (status, body, extraHeaders = {}) => {
      response.writeHead(status, { ...headers, ...extraHeaders });
      response.end(body === undefined ? "" : JSON.stringify(body));
    };

    if (url.pathname === "/auth/v1/user") {
      send(200, E2E_USER);
      return;
    }

    if (url.pathname === "/auth/v1/token") {
      send(200, {
        access_token: "e2e-access-token",
        token_type: "bearer",
        expires_in: 86_400,
        expires_at: Math.floor(Date.now() / 1000) + 86_400,
        refresh_token: "e2e-refresh-token",
        user: E2E_USER,
      });
      return;
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.slice("/rest/v1/".length).split("/")[0];
      const rows = fixtures[table] ?? [];
      // PostgREST pagina con `offset`/`limit` (supabase-js 2.121) o con
      // `Range: from-to`; respetarlo evita que `fetchAllTrades` reciba la
      // misma página para siempre.
      const limitParam = url.searchParams.get("limit");
      const offsetParam = url.searchParams.get("offset");
      if (Array.isArray(rows) && limitParam !== null) {
        const offset = Math.max(0, Number(offsetParam ?? "0") || 0);
        const limit = Math.max(0, Number(limitParam) || 0);
        const page = rows.slice(offset, offset + limit);
        send(200, page, {
          "content-range": page.length
            ? `${offset}-${offset + page.length - 1}/${rows.length}`
            : `*/${rows.length}`,
        });
        return;
      }
      const range = request.headers.range;
      if (Array.isArray(rows) && typeof range === "string") {
        const match = /^(\d+)-(\d+)$/.exec(range);
        if (match) {
          const from = Number(match[1]);
          const to = Number(match[2]);
          const page = rows.slice(from, to + 1);
          send(200, page, {
            "content-range": page.length
              ? `${from}-${from + page.length - 1}/${rows.length}`
              : `*/${rows.length}`,
          });
          return;
        }
      }
      send(200, rows);
      return;
    }

    send(404, { message: `Ruta no simulada: ${request.method} ${url.pathname}` });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** Arranca `next dev` en un puerto libre apuntando al Supabase falso. */
export async function startNextDev({ supabaseUrl }) {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(
    process.execPath,
    [nextBin, "dev", "--port", String(port), "--hostname", "127.0.0.1"],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-anon-key",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );

  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr?.on("data", (chunk) => {
    output += chunk.toString();
  });

  const deadline = Date.now() + 180_000;
  let exited = false;
  child.once("exit", () => {
    exited = true;
  });

  for (;;) {
    if (Date.now() > deadline) {
      throw new Error(`next dev no respondió en 180s.\n${output.slice(-4000)}`);
    }
    if (exited) {
      throw new Error(`next dev terminó antes de estar listo.\n${output.slice(-4000)}`);
    }
    try {
      const response = await fetch(`${baseUrl}/login`, { redirect: "manual" });
      if (response.status === 200) break;
    } catch {
      // Todavía arrancando.
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  return {
    baseUrl,
    logs: () => output,
    stop: async () => {
      if (exited || child.pid === undefined) return;
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
      } else {
        child.kill("SIGTERM");
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

/** Cookie de sesión que entiende @supabase/ssr (base64url + JSON). */
export function buildSessionCookie(supabaseUrl, appBaseUrl) {
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  const now = Math.floor(Date.now() / 1000);
  const session = {
    access_token: "e2e-access-token",
    token_type: "bearer",
    expires_in: 86_400,
    expires_at: now + 86_400,
    refresh_token: "e2e-refresh-token",
    user: E2E_USER,
  };
  const value = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  return {
    name: `sb-${projectRef}-auth-token`,
    value,
    url: appBaseUrl,
    httpOnly: false,
    secure: false,
    sameSite: "Lax",
    expires: now + 86_400,
  };
}
