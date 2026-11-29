import path from "node:path";
export const root = path.resolve(import.meta.dirname, "..");
export function config(env = process.env) {
  const base = env.GARAGE_BASE_PATH || "/garage-ledger";
  if (!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(base))
    throw Error(
      "GARAGE_BASE_PATH must be an absolute path without a trailing slash",
    );
  const port = Number(env.GARAGE_PORT || 3880);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("Invalid port");
  const publicOrigin =
    env.GARAGE_PUBLIC_ORIGIN || `http://127.0.0.1:${port}`;
  if (new URL(publicOrigin).origin !== publicOrigin)
    throw Error("Public origin must be an origin without path");
  return {
    root,
    base,
    port,
    publicOrigin,
    dataDir: path.resolve(root, env.GARAGE_DATA_DIR || "data"),
    secure: env.GARAGE_SECURE_COOKIE !== "false",
  };
}
