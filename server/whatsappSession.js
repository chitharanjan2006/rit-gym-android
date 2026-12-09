import fs from 'fs';
import path from 'path';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const AUTH_DIR = path.resolve(process.cwd(), 'server', '.wa-auth');
const silentLogger = pino({ level: 'silent' });

let sock = null;
let reconnectTimer = null;
let onConnectedCallback = null;
let incomingHandlers = { onButtonReply: null, onTextReply: null };
let starting = false;

const sessionState = {
  status: 'disconnected', // 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error'
  qrDataUrl: '',
  connectedPhone: '',
  connectedName: '',
  lastError: '',
  updatedAt: null,
};

function setSessionState(patch) {
  Object.assign(sessionState, patch, { updatedAt: new Date().toISOString() });
}

function clearAuthDir() {
  try {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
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
  if (starting || sessionState.status === 'connected') {
    return getWhatsAppSessionState();
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  starting = true;
  setSessionState({ status: 'connecting', lastError: '', qrDataUrl: '' });

  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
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
    });
    sock = currentSock;

    currentSock.ev.on('creds.update', saveCreds);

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
          setSessionState({ status: 'qr', qrDataUrl, lastError: '' });
        } catch (err) {
          setSessionState({ status: 'error', lastError: err.message || 'QR generation failed' });
        }
      }

      if (connection === 'open') {
        const rawJid = currentSock.user?.id || '';
        const connectedPhone = rawJid.split(':')[0].split('@')[0];
        setSessionState({
          status: 'connected',
          qrDataUrl: '',
          connectedPhone,
          connectedName: currentSock.user?.name || '',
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

        if (statusCode === DisconnectReason.loggedOut) {
          clearAuthDir();
          setSessionState({
            status: 'disconnected',
            qrDataUrl: '',
            connectedPhone: '',
            connectedName: '',
            lastError: 'WhatsApp was logged out. Connect again to resume auto-sending.',
          });
          return;
        }

        setSessionState({
          status: 'connecting',
          lastError: reasonMsg,
        });
        reconnectTimer = setTimeout(() => {
          startWhatsAppSession().catch(() => {});
        }, 3500);
      }
    });
  } catch (err) {
    sock = null;
    setSessionState({
      status: 'error',
      qrDataUrl: '',
      lastError: err.message || 'Failed to start WhatsApp session',
    });
  } finally {
    starting = false;
  }

  return getWhatsAppSessionState();
}

export async function initWhatsAppIfPaired({ onConnected } = {}) {
  if (onConnected) onConnectedCallback = onConnected;
  const credsPath = path.join(AUTH_DIR, 'creds.json');
  if (fs.existsSync(credsPath)) {
    await startWhatsAppSession({ onConnected });
  }
}

export async function disconnectWhatsAppSession() {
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
  clearAuthDir();
  setSessionState({
    status: 'disconnected',
    qrDataUrl: '',
    connectedPhone: '',
    connectedName: '',
    lastError: '',
  });
  return getWhatsAppSessionState();
}

export async function sendViaWhatsAppSession(phoneDigits, message) {
  if (!isWhatsAppSessionConnected()) {
    return { channel: 'baileys', status: 'failed', error: 'WhatsApp is not linked yet' };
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
