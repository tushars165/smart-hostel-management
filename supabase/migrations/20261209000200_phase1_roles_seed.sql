-- =====================================================================
-- HostelHub · Phase 1 · System roles, permission catalogue, role matrix,
-- and the default plan tiers (limits only; prices are set by a platform
-- admin in the app and are never hardcoded here).
-- =====================================================================

insert into public.roles (key, name, description, scope, rank, is_system) values
  ('org_owner',         'Organization Owner', 'Full control of the organization, billing and staff', 'organization', 10, true),
  ('org_admin',         'Organization Admin', 'Manages branches, staff and operations across the organization', 'organization', 20, true),
  ('accountant',        'Accountant',         'Invoices, payments, deposits, refunds and financial reports', 'organization', 40, true),
  ('hostel_admin',      'Hostel Admin',       'Manages assigned hostel branches', 'hostel', 30, true),
  ('warden',            'Warden',             'Attendance, leave approval and discipline for assigned branches', 'hostel', 50, true),
  ('security_guard',    'Security Guard',     'Gate check-in/out, outpass verification and visitors', 'hostel', 60, true),
  ('kitchen_manager',   'Kitchen Manager',    'Menus, mess, inventory and food expenses', 'hostel', 60, true),
  ('maintenance_staff', 'Maintenance Staff',  'Works on assigned maintenance requests', 'hostel', 70, true),
  ('resident',          'Resident',           'Self-service resident portal', 'self', 90, true),
  ('guardian',          'Guardian',           'Linked-resident guardian portal', 'self', 90, true);

insert into public.permissions (key, module, name) values
  -- organization & system
  ('organization.view',    'organization', 'View organization'),
  ('settings.manage',      'organization', 'Manage organization settings'),
  ('subscription.view',    'organization', 'View subscription and usage'),
  ('subscription.manage',  'organization', 'Change or cancel subscription'),
  ('members.view',         'organization', 'View staff and their roles'),
  ('members.manage',       'organization', 'Invite staff and assign roles'),
  ('audit.view',           'organization', 'View audit logs'),
  ('reports.view',         'organization', 'View reports and analytics'),
  ('notifications.manage', 'organization', 'Manage notification templates and automation'),
  -- hostel
  ('hostels.view',         'hostel', 'View hostel branches'),
  ('hostels.manage',       'hostel', 'Create and edit hostel branches'),
  ('rooms.view',           'hostel', 'View rooms and beds'),
  ('rooms.manage',         'hostel', 'Manage rooms, beds and inspections'),
  ('allocations.manage',   'hostel', 'Allocate, reserve and transfer beds'),
  -- residents
  ('residents.view',       'residents', 'View full resident records'),
  ('residents.view_basic', 'residents', 'View basic resident identity (name, photo, room)'),
  ('residents.manage',     'residents', 'Register and edit residents'),
  ('guardians.manage',     'residents', 'Manage guardians and links'),
  ('documents.view',       'residents', 'View resident documents'),
  -- finance
  ('finance.view',         'finance', 'View finance data'),
  ('invoices.manage',      'finance', 'Create and issue invoices'),
  ('payments.record',      'finance', 'Record payments'),
  ('deposits.manage',      'finance', 'Manage security deposits'),
  ('refunds.manage',       'finance', 'Approve and record refunds'),
  ('expenses.manage',      'finance', 'Record expenses'),
  -- attendance, leave, visitors
  ('attendance.view',      'attendance', 'View attendance and presence'),
  ('attendance.record',    'attendance', 'Record check-in / check-out'),
  ('leave.approve',        'attendance', 'Approve leave as warden'),
  ('outpass.verify',       'attendance', 'Verify outpasses at the gate'),
  ('visitors.manage',      'attendance', 'Register and manage visitors'),
  -- compliance
  ('rules.manage',         'compliance', 'Manage hostel rules'),
  ('violations.view',      'compliance', 'View rule violations'),
  ('violations.manage',    'compliance', 'Report and review violations'),
  ('discipline.manage',    'compliance', 'Issue disciplinary actions'),
  ('announcements.manage', 'compliance', 'Publish announcements'),
  -- operations
  ('kitchen.manage',       'operations', 'Manage menus, mess and food expenses'),
  ('inventory.manage',     'operations', 'Manage kitchen inventory'),
  ('maintenance.view',     'operations', 'View maintenance requests'),
  ('maintenance.manage',   'operations', 'Assign and close maintenance requests'),
  ('maintenance.work',     'operations', 'Update assigned maintenance work'),
  ('staff.manage',         'operations', 'Manage staff profiles and shifts'),
  -- portals
  ('self.portal',          'portal', 'Resident self-service portal'),
  ('guardian.portal',      'portal', 'Guardian portal');

