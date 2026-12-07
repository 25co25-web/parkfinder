import { db, $, esc, inr, P, param, navUrl, card, ratings, empty, loading, toast, modal, renderNav, UNIT, VEH } from './app.js';
import { renderReviews } from './reviews.js';
const tiles = m => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m);
const localInput = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

export async function initHome() {
  renderNav(); const box = $('#feat'); loading(box);
  $('#hs').onsubmit = e => { e.preventDefault(); location.href = P('explore') + '?q=' + encodeURIComponent($('#hq').value.trim()); };
  const { data, error } = await db.from('parking_spaces').select('*').eq('status', 'approved').order('created_at', { ascending: false }).limit(12);
  if (error) { box.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  if (!data.length) { box.innerHTML = empty('No parking listed yet', 'Owners can list a space in a few minutes.'); return; }
  const rt = await ratings(data.map(p => p.id));
  box.innerHTML = data.sort((a, b) => (rt[b.id]?.avg || 0) - (rt[a.id]?.avg || 0)).slice(0, 6).map(p => card(p, rt[p.id])).join('');
}

export async function initExplore() {
  renderNav(); $('#fq').value = param('q') || '';
  const { data, error } = await db.from('parking_spaces').select('*').eq('status', 'approved');
  if (error) { $('#list').innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  const rt = await ratings(data.map(p => p.id)); let map, layer;
  const draw = () => {
    const q = $('#fq').value.trim().toLowerCase(), max = +$('#fmax').value || 1e9, v = $('#fveh').value, t = $('#ftype').value;
    const rows = data.filter(p => (!q || (p.title + ' ' + p.address).toLowerCase().includes(q)) && p.price_hour <= max && (!v || p.vehicle_types.includes(v)) && (!t || p.parking_type === t));
    $('#count').textContent = rows.length + ' found';
    $('#list').innerHTML = rows.length ? rows.map(p => card(p, rt[p.id])).join('') : empty('No parking found', 'Try changing your filters.');
    if (!map) return; layer.clearLayers();
    const pts = rows.filter(p => p.lat != null && p.lng != null);
    pts.forEach(p => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: `<span class="pin">${inr(p.price_hour)}</span>`, iconSize: [60, 20] }) })
      .bindPopup(`<b>${esc(p.title)}</b><br>${inr(p.price_hour)}/hr<br><a href="${P('parking-details')}?id=${p.id}">Details</a> · <a href="${navUrl(p)}" target="_blank" rel="noopener">Navigate</a>`).bindTooltip(esc(p.title)).addTo(layer));
    if (pts.length) map.fitBounds(pts.map(p => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 });
  };
  ['fq', 'fmax', 'fveh', 'ftype'].forEach(id => { $('#' + id).oninput = draw; });
  $('#vlist').onclick = () => { $('#list').hidden = false; $('#map').hidden = true; $('#vlist').classList.add('on'); $('#vmap').classList.remove('on'); };
  $('#vmap').onclick = () => {
    $('#list').hidden = true; $('#map').hidden = false; $('#vmap').classList.add('on'); $('#vlist').classList.remove('on');
    if (!map) { map = L.map('map').setView([20.59, 78.96], 5); tiles(map); layer = L.layerGroup().addTo(map); draw(); }
    map.invalidateSize();
  };
  draw();
}

export async function toggleFav(id) {
  const { data: { user } } = await db.auth.getUser(); if (!user) { location.href = P('login') + '?next=' + encodeURIComponent('parking-details.html?id=' + id); return null; }
  const f = new Set(user.user_metadata?.favs || []); const on = !f.delete(id); if (on) f.add(id);
  const { error } = await db.auth.updateUser({ data: { favs: [...f] } }); if (error) throw error; return on;
}

