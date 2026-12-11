import fs from 'fs';
import path from 'path';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  initAuthCreds,
  makeWASocket,
  proto,
} from '@whiskeysockets/baileys';
import WhatsAppAuth from './models/WhatsAppAuth.js';

const LEGACY_AUTH_DIR = path.resolve(process.cwd(), 'server', '.wa-auth');
const META_KEY = '__meta__';
const silentLogger = pino({ level: 'silent' });

let sock = null;
let reconnectTimer = null;
let watchdogTimer = null;
let onConnectedCallback = null;
let incomingHandlers = { onButtonReply: null, onTextReply: null };
let starting = false;
let shuttingDown = false;
let reconnectAttempts = 0;

// Serialize per-key MongoDB writes to prevent concurrent Baileys creds/key races
const writeQueues = new Map();
function runSerialized(key, fn) {
  const prev = writeQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn).finally(() => {
    if (writeQueues.get(key) === next) writeQueues.delete(key);
  });
  writeQueues.set(key, next);
  return next;
}

const sessionState = {
  status: 'disconnected', // 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error'
  qrDataUrl: '',
  connectedPhone: '',
  connectedName: '',
  keepConnected: false,
  paired: false,
  lastError: '',
  updatedAt: null,
};

function setSessionState(patch) {
  Object.assign(sessionState, patch, { updatedAt: new Date().toISOString() });
}

function fixKeyName(key) {
  return String(key || '').replace(/\//g, '__').replace(/:/g, '-');
}

async function readAuthDoc(key) {
  const safeKey = fixKeyName(key);
  try {
    const doc = await WhatsAppAuth.findById(safeKey).lean();
    if (!doc?.data) return null;
    return JSON.parse(doc.data, BufferJSON.reviver);
  } catch {
    return null;
  }
}

async function writeAuthDoc(key, data) {
  const safeKey = fixKeyName(key);
  return runSerialized(safeKey, async () => {
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    await WhatsAppAuth.findByIdAndUpdate(
      safeKey,
      { $set: { data: serialized } },
      { upsert: true }
    );
  });
}

async function removeAuthDoc(key) {
  const safeKey = fixKeyName(key);
  return runSerialized(safeKey, async () => {
    await WhatsAppAuth.deleteOne({ _id: safeKey });
  });
}

async function readMeta() {
  const meta = await readAuthDoc(META_KEY);
  return {
    keepConnected: Boolean(meta?.keepConnected),
    connectedPhone: String(meta?.connectedPhone || ''),
    connectedName: String(meta?.connectedName || ''),
  };
}

async function writeMeta(patch) {
  const current = await readMeta();
  const next = { ...current, ...patch };
  await writeAuthDoc(META_KEY, next);
  return next;
}

async function clearStoredCreds({ keepMeta = false } = {}) {
  try {
    if (keepMeta) {
      await WhatsAppAuth.deleteMany({ _id: { $ne: META_KEY } });
    } else {
      await WhatsAppAuth.deleteMany({});
    }
  } catch {
    // ignore cleanup error
  }
  try {
    fs.rmSync(LEGACY_AUTH_DIR, { recursive: true, force: true });
  } catch {
    // ignore legacy dir cleanup error
  }
}

async function migrateLegacyFileAuthIfNeeded() {
  const legacyCredsPath = path.join(LEGACY_AUTH_DIR, 'creds.json');
  if (!fs.existsSync(legacyCredsPath)) return;
  const existing = await WhatsAppAuth.findById('creds.json').lean();
  if (existing?.data) return;

  try {
    const files = fs.readdirSync(LEGACY_AUTH_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const raw = fs.readFileSync(path.join(LEGACY_AUTH_DIR, file), 'utf8');
      if (!raw) continue;
      await WhatsAppAuth.findByIdAndUpdate(
        fixKeyName(file),
        { $set: { data: raw } },
        { upsert: true }
      );
    }
    const creds = await readAuthDoc('creds.json');
    if (creds?.registered || creds?.me?.id) {
      const phone = String(creds?.me?.id || '').split(':')[0].split('@')[0];
      await writeMeta({ keepConnected: true, connectedPhone: phone, connectedName: creds?.me?.name || '' });
    }
  } catch {
    // ignore migration error
  }
}

async function useMongoAuthState() {
  await migrateLegacyFileAuthIfNeeded();
  const creds = (await readAuthDoc('creds.json')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readAuthDoc(`${type}-${id}.json`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const file = `${category}-${id}.json`;
              tasks.push(value ? writeAuthDoc(file, value) : removeAuthDoc(file));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => writeAuthDoc('creds.json', creds),
  };
}

function scheduleReconnect(delayMs = null) {
  if (shuttingDown || !sessionState.keepConnected) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const waitMs = delayMs ?? Math.min(25000, 2500 * Math.pow(1.6, Math.min(reconnectAttempts, 5)));
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!shuttingDown && sessionState.keepConnected && sessionState.status !== 'connected') {
      startWhatsAppSession().catch(() => {});
    }
  }, waitMs);
}

