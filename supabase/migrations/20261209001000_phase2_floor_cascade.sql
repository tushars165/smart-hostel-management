-- =====================================================================
-- HostelHub · Phase 2 · Let an empty branch be deleted
-- Floors are created automatically with a branch, so they should go with
-- it. Rooms still block deletion (rooms -> hostels is ON DELETE RESTRICT),
-- so a branch with rooms, residents or assigned staff cannot be deleted.
-- =====================================================================
alter table public.floors drop constraint floors_organization_id_hostel_id_fkey;
alter table public.floors
  add constraint floors_organization_id_hostel_id_fkey foreign key (organization_id, hostel_id)
  references public.hostels (organization_id, id) on delete cascade;
