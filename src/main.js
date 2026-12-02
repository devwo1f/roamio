import './style.css';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { hydrateIcons, icon } from './icons.js';
import { connectBackend, validateBackendUrl, cleanAnswer } from './backend.js';
import { readJourneys, saveJourneys, readConnection, saveConnection } from './storage.js';

const $ = selector => document.querySelector(selector);
hydrateIcons();
const prompts = {
  budget: 'Our whole group has 600 USD, including 200 USD of fixed group costs. For 2 travelers over 3 days, calculate the remaining budget, daily group limit, and daily per-person limit.',
  trip: 'Help me plan a relaxed trip with museums, parks, and no more than two main activities a day. Ask me for the destination, dates, travelers, and budget details you need before planning.',
  weather: 'Check Boston weather at latitude 42.3601, longitude -71.0589 for 3 days starting today. Keep temperatures in Celsius. Would outdoor activities need a rain backup?',
};
let config = { backendUrl: '', endpoint: '/p5_demo_reply' };
let backendUrl = readConnection();
let journeys = readJourneys();
let activeId = crypto.randomUUID();
let connection = 'connecting';
let busy = false;
let activeJob = null;
let timer = null;
let toastTimer;
let connectionAttempt = 0;
const clients = new Map();
const draftTexts = new Map();
let visitorName = '';
let nameAsked = false;
try {
  const profile = JSON.parse(localStorage.getItem('roamio.profile.v1') || 'null');
  if (profile && typeof profile.name === 'string') { visitorName = profile.name.trim().slice(0, 40); nameAsked = true; }
} catch { /* A missing or invalid profile simply shows the welcome prompt. */ }

function renderGreeting() {
  $('#greeting').textContent = `Hello, ${visitorName || 'traveler'}.`;
  $('#name-open span:last-child').textContent = visitorName ? 'Change name' : 'Your name';
}
function saveName(name) {
  visitorName = name;
  nameAsked = true;
  try { localStorage.setItem('roamio.profile.v1', JSON.stringify({ name })); }
  catch { toast('Your greeting is set for this visit. Browser storage is unavailable.'); }
  renderGreeting();
}