function startWatchdog() {
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    if (shuttingDown || !sessionState.keepConnected) return;
    if (sessionState.status === 'connected' && sock) return;
    if (starting || reconnectTimer) return;
    startWhatsAppSession().catch(() => {});
  }, 30 * 1000);
}

export function setIncomingWhatsAppHandler({ onButtonReply, onTextReply } = {}) {
  incomingHandlers = {
    onButtonReply: onButtonReply || null,
    onTextReply: onTextReply || null,
  };
}

export function getWhatsAppSessionState() {
  return { ...sessionState };
}

export function isWhatsAppSessionConnected() {
  return sessionState.status === 'connected' && Boolean(sock);
}

function extractButtonId(msg) {
  const m = msg?.message;
  if (!m) return '';
  if (m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
    try {
      const parsed = JSON.parse(m.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson);
      if (parsed?.id) return String(parsed.id);
    } catch {
      // ignore malformed paramsJson
    }
  }
  if (m.buttonsResponseMessage?.selectedButtonId) {
    return String(m.buttonsResponseMessage.selectedButtonId);
  }
  if (m.templateButtonReplyMessage?.selectedId) {
    return String(m.templateButtonReplyMessage.selectedId);
  }
  return '';
}

function extractTextContent(msg) {
  const m = msg?.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.interactiveResponseMessage?.body?.text ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.templateButtonReplyMessage?.selectedDisplayText ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.listResponseMessage?.title ||
    ''
  ).trim();
}

export async function startWhatsAppSession({ onConnected } = {}) {
  if (onConnected) onConnectedCallback = onConnected;
  if (shuttingDown) return getWhatsAppSessionState();
  if (starting || (sessionState.status === 'connected' && sock)) {
    return getWhatsAppSessionState();
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  starting = true;
  shuttingDown = false;
  startWatchdog();

  try {
    const meta = await writeMeta({ keepConnected: true });
    const { state, saveCreds } = await useMongoAuthState();
    const isPaired = Boolean(state.creds?.registered || state.creds?.me?.id);
    const savedPhone = meta.connectedPhone || String(state.creds?.me?.id || '').split(':')[0].split('@')[0];

    setSessionState({
      status: 'connecting',
      keepConnected: true,
      paired: isPaired,
      connectedPhone: isPaired ? savedPhone : '',
      connectedName: isPaired ? (meta.connectedName || state.creds?.me?.name || '') : '',
      lastError: '',
      qrDataUrl: '',
    });

    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest?.version;
    } catch {
      version = undefined;
    }

    const currentSock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: silentLogger,
      printQRInTerminal: false,
      browser: ['GYM', 'Chrome', '1.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false,
      keepAliveIntervalMs: 25 * 1000,
      connectTimeoutMs: 60 * 1000,
      defaultQueryTimeoutMs: 60 * 1000,
      retryRequestDelayMs: 2000,
    });
    sock = currentSock;

    currentSock.ev.on('creds.update', async () => {
      await saveCreds();
      if (state.creds?.me?.id) {
        const phone = String(state.creds.me.id).split(':')[0].split('@')[0];
        await writeMeta({
          keepConnected: true,
          connectedPhone: phone,
          connectedName: state.creds?.me?.name || '',
        });
      }
    });

    currentSock.ev.on('messages.upsert', async ({ messages }) => {
      if (sock !== currentSock || !Array.isArray(messages)) return;
      for (const msg of messages) {
        try {
          if (msg.key?.fromMe) continue;
          const remoteJid = msg.key?.remoteJid || '';
          if (!remoteJid || remoteJid.endsWith('@g.us')) continue;
          const senderPhone = remoteJid.split('@')[0].split(':')[0];

          const buttonId = extractButtonId(msg);
          if (buttonId && typeof incomingHandlers.onButtonReply === 'function') {
            await incomingHandlers.onButtonReply({ buttonId, senderPhone, remoteJid });
            continue;
          }

          const text = extractTextContent(msg);
          if (text && typeof incomingHandlers.onTextReply === 'function') {
            await incomingHandlers.onTextReply({ text, senderPhone, remoteJid });
          }
        } catch {
          // ignore malformed incoming messages
        }
      }
    });

    currentSock.ev.on('connection.update', async (update) => {
      if (sock !== currentSock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
          setSessionState({ status: 'qr', paired: false, qrDataUrl, lastError: '' });
        } catch (err) {
          setSessionState({ status: 'error', lastError: err.message || 'QR generation failed' });
        }
      }

      if (connection === 'open') {
        reconnectAttempts = 0;
        const rawJid = currentSock.user?.id || '';
        const connectedPhone = rawJid.split(':')[0].split('@')[0];
        const connectedName = currentSock.user?.name || '';
        await writeMeta({ keepConnected: true, connectedPhone, connectedName }).catch(() => {});
        setSessionState({
          status: 'connected',
          keepConnected: true,
          paired: true,
          qrDataUrl: '',
          connectedPhone,
          connectedName,
          lastError: '',
        });
        if (typeof onConnectedCallback === 'function') {
          Promise.resolve(onConnectedCallback()).catch(() => {});
        }
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const reasonMsg = lastDisconnect?.error?.message || 'WhatsApp connection closed';
        sock = null;

        if (shuttingDown) {
          return;
        }

        // Only stop if user explicitly clicked Disconnect OR WhatsApp logged out the linked device (401)
        if (!sessionState.keepConnected) {
          setSessionState({
            status: 'disconnected',
            qrDataUrl: '',
            connectedPhone: '',
            connectedName: '',
            paired: false,
            lastError: '',
          });
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          await clearStoredCreds({ keepMeta: false });
          reconnectAttempts = 0;
          setSessionState({
            status: 'disconnected',
            keepConnected: false,
            paired: false,
            qrDataUrl: '',
            connectedPhone: '',
            connectedName: '',
            lastError: 'WhatsApp was unlinked from Linked Devices on your phone. Scan QR once to re-link.',
          });
          return;
        }

        // 440 connectionReplaced (e.g. rolling deploy handoff) -> wait slightly longer before taking over
        const delayOverride = statusCode === DisconnectReason.connectionReplaced ? 6500 : undefined;
        setSessionState({
          status: 'connecting',
          lastError: sessionState.paired
            ? `Reconnecting WhatsApp automatically (${reasonMsg})…`
            : reasonMsg,
        });
        scheduleReconnect(delayOverride);
      }
    });
  } catch (err) {
    sock = null;
    setSessionState({
      status: sessionState.keepConnected ? 'connecting' : 'error',
      qrDataUrl: '',
      lastError: err.message || 'Failed to start WhatsApp session',
    });
    if (sessionState.keepConnected) {
      scheduleReconnect();
    }
  } finally {
    starting = false;
  }

  return getWhatsAppSessionState();
}

