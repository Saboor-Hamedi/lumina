-- ==============================================================================
-- Migration: 20261211_lumina_desktop_polar_pro.sql
-- Lumina Desktop + Polar.sh Billing, QR/Click Auto-Activation & DeepSeek Metering
-- ------------------------------------------------------------------------------
-- Safe to run multiple times (100% idempotent) in:
--   Supabase Dashboard -> SQL Editor -> Paste & Run
--
-- ==============================================================================
-- ARCHITECTURE & NEXT-AGENT HANDOFF NOTES
-- ==============================================================================
-- 1. Product Strategy (Lumina Desktop):
--    - DeepSeek is offered ONLY as the built-in "Lumina AI" managed provider
--      via a server-side streaming proxy using `DEEPSEEK_API_KEY_POLAR`.
--      Do NOT expose a DeepSeek BYOK key input to users.
--    - Keep OpenRouter (1-click OAuth) and BYOK for Claude, OpenAI, Gemini,
--      and local Ollama.
--
-- 2. Token Quotas (unified across lumina-tabula web + Lumina Desktop):
--    - No-login Guest:      20,000 tokens per `guest_id` (25,000/day IP cap)
--                           using `public.guest_balances` + `public.guest_ip_limits`.
--    - Signed-in Free User: 250,000 tokens (`public.user_balances` default).
--    - Polar Pro User:      5,000,000 tokens/month (`tier = 'pro'`), refilled
--                           automatically on Polar subscription renewal webhooks.
--    - Admin (`role='admin'`): UNLIMITED tokens (`deduct_user_tokens` and
--                           `deduct_desktop_device_tokens` never deduct for admins).
--
-- 3. Zero Copy-Paste Polar.sh Checkout Flow (Click or Phone QR Scan):
--    - Desktop generates a stable `device_id` and calls `/api/pro/checkout`.
--    - Backend creates a Polar Checkout session with `metadata: { device_id }`.
--    - Desktop displays both an "Open Checkout" button and a QR code.
--    - User pays on desktop or phone; Polar sends a webhook to `/api/pro/webhook`
--      verified with `POLAR_WEBHOOK_SECRET`.
--    - Webhook calls `public.sync_polar_subscription(...)` via `service_role`.
--    - Desktop polls `/api/pro/status?device_id=...` and auto-activates Pro
--      (receiving a bearer token whose SHA-256 hash is stored in `desktop_devices`).
--    - On a new PC / reinstall, user clicks "Restore Purchase" -> 6-digit email
--      code stored in `public.desktop_restore_codes` (zero Google dependency).
--
-- 4. Required Backend Environment Variables (Vercel / Edge Secrets ONLY — NEVER in Tauri):
--    - `POLAR_ACCESS_TOKEN`      (Polar Organization Access Token)
--    - `POLAR_WEBHOOK_SECRET`    (Polar Webhook signing secret)
--    - `DEEPSEEK_API_KEY_POLAR`  (DeepSeek API key for managed Lumina AI proxy)
--    - `SUPABASE_URL`            (Existing luminatabula.com Supabase project URL)
--    - `SUPABASE_SERVICE_ROLE_KEY` (Server-side Supabase service role key)
--    - `POLAR_PRO_PRODUCT_ID`    (Polar Product UUID for Lumina Pro)
-- ==============================================================================


