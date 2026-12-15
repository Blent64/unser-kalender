-- Kalender-App: Datenbank einrichten
-- Komplett in Supabase > SQL Editor einfügen und "Run" drücken.
-- Kann gefahrlos mehrmals ausgeführt werden.

-- ===== Tabellen =====
create table if not exists public.haushalte (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(md5(random()::text), 1, 6)),
  erstellt_am timestamptz not null default now()
);

create table if not exists public.mitglieder (
  haushalt_id uuid not null references public.haushalte(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null default '',
  primary key (haushalt_id, user_id)
);

create table if not exists public.kalender (
  id uuid primary key default gen_random_uuid(),
  haushalt_id uuid not null references public.haushalte(id) on delete cascade,
  besitzer uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  farbe text not null default '#007aff',
  privat boolean not null default false,
  erstellt_am timestamptz not null default now()
);

create table if not exists public.termine (
  id uuid primary key default gen_random_uuid(),
  kalender_id uuid not null references public.kalender(id) on delete cascade,
  titel text not null default '',
  ort text not null default '',
  ganztaegig boolean not null default false,
  start text not null,          -- Ortszeit, z. B. 2026-12-24T18:00 oder 2026-12-24
  ende text not null,
  wiederholung text not null default 'keine',
  wdh_ende text not null default '',
  notiz text not null default '',
  geaendert_am timestamptz not null default now(),
  geaendert_von uuid default auth.uid()
);

create index if not exists termine_kalender_idx on public.termine(kalender_id);
create index if not exists kalender_haushalt_idx on public.kalender(haushalt_id);

-- ===== Hilfsfunktion: Haushalte des angemeldeten Nutzers =====
create or replace function public.meine_haushalte()
returns setof uuid language sql stable security definer set search_path = public as $$
  select haushalt_id from public.mitglieder where user_id = auth.uid()
$$;

-- ===== Haushalt anlegen / beitreten =====
create or replace function public.haushalt_erstellen(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if exists (select 1 from mitglieder where user_id = auth.uid()) then
    raise exception 'Du bist schon in einem gemeinsamen Kalender.';
  end if;
  insert into haushalte default values returning id into h;
  insert into mitglieder (haushalt_id, user_id, name) values (h, auth.uid(), coalesce(p_name, ''));
  insert into kalender (haushalt_id, besitzer, name, farbe, privat) values
    (h, auth.uid(), 'Gemeinsam', '#007aff', false),
    (h, auth.uid(), 'Privat', '#ff3b30', true);
  return h;
end $$;

create or replace function public.haushalt_beitreten(p_code text, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if exists (select 1 from mitglieder where user_id = auth.uid()) then
    raise exception 'Du bist schon in einem gemeinsamen Kalender.';
  end if;
  select id into h from haushalte where code = upper(trim(p_code));
  if h is null then raise exception 'Diesen Code gibt es nicht.'; end if;
  if (select count(*) from mitglieder where haushalt_id = h) >= 6 then
    raise exception 'Dieser Kalender ist schon voll.';
  end if;
  insert into mitglieder (haushalt_id, user_id, name) values (h, auth.uid(), coalesce(p_name, ''));
  insert into kalender (haushalt_id, besitzer, name, farbe, privat) values
    (h, auth.uid(), 'Privat', '#ff3b30', true);
  return h;
end $$;

revoke all on function public.haushalt_erstellen(text) from public, anon;
revoke all on function public.haushalt_beitreten(text, text) from public, anon;
grant execute on function public.haushalt_erstellen(text) to authenticated;
grant execute on function public.haushalt_beitreten(text, text) to authenticated;
grant execute on function public.meine_haushalte() to authenticated;

-- ===== Zugriff für angemeldete Nutzer (die Regeln unten schränken ihn ein) =====
grant usage on schema public to authenticated;
grant select on public.haushalte, public.mitglieder to authenticated;
grant select, insert, update, delete on public.kalender, public.termine to authenticated;

-- ===== Datenschutz-Regeln (Row Level Security) =====
alter table public.haushalte enable row level security;
alter table public.mitglieder enable row level security;
alter table public.kalender enable row level security;
alter table public.termine enable row level security;

drop policy if exists "haushalt lesen" on public.haushalte;
create policy "haushalt lesen" on public.haushalte for select to authenticated
  using (id in (select public.meine_haushalte()));

drop policy if exists "mitglieder lesen" on public.mitglieder;
create policy "mitglieder lesen" on public.mitglieder for select to authenticated
  using (haushalt_id in (select public.meine_haushalte()));
drop policy if exists "eigenen namen aendern" on public.mitglieder;
create policy "eigenen namen aendern" on public.mitglieder for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Kalender: gemeinsame sieht jeder im Haushalt, private nur der Besitzer
drop policy if exists "kalender lesen" on public.kalender;
create policy "kalender lesen" on public.kalender for select to authenticated
  using (haushalt_id in (select public.meine_haushalte()) and (not privat or besitzer = auth.uid()));
drop policy if exists "kalender anlegen" on public.kalender;
create policy "kalender anlegen" on public.kalender for insert to authenticated
  with check (haushalt_id in (select public.meine_haushalte()) and besitzer = auth.uid());
drop policy if exists "kalender aendern" on public.kalender;
create policy "kalender aendern" on public.kalender for update to authenticated
  using (haushalt_id in (select public.meine_haushalte()) and (not privat or besitzer = auth.uid()))
  with check (haushalt_id in (select public.meine_haushalte()) and (not privat or besitzer = auth.uid()));
drop policy if exists "kalender loeschen" on public.kalender;
create policy "kalender loeschen" on public.kalender for delete to authenticated
  using (haushalt_id in (select public.meine_haushalte()) and (not privat or besitzer = auth.uid()));

-- Besitzer und Haushalt eines Kalenders dürfen nachträglich nicht geändert werden
revoke update on public.kalender from authenticated, anon;
grant update (name, farbe, privat) on public.kalender to authenticated;
revoke update on public.mitglieder from authenticated, anon;
grant update (name) on public.mitglieder to authenticated;
revoke all on public.haushalte from anon;
revoke insert, update, delete on public.haushalte from authenticated;

-- Termine: erlaubt, wenn man den Kalender sehen darf
drop policy if exists "termine alles" on public.termine;
create policy "termine alles" on public.termine for all to authenticated
  using (exists (select 1 from public.kalender k where k.id = kalender_id))
  with check (exists (select 1 from public.kalender k where k.id = kalender_id));

-- ===== Echtzeit: Änderungen sofort an das andere Handy melden =====
do $$ begin
  begin alter publication supabase_realtime add table public.termine; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.kalender; exception when duplicate_object then null; end;
end $$;
