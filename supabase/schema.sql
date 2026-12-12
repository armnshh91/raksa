-- RAKSA: skema awal Supabase (Postgres). Jalankan dalam SQL Editor Supabase.
-- Semua jadual guna Row Level Security. Barang bernilai (wallet, inventory, trade) hanya diubah oleh server (Edge Function / RPC security definer).

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (char_length(username) between 3 and 20),
  birth_year int,                       -- untuk had umur chat (13+)
  created_at timestamptz default now()
);

create table public.pets (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles on delete cascade,
  egg text not null check (egg in ('Leafy','Splash','Ember','Zap','Moonlit')),
  species text not null,                -- id dari creatures.json, contoh 'kumbattle'
  name text not null check (name ~ '^[A-Za-z0-9]( ?[A-Za-z0-9]){1,11}$'), -- nama pet: ditetapkan semasa menetas, tak boleh tukar
  path text,                            -- kod laluan, contoh 'ABA'
  level int not null default 1 check (level between 1 and 40),
  state jsonb not null default '{}',    -- lapar, berat, najis, kaunter, lastSeen dll
  in_pen boolean default false,         -- disimpan dalam Kandang (maks 3 Dewasa)
  server_updated_at timestamptz default now()
);

create table public.dex (
  owner uuid references public.profiles on delete cascade,
  species text not null,
  first_seen timestamptz default now(),
  primary key (owner, species)
);

-- Kostum ---------------------------------------------------------------
create table public.items (
  id text primary key,                  -- contoh 'topi-songkok'
  slot text not null check (slot in ('kepala','muka','leher','badan','latar','kesan')),
  price_coins int, price_gems int,
  tradeable boolean default false
);

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles on delete cascade,
  item text not null references public.items,
  source text not null,                 -- kedai_permata, kedai_syiling, event, trade
  tradeable_after timestamptz,          -- beli + 7 hari
  equipped_on uuid references public.pets on delete set null,
  created_at timestamptz default now()
);

create table public.wallets (
  owner uuid primary key references public.profiles on delete cascade,
  coins int not null default 0 check (coins >= 0),
  gems int not null default 0 check (gems >= 0)
);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references public.profiles,
  receiver uuid not null references public.profiles,
  inventory_id uuid not null references public.inventory,
  tag_price text,                       -- paparan sahaja; bayaran di luar app
  status text not null default 'pending' check (status in ('pending','accepted','rejected','cancelled')),
  sender_ok boolean default false, receiver_ok boolean default false,
  created_at timestamptz default now(), done_at timestamptz
);

create table public.ownership_log (
  id bigserial primary key,
  inventory_id uuid not null references public.inventory,
  from_owner uuid, to_owner uuid not null,
  via text not null, at timestamptz default now()
);

-- Sosial ---------------------------------------------------------------
create table public.friends (
  a uuid references public.profiles on delete cascade,
  b uuid references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz default now(),
  primary key (a, b)
);

create table public.messages (
  id bigserial primary key,
  sender uuid not null references public.profiles on delete cascade,
  receiver uuid references public.profiles on delete cascade,   -- DM
  trade_id uuid references public.trades on delete cascade,     -- chat dalam trade
  body text not null check (char_length(body) <= 300),
  created_at timestamptz default now()
);

create table public.reports (
  id bigserial primary key, reporter uuid references public.profiles, target uuid references public.profiles,
  message_id bigint references public.messages, reason text, created_at timestamptz default now()
);
create table public.blocks (
  blocker uuid references public.profiles on delete cascade,
  blocked uuid references public.profiles on delete cascade,
  primary key (blocker, blocked)
);

-- Battle bilik kod -----------------------------------------------------
create table public.battle_rooms (
  code text primary key,                -- 6 aksara, contoh 'HT7K2Q'
  host uuid not null references public.profiles,
  mode text not null check (mode in ('1v1','2v2')),
  equal_stats boolean default false,
  status text not null default 'open' check (status in ('open','playing','done','expired')),
  expires_at timestamptz not null default now() + interval '15 minutes',
  created_at timestamptz default now()
);