-- Role → permission matrix
with matrix(role_key, perm_keys) as (values
  ('org_owner', null::text[]),  -- null = every non-portal permission
  ('org_admin', array[
    'organization.view','settings.manage','subscription.view','members.view','members.manage','audit.view','reports.view','notifications.manage',
    'hostels.view','hostels.manage','rooms.view','rooms.manage','allocations.manage',
    'residents.view','residents.view_basic','residents.manage','guardians.manage','documents.view',
    'finance.view','invoices.manage','payments.record','deposits.manage','refunds.manage','expenses.manage',
    'attendance.view','attendance.record','leave.approve','outpass.verify','visitors.manage',
    'rules.manage','violations.view','violations.manage','discipline.manage','announcements.manage',
    'kitchen.manage','inventory.manage','maintenance.view','maintenance.manage','staff.manage']),
  ('accountant', array[
    'organization.view','reports.view','hostels.view','residents.view_basic',
    'finance.view','invoices.manage','payments.record','deposits.manage','refunds.manage','expenses.manage']),
  ('hostel_admin', array[
    'organization.view','members.view','reports.view',
    'hostels.view','hostels.manage','rooms.view','rooms.manage','allocations.manage',
    'residents.view','residents.view_basic','residents.manage','guardians.manage','documents.view',
    'finance.view','invoices.manage','payments.record',
    'attendance.view','attendance.record','leave.approve','visitors.manage',
    'rules.manage','violations.view','violations.manage','discipline.manage','announcements.manage',
    'maintenance.view','maintenance.manage','staff.manage']),
  ('warden', array[
    'organization.view','hostels.view','rooms.view','residents.view','residents.view_basic',
    'attendance.view','attendance.record','leave.approve','visitors.manage',
    'violations.view','violations.manage','discipline.manage','announcements.manage','maintenance.view']),
  ('security_guard', array[
    'organization.view','hostels.view','residents.view_basic',
    'attendance.view','attendance.record','outpass.verify','visitors.manage']),
  ('kitchen_manager', array[
    'organization.view','hostels.view','residents.view_basic','kitchen.manage','inventory.manage']),
  ('maintenance_staff', array[
    'organization.view','hostels.view','maintenance.view','maintenance.work']),
  ('resident', array['self.portal']),
  ('guardian', array['guardian.portal'])
)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from matrix m
join public.roles r on r.key = m.role_key and r.organization_id is null
join public.permissions p
  on (m.perm_keys is null and p.module <> 'portal')
  or p.key = any (m.perm_keys);

-- Default plan tiers. Limits are editable; prices start unset (null) and
-- must be configured by a platform admin before paid billing is enabled.
insert into public.plans (code, name, description, price_monthly, price_yearly, trial_days,
                          max_hostels, max_rooms, max_residents, max_staff, max_storage_mb, features, sort_order) values
  ('free_trial',   'Free Trial',   'Try HostelHub with one branch.', 0, 0, 14, 1, 30, 100, 5, 500,
     '{"automations": false, "whatsapp": false, "advanced_reports": false}', 1),
  ('starter',      'Starter',      'For single-branch hostels.', null, null, 0, 2, 100, 300, 15, 2048,
     '{"automations": true, "whatsapp": false, "advanced_reports": false}', 2),
  ('professional', 'Professional', 'For growing multi-branch operators.', null, null, 0, 10, 500, 2000, 75, 10240,
     '{"automations": true, "whatsapp": true, "advanced_reports": true}', 3),
  ('enterprise',   'Enterprise',   'Unlimited branches with custom terms.', null, null, 0, null, null, null, null, null,
     '{"automations": true, "whatsapp": true, "advanced_reports": true}', 4);
