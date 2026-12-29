export function buildCorsHeaders(origin?: string | null): HeadersInit {
  const configured = (Deno.env.get('APP_ORIGIN') ?? '*').trim();
  let allowOrigin = '*';

  if (configured !== '*') {
    const allowedList = configured
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
    if (origin && allowedList.includes(origin)) {
      allowOrigin = origin;
    } else if (allowedList.length > 0) {
      // Do not echo an untrusted Origin header; browser will block cross-origin read.
      allowOrigin = allowedList[0];
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

export function handleCorsPreflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req.headers.get('Origin')) });
  }
  return null;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  origin?: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store, private',
    },
  });
}

export function errorResponse(
  message: string,
  status = 400,
  origin?: string | null,
): Response {
  return jsonResponse({ error: message }, status, origin);
}
