-- GAIHP HR employee identity management
-- Applied to Supabase project qghpxfmyoypqkkqrfwjl on 2026-12-27.
-- All HR records are server-only: no anon/authenticated table grants or RLS policies.

create sequence if not exists public.hr_employee_number_seq as bigint start with 1 increment by 1 no minvalue no maxvalue cache 1;

create table if not exists public.hr_departments (
  id uuid primary key default gen_random_uuid(),
  department_code text not null unique,
  name text not null,
  description text,
  parent_department_id uuid references public.hr_departments(id) on delete restrict,
  is_active boolean not null default true,
  created_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_departments_code_format check (department_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  constraint hr_departments_name_length check (length(trim(name)) between 2 and 120)
);

create table if not exists public.hr_job_titles (
  id uuid primary key default gen_random_uuid(),
  title_code text not null unique,
  title text not null,
  department_id uuid references public.hr_departments(id) on delete restrict,
  job_grade text,
  description text,
  is_active boolean not null default true,
  created_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_job_titles_code_format check (title_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  constraint hr_job_titles_title_length check (length(trim(title)) between 2 and 120)
);

create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  employee_number text not null unique default ('1989-EMP-' || lpad(nextval('public.hr_employee_number_seq')::text, 6, '0')),
  firebase_uid text unique references public.profiles(firebase_uid) on delete set null,
  work_email text not null,
  legal_first_name text not null,
  middle_name text,
  legal_last_name text not null,
  preferred_name text,
  department_id uuid references public.hr_departments(id) on delete restrict,
  job_title_id uuid references public.hr_job_titles(id) on delete restrict,
  manager_employee_id uuid references public.hr_employees(id) on delete set null,
  employment_status text not null default 'preboarding',
  employment_type text not null default 'permanent',
  start_date date,
  end_date date,
  work_location text,
  timezone text,
  created_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  updated_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_employees_status_check check (employment_status in ('preboarding','active','on_leave','suspended','terminated','retired','contract_ended')),
  constraint hr_employees_type_check check (employment_type in ('permanent','fixed_term','contractor','intern','part_time','temporary')),
  constraint hr_employees_first_name_length check (length(trim(legal_first_name)) between 1 and 100),
  constraint hr_employees_last_name_length check (length(trim(legal_last_name)) between 1 and 100),
  constraint hr_employees_email_length check (length(work_email) between 3 and 254),
  constraint hr_employees_dates_check check (end_date is null or start_date is null or end_date >= start_date)
);
create unique index if not exists hr_employees_work_email_lower_uidx on public.hr_employees (lower(work_email));
create index if not exists hr_employees_department_idx on public.hr_employees(department_id);
create index if not exists hr_employees_status_idx on public.hr_employees(employment_status);
create index if not exists hr_employees_manager_idx on public.hr_employees(manager_employee_id);

create table if not exists public.hr_employee_employment_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete restrict,
  effective_at timestamptz not null default now(),
  change_type text not null,
  previous_department_id uuid references public.hr_departments(id) on delete set null,
  new_department_id uuid references public.hr_departments(id) on delete set null,
  previous_job_title_id uuid references public.hr_job_titles(id) on delete set null,
  new_job_title_id uuid references public.hr_job_titles(id) on delete set null,
  previous_status text,
  new_status text,
  previous_manager_employee_id uuid references public.hr_employees(id) on delete set null,
  new_manager_employee_id uuid references public.hr_employees(id) on delete set null,
  reason text,
  changed_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  created_at timestamptz not null default now(),
  constraint hr_employment_history_change_type check (change_type in ('created','department_changed','job_title_changed','status_changed','manager_changed','employment_terms_changed','other'))
);
create index if not exists hr_employment_history_employee_time_idx on public.hr_employee_employment_history(employee_id, effective_at desc);

