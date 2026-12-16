/**
 * Dynamic Cloudflare Email Routing.
 * Creates/deletes a routing rule for {username}@socializor.xyz -> Worker
 * on signup / account deletion. No hardcoded emails.
 */

const CF_API = 'https://api.cloudflare.com/client/v4';

function cfHeaders(): HeadersInit {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN not set');
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function zoneId(): string {
  const id = process.env.CLOUDFLARE_ZONE_ID;
  if (!id) throw new Error('CLOUDFLARE_ZONE_ID not set');
  return id;
}

export async function createRoutingRule(localPart: string): Promise<{ ok: boolean; ruleId?: string; error?: string }> {
  const email = `${localPart}@socializor.xyz`;
  try {
    const res = await fetch(`${CF_API}/zones/${zoneId()}/email/routing/rules`, {
      method: 'POST',
      headers: cfHeaders(),
      body: JSON.stringify({
        name: `auto-${localPart}`,
        enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: email }],
        actions: [{ type: 'worker', value: ['socializor-email-router'] }],
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { ok: false, error: data.errors?.[0]?.message || `HTTP ${res.status}` };
    }
    return { ok: true, ruleId: data.result?.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Cloudflare API failed' };
  }
}

export async function deleteRoutingRule(ruleId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${CF_API}/zones/${zoneId()}/email/routing/rules/${ruleId}`, {
      method: 'DELETE',
      headers: cfHeaders(),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { ok: false, error: data.errors?.[0]?.message || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Cloudflare API failed' };
  }
}
