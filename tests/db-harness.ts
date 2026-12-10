import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

/**
 * Stand-ins for what Supabase provides (auth schema, API roles, realtime
 * publication) so the real migrations run unchanged in an in-process
 * Postgres. auth.uid()/auth.jwt() read request.jwt.claims exactly like
 * Supabase's PostgREST does.
 */
const SUPABASE_PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create publication supabase_realtime;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  -- Supabase grants these to the API roles on every new object in public.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated, service_role;
  -- Minimal Supabase Storage: buckets + objects with RLS, as the API sees them.
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant all on storage.objects, storage.buckets to service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
`;

export const MIGRATIONS_DIR = fileURLToPath(new URL("../supabase/migrations", import.meta.url));

export async function createTestDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_PRELUDE);
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (e) {
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

export type TestUser = { id: string; email: string };

export async function createUser(db: PGlite, email: string, fullName = email.split("@")[0]): Promise<TestUser> {
  const id = randomUUID();
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
    id,
    email,
    JSON.stringify({ full_name: fullName }),
  ]);
  return { id, email };
}

/** Run queries as a signed-in user (role authenticated + JWT claims), or as anon when user is null. */
export async function as<T>(db: PGlite, user: TestUser | null, fn: () => Promise<T>): Promise<T> {
  const claims = user ? JSON.stringify({ sub: user.id, email: user.email, role: "authenticated" }) : "";
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}

/** Shorthand: run one query as a user and return rows. */
export async function q<R = Record<string, unknown>>(
  db: PGlite,
  user: TestUser | null,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return as(db, user, async () => (await db.query<R>(sql, params)).rows);
}

export async function rpc<R = unknown>(db: PGlite, user: TestUser | null, fn: string, args: Record<string, unknown> = {}): Promise<R> {
  const names = Object.keys(args);
  const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as result`;
  const rows = await q<{ result: R }>(db, user, sql, names.map((n) => args[n]));
  return rows[0].result;
}
