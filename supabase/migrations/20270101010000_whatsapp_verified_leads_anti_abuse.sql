-- Adds explicit WhatsApp confirmation, anti-abuse fingerprints, and a global no-contact suppression list.
-- Existing orders are preserved; new website leads can remain unassigned until the recipient confirms.

alter table public.quote_requests
  add column if not exists contact_consent boolean not null default false,
  add column if not exists submission_request_id uuid,
  add column if not exists submission_phone_hash text,
  add column if not exists submission_ip_hash text,
  add column if not exists submission_device_hash text,
  add column if not exists turnstile_verified_at timestamptz,
  add column if not exists whatsapp_confirmation_token_hash text,
  add column if not exists whatsapp_confirmation_expires_at timestamptz,
  add column if not exists whatsapp_confirmation_sent_at timestamptz,
  add column if not exists whatsapp_confirmed_at timestamptz,
  add column if not exists whatsapp_confirmation_message_id text,
  add column if not exists whatsapp_confirmation_error text,
  add column if not exists crm_do_not_contact boolean not null default false;

alter table public.quote_requests
  drop constraint if exists quote_requests_crm_status_check;

alter table public.quote_requests
  add constraint quote_requests_crm_status_check
  check (crm_status = any (array[
    'nouveau','interesse','pas_interesse','a_rappeler','pas_reponse','reportee',
    'confirmee','vendue','annulee','commande_faute','doublon','en_attente',
    'en_production','livree','demande_non_verifiee','demande_contestee'
  ]::text[]));

create unique index if not exists quote_requests_submission_request_id_uidx
  on public.quote_requests (submission_request_id)
  where submission_request_id is not null;

create index if not exists quote_requests_submission_phone_created_idx
  on public.quote_requests (submission_phone_hash, created_at desc)
  where submission_phone_hash is not null;

create index if not exists quote_requests_submission_ip_created_idx
  on public.quote_requests (submission_ip_hash, created_at desc)
  where submission_ip_hash is not null;

create index if not exists quote_requests_submission_device_created_idx
  on public.quote_requests (submission_device_hash, created_at desc)
  where submission_device_hash is not null;

create table if not exists public.crm_contact_suppressions (
  phone_hash text primary key,
  reason text not null default 'no_contact_requested',
  source text not null default 'whatsapp',
  source_quote_id integer references public.quote_requests(id) on delete set null,
  note text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.crm_contact_suppressions enable row level security;
revoke all on table public.crm_contact_suppressions from anon, authenticated;
grant all on table public.crm_contact_suppressions to service_role;

create index if not exists crm_contact_suppressions_active_idx
  on public.crm_contact_suppressions (active, created_at desc);

create or replace function public.crm_assign_new_orders_to_farida()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.crm_status in ('demande_non_verifiee', 'demande_contestee') then
    new.assigned_to := null;
    new.crm_assigned_at := null;
    new.crm_assigned_by := null;
    return new;
  end if;

  if new.assigned_to is null then
    new.assigned_to := 'vendeuse_1';
    new.crm_assigned_at := coalesce(new.crm_assigned_at, now());
    new.crm_assigned_by := 'Attribution automatique — FARIDA';
  end if;

  return new;
end;
$function$;
