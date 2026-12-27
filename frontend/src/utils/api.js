const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001';
const TOKEN_KEY = 'crew-reports-token';

let onLoginNeeded = () => {};
export const setLoginNeededHandler = (handler) => { onLoginNeeded = handler; };

export const hasToken = () => Boolean(sessionStorage.getItem(TOKEN_KEY));

/** Log in and keep the token for this browser tab. Throws an Error with a message to show. */
export async function login(password) {
  let response;
  try {
    response = await fetch(`${API_URL}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  } catch {
    throw new Error('Could not reach the server. Please try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Login failed. Please try again.');
  sessionStorage.setItem(TOKEN_KEY, data.token);
}

/** fetch() with the login token. Asks for the password again if the session has ended. */
export async function apiFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${sessionStorage.getItem(TOKEN_KEY) || ''}` },
  });
  if (response.status === 401) onLoginNeeded();
  return response;
}
