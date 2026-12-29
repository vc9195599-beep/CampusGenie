import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabaseClient';

export function AuthCallback() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError('Supabase is not configured in this environment.');
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const errorDesc = params.get('error_description') || params.get('error');
    if (errorDesc) {
      setError(errorDesc);
      return;
    }

    const code = params.get('code');
    if (code) {
      supabase.auth
        .exchangeCodeForSession(code)
        .then(({ error: exchangeError }) => {
          if (exchangeError) {
            setError(exchangeError.message);
          } else {
            navigate('/', { replace: true });
          }
        });
      return;
    }

    // Fallback: check if session is already established via URL hash/storage.
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) {
        setError(sessionError.message);
      } else if (data.session) {
        navigate('/', { replace: true });
      } else {
        setError('Sign-in link is missing or expired. Please try signing in again.');
      }
    });
  }, [navigate]);

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-6 text-center">
        {error ? (
          <>
            <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
            <h1 className="mt-3 text-lg font-semibold text-ink">
              Authentication failed
            </h1>
            <p className="mt-2 text-sm text-ink-muted">{error}</p>
            <Link
              to="/"
              className="mt-5 inline-flex items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Return to chat
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" aria-hidden="true" />
            <h1 className="mt-3 text-base font-semibold text-ink">
              Completing sign-in...
            </h1>
            <p className="mt-1 text-xs text-ink-muted">
              Verifying your session securely.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
