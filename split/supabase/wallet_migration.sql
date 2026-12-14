-- ─────────────────────────────────────────────────────────────────────────────
-- SplitApp — Trip Wallet & UPI Destination Migration
-- Paste and run this in the Supabase SQL Editor to enable the Wallet feature.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Wallets table (supports both Personal General Wallet and Trip/Group Wallets)
create table if not exists public.wallets (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.users(id) on delete cascade not null,
  group_id uuid references public.groups(id) on delete cascade,
  name text not null default 'Trip Wallet',
  balance numeric(12, 2) not null default 0 check (balance >= 0),
  budget_limit numeric(12, 2) check (budget_limit is null or budget_limit >= 0),
  currency text not null default 'INR',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- One general wallet (group_id is null) and at most one wallet per group per user
create unique index if not exists idx_wallets_user_group_unique
  on public.wallets (user_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- 2. Wallet Transactions Ledger
create table if not exists public.wallet_transactions (
  id uuid default uuid_generate_v4() primary key,
  wallet_id uuid references public.wallets(id) on delete cascade not null,
  user_id uuid references public.users(id) on delete cascade not null,
  type text not null check (type in ('top_up', 'expense_payment', 'settlement_credit', 'settlement_debit', 'adjustment')),
  amount numeric(12, 2) not null check (amount > 0),
  balance_after numeric(12, 2) not null check (balance_after >= 0),
  description text,
  expense_id uuid references public.expenses(id) on delete set null,
  settlement_id uuid references public.settlements(id) on delete set null,
  group_id uuid references public.groups(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_wallets_user_id on public.wallets(user_id);
create index if not exists idx_wallets_group_id on public.wallets(group_id);
create index if not exists idx_wallet_transactions_wallet_id on public.wallet_transactions(wallet_id);
create index if not exists idx_wallet_transactions_user_id on public.wallet_transactions(user_id);

-- 3. Extend expenses & settlements
alter table public.expenses
  add column if not exists payment_source text not null default 'other' check (payment_source in ('wallet', 'upi', 'cash', 'card', 'other')),
  add column if not exists wallet_id uuid references public.wallets(id) on delete set null;

alter table public.settlements
  add column if not exists receive_to text not null default 'upi' check (receive_to in ('upi', 'wallet')),
  add column if not exists receiver_wallet_id uuid references public.wallets(id) on delete set null;

-- 4. RLS Policies for Wallets & Wallet Transactions
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;

drop policy if exists "Users can view their own wallets" on public.wallets;
create policy "Users can view their own wallets"
  on public.wallets for select
  using (user_id = auth.uid());

drop policy if exists "Users can create their own wallets" on public.wallets;
create policy "Users can create their own wallets"
  on public.wallets for insert
  with check (user_id = auth.uid());

drop policy if exists "Users can update their own wallets" on public.wallets;
create policy "Users can update their own wallets"
  on public.wallets for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete their own wallets" on public.wallets;
create policy "Users can delete their own wallets"
  on public.wallets for delete
  using (user_id = auth.uid());

drop policy if exists "Users can view their own wallet transactions" on public.wallet_transactions;
create policy "Users can view their own wallet transactions"
  on public.wallet_transactions for select
  using (user_id = auth.uid());

drop policy if exists "Users can insert their own wallet transactions" on public.wallet_transactions;
create policy "Users can insert their own wallet transactions"
  on public.wallet_transactions for insert
  with check (user_id = auth.uid());

-- 5. Atomic RPC: Top up a wallet (add trip budget / funds)
create or replace function public.wallet_top_up(
  p_wallet_id uuid,
  p_amount numeric,
  p_description text default 'Added funds to wallet',
  p_budget_limit numeric default null
)
returns public.wallets
language plpgsql
security definer
as $$
declare
  v_wallet public.wallets;
  v_new_balance numeric(12, 2);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Top-up amount must be greater than 0';
  end if;

  select * into v_wallet
  from public.wallets
  where id = p_wallet_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet not found or access denied';
  end if;

  v_new_balance := round((v_wallet.balance + p_amount)::numeric, 2);

  update public.wallets
  set
    balance = v_new_balance,
    budget_limit = coalesce(p_budget_limit, budget_limit),
    updated_at = timezone('utc'::text, now())
  where id = p_wallet_id
  returning * into v_wallet;

  insert into public.wallet_transactions (
    wallet_id, user_id, type, amount, balance_after, description, group_id
  ) values (
    p_wallet_id, auth.uid(), 'top_up', round(p_amount::numeric, 2), v_new_balance,
    coalesce(nullif(trim(p_description), ''), 'Added funds to wallet'),
    v_wallet.group_id
  );

  return v_wallet;
end;
$$;

-- 6. Atomic RPC: Pay an expense from a wallet
create or replace function public.wallet_spend_for_expense(
  p_wallet_id uuid,
  p_expense_id uuid,
  p_group_id uuid,
  p_amount numeric,
  p_description text default 'Expense paid from wallet'
)
returns public.wallets
language plpgsql
security definer
as $$
declare
  v_wallet public.wallets;
  v_new_balance numeric(12, 2);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than 0';
  end if;

  select * into v_wallet
  from public.wallets
  where id = p_wallet_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet not found or access denied';
  end if;

  if v_wallet.balance < p_amount then
    raise exception 'Insufficient wallet balance (available: %, required: %)', v_wallet.balance, p_amount;
  end if;

  v_new_balance := round((v_wallet.balance - p_amount)::numeric, 2);

  update public.wallets
  set
    balance = v_new_balance,
    updated_at = timezone('utc'::text, now())
  where id = p_wallet_id
  returning * into v_wallet;

  insert into public.wallet_transactions (
    wallet_id, user_id, type, amount, balance_after, description, expense_id, group_id
  ) values (
    p_wallet_id, auth.uid(), 'expense_payment', round(p_amount::numeric, 2), v_new_balance,
    coalesce(nullif(trim(p_description), ''), 'Expense paid from wallet'),
    p_expense_id, p_group_id
  );

  return v_wallet;
end;
$$;

-- 7. Atomic RPC: Confirm settlement receipt to either Wallet or UPI
create or replace function public.confirm_settlement_with_destination(
  p_settlement_id uuid,
  p_receive_to text default 'upi',
  p_wallet_id uuid default null
)
returns public.settlements
language plpgsql
security definer
as $$
declare
  v_settlement public.settlements;
  v_wallet public.wallets;
  v_new_balance numeric(12, 2);
  v_target_wallet_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_receive_to not in ('upi', 'wallet') then
    raise exception 'Invalid receive destination: %', p_receive_to;
  end if;

  select * into v_settlement
  from public.settlements
  where id = p_settlement_id
  for update;

  if not found then
    raise exception 'Settlement not found';
  end if;

  if v_settlement.paid_to <> auth.uid() then
    raise exception 'Only the receiver can confirm this settlement';
  end if;

  if v_settlement.status = 'SETTLED' then
    raise exception 'Settlement is already settled';
  end if;

  if p_receive_to = 'wallet' then
    if p_wallet_id is not null then
      select * into v_wallet
      from public.wallets
      where id = p_wallet_id and user_id = auth.uid()
      for update;
      if not found then
        raise exception 'Selected wallet not found';
      end if;
      v_target_wallet_id := v_wallet.id;
    else
      -- Auto-find or create a trip wallet for this group
      select * into v_wallet
      from public.wallets
      where user_id = auth.uid() and group_id = v_settlement.group_id
      for update;

      if not found then
        insert into public.wallets (user_id, group_id, name, balance, currency)
        values (auth.uid(), v_settlement.group_id, 'Trip Wallet', 0, 'INR')
        returning * into v_wallet;
      end if;
      v_target_wallet_id := v_wallet.id;
    end if;

    v_new_balance := round((v_wallet.balance + v_settlement.amount)::numeric, 2);

    update public.wallets
    set
      balance = v_new_balance,
      updated_at = timezone('utc'::text, now())
    where id = v_target_wallet_id;

    insert into public.wallet_transactions (
      wallet_id, user_id, type, amount, balance_after, description, settlement_id, group_id
    ) values (
      v_target_wallet_id,
      auth.uid(),
      'settlement_credit',
      v_settlement.amount,
      v_new_balance,
      coalesce('Settlement received: ' || v_settlement.note, 'Settlement credited to wallet'),
      v_settlement.id,
      v_settlement.group_id
    );
  end if;

  update public.settlements
  set
    status = 'SETTLED',
    confirmed_at = timezone('utc'::text, now()),
    receive_to = p_receive_to,
    receiver_wallet_id = v_target_wallet_id,
    updated_at = timezone('utc'::text, now())
  where id = p_settlement_id
  returning * into v_settlement;

  return v_settlement;
end;
$$;

grant execute on function public.wallet_top_up(uuid, numeric, text, numeric) to authenticated;
grant execute on function public.wallet_spend_for_expense(uuid, uuid, uuid, numeric, text) to authenticated;
grant execute on function public.confirm_settlement_with_destination(uuid, text, uuid) to authenticated;
