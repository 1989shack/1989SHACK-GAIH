create or replace function public.hr_write_change_audit() returns trigger language plpgsql set search_path = '' as $$
declare v_row jsonb; v_actor text; v_subject uuid; v_action text; v_resource_id text;
begin
  if TG_OP = 'DELETE' then raise exception 'HR records must be deactivated, not deleted'; end if;
  v_row := to_jsonb(new);
  v_actor := coalesce(v_row ->> 'updated_by_firebase_uid', v_row ->> 'created_by_firebase_uid', v_row ->> 'invited_by_firebase_uid');
  v_subject := case
    when TG_TABLE_NAME = 'hr_employees' then (v_row ->> 'id')::uuid
    when TG_TABLE_NAME = 'hr_employee_invitations' then (v_row ->> 'employee_id')::uuid
    else null end;
  v_action := lower(TG_TABLE_NAME) || '.' || lower(TG_OP);
  v_resource_id := v_row ->> 'id';
  insert into public.hr_security_audit_log(actor_firebase_uid,subject_employee_id,event_type,action,resource_type,resource_id,outcome,metadata)
  values(v_actor,v_subject,'hr.data_change',v_action,TG_TABLE_NAME,v_resource_id,'success',jsonb_build_object('operation',TG_OP,'record_id',v_resource_id));
  return new;
end;
$$;

drop trigger if exists hr_departments_set_updated_at on public.hr_departments;
create trigger hr_departments_set_updated_at before update on public.hr_departments for each row execute function public.hr_set_updated_at();
drop trigger if exists hr_job_titles_set_updated_at on public.hr_job_titles;
create trigger hr_job_titles_set_updated_at before update on public.hr_job_titles for each row execute function public.hr_set_updated_at();
drop trigger if exists hr_employees_set_updated_at on public.hr_employees;
create trigger hr_employees_set_updated_at before update on public.hr_employees for each row execute function public.hr_set_updated_at();
drop trigger if exists hr_invitations_set_updated_at on public.hr_employee_invitations;
create trigger hr_invitations_set_updated_at before update on public.hr_employee_invitations for each row execute function public.hr_set_updated_at();
drop trigger if exists hr_employee_number_immutable on public.hr_employees;
create trigger hr_employee_number_immutable before update on public.hr_employees for each row execute function public.hr_prevent_employee_number_change();
drop trigger if exists hr_security_audit_append_only on public.hr_security_audit_log;
create trigger hr_security_audit_append_only before update or delete on public.hr_security_audit_log for each row execute function public.hr_prevent_audit_mutation();
drop trigger if exists hr_employees_audit_change on public.hr_employees;
create trigger hr_employees_audit_change after insert or update on public.hr_employees for each row execute function public.hr_write_change_audit();
drop trigger if exists hr_departments_audit_change on public.hr_departments;
create trigger hr_departments_audit_change after insert or update on public.hr_departments for each row execute function public.hr_write_change_audit();
drop trigger if exists hr_job_titles_audit_change on public.hr_job_titles;
create trigger hr_job_titles_audit_change after insert or update on public.hr_job_titles for each row execute function public.hr_write_change_audit();
drop trigger if exists hr_invitations_audit_change on public.hr_employee_invitations;
create trigger hr_invitations_audit_change after insert or update on public.hr_employee_invitations for each row execute function public.hr_write_change_audit();