export async function initWhatsAppIfPaired({ onConnected } = {}) {
  if (onConnected) onConnectedCallback = onConnected;
  await migrateLegacyFileAuthIfNeeded();
  const [meta, creds] = await Promise.all([readMeta(), readAuthDoc('creds.json')]);
  const hasRegisteredCreds = Boolean(creds?.registered || creds?.me?.id);

  if (hasRegisteredCreds && meta.keepConnected !== false) {
    // Ensure keepConnected is persisted once paired so deploys never drop WhatsApp
    if (!meta.keepConnected) {
      await writeMeta({ keepConnected: true }).catch(() => {});
    }
    setSessionState({
      keepConnected: true,
      paired: true,
      connectedPhone: meta.connectedPhone || String(creds?.me?.id || '').split(':')[0].split('@')[0],
      connectedName: meta.connectedName || creds?.me?.name || '',
    });
    await startWhatsAppSession({ onConnected });
  } else {
    setSessionState({
      status: 'disconnected',
      keepConnected: false,
      paired: false,
      connectedPhone: '',
      connectedName: '',
      lastError: '',
    });
  }
}

export async function disconnectWhatsAppSession() {
  await writeMeta({ keepConnected: false, connectedPhone: '', connectedName: '' }).catch(() => {});
  setSessionState({ keepConnected: false, paired: false });
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const activeSock = sock;
  sock = null;
  if (activeSock) {
    try {
      await activeSock.logout();
    } catch {
      try {
        activeSock.end(undefined);
      } catch {
        // ignore close error
      }
    }
  }
  await clearStoredCreds({ keepMeta: false });
  reconnectAttempts = 0;
  setSessionState({
    status: 'disconnected',
    keepConnected: false,
    paired: false,
    qrDataUrl: '',
    connectedPhone: '',
    connectedName: '',
    lastError: '',
  });
  return getWhatsAppSessionState();
}

export async function shutdownWhatsAppSession() {
  shuttingDown = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
  const activeSock = sock;
  sock = null;
  if (activeSock) {
    try {
      activeSock.end(undefined);
    } catch {
      // ignore socket close error during shutdown
    }
  }
}

export async function sendViaWhatsAppSession(phoneDigits, message) {
  if (!isWhatsAppSessionConnected() && sessionState.keepConnected && sessionState.paired && !shuttingDown) {
    startWhatsAppSession().catch(() => {});
    for (let i = 0; i < 8; i += 1) {
      await new Promise((r) => setTimeout(r, 500));
      if (isWhatsAppSessionConnected()) break;
    }
  }
  if (!isWhatsAppSessionConnected()) {
    return { channel: 'baileys', status: 'failed', error: 'WhatsApp is currently reconnecting' };
  }
  try {
    let targetJid = `${phoneDigits}@s.whatsapp.net`;
    if (typeof sock.onWhatsApp === 'function') {
      const results = await sock.onWhatsApp(phoneDigits);
      const match = Array.isArray(results) ? results[0] : null;
      if (match && match.exists === false) {
        return {
          channel: 'baileys',
          status: 'failed',
          error: `Phone +${phoneDigits} is not registered on WhatsApp`,
        };
      }
      if (match?.jid) targetJid = match.jid;
    }

    await sock.sendMessage(targetJid, { text: String(message || '').trim() });
    return { channel: 'baileys', status: 'sent', sentAt: new Date() };
  } catch (err) {
    return {
      channel: 'baileys',
      status: 'failed',
      error: err.message || 'Failed to send WhatsApp message',
    };
  }
}
