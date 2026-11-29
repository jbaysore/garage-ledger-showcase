import { config } from "../server/config.mjs";
import { Store } from "../server/db.mjs";
import { setPassword } from "../server/auth.mjs";
let password = "";
for await (const chunk of process.stdin) password += chunk;
password = password.replace(/\r?\n$/, "");
const store = new Store(config().dataDir);
try {
  setPassword(store, password);
  console.log("Password saved securely. Existing sessions were signed out.");
} finally {
  store.close();
}
