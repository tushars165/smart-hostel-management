# HostelHub

Multi-tenant SaaS for hostel operators: organizations, branches, rooms and beds, residents, rent, attendance, leave and compliance.

Stack: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, TanStack Query, React Hook Form, Zod and Recharts on the frontend. Supabase (Postgres with RLS, Auth, Storage, Edge Functions, pg_cron) on the backend.

## Delivery status

| Phase | Scope | Status |
|---|---|---|
| 1 | Auth, organizations, subscriptions foundation, roles and permissions, RLS, org dashboards, platform admin | **Done** |
| 2 | Hostel locations, floors, rooms, beds, allocation | **Done** |
| 3 | Residents, guardians, documents, agreements | **Done** |
| 4 | Rent, invoices, payments, deposits, defaulters, expenses | **Done** |
| 5 | Attendance, QR, leave, approvals, outpasses | Not started |
| 6 | Rules, violations, discipline | Not started |
| 7 | Kitchen, amenities, maintenance, visitors, staff | Not started |
| 8 | Notifications, automation, reports, Razorpay billing | Not started |

Sidebar items for later phases are visible to users who hold the matching permission, but they are greyed out and marked "Soon". They are not mock screens.

## Setup

1. Create a Supabase project and install the [Supabase CLI](https://supabase.com/docs/guides/cli).
2. Apply the migrations:
   ```bash
   supabase init        # only if supabase/config.toml does not exist yet
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```
3. Configure the frontend:
   ```bash
   cp .env.example .env   # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
   npm install
   npm run dev
   ```
4. In Supabase Auth, set **Site URL** to your app URL and add `<app-url>/auth/reset-password` and `<app-url>/invite/*` to the redirect URLs.
5. Make yourself a platform super admin. Run this in the SQL editor; there is deliberately no UI for it:
   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
6. Set plan prices under **Platform → Plans**. Paid plans start with no price because prices are data, not code.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck and production build |
| `npm test` | Database tests: applies every migration to an in-process Postgres (PGlite) and checks RLS, tenant isolation and role rules |
| `npm run db:push` | Applies pending migrations to the project in `SUPABASE_PROJECT_ID`, using the Management API and `SUPABASE_ACCESS_TOKEN` from `.env`, and records them in Supabase's migration history |
| `npm run db:types` | Regenerates `src/integrations/supabase/types.ts` from the migrations. `supabase gen types typescript --linked` produces the same shape once a project is linked. |

## Architecture

```
supabase/migrations/   incremental SQL migrations (never edit one that has been deployed; add a new one)
tests/                 PGlite harness and database security tests
scripts/               type generation
src/
  integrations/supabase/  client and generated types
  providers/              AuthProvider (session), WorkspaceProvider (orgs, roles, permissions from get_my_context)
  components/layout/      app shell, sidebar, top bar
  components/common/      page header, stat cards, badges, guards, empty and loading states
  components/ui/          shadcn/ui primitives
  lib/navigation.ts       sidebar modules, each with the permissions it needs and the phase that delivers it
  pages/                  one folder per module
```

### Multi-tenancy and security

- **Shared database, tenant column.** Every tenant-owned table has `organization_id`. Branch-scoped tables (Phase 2 onward) also carry `hostel_id`.
- **RLS is on for every table.** Policies call SECURITY DEFINER helpers so they never recurse:
  `is_platform_admin()`, `is_organization_member(org)`, `has_organization_role(org, roles[])`, `has_permission(org, perm, hostel?)`, `has_hostel_access(org, hostel)`.
  Phase 3 adds `is_assigned_resident(resident)` (the signed-in user's own resident record, while they haven't left) and `is_linked_guardian(resident, verified_only)`.
- **Roles are data.** 10 system roles and 43 permissions are linked in `role_permissions`. A role's `scope` is `organization` (org-wide), `hostel` (assigned per branch) or `self` (resident or guardian portal).
- **Membership tables have no write policies.** Roles, members and invitations change only through database functions such as `assign_member_role` and `create_invitation`. Those functions enforce:
  - nobody can change their own roles or access;
  - only owners can grant or remove owner and admin roles;
  - an organization always keeps at least one active owner;
  - branch roles need a branch that belongs to the organization;
  - staff counts stay within the plan limit.
- **Invitations** store only a SHA-256 hash of the token. A token works once, expires after 7 days, and works only for the invited email.
- **Suspension.** A suspended organization stays visible to its members, so they can see the status, but every permission check fails until it is reactivated.
- **Platform admins** can read organizations, plans, subscriptions and audit logs. By design, they cannot read tenants' operational data.
- **Audit log.** Changes to organizations, settings, members, roles, subscriptions and invitations are written by triggers. A trigger blocks every update and delete on the log, including by the database owner.
- **Function grants.** Supabase grants `EXECUTE` on every new function to `anon` and `authenticated`. Each migration that adds functions must end with the privilege reset loop from `20261209000900_phase2_functions.sql`: no function is callable by `anon`, and internal helpers (names starting with `_`), trigger functions and `process_*` jobs are `service_role` only. The test harness applies the same default grants, so a missed revoke fails `npm test`.
- **Branch scoping.** Hostel-owned rows are checked with `has_permission(org, permission, hostel_id)`: organization-wide roles count everywhere, branch roles only on their own branch. Creating or deleting a branch needs an organization-wide role (`has_org_permission`).
- **Tenant-consistent foreign keys.** Child tables reference their parent through composite keys such as `(organization_id, hostel_id, room_id)`, so a row can never point at another organization's branch, room or resident, even if a policy were wrong.
- **Bed allocation is transactional.** `allocate_bed`, `transfer_allocation`, `end_allocation`, `reserve_bed`, `cancel_reservation`, `set_bed_status` and `decide_room_change_request` lock the bed rows they touch (`SELECT … FOR UPDATE`, in a fixed order for transfers). Partial unique indexes allow one active allocation per bed and per resident, and one active reservation per bed. Clients cannot write allocation tables or bed status directly. History is kept: a transfer ends the old allocation and links the new one.
- **Plan limits are enforced by triggers** on `hostels`, `rooms` and `residents`, whatever path the insert takes.
- **Media** (branch and room photos) live in the private `hostel-media` bucket under `{org}/{hostels|rooms}/{id}/…`. Storage policies re-check branch permission for every read, upload and delete, and the app shows images through signed URLs that expire after an hour.
- The browser uses only the anon key. The service-role key belongs only in Edge Functions.

### Subscriptions

- `plans` holds prices, trial length, limits (null means unlimited) and feature flags. Platform admins edit them in the app.
- Each organization has at most one open subscription (`trialing`, `active` or `past_due`). Older rows are kept as billing history.
- Owners can switch plans during a trial or move to a free plan. Paid upgrades wait for Razorpay (Phase 8); until then a platform admin assigns paid plans.
- `process_subscription_lifecycle()` runs hourly through pg_cron. It expires trials, ends cancelled subscriptions and marks unpaid ones `past_due`.
- `org_feature_enabled(org, 'automations')` is the feature gate that later phases will use.

### Hostels, rooms and allocation (Phase 2)

- A branch has contacts, weekly operating hours (gate times and curfew), policies, facilities and photos. Creating a branch creates its floors from "Total floors".
- Rooms belong to a floor. Sharing type fixes the bed count (single 1, double 2, triple 3, four 4, dormitory 2+, private any). Beds are created and removed automatically with the capacity; a bed that is in use or has history is never removed.
- Room types are organization templates that pre-fill sharing, AC, washroom, rent and deposit. Rent and deposit are entered by the organization, never hardcoded.
- Bed statuses: available, reserved, occupied (set only by reservation and allocation), blocked and maintenance (set by staff with a reason).
- Reservations hold a bed until a time you choose (up to 90 days). `process_bed_reservations()` releases expired holds hourly through pg_cron.
- `residents` started in a minimal form (name, phone, email, gender, branch) so beds can be allocated. Phase 3 extends it.

### Residents, guardians, documents and agreements (Phase 3)

- **Registration** is a six-step form (personal, identity and work, guardian, room and rent, documents and agreement, review). `register_resident()` saves the profile, guardian link, emergency contacts, bed allocation and agreement in one transaction: if the bed is taken, nothing is saved. The photo and documents upload right after, into the resident's private folder.
- **Resident codes** (`RES-00001`) and **agreement numbers** (`AGR-2026-00001`) come from per-organization counters in the database.
- **Identity numbers are never stored in full.** Only the last four characters are kept (`XXXXXXXX9012`), masked in the browser and again in the database, and a check constraint rejects anything else. The full number exists only on the uploaded ID document.
- **Guardians** belong to the organization, so one guardian can be linked to several residents (siblings). Registering with a guardian phone that is already on file links that guardian instead of creating a duplicate. Each resident has at most one primary guardian.
- **Guardian verification.** A guardian starts unverified. Staff record how they checked (for example, "Aadhaar seen at the desk") or why they rejected. A guardian can't verify themself, and changing a verified guardian's phone or email resets the verification. Until verified, the guardian portal shows only the names of linked residents; room, phone and photo appear after verification. Leave approval (Phase 5) will check `is_linked_guardian(resident, true)`.
- **Who sees what.**
  - Staff: their branch only, through `resident_permission(resident, permission)`. Documents need `documents.view`, so a warden sees the profile and photo but not the ID documents.
  - Residents: only their own records, through `is_assigned_resident()`. This ends automatically when they leave.
  - Guardians: never read resident tables directly. They get a curated view from `get_guardian_portal()`.
- **Portal accounts.** Staff create an invite link for a resident or guardian (`invite_resident_portal`, `invite_guardian_portal`). Accepting it, with the invited email only, links the account to that resident or guardian record. Resident and guardian accounts land on their portal instead of the staff dashboard.
- **Documents** live in the private `resident-documents` bucket under `{org}/{resident}/…`, with the photo under `…/photo/`. They open only through signed links (5 minutes for documents, 1 hour for photos), and the storage policies apply the same rules as the tables. The database records who verified each document.
- **Agreements.** A draft becomes active once it has a signing date. Only drafts can be edited, a closed agreement can't be reopened, and each resident has at most one active agreement. Agreements are printable from the profile.
- **History.** Status changes (with reasons) and transfers are written by triggers and can't be edited or deleted. A transfer moves the active agreement to the new bed. Marking a resident as left needs their bed ended first; it ends the active agreement, cancels drafts, revokes pending portal invites and ends portal access.

### Rent, invoices, payments and deposits (Phase 4)

- **Money** is `numeric(12,2)` everywhere. Every payment operation runs in one database function, inside one transaction, with row locks on the resident and the invoices it touches.
- **Nothing is hard-coded.** Billing day, due days, late-fee rule, receipt prefix, tax rates, charge defaults and per-branch recurring charges are all settings (**Rent Management → Billing settings**). New organizations start with built-in charge types (rent, electricity, water, food, laundry, maintenance, miscellaneous, late fee, discount) with no amounts and no taxes. The invoice number prefix is the one in Organization Settings.
- **Invoices** go draft → issued → partially paid / overdue → paid, or cancelled. Issued invoices can't be edited, only cancelled (with a reason, and only if nothing is paid). Each line keeps its own discount and a snapshot of the tax name and rate it was issued with. Invoice numbers (`INV-2026-00001`), receipts (`RCPT-…`) and refunds (`RFD-…`) come from per-organization counters.
- **Monthly invoices** (`generate_monthly_invoices`) bill each resident with an active bed: their bed's rent, prorated for a mid-month move-in if that setting is on, plus the branch's recurring charges. A resident can't get two monthly invoices for the same month. With "generate automatically" on and the plan's automations feature, the nightly job does this on the billing day.
- **Payments** (cash, UPI, bank transfer, card, cheque, Razorpay recorded manually) go to the ticked invoices first, then the oldest dues. Anything left over is credit, used automatically when the next invoice is issued, or refunded. Duplicates are blocked twice: the form sends a one-time key, so a double click or retry returns the first payment, and a UPI/bank/card/cheque/Razorpay reference can be recorded only once per method.
- **History is never deleted.** Invoices and payments have no delete path. Clients can't write the ledger tables at all; only the database functions can. A wrong payment is *voided* (with a reason, by someone with `refunds.manage`), which keeps the receipt on record and reopens the invoices it paid.
- **Nightly job** (`process_billing`, 00:30 UTC via pg_cron): marks past-due invoices overdue, adds the configured late fee once per invoice after the grace period (a waived fee is not re-added), and escalates: 7 days overdue to the accountant, 15 days to the admin. Paying in full clears the escalation.
- **Defaulters** (`get_defaulters`): name, photo, branch, room, pending amount, oldest invoice and due date, days overdue, primary guardian, last payment, last reminder, reminder count and escalation level. Staff log reminders they send by phone, WhatsApp, SMS, email or in person; automatic sending comes with notifications in Phase 8.
- **Security deposits** open automatically when a resident gets a bed whose room has a deposit, and follow them on transfers. Settlement after move-out records deductions (with a reason), can clear unpaid invoices from the deposit, and refunds the rest.
- **Expenses** are recorded per branch or for the whole organization, by category, and appear against billing and collections on the charts.
- **Who sees what.** Finance data needs `finance.view` on the branch. Accountants don't get full resident profiles; finance screens read names, codes and rooms from `get_resident_directory()`. Residents see their own issued invoices and payments in the portal (`get_resident_finance`). Verified guardians see rent status for their residents (`get_guardian_finance`) but can't read the finance tables.
- **Screens:** Rent Management (summary, 12-month billing/collection/expense chart, late payers, upcoming dues), Billing settings, Invoices (list, create, detail, print), Payments (receipts, void, refund credit, refunds list), Security Deposits, Defaulter Management, Expenses, a Finance tab on each resident profile, finance cards on owner and staff dashboards, and rent status in the resident and guardian portals.

## Known gaps

- Invitation emails are not sent automatically yet. The inviter copies a one-time link; email delivery comes with the notifications engine (Phase 8).
- Room change requests are recorded by staff. The resident portal shows the resident's room, agreement, guardians and documents, but residents can't raise requests from it yet.
- Guardian "receives alerts" and "can approve leave" are stored now. Alerts are sent from Phase 8, and leave approval arrives in Phase 5.
- Residents can't edit their own profile or upload documents; the hostel office does both.
- Online payment is not connected. "Razorpay" is a method staff record by hand with the payment ID; residents can't pay from the portal yet.
- Payment reminders are logged by staff, not sent. Automatic SMS, WhatsApp and email reminders come with the notifications engine (Phase 8).
- Draft invoices can be issued or cancelled but not edited in the UI yet (`update_invoice_draft` exists in the database).
- Deductions and adjustments on a settled deposit can't be reversed; a mistake needs a new deposit or a manual credit note.
- Document storage is not yet counted against the plan's storage limit.
- The floor plan is a floor-by-floor board of room cards with bed status, not a drawn architectural plan.
- Photo storage is not yet counted against the plan's storage limit (`storage_mb` usage stays 0).
- Custom per-organization roles are supported by the schema (`roles.organization_id`), but there is no UI for them yet.
- The tests run against PGlite with a stubbed `auth` schema. Run them against a real Supabase project, using the policies in `tests/phase1.db.test.ts`, `tests/phase2.db.test.ts`, `tests/phase3.db.test.ts` and `tests/phase4.db.test.ts` as the checklist, before going live.
