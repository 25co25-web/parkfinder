import { db, rpc, $, $$, esc, inr, fd, tag, toast, tabs, act, table, empty, modal, renderNav, uploadPhoto, ratings, VEH } from './app.js';
import { requireRole } from './auth.js';
import { reviewHtml } from './reviews.js';
const stat = (l, v) => `<div class="card stat"><span class="muted sm">${l}</span><b>${v}</b></div>`;
const eff = b => b.status === 'confirmed' && new Date(b.end_at) <= Date.now() ? 'expired' : b.status;
const release = b => b.status === 'cancelled' ? '-' : fd(new Date(b.exited_at || b.end_at).getTime() + 36e5);
const slotLabel = i => String.fromCharCode(65 + (i >> 2)) + (i % 4 + 1);
const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true });
const grid = (live, off = {}) => `<div class="slots">${[...live].sort(byLabel).map(s => { const st = off[s.slot_id] === false ? 'disabled' : s.state;
  return `<div class="slot ${st}" ${off[s.slot_id] !== undefined ? `data-act="tog" data-id="${s.slot_id}" data-on="${off[s.slot_id]}" title="Click to enable/disable"` : ''}><b>${esc(s.label)}</b><small>${st}${st !== 'available' && st !== 'disabled' && s.free_from ? '<br>free ' + fd(s.free_from) : ''}</small></div>`; }).join('')}</div>
  <p class="muted sm">Available · Reserved · Occupied · Cooldown (1h after a session)</p>`;
const bookingCols = [['ID', b => esc(b.code)], ['Parking', b => esc(b.parking_spaces?.title || '')], ['Slot', b => esc(b.slot_label)], ['Vehicle', b => esc(b.plate)], ['From', b => fd(b.start_at)], ['To', b => fd(b.end_at)], ['Status', b => tag(eff(b))], ['Amount', b => inr(b.total)]];