-- ==============================================================================
-- A. Upgrade `public.deduct_user_tokens` so Admins (`role = 'admin'`) are UNLIMITED
-- ==============================================================================
create or replace function public.deduct_user_tokens(
  p_user_id uuid,
  p_tokens integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := false;
  v_remaining integer;
  v_deduct integer := greatest(0, coalesce(p_tokens, 0));
begin
  -- Administrators have unlimited tokens: never deduct their balance.
  select (p.role = 'admin' and coalesce(p.is_suspended, false) = false)
    into v_is_admin
    from public.profiles p
   where p.id = p_user_id;

  if coalesce(v_is_admin, false) then
    return 2147483647;
  end if;

  insert into public.user_balances (user_id, tokens_remaining)
  values (p_user_id, 250000)
  on conflict (user_id) do nothing;

  update public.user_balances
     set tokens_remaining = greatest(0, tokens_remaining - v_deduct),
         updated_at = timezone('utc'::text, now())
   where user_id = p_user_id
  returning tokens_remaining into v_remaining;

  return coalesce(v_remaining, 0);
end;
$$;

revoke all on function public.deduct_user_tokens(uuid, integer) from public, anon, authenticated;
grant execute on function public.deduct_user_tokens(uuid, integer) to service_role;


-- ==============================================================================
-- B. Extend `public.subscriptions` for Polar.sh (alongside existing Stripe columns)
-- ==============================================================================
alter table public.subscriptions
  add column if not exists polar_customer_id text;

alter table public.subscriptions
  add column if not exists polar_subscription_id text;

alter table public.subscriptions
  add column if not exists polar_product_id text;

alter table public.subscriptions
  add column if not exists billing_provider text not null default 'stripe';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'subscriptions_billing_provider_check'
  ) then
    alter table public.subscriptions
      add constraint subscriptions_billing_provider_check
      check (billing_provider in ('stripe', 'polar', 'admin'));
  end if;
end $$;

create unique index if not exists idx_subscriptions_polar_customer_id
  on public.subscriptions (polar_customer_id)
  where polar_customer_id is not null;

create unique index if not exists idx_subscriptions_polar_subscription_id
  on public.subscriptions (polar_subscription_id)
  where polar_subscription_id is not null;


-- ==============================================================================
-- C. Desktop Devices (`public.desktop_devices`)
--    Maps each Lumina Desktop installation (`device_id`) to its Polar subscription
--    and/or `profiles.id` for zero-copy-paste QR/click activation & device limits.
--    Accessed strictly server-side via `service_role` (never directly by clients).
-- ==============================================================================
create table if not exists public.desktop_devices (
  device_id text primary key,
  user_id uuid references public.profiles(id) on delete set null,
  email text,
  polar_customer_id text,
  polar_subscription_id text,
  tier public.pricing_tier not null default 'free',
  status text not null default 'pending',
  device_token_hash text unique,
  device_name text,
  platform text,
  tokens_remaining integer not null default 20000 check (tokens_remaining >= 0),
  current_period_end timestamptz,
  last_seen_at timestamptz not null default timezone('utc'::text, now()),
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now()),
  constraint desktop_devices_id_length check (char_length(device_id) between 8 and 128),
  constraint desktop_devices_status_check check (
    status in ('pending', 'active', 'canceled', 'revoked')
  )
);

comment on table public.desktop_devices is
  'Lumina Desktop device activations linked to Polar.sh subscriptions and/or user profiles. Strictly service_role access.';

alter table public.desktop_devices enable row level security;
revoke all on table public.desktop_devices from public, anon, authenticated;
grant all on table public.desktop_devices to service_role;

drop policy if exists "Admins can view desktop devices" on public.desktop_devices;
create policy "Admins can view desktop devices"
  on public.desktop_devices
  for select
  to authenticated
  using (public.is_admin());

drop trigger if exists set_desktop_devices_updated_at on public.desktop_devices;
create trigger set_desktop_devices_updated_at
  before update on public.desktop_devices
  for each row execute procedure public.handle_updated_at();

create index if not exists idx_desktop_devices_user_id
  on public.desktop_devices (user_id)
  where user_id is not null;

create index if not exists idx_desktop_devices_email
  on public.desktop_devices (lower(email))
  where email is not null;

create index if not exists idx_desktop_devices_polar_sub
  on public.desktop_devices (polar_subscription_id)
  where polar_subscription_id is not null;


