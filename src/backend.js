import { Client } from '@gradio/client';

export function validateBackendUrl(value) {
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a complete HTTPS Gradio URL.'); }
  const allowed = url.hostname.endsWith('.gradio.live') || url.hostname.endsWith('.hf.space');
  if (url.protocol !== 'https:' || !allowed || url.username || url.password || url.port) {
    throw new Error('Use a public HTTPS link ending in gradio.live or hf.space, without credentials.');
  }
  if (url.pathname !== '/' || url.search || url.hash) throw new Error('Paste the base app URL only, without a path, query, or # section.');
  return url.origin;
}

export async function connectBackend(url, endpoint) {
  const client = await Client.connect(validateBackendUrl(url), { events: ['data', 'status'] });
  const api = await client.view_api();
  if (!api.named_endpoints?.[endpoint]) {
    client.close();
    throw new Error(`This app does not expose ${endpoint}. Use the link from your Roamio deployment cell.`);
  }
  return client;
}

export function cleanAnswer(data) {
  const answer = data?.[0];
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('The server returned an empty answer. Please try again.');
  if (/^(Roamio could not complete this request|This request took too long|The notebook event loop is not running)/i.test(answer)) throw new Error(answer);
  return answer.trim();
}