// ---------- Owner ----------
function parkingForm(p, me, done) {
  const d = modal(`<h2>${p ? 'Edit' : 'Add'} parking</h2><form id="pf"><label>Title<input name="title" required maxlength="100" value="${esc(p?.title || '')}"></label><label>Description<textarea name="description" rows="2">${esc(p?.description || '')}</textarea></label>
  <label>Address<input name="address" required value="${esc(p?.address || '')}"></label>
  <label>Type<select name="parking_type">${['open', 'covered', 'basement', 'ev'].map(t => `<option value="${t}" ${p?.parking_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  <div>${VEH.map(v => `<label style="display:inline-block;margin-right:12px"><input type="checkbox" name="veh" value="${v}" ${p?.vehicle_types?.includes(v) ? 'checked' : ''}>${v}</label>`).join('')}</div>
  <div class="row"><label style="flex:1">₹/hour<input name="ph" type="number" min="1" required value="${p?.price_hour || ''}"></label><label style="flex:1">₹/day<input name="pd" type="number" min="1" required value="${p?.price_day || ''}"></label><label style="flex:1">₹/month<input name="pm" type="number" min="1" required value="${p?.price_month || ''}"></label></div>
  <div class="row"><label style="flex:1">Latitude<input name="lat" type="number" step="any" value="${p?.lat ?? ''}"></label><label style="flex:1">Longitude<input name="lng" type="number" step="any" value="${p?.lng ?? ''}"></label></div>
  <div class="row"><button type="button" class="btn sec" id="geo">Find from address</button><button type="button" class="btn sec" id="loc">Use my location</button></div>
  <label>Photos (JPG/PNG, max 5 MB each)<input type="file" name="photos" accept="image/*" multiple></label>
  ${p ? '' : '<label>Number of slots (1-100)<input name="slots" type="number" min="1" max="100" value="6"></label>'}
  <button class="btn">${p ? 'Save changes' : 'Submit for approval'}</button><p class="err" id="pe"></p></form>`);
  const f = $('#pf', d);
  $('#geo', d).onclick = async () => {
    const a = f.elements.address.value.trim(); if (!a) return toast('Enter the address first', true);
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(a)).then(x => x.json()).catch(() => []);
    if (!r[0]) return toast('Address not found. Enter coordinates manually.', true);
    f.elements.lat.value = (+r[0].lat).toFixed(6); f.elements.lng.value = (+r[0].lon).toFixed(6); toast('Coordinates filled from OpenStreetMap');
  };
  $('#loc', d).onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(g => { f.elements.lat.value = g.coords.latitude.toFixed(6); f.elements.lng.value = g.coords.longitude.toFixed(6); }, () => toast('Location permission denied', true)) : toast('Location not supported', true);
  f.onsubmit = async e => {
    e.preventDefault(); const v = new FormData(f), btn = $('button:not([type=button])', f); btn.disabled = true;
    try {
      const veh = v.getAll('veh'); if (!veh.length) throw new Error('Select at least one vehicle type');
      const lat = v.get('lat') === '' ? null : +v.get('lat'), lng = v.get('lng') === '' ? null : +v.get('lng');
      if ((lat === null) !== (lng === null)) throw new Error('Enter both latitude and longitude, or leave both empty.');
      const urls = [...(p?.photos || [])]; for (const file of f.elements.photos.files) urls.push(await uploadPhoto(file));
      const row = { title: v.get('title').trim(), description: v.get('description').trim(), address: v.get('address').trim(), parking_type: v.get('parking_type'), vehicle_types: veh, price_hour: +v.get('ph'), price_day: +v.get('pd'), price_month: +v.get('pm'), lat, lng, photos: urls };
      if (p) { const { error } = await db.from('parking_spaces').update(row).eq('id', p.id); if (error) throw error; }
      else {
        const { data, error } = await db.from('parking_spaces').insert({ ...row, owner_id: me.id }).select().single(); if (error) throw error;
        const n = Math.min(100, Math.max(1, +v.get('slots') || 1));
        const { error: e2 } = await db.from('parking_slots').insert(Array.from({ length: n }, (_, i) => ({ parking_id: data.id, label: slotLabel(i) }))); if (e2) throw e2;
      }
      d.close(); d.remove(); toast(p ? 'Saved' : 'Submitted for admin approval'); done();
    } catch (x) { $('#pe', d).textContent = x.message; btn.disabled = false; }
  };
}
export async function initOwner() {
  renderNav(); const me = await requireRole(['owner']); if (!me) return;
  $('#app').innerHTML = '<h1>Owner dashboard</h1><p class="muted">Bookings are confirmed automatically by the system. Owners cannot accept or reject them.</p><div id="t"></div>'; let show;
  const load = async () => {
    const [a, b] = await Promise.all([db.from('parking_spaces').select('*').eq('owner_id', me.id).neq('status', 'removed').order('created_at', { ascending: false }), db.from('bookings').select('*, parking_spaces(title)').order('start_at', { ascending: false })]);
    if (a.error || b.error) throw a.error || b.error; return { ps: a.data, bk: b.data };
  };
  const R = {
    async Overview(panel) {
      const { ps, bk } = await load(), rt = await ratings(ps.map(p => p.id)), earn = bk.filter(b => ['active', 'completed', 'expired'].includes(b.status)).reduce((s, b) => s + +b.subtotal, 0);
      panel.innerHTML = `<div class="stats">${stat('Listings', ps.length)}${stat('Active now', bk.filter(b => b.status === 'active').length)}${stat('Upcoming', bk.filter(b => eff(b) === 'confirmed').length)}${stat('Completed', bk.filter(b => b.status === 'completed').length)}${stat('Earnings', inr(earn))}</div><p class="muted sm">Earnings = booking amounts before the platform fee (demo payments).</p>` +
        table([['Listing', p => esc(p.title)], ['Status', p => tag(p.status)], ['Rating', p => rt[p.id] ? `★ ${rt[p.id].avg.toFixed(1)} (${rt[p.id].n})` : '-']], ps);
    },
    async Listings(panel) {
      const { ps } = await load();
      panel.innerHTML = `<div class="row sb"><h2>Your listings</h2><button class="btn" data-act="add">Add parking</button></div>` + (ps.length ? ps.map(p => `<div class="card row sb"><div><b>${esc(p.title)}</b> ${tag(p.status)}<p class="muted sm">${esc(p.address)} · ${inr(p.price_hour)}/hr</p>${p.status === 'pending' ? '<p class="sm">Awaiting admin approval.</p>' : ''}${p.lat == null ? '<p class="sm">No map coordinates saved.</p>' : ''}</div><div class="row"><button class="btn sec" data-act="edit" data-id="${p.id}">Edit</button><button class="btn sec" data-act="del" data-id="${p.id}">Remove</button></div></div>`).join('') : empty('No listings yet', 'Add your first parking space.'));
      act(panel, { add: () => parkingForm(null, me, () => show('Listings')), edit: d => parkingForm(ps.find(p => p.id === d.id), me, () => show('Listings')), del: async d => { if (!confirm('Remove this listing?')) return; await rpc('owner_remove_listing', { p: d.id }); toast('Listing removed'); show('Listings'); } });
    },
    async Slots(panel) {
      const { ps } = await load(); if (!ps.length) { panel.innerHTML = empty('No listings', 'Add a parking first.'); return; }
      panel.innerHTML = `<select id="sp" style="max-width:360px">${ps.map(p => `<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select><div id="sg"></div>`;
      const draw = async () => {
        const id = $('#sp').value, [l, s] = await Promise.all([db.rpc('slot_live', { p_parking: id }), db.from('parking_slots').select('*').eq('parking_id', id)]);
        if (l.error || s.error) { $('#sg').innerHTML = `<p class="err">${esc((l.error || s.error).message)}</p>`; return; }
        const off = Object.fromEntries(s.data.map(x => [x.id, x.active]));
        $('#sg').innerHTML = `<div class="row sb" style="margin:12px 0"><span class="muted sm">${s.data.length} slots · click a slot to enable/disable</span><button class="btn sec" data-act="addslot">Add slot</button></div>${grid(l.data, off)}`;
        act(panel, { addslot: async () => { const { error } = await db.from('parking_slots').insert({ parking_id: id, label: slotLabel(s.data.length) }); if (error) throw error; draw(); }, tog: async d => { const { error } = await db.from('parking_slots').update({ active: d.on !== 'true' }).eq('id', d.id); if (error) throw error; draw(); } });
      };
      $('#sp').onchange = draw; draw();
    },
    async Bookings(panel) { const { bk } = await load(); panel.innerHTML = table([...bookingCols, ['Slot free again', b => release(b)]], bk); },
    async Attendants(panel) {
      const { ps, bk } = await load(), lists = await Promise.all(ps.map(p => rpc('my_attendants', { p_parking: p.id })));
      panel.innerHTML = (ps.map((p, i) => `<div class="card"><h3>${esc(p.title)}</h3>${lists[i].map(a => `<div class="row sb"><span>${esc(a.full_name || a.email)} <span class="muted sm">${esc(a.email || '')}</span></span><button class="btn sec" data-act="rm" data-id="${a.link_id}">Remove</button></div>`).join('') || '<p class="muted sm">No attendants assigned.</p>'}<form class="row" data-p="${p.id}"><input type="email" placeholder="Attendant email" required style="flex:1;margin:0"><button class="btn">Assign</button></form></div>`).join('') || empty('No listings', 'Add a parking first.')) +
        '<p class="muted sm">Attendant accounts are created by an admin. Enter the attendant\'s registered email to assign them.</p><h2>Recent entry and exit activity</h2>' +
        table([['Parking', b => esc(b.parking_spaces?.title || '')], ['ID', b => esc(b.code)], ['Slot', b => esc(b.slot_label)], ['Entry', b => b.entered_at ? fd(b.entered_at) : '-'], ['Exit', b => b.exited_at ? fd(b.exited_at) : '-']], bk.filter(b => b.entered_at).slice(0, 30));
      act(panel, { rm: async d => { const { error } = await db.from('owner_attendants').delete().eq('id', d.id); if (error) throw error; show('Attendants'); } });
      panel.onsubmit = async e => { e.preventDefault(); try { await rpc('assign_attendant', { p_parking: e.target.dataset.p, p_email: e.target.querySelector('input').value.trim() }); toast('Attendant assigned'); show('Attendants'); } catch (x) { toast(x.message, true); } };
    },
    async Reviews(panel) {
      const { ps } = await load(); if (!ps.length) { panel.innerHTML = empty('No listings', 'Reviews appear here.'); return; }
      const { data, error } = await db.from('reviews').select('*, parking_spaces(title)').in('parking_id', ps.map(p => p.id)).eq('hidden', false).order('created_at', { ascending: false }); if (error) throw error;
      panel.innerHTML = data.length ? data.map(r => `<p class="muted sm" style="margin-top:12px">${esc(r.parking_spaces?.title || '')}</p>${reviewHtml(r)}`).join('') : empty('No reviews yet', 'Customers can review after completed bookings.');
    }
  };
  show = tabs($('#t'), Object.keys(R), (n, panel) => R[n](panel));
}

// ---------- Attendant ----------
export async function initAttendant() {
  renderNav(); const me = await requireRole(['attendant']); if (!me) return;
  const app = $('#app'); app.innerHTML = '<h1>Attendant</h1><div id="t"></div>';
  const { data: as, error } = await db.from('owner_attendants').select('parking_id, parking_spaces(title,address)').eq('attendant_id', me.id);
  if (error) { app.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  if (!as.length) { app.innerHTML += empty('No parking assigned', 'Ask the parking owner to assign you.'); $('#t').remove(); return; }
  const R = {
    Verify(panel) {
      panel.innerHTML = `<p class="muted sm">Assigned: ${as.map(a => esc(a.parking_spaces?.title)).join(', ')}</p><form class="card" id="vf"><label>Booking ID<input id="vc" placeholder="PKF-123456" required></label><div class="row"><button class="btn">Verify</button><button type="button" class="btn sec" id="scan">Scan QR</button></div><div id="rd" hidden></div></form><div id="vr"></div>`;
      const verify = async code => {
        const vr = $('#vr'); code = code.trim().toUpperCase();
        const { data: b } = await db.from('bookings').select('*, parking_spaces(title)').eq('code', code).maybeSingle();
        if (!b) { vr.innerHTML = '<div class="card err">No booking with this ID at your assigned parking.</div>'; return; }
        const now = Date.now(); let msg, ok = false;
        if (b.status === 'active') msg = 'Vehicle is inside. Entry recorded ' + fd(b.entered_at);
        else if (b.status === 'confirmed') { if (now >= +new Date(b.end_at)) msg = 'Expired'; else if (now < +new Date(b.start_at) - 9e5) msg = 'Too early. Entry opens ' + fd(+new Date(b.start_at) - 9e5); else { msg = 'Valid booking'; ok = true; } }
        else msg = 'Booking is ' + b.status;
        vr.innerHTML = `<div class="card"><div class="row sb"><b>${esc(b.code)}</b>${tag(eff(b))}</div><p><b>${esc(msg)}</b></p><p>${esc(b.parking_spaces?.title || '')} · Slot <b>${esc(b.slot_label)}</b> · ${esc(b.plate)}</p><p class="sm">${fd(b.start_at)} → ${fd(b.end_at)}</p><div class="row">${ok ? '<button class="btn" data-act="in">Record entry</button>' : ''}${b.status === 'active' ? '<button class="btn" data-act="out">Record exit</button>' : ''}</div></div>`;
        act(vr, { in: async () => { await rpc('attendant_enter', { p_code: b.code }); toast('Entry recorded'); verify(b.code); }, out: async () => { await rpc('attendant_exit', { p_code: b.code }); toast('Exit recorded. Slot is in 1-hour cooldown.'); verify(b.code); } });
      };
      panel.onsubmit = e => { e.preventDefault(); verify($('#vc').value); };
      $('#scan').onclick = async () => {
        if (!window.Html5Qrcode) return toast('Scanner not loaded. Type the booking ID.', true);
        const r = $('#rd'); r.hidden = false; const q = new Html5Qrcode('rd');
        try { await q.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, async txt => { await q.stop(); r.hidden = true; $('#vc').value = txt; verify(txt); }); }
        catch { r.hidden = true; toast('Camera unavailable. Type the booking ID instead.', true); }
      };
    },
    async Layout(panel) {
      const parts = await Promise.all(as.map(async a => { const { data, error } = await db.rpc('slot_live', { p_parking: a.parking_id }); return `<h2>${esc(a.parking_spaces?.title)}</h2>` + (error ? `<p class="err">${esc(error.message)}</p>` : grid(data)); }));
      panel.innerHTML = parts.join('');
    },
    async Sessions(panel) {
      const { data, error } = await db.from('bookings').select('*, parking_spaces(title)').in('status', ['active', 'confirmed', 'completed']).order('start_at', { ascending: false }).limit(50); if (error) throw error;
      panel.innerHTML = table([...bookingCols.slice(0, 4), ['Entry', b => b.entered_at ? fd(b.entered_at) : '-'], ['Exit', b => b.exited_at ? fd(b.exited_at) : '-'], ['Status', b => tag(eff(b))]], data);
    }
  };
  tabs($('#t'), Object.keys(R), (n, panel) => R[n](panel));
}

// ---------- Admin ----------
export async function initAdmin() {
  renderNav(); const me = await requireRole(['admin']); if (!me) return;
  $('#app').innerHTML = '<h1>Admin</h1><div id="t"></div>'; let show;
  const R = {
    async Stats(panel) {
      const [u, b, p, r] = await Promise.all([db.from('profiles').select('role'), db.from('bookings').select('status,total,fee'), db.from('parking_spaces').select('status'), db.from('reports').select('status')]);
      const n = (a, f) => (a.data || []).filter(f).length, live = (b.data || []).filter(x => x.status !== 'cancelled');
      panel.innerHTML = `<div class="stats">${stat('Customers', n(u, x => x.role === 'customer'))}${stat('Owners', n(u, x => x.role === 'owner'))}${stat('Attendants', n(u, x => x.role === 'attendant'))}${stat('Live listings', n(p, x => x.status === 'approved'))}${stat('Pending listings', n(p, x => x.status === 'pending'))}${stat('Bookings', live.length)}${stat('Booking value', inr(live.reduce((s, x) => s + +x.total, 0)))}${stat('Platform fees', inr(live.reduce((s, x) => s + +x.fee, 0)))}${stat('Open reports', n(r, x => x.status === 'open'))}</div><p class="muted sm">Values come from demo payment records.</p>`;
    },
    async Listings(panel) {
      const { data, error } = await db.from('parking_spaces').select('*').order('created_at', { ascending: false }); if (error) throw error;
      panel.innerHTML = table([['Title', p => esc(p.title)], ['Address', p => esc(p.address)], ['₹/hr', p => inr(p.price_hour)], ['Status', p => tag(p.status)], ['Actions', p => ['approved', 'rejected', 'removed'].filter(s => s !== p.status).map(s => `<button class="btn sec" data-act="st" data-id="${p.id}" data-s="${s}">${s === 'approved' ? 'Approve' : s === 'rejected' ? 'Reject' : 'Remove'}</button>`).join(' ')]], data);
      act(panel, { st: async d => { await rpc('admin_set_listing_status', { p: d.id, s: d.s }); toast('Listing ' + d.s); show('Listings'); } });
    },
    async Users(panel) {
      const { data, error } = await db.from('profiles').select('*').order('created_at', { ascending: false }); if (error) throw error;
      panel.innerHTML = table([['Name', u => esc(u.full_name || '-')], ['Contact', u => esc(u.email || u.phone || '-')], ['Role', u => u.role === 'admin' ? 'admin' : `<select data-uid="${u.id}" style="width:auto;margin:0">${['customer', 'owner', 'attendant'].map(r => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select>`], ['Status', u => tag(u.status)], ['', u => u.role === 'admin' ? '' : `<button class="btn sec" data-act="sus" data-id="${u.id}" data-s="${u.status === 'active' ? 'suspended' : 'active'}">${u.status === 'active' ? 'Suspend' : 'Reactivate'}</button>`]], data);
      act(panel, { sus: async d => { await rpc('admin_set_user', { p_user: d.id, p_status: d.s, p_role: null }); show('Users'); } });
      panel.onchange = async e => { if (!e.target.dataset.uid) return; try { await rpc('admin_set_user', { p_user: e.target.dataset.uid, p_status: null, p_role: e.target.value }); toast('Role updated'); } catch (x) { toast(x.message, true); show('Users'); } };
    },
    async Bookings(panel) { const { data, error } = await db.from('bookings').select('*, parking_spaces(title)').order('start_at', { ascending: false }).limit(200); if (error) throw error; panel.innerHTML = table(bookingCols, data); },
    async Reviews(panel) {
      const { data, error } = await db.from('reviews').select('*, parking_spaces(title)').order('created_at', { ascending: false }); if (error) throw error;
      panel.innerHTML = table([['Parking', r => esc(r.parking_spaces?.title || '')], ['Rating', r => '★'.repeat(r.rating)], ['Comment', r => esc(r.comment || '')], ['Visible', r => r.hidden ? 'Hidden' : 'Yes'], ['', r => `<button class="btn sec" data-act="hide" data-id="${r.id}" data-h="${!r.hidden}">${r.hidden ? 'Unhide' : 'Hide'}</button>`]], data);
      act(panel, { hide: async d => { await rpc('admin_hide_review', { r: d.id, h: d.h === 'true' }); show('Reviews'); } });
    },
    async Reports(panel) {
      const { data, error } = await db.from('reports').select('*, parking_spaces(title)').order('created_at', { ascending: false }); if (error) throw error;
      panel.innerHTML = table([['Parking', r => esc(r.parking_spaces?.title || '')], ['Reason', r => esc(r.reason)], ['Date', r => fd(r.created_at)], ['Status', r => tag(r.status === 'open' ? 'pending' : 'approved') .replace(/>\w+</, `>${r.status}<`)], ['', r => r.status === 'open' ? `<button class="btn sec" data-act="res" data-id="${r.id}">Resolve</button>` : '']], data);
      act(panel, { res: async d => { const { error } = await db.from('reports').update({ status: 'resolved' }).eq('id', d.id); if (error) throw error; show('Reports'); } });
    }
  };
  show = tabs($('#t'), Object.keys(R), (n, panel) => R[n](panel));
}
