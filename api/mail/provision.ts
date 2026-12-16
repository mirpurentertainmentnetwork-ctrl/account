export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { uid, username } = body;
    if (!uid || !username) {
      return res.status(400).json({ ok: false, error: 'uid and username required' });
    }

    const local = String(username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (local.length < 3) {
      return res.status(400).json({ ok: false, error: 'Invalid username' });
    }

    const token = process.env.CLOUDFLARE_API_TOKEN;
    const zone = process.env.CLOUDFLARE_ZONE_ID;
    if (!token || !zone) {
      return res.status(500).json({ ok: false, error: 'Cloudflare credentials missing' });
    }

    const email = `${local}@socializor.xyz`;

    // Check if rule already exists
    const listRes = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/email/routing/rules`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listData = await listRes.json();
    const existing = (listData.result || []).find((r: any) =>
      r.matchers?.some((m: any) => m.value === email)
    );
    if (existing) {
      return res.json({ ok: true, email, ruleId: existing.id, alreadyExisted: true });
    }

    // Create new rule
    const cfRes = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/email/routing/rules`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: `auto-${local}`,
        enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: email }],
        actions: [{ type: 'worker', value: ['socializor-email-router'] }],
      }),
    });

    const raw = await cfRes.text();
    let data: any = {};
    try { data = JSON.parse(raw); } catch { data = { raw: raw.slice(0, 200) }; }

    if (!cfRes.ok || !data.success) {
      const msg = data.errors?.[0]?.message || data.raw || `Cloudflare ${cfRes.status}`;
      return res.status(502).json({ ok: false, error: msg, cfStatus: cfRes.status });
    }

    return res.json({ ok: true, email, ruleId: data.result?.id });
  } catch (err: any) {
    console.error('provision error', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Provision failed' });
  }
}
