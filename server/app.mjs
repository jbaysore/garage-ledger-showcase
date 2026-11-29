import express from "express";
import multer from "multer";
import sharp from "sharp";
import path from "node:path";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Store, fail } from "./db.mjs";
import { checkPassword, token, digest } from "./auth.mjs";
import { backup, backupStatus } from "./backup.mjs";
import { schemas } from "./schema.mjs";
export function createApp(config) {
  const store = new Store(config.dataDir);
  const app = express();
  app.disable("x-powered-by");
  const base = config.base;
  const cookieName = "garage_session";
  const localOrigins = [
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
  ];
  const allowed = new Set([
    config.publicOrigin,
    ...(!config.secure ? localOrigins : []),
  ]);
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    });
    next();
  });
  app.use(express.json({ limit: "2mb" }));
  app.get(base + "/api/health", (_req, res) =>
    res.json({ ok: true, service: "garage-ledger" }),
  );
  const requireOrigin = (req, res, next) => {
    if (!allowed.has(req.headers.origin))
      return res.status(403).json({ error: "Request origin is not allowed" });
    next();
  };
  app.post(base + "/api/login", requireOrigin, (req, res) => {
    const owner = store.db.prepare("SELECT hash FROM owner WHERE id=1").get();
    if (!owner)
      return res.status(503).json({
        error:
          "Owner password has not been set. On the host, run npm run setup:password.",
      });
    const attempt = store.db
      .prepare("SELECT * FROM auth_attempts WHERE id=1")
      .get();
    if (attempt && attempt.until_at > Date.now())
      return res
        .status(429)
        .json({ error: "Too many attempts. Try again in 15 minutes." });
    if (
      typeof req.body.password !== "string" ||
      req.body.password.length > 10000 ||
      !checkPassword(req.body.password, owner.hash)
    ) {
      const failures =
        attempt && attempt.until_at === 0 ? attempt.failures + 1 : 1;
      store.db
        .prepare(
          "INSERT INTO auth_attempts VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET failures=excluded.failures,until_at=excluded.until_at",
        )
        .run(failures, failures >= 10 ? Date.now() + 900000 : 0);
      return res.status(401).json({ error: "Incorrect password" });
    }
    store.db.exec("DELETE FROM auth_attempts");
    store.db.prepare("DELETE FROM sessions WHERE expires_at<?").run(Date.now());
    const id = token(),
      csrf = token();
    store.db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(digest(id), csrf, Date.now() + 30 * 86400000);
    res.cookie(cookieName, id, {
      httpOnly: true,
      secure: config.secure,
      sameSite: "strict",
      path: base,
      maxAge: 30 * 86400000,
    });
    res.json({ csrf });
  });
  function sessionFor(req) {
    const raw = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    return (
      raw &&
      store.db
        .prepare("SELECT * FROM sessions WHERE id=? AND expires_at>?")
        .get(digest(raw), Date.now())
    );
  }
  function authenticate(req, res, next) {
    const session = sessionFor(req);
    if (!session) return res.status(401).json({ error: "Please sign in" });
    req.session = session;
    next();
  }
  app.use(base + "/api", authenticate, (req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method)) {
      if (
        !allowed.has(req.headers.origin) ||
        req.headers["x-csrf-token"] !== req.session.csrf
      )
        return res.status(403).json({
          error: "Request verification failed. Reload and try again.",
        });
    }
    next();
  });
  app.get(base + "/api/session", (req, res) =>
    res.json({ csrf: req.session.csrf }),
  );
  app.post(base + "/api/logout", (req, res) => {
    store.db.prepare("DELETE FROM sessions WHERE id=?").run(req.session.id);
    res.clearCookie(cookieName, { path: base });
    res.json({ ok: true });
  });
  app.get(base + "/api/state", (_req, res) => res.json(store.state()));
  app.get(base + "/api/records/:id", (req, res) => {
    const record = store.get(req.params.id);
    res.json({
      record,
      events: store.events(record.id),
      photos: store.db
        .prepare(
          "SELECT * FROM photos WHERE record_id=? ORDER BY created_at DESC",
        )
        .all(record.id),
    });
  });
  app.post(base + "/api/records/:kind", (req, res) => {
    if (!schemas[req.params.kind]) fail("Unknown record type", 404);
    res.json(
      store.create(req.params.kind, req.body, req.headers["idempotency-key"]),
    );
  });
  app.put(base + "/api/records/:id", (req, res) =>
    res.json(store.update(req.params.id, req.body)),
  );
  app.post(base + "/api/jobs/:id/complete", (req, res) =>
    res.json(store.complete(req.params.id, req.body)),
  );
  app.post(base + "/api/jobs/:id/reopen", (req, res) =>
    res.json(store.reopen(req.params.id, req.body.reason)),
  );
  app.post(base + "/api/jobs/:id/repeat", (req, res) =>
    res.json(store.repeat(req.params.id, req.headers["idempotency-key"])),
  );
  app.delete(base + "/api/jobs/:id", (req, res) =>
    res.json(store.deleteJob(req.params.id, req.body?.version)),
  );
  app.post(base + "/api/plans/:id/convert", (req, res) =>
    res.json(store.convert(req.params.id, req.headers["idempotency-key"])),
  );
  app.post(base + "/api/inventory/:id/adjust", (req, res) =>
    res.json(
      store.adjust(
        req.params.id,
        req.body.delta,
        req.body.reason,
        req.headers["idempotency-key"],
      ),
    ),
  );
  app.post(base + "/api/transactions/:id/classify", (req, res) =>
    res.json(store.classifyTransaction(req.params.id, req.body.spendKind)),
  );
  app.post(base + "/api/transactions/:id/reverse", (req, res) =>
    res.json(
      store.reverseTransaction(
        req.params.id,
        req.body.reason,
        req.headers["idempotency-key"],
      ),
    ),
  );
  app.get(base + "/api/backups", (_req, res) =>
    res.json(backupStatus(store.dir)),
  );
  app.post(base + "/api/backups", (_req, res) =>
    res.json({ slot: backup(store, { force: true }) }),
  );
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  });
  const uploads = path.join(store.dir, "uploads");
  mkdirSync(uploads, { recursive: true });
  app.post(
    base + "/api/records/:id/photos",
    upload.single("photo"),
    async (req, res) => {
      store.get(req.params.id);
      if (!req.file) fail("Choose a photo");
      let buffer;
      try {
        const image = sharp(req.file.buffer, { limitInputPixels: 40000000 });
        const meta = await image.metadata();
        if (!["jpeg", "png", "webp", "heif"].includes(meta.format))
          fail("Use a JPEG, PNG, WebP or supported HEIC photo");
        buffer = await image
          .rotate()
          .resize({
            width: 2400,
            height: 2400,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 85 })
          .toBuffer();
      } catch {
        fail("The photo could not be read. Use JPEG, PNG or WebP.");
      }
      const id = randomUUID(),
        filename = id + ".webp";
      writeFileSync(path.join(uploads, filename), buffer);
      store.db
        .prepare("INSERT INTO photos VALUES(?,?,?,?,?)")
        .run(
          id,
          req.params.id,
          filename,
          String(req.body.caption || "").slice(0, 1000),
          new Date().toISOString(),
        );
      res.json({ id, filename });
    },
  );
  app.use(
    base + "/uploads",
    authenticate,
    express.static(uploads, { dotfiles: "deny", fallthrough: false }),
  );
  app.use(base + "/api", (_req, res) =>
    res.status(404).json({ error: "API route not found" }),
  );
  app.get("/", (_req, res) => res.redirect(base + "/"));
  app.use(
    base + "/assets",
    express.static(path.join(config.root, "dist/assets"), { index: false }),
  );
  app.get([base, base + "/{*path}"], (req, res) => {
    if (req.path !== base + "/login" && !sessionFor(req))
      return res.redirect(base + "/login");
    const file = path.join(config.root, "dist/index.html");
    if (!existsSync(file))
      return res.status(503).send("Run npm run build first.");
    res.sendFile(file);
  });
  app.use((err, _req, res, _next) => {
    const validation = err.name === "ZodError";
    const status = validation
      ? 400
      : err.status || (err.code === "LIMIT_FILE_SIZE" ? 413 : 500);
    if (status === 500) console.error(new Date().toISOString(), err);
    res.status(status).json({
      error: validation
        ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
        : status === 500
          ? "Something went wrong. Your changes were not saved."
          : err.message,
    });
  });
  return { app, store };
}
