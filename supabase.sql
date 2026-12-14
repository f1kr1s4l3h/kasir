-- =====================================================
-- KASIR SENJA — skema Supabase
-- Jalankan di Supabase Dashboard → SQL Editor → New query
-- Aman dijalankan ulang (idempotent).
-- =====================================================

-- 1. Tabel penyimpanan state kasir (1 baris per akun)
create table if not exists public.kasir_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Row Level Security: tiap akun HANYA bisa melihat datanya sendiri.
--    Tanpa ini, siapa pun yang punya publishable key bisa membaca data semua toko.
alter table public.kasir_state enable row level security;

drop policy if exists "kasir_state_select_own" on public.kasir_state;
create policy "kasir_state_select_own"
  on public.kasir_state for select
  using (auth.uid() = user_id);

drop policy if exists "kasir_state_insert_own" on public.kasir_state;
create policy "kasir_state_insert_own"
  on public.kasir_state for insert
  with check (auth.uid() = user_id);

drop policy if exists "kasir_state_update_own" on public.kasir_state;
create policy "kasir_state_update_own"
  on public.kasir_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "kasir_state_delete_own" on public.kasir_state;
create policy "kasir_state_delete_own"
  on public.kasir_state for delete
  using (auth.uid() = user_id);

-- 3. Realtime: supaya perubahan di satu perangkat langsung muncul di perangkat lain
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'kasir_state'
  ) then
    alter publication supabase_realtime add table public.kasir_state;
  end if;
end $$;

-- 4. REPLICA IDENTITY FULL agar payload realtime berisi data lengkap
alter table public.kasir_state replica identity full;

-- 5. Index waktu update (berguna saat data sudah banyak)
create index if not exists kasir_state_updated_at_idx
  on public.kasir_state (updated_at desc);
