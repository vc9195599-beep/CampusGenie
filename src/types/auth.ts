export type UserRole = 'student' | 'faculty' | 'admin';

export type VerificationStatus = 'unverified' | 'pending' | 'verified';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  college_verification_status: VerificationStatus;
  department: string | null;
  year: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthActionResult {
  error: string | null;
  message?: string;
}

export interface SignUpPayload {
  email: string;
  password: string;
  fullName: string;
  department?: string;
  year?: string;
}

export interface ProfileUpdatePayload {
  full_name: string;
  department?: string | null;
  year?: string | null;
}
