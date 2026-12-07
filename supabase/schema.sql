-- ParkFinder schema. Run first in the Supabase SQL editor.
create extension if not exists btree_gist;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'customer' check (role in ('customer','owner','attendant','admin')),
  full_name text, phone text, email text,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);

create table parking_spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  title text not null, description text, address text not null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  parking_type text not null check (parking_type in ('open','covered','basement','ev')),
  vehicle_types text[] not null default '{}',
  price_hour numeric(10,2) not null check (price_hour > 0),
  price_day numeric(10,2) not null check (price_day > 0),
  price_month numeric(10,2) not null check (price_month > 0),
  photos text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  created_at timestamptz not null default now()
);
create index on parking_spaces (status);
create index on parking_spaces (owner_id);

create table parking_slots (
  id uuid primary key default gen_random_uuid(),
  parking_id uuid not null references parking_spaces on delete cascade,
  label text not null, vehicle_type text,
  active boolean not null default true,
  unique (parking_id, label)
);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  plate text not null, vehicle_type text not null, nickname text,
  unique (user_id, plate)
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  customer_id uuid not null references profiles,
  parking_id uuid not null references parking_spaces,
  slot_id uuid not null references parking_slots,
  slot_label text, plate text not null, plan text not null check (plan in ('hourly','daily','monthly')),
  start_at timestamptz not null, end_at timestamptz not null,
  entered_at timestamptz, exited_at timestamptz,
  status text not null default 'confirmed'
    check (status in ('confirmed','active','completed','expired','cancelled')),
  subtotal numeric(10,2) not null, fee numeric(10,2) not null, total numeric(10,2) not null,
  blocked tstzrange not null,
  created_at timestamptz not null default now(),
  check (end_at > start_at),
  constraint no_slot_overlap exclude using gist (slot_id with =, blocked with &&)
    where (status in ('confirmed','active','completed','expired'))
);
create index on bookings (customer_id, start_at desc);
create index on bookings (parking_id, start_at);

-- blocked = booking window + mandatory 1h cooldown (shrinks to exit time + 1h on early exit)
create function set_blocked() returns trigger language plpgsql as $$
begin
  new.blocked := tstzrange(new.start_at, coalesce(new.exited_at, new.end_at) + interval '1 hour');
  return new;
end $$;
create trigger bookings_blocked before insert or update on bookings
  for each row execute function set_blocked();

create table payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings on delete cascade,
  amount numeric(10,2) not null, method text not null default 'demo',
  status text not null default 'demo_paid' check (status in ('demo_paid','refunded')),
  created_at timestamptz not null default now()
);

create table reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references bookings on delete cascade,
  parking_id uuid not null references parking_spaces on delete cascade,
  user_id uuid not null references profiles,
  rating int not null check (rating between 1 and 5),
  comment text, photo_url text,
  hidden boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on reviews (parking_id);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  kind text not null, message text not null,
  read boolean not null default false, created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc);

create table owner_attendants (
  id uuid primary key default gen_random_uuid(),
  parking_id uuid not null references parking_spaces on delete cascade,
  attendant_id uuid not null references profiles on delete cascade,
  unique (parking_id, attendant_id)
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  parking_id uuid not null references parking_spaces on delete cascade,
  user_id uuid not null references profiles,
  reason text not null, status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now()
);

-- New auth user -> profile. Role is ALWAYS customer; nobody can self-assign admin.
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, phone, email, full_name)
  values (new.id, new.phone, new.email, new.raw_user_meta_data->>'full_name')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
