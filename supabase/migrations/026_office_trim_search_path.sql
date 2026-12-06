-- Recorded live fix for Security Advisor warning "Function Search Path Mutable"
-- on public.office_trim (applied via dashboard SQL Editor and verified:
-- proconfig = search_path=public). Mirrors the definition in supabase/office.sql.
alter function public.office_trim() set search_path = public;