function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 5000);
}
function persist() {
  if (!saveJourneys(journeys)) toast('Browser storage is full or unavailable. Use Save conversation to keep a copy.');
}
function setConnection(state) {
  connection = state;
  const label = { connected: 'Ready to explore', connecting: 'Connecting…', offline: 'Server offline' }[state];
  document.querySelectorAll('[data-connection-label]').forEach(el => { el.textContent = label; });
  document.querySelectorAll('[data-connection-dot]').forEach(el => { el.dataset.state = state; });
  $('#offline-notice').hidden = state !== 'offline';
}
function currentJourney() { return journeys.find(j => j.id === activeId); }
function scrollToEnd() { $('#composer-area').scrollIntoView({ behavior: 'smooth', block: 'end' }); }
function renderHistory() {
  $('#history').replaceChildren();
  if (!journeys.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'Your next adventure starts here. Saved journeys will appear as you go.';
    $('#history').append(empty);
  }
  for (const journey of journeys) {
    const button = document.createElement('button');
    button.innerHTML = icon('chat');
    const title = document.createElement('span');
    title.textContent = journey.title;
    button.append(title);
    button.title = journey.title;
    button.setAttribute('aria-current', String(journey.id === activeId));
    button.disabled = busy;
    button.addEventListener('click', () => selectJourney(journey.id));
    $('#history').append(button);
  }
  $('#clear-history').disabled = busy || journeys.length === 0;
}
function markdown(text) {
  const html = DOMPurify.sanitize(marked.parse(text), {
    FORBID_TAGS: ['img', 'video', 'audio', 'iframe', 'style', 'form', 'input', 'button'],
    FORBID_ATTR: ['style', 'id', 'name'],
  });
  const box = document.createElement('div');
  box.innerHTML = html;
  box.querySelectorAll('a').forEach(link => {
    const href = link.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(href)) link.removeAttribute('href');
    else { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
  });
  return box;
}
function renderMessages() {
  const journey = currentJourney();
  const hasMessages = Boolean(journey?.messages.length);
  $('#welcome').hidden = hasMessages;
  $('#conversation').hidden = !hasMessages;
  $('#starters').hidden = hasMessages;
  $('#main').classList.toggle('chat-mode', hasMessages);
  $('#messages').replaceChildren();
  if (!hasMessages) return;
  $('#conversation-title').textContent = journey.title;
  for (const message of journey.messages) {
    const article = document.createElement('article');
    article.className = `message message-${message.role}`;
    const label = document.createElement('div');
    label.className = 'message-label';
    if (message.role === 'assistant') label.innerHTML = '<img src="./favicon.svg" alt=""/> Roamio';
    else label.textContent = message.role === 'user' ? 'YOU' : 'REQUEST UPDATE';
    const body = message.role === 'assistant' ? markdown(message.text) : document.createElement('div');
    if (message.role !== 'assistant') body.textContent = message.text;
    body.className = 'message-body';
    article.append(label, body);
    if (message.role === 'assistant') {
      const actions = document.createElement('div');
      actions.className = 'message-actions';
      const copy = document.createElement('button');
      copy.className = 'text-button';
      copy.innerHTML = `${icon('copy')} Copy answer`;
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(message.text); toast('Answer copied.'); }
        catch { toast('Copy is unavailable. Select the answer text to copy it.'); }
      });
      actions.append(copy);
      article.append(actions);
    }
    if (message.role === 'error' && message.prompt) {
      const retry = document.createElement('button');
      retry.className = 'text-button';
      retry.textContent = 'Put request back in the planner';
      retry.disabled = busy;
      retry.addEventListener('click', () => fillPrompt(message.prompt));
      article.append(retry);
    }
    $('#messages').append(article);
  }
}
function closeMenu() {
  $('#sidebar').classList.remove('open');
  $('#sidebar-shade').classList.remove('open');
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
  $('#sidebar').inert = matchMedia('(max-width: 900px)').matches;
}
async function selectJourney(id) {
  if (busy) return;
  draftTexts.set(activeId, $('#request').value);
  activeId = id;
  $('#request').value = draftTexts.get(id) || '';
  renderMessages();
  renderHistory();
  closeMenu();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (clients.has(activeId)) { ++connectionAttempt; setConnection('connected'); }
  else await establishConnection(backendUrl).catch(() => {});
}
function fillPrompt(text) {
  if (busy) return;
  $('#request').value = text;
  $('#request').focus({ preventScroll: true });
  $('#composer-area').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function setBusy(value) {
  busy = value;
  $('#send-button').disabled = value;
  $('#request').disabled = value;
  $('#new-journey').disabled = value;
  renderHistory();
}
async function establishConnection(url) {
  const attempt = ++connectionAttempt;
  const id = activeId;
  const validUrl = validateBackendUrl(url);
  setConnection('connecting');
  let timeoutId;
  let expired = false;
  const pending = connectBackend(validUrl, config.endpoint).then(client => {
    if (expired || attempt !== connectionAttempt || id !== activeId) { client.close(); throw new Error('Connection superseded.'); }
    return client;
  });
  try {
    const client = await Promise.race([
      pending,
      new Promise((_, reject) => { timeoutId = setTimeout(() => { expired = true; reject(new Error('The server did not respond. Check that Colab is running and the link is current.')); }, 25000); }),
    ]);
    clients.get(id)?.close();
    clients.set(id, client);
    backendUrl = validUrl;
    setConnection('connected');
    return client;
  } catch (error) {
    if (attempt === connectionAttempt) setConnection('offline');
    throw error;
  } finally { clearTimeout(timeoutId); }
}
function openConnection() {
  if (busy) { toast('Wait for this request or stop waiting before changing the connection.'); return; }
  $('#backend-url').value = backendUrl || config.backendUrl;
  $('#connection-error').hidden = true;
  $('#connection-dialog').showModal();
  closeMenu();
}
function createWorking() {
  const panel = document.createElement('div');
  panel.className = 'working';
  panel.id = 'working';
  panel.innerHTML = '<div class="working-head"><span class="pulse-dots" aria-hidden="true"><i></i><i></i><i></i></span><span id="working-label" role="status">Sending your request…</span><time id="elapsed">0:00</time></div><p id="working-help">Thoughtful plans take a little time. Roamio may need a few minutes.</p><button class="text-button" id="cancel-request">Stop waiting</button>';
  $('#messages').append(panel);
  const started = Date.now();
  timer = setInterval(() => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    $('#elapsed').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (seconds > 150) $('#working-help').textContent = 'Still waiting for the server. Longer plans and shared-server queues can take several minutes.';
  }, 1000);
}
async function sendRequest(event) {
  event.preventDefault();
  const prompt = $('#request').value.trim();
  if (!prompt || busy) return;
  if (connection !== 'connected' || !clients.has(activeId)) { openConnection(); return; }
  let journey = currentJourney();
  if (!journey) {
    journey = { id: activeId, title: prompt.length > 65 ? `${prompt.slice(0, 62)}…` : prompt, created: new Date().toISOString(), messages: [] };
    journeys.unshift(journey);
    journeys = journeys.slice(0, 30);
  }
  journey.messages.push({ role: 'user', text: prompt });
  $('#request').value = '';
  draftTexts.delete(activeId);
  setBusy(true);
  persist();
  renderMessages();
  createWorking();
  scrollToEnd();
  let timeoutId;
  let rejectWaiting;
  let stopped = false;
  const waitLimit = new Promise((_, reject) => {
    rejectWaiting = reject;
    timeoutId = setTimeout(() => reject(new Error('The request exceeded the waiting limit. The server may still be finishing it. Try again later.')), 660000);
  });
  $('#cancel-request').addEventListener('click', () => {
    stopped = true;
    rejectWaiting(new Error('You stopped waiting. A request already running on the server may still finish there.'));
  });
  try {
    activeJob = clients.get(activeId).submit(config.endpoint, { message: prompt });
    const readResult = async () => {
      let answer;
      for await (const event of activeJob) {
        if (stopped) return;
        if (event.type === 'status') {
          if (event.stage === 'error' || event.success === false) throw new Error(event.message || 'The travel server could not finish this request.');
          if ($('#working-label')) $('#working-label').textContent = event.stage === 'pending'
            ? (typeof event.position === 'number' && event.position > 0 ? `In the queue · ${event.position} ahead` : 'Waiting for the travel server…')
            : event.stage === 'complete' ? 'Finishing your answer…' : 'Roamio is working on your request…';
        }
        if (event.type === 'data') answer = cleanAnswer(event.data);
      }
      if (!answer) throw new Error('The server ended the request without an answer. Please try again.');
      return answer;
    };
    const answer = await Promise.race([readResult(), waitLimit]);
    journey.messages.push({ role: 'assistant', text: answer });
    toast('Your answer is ready.');
  } catch (error) {
    stopped = true;
    // Release the interface even if an offline server cannot acknowledge cancellation.
    activeJob?.cancel().catch(() => {});
    const detail = typeof error?.message === 'string' ? error.message : 'The connection was interrupted. Check the server and try again.';
    journey.messages.push({ role: 'error', text: detail, prompt });
    toast('Request ended. See the update in your conversation.');
  } finally {
    clearTimeout(timeoutId);
    clearInterval(timer);
    activeJob = null;
    setBusy(false);
    persist();
    renderMessages();
    scrollToEnd();
    $('#request').focus({ preventScroll: true });
  }
}

