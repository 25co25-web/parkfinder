// Shared Supabase client + helpers. Use only the PUBLIC anon key; never the service-role key.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
export { SUPABASE_URL, SUPABASE_ANON_KEY };
if (SUPABASE_URL.startsWith('YOUR_') || SUPABASE_ANON_KEY.startsWith('YOUR_')) {
  addEventListener('DOMContentLoaded', () => { const b = document.createElement('div'); b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#b91c1c;color:#fff;padding:10px;text-align:center;font:14px sans-serif'; b.textContent = 'Setup needed: open js/config.js and add your Supabase URL + anon key (see README).'; document.body.appendChild(b); });
}
export const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const ROOT = location.pathname.includes('/pages/') ? '../' : '';
export const P = n => n === 'index' ? ROOT + 'index.html' : `${ROOT}pages/${n}.html`;
export const $ = (s, e = document) => e.querySelector(s);
export const $$ = (s, e = document) => [...e.querySelectorAll(s)];
export const VEH = ['Bike', 'Hatchback', 'Sedan', 'SUV'];
export const UNIT = { hourly: 36e5, daily: 864e5, monthly: 2592e6 };
export const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fd = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const param = n => new URLSearchParams(location.search).get(n);
export const tag = s => `<span class="tag ${esc(s)}">${esc(s)}</span>`;
export const empty = (t, m) => `<div class="card empty"><h3>${t}</h3><p class="muted">${m}</p></div>`;
export const loading = el => { el.innerHTML = '<p class="muted">Loading…</p>'; };
export const navUrl = p => p.lat != null && p.lng != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address || '')}`;
const NOIMG = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250"><rect width="400" height="250" fill="#173D32"/><text x="200" y="150" font-size="90" text-anchor="middle" fill="#C7E8A5" font-family="sans-serif">P</text></svg>');
export const photo = p => p.photos?.[0] || NOIMG;

export async function rpc(fn, args) { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(error.message); return data; }

export function toast(m, bad) {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = m; box.append(t); setTimeout(() => t.remove(), 3500);
}
export function modal(html) {
  const d = document.createElement('dialog');
  d.innerHTML = html + '<div class="right"><button class="btn sec" data-close>Close</button></div>';
  d.onclick = e => { if (e.target === d || e.target.dataset.close !== undefined) { d.close(); d.remove(); } };
  document.body.append(d); d.showModal(); return d;
}
export async function currentProfile() {
  const { data: { session } } = await db.auth.getSession(); if (!session) return null;
  const { data } = await db.from('profiles').select('*').eq('id', session.user.id).maybeSingle(); return data;
}
export async function renderNav() {
  const p = await currentProfile();
  $('#nav').innerHTML = `<header class="nav"><div class="wrap nav-in"><a class="logo" href="${P('index')}"><b>P</b>ParkFinder</a><nav>
  <a href="${P('explore')}">Explore</a>${p ? `<a href="${P(p.role)}">Dashboard</a><button id="lo">Log out</button>` : `<a href="${P('owner-register')}">List your parking</a><a href="${P('login')}">Log in</a>`}</nav></div></header>`;
  const lo = $('#lo'); if (lo) lo.onclick = async () => { await db.auth.signOut(); location.href = P('index'); };
}
// Tabs: render(name, panel) is called on every switch. Returns show(name).
export function tabs(root, names, render) {
  root.innerHTML = '<div class="tabs"></div><div class="panel"></div>';
  const bar = $('.tabs', root), panel = $('.panel', root);
  bar.innerHTML = names.map(n => `<button data-t="${n}">${n}</button>`).join('');
  const show = n => {
    $$('button', bar).forEach(b => b.classList.toggle('on', b.dataset.t === n));
    panel.onclick = panel.onsubmit = panel.onchange = null; loading(panel);
    Promise.resolve(render(n, panel)).catch(e => { panel.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
  };
  bar.onclick = e => { if (e.target.dataset.t) show(e.target.dataset.t); };
  show(names[0]); return show;
}
// Click delegation: <button data-act="x" data-id="..."> calls handlers.x(dataset)
export function act(root, h) {
  root.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b || !h[b.dataset.act]) return;
    b.disabled = true; try { await h[b.dataset.act](b.dataset, b); } catch (x) { toast(x.message, true); } b.disabled = false;
  };
}
export const table = (cols, rows) => rows.length
  ? `<div class="tw"><table><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : empty('Nothing here yet', 'Records will appear here.');
export async function ratings(ids) {
  if (!ids.length) return {};
  const { data } = await db.from('reviews').select('parking_id,rating').in('parking_id', ids).eq('hidden', false);
  const m = {}; (data || []).forEach(r => { const x = m[r.parking_id] ||= { s: 0, n: 0 }; x.s += r.rating; x.n++; });
  Object.values(m).forEach(x => { x.avg = x.s / x.n; }); return m;
}
export const card = (p, r) => `<a class="card lc" href="${P('parking-details')}?id=${p.id}"><img src="${esc(photo(p))}" alt="${esc(p.title)}"><div class="b"><span class="tag">${esc(p.parking_type)}</span><h3>${esc(p.title)}</h3><p class="muted sm">${esc(p.address)}</p><div class="row sb"><b>${inr(p.price_hour)}/hr</b><span class="sm">${r ? `★ ${r.avg.toFixed(1)} (${r.n})` : 'No reviews yet'}</span></div></div></a>`;
export async function uploadPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5e6) throw new Error('Photos must be JPG/PNG/WebP under 5 MB');
  const { data: { user } } = await db.auth.getUser();
  const path = `${user.id}/${crypto.randomUUID()}.${file.type.split('/')[1]}`;
  const { error } = await db.storage.from('parking-photos').upload(path, file); if (error) throw error;
  return db.storage.from('parking-photos').getPublicUrl(path).data.publicUrl;
}
// Countdown derived from a stored timestamp, so it survives refreshes.
export function countdown(el, end) {
  const t = () => { const s = Math.max(0, Math.floor((new Date(end) - Date.now()) / 1000)); el.textContent = s ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m ${s % 60}s left` : 'Time is up'; };
  t(); const i = setInterval(() => { if (!el.isConnected) clearInterval(i); else t(); }, 1000);
}
