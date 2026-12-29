import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type {
  AuthActionResult,
  ProfileUpdatePayload,
  SignUpPayload,
  UserProfile,
  UserRole,
  VerificationStatus,
} from '../types/auth';

export interface AuthContextValue {
  isConfigured: boolean;
  isLoading: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  roles: UserRole[];
  isAdmin: boolean;
  verificationStatus: VerificationStatus;
  canAccessSharedResources: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  isAuthModalOpen: boolean;
  authModalMode: 'signin' | 'signup';
  openAuthModal: (mode?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmail: (payload: SignUpPayload) => Promise<AuthActionResult>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
  updateProfile: (payload: ProfileUpdatePayload) => Promise<AuthActionResult>;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