-- ==============================================================================
-- D. Passwordless Email Restore Codes (`public.desktop_restore_codes`)
--    Lets Pro subscribers restore their subscription on a new PC or reinstall
--    via a 6-digit code sent to their Polar checkout email (no Google dependency).
-- ==============================================================================
create table if not exists public.desktop_restore_codes (
  id bigserial primary key,
  email text not null,
  device_id text not null,
  code_hash text not null,
  attempts int not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now())
);

alter table public.desktop_restore_codes enable row level security;
revoke all on table public.desktop_restore_codes from public, anon, authenticated;
grant all on table public.desktop_restore_codes to service_role;

create index if not exists idx_desktop_restore_codes_lookup
  on public.desktop_restore_codes (lower(email), device_id, created_at desc);


-- ==============================================================================
-- E. Atomic Guest Trial Deduction RPC (`public.deduct_guest_tokens`)
--    Enforces the same no-login guest starter trial (20k per guest_id, 25k/24h per IP)
--    across both Lumina Tabula web and Lumina Desktop.
-- ==============================================================================
create or replace function public.deduct_guest_tokens(
  p_guest_id uuid,
  p_ip_hash text,
  p_tokens integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc'::text, now());
  v_deduct integer := greatest(0, coalesce(p_tokens, 0));
  v_guest_rem integer;
  v_ip_rem integer;
begin
  insert into public.guest_balances (guest_id, tokens_remaining, created_at, updated_at)
  values (p_guest_id, 20000, v_now, v_now)
  on conflict (guest_id) do nothing;

  insert into public.guest_ip_limits (ip_hash, tokens_remaining, window_started_at, updated_at)
  values (p_ip_hash, 25000, v_now, v_now)
  on conflict (ip_hash) do nothing;

  -- Reset 24-hour IP rolling window when expired.
  update public.guest_ip_limits
     set tokens_remaining = 25000,
         window_started_at = v_now,
         updated_at = v_now
   where ip_hash = p_ip_hash
     and window_started_at < v_now - interval '24 hours';

  update public.guest_balances
     set tokens_remaining = greatest(0, tokens_remaining - v_deduct),
         updated_at = v_now
   where guest_id = p_guest_id
  returning tokens_remaining into v_guest_rem;

  update public.guest_ip_limits
     set tokens_remaining = greatest(0, tokens_remaining - v_deduct),
         updated_at = v_now
   where ip_hash = p_ip_hash
  returning tokens_remaining into v_ip_rem;

  return jsonb_build_object(
    'guest_tokens_remaining', coalesce(v_guest_rem, 0),
    'ip_tokens_remaining', coalesce(v_ip_rem, 0),
    'effective_remaining', least(coalesce(v_guest_rem, 0), coalesce(v_ip_rem, 0))
  );
end;
$$;

revoke all on function public.deduct_guest_tokens(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.deduct_guest_tokens(uuid, text, integer) to service_role;


-- ==============================================================================
-- F. Polar.sh Webhook Sync RPC (`public.sync_polar_subscription`)
--    Called by `/api/pro/webhook` (service_role only) on:
--      - `subscription.active` / `subscription.updated` / `order.paid`
--      - `subscription.canceled` / `subscription.revoked`
--    Syncs `profiles`, `subscriptions`, `user_balances`, AND `desktop_devices`
--    in one atomic transaction (enforcing max 3 active devices per subscription).
-- ==============================================================================
create or replace function public.sync_polar_subscription(
  p_polar_subscription_id text,
  p_polar_customer_id text,
  p_polar_product_id text,
  p_email text,
  p_status text,
  p_current_period_start timestamptz default null,
  p_current_period_end timestamptz default null,
  p_cancel_at_period_end boolean default false,
  p_device_id text default null,
  p_monthly_tokens integer default 5000000,
  p_max_devices integer default 3
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc'::text, now());
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_is_active boolean := lower(trim(coalesce(p_status, ''))) in ('active', 'trialing');
  v_sub_status public.subscription_status := case lower(trim(coalesce(p_status, '')))
    when 'active' then 'active'::public.subscription_status
    when 'trialing' then 'trialing'::public.subscription_status
    when 'past_due' then 'past_due'::public.subscription_status
    when 'unpaid' then 'unpaid'::public.subscription_status
    when 'incomplete' then 'incomplete'::public.subscription_status
    else 'canceled'::public.subscription_status
  end;
  v_next_tier public.pricing_tier := case when v_is_active then 'pro'::public.pricing_tier else 'free'::public.pricing_tier end;
  v_device_status text := case
    when v_is_active then 'active'
    when lower(trim(coalesce(p_status, ''))) = 'revoked' then 'revoked'
    else 'canceled'
  end;
  v_tokens integer := greatest(0, coalesce(p_monthly_tokens, 5000000));
  v_profile record;
  v_active_device_count integer := 0;
begin
  -- 1. Link & update existing Supabase profile/subscription if email matches.
  if v_clean_email <> '' then
    select id, role
      into v_profile
      from public.profiles
     where lower(trim(email)) = v_clean_email
     order by created_at desc
     limit 1;
  end if;

  if v_profile.id is not null then
    -- Never downgrade an administrator account.
    if v_profile.role <> 'admin' then
      update public.profiles
         set tier = v_next_tier,
             updated_at = v_now
       where id = v_profile.id;
    end if;

    if exists (select 1 from public.subscriptions where polar_subscription_id = p_polar_subscription_id) then
      update public.subscriptions
         set polar_customer_id = coalesce(p_polar_customer_id, polar_customer_id),
             polar_product_id = coalesce(p_polar_product_id, polar_product_id),
             billing_provider = 'polar',
             tier = v_next_tier,
             status = v_sub_status,
             current_period_start = coalesce(p_current_period_start, current_period_start, v_now),
             current_period_end = coalesce(p_current_period_end, current_period_end),
             cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
             updated_at = v_now
       where polar_subscription_id = p_polar_subscription_id;
    elsif exists (select 1 from public.subscriptions where user_id = v_profile.id) then
      update public.subscriptions
         set polar_customer_id = coalesce(p_polar_customer_id, polar_customer_id),
             polar_subscription_id = p_polar_subscription_id,
             polar_product_id = coalesce(p_polar_product_id, polar_product_id),
             billing_provider = 'polar',
             tier = v_next_tier,
             status = v_sub_status,
             current_period_start = coalesce(p_current_period_start, v_now),
             current_period_end = coalesce(p_current_period_end, v_now + interval '30 days'),
             cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
             updated_at = v_now
       where user_id = v_profile.id;
    else
      insert into public.subscriptions (
        user_id,
        polar_customer_id,
        polar_subscription_id,
        polar_product_id,
        billing_provider,
        tier,
        status,
        current_period_start,
        current_period_end,
        cancel_at_period_end
      )
      values (
        v_profile.id,
        p_polar_customer_id,
        p_polar_subscription_id,
        p_polar_product_id,
        'polar',
        v_next_tier,
        v_sub_status,
        coalesce(p_current_period_start, v_now),
        coalesce(p_current_period_end, v_now + interval '30 days'),
        coalesce(p_cancel_at_period_end, false)
      );
    end if;

    -- Refill Pro token balance on active subscription; cap to 250k on cancel/revoke.
    if v_profile.role <> 'admin' then
      if v_is_active then
        insert into public.user_balances (user_id, tokens_remaining, updated_at)
        values (v_profile.id, v_tokens, v_now)
        on conflict (user_id) do update
          set tokens_remaining = greatest(public.user_balances.tokens_remaining, excluded.tokens_remaining),
              updated_at = v_now;
      else
        update public.user_balances
           set tokens_remaining = least(tokens_remaining, 250000),
               updated_at = v_now
         where user_id = v_profile.id;
      end if;
    end if;
  end if;

  -- 2. Activate/sync the originating desktop device (if `device_id` was passed in Polar checkout metadata).
  if p_device_id is not null and char_length(trim(p_device_id)) >= 8 then
    -- Evict oldest device if over max_devices cap for this subscription.
    if v_is_active and p_polar_subscription_id is not null then
      select count(*)
        into v_active_device_count
        from public.desktop_devices
       where polar_subscription_id = p_polar_subscription_id
         and status = 'active'
         and device_id <> trim(p_device_id);

      if v_active_device_count >= greatest(1, coalesce(p_max_devices, 3)) then
        update public.desktop_devices
           set status = 'revoked',
               tier = 'free',
               updated_at = v_now
         where device_id in (
           select device_id
             from public.desktop_devices
            where polar_subscription_id = p_polar_subscription_id
              and status = 'active'
              and device_id <> trim(p_device_id)
            order by last_seen_at asc
            limit (v_active_device_count - greatest(1, coalesce(p_max_devices, 3)) + 1)
         );
      end if;
    end if;

    insert into public.desktop_devices (
      device_id,
      user_id,
      email,
      polar_customer_id,
      polar_subscription_id,
      tier,
      status,
      tokens_remaining,
      current_period_end,
      last_seen_at,
      updated_at
    )
    values (
      trim(p_device_id),
      v_profile.id,
      nullif(v_clean_email, ''),
      p_polar_customer_id,
      p_polar_subscription_id,
      v_next_tier,
      v_device_status,
      case when v_is_active then v_tokens else 20000 end,
      coalesce(p_current_period_end, v_now + interval '30 days'),
      v_now,
      v_now
    )
    on conflict (device_id) do update
      set user_id = coalesce(excluded.user_id, public.desktop_devices.user_id),
          email = coalesce(excluded.email, public.desktop_devices.email),
          polar_customer_id = coalesce(excluded.polar_customer_id, public.desktop_devices.polar_customer_id),
          polar_subscription_id = coalesce(excluded.polar_subscription_id, public.desktop_devices.polar_subscription_id),
          tier = excluded.tier,
          status = excluded.status,
          tokens_remaining = case
            when v_is_active then greatest(public.desktop_devices.tokens_remaining, excluded.tokens_remaining)
            else least(public.desktop_devices.tokens_remaining, 20000)
          end,
          current_period_end = excluded.current_period_end,
          last_seen_at = v_now,
          updated_at = v_now;
  end if;

  -- 3. Propagate subscription renewals / cancellations to ALL devices on this Polar subscription.
  if p_polar_subscription_id is not null then
    update public.desktop_devices
       set tier = v_next_tier,
           status = case when status = 'revoked' then 'revoked' else v_device_status end,
           tokens_remaining = case
             when v_is_active then greatest(tokens_remaining, v_tokens)
             else least(tokens_remaining, 20000)
           end,
           current_period_end = coalesce(p_current_period_end, current_period_end),
           updated_at = v_now
     where polar_subscription_id = p_polar_subscription_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'tier', v_next_tier,
    'status', v_device_status,
    'user_id', v_profile.id,
    'device_id', nullif(trim(coalesce(p_device_id, '')), '')
  );
end;
$$;

revoke all on function public.sync_polar_subscription(
  text, text, text, text, text, timestamptz, timestamptz, boolean, text, integer, integer
) from public, anon, authenticated;
grant execute on function public.sync_polar_subscription(
  text, text, text, text, text, timestamptz, timestamptz, boolean, text, integer, integer
) to service_role;


-- ==============================================================================
-- G. Desktop Entitlement Resolver & Atomic Device Token Deduction RPCs
--    Used by `/api/pro/status` and `/api/pro/chat` (service_role only):
--      - Admin (`profiles.role = 'admin'`) -> `is_unlimited = true`, never deducted
--      - Linked Signed-in User             -> uses `user_balances` (250k free / 5M pro)
--      - Standalone Polar Device           -> uses `desktop_devices.tokens_remaining`
--      - Unregistered Guest                -> caller uses `deduct_guest_tokens` (20k)
-- ==============================================================================
create or replace function public.get_desktop_ai_entitlement(
  p_device_id text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_device record;
  v_profile record;
  v_balance integer;
  v_effective_user_id uuid := p_user_id;
begin
  if p_device_id is not null and trim(p_device_id) <> '' then
    select *
      into v_device
      from public.desktop_devices
     where device_id = trim(p_device_id);

    if found and v_effective_user_id is null then
      v_effective_user_id := v_device.user_id;
    end if;
  end if;

  if v_effective_user_id is not null then
    select id, email, tier, role, is_suspended
      into v_profile
      from public.profiles
     where id = v_effective_user_id;

    if found then
      if coalesce(v_profile.is_suspended, false) then
        return jsonb_build_object(
          'allowed', false,
          'reason', 'suspended',
          'tier', 'free',
          'is_admin', false,
          'is_unlimited', false,
          'tokens_remaining', 0
        );
      end if;

      if v_profile.role = 'admin' then
        return jsonb_build_object(
          'allowed', true,
          'tier', 'enterprise',
          'is_admin', true,
          'is_unlimited', true,
          'tokens_remaining', 2147483647,
          'email', v_profile.email
        );
      end if;

      select tokens_remaining
        into v_balance
        from public.user_balances
       where user_id = v_profile.id;

      return jsonb_build_object(
        'allowed', coalesce(v_balance, 250000) > 0,
        'tier', coalesce(v_device.tier, v_profile.tier, 'free'),
        'is_admin', false,
        'is_unlimited', false,
        'tokens_remaining', coalesce(v_balance, 250000),
        'email', v_profile.email,
        'status', coalesce(v_device.status, 'active'),
        'current_period_end', v_device.current_period_end
      );
    end if;
  end if;

  if v_device.device_id is not null then
    return jsonb_build_object(
      'allowed', (v_device.status = 'active' and v_device.tokens_remaining > 0),
      'tier', v_device.tier,
      'is_admin', false,
      'is_unlimited', false,
      'tokens_remaining', v_device.tokens_remaining,
      'email', v_device.email,
      'status', v_device.status,
      'current_period_end', v_device.current_period_end
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'tier', 'guest',
    'is_admin', false,
    'is_unlimited', false,
    'tokens_remaining', 20000,
    'status', 'guest'
  );
end;
$$;

revoke all on function public.get_desktop_ai_entitlement(text, uuid) from public, anon, authenticated;
grant execute on function public.get_desktop_ai_entitlement(text, uuid) to service_role;


create or replace function public.deduct_desktop_device_tokens(
  p_device_id text,
  p_tokens integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device record;
  v_remaining integer;
  v_deduct integer := greatest(0, coalesce(p_tokens, 0));
  v_now timestamptz := timezone('utc'::text, now());
begin
  select device_id, user_id, tokens_remaining
    into v_device
    from public.desktop_devices
   where device_id = trim(coalesce(p_device_id, ''));

  if not found then
    return 0;
  end if;

  -- If linked to a Supabase account, delegate to `deduct_user_tokens`
  -- (which automatically grants unlimited tokens to `role = 'admin'`).
  if v_device.user_id is not null then
    update public.desktop_devices
       set last_seen_at = v_now,
           updated_at = v_now
     where device_id = v_device.device_id;
    return public.deduct_user_tokens(v_device.user_id, v_deduct);
  end if;

  update public.desktop_devices
     set tokens_remaining = greatest(0, tokens_remaining - v_deduct),
         last_seen_at = v_now,
         updated_at = v_now
   where device_id = v_device.device_id
  returning tokens_remaining into v_remaining;

  return coalesce(v_remaining, 0);
end;
$$;

revoke all on function public.deduct_desktop_device_tokens(text, integer) from public, anon, authenticated;
grant execute on function public.deduct_desktop_device_tokens(text, integer) to service_role;

notify pgrst, 'reload schema';
