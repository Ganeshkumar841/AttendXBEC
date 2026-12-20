// Vercel Serverless Function (/api/send-email) for transactional email delivery
// Supports Resend (RESEND_API_KEY) or Brevo (BREVO_API_KEY) configured in Vercel Environment Variables.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SUBJECT_LEN = 200;
const MAX_BODY_LEN = 50_000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;

const rateBuckets = new Map();

function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(key) {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true };
  }
  if (entry.count >= MAX_REQUESTS_PER_WINDOW) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true };
}

async function verifySupabaseUser(authHeader) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  try {
    const resp = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey
      }
    });
    if (!resp.ok) return null;
    const user = await resp.json().catch(() => null);
    return user && user.id && user.email ? user : null;
  } catch (_err) {
    return null;
  }
}

export default async function handler(req, res) { {
  if (req.method !== 'POST') {
    return res.status(405).json({ sent: false, error: 'Method not allowed. Use POST.' });
  }

  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ sent: false, error: 'Invalid request payload.' });
  }

  const { to, subject, html, text, replyTo, kind } = body;
  const cleanTo = typeof to === 'string' ? to.trim().toLowerCase() : '';
  const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
  const cleanHtml = typeof html === 'string' ? html : '';
  const cleanText = typeof text === 'string' ? text : '';
  const cleanReplyTo = typeof replyTo === 'string' ? replyTo.trim().toLowerCase() : '';

  if (!cleanTo || !EMAIL_RE.test(cleanTo) || !cleanSubject || (!cleanHtml && !cleanText)) {
    return res.status(400).json({ sent: false, error: 'Missing or invalid email fields.' });
  }

  if (
    cleanSubject.length > MAX_SUBJECT_LEN ||
    cleanHtml.length > MAX_BODY_LEN ||
    cleanText.length > MAX_BODY_LEN ||
    (cleanReplyTo && !EMAIL_RE.test(cleanReplyTo))
  ) {
    return res.status(400).json({ sent: false, error: 'Email payload exceeds allowed limits.' });
  }

  const supportInbox = (process.env.SUPPORT_EMAIL || 'attendxtracker@gmail.com').trim().toLowerCase();
  const isSupportMessage = kind === 'support' && cleanTo === supportInbox;

  // Require an authenticated Supabase user for non-support emails, and restrict recipient
  // to the authenticated user's own email address (prevents arbitrary spam relay).
  let rateKey = `ip:${getClientIp(req)}`;
  if (!isSupportMessage) {
    const user = await verifySupabaseUser(req.headers?.authorization);
    if (!user) {
      return res.status(401).json({ sent: false, error: 'Authentication required.' });
    }
    if (cleanTo !== String(user.email).trim().toLowerCase()) {
      return res.status(403).json({ sent: false, error: 'Recipient not permitted.' });
    }
    rateKey = `usr:${user.id}`;
  }

  const limit = checkRateLimit(rateKey);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec || 60));
    return res.status(429).json({ sent: false, error: 'Too many email requests. Please try again later.' });
  }

  const resendKey = process.env.RESEND_API_KEY;
  const brevoKey = process.env.BREVO_API_KEY;
  const fromAddress = process.env.EMAIL_FROM || 'AttendX <onboarding@resend.dev>';

  if (!resendKey && !brevoKey) {
    console.error('[EmailService] Missing email provider credentials.');
    return res.status(503).json({
      sent: false,
      error: 'Email service unavailable.'
    });
  }

  try {
    if (resendKey) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [cleanTo],
          ...(cleanReplyTo ? { reply_to: cleanReplyTo } : {}),
          subject: cleanSubject,
          html: cleanHtml || `<pre>${cleanText}</pre>`,
          text: cleanText
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error('[EmailService] Resend API HTTP', response.status);
        return res.status(502).json({ sent: false, error: 'Unable to send email right now.' });
      }

      return res.status(200).json({ sent: true, provider: 'resend', id: data.id });
    }

    if (brevoKey) {
      const senderMatch = fromAddress.match(/^(?:([^<]+)\s*<([^>]+)>|([^\s]+@[^\s]+))$/);
      const senderName = senderMatch?.[1]?.trim() || 'AttendX';
      const senderEmail = senderMatch?.[2]?.trim() || senderMatch?.[3]?.trim() || fromAddress;

      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: cleanTo }],
          ...(cleanReplyTo ? { replyTo: { email: cleanReplyTo } } : {}),
          subject: cleanSubject,
          htmlContent: cleanHtml || `<pre>${cleanText}</pre>`,
          textContent: cleanText
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error('[EmailService] Brevo API HTTP', response.status);
        return res.status(502).json({ sent: false, error: 'Unable to send email right now.' });
      }

      return res.status(200).json({ sent: true, provider: 'brevo', id: data.messageId });
    }
  } catch (err) {
    console.error('[EmailService] Unexpected transport error:', err?.message || err);
    return res.status(500).json({ sent: false, error: 'Unable to send email right now.' });
  }
};
