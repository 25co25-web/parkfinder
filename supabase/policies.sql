-- ParkFinder RLS + secure booking functions. Run after schema.sql.
create function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and status = 'active') $$;
create function manages(p uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from parking_spaces where id = p and owner_id = auth.uid())
       or exists (select 1 from owner_attendants where parking_id = p and attendant_id = auth.uid()) $$;

alter table profiles enable row level security;          alter table parking_spaces enable row level security;
alter table parking_slots enable row level security;     alter table vehicles enable row level security;
alter table bookings enable row level security;          alter table payments enable row level security;
alter table reviews enable row level security;           alter table notifications enable row level security;
alter table owner_attendants enable row level security;  alter table reports enable row level security;

create policy p_sel on profiles for select using (id = auth.uid() or is_admin());
create policy p_upd on profiles for update using (id = auth.uid() or is_admin());
revoke update on profiles from authenticated;
grant update (full_name, phone) on profiles to authenticated;

create policy ps_sel on parking_spaces for select using (status = 'approved' or owner_id = auth.uid() or is_admin() or manages(id));
create policy ps_ins on parking_spaces for insert with check (owner_id = auth.uid() and status = 'pending'
  and exists (select 1 from profiles where id = auth.uid() and role = 'owner'));
create policy ps_upd on parking_spaces for update using (owner_id = auth.uid() or is_admin());
create policy ps_del on parking_spaces for delete using (owner_id = auth.uid() or is_admin());
revoke update on parking_spaces from authenticated;
grant update (title, description, address, lat, lng, parking_type, vehicle_types,
              price_hour, price_day, price_month, photos) on parking_spaces to authenticated;
