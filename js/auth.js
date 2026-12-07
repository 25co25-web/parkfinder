import { db, rpc, $, P, param, tabs, renderNav, currentProfile, esc } from './app.js';
export { currentProfile };
export const normalisePhone = v => { const d = v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''); return /^[6-9]\d{9}$/.test(d) ? '+91' + d : null; };

export async function requireRole(roles) {
  const p = await currentProfile();
  if (!p || p.status !== 'active' || !roles.includes(p.role)) { location.href = P('login') + '?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search); return null; }
  return p;
}
async function finish(expected) {
  let p = await currentProfile();
  if (p && expected === 'owner' && p.role === 'customer') {
    const { data: { user } } = await db.auth.getUser();
    if (user.user_metadata?.signup_role === 'owner') { await rpc('register_owner', { p_name: null }); p = await currentProfile(); }
  }
  if (!p || p.role !== expected || p.status !== 'active') { await db.auth.signOut(); throw new Error(`This is not an active ${expected} account.`); }
  const n = param('next'); location.href = /^[a-z-]+\.html(\?[\w=&%.:-]*)?$/.test(n || '') ? n : P(expected);
}
// DEMO ONLY: no SMS is sent. Any Indian mobile number + the fixed demo OTP works for customers
// (checked by the demo-customer-login edge function). Replace with Supabase Phone OTP before production.
const DEMO_OTP_HINT = '123456';
function customerForm(panel) {
  let mode = 'login', phone;
  const er = m => { const x = $('#er'); if (x) x.textContent = m; };
  const draw = () => {
    const su = mode === 'signup';
    panel.innerHTML = `<div class="tabs"><button type="button" data-m="login" class="${su ? '' : 'on'}">Log in</button><button type="button" data-m="signup" class="${su ? 'on' : ''}">Create account</button></div>
    <form id="f1">${su ? '<label>Full name<input id="nm" autocomplete="name" required></label>' : ''}<label>Indian mobile number<input id="ph" inputmode="numeric" placeholder="98765 43210" autocomplete="tel" required></label><button class="btn">${su ? 'Send OTP' : 'Log in'}</button></form>
    <form id="f2" hidden><label>Enter the 6-digit OTP <span class="muted sm">(demo OTP: ${DEMO_OTP_HINT})</span><input id="otp" inputmode="numeric" maxlength="6" required></label><button class="btn">${su ? 'Create account' : 'Log in'}</button></form>
    <p class="err" id="er"></p>`;
    panel.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    const go = async otp => {
      const { data, error } = await db.functions.invoke('demo-customer-login', { body: { phone, otp, mode, name: su ? $('#nm').value.trim() : undefined } });
      if (error) throw error; if (data?.error) throw new Error(data.error);
      const r = await db.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token }); if (r.error) throw r.error;
      await finish('customer');
    };
    $('#f1').onsubmit = async e => { e.preventDefault(); er('');
      try {
        phone = normalisePhone($('#ph').value); if (!phone) throw new Error('Enter a valid 10-digit Indian mobile number');
        if (su && $('#nm').value.trim().length < 2) throw new Error('Enter your full name');
        if (!su) return await go(undefined); // login: mobile number only
        $('#f1').hidden = true; $('#f2').hidden = false; $('#otp').focus();
      } catch (x) { er(x.message); } };
    $('#f2').onsubmit = async e => { e.preventDefault(); er(''); try { await go($('#otp').value.trim()); } catch (x) { er(x.message); } };
  };
  draw();
}
function emailForm(panel, role) {
  panel.innerHTML = `<form id="ef"><label>Email<input type="email" id="em" autocomplete="username" required></label><label>Password<input type="password" id="pw" autocomplete="current-password" required></label><button class="btn">Log in</button></form>
  ${role === 'owner' ? `<p class="sm">New owner? <a href="${P('owner-register')}">Register here</a></p>` : ''}<p class="err" id="er"></p>`;
  $('#ef').onsubmit = async e => { e.preventDefault(); $('#er').textContent = '';
    try { const { error } = await db.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value }); if (error) throw error; await finish(role); } catch (x) { $('#er').textContent = x.message; } };
}
export function initLogin() {
  renderNav(); $('#app').innerHTML = '<div class="card auth"><h1>Log in</h1><div id="lt"></div></div>';
  const roles = { Customer: 'customer', Owner: 'owner', Attendant: 'attendant', Admin: 'admin' };
  tabs($('#lt'), Object.keys(roles), (n, panel) => n === 'Customer' ? customerForm(panel) : emailForm(panel, roles[n]));
}
export function initOwnerRegister() {
  renderNav();
  $('#app').innerHTML = `<div class="card auth"><h1>Register as a parking owner</h1><form id="rf"><label>Full name<input id="nm" required></label><label>Email<input type="email" id="em" required></label><label>Password (min 8 characters)<input type="password" id="pw" minlength="8" required></label><button class="btn">Create owner account</button></form><p class="err" id="er"></p><p class="sm">Already registered? <a href="${P('login')}">Log in</a>. Listings are reviewed by an admin before going live.</p></div>`;
  $('#rf').onsubmit = async e => { e.preventDefault(); const er = $('#er'); er.textContent = '';
    try {
      const { data, error } = await db.auth.signUp({ email: $('#em').value.trim(), password: $('#pw').value, options: { data: { full_name: $('#nm').value.trim(), signup_role: 'owner' } } });
      if (error) throw error;
      if (!data.session) { er.textContent = 'Check your email to confirm your account, then log in as Owner.'; return; }
      await rpc('register_owner', { p_name: $('#nm').value.trim() }); location.href = P('owner');
    } catch (x) { er.textContent = esc(x.message); } };
}
