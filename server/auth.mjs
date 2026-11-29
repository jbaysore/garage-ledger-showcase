import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
export function checkPassword(password, hash) {
  try {
    const [salt, digest] = hash.split(":");
    return timingSafeEqual(
      Buffer.from(digest, "hex"),
      scryptSync(password, salt, 64),
    );
  } catch {
    return false;
  }
}
export const token = () => randomBytes(32).toString("hex");
export const digest = (s) => createHash("sha256").update(s).digest("hex");
export function setPassword(store, password) {
  if (typeof password !== "string" || password.length === 0)
    throw Error("Enter a password; any nonempty password is accepted.");
  store.atomic(() => {
    store.db
      .prepare(
        "INSERT INTO owner VALUES(1,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash",
      )
      .run(hashPassword(password));
    store.db.exec("DELETE FROM sessions; DELETE FROM auth_attempts;");
  });
}
