export default {
  async email(message, env) {
    const to = (message.to || '').toLowerCase();
    const recipient = to.includes('<') ? to.match(/<([^>]+)>/)?.[1] || to : to;

    if (!recipient.endsWith('@socializor.xyz')) {
      message.setReject('Invalid domain');
      return;
    }

    const url = env.MAIL_INBOUND_URL;
    const secret = env.INBOUND_MAIL_SECRET;
    if (!url || !secret) {
      message.setReject('Not configured');
      return;
    }

    const body = await new Response(message.raw).text();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-socializor-secret': secret },
        body: JSON.stringify({
          from: message.from,
          to: [recipient],
          subject: message.headers.get('subject') || '(no subject)',
          text: body.slice(0, 50000),
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        message.setReject(`Inbound ${res.status}: ${text.slice(0, 200)}`);
      }
    } catch (err) {
      message.setReject(`Fetch failed: ${err.message}`);
    }
  },
};