export async function initDetails() {
  renderNav(); const app = $('#app'), id = param('id'); loading(app);
  const { data: p } = await db.from('parking_spaces').select('*').eq('id', id || '').maybeSingle();
  if (!p) { app.innerHTML = empty('Parking not found', 'It may have been removed.'); return; }
  const rt = (await ratings([id]))[id], { data: { user } } = await db.auth.getUser();
  const fav = new Set(user?.user_metadata?.favs || []).has(id);
  const imgs = p.photos?.length ? p.photos : [];
  app.innerHTML = `${imgs.length ? `<div class="gallery">${imgs.map(i => `<img src="${esc(i)}" alt="">`).join('')}</div>` : ''}
  <div class="two"><section><span class="tag">${esc(p.parking_type)}</span><h1>${esc(p.title)}</h1><p class="muted">${esc(p.address)}</p>
  <p>${rt ? `★ ${rt.avg.toFixed(1)} from ${rt.n} review${rt.n > 1 ? 's' : ''}` : 'No reviews yet'}</p><p>${esc(p.description || '')}</p>
  <p class="muted sm">Vehicles: ${esc(p.vehicle_types.join(', ') || 'Any')}</p>
  <div class="row"><a class="btn" target="_blank" rel="noopener" href="${navUrl(p)}">Navigate</a><button class="btn sec" id="fav">${fav ? '♥ Saved' : '♡ Save'}</button><button class="btn sec" id="rep">Report issue</button></div>
  ${p.lat != null && p.lng != null ? '<div id="dmap"></div>' : '<p class="muted sm">No map pin saved. Navigate uses the address.</p>'}
  <h2>Reviews</h2><div id="revs"></div></section>
  <aside class="card"><h2>Book a slot</h2><p class="muted">${inr(p.price_hour)}/hr · ${inr(p.price_day)}/day · ${inr(p.price_month)}/month</p>
  <label>Plan<select id="bp"><option value="hourly">Hourly</option><option value="daily">Daily</option><option value="monthly">Monthly</option></select></label>
  <label>Start<input id="bs" type="datetime-local"></label>
  <label>Duration (<span id="bu">hours</span>)<input id="bq" type="number" min="1" value="2"></label>
  <button class="btn" id="bc">Check free slots</button><div id="slots"></div></aside></div>`;
  if (p.lat != null && p.lng != null) { const m = L.map('dmap').setView([p.lat, p.lng], 16); tiles(m); L.marker([p.lat, p.lng]).addTo(m).bindPopup(esc(p.title)); }
  renderReviews(id, $('#revs'));
  $('#bs').value = localInput(new Date(Math.ceil(Date.now() / 9e5) * 9e5));
  $('#bp').onchange = () => { $('#bu').textContent = { hourly: 'hours', daily: 'days', monthly: 'months' }[$('#bp').value]; };
  $('#fav').onclick = async () => { try { const on = await toggleFav(id); if (on !== null) $('#fav').textContent = on ? '♥ Saved' : '♡ Save'; } catch (x) { toast(x.message, true); } };
  $('#rep').onclick = () => {
    if (!user) { location.href = P('login') + '?next=' + encodeURIComponent('parking-details.html?id=' + id); return; }
    const d = modal('<h2>Report this parking</h2><form id="rf"><label>What is wrong?<textarea name="r" rows="3" required maxlength="500" placeholder="e.g. Space is not available or the address is wrong"></textarea></label><button class="btn">Send report</button></form>');
    $('#rf', d).onsubmit = async e => { e.preventDefault(); const { error } = await db.from('reports').insert({ parking_id: id, user_id: user.id, reason: e.target.r.value.trim() }); if (error) return toast(error.message, true); d.close(); d.remove(); toast('Report sent. Thank you.'); };
  };
  $('#bc').onclick = async () => {
    const plan = $('#bp').value, qty = Math.floor(+$('#bq').value), s = new Date($('#bs').value), box = $('#slots');
    if (!(qty >= 1) || isNaN(s) || s < Date.now() - 3e5) { box.innerHTML = '<p class="err">Choose a valid start time and duration.</p>'; return; }
    const e = new Date(+s + qty * UNIT[plan]); box.textContent = 'Checking…';
    const { data, error } = await db.rpc('available_slots', { p_parking: id, p_start: s.toISOString(), p_end: e.toISOString() });
    if (error) { box.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
    if (!data.length) { box.innerHTML = '<p class="muted">No slots are free for that time. A 1-hour cooldown applies after every booking. Try another time.</p>'; return; }
    box.innerHTML = `<p class="muted sm">${data.length} free. Pick a slot (until ${e.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}):</p><div class="slots">${data.map(x => `<a class="slot" href="booking.html?parking=${id}&slot=${x.slot_id}&plan=${plan}&qty=${qty}&start=${encodeURIComponent(s.toISOString())}">${esc(x.label)}</a>`).join('')}</div>`;
  };
}
