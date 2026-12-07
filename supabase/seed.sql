-- Demo parking listings only (no fake bookings or reviews). Run after policies.sql.
-- First register an owner at pages/owner-register.html with the email below (or edit it).
-- Coordinates are approximate area centres; use exact addresses for real listings.
do $$
declare o uuid; pid uuid; r record;
begin
  select id into o from profiles where email = 'owner@example.com' and role = 'owner';
  if o is null then raise exception 'Register an owner with email owner@example.com first (or edit this script)'; end if;
  for r in select * from (values
    ('Covered bay near Indiranagar Metro','100 Feet Rd, Indiranagar, Bengaluru',12.9784,77.6408,'covered',array['Hatchback','Sedan','SUV'],40,300,5500),
    ('Gated visitor slot, Koramangala','5th Block, Koramangala, Bengaluru',12.9352,77.6245,'open',array['Hatchback','Sedan','Bike'],30,220,4000),
    ('EV charging bay, HSR Layout','Sector 2, HSR Layout, Bengaluru',12.9116,77.6389,'ev',array['Hatchback','Sedan','SUV'],60,450,8000),
    ('Basement parking, Whitefield','ITPL Main Rd, Whitefield, Bengaluru',12.9698,77.7500,'basement',array['Sedan','SUV','Hatchback'],35,260,4800),
    ('Driveway slot, Jayanagar','4th Block, Jayanagar, Bengaluru',12.9250,77.5938,'open',array['Hatchback','Sedan','Bike'],25,180,3200)
  ) as t(title,address,lat,lng,ptype,veh,h,d,m) loop
    insert into parking_spaces (owner_id,title,address,lat,lng,parking_type,vehicle_types,price_hour,price_day,price_month,status)
    values (o,r.title,r.address,r.lat,r.lng,r.ptype,r.veh,r.h,r.d,r.m,'approved') returning id into pid;
    insert into parking_slots (parking_id,label) select pid, chr(65+(i/4))||((i%4)+1) from generate_series(0,7) i;
  end loop;
end $$;
