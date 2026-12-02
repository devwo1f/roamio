const KEY = 'roamio.journeys.v1';
export function readJourneys() {
  try {
    const items = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(items)) return [];
    return items.filter(item => item && typeof item.id === 'string' && typeof item.title === 'string' && Array.isArray(item.messages))
      .slice(0, 30).map(item => ({ ...item, messages: item.messages.filter(m => m && ['user','assistant','error'].includes(m.role) && typeof m.text === 'string').slice(-80) }));
  } catch { return []; }
}
export function saveJourneys(journeys) {
  try { localStorage.setItem(KEY, JSON.stringify(journeys.slice(0, 30).map(j => ({ ...j, messages: j.messages.slice(-80) })))); return true; }
  catch { return false; }
}
export function readConnection() { try { return localStorage.getItem('roamio.backend.v1') || ''; } catch { return ''; } }
export function saveConnection(url) { try { localStorage.setItem('roamio.backend.v1', url); } catch { /* The connection still works without storage. */ } }
