/* Restaurant board – whole app in one file. Plain JS, no build step.
   Routes (hash based):  #/  feed · #/post/<id> · #/new · #/edit/<id> · #/login · #/signup · #/admin */
(() => {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  const appEl = document.getElementById('app');
  const navEl = document.getElementById('nav');
  const msgEl = document.getElementById('message');

  const APP_NAME = cfg.APP_NAME || 'Restaurant board';
  document.title = APP_NAME;
  document.getElementById('brand').textContent = APP_NAME;

  const configured =
    cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('YOUR_') &&
    cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_PUBLISHABLE_KEY.includes('YOUR_');

  if (!configured || !window.supabase) {
    appEl.innerHTML = `<div class="card"><h2>Not connected yet</h2>
      <p>Put the Supabase project URL and publishable key into <code>config.js</code>, then reload.</p></div>`;
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY);

  // ---------- constants ----------
  const BUCKET = 'post-photos';
  const MAX_PHOTOS = 4;
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const LIMITS = { name: 120, address: 200, comment: 1000, reason: 500, displayName: 40 };
  const POST_SELECT =
    'id, user_id, name, address, photo_paths, created_at, ' +
    'author:profiles!posts_user_id_fkey(display_name), votes(value, user_id), comments(count)';

  const state = { user: null, profile: null };
  let flashNext = null;      // message to show after the next navigation
  let authBusy = false;      // true while login/signup/logout runs here
  let renderToken = 0;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isAdmin = () => !!state.profile?.is_admin;
  const photoUrl = (path) => sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const scoreOf = (votes) => (votes || []).reduce((s, v) => s + v.value, 0);
  const myVote = (votes) =>
    state.user ? ((votes || []).find((v) => v.user_id === state.user.id)?.value ?? 0) : 0;
  const newId = () => (window.crypto?.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function timeAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return new Date(iso).toLocaleDateString();
  }

  function showMessage(text, kind = 'error') {
    msgEl.textContent = text || '';
    msgEl.className = `message ${kind}`;
    msgEl.hidden = !text;
    if (text) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function friendlyError(err) {
    console.error(err);
    const msg = err?.message || String(err);
    if (err?.code === '42501' || /row-level security/i.test(msg)) return 'Not allowed.';
    if (/rate limit/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
    return msg;
  }

  function navigate(hash, message) {
    if (message) flashNext = message;
    if (location.hash === hash) router(); else location.hash = hash;
  }

  const card = (inner, cls = '') => `<div class="card ${cls}">${inner}</div>`;
  const loginNeeded = () => card(`<p>Please log in first.</p>
    <a class="btn btn-primary" href="#/login">Log in</a> <a class="btn" href="#/signup">Sign up</a>`, 'center');

  // ---------- session ----------
  async function refreshSession() {
    const { data: { session } } = await sb.auth.getSession();
    state.user = session?.user ?? null;
    state.profile = null;
    if (state.user) {
      const { data, error } = await sb.from('profiles')
        .select('id, display_name, is_admin').eq('id', state.user.id).maybeSingle();
      if (error) console.error(error);
      state.profile = data;
    }
    renderNav();
  }

  function renderNav() {
    if (state.user) {
      navEl.innerHTML = `
        <a href="#/new" class="btn btn-primary btn-small">+ Post</a>
        ${isAdmin() ? '<a href="#/admin" class="btn btn-small">Reports</a>' : ''}
        <span class="who">${esc(state.profile?.display_name || state.user.email)}</span>
        <button class="btn btn-small" data-action="logout">Log out</button>`;
    } else {
      navEl.innerHTML = `
        <a href="#/login" class="btn btn-small">Log in</a>
        <a href="#/signup" class="btn btn-primary btn-small">Sign up</a>`;
    }
  }

  // Session changed in another tab, or expired.
  sb.auth.onAuthStateChange((_event, session) => {
    if (authBusy) return;
    const id = session?.user?.id ?? null;
    if (id !== (state.user?.id ?? null)) setTimeout(() => refreshSession().then(() => router(true)), 0);
  });

  // ---------- router ----------
  async function router(quiet = false) {
    const token = ++renderToken;
    if (flashNext) { showMessage(flashNext, 'success'); flashNext = null; }
    else if (!quiet) showMessage('');

    const [route = '', id] = (location.hash || '#/').slice(2).split('/');
    if (!quiet) appEl.innerHTML = '<p class="muted center">Loading…</p>';

    try {
      let html;
      switch (route) {
        case '':       html = await viewFeed(); break;
        case 'post':   html = await viewPost(id); break;
        case 'new':    html = state.user ? viewPostForm(null) : loginNeeded(); break;
        case 'edit':   html = state.user ? await viewEdit(id) : loginNeeded(); break;
        case 'login':  html = viewLogin(); break;
        case 'signup': html = viewSignup(); break;
        case 'admin':  html = await viewAdmin(); break;
        default:       html = card('<p>Page not found.</p><a class="btn" href="#/">Back to feed</a>', 'center');
      }
      if (token === renderToken) appEl.innerHTML = html;
    } catch (err) {
      if (token === renderToken) {
        appEl.innerHTML = card(`<p class="error-text">${esc(friendlyError(err))}</p>
          <a class="btn" href="#/">Back to feed</a>`);
      }
    }
  }

  // ---------- views ----------
  function voteBox(p) {
    const mine = myVote(p.votes);
    return `<div class="vote">
      <button class="vote-btn ${mine === 1 ? 'on' : ''}" data-action="vote" data-id="${esc(p.id)}"
        data-value="1" data-mine="${mine}" aria-label="Upvote">▲</button>
      <span class="score">${scoreOf(p.votes)}</span>
      <button class="vote-btn ${mine === -1 ? 'on down' : ''}" data-action="vote" data-id="${esc(p.id)}"
        data-value="-1" data-mine="${mine}" aria-label="Downvote">▼</button>
    </div>`;
  }

  function postCard(p) {
    const photo = p.photo_paths?.[0];
    const commentCount = p.comments?.[0]?.count ?? 0;
    return `<article class="card post-card">
      ${voteBox(p)}
      <a class="post-link" href="#/post/${esc(p.id)}">
        ${photo
          ? `<img class="thumb" src="${esc(photoUrl(photo))}" alt="" loading="lazy">`
          : '<div class="thumb thumb-empty" aria-hidden="true">🍽</div>'}
        <div class="post-text">
          <h3>${esc(p.name)}</h3>
          <p class="muted">${esc(p.address)}</p>
          <p class="meta">by ${esc(p.author?.display_name || 'user')} · ${timeAgo(p.created_at)} · 💬 ${commentCount}</p>
        </div>
      </a>
    </article>`;
  }

  async function viewFeed() {
    const { data, error } = await sb.from('posts').select(POST_SELECT)
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    if (!data.length) {
      return card(`<p>No places yet.</p>${state.user
        ? '<a class="btn btn-primary" href="#/new">Post the first one</a>'
        : '<a class="btn btn-primary" href="#/signup">Sign up to post</a>'}`, 'center');
    }
    return data.map(postCard).join('');
  }

  async function viewPost(id) {
    const { data: p, error } = await sb.from('posts').select(POST_SELECT).eq('id', id).maybeSingle();
    if (error && error.code !== '22P02') throw error;          // 22P02 = not a valid id
    if (!p) return card('<p>This post does not exist (or was removed).</p><a class="btn" href="#/">Back to feed</a>', 'center');

    const { data: comments, error: cErr } = await sb.from('comments')
      .select('id, body, created_at, author:profiles!comments_user_id_fkey(display_name)')
      .eq('post_id', p.id).order('created_at', { ascending: true });
    if (cErr) throw cErr;

    const mine = state.user?.id === p.user_id;
    const actions = [];
    if (mine) {
      actions.push(`<a class="btn btn-small" href="#/edit/${esc(p.id)}">Edit</a>`);
      actions.push(`<button class="btn btn-small btn-danger" data-action="delete-post" data-id="${esc(p.id)}">Delete</button>`);
    } else if (isAdmin()) {
      actions.push(`<button class="btn btn-small btn-danger" data-action="delete-post" data-id="${esc(p.id)}" data-admin="1">Remove (admin)</button>`);
    }
    if (state.user && !mine) {
      actions.push(`<button class="btn btn-small" data-action="report" data-id="${esc(p.id)}">Report</button>`);
    }

    const photos = (p.photo_paths || []).map((path) =>
      `<a href="${esc(photoUrl(path))}" target="_blank" rel="noopener"><img src="${esc(photoUrl(path))}" alt="Photo of ${esc(p.name)}" loading="lazy"></a>`
    ).join('');

    const commentList = comments.length
      ? comments.map((c) => `<li class="comment">
          <p>${esc(c.body)}</p>
          <p class="meta">${esc(c.author?.display_name || 'user')} · ${timeAgo(c.created_at)}</p>
        </li>`).join('')
      : '<li class="muted">No comments yet.</li>';

    const commentForm = state.user
      ? `<form class="comment-form" data-form="comment" data-id="${esc(p.id)}">
          <textarea name="body" rows="3" maxlength="${LIMITS.comment}" placeholder="Write a comment…" required></textarea>
          <button class="btn btn-primary" type="submit">Comment</button>
        </form>`
      : '<p class="muted"><a href="#/login">Log in</a> to comment, vote or report.</p>';

    return `<article class="card post-detail">
        <div class="post-head">
          ${voteBox(p)}
          <div>
            <h2>${esc(p.name)}</h2>
            <p class="muted">${esc(p.address)}</p>
            <p class="meta">by ${esc(p.author?.display_name || 'user')} · ${timeAgo(p.created_at)}</p>
          </div>
        </div>
        ${photos ? `<div class="gallery">${photos}</div>` : ''}
        ${actions.length ? `<div class="actions">${actions.join(' ')}</div>` : ''}
      </article>
      <section class="card">
        <h3>Comments (${comments.length})</h3>
        <ul class="comments">${commentList}</ul>
        ${commentForm}
      </section>`;
  }

  function viewPostForm(post) {
    const existing = (post?.photo_paths || []).map((path) => `
      <label class="photo-choice">
        <img src="${esc(photoUrl(path))}" alt="">
        <span><input type="checkbox" name="remove" value="${esc(path)}"> remove</span>
      </label>`).join('');

    return `<form class="card form" data-form="post" data-id="${esc(post?.id || '')}">
      <h2>${post ? 'Edit place' : 'Add a place'}</h2>
      <label>Name of the restaurant / cafe
        <input name="name" required maxlength="${LIMITS.name}" value="${esc(post?.name)}">
      </label>
      <label>Address
        <input name="address" required maxlength="${LIMITS.address}" value="${esc(post?.address)}">
      </label>
      ${existing ? `<div class="photo-choices">${existing}</div>` : ''}
      <label>Photos (optional, up to ${MAX_PHOTOS}, max 5 MB each)
        <input type="file" name="photos" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
      </label>
      <div class="actions">
        <button class="btn btn-primary" type="submit">${post ? 'Save' : 'Post'}</button>
        <a class="btn" href="${post ? `#/post/${esc(post.id)}` : '#/'}">Cancel</a>
      </div>
    </form>`;
  }

  async function viewEdit(id) {
    const { data: p, error } = await sb.from('posts')
      .select('id, user_id, name, address, photo_paths').eq('id', id).maybeSingle();
    if (error && error.code !== '22P02') throw error;
    if (!p) return card('<p>This post does not exist.</p><a class="btn" href="#/">Back to feed</a>', 'center');
    if (p.user_id !== state.user.id) return card('<p>You can only edit your own posts.</p>', 'center');
    return viewPostForm(p);
  }

  function viewLogin() {
    if (state.user) return card('<p>You are already logged in.</p><a class="btn" href="#/">Go to feed</a>', 'center');
    return `<form class="card form" data-form="login">
      <h2>Log in</h2>
      <label>Email <input type="email" name="email" required autocomplete="email"></label>
      <label>Password <input type="password" name="password" required autocomplete="current-password"></label>
      <div class="actions"><button class="btn btn-primary" type="submit">Log in</button></div>
      <p class="muted">No account? <a href="#/signup">Sign up</a></p>
    </form>`;
  }

  function viewSignup() {
    if (state.user) return card('<p>You are already logged in.</p><a class="btn" href="#/">Go to feed</a>', 'center');
    return `<form class="card form" data-form="signup">
      <h2>Sign up</h2>
      <label>Display name <input name="display_name" required maxlength="${LIMITS.displayName}" autocomplete="nickname"></label>
      <label>Email <input type="email" name="email" required autocomplete="email"></label>
      <label>Password (min 6 characters)
        <input type="password" name="password" required minlength="6" autocomplete="new-password">
      </label>
      <div class="actions"><button class="btn btn-primary" type="submit">Create account</button></div>
      <p class="muted">Have an account? <a href="#/login">Log in</a></p>
    </form>`;
  }

  async function viewAdmin() {
    if (!state.user) return loginNeeded();
    if (!isAdmin()) return card('<p>Admins only.</p>', 'center');

    const { data, error } = await sb.from('reports')
      .select('id, reason, created_at, post_id, post:posts!reports_post_id_fkey(id, name, address)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!data.length) return card('<h2>Reports</h2><p class="muted">No open reports.</p>');

    const groups = new Map();
    for (const r of data) {
      if (!groups.has(r.post_id)) groups.set(r.post_id, { post: r.post, reasons: [] });
      groups.get(r.post_id).reasons.push(r);
    }

    const items = [...groups.entries()].map(([postId, g]) => `
      <div class="card report">
        <h3><a href="#/post/${esc(postId)}">${esc(g.post?.name || '(deleted post)')}</a></h3>
        <p class="muted">${esc(g.post?.address || '')}</p>
        <p><strong>${g.reasons.length}</strong> report(s):</p>
        <ul>${g.reasons.map((r) => `<li>${esc(r.reason || '(no reason given)')} <span class="meta">· ${timeAgo(r.created_at)}</span></li>`).join('')}</ul>
        <div class="actions">
          <button class="btn btn-small btn-danger" data-action="delete-post" data-id="${esc(postId)}" data-admin="1">Remove post</button>
          <button class="btn btn-small" data-action="dismiss-reports" data-id="${esc(postId)}">Dismiss reports</button>
        </div>
      </div>`).join('');

    return `<h2 class="page-title">Reports</h2>${items}`;
  }

  // ---------- actions ----------
  async function uploadPhotos(files) {
    const paths = [];
    for (const file of files) {
      const ext = ((file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')) || 'jpg';
      const path = `${state.user.id}/${newId()}.${ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type });
      if (error) {
        if (paths.length) await sb.storage.from(BUCKET).remove(paths);
        throw error;
      }
      paths.push(path);
    }
    return paths;
  }

  async function submitPost(form) {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const address = String(fd.get('address') || '').trim();
    const files = fd.getAll('photos').filter((f) => f && f.size > 0);
    const removed = fd.getAll('remove').map(String);
    const editId = form.dataset.id;

    if (!name || !address) throw new Error('Name and address are required.');
    if (name.length > LIMITS.name || address.length > LIMITS.address) throw new Error('Name or address is too long.');
    for (const f of files) {
      if (!f.type.startsWith('image/')) throw new Error(`"${f.name}" is not an image.`);
      if (f.size > MAX_PHOTO_BYTES) throw new Error(`"${f.name}" is larger than 5 MB.`);
    }

    let existing = [];
    if (editId) {
      const { data, error } = await sb.from('posts').select('photo_paths').eq('id', editId).single();
      if (error) throw error;
      existing = data.photo_paths || [];
    }
    const kept = existing.filter((p) => !removed.includes(p));
    if (kept.length + files.length > MAX_PHOTOS) throw new Error(`Max ${MAX_PHOTOS} photos per post.`);

    const uploaded = await uploadPhotos(files);
    const photo_paths = [...kept, ...uploaded];

    if (editId) {
      const { data, error } = await sb.from('posts')
        .update({ name, address, photo_paths }).eq('id', editId).select('id');
      if (error || !data?.length) {
        if (uploaded.length) await sb.storage.from(BUCKET).remove(uploaded);
        if (error) throw error;
        throw new Error('Not allowed: you can only edit your own posts.');
      }
      const toDelete = removed.filter((p) => existing.includes(p));
      if (toDelete.length) await sb.storage.from(BUCKET).remove(toDelete);
      navigate(`#/post/${editId}`, 'Saved.');
    } else {
      const { data, error } = await sb.from('posts')
        .insert({ user_id: state.user.id, name, address, photo_paths }).select('id').single();
      if (error) {
        if (uploaded.length) await sb.storage.from(BUCKET).remove(uploaded);
        throw error;
      }
      navigate(`#/post/${data.id}`, 'Posted!');
    }
  }

  async function deletePost(id, asAdmin) {
    const question = asAdmin
      ? 'Remove this post as admin? This cannot be undone.'
      : 'Delete your post? This cannot be undone.';
    if (!confirm(question)) return;

    const { data: p } = await sb.from('posts').select('photo_paths').eq('id', id).maybeSingle();
    const { data, error } = await sb.from('posts').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('Not allowed: you can only delete your own posts.');
    if (p?.photo_paths?.length) await sb.storage.from(BUCKET).remove(p.photo_paths);

    const backTo = location.hash === '#/admin' ? '#/admin' : '#/';
    navigate(backTo, asAdmin ? 'Post removed.' : 'Post deleted.');
  }

  async function vote(postId, value, mine) {
    if (!state.user) return navigate('#/login');
    const match = { post_id: postId, user_id: state.user.id };
    let res;
    if (mine === value) res = await sb.from('votes').delete().match(match);          // click again = undo
    else if (mine === 0) res = await sb.from('votes').insert({ ...match, value });    // first vote
    else res = await sb.from('votes').update({ value }).match(match);                // switch up <-> down
    if (res.error) throw res.error;
    await router(true);
  }

  async function submitComment(form) {
    const body = String(new FormData(form).get('body') || '').trim();
    if (!body) throw new Error('Comment is empty.');
    if (body.length > LIMITS.comment) throw new Error(`Comment is longer than ${LIMITS.comment} characters.`);
    const { error } = await sb.from('comments')
      .insert({ post_id: form.dataset.id, user_id: state.user.id, body });
    if (error) throw error;
    await router(true);
  }

  async function report(postId) {
    const reason = prompt('Why are you reporting this post? (optional)');
    if (reason === null) return;  // cancelled
    const { error } = await sb.from('reports')
      .insert({ post_id: postId, user_id: state.user.id, reason: reason.trim().slice(0, LIMITS.reason) });
    if (error?.code === '23505') return showMessage('You already reported this post.', 'info');
    if (error) throw error;
    showMessage('Reported. An admin will take a look.', 'success');
  }

  async function dismissReports(postId) {
    const { data, error } = await sb.from('reports').delete().eq('post_id', postId).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('Not allowed.');
    navigate('#/admin', 'Reports dismissed.');
  }

  async function withAuth(fn) {
    authBusy = true;
    try { await fn(); } finally { authBusy = false; }
  }

  async function submitLogin(form) {
    const fd = new FormData(form);
    await withAuth(async () => {
      const { error } = await sb.auth.signInWithPassword({
        email: String(fd.get('email')).trim(), password: String(fd.get('password')),
      });
      if (error) throw error;
      await refreshSession();
    });
    navigate('#/', 'Welcome back!');
  }

  async function submitSignup(form) {
    const fd = new FormData(form);
    let needsConfirm = false;
    await withAuth(async () => {
      const { data, error } = await sb.auth.signUp({
        email: String(fd.get('email')).trim(),
        password: String(fd.get('password')),
        options: { data: { display_name: String(fd.get('display_name')).trim().slice(0, LIMITS.displayName) } },
      });
      if (error) throw error;
      needsConfirm = !data.session;
      await refreshSession();
    });
    if (needsConfirm) navigate('#/login', 'Account created. Check your email to confirm it, then log in.');
    else navigate('#/', 'Welcome!');
  }

  async function logout() {
    await withAuth(async () => {
      await sb.auth.signOut();
      await refreshSession();
    });
    navigate('#/', 'Logged out.');
  }

  // ---------- event wiring ----------
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    e.preventDefault();
    btn.disabled = true;                       // stops double-clicks
    const { action, id } = btn.dataset;
    try {
      if (action === 'logout') await logout();
      else if (action === 'vote') await vote(id, Number(btn.dataset.value), Number(btn.dataset.mine));
      else if (action === 'delete-post') await deletePost(id, btn.dataset.admin === '1');
      else if (action === 'report') await report(id);
      else if (action === 'dismiss-reports') await dismissReports(id);
    } catch (err) {
      showMessage(friendlyError(err));
    } finally {
      btn.disabled = false;
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.busy === '1') return;     // stops double submits
    const submitBtn = form.querySelector('[type="submit"]');
    const label = submitBtn?.textContent;
    form.dataset.busy = '1';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Please wait…'; }
    try {
      const kind = form.dataset.form;
      if (kind === 'post') await submitPost(form);
      else if (kind === 'comment') await submitComment(form);
      else if (kind === 'login') await submitLogin(form);
      else if (kind === 'signup') await submitSignup(form);
    } catch (err) {
      showMessage(friendlyError(err));
    } finally {
      form.dataset.busy = '';
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = label; }
    }
  });

  window.addEventListener('hashchange', () => router());

  // ---------- start ----------
  refreshSession().then(() => router()).catch((err) => showMessage(friendlyError(err)));
})();
