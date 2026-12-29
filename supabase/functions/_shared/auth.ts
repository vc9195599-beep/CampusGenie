import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.49.8';

export interface AuthContext {
  user: User;
  userClient: SupabaseClient;
  adminClient: SupabaseClient;
  isAdmin: boolean;
  canAccessShared: boolean;
}

export async function requireAuth(req: Request): Promise<AuthContext> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    throw new HttpError(500, 'Server Supabase environment is not configured.');
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HttpError(401, 'Missing or invalid authorization token.');
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    throw new HttpError(401, 'Session is invalid or expired. Please sign in again.');
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [adminCheck, sharedCheck] = await Promise.all([
    userClient.rpc('is_admin', { _user_id: userData.user.id }),
    userClient.rpc('can_access_shared_resources', { _user_id: userData.user.id }),
  ]);

  return {
    user: userData.user,
    userClient,
    adminClient,
    isAdmin: Boolean(adminCheck.data),
    canAccessShared: Boolean(sharedCheck.data),
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function logUsage(
  adminClient: SupabaseClient,
  params: {
    userId: string;
    requestType: 'chat' | 'embed' | 'planner' | 'translate' | 'upload' | 'image' | 'study' | 'pyq';
    inputTokens: number;
    outputTokens: number;
  },
): Promise<void> {
  await adminClient.from('usage_logs').insert({
    user_id: params.userId,
    request_type: params.requestType,
    input_tokens: Math.max(0, Math.round(params.inputTokens)),
    output_tokens: Math.max(0, Math.round(params.outputTokens)),
  });
}

export async function logAdminAudit(
  adminClient: SupabaseClient,
  params: {
    actorId: string;
    action: string;
    targetType: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await adminClient.from('admin_audit_logs').insert({
    actor_id: params.actorId,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId ?? null,
    metadata: params.metadata ?? {},
  });
}

export async function readBoundedJson<T>(req: Request, maxBytes = 65536): Promise<T> {
  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new HttpError(413, `Request payload exceeds maximum size (${maxBytes} bytes).`);
  }
  const raw = await req.text();
  if (raw.length > maxBytes) {
    throw new HttpError(413, `Request payload exceeds maximum size (${maxBytes} bytes).`);
  }
  if (!raw.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON request body.');
  }
}

export async function checkRateLimit(
  adminClient: SupabaseClient,
  userId: string,
  requestType: 'chat' | 'upload' | 'embed' | 'planner' | 'translate' | 'image' | 'study' | 'pyq',
  maxPerWindow: number,
  windowMinutes = 10,
): Promise<void> {
  const since = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
  const { count, error } = await adminClient
    .from('usage_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('request_type', requestType)
    .gte('created_at', since);

  if (error) return; // Fail open only on transient telemetry error, never skip auth
  if ((count ?? 0) >= maxPerWindow) {
    throw new HttpError(
      429,
      `Rate limit reached for ${requestType}. Please wait a few minutes and try again.`,
    );
  }
}