$('#request-form').addEventListener('submit', sendRequest);
$('#name-open').addEventListener('click', () => {
  $('#visitor-name').value = visitorName;
  $('#name-dialog').showModal();
});
$('#name-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#visitor-name').value.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) { $('#visitor-name').setCustomValidity('Please enter a name, or choose Maybe later.'); $('#visitor-name').reportValidity(); return; }
  saveName(name);
  $('#name-dialog').close();
});
$('#visitor-name').addEventListener('input', () => $('#visitor-name').setCustomValidity(''));
$('#skip-name').addEventListener('click', () => { saveName(''); $('#name-dialog').close(); });
$('#name-dialog').addEventListener('cancel', () => { if (!nameAsked) saveName(''); });
$('#request').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer: coarse)').matches) {
    event.preventDefault();
    $('#request-form').requestSubmit();
  }
});
document.querySelectorAll('[data-prompt]').forEach(button => button.addEventListener('click', () => fillPrompt(prompts[button.dataset.prompt])));
$('#new-journey').addEventListener('click', () => selectJourney(crypto.randomUUID()));
$('#planner-nav').addEventListener('click', () => { closeMenu(); $('#request').focus(); });
$('#menu-toggle').addEventListener('click', () => {
  const isOpen = $('#sidebar').classList.toggle('open');
  $('#sidebar-shade').classList.toggle('open', isOpen);
  $('#menu-toggle').setAttribute('aria-expanded', String(isOpen));
  $('#sidebar').inert = !isOpen;
  if (isOpen) $('#new-journey').focus();
});
$('#sidebar-shade').addEventListener('click', closeMenu);
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
matchMedia('(max-width: 900px)').addEventListener('change', closeMenu);
closeMenu();
['#connection-open','#top-connection','#offline-connect'].forEach(id => $(id).addEventListener('click', openConnection));
['#guide-open','#about-open'].forEach(id => $(id).addEventListener('click', () => { closeMenu(); $('#guide-dialog').showModal(); }));
document.querySelectorAll('[data-close-dialog]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
$('#default-connection').addEventListener('click', () => { $('#backend-url').value = config.backendUrl; });
$('#connection-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('#connection-error').hidden = true;
  $('#connect-button').disabled = true;
  $('#connect-button').textContent = 'Connecting…';
  try {
    const url = validateBackendUrl($('#backend-url').value);
    if (url !== backendUrl) { clients.forEach(client => client.close()); clients.clear(); }
    await establishConnection(url);
    saveConnection(url);
    $('#connection-dialog').close();
    toast('Connected. Your next adventure is ready to begin.');
  } catch (error) {
    $('#connection-error').textContent = error.message || 'Could not connect. Keep your Colab deployment running and check the public link.';
    $('#connection-error').hidden = false;
  } finally {
    $('#connect-button').disabled = false;
    $('#connect-button').textContent = 'Connect';
  }
});
$('#clear-history').addEventListener('click', () => $('#clear-dialog').showModal());
$('#confirm-clear').addEventListener('click', () => {
  journeys = [];
  persist();
  $('#clear-dialog').close();
  clients.forEach(client => client.close());
  clients.clear();
  draftTexts.clear();
  selectJourney(crypto.randomUUID());
  toast('Saved journeys cleared from this browser.');
});
$('#export-chat').addEventListener('click', () => {
  const journey = currentJourney();
  if (!journey) return;
  const content = `# Roamio — ${journey.title}\n\n` + journey.messages.map(m => `## ${m.role === 'user' ? 'You' : m.role === 'assistant' ? 'Roamio' : 'Request update'}\n\n${m.text}`).join('\n\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'roamio-journey.md'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
window.addEventListener('beforeunload', event => {
  if (busy) { event.preventDefault(); event.returnValue = ''; }
});

renderHistory();
renderGreeting();
if (!nameAsked) $('#name-dialog').showModal();
try {
  const response = await fetch(`${import.meta.env.BASE_URL}roamio-config.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Website configuration could not be loaded.');
  config = { ...config, ...await response.json() };
  backendUrl ||= config.backendUrl;
  await establishConnection(backendUrl);
} catch { setConnection('offline'); }
