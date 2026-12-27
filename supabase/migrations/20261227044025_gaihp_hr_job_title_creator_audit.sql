-- Add the actor column used by the HR job-title audit trigger.
alter table public.hr_job_titles
  add column if not exists created_by_firebase_uid text
  references public.profiles(firebase_uid) on delete set null;