create function admin_set_listing_status(p uuid, s text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if s not in ('approved','rejected','removed','pending') then raise exception 'Bad status'; end if;
  update parking_spaces set status = s where id = p;
end $$;

-- Slots are NOT readable by customers (privacy). Customers use available_slots().
create policy sl_sel on parking_slots for select using (manages(parking_id) or is_admin());
create policy sl_all on parking_slots for all
  using (exists (select 1 from parking_spaces where id = parking_id and owner_id = auth.uid()))
  with check (exists (select 1 from parking_spaces where id = parking_id and owner_id = auth.uid()));

create policy v_all on vehicles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Bookings: read-only via RLS. All writes go through the functions below.
create policy b_sel on bookings for select using (customer_id = auth.uid() or manages(parking_id) or is_admin());
create policy pay_sel on payments for select using (
  exists (select 1 from bookings b where b.id = booking_id and b.customer_id = auth.uid()) or is_admin());

create policy r_sel on reviews for select using (not hidden or user_id = auth.uid() or is_admin());
create policy r_ins on reviews for insert with check (user_id = auth.uid() and exists (
  select 1 from bookings b where b.id = booking_id and b.customer_id = auth.uid()
  and b.status = 'completed' and b.parking_id = reviews.parking_id));
create policy r_upd on reviews for update using (user_id = auth.uid());
revoke update on reviews from authenticated;
grant update (rating, comment, photo_url) on reviews to authenticated;
create function admin_hide_review(r uuid, h boolean) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'Admin only'; end if; update reviews set hidden = h where id = r; end $$;

create policy n_sel on notifications for select using (user_id = auth.uid());
create policy n_upd on notifications for update using (user_id = auth.uid());
create policy oa_sel on owner_attendants for select using (attendant_id = auth.uid() or is_admin()
  or exists (select 1 from parking_spaces where id = parking_id and owner_id = auth.uid()));
create policy oa_all on owner_attendants for all
  using (exists (select 1 from parking_spaces where id = parking_id and owner_id = auth.uid()) or is_admin());
create policy rp_ins on reports for insert with check (user_id = auth.uid());
create policy rp_sel on reports for select using (user_id = auth.uid() or is_admin());
create policy rp_upd on reports for update using (is_admin());

create function register_owner(p_name text) returns void language plpgsql security definer set search_path = public as $$
begin
  update profiles set role = 'owner', full_name = coalesce(p_name, full_name)
  where id = auth.uid() and role = 'customer';
  if not found then raise exception 'Account cannot be registered as owner'; end if;
end $$;

create function sweep_expired() returns void language sql security definer set search_path = public as
$$ update bookings set status = 'expired' where status = 'confirmed' and end_at <= now() $$;

-- Customer-safe availability: free slots only (cooldown included). No private booking data.
create function available_slots(p_parking uuid, p_start timestamptz, p_end timestamptz)
returns table (slot_id uuid, label text, vehicle_type text) language sql stable security definer set search_path = public as $$
  select s.id, s.label, s.vehicle_type from parking_slots s
  join parking_spaces p on p.id = s.parking_id and p.status = 'approved'
  where s.parking_id = p_parking and s.active
    and not exists (select 1 from bookings b where b.slot_id = s.id
      and b.status in ('confirmed','active','completed','expired')
      and b.blocked && tstzrange(p_start, p_end + interval '1 hour'))
  order by s.label $$;

-- Live layout for owner/attendant/admin: available | reserved | occupied | cooldown.
create function slot_live(p_parking uuid)
returns table (slot_id uuid, label text, state text, free_from timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  if not (manages(p_parking) or is_admin()) then raise exception 'Not authorised'; end if;
  return query
  select s.id, s.label,
    case when b.id is null then 'available'
         when b.status = 'active' then 'occupied'
         when now() >= coalesce(b.exited_at, b.end_at) then 'cooldown'
         when b.start_at <= now() + interval '1 hour' then 'reserved'
         else 'available' end,
    upper(b.blocked)
  from parking_slots s
  left join lateral (select * from bookings x where x.slot_id = s.id
      and x.status in ('confirmed','active','completed','expired')
      and upper(x.blocked) > now() and x.start_at <= now() + interval '1 hour'
      order by x.start_at limit 1) b on true
  where s.parking_id = p_parking;
end $$;

-- AUTOMATIC booking. The exclusion constraint is the final concurrency guard.
create function create_booking(p_slot uuid, p_start timestamptz, p_end timestamptz, p_plan text, p_plate text)
returns bookings language plpgsql security definer set search_path = public as $$
declare sp parking_spaces; sl parking_slots; sub numeric; fee numeric; b bookings;
        secs numeric := extract(epoch from (p_end - p_start));
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  if exists (select 1 from profiles where id = auth.uid() and status <> 'active') then raise exception 'Account suspended'; end if;
  select * into sl from parking_slots where id = p_slot and active;
  if not found then raise exception 'Slot not available'; end if;
  select * into sp from parking_spaces where id = sl.parking_id and status = 'approved';
  if not found then raise exception 'Parking not available'; end if;
  if p_start < now() - interval '5 minutes' or p_end <= p_start then raise exception 'Invalid time range'; end if;
  perform sweep_expired();
  sub := case p_plan when 'hourly'  then ceil(secs/3600)  * sp.price_hour
                     when 'daily'   then ceil(secs/86400) * sp.price_day
                     when 'monthly' then ceil(secs/2592000) * sp.price_month
                     else null end;
  if sub is null then raise exception 'Invalid plan'; end if;
  fee := round(sub * 0.05, 2);
  begin
    insert into bookings (code, customer_id, parking_id, slot_id, slot_label, plate, plan, start_at, end_at, subtotal, fee, total, blocked)
    values ('PKF-' || lpad((floor(random()*900000)+100000)::int::text, 6, '0'), auth.uid(), sp.id, p_slot, sl.label,
            upper(p_plate), p_plan, p_start, p_end, sub, fee, sub + fee, tstzrange(p_start, p_end))
    returning * into b;
  exception when exclusion_violation then raise exception 'Slot is no longer available for that time';
            when unique_violation then raise exception 'Please try again';
  end;
  insert into payments (booking_id, amount) values (b.id, b.total);
  insert into notifications (user_id, kind, message)
    values (auth.uid(), 'confirmed', 'Booking ' || b.code || ' confirmed for ' || sp.title);
  return b;
end $$;

-- Extension: allowed only if no later reservation (plus cooldown) conflicts.
create function extend_booking(p_booking uuid, p_extra interval) returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings; sp parking_spaces; x numeric;
begin
  if p_extra <= interval '0' or p_extra > interval '24 hours' then raise exception 'Invalid extension'; end if;
  select * into b from bookings where id = p_booking and customer_id = auth.uid() and status in ('confirmed','active') for update;
  if not found or b.end_at <= now() then raise exception 'Booking cannot be extended'; end if;
  begin
    if b.plan = 'monthly' then raise exception 'Monthly bookings cannot be extended'; end if;
    select * into sp from parking_spaces where id = b.parking_id;
    x := case b.plan when 'hourly' then ceil(extract(epoch from p_extra)/3600) * sp.price_hour else ceil(extract(epoch from p_extra)/86400) * sp.price_day end;
    update bookings set end_at = end_at + p_extra, subtotal = subtotal + x, fee = fee + round(x*0.05,2), total = total + x + round(x*0.05,2) where id = p_booking returning * into b;
    insert into payments (booking_id, amount) values (b.id, x + round(x*0.05,2));
  exception when exclusion_violation then raise exception 'Another reservation conflicts; extension not possible';
  end;
  insert into notifications (user_id, kind, message) values (auth.uid(), 'extended', 'Booking ' || b.code || ' extended');
  return b;
end $$;

create function cancel_booking(p_booking uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'cancelled' where id = p_booking and customer_id = auth.uid()
    and status = 'confirmed' and start_at > now();
  if not found then raise exception 'Booking cannot be cancelled'; end if;
end $$;

create function attendant_enter(p_code text) returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  perform sweep_expired();
  select * into b from bookings where code = upper(trim(p_code)) for update;
  if not found or not manages(b.parking_id) then raise exception 'No booking found at your parking'; end if;
  if b.status = 'active' then raise exception 'Already entered at %', b.entered_at; end if;
  if b.status <> 'confirmed' then raise exception 'Booking is %', b.status; end if;
  if now() < b.start_at - interval '15 minutes' then raise exception 'Too early for entry'; end if;
  update bookings set status = 'active', entered_at = now() where id = b.id returning * into b;
  return b;
end $$;

create function attendant_exit(p_code text) returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where code = upper(trim(p_code)) for update;
  if not found or not manages(b.parking_id) then raise exception 'No booking found at your parking'; end if;
  if b.status <> 'active' then raise exception 'No active session for this booking'; end if;
  update bookings set status = 'completed', exited_at = now() where id = b.id returning * into b;
  insert into notifications (user_id, kind, message) values (b.customer_id, 'completed', 'Session ended for ' || b.code);
  return b;
end $$;

grant execute on function available_slots(uuid, timestamptz, timestamptz) to anon, authenticated;
grant execute on function slot_live(uuid), create_booking(uuid, timestamptz, timestamptz, text, text),
  extend_booking(uuid, interval), cancel_booking(uuid), attendant_enter(text), attendant_exit(text),
  register_owner(text), admin_set_listing_status(uuid, text), admin_hide_review(uuid, boolean) to authenticated;
revoke execute on function sweep_expired() from public, anon, authenticated;

-- ===== Extra functions and storage =====
create function assign_attendant(p_parking uuid, p_email text) returns void language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  if not (is_admin() or exists (select 1 from parking_spaces where id = p_parking and owner_id = auth.uid())) then raise exception 'Not authorised'; end if;
  select * into a from profiles where lower(email) = lower(trim(p_email)) and role = 'attendant';
  if not found then raise exception 'No attendant account with that email. Ask an admin to create one.'; end if;
  insert into owner_attendants (parking_id, attendant_id) values (p_parking, a.id) on conflict do nothing;
end $$;

create function my_attendants(p_parking uuid) returns table (link_id uuid, attendant_id uuid, email text, full_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or exists (select 1 from parking_spaces where id = p_parking and owner_id = auth.uid())) then raise exception 'Not authorised'; end if;
  return query select oa.id, oa.attendant_id, p.email, p.full_name from owner_attendants oa join profiles p on p.id = oa.attendant_id where oa.parking_id = p_parking;
end $$;

create function owner_remove_listing(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from parking_spaces where id = p and owner_id = auth.uid()) then raise exception 'Not authorised'; end if;
  if exists (select 1 from bookings where parking_id = p and status in ('confirmed','active') and end_at > now()) then raise exception 'Active or upcoming bookings exist; cannot remove yet'; end if;
  update parking_spaces set status = 'removed' where id = p;
end $$;

create function admin_set_user(p_user uuid, p_status text, p_role text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if exists (select 1 from profiles where id = p_user and role = 'admin') then raise exception 'Admin accounts cannot be changed here'; end if;
  if p_role is not null and p_role not in ('customer','owner','attendant') then raise exception 'Bad role'; end if;
  if p_status is not null and p_status not in ('active','suspended') then raise exception 'Bad status'; end if;
  update profiles set role = coalesce(p_role, role), status = coalesce(p_status, status) where id = p_user;
end $$;

grant execute on function assign_attendant(uuid, text), my_attendants(uuid), owner_remove_listing(uuid), admin_set_user(uuid, text, text) to authenticated;

insert into storage.buckets (id, name, public) values ('parking-photos', 'parking-photos', true) on conflict (id) do nothing;
create policy photo_read on storage.objects for select using (bucket_id = 'parking-photos');
create policy photo_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'parking-photos' and (storage.foldername(name))[1] = auth.uid()::text);
