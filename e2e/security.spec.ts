import { expect, test } from "@playwright/test";

// Calls the Supabase API the way a browser without a session would, with
// only the public anon key. Nothing tenant-owned may come back.
const url = process.env.VITE_SUPABASE_URL!;
const anon = process.env.VITE_SUPABASE_ANON_KEY!;
const headers = { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" };

test.describe("anonymous API access", () => {
  test.skip(!url || !anon, "VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set");

  for (const table of ["residents", "guardians", "resident_documents", "resident_agreements", "resident_emergency_contacts", "bed_allocations", "hostels"]) {
    test(`cannot read ${table}`, async ({ request }) => {
      const res = await request.get(`${url}/rest/v1/${table}?select=*&limit=5`, { headers });
      if (res.ok()) expect(await res.json()).toEqual([]);
      else expect([401, 403]).toContain(res.status());
    });
  }

  for (const fn of ["register_resident", "get_resident_portal", "get_guardian_portal", "set_guardian_verification", "invite_resident_portal"]) {
    test(`cannot call ${fn}`, async ({ request }) => {
      const res = await request.post(`${url}/rest/v1/rpc/${fn}`, { headers, data: {} });
      expect(res.ok()).toBe(false);
      expect([401, 403, 404]).toContain(res.status());
    });
  }

  test("cannot list files in the private resident-documents bucket", async ({ request }) => {
    const res = await request.post(`${url}/storage/v1/object/list/resident-documents`, { headers, data: { prefix: "", limit: 10 } });
    if (res.ok()) expect(await res.json()).toEqual([]);
    else expect(res.status()).toBeGreaterThanOrEqual(400);
  });
});
