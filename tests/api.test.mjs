import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { createApp } from "../server/app.mjs";
import { setPassword } from "../server/auth.mjs";
import { root } from "../server/config.mjs";
import sharp from "sharp";
test("HTTP authentication, origin/CSRF, private images, uploads, data restart, health and base path", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "garage-api-"));
  const cfg = {
    root,
    base: "/garage-ledger",
    port: 18881,
    dataDir: dir,
    secure: false,
    publicOrigin: "http://test.local",
  };
  let { app, store } = createApp(cfg);
  let server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  let origin = `http://127.0.0.1:${server.address().port}`;
  let cookie = "",
    csrf = "";
  const request = (url, body, headers = {}, method) =>
    fetch(origin + cfg.base + url, {
      method: method || (body === undefined ? "GET" : "POST"),
      headers: {
        ...(body === undefined || body instanceof FormData
          ? {}
          : { "content-type": "application/json" }),
        origin: cfg.publicOrigin,
        cookie,
        "x-csrf-token": csrf,
        "idempotency-key": randomUUID(),
        ...headers,
      },
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
      redirect: "manual",
    });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const health = await request("/api/health");
  assert.deepEqual(await health.json(), { ok: true, service: "garage-ledger" });
  assert.equal((await request("/api/state")).status, 401);
  const privatePage = await request("/");
  assert.equal(privatePage.status, 302);
  assert.equal(privatePage.headers.get("location"), "/garage-ledger/login");
  assert.equal((await request("/uploads/missing.webp")).status, 401);
  assert.equal((await request("/api/login", { password: "x" })).status, 503);
  setPassword(store, "test-fixture-only");
  assert.equal(
    (
      await request(
        "/api/login",
        { password: "test-fixture-only" },
        { origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  const login = await request("/api/login", { password: "test-fixture-only" });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];
  csrf = (await login.json()).csrf;
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  assert.match(login.headers.get("set-cookie"), /Path=\/garage-ledger/);
  assert.equal((await request("/api/state")).status, 200);
  assert.equal(
    (
      await request(
        "/api/records/plans",
        { title: "Blocked" },
        { "x-csrf-token": "wrong" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/records/plans",
        { title: "Blocked" },
        { origin: "null" },
      )
    ).status,
    403,
  );
  const bad = await request("/api/records/transactions", {
    title: "Invalid precision",
    amountCents: 10.5,
    date: "2026-10-07",
  });
  assert.equal(bad.status, 400);
  const purchaseInput = {
    title: "HTTP inventory purchase",
    quantity: 2,
    purchaseDate: "2026-10-07",
    vendor: "HTTP vendor",
    purchase: { amountCents: 8050 },
  };
  const purchaseHeaders = { "idempotency-key": randomUUID() };
  assert.equal(
    (await request("/api/records/inventory", { ...purchaseInput, quantity: 0 }))
      .status,
    400,
  );
  const itemResponse = await request(
    "/api/records/inventory",
    purchaseInput,
    purchaseHeaders,
  );
  assert.equal(itemResponse.status, 200);
  const purchasedItem = await itemResponse.json();
  assert.equal(purchasedItem.quantity, 2);
  assert.equal(purchasedItem.unitCostCents, 4025);
  assert.deepEqual(
    await (
      await request("/api/records/inventory", purchaseInput, purchaseHeaders)
    ).json(),
    purchasedItem,
  );
  const purchaseState = await (await request("/api/state")).json();
  assert.equal(purchaseState.inventory.length, 1);
  assert.equal(purchaseState.transactions.length, 1);
  assert.equal(purchaseState.transactions[0].itemId, purchasedItem.id);
  assert.equal(purchaseState.transactions[0].amountCents, 8050);
  const job = await (
    await request("/api/records/jobs", {
      title: "Photo test",
      vehicleId: "sample-prius",
      notes: "Persist notes",
      lessons: "Persist lessons",
      links: ["https://example.org/test"],
    })
  ).json();
  assert.ok(job.id);
  const form = new FormData();
  form.append(
    "photo",
    new Blob(
      [
        await sharp({
          create: { width: 20, height: 20, channels: 3, background: "#4288aa" },
        })
          .png()
          .toBuffer(),
      ],
      { type: "image/png" },
    ),
    "test.png",
  );
  const upload = await request("/api/records/" + job.id + "/photos", form);
  assert.equal(upload.status, 200);
  const photo = await upload.json();
  assert.equal((await request("/uploads/" + photo.filename)).status, 200);
  assert.equal(
    (await request("/uploads/" + photo.filename, undefined, { cookie: "" }))
      .status,
    401,
  );
  const record = await (await request("/api/records/" + job.id)).json();
  assert.equal(record.photos.length, 1);
  assert.equal(record.record.lessons, "Persist lessons");
  const backup = await request("/api/backups", {});
  assert.equal(backup.status, 200);
  assert.equal((await (await request("/api/backups")).json()).length, 1);
  await new Promise((resolve) => server.close(resolve));
  store.close();
  ({ app, store } = createApp(cfg));
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  const after = await (await request("/api/records/" + job.id)).json();
  assert.equal(after.record.notes, "Persist notes");
  assert.equal(after.photos.length, 1);
  assert.equal((await request("/uploads/" + photo.filename)).status, 200);
  const deletePath = "/api/jobs/" + job.id;
  const deletion = { version: job.version };
  assert.equal(
    (await request(deletePath, undefined, {}, "DELETE")).status,
    409,
  );
  assert.equal(
    (await request(deletePath, deletion, { cookie: "" }, "DELETE")).status,
    401,
  );
  assert.equal(
    (await request(deletePath, deletion, { "x-csrf-token": "wrong" }, "DELETE"))
      .status,
    403,
  );
  assert.equal(
    (
      await request(
        deletePath,
        deletion,
        { origin: "https://evil.example" },
        "DELETE",
      )
    ).status,
    403,
  );
  assert.equal(
    (await request(deletePath, { version: 0 }, {}, "DELETE")).status,
    409,
  );
  assert.equal((await request(deletePath, deletion, {}, "DELETE")).status, 200);
  assert.deepEqual(
    await (await request(deletePath, deletion, {}, "DELETE")).json(),
    { id: job.id, deleted: true },
  );
  assert.equal((await request("/api/records/" + job.id)).status, 404);
  assert.equal(
    (await request("/api/jobs/" + job.id + "/repeat", {})).status,
    404,
  );
  assert.equal((await (await request("/api/state")).json()).jobs.length, 0);
  assert.equal(
    (await request("/api/jobs/sample-prius", { version: 1 }, {}, "DELETE"))
      .status,
    404,
  );
  const recurringResponse = await request("/api/records/jobs", {
    title: "HTTP recurring service",
    vehicleId: "sample-prius",
    plannedDate: "2027-01-01",
    plannedMileage: 100000,
    recurrence: { intervalMonths: 1, intervalMiles: 5000 },
  });
  assert.equal(recurringResponse.status, 200);
  const recurring = await recurringResponse.json();
  const completionPath = "/api/jobs/" + recurring.id + "/complete";
  assert.equal(
    (
      await request(completionPath, {
        version: recurring.version,
        createNextJob: true,
      })
    ).status,
    400,
  );
  const completion = {
    version: recurring.version,
    date: "2027-01-31",
    mileage: 100200,
    createNextJob: true,
  };
  assert.equal((await request(completionPath, completion)).status, 200);
  assert.equal((await request(completionPath, completion)).status, 200);
  let recurringState = await (await request("/api/state")).json();
  const successors = recurringState.jobs.filter(
    (entry) => entry.repeatOf === recurring.id,
  );
  assert.equal(successors.length, 1);
  assert.equal(successors[0].plannedDate, "2027-02-28");
  assert.equal(successors[0].plannedMileage, 105200);
  assert.equal(successors[0].maintenanceId, recurring.maintenanceId);
  assert.equal(
    (
      await request("/api/jobs/" + recurring.id + "/reopen", {
        reason: "HTTP correction",
      })
    ).status,
    200,
  );
  recurringState = await (await request("/api/state")).json();
  assert.equal(
    recurringState.jobs.some((entry) => entry.id === successors[0].id),
    false,
  );
  assert.equal((await request("/api/logout", {})).status, 200);
  assert.equal((await request("/api/state")).status, 401);
});
