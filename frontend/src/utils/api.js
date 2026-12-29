// Session handling for the crew report API. The password is checked by the server,
// which returns a token that every later request must carry.

const TOKEN_KEY = 'crew-reports-token';

export const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';

export function isSignedIn() {
  return Boolean(sessionStorage.getItem(TOKEN_KEY));
}

export function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export async function signIn(password) {
  let response;
  try {
    response = await fetch(`${apiUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  } catch (err) {
    return { ok: false, message: 'Could not reach the server. Check the connection and try again.' };
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.token) {
    return { ok: false, message: data.message || 'Incorrect password' };
  }
  sessionStorage.setItem(TOKEN_KEY, data.token);
  return { ok: true };
}

// Use in place of fetch for every API call. Sends the session token, and returns
// to the sign-in screen if the session has ended.
export async function apiFetch(url, options = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    signOut();
    window.location.reload();
  }
  return response;
}
