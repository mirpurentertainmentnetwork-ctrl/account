/**
 * Cloudflare Email Routing Worker for socializor.xyz
 *
 * Dynamic: receives ANY *@socializor.xyz and POSTs it to the mail app inbound API.
 * No hardcoded emails. No Gmail forwarding.
 *
 * Required secrets:
 *   MAIL_INBOUND_URL    - e.g. https://mail.socializor.xyz/api/mail/inbound
 *   INBOUND_MAIL_SECRET - shared secret matching the mail app
 */

export default {
  async email(message, env) {
    const rawTo = (message.to || '').trim();
    const angleMatch = rawTo.match(/<([^>]+)>/);
    const recipient = (angleMatch ? angleMatch[1] : rawTo).toLowerCase().trim();

    if (!recipient.endsWith('@socializor.xyz')) {
      message.setReject('Invalid destination domain.');
      return;
    }

    if (!env.MAIL_INBOUND_URL || !env.INBOUND_MAIL_SECRET) {
      message.setReject('Mail inbound not configured.');
      return;
    }

    // Read the raw email
    const raw = await new Response(message.raw).text();

    try {
      const res = await fetch(env.MAIL_INBOUND_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-socializor-secret': env.INBOUND_MAIL_SECRET,
        },
        body: JSON.stringify({
          from: message.from,
          to: [recipient],
          subject: message.headers.get('subject') || '(no subject)',
          text: raw.slice(0, 100000),
        }),
      });

      if (!res.ok) {
        message.setReject(`Inbound rejected (${res.status})`);
        return;
      }
    } catch (err) {
      message.setReject(`Inbound failed: ${err.message}`);
    }
  },
};
