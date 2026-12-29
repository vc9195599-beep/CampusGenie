import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { AuthContext, type AuthContextValue } from '../../hooks/authContext';
import type {
  AuthActionResult,
  ProfileUpdatePayload,
  SignUpPayload,
  UserProfile,
  UserRole,
  VerificationStatus,
} from '../../types/auth';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const supabase = getSupabaseClient();
  const isConfigured = supabase !== null;

  const [isLoading, setIsLoading] = useState<boolean>(isConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<UserRole[]>([]);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const hadSessionRef = useRef(false);

  const loadUserDetails = useCallback(
    async (userId: string) => {
      if (!supabase) return;

      const [profileResult, rolesResult] = await Promise.all([
        supabase
          .from('profiles')
          .select(
            'id, full_name, email, college_verification_status, department, year, created_at, updated_at',
          )
          .eq('id', userId)
          .maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', userId),
      ]);

      if (profileResult.data) {
        setProfile(profileResult.data as UserProfile);
      } else {
        setProfile(null);
      }

      if (rolesResult.data && Array.isArray(rolesResult.data)) {
        const parsedRoles = rolesResult.data
          .map((row) => row.role)
          .filter(
            (r): r is UserRole =>
              r === 'student' || r === 'faculty' || r === 'admin',
          );
        setRoles(parsedRoles);
      } else {
        setRoles([]);
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!isMounted) return;
      if (error) {
        setSessionNotice('Your previous session could not be restored. Please sign in again.');
        setSession(null);
        setUser(null);
        setProfile(null);
        setRoles([]);
        setIsLoading(false);
        return;
      }

      const activeSession = data.session ?? null;
      setSession(activeSession);
      setUser(activeSession?.user ?? null);
      hadSessionRef.current = Boolean(activeSession);

      if (activeSession?.user) {
        loadUserDetails(activeSession.user.id).finally(() => {
          if (isMounted) setIsLoading(false);
        });
      } else {
        setIsLoading(false);
      }
    });

    const { data: subscriptionData } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!isMounted) return;

        setSession(nextSession);
        setUser(nextSession?.user ?? null);

        if (event === 'SIGNED_OUT') {
          if (hadSessionRef.current) {
            setSessionNotice('You have been signed out.');
          }
          hadSessionRef.current = false;
          setProfile(null);
          setRoles([]);
          setIsLoading(false);
          return;
        }

        if (event === 'TOKEN_REFRESHED' && nextSession?.user) {
          setSessionNotice(null);
          return;
        }

        if (nextSession?.user) {
          hadSessionRef.current = true;
          setSessionNotice(null);
          // Avoid deadlocking inside auth callback by scheduling DB fetch on microtask.
          setTimeout(() => {
            if (isMounted) {
              void loadUserDetails(nextSession.user.id);
            }
          }, 0);
        } else {
          setProfile(null);
          setRoles([]);
        }
      },
    );

    return () => {
      isMounted = false;
      subscriptionData.subscription.unsubscribe();
    };
  }, [supabase, loadUserDetails]);

  const openAuthModal = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
        };
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { error: error.message };
      setIsAuthModalOpen(false);
      setSessionNotice(null);
      return { error: null };
    },
    [supabase],
  );

  const signUpWithEmail = useCallback(
    async (payload: SignUpPayload): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
        };
      }

      // Note: NEVER send a role field from the client. The DB trigger always forces 'student'.
      const { data, error } = await supabase.auth.signUp({
        email: payload.email.trim(),
        password: payload.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: {
            full_name: payload.fullName.trim().slice(0, 120),
            department: payload.department?.trim().slice(0, 100) || undefined,
            year: payload.year?.trim().slice(0, 40) || undefined,
          },
        },
      });

      if (error) return { error: error.message };

      if (!data.session) {
        return {
          error: null,
          message:
            'Account created! Check your email inbox to confirm your address before signing in.',
        };
      }

      setIsAuthModalOpen(false);
      setSessionNotice(null);
      return { error: null };
    },
    [supabase],
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) {
      return {
        error:
          'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
      };
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) return { error: error.message };
    return { error: null };
  }, [supabase]);

  const sendPasswordReset = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
        };
      }

      const trimmed = email.trim();
      if (!trimmed) {
        return { error: 'Enter your email address first to reset your password.' };
      }

      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/auth/callback`,
      });
      if (error) return { error: error.message };

      return {
        error: null,
        message: 'Password reset instructions have been sent if that account exists.',
      };
    },
    [supabase],
  );

  const signOut = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) return { error: null };

    // Best-effort cleanup of the user's temporary uploads & derived chunks before terminating the session.
    if (user) {
      try {
        const { error: fnErr } = await supabase.functions.invoke('cleanup-temporary', {
          body: { allOwnTemp: true },
        });
        if (fnErr) {
          const { data: tempRows } = await supabase
            .from('documents')
            .select('id, file_path')
            .eq('owner_id', user.id)
            .eq('is_temporary', true);
          if (tempRows && tempRows.length > 0) {
            await supabase.storage
              .from('campus-documents')
              .remove(tempRows.map((r) => r.file_path as string));
            await supabase
              .from('documents')
              .delete()
              .in(
                'id',
                tempRows.map((r) => r.id as string),
              );
          }
        }
      } catch {
        // Proceed with sign-out even if cleanup encounters a transient network error.
      }
    }

    hadSessionRef.current = false;
    const { error } = await supabase.auth.signOut();
    if (error) return { error: error.message };
    setSession(null);
    setUser(null);
    setProfile(null);
    setRoles([]);
    return { error: null };
  }, [supabase, user]);

  const updateProfile = useCallback(
    async (payload: ProfileUpdatePayload): Promise<AuthActionResult> => {
      if (!supabase || !user) {
        return { error: 'You must be signed in to update your profile.' };
      }

      // Only non-privileged profile fields are updated here.
      // college_verification_status and email are protected by DB trigger.
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: payload.full_name.trim().slice(0, 120),
          department: payload.department?.trim().slice(0, 100) || null,
          year: payload.year?.trim().slice(0, 40) || null,
        })
        .eq('id', user.id);

      if (error) return { error: error.message };
      await loadUserDetails(user.id);
      return { error: null, message: 'Profile updated.' };
    },
    [supabase, user, loadUserDetails],
  );

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    await loadUserDetails(user.id);
  }, [user, loadUserDetails]);

  const verificationStatus: VerificationStatus =
    profile?.college_verification_status ?? 'unverified';
  const isAdmin = roles.includes('admin');
  const canAccessSharedResources =
    isAdmin || verificationStatus === 'verified';

  const value = useMemo<AuthContextValue>(
    () => ({
      isConfigured,
      isLoading,
      session,
      user,
      profile,
      roles,
      isAdmin,
      verificationStatus,
      canAccessSharedResources,
      sessionNotice,
      clearSessionNotice: () => setSessionNotice(null),
      isAuthModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      sendPasswordReset,
      signOut,
      updateProfile,
      refreshProfile,
    }),
    [
      isConfigured,
      isLoading,
      session,
      user,
      profile,
      roles,
      isAdmin,
      verificationStatus,
      canAccessSharedResources,
      sessionNotice,
      isAuthModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      sendPasswordReset,
      signOut,
      updateProfile,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
