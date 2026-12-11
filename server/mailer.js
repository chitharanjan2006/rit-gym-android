import nodemailer from 'nodemailer';

let cachedTransporter = null;

function getMailConfig() {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const gmailUser = process.env.GMAIL_USER?.trim() || '';
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim() || '';
  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const from =
    process.env.SMTP_FROM?.trim() ||
    gmailUser ||
    smtpUser ||
    'GYM Recovery <onboarding@resend.dev>';

  return { resendKey, gmailUser, gmailPass, smtpHost, smtpPort, smtpUser, smtpPass, from };
}

export function isValidEmailAddress(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!email || email.endsWith('.local')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function maskEmailAddress(email) {
  const raw = String(email || '').trim();
  const [local, domain] = raw.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

export function isRecoveryMailerConfigured() {
  const cfg = getMailConfig();
  return Boolean(
    cfg.resendKey ||
      (cfg.gmailUser && cfg.gmailPass) ||
      (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass)
  );
}

function getTransporter() {
  if (cachedTransporter) return cachedTransporter;
  const cfg = getMailConfig();
  if (cfg.gmailUser && cfg.gmailPass) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: cfg.gmailUser, pass: cfg.gmailPass },
    });
    return cachedTransporter;
  }
  if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
    cachedTransporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort || 587,
      secure: process.env.SMTP_SECURE === 'true' || cfg.smtpPort === 465,
      auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
    });
    return cachedTransporter;
  }
  return null;
}

export async function sendRecoveryCodeEmail({ to, name = 'Member', code, expiresMinutes = 15 }) {
  if (!isValidEmailAddress(to)) {
    return { sent: false, error: 'Invalid or non-routable destination email address' };
  }
  if (!isRecoveryMailerConfigured()) {
    return { sent: false, error: 'Email SMTP/Resend credentials are not configured on the server' };
  }

  const cfg = getMailConfig();
  const subject = `GYM Password Recovery Code: ${code}`;
  const text = [
    `Hi ${name},`,
    '',
    `Your GYM password reset verification code is: ${code}`,
    `This code expires in ${expiresMinutes} minutes.`,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;background:#09090C;color:#F8F9FB;padding:28px;border-radius:12px;max-width:480px;margin:auto;border:1px solid #C91F35;">
      <div style="font-size:12px;letter-spacing:2px;font-weight:700;color:#E6394E;text-transform:uppercase;">GYM ACCOUNT RECOVERY</div>
      <h2 style="margin:8px 0 12px;font-size:24px;color:#FFFFFF;">Password Reset Code</h2>
      <p style="font-size:14px;color:#D7DBE2;line-height:1.5;">Hi <b>${String(name).replace(/[<>&]/g, '')}</b>, use this 6-digit verification code to reset your GYM account password:</p>
      <div style="margin:20px 0;padding:16px;background:#121319;border:1px solid rgba(201,31,53,0.5);border-radius:10px;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#FFFFFF;">
        ${code}
      </div>
      <p style="font-size:12px;color:#9BA3B0;">Expires in ${expiresMinutes} minutes. If you didn't request this, ignore this email.</p>
    </div>
  `;

  try {
    if (cfg.resendKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: cfg.from, to: [to], subject, text, html }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { sent: false, error: `Resend API error (${res.status}): ${errText.slice(0, 140)}` };
      }
      return { sent: true, channel: 'email' };
    }

    const transporter = getTransporter();
    if (!transporter) {
      return { sent: false, error: 'Email transporter could not be initialized' };
    }
    await transporter.sendMail({ from: cfg.from, to, subject, text, html });
    return { sent: true, channel: 'email' };
  } catch (err) {
    return { sent: false, error: err.message || 'Failed to send recovery email' };
  }
}
