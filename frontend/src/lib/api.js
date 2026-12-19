const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 28000;

export async function requestLocalApi(path, body) {
  return apiRequest(path, body === undefined ? 'GET' : 'POST', body);
}

async function putLocalApi(path, body) {
  return apiRequest(path, 'PUT', body);
}

async function apiRequest(path, method, body) {
  if (!API_BASE_URL) {
    throw new Error('VITE_API_BASE_URL is not set.');
  }

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (response.ok || response.status === 409) return payload;
      const error = new Error(payload.error || `Local Lambda request failed (${response.status}).`);
      if (response.status < 500 && response.status !== 408 && response.status !== 429) throw error;
      lastError = error;
    } catch (error) {
      if (error.name !== 'AbortError' && error.name !== 'TypeError' && error.message !== 'Failed to fetch') {
        throw error;
      }
      lastError = new Error(error.name === 'AbortError'
        ? `Request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : 'Could not connect to the local SAM API.');
    } finally {
      clearTimeout(timeout);
    }

    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Local Lambda request failed after one retry: ${lastError?.message || 'unknown error'}`);
}

export async function solveWithLocalLambda(state, compareFromScratch = false) {
  let eventId = state.event?.api_event_id;
  if (!eventId) {
    const created = await requestLocalApi('/events', { name: state.event?.name || 'Wedding seating' });
    if (!created.event_id) throw new Error(created.error || 'Local API did not return an event ID.');
    eventId = created.event_id;
  }

  const eventPath = `/events/${encodeURIComponent(eventId)}`;
  const tables = await putLocalApi(`${eventPath}/tables`, { tables: state.tables });
  if (!tables.ok) throw new Error(tables.error || 'Could not save tables to DynamoDB Local.');
  const guests = await putLocalApi(`${eventPath}/guests`, { guests: state.guests });
  if (!guests.ok) throw new Error(guests.error || 'Could not save guests to DynamoDB Local.');

  const response = await requestLocalApi(`${eventPath}/solve`, {
    seed: 42,
    compare_from_scratch: compareFromScratch,
  });
  if (!response.plan) throw new Error(response.error || 'Local API did not return a seating plan.');

  return {
    eventId,
    plan: response.plan,
    comparison: response.comparison || null,
  };
}