create table if not exists public.hr_employee_invitations (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete restrict,
  email text not null,
  firebase_uid text references public.profiles(firebase_uid) on delete set null,
  requested_role text not null default 'support',
  status text not null default 'pending',
  invited_by_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  sent_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  revoked_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_invitation_role_check check (requested_role in ('support','platform_operator')),
  constraint hr_invitation_status_check check (status in ('pending','sent','accepted','expired','revoked','failed')),
  constraint hr_invitation_email_length check (length(email) between 3 and 254)
);
create unique index if not exists hr_one_open_invitation_per_employee_uidx on public.hr_employee_invitations(employee_id) where status in ('pending','sent');
create index if not exists hr_employee_invitations_email_idx on public.hr_employee_invitations(lower(email));

create table if not exists public.hr_security_audit_log (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor_firebase_uid text references public.profiles(firebase_uid) on delete set null,
  subject_employee_id uuid references public.hr_employees(id) on delete set null,
  event_type text not null,
  action text not null,
  resource_type text,
  resource_id text,
  outcome text not null default 'success',
  request_id text,
  ip_address inet,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  constraint hr_audit_outcome_check check (outcome in ('success','failure','denied')),
  constraint hr_audit_event_type_length check (length(event_type) between 2 and 80),
  constraint hr_audit_action_length check (length(action) between 2 and 120),
  constraint hr_audit_metadata_object check (jsonb_typeof(metadata) = 'object')
);
create index if not exists hr_security_audit_time_idx on public.hr_security_audit_log(occurred_at desc);
create index if not exists hr_security_audit_actor_idx on public.hr_security_audit_log(actor_firebase_uid, occurred_at desc);
create index if not exists hr_security_audit_subject_idx on public.hr_security_audit_log(subject_employee_id, occurred_at desc);

create or replace function public.hr_set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
create or replace function public.hr_prevent_employee_number_change() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.employee_number is distinct from old.employee_number then raise exception 'Employee numbers are permanent and cannot be changed'; end if;
  return new;
end;
$$;
create or replace function public.hr_prevent_audit_mutation() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'HR security audit records are append-only'; end;
$$;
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

alter table public.hr_departments enable row level security;
alter table public.hr_job_titles enable row level security;
alter table public.hr_employees enable row level security;
alter table public.hr_employee_employment_history enable row level security;
alter table public.hr_employee_invitations enable row level security;
alter table public.hr_security_audit_log enable row level security;
alter table public.hr_departments force row level security;
alter table public.hr_job_titles force row level security;
alter table public.hr_employees force row level security;
alter table public.hr_employee_employment_history force row level security;
alter table public.hr_employee_invitations force row level security;
alter table public.hr_security_audit_log force row level security;

revoke all on public.hr_departments,public.hr_job_titles,public.hr_employees,public.hr_employee_employment_history,public.hr_employee_invitations,public.hr_security_audit_log from public,anon,authenticated;
grant usage on schema public to service_role;
grant select,insert,update on public.hr_departments,public.hr_job_titles,public.hr_employees to service_role;
grant select,insert on public.hr_employee_employment_history to service_role;
grant select,insert,update on public.hr_employee_invitations to service_role;
grant select,insert on public.hr_security_audit_log to service_role;
revoke update,delete on public.hr_security_audit_log from service_role;
revoke update,delete on public.hr_employee_employment_history from service_role;
revoke delete on public.hr_departments,public.hr_job_titles,public.hr_employees,public.hr_employee_invitations from service_role;
revoke all on sequence public.hr_employee_number_seq from public,anon,authenticated;
grant usage,select on sequence public.hr_employee_number_seq to service_role;
revoke all on function public.hr_set_updated_at() from public,anon,authenticated;
revoke all on function public.hr_prevent_employee_number_change() from public,anon,authenticated;
revoke all on function public.hr_prevent_audit_mutation() from public,anon,authenticated;
revoke all on function public.hr_write_change_audit() from public,anon,authenticated;