-- RLS ------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.pets enable row level security;
alter table public.dex enable row level security;
alter table public.items enable row level security;
alter table public.inventory enable row level security;
alter table public.wallets enable row level security;
alter table public.trades enable row level security;
alter table public.ownership_log enable row level security;
alter table public.friends enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;
alter table public.battle_rooms enable row level security;

create policy "profil boleh dibaca semua yang login" on public.profiles for select to authenticated using (true);
create policy "ubah profil sendiri" on public.profiles for update to authenticated using (auth.uid() = id);
create policy "cipta profil sendiri" on public.profiles for insert to authenticated with check (auth.uid() = id);

create policy "pet sendiri" on public.pets for all to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
create policy "dex sendiri" on public.dex for all to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
create policy "katalog kostum" on public.items for select to authenticated using (true);

-- Barang bernilai: baca sahaja dari client. Tulis melalui Edge Function (service role).
create policy "baca inventory sendiri" on public.inventory for select to authenticated using (auth.uid() = owner);
create policy "baca wallet sendiri" on public.wallets for select to authenticated using (auth.uid() = owner);
create policy "baca trade sendiri" on public.trades for select to authenticated using (auth.uid() in (sender, receiver));

create policy "kawan sendiri" on public.friends for select to authenticated using (auth.uid() in (a, b));
create policy "minta kawan" on public.friends for insert to authenticated with check (auth.uid() = a);

create policy "baca mesej sendiri" on public.messages for select to authenticated using (auth.uid() in (sender, receiver));
create policy "lapor" on public.reports for insert to authenticated with check (auth.uid() = reporter);
create policy "block sendiri" on public.blocks for all to authenticated using (auth.uid() = blocker) with check (auth.uid() = blocker);

create policy "bilik boleh dilihat" on public.battle_rooms for select to authenticated using (true);
create policy "cipta bilik" on public.battle_rooms for insert to authenticated with check (auth.uid() = host);
-- Hantar mesej juga melalui Edge Function supaya penapis carutan, nombor telefon & link, dan had 20 mesej/minit dikuatkuasa di server.

-- Sync pet ---------------------------------------------------------------
-- server_updated_at sentiasa diisi oleh server (bukan jam peranti), untuk pilih save terkini & semak tipu jam.
create or replace function public.touch_server_updated_at() returns trigger
language plpgsql as $$
begin
  new.server_updated_at := now();
  return new;
end $$;

create trigger pets_touch before insert or update on public.pets
  for each row execute function public.touch_server_updated_at();

-- Padam akaun ------------------------------------------------------------
-- Dipanggil oleh pemain sendiri dari Settings → Delete account (supabase.rpc('delete_account')).
-- Buang dahulu baris yang merujuk profil tanpa "on delete cascade", kemudian padam auth.users
-- (profiles, pets, dex, inventory, wallets, friends, messages, blocks ikut terpadam melalui cascade).
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.trades where sender = uid or receiver = uid;
  delete from public.ownership_log where inventory_id in (select id from public.inventory where owner = uid);
  update public.ownership_log set from_owner = null where from_owner = uid;
  delete from public.reports where target = uid;
  update public.reports set reporter = null where reporter = uid;
  delete from public.battle_rooms where host = uid;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- Satu akaun = satu watak; nama pet unik (tanpa beza huruf besar/kecil) dan tak boleh tukar.
create unique index if not exists pets_one_per_owner on public.pets (owner);
create unique index if not exists pets_name_unique on public.pets (lower(name));
create or replace function public.pets_name_locked() returns trigger language plpgsql as $$
begin
  if new.name is distinct from old.name then raise exception 'name_locked'; end if;
  return new;
end $$;
drop trigger if exists pets_name_locked on public.pets;
create trigger pets_name_locked before update on public.pets for each row execute function public.pets_name_locked();
