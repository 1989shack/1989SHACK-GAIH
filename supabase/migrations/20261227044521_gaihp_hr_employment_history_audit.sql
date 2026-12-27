-- Capture employment-history inserts in the append-only security audit log.
create or replace function public.hr_write_change_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb;
  v_actor text;
  v_subject uuid;
  v_action text;
  v_resource_id text;
begin
  if TG_OP = 'DELETE' then
    raise exception 'HR records must be deactivated, not deleted';
  end if;
  v_row := to_jsonb(new);
  v_actor := coalesce(v_row ->> 'updated_by_firebase_uid', v_row ->> 'created_by_firebase_uid', v_row ->> 'invited_by_firebase_uid', v_row ->> 'changed_by_firebase_uid');
  v_subject := case
    when TG_TABLE_NAME = 'hr_employees' then (v_row ->> 'id')::uuid
    when TG_TABLE_NAME in ('hr_employee_invitations','hr_employee_employment_history') then (v_row ->> 'employee_id')::uuid
    else null
  end;
  v_action := lower(TG_TABLE_NAME) || '.' || lower(TG_OP);
  v_resource_id := v_row ->> 'id';
  insert into public.hr_security_audit_log(actor_firebase_uid,subject_employee_id,event_type,action,resource_type,resource_id,outcome,metadata)
  values(v_actor,v_subject,'hr.data_change',v_action,TG_TABLE_NAME,v_resource_id,'success',jsonb_build_object('operation',TG_OP,'record_id',v_resource_id));
  return new;
end;
$$;
drop trigger if exists hr_employment_history_audit_change on public.hr_employee_employment_history;
create trigger hr_employment_history_audit_change
after insert on public.hr_employee_employment_history
for each row execute function public.hr_write_change_audit();
revoke all on function public.hr_write_change_audit() from public,anon,authenticated;
