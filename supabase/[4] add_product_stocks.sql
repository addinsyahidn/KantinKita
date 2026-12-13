-- ============================================================================
-- [4] Tambah Tabel Stok Live (product_stocks) & Trigger Sinkronisasi
-- Jalankan KEEMPAT setelah [3] seed_dummy_logs.sql di Supabase SQL Editor
-- ============================================================================

create table if not exists public.product_stocks (
  product_id text primary key references public.products(id) on delete cascade,
  product_name text not null,
  current_stock integer not null default 0,
  last_log_date text,
  updated_at timestamptz not null default now()
);

create or replace function public.refresh_product_stock(p_id text)
returns void
language plpgsql
security definer
as $$
declare
  v_name text;
  v_initial integer;
  v_last_date text;
  v_last_remaining integer;
  v_later_incoming integer;
begin
  select name, initial_stock
    into v_name, v_initial
  from public.products
  where id = p_id;

  if not found then
    delete from public.product_stocks where product_id = p_id;
    return;
  end if;

  select
    dl.date,
    coalesce(nullif(elem->>'remaining_stock', '')::numeric::integer, 0)
  into v_last_date, v_last_remaining
  from public.daily_logs dl,
       lateral jsonb_array_elements(dl.end_of_day_stock) as elem
  where elem->>'product_id' = p_id
    and coalesce((elem->>'is_filled')::boolean, false) = true
  order by dl.date desc
  limit 1;

  if v_last_date is not null then
    select coalesce(sum(coalesce(nullif(inc->>'qty', '')::numeric::integer, 0)), 0)
      into v_later_incoming
    from public.daily_logs dl,
         lateral jsonb_array_elements(dl.incoming) as inc
    where dl.date > v_last_date
      and inc->>'product_id' = p_id;

    insert into public.product_stocks (product_id, product_name, current_stock, last_log_date, updated_at)
    values (p_id, v_name, v_last_remaining + v_later_incoming, v_last_date, now())
    on conflict (product_id) do update set
      product_name  = excluded.product_name,
      current_stock = excluded.current_stock,
      last_log_date = excluded.last_log_date,
      updated_at    = now();
  else
    select coalesce(sum(coalesce(nullif(inc->>'qty', '')::numeric::integer, 0)), 0)
      into v_later_incoming
    from public.daily_logs dl,
         lateral jsonb_array_elements(dl.incoming) as inc
    where inc->>'product_id' = p_id;

    insert into public.product_stocks (product_id, product_name, current_stock, last_log_date, updated_at)
    values (p_id, v_name, v_initial + v_later_incoming, null, now())
    on conflict (product_id) do update set
      product_name  = excluded.product_name,
      current_stock = excluded.current_stock,
      last_log_date = null,
      updated_at    = now();
  end if;
end;
$$;

create or replace function public.trg_products_sync_stock()
returns trigger
language plpgsql
security definer
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.product_stocks where product_id = old.id;
    return old;
  end if;
  perform public.refresh_product_stock(new.id);
  return new;
end;
$$;

drop trigger if exists trg_products_sync_stock on public.products;
create trigger trg_products_sync_stock
  after insert or update or delete on public.products
  for each row execute function public.trg_products_sync_stock();

create or replace function public.trg_daily_logs_sync_stock()
returns trigger
language plpgsql
security definer
as $$
declare
  r record;
begin
  for r in select id from public.products loop
    perform public.refresh_product_stock(r.id);
  end loop;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_daily_logs_sync_stock on public.daily_logs;
create trigger trg_daily_logs_sync_stock
  after insert or update or delete on public.daily_logs
  for each row execute function public.trg_daily_logs_sync_stock();

alter table public.product_stocks enable row level security;

drop policy if exists "Allow single-user access product_stocks" on public.product_stocks;
create policy "Allow single-user access product_stocks"
  on public.product_stocks for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
declare
  r record;
begin
  for r in select id from public.products loop
    perform public.refresh_product_stock(r.id);
  end loop;
end;
$$;
