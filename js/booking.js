import { db, rpc, $, $$, esc, inr, fd, P, param, navUrl, tag, toast, tabs, act, empty, modal, countdown, renderNav, ratings, card, VEH, UNIT, loading, table } from './app.js';
import { requireRole } from './auth.js';
import { reviewForm } from './reviews.js';
const UL = { hourly: 'hour(s)', daily: 'day(s)', monthly: 'month(s)' };
const PLATE = /^[A-Z]{2}\s?\d{1,2}\s?[A-Z]{0,3}\s?\d{4}$/;
const drawQr = root => $$('.qr', root).forEach(el => { el.innerHTML = ''; if (window.QRCode) new QRCode(el, { text: el.dataset.code, width: 160, height: 160 }); });
const passCard = (b, title) => `<div class="pass"><h2>${esc(title)}</h2><p class="muted">Show this at the entrance</p><div class="qr" data-code="${esc(b.code)}"></div><h2>${esc(b.code)}</h2><p>Slot <b>${esc(b.slot_label)}</b> · ${esc(b.plate)}</p><p class="sm">${fd(b.start_at)} → ${fd(b.end_at)}</p></div>`;

export async function initBooking() {
  renderNav(); const app = $('#app'), me = await requireRole(['customer']); if (!me) return;
  const id = param('parking'), slot = param('slot'), plan = param('plan'), qty = +param('qty'), start = new Date(param('start'));
  if (!id || !slot || !UNIT[plan] || !(qty >= 1) || isNaN(start)) { app.innerHTML = empty('Invalid booking link', 'Pick a slot from a parking page.'); return; }
  loading(app); const end = new Date(+start + qty * UNIT[plan]);
  const [{ data: sp }, { data: free }, { data: vs }] = await Promise.all([
    db.from('parking_spaces').select('*').eq('id', id).maybeSingle(),
    db.rpc('available_slots', { p_parking: id, p_start: start.toISOString(), p_end: end.toISOString() }),
    db.from('vehicles').select('*')]);
  const s = (free || []).find(x => x.slot_id === slot);
  if (!sp || !s) { app.innerHTML = empty('Slot no longer available', 'It may have just been booked. Choose another slot.') + `<p><a class="btn" href="parking-details.html?id=${esc(id)}">Back to parking</a></p>`; return; }
  const price = { hourly: sp.price_hour, daily: sp.price_day, monthly: sp.price_month }[plan], sub = qty * price, fee = Math.round(sub * 5) / 100;
  app.innerHTML = `<div class="two"><section class="card"><h1>Confirm booking</h1><p><b>${esc(sp.title)}</b><br><span class="muted">${esc(sp.address)}</span></p><p>Slot <b>${esc(s.label)}</b></p><p>${fd(start)} → ${fd(end)} (${qty} ${UL[plan]})</p>
  <form id="bf"><label>Vehicle number<input id="pl" list="vl" placeholder="KA 01 AB 1234" required><datalist id="vl">${(vs || []).map(v => `<option value="${esc(v.plate)}">`).join('')}</datalist></label>
  <label>Vehicle type<select id="vt">${VEH.map(v => `<option>${v}</option>`).join('')}</select></label><label><input type="checkbox" id="sv" checked>Save this vehicle</label>
  <button class="btn" id="cb">Confirm booking</button><p class="err" id="er"></p></form></section>
  <aside class="card"><h2>Price</h2><div class="row sb"><span>${qty} × ${inr(price)}</span><span>${inr(sub)}</span></div><div class="row sb"><span>Platform fee (5%)</span><span>${inr(fee)}</span></div><hr><div class="row sb"><b>Total</b><b>${inr(sub + fee)}</b></div>
  <p class="muted sm">Demo payment: no real money is charged. Bookings are confirmed automatically if the slot is free. The slot stays blocked for 1 hour after your booking ends.</p></aside></div>`;
  $('#bf').onsubmit = async e => {
    e.preventDefault(); const plate = $('#pl').value.trim().toUpperCase(), btn = $('#cb'); $('#er').textContent = '';
    if (!PLATE.test(plate)) { $('#er').textContent = 'Enter a valid plate, e.g. KA 01 AB 1234'; return; }
    btn.disabled = true;
    try {
      const b = await rpc('create_booking', { p_slot: slot, p_start: start.toISOString(), p_end: end.toISOString(), p_plan: plan, p_plate: plate });
      if ($('#sv').checked) await db.from('vehicles').upsert({ user_id: me.id, plate, vehicle_type: $('#vt').value }, { onConflict: 'user_id,plate' });
      app.innerHTML = `<div class="card auth">${passCard(b, 'Booking confirmed')}<p class="muted sm" style="text-align:center">Total ${inr(b.total)} (demo payment)</p><div class="row" style="justify-content:center"><a class="btn" href="customer.html">My bookings</a><a class="btn sec" target="_blank" rel="noopener" href="${navUrl(sp)}">Navigate</a></div></div>`; drawQr(app);
    } catch (x) { $('#er').textContent = x.message; btn.disabled = false; }
  };
}

