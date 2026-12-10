-- Revoke Postgres default PUBLIC/anon execute grant on the recreated decide_leave_guardian signature.
revoke execute on function public.decide_leave_guardian(uuid, public.approval_decision, text, boolean) from public, anon;
grant execute on function public.decide_leave_guardian(uuid, public.approval_decision, text, boolean) to authenticated, service_role;
