import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { OAuthToken } from "./credentials.ts";

type Metadata = {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
  code_challenge_methods_supported?: string[];
};

const b64url = (b: Buffer) => b.toString("base64url");

async function getJson(url: string) {
  const r = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok)
    throw Error("Could not read " + new URL(url).host + " (" + r.status + ").");
  return (await r.json()) as Record<string, unknown>;
}

export function challengeResource(challenge?: string) {
  return /resource_metadata="([^"]+)"/i.exec(challenge ?? "")?.[1];
}

async function protectedResource(serverUrl: string, challenge?: string) {
  const u = new URL(serverUrl);
  const candidates = [
    challengeResource(challenge),
    u.origin +
      "/.well-known/oauth-protected-resource" +
      (u.pathname === "/" ? "" : u.pathname),
    u.origin + "/.well-known/oauth-protected-resource",
  ].filter((x): x is string => !!x);
  for (const c of candidates)
    try {
      const meta = await getJson(c);
      const servers = meta.authorization_servers as string[] | undefined;
      if (servers?.length)
        return {
          authorizationServer: servers[0]!,
          resource: (meta.resource as string) ?? serverUrl,
          scopes: meta.scopes_supported as string[] | undefined,
        };
    } catch {}
  return {
    authorizationServer: u.origin,
    resource: serverUrl,
    scopes: undefined,
  };
}

async function authorizationMetadata(issuer: string): Promise<Metadata> {
  const u = new URL(issuer);
  const path = u.pathname === "/" ? "" : u.pathname;
  const candidates = [
    u.origin + "/.well-known/oauth-authorization-server" + path,
    u.origin + "/.well-known/openid-configuration" + path,
    issuer.replace(/\/$/, "") + "/.well-known/openid-configuration",
  ];
  for (const c of candidates)
    try {
      const m = (await getJson(c)) as unknown as Metadata;
      if (m.authorization_endpoint && m.token_endpoint) return m;
    } catch {}
  return {
    authorization_endpoint: u.origin + "/authorize",
    token_endpoint: u.origin + "/token",
    registration_endpoint: u.origin + "/register",
  };
}

async function tokenRequest(endpoint: string, form: Record<string, string>) {
  const r = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok || typeof body.access_token !== "string")
    throw Error(
      "The sign-in server refused the request" +
        (typeof body.error === "string" ? ": " + body.error : "."),
    );
  return body;
}

export type SignInOptions = {
  serverUrl: string;
  challenge?: string;
  open?: (url: string) => void;
  timeoutMs?: number;
  clientName?: string;
};

export async function signIn(options: SignInOptions): Promise<OAuthToken> {
  const pr = await protectedResource(options.serverUrl, options.challenge);
  const meta = await authorizationMetadata(pr.authorizationServer);
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));
  let resolveCode!: (code: string) => void, rejectCode!: (e: Error) => void;
  const code = new Promise<string>((res, rej) => {
    resolveCode = res;
    rejectCode = rej;
  });
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    if (u.pathname !== "/callback") {
      res.writeHead(404).end();
      return;
    }
    const ok =
      u.searchParams.get("state") === state && u.searchParams.get("code");
    res
      .writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8" })
      .end(
        ok
          ? "<p>Signed in. You can close this tab and return to Sheep Factory.</p>"
          : "<p>Sign-in failed. Return to Sheep Factory and try again.</p>",
      );
    if (ok) resolveCode(u.searchParams.get("code")!);
    else
      rejectCode(
        Error(u.searchParams.get("error") ?? "The sign-in was not completed."),
      );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const redirect = "http://127.0.0.1:" + port + "/callback";
  try {
    if (!meta.registration_endpoint)
      throw Error("This server doesn't let new apps register for sign-in.");
    const reg = (await fetch(meta.registration_endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        client_name: options.clientName ?? "Sheep Factory",
        redirect_uris: [redirect],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      signal: AbortSignal.timeout(15000),
    }).then((r) => r.json())) as { client_id?: string; client_secret?: string };
    if (!reg.client_id)
      throw Error("The sign-in server didn't register Sheep Factory.");
    const auth = new URL(meta.authorization_endpoint);
    const scope = (pr.scopes ?? meta.scopes_supported)?.join(" ");
    for (const [k, v] of Object.entries({
      response_type: "code",
      client_id: reg.client_id,
      redirect_uri: redirect,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      resource: pr.resource,
      ...(scope ? { scope } : {}),
    }))
      auth.searchParams.set(k, v);
    (options.open ?? openBrowser)(auth.toString());
    const timer = setTimeout(
      () => rejectCode(Error("The sign-in timed out.")),
      options.timeoutMs ?? 300000,
    );
    const received = await code.finally(() => clearTimeout(timer));
    const body = await tokenRequest(meta.token_endpoint, {
      grant_type: "authorization_code",
      code: received,
      redirect_uri: redirect,
      client_id: reg.client_id,
      code_verifier: verifier,
      resource: pr.resource,
      ...(reg.client_secret ? { client_secret: reg.client_secret } : {}),
    });
    return tokenFrom(body, {
      tokenEndpoint: meta.token_endpoint,
      clientId: reg.client_id,
      clientSecret: reg.client_secret,
      resource: pr.resource,
      scope,
    });
  } finally {
    server.close();
  }
}

function tokenFrom(
  body: Record<string, unknown>,
  base: Omit<OAuthToken, "accessToken">,
  previous?: OAuthToken,
): OAuthToken {
  return {
    ...base,
    accessToken: body.access_token as string,
    refreshToken:
      (body.refresh_token as string | undefined) ?? previous?.refreshToken,
    expiresAt:
      typeof body.expires_in === "number"
        ? Date.now() + body.expires_in * 1000
        : undefined,
  };
}

export function expiresSoon(t: OAuthToken, now = Date.now()) {
  return t.expiresAt !== undefined && t.expiresAt - now < 60000;
}

export async function refresh(t: OAuthToken): Promise<OAuthToken> {
  if (!t.refreshToken) throw Error("Sign in again. The sign-in expired.");
  const body = await tokenRequest(t.tokenEndpoint, {
    grant_type: "refresh_token",
    refresh_token: t.refreshToken,
    client_id: t.clientId,
    resource: t.resource,
    ...(t.clientSecret ? { client_secret: t.clientSecret } : {}),
  });
  const { accessToken: _a, refreshToken: _r, expiresAt: _e, ...base } = t;
  return tokenFrom(body, base, t);
}

export function openBrowser(url: string) {
  const program = process.platform === "darwin" ? "open" : "xdg-open";
  spawn(program, [url], { stdio: "ignore", detached: true }).unref();
}