const eff = b => b.status === 'confirmed' && new Date(b.end_at) <= Date.now() ? 'expired' : b.status;
function bk(b, rv) {
  const s = eff(b), sp = b.parking_spaces || {}, live = s === 'active' || s === 'confirmed';
  return `<div class="card bk"><div class="row sb"><b>${esc(sp.title || 'Parking')}</b>${tag(s)}</div><p class="sm muted">Slot ${esc(b.slot_label)} · ${esc(b.plate)} · ${b.plan} · ID ${esc(b.code)}</p><p class="sm">${fd(b.start_at)} → ${fd(b.end_at)} · ${inr(b.total)}</p>
  ${s === 'active' ? `<p class="cd" data-end="${b.end_at}"></p>` : ''}${live ? `<p class="sm muted">Expires ${fd(b.end_at)}. The slot stays blocked for 1 hour after.</p>` : ''}
  <div class="row">${live ? `<button class="btn sec" data-act="pass" data-id="${b.id}">Pass / QR</button>` : ''}<a class="btn sec" target="_blank" rel="noopener" href="${navUrl(sp)}">Navigate</a>
  ${live && b.plan !== 'monthly' ? `<select data-ext="${b.id}" style="width:auto;margin:0">${b.plan === 'hourly' ? '<option value="1 hour">+1 hour</option><option value="2 hours">+2 hours</option><option value="4 hours">+4 hours</option>' : '<option value="24 hours">+1 day</option>'}</select><button class="btn sec" data-act="ext" data-id="${b.id}">Extend</button>` : ''}
  ${s === 'confirmed' && new Date(b.start_at) > Date.now() ? `<button class="btn sec" data-act="cancel" data-id="${b.id}">Cancel</button>` : ''}
  ${b.status === 'completed' ? `<button class="btn sec" data-act="review" data-id="${b.id}">${rv ? 'Edit review' : 'Write review'}</button>` : ''}</div></div>`;
}
async function bookingsTab(panel, me, show) {
  const [{ data: bs, error }, { data: rv }] = await Promise.all([
    db.from('bookings').select('*, parking_spaces(title,address,lat,lng)').order('start_at', { ascending: false }),
    db.from('reviews').select('*').eq('user_id', me.id)]);
  if (error) throw error;
  const rm = Object.fromEntries((rv || []).map(r => [r.booking_id, r])), sec = (t, a) => `<h2>${t}</h2>` + (a.length ? a.map(b => bk(b, rm[b.id])).join('') : '<p class="muted sm">None.</p>');
  panel.innerHTML = bs.length ? sec('Active', bs.filter(b => b.status === 'active')) + sec('Upcoming', bs.filter(b => eff(b) === 'confirmed')) + sec('Completed and past', bs.filter(b => ['completed', 'expired', 'cancelled'].includes(eff(b)))) : empty('No bookings yet', `<a class="btn" href="${P('explore')}">Find parking</a>`);
  $$('.cd', panel).forEach(el => countdown(el, el.dataset.end));
  const now = Date.now(); bs.filter(b => ['active', 'confirmed'].includes(b.status) && +new Date(b.end_at) > now && +new Date(b.end_at) - now < 9e5).forEach(b => toast(`Booking ${b.code} ends at ${fd(b.end_at)}`));
  act(panel, {
    pass: d => { const b = bs.find(x => x.id === d.id); drawQr(modal(passCard(b, b.parking_spaces?.title || 'Parking pass'))); },
    ext: async d => { await rpc('extend_booking', { p_booking: d.id, p_extra: $(`[data-ext="${d.id}"]`, panel).value }); toast('Booking extended'); show('Bookings'); },
    cancel: async d => { if (!confirm('Cancel this booking?')) return; await rpc('cancel_booking', { p_booking: d.id }); toast('Booking cancelled'); show('Bookings'); },
    review: d => { const b = bs.find(x => x.id === d.id); reviewForm(b, rm[b.id], () => show('Bookings')); }
  });
}
async function vehiclesTab(panel, me, show) {
  const { data, error } = await db.from('vehicles').select('*').order('plate'); if (error) throw error;
  panel.innerHTML = `<form class="card row" id="vf"><input name="plate" placeholder="KA 01 AB 1234" required style="flex:1;margin:0"><select name="type" style="width:auto;margin:0">${VEH.map(v => `<option>${v}</option>`).join('')}</select><button class="btn">Add vehicle</button></form>` +
    (data.length ? data.map(v => `<div class="card row sb"><span><b>${esc(v.plate)}</b> <span class="muted sm">${esc(v.vehicle_type)}</span></span><button class="btn sec" data-act="del" data-id="${v.id}">Remove</button></div>`).join('') : empty('No vehicles saved', 'Add one above to book faster.'));
  panel.onsubmit = async e => { e.preventDefault(); const plate = e.target.plate.value.trim().toUpperCase(); if (!PLATE.test(plate)) return toast('Enter a valid plate', true);
    const { error } = await db.from('vehicles').insert({ user_id: me.id, plate, vehicle_type: e.target.type.value }); if (error) return toast(error.message, true); show('Vehicles'); };
  act(panel, { del: async d => { const { error } = await db.from('vehicles').delete().eq('id', d.id); if (error) throw error; show('Vehicles'); } });
}
async function favsTab(panel) {
  const { data: { user } } = await db.auth.getUser(), ids = user.user_metadata?.favs || [];
  if (!ids.length) { panel.innerHTML = empty('No favourites yet', 'Tap Save on a parking page.'); return; }
  const { data } = await db.from('parking_spaces').select('*').in('id', ids).eq('status', 'approved'), rt = await ratings(ids);
  panel.innerHTML = data?.length ? `<div class="grid">${data.map(p => card(p, rt[p.id])).join('')}</div>` : empty('No favourites available', 'Saved parkings may have been removed.');
}
async function notesTab(panel) {
  const { data, error } = await db.from('notifications').select('*').order('created_at', { ascending: false }).limit(50); if (error) throw error;
  panel.innerHTML = data.length ? data.map(n => `<div class="card ${n.read ? '' : 'cd'}"><span>${esc(n.message)}</span> <span class="muted sm">${fd(n.created_at)}</span></div>`).join('') : empty('No notifications', 'Booking confirmations and updates appear here.');
  if (data.some(n => !n.read)) await db.from('notifications').update({ read: true }).eq('read', false);
}
function profileTab(panel, me) {
  panel.innerHTML = `<form class="card auth" id="pf"><label>Name<input name="n" value="${esc(me.full_name || '')}" maxlength="80"></label><label>Mobile<input value="${esc(me.phone || '')}" disabled></label><button class="btn">Save</button></form>`;
  panel.onsubmit = async e => { e.preventDefault(); const { error } = await db.from('profiles').update({ full_name: e.target.n.value.trim() }).eq('id', me.id); toast(error ? error.message : 'Profile saved', !!error); };
}
export async function initCustomer() {
  renderNav(); const me = await requireRole(['customer']); if (!me) return;
  $('#app').innerHTML = '<h1>My account</h1><div id="t"></div>'; let show;
  show = tabs($('#t'), ['Bookings', 'Vehicles', 'Favourites', 'Notifications', 'Profile'], (n, panel) =>
    ({ Bookings: bookingsTab, Vehicles: vehiclesTab, Favourites: favsTab, Notifications: notesTab, Profile: profileTab })[n](panel, me, show));
}
