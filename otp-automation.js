import crypto from 'node:crypto';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_PENDING_CHALLENGES = 500;

// In-memory HMAC secret fallback if process.env.OTP_HMAC_SECRET is unset
const ephemeralHmacSecret = crypto.randomBytes(32);

function getHmacSecret() {
  return process.env.OTP_HMAC_SECRET || ephemeralHmacSecret;
}

/**
 * In-memory OTP challenge store keyed by normalized E.164 phone number.
 * Recipient numbers are completely dynamic so Meta Test Recipient changes
 * in the Meta Dashboard work immediately without code changes.
 */
const pendingOtps = new Map();

function pruneExpiredChallenges() {
  const now = Date.now();
  for (const [phone, record] of pendingOtps.entries()) {
    if (record.expiresAtMs < now || record.used) {
      pendingOtps.delete(phone);
    }
  }
}

export function normalizeE164Phone(phoneNumber) {
  if (typeof phoneNumber !== 'string') return '';
  const cleaned = phoneNumber.trim();
  if (!/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function hashOtp(phone, otp, salt) {
  return crypto
    .createHmac('sha256', getHmacSecret())
    .update(`${phone}:${salt}:${otp}`)
    .digest();
}

export function isWhatsAppConfigured() {
  const token = process.env.WHATSAPP_API_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  return Boolean(token && phoneId && /^\d+$/.test(phoneId));
}

/**
 * Sends a dynamic WhatsApp OTP via Meta Graph API v21.0:
 * POST https://graph.facebook.com/v21.0/{Phone-Number-ID}/messages
 * Body text format: "Your OTP is {OTP}"
 */
export async function sendWhatsAppOTP(phoneNumber) {
  pruneExpiredChallenges();

  const normalizedPhone = normalizeE164Phone(phoneNumber);
  if (!normalizedPhone) {
    const err = new Error(
      'Enter a valid E.164 phone number with country code (e.g. +8801643421957).'
    );
    err.statusCode = 400;
    throw err;
  }

  const accessToken = process.env.WHATSAPP_API_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  if (!accessToken || !phoneNumberId) {
    const err = new Error(
      'WhatsApp Cloud API is not configured. Set WHATSAPP_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Secrets.'
    );
    err.statusCode = 503;
    throw err;
  }
  if (!/^\d+$/.test(phoneNumberId)) {
    const err = new Error('WHATSAPP_PHONE_NUMBER_ID must be a numeric Meta Phone Number ID.');
    err.statusCode = 500;
    throw err;
  }

  const existing = pendingOtps.get(normalizedPhone);
  const now = Date.now();
  if (existing && now - existing.createdAtMs < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.createdAtMs)) / 1000);
    const err = new Error(`Please wait ${waitSec}s before requesting another WhatsApp OTP.`);
    err.statusCode = 429;
    throw err;
  }
  if (pendingOtps.size >= MAX_PENDING_CHALLENGES) {
    const err = new Error('Too many active OTP requests. Please try again in a few minutes.');
    err.statusCode = 429;
    throw err;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = hashOtp(normalizedPhone, otp, salt);

  // Meta WhatsApp Cloud API expects digits without leading '+'
  const recipientDigits = normalizedPhone.replace(/\D/g, '');
  const graphUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;

  const response = await fetch(graphUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipientDigits,
      type: 'text',
      text: {
        preview_url: false,
        body: `Your OTP is ${otp}`,
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const metaErr = payload?.error?.message || `Meta Graph API returned HTTP ${response.status}`;
    const metaCode = payload?.error?.code;
    const err = new Error(
      metaCode === 190
        ? `WhatsApp Access Token expired or invalid (${metaErr}). Refresh your Meta Temporary Token in Secrets or switch to a Permanent System User Token.`
        : metaCode === 131030
          ? `Recipient ${normalizedPhone} is not in your Meta Test Recipient List (${metaErr}). Add or replace it in Meta Developer Dashboard -> WhatsApp -> API Setup.`
          : metaCode === 131047
            ? `24-hour WhatsApp window closed for ${normalizedPhone} (${metaErr}). Send any message (like "Hi") on WhatsApp to your Meta Test Number first, then retry.`
            : `WhatsApp delivery failed: ${metaErr}`
    );
    err.statusCode = response.status >= 400 && response.status < 500 ? 400 : 502;
    throw err;
  }

  pendingOtps.set(normalizedPhone, {
    phone: normalizedPhone,
    salt,
    digest,
    attempts: 0,
    used: false,
    createdAtMs: now,
    expiresAtMs: now + OTP_TTL_MS,
  });

  return {
    sent: true,
    phone: normalizedPhone,
    messageId: payload?.messages?.[0]?.id || null,
    expiresAtMs: now + OTP_TTL_MS,
  };
}

export function verifyWhatsAppOTP(phoneNumber, otpInput) {
  pruneExpiredChallenges();

  const normalizedPhone = normalizeE164Phone(phoneNumber);
  const cleanOtp = typeof otpInput === 'string' ? otpInput.trim() : '';

  if (!normalizedPhone || !/^\d{6}$/.test(cleanOtp)) {
    const err = new Error('Enter a valid phone number and 6-digit OTP.');
    err.statusCode = 400;
    throw err;
  }

  const record = pendingOtps.get(normalizedPhone);
  if (!record || record.used || record.expiresAtMs < Date.now()) {
    pendingOtps.delete(normalizedPhone);
    const err = new Error('OTP expired or not found. Request a new WhatsApp OTP.');
    err.statusCode = 400;
    throw err;
  }

  record.attempts += 1;
  if (record.attempts > MAX_VERIFY_ATTEMPTS) {
    pendingOtps.delete(normalizedPhone);
    const err = new Error('Too many invalid OTP attempts. Request a new WhatsApp OTP.');
    err.statusCode = 429;
    throw err;
  }

  const candidateDigest = hashOtp(normalizedPhone, cleanOtp, record.salt);
  const match =
    candidateDigest.length === record.digest.length &&
    crypto.timingSafeEqual(candidateDigest, record.digest);

  if (!match) {
    const remaining = MAX_VERIFY_ATTEMPTS - record.attempts;
    const err = new Error(
      remaining > 0
        ? `Incorrect OTP. ${remaining} attempt(s) remaining.`
        : 'Incorrect OTP. Maximum attempts reached; request a new OTP.'
    );
    if (remaining <= 0) pendingOtps.delete(normalizedPhone);
    err.statusCode = 400;
    throw err;
  }

  record.used = true;
  pendingOtps.delete(normalizedPhone);

  return {
    verified: true,
    phone: normalizedPhone,
    verifiedAt: new Date().toISOString(),
  };
}
