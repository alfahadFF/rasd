import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Loader2, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { auth, googleProvider, isAllowedOwner } from '../firebase';

interface OwnerAuthContextValue {
  user: User | null;
  signOutOwner: () => Promise<void>;
}

const OwnerAuthContext = createContext<OwnerAuthContextValue>({
  user: null,
  signOutOwner: async () => {},
});

export function useOwnerAuth(): OwnerAuthContextValue {
  return useContext(OwnerAuthContext);
}

class AuthErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#080C12] text-slate-100 flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#0C121C] border border-rose-500/40 rounded-lg p-6 space-y-4 text-center">
            <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
            <h1 className="text-lg font-bold text-slate-100">تعذّر تحميل راصد ألفا</h1>
            <p className="text-xs text-slate-400 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md transition-colors"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function OwnerAuthGate({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [ownerUser, setOwnerUser] = useState<User | null>(null);
  const [serverVerified, setServerVerified] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [deniedMessage, setDeniedMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cancelled) return;

      if (!firebaseUser) {
        setOwnerUser(null);
        setServerVerified(false);
        setAuthReady(true);
        return;
      }

      if (!isAllowedOwner(firebaseUser)) {
        setOwnerUser(null);
        setServerVerified(false);
        setDeniedMessage(
          'الوصول مرفوض. هذا النظام خاص ومغلق ولا يُسمح باستخدامه إلا لحساب المالك المصرّح به فقط.'
        );
        try {
          await signOut(auth);
        } catch {
          // ignore sign-out error
        }
        if (!cancelled) setAuthReady(true);
        return;
      }

      // Verify owner token directly with the backend API before unlocking the workspace
      try {
        const token = await firebaseUser.getIdToken();
        const resp = await fetch('/api/auth/session', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) {
          setOwnerUser(null);
          setServerVerified(false);
          setDeniedMessage(
            'الوصول مرفوض من الخادم. يُسمح بالدخول لحساب المالك المصرّح به فقط.'
          );
          await signOut(auth);
          if (!cancelled) setAuthReady(true);
          return;
        }
        if (!cancelled) {
          setDeniedMessage(null);
          setOwnerUser(firebaseUser);
          setServerVerified(true);
          setAuthReady(true);
        }
      } catch {
        if (!cancelled) {
          setOwnerUser(null);
          setServerVerified(false);
          setDeniedMessage('تعذّر التحقق من الجلسة مع الخادم. يرجى المحاولة مرة أخرى.');
          setAuthReady(true);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setDeniedMessage(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!isAllowedOwner(cred.user)) {
        setDeniedMessage(
          'الوصول مرفوض. هذا النظام خاص ومغلق ولا يُسمح باستخدامه إلا لحساب المالك المصرّح به فقط.'
        );
        await signOut(auth);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setDeniedMessage(null);
      } else {
        setDeniedMessage('تعذّر إتمام تسجيل الدخول بحساب Google. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signOutOwner = async () => {
    setServerVerified(false);
    setOwnerUser(null);
    setDeniedMessage(null);
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#080C12] text-slate-200 flex flex-col items-center justify-center gap-3"
      >
        <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
        <p className="text-sm font-medium text-slate-400">جاري التحقق من صلاحية الدخول...</p>
      </div>
    );
  }

  if (!ownerUser || !serverVerified) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#080C12] text-slate-100 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full bg-[#0C121C] border border-[#1E2A3C] rounded-lg p-8 space-y-6 shadow-2xl">
          <div className="text-center space-y-2.5">
            <div className="w-12 h-12 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-amber-400" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">راصد ألفا</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              منصة خاصة محمية. يلزم تسجيل الدخول بالحساب الشخصي المصرّح به للوصول إلى النظام وبياناته.
            </p>
          </div>

          {deniedMessage && (
            <div className="p-3.5 rounded-md bg-rose-950/60 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{deniedMessage}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={signingIn}
            className="w-full py-3 px-4 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-sm transition-colors flex items-center justify-center gap-2.5"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.73 4.34-5.27 4.34-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.8 0 3.01.77 3.7 1.43l2.52-2.44C16.77 4.13 14.68 3.2 12.17 3.2 7.1 3.2 3 7.3 3 12.5s4.1 9.3 9.17 9.3c5.3 0 8.81-3.73 8.81-8.98 0-.6-.06-1.06-.15-1.72z"
                />
              </svg>
            )}
            <span>{signingIn ? 'جاري التحقق...' : 'تسجيل الدخول بحساب Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <AuthErrorBoundary>
      <OwnerAuthContext.Provider value={{ user: ownerUser, signOutOwner }}>
        {children}
      </OwnerAuthContext.Provider>
    </AuthErrorBoundary>
  );
}

export function OwnerSignOutButton() {
  const { signOutOwner } = useOwnerAuth();
  return (
    <button
      type="button"
      onClick={() => void signOutOwner()}
      title="تسجيل الخروج"
      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#111927] hover:bg-rose-950/60 text-slate-300 hover:text-rose-200 border border-[#26364F] hover:border-rose-500/40 rounded-md transition-colors whitespace-nowrap shrink-0"
    >
      <LogOut className="w-3.5 h-3.5" />
      <span>خروج</span>
    </button>
  );
}
