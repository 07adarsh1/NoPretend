import http from 'node:http';

const SYNTHETIC_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const state = {
  profile: {
    name: 'Initial User',
    bio: 'Initial Bio'
  },
  uploadedFile: null,
  validUserEmail: process.env.NOPRETEND_TEST_EMAIL || 'nopretend-test@example.invalid',
  validUserPassword: process.env.NOPRETEND_TEST_PASSWORD || 'synthetic-test-password'
};

export function createRealityMapAppServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    // JSON API endpoints
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const ok =
        body.email === state.validUserEmail && body.password === state.validUserPassword;
      res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          authenticated: ok,
          user: ok ? { id: 'usr_test', email: body.email } : null
        })
      );
      return;
    }

    if (pathname === '/api/auth/mock-login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'x-nopretend-mock': 'true'
      });
      res.end(
        JSON.stringify({
          token: 'mock-jwt-token-demo',
          isMock: true,
          user: { id: 'mock_1', email: body.email || 'mock@example.com' }
        })
      );
      return;
    }

    if (pathname === '/api/profile' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ profile: state.profile }));
      return;
    }

    if (pathname === '/api/profile' && req.method === 'PATCH') {
      const body = await readJsonBody(req);
      state.profile = {
        name: typeof body.name === 'string' && body.name ? body.name : state.profile.name,
        bio: typeof body.bio === 'string' && body.bio ? body.bio : state.profile.bio
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ profile: state.profile }));
      return;
    }

    if (pathname === '/api/upload' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ uploadedFile: state.uploadedFile }));
      return;
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      await readRawBody(req);
      state.uploadedFile = '/uploads/synthetic-avatar.png';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ uploadedFile: state.uploadedFile }));
      return;
    }

    if (pathname === '/uploads/synthetic-avatar.png' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(SYNTHETIC_PNG_BYTES);
      return;
    }

    if (pathname === '/sw.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(`
        self.addEventListener('install', () => self.skipWaiting());
        self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
        self.addEventListener('fetch', (event) => {
          if (event.request.url.includes('/api/sw-data')) {
            event.respondWith(
              new Response(JSON.stringify({ source: 'service-worker' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              })
            );
          }
        });
      `);
      return;
    }

    if (pathname === '/api/sw-data' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ source: 'origin-fallback' }));
      return;
    }

    // HTML routes
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

    if (pathname === '/') {
      res.end(
        renderPage(
          'Reality Map App',
          `<h1>Reality Map Demo</h1>
           <nav>
             <a href="/login">Login</a>
             <a href="/mock-login">Mock Login</a>
             <a href="/profile">Profile Update</a>
             <a href="/profile-draft">Profile Draft</a>
             <a href="/local-notes">Local Notes</a>
             <a href="/upload">File Upload</a>
             <a href="/upload-real">Persisted Upload</a>
             <a href="/checkout">Checkout</a>
             <a href="/dashboard">Dashboard Analytics</a>
             <a href="/sw-demo">Service Worker Demo</a>
           </nav>`
        )
      );
      return;
    }

    if (pathname === '/login') {
      res.end(
        renderPage(
          'Sign In',
          `<h1>Sign In</h1>
           <form id="login-form">
             <input type="email" aria-label="Email" name="email" placeholder="Email" />
             <input type="password" aria-label="Password" name="password" placeholder="Password" />
             <button type="submit">Sign In</button>
           </form>
           <p id="status"></p>
           <script>
             document.getElementById('login-form').addEventListener('submit', async (e) => {
               e.preventDefault();
               const email = e.target.email.value;
               const password = e.target.password.value;
               const r = await fetch('/api/auth/login', {
                 method: 'POST',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ email, password })
               });
               const data = await r.json();
               document.getElementById('status').textContent = data.authenticated ? 'Authenticated' : 'Failed';
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/mock-login') {
      res.end(
        renderPage(
          'Mock Auth',
          `<h1>Mock Auth</h1>
           <form id="mock-form">
             <input type="email" aria-label="Mock Email" name="email" />
             <input type="password" aria-label="Mock Password" name="password" />
             <button type="submit">Mock Sign In</button>
           </form>
           <p id="status"></p>
           <script>
             document.getElementById('mock-form').addEventListener('submit', async (e) => {
               e.preventDefault();
               const r = await fetch('/api/auth/mock-login', {
                 method: 'POST',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ email: e.target.email.value, password: e.target.password.value })
               });
               await r.json();
               document.getElementById('status').textContent = 'Mock Signed In';
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/profile') {
      res.end(
        renderPage(
          'Profile Update',
          `<h1>Profile Update</h1>
           <form id="profile-form">
             <input type="text" aria-label="Name" name="name" value="${escapeHtml(state.profile.name)}" />
             <textarea aria-label="Bio" name="bio">${escapeHtml(state.profile.bio)}</textarea>
             <button type="submit">Update Profile</button>
           </form>
           <p id="saved-name">${escapeHtml(state.profile.name)}</p>
           <p id="saved-bio">${escapeHtml(state.profile.bio)}</p>
           <script>
             fetch('/api/profile').then(r => r.json()).then(data => {
               if (data.profile) {
                 document.getElementById('saved-name').textContent = data.profile.name;
                 document.getElementById('saved-bio').textContent = data.profile.bio;
               }
             });
             document.getElementById('profile-form').addEventListener('submit', async (e) => {
               e.preventDefault();
               const name = e.target.name.value;
               const bio = e.target.bio.value;
               const r = await fetch('/api/profile', {
                 method: 'PATCH',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ name, bio })
               });
               const data = await r.json();
               document.getElementById('saved-name').textContent = data.profile.name;
               document.getElementById('saved-bio').textContent = data.profile.bio;
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/profile-draft') {
      res.end(
        renderPage(
          'Profile Draft (Non-Persisting)',
          `<h1>Profile Draft (Non-Persisting)</h1>
           <form id="draft-form">
             <label for="draft-bio">Draft Bio</label>
             <input id="draft-bio" aria-label="Draft Bio" placeholder="Enter draft bio" value="Initial static bio" />
             <button type="submit">Save Draft Profile</button>
           </form>
           <p id="draft-output"></p>
           <script>
             document.getElementById('draft-form').addEventListener('submit', (e) => {
               e.preventDefault();
               document.getElementById('draft-output').textContent = document.getElementById('draft-bio').value;
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/local-notes') {
      res.end(
        renderPage(
          'Local Notes (localStorage only)',
          `<h1>Local Notes (localStorage only)</h1>
           <form id="local-notes-form">
             <input type="text" aria-label="Local Note" name="note" />
             <button type="submit">Save Local Note</button>
           </form>
           <p id="saved-local-note"></p>
           <script>
             const out = document.getElementById('saved-local-note');
             out.textContent = localStorage.getItem('nopretend_local_note') || '';
             document.getElementById('local-notes-form').addEventListener('submit', (e) => {
               e.preventDefault();
               const val = e.target.note.value;
               localStorage.setItem('nopretend_local_note', val);
               out.textContent = val;
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/upload') {
      res.end(
        renderPage(
          'File Upload',
          `<h1>File Upload</h1>
           <input id="avatar-input" type="file" accept="image/*" />
           <div id="preview"></div>
           <script>
             document.getElementById('avatar-input').addEventListener('change', (e) => {
               const file = e.target.files && e.target.files[0];
               if (!file) return;
               const url = URL.createObjectURL(file);
               document.getElementById('preview').innerHTML = '<img src="' + url + '" alt="Avatar preview" />';
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/upload-real') {
      res.end(
        renderPage(
          'Persisted Upload',
          `<h1>Persisted Upload</h1>
           <input id="real-upload-input" type="file" accept="image/*" />
           <div id="uploaded-preview"></div>
           <script>
             const container = document.getElementById('uploaded-preview');
             fetch('/api/upload').then(r => r.json()).then(d => {
               if (d.uploadedFile) {
                 container.innerHTML = '<img src="' + d.uploadedFile + '" alt="Uploaded asset" />';
               }
             });
             document.getElementById('real-upload-input').addEventListener('change', async (e) => {
               const file = e.target.files && e.target.files[0];
               if (!file) return;
               const fd = new FormData();
               fd.append('avatar', file);
               const r = await fetch('/api/upload', { method: 'POST', body: fd });
               const d = await r.json();
               if (d.uploadedFile) {
                 container.innerHTML = '<img src="' + d.uploadedFile + '" alt="Uploaded asset" />';
               }
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/checkout') {
      res.end(
        renderPage(
          'Checkout',
          `<h1>Checkout</h1>
           <form id="checkout-form">
             <button type="submit">Pay $49.00</button>
           </form>
           <p id="tx"></p>
           <script>
             document.getElementById('checkout-form').addEventListener('submit', (e) => {
               e.preventDefault();
               setTimeout(() => {
                 document.getElementById('tx').textContent = 'Order confirmed: TXN-' + Date.now();
               }, 300);
             });
           </script>`
        )
      );
      return;
    }

    if (pathname === '/dashboard') {
      res.end(
        renderPage(
          'Dashboard Analytics',
          `<h1>Dashboard Analytics</h1>
           <div><span>Total Revenue</span> <strong>$64,120</strong></div>
           <div><span>Active Users</span> <strong>2,940</strong></div>`
        )
      );
      return;
    }

    if (pathname === '/sw-demo') {
      res.end(
        renderPage(
          'Service Worker Mock Demo',
          `<h1>Service Worker Mock Demo</h1>
           <p id="sw-status"></p>
           <script>
             (async () => {
               if ('serviceWorker' in navigator) {
                 await navigator.serviceWorker.register('/sw.js');
                 await navigator.serviceWorker.ready;
                 if (!navigator.serviceWorker.controller) {
                   await new Promise((resolve) => {
                     navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
                   });
                 }
               }
               const r = await fetch('/api/sw-data');
               const data = await r.json();
               document.getElementById('sw-status').textContent = data.source || '';
             })();
           </script>`
        )
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
}

function renderPage(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title></head><body>${body}</body></html>`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readJsonBody(req) {
  const raw = await readRawBody(req);
  return raw ? JSON.parse(raw) : {};
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('server.mjs')
) {
  const port = Number.parseInt(process.env.PORT || '4173', 10);
  const server = createRealityMapAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Reality map fixture server listening at http://127.0.0.1:${port}`);
  });
}
