/**
 * Firebase Cloud Function (v2 HTTPS) for sending WhatsApp OTP via Meta Cloud API.
 *
 * Uses dynamic recipient phoneNumber (never hard-coded) so changing any of your 5
 * test recipient numbers in Meta Developer Dashboard works immediately.
 *
 * Deploy after upgrading your Firebase project to Blaze:
 *   firebase functions:secrets:set WHATSAPP_API_TOKEN
 *   firebase functions:secrets:set WHATSAPP_PHONE_NUMBER_ID
 *   firebase deploy --only functions
 */

import { onRequest } from 'firebase-functions/v2/https';
import crypto from 'node:crypto';

export const sendWhatsAppOtp = onRequest(
  {
    cors: true,
    secrets: ['WHATSAPP_API_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';
    if (!/^\+[1-9]\d{6,14}$/.test(phoneNumber)) {
      res.status(400).json({ error: 'Invalid E.164 phoneNumber (e.g. +8801643421957).' });
      return;
    }

    const accessToken = process.env.WHATSAPP_API_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!accessToken || !phoneNumberId || !/^\d+$/.test(phoneNumberId)) {
      res.status(503).json({
        error: 'WHATSAPP_API_TOKEN and numeric WHATSAPP_PHONE_NUMBER_ID secrets are required.',
      });
      return;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const recipientDigits = phoneNumber.replace(/\D/g, '');
    const graphUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;

    const metaRes = await fetch(graphUrl, {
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

    const data = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      res.status(metaRes.status >= 400 && metaRes.status < 500 ? 400 : 502).json({
        error: data?.error?.message || `Meta Graph API error (${metaRes.status})`,
      });
      return;
    }

    res.json({
      sent: true,
      phone: phoneNumber,
      messageId: data?.messages?.[0]?.id || null,
    });
  }
);
