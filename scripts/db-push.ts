/**
 * Applies pending supabase/migrations to the linked Supabase project through
 * the Management API, and records each one in supabase_migrations so the
 * Supabase CLI (`supabase db push`) sees the same history.
 *
 * Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID in .env (server-only).
 *   npm run db:push
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_ID;
if (!token || !ref) throw new Error("Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID in .env");

const dir = fileURLToPath(new URL("../supabase/migrations", import.meta.url));

async function run<T = unknown>(query: string): Promise<T> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(body.slice(0, 1000));
  return JSON.parse(body || "null") as T;
}

await run(`create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`);
const applied = new Set(
  (await run<{ version: string }[]>(`select version from supabase_migrations.schema_migrations`)).map((r) => r.version),
);

for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
  if (applied.has(version)) continue;
  const sql = readFileSync(join(dir, file), "utf8");
  if (sql.includes("$hh$")) throw new Error(`${file} contains the reserved $hh$ quote`);
  // Migration and its history row commit together, or not at all.
  await run(`begin;\n${sql}\n;insert into supabase_migrations.schema_migrations (version, name, statements)
    values ('${version}', '${rest.join("_")}', array[$hh$${sql}$hh$]);\ncommit;`);
  console.log(`applied ${file}`);
}
console.log("Database is up to date.");
