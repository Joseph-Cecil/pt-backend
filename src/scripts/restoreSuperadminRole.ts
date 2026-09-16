/**
 * Restore superadmin if verify-shop demoted the account.
 *
 *   npx ts-node --transpile-only src/scripts/restoreSuperadminRole.ts
 *   npx ts-node --transpile-only src/scripts/restoreSuperadminRole.ts you@email.com
 *
 * If Node fails with querySrv ECONNREFUSED (common on some Windows DNS setups),
 * this script forces 8.8.8.8 and falls back to a non-SRV Atlas URI.
 */
import dns from "dns";
import "dotenv/config";
import mongoose from "mongoose";

dns.setServers(["8.8.8.8", "1.1.1.1"]);
dns.setDefaultResultOrder("ipv4first");

const srvUri = process.env.MONGODB_CONNECTION_STRING;
if (!srvUri) {
  console.error("MONGODB_CONNECTION_STRING missing");
  process.exit(1);
}

const defaultEmails = [
  "superadmin@agodeliver.local",
  "superadmin@ago.local",
  "superadmin@palastown.com",
  "jodoi084@gmail.com",
  "josephgodwins015@gmail.com",
];

/** Build mongodb:// host list from Atlas SRV hostname when querySrv is broken. */
async function directUriFromSrv(uri: string): Promise<string> {
  const m = uri.match(
    /^mongodb\+srv:\/\/([^@]+)@([^/]+)\/([^?]*)(\?.*)?$/i
  );
  if (!m) return uri;
  const [, auth, host, db, query = ""] = m;
  const srv = await dns.promises.resolveSrv(`_mongodb._tcp.${host}`);
  const hosts = srv.map((r) => `${r.name}:${r.port}`).join(",");
  let replicaSet = "";
  try {
    const txt = await dns.promises.resolveTxt(host);
    const flat = txt.map((row) => row.join("")).join("&");
    const rs = flat.match(/replicaSet=([^&]+)/);
    if (rs) replicaSet = rs[1];
  } catch {
    /* optional */
  }
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  params.set("ssl", "true");
  params.set("authSource", params.get("authSource") || "admin");
  params.set("retryWrites", params.get("retryWrites") || "true");
  params.set("w", params.get("w") || "majority");
  if (replicaSet) params.set("replicaSet", replicaSet);
  return `mongodb://${auth}@${hosts}/${db || "agodeliver_ui_redesign"}?${params.toString()}`;
}

async function connect() {
  try {
    await mongoose.connect(srvUri!, { serverSelectionTimeoutMS: 12000 });
    console.log("Connected via mongodb+srv");
    return;
  } catch (e: any) {
    console.warn("SRV connect failed:", e?.code || e?.message);
  }
  const direct = await directUriFromSrv(srvUri!);
  console.log("Retrying with direct URI (password redacted)…");
  await mongoose.connect(direct, { serverSelectionTimeoutMS: 20000 });
  console.log("Connected via direct hosts");
}

async function main() {
  const argEmail = process.argv[2]?.trim().toLowerCase();
  const emails = argEmail ? [argEmail, ...defaultEmails] : defaultEmails;

  await connect();
  const col = mongoose.connection.db!.collection("users");

  const before = await col
    .find({})
    .project({ email: 1, name: 1, role: 1 })
    .toArray();
  console.log(
    "users:",
    before.map((u) => ({ email: u.email, role: u.role, name: u.name }))
  );

  const byEmail = await col.updateMany(
    { email: { $in: emails }, role: { $ne: "superadmin" } },
    { $set: { role: "superadmin" } }
  );
  console.log("by email — matched", byEmail.matchedCount, "modified", byEmail.modifiedCount);

  const byName = await col.updateMany(
    { name: /super\s*admin/i, role: { $ne: "superadmin" } },
    { $set: { role: "superadmin" } }
  );
  console.log("by name — matched", byName.matchedCount, "modified", byName.modifiedCount);

  const supers = await col
    .find({ role: "superadmin" })
    .project({ email: 1, name: 1, role: 1 })
    .toArray();
  console.log("superadmins now:", supers);

  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
