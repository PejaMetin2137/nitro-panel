-- =====================================================================
--  Nitro Panel – baza w Supabase
--  Wklej całość w: Supabase → SQL Editor → New query → Run
-- =====================================================================

-- 1. Tabela z danymi aplikacji: jeden wiersz (jeden dokument JSON) na użytkownika
create table if not exists public.app_state (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb       not null,
  version    bigint      not null default 1,
  updated_at timestamptz not null default now()
);

-- 2. Bezpieczeństwo: każdy widzi i zmienia WYŁĄCZNIE swój wiersz
--    (uprawnienia do tabeli dla zalogowanych + reguły RLS ograniczające do własnego wiersza)
grant usage on schema public to authenticated;
grant select, insert, update on table public.app_state to authenticated;
alter table public.app_state enable row level security;

drop policy if exists "app_state: odczyt swojego" on public.app_state;
drop policy if exists "app_state: dodanie swojego" on public.app_state;
drop policy if exists "app_state: zmiana swojego" on public.app_state;

create policy "app_state: odczyt swojego" on public.app_state
  for select to authenticated using (auth.uid() = user_id);
create policy "app_state: dodanie swojego" on public.app_state
  for insert to authenticated with check (auth.uid() = user_id);
create policy "app_state: zmiana swojego" on public.app_state
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Automatyczne kopie zapasowe: co najmniej co 6 godzin zapisuje się poprzednia wersja danych
--    (trzymamy 60 ostatnich kopii, czyli zwykle kilka tygodni historii)
create table if not exists public.app_state_history (
  id       bigserial primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  data     jsonb not null,
  version  bigint not null,
  saved_at timestamptz not null default now()
);
grant select on table public.app_state_history to authenticated;
alter table public.app_state_history enable row level security;
drop policy if exists "historia: odczyt swojej" on public.app_state_history;
create policy "historia: odczyt swojej" on public.app_state_history
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.app_state_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from app_state_history h
                 where h.user_id = old.user_id and h.saved_at > now() - interval '6 hours') then
    insert into app_state_history (user_id, data, version) values (old.user_id, old.data, old.version);
    delete from app_state_history
     where user_id = old.user_id
       and id not in (select id from app_state_history where user_id = old.user_id order by saved_at desc limit 60);
  end if;
  return new;
end $$;

drop trigger if exists app_state_snapshot on public.app_state;
create trigger app_state_snapshot before update on public.app_state
  for each row execute function public.app_state_snapshot();
