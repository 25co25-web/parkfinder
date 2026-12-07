import { db, $, esc, fd, toast, modal, uploadPhoto, empty } from './app.js';
export const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
export const reviewHtml = r => `<div class="card"><div class="row sb"><b>${stars(r.rating)}</b><span class="muted sm">${fd(r.created_at)}</span></div>${r.comment ? `<p>${esc(r.comment)}</p>` : ''}${r.photo_url ? `<img src="${esc(r.photo_url)}" alt="Review photo" style="max-height:140px;border-radius:10px">` : ''}</div>`;
export async function renderReviews(parkingId, el) {
  const { data, error } = await db.from('reviews').select('*').eq('parking_id', parkingId).eq('hidden', false).order('created_at', { ascending: false });
  if (error) { el.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  el.innerHTML = data.length ? data.map(reviewHtml).join('') : empty('No reviews yet', 'Reviews appear after completed bookings.');
}
// Create or edit the signed-in customer's review for a completed booking.
export function reviewForm(booking, existing, done) {
  const d = modal(`<h2>${existing ? 'Edit' : 'Rate'} your stay</h2><form id="rv"><label>Rating<select name="rating">${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${existing?.rating === n ? 'selected' : ''}>${n} star${n > 1 ? 's' : ''}</option>`).join('')}</select></label><label>Comment (optional)<textarea name="comment" rows="3" maxlength="600">${esc(existing?.comment || '')}</textarea></label><label>Photo (optional)<input type="file" name="photo" accept="image/*"></label><button class="btn">Save review</button><p class="err" id="re"></p></form>`);
  $('#rv', d).onsubmit = async e => {
    e.preventDefault(); const f = e.target, btn = $('button', f); btn.disabled = true;
    try {
      let url = existing?.photo_url || null; if (f.elements.photo.files[0]) url = await uploadPhoto(f.elements.photo.files[0]);
      const row = { rating: +f.elements.rating.value, comment: f.elements.comment.value.trim() || null, photo_url: url };
      if (existing) { const { error } = await db.from('reviews').update(row).eq('id', existing.id); if (error) throw error; }
      else { const { data: { user } } = await db.auth.getUser(); const { error } = await db.from('reviews').insert({ ...row, booking_id: booking.id, parking_id: booking.parking_id, user_id: user.id }); if (error) throw error; }
      d.close(); d.remove(); toast('Review saved'); done();
    } catch (x) { $('#re', d).textContent = x.message; btn.disabled = false; }
  };
}
