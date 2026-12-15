
import React, {
  createContext,
  useContext,
  useEffect,
  useState
} from 'react';

import { useLocation } from 'react-router-dom';

import {
  getCurrentUser,
  clearAuthSession
} from '../../services/api';

import {
  expireSessionAfterCloseGrace,
  clearPendingClose
} from './sessionTimeout';

const SessionContext = createContext(null);

const INTERVAL = 5 * 60 * 1000;

const VALID_ROLES = ['Admin', 'Staff', 'RAED'];

export function SessionProvider({ children }) {
  useLocation();

  const token = sessionStorage.getItem('token');

  const validToken =
    sessionStorage.getItem('idamag_auth_version') === '2'
      ? token
      : null;

  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);

  // Initialize directly from a successful server login response.
  const initializeSession = (newToken, user) => {
    if (
      !newToken ||
      typeof newToken !== 'string' ||
      !user?.id ||
      !user.isActive ||
      !VALID_ROLES.includes(user.role)
    ) {
      throw new Error('Invalid authentication response.');
    }

    clearPendingClose();

    sessionStorage.setItem('token', newToken);
    sessionStorage.setItem('user', JSON.stringify(user));
    sessionStorage.setItem('idamag_auth_version', '2');

    setResult({
      token: newToken,
      status: 'verified',
      user
    });
  };

  useEffect(() => {
    let cancelled = false;
    let pending = false;

    const current = () =>
      !cancelled &&
      sessionStorage.getItem('token') === validToken &&
      sessionStorage.getItem('idamag_auth_version') === '2';

    const deny = () => {
      if (cancelled) return;

      clearAuthSession();

      setResult({
        token: validToken,
        status: 'denied',
        user: null
      });
    };

    if (!validToken || expireSessionAfterCloseGrace()) {
      deny();
      return;
    }

    const verify = async () => {
      if (cancelled || pending) return;

      if (!current()) {
        setResult({
          token: validToken,
          status: 'denied',
          user: null
        });

        return;
      }

      pending = true;

      try {
        const { data } = await getCurrentUser();

        if (!current()) return;

        const user = data.user || data;

        if (
          !user?.id ||
          !user.isActive ||
          !VALID_ROLES.includes(user.role)
        ) {
          deny();
          return;
        }

        sessionStorage.setItem(
          'user',
          JSON.stringify(user)
        );

        setResult({
          token: validToken,
          status: 'verified',
          user
        });

      } catch (error) {
        if (cancelled) return;

        if (!current()) {
          setResult({
            token: validToken,
            status: 'denied',
            user: null
          });

          return;
        }

        if ([401, 403].includes(error.response?.status)) {
          deny();
          return;
        }

        // A temporary network error should not interrupt
        // an already verified session.
        setResult(previous => {
          if (
            previous?.token === validToken &&
            previous.status === 'verified'
          ) {
            return previous;
          }

          return {
            token: validToken,
            status: 'error',
            user: null
          };
        });

      } finally {
        pending = false;
      }
    };

    // Verify silently when the session was initialized by login.
    // On browser refresh, wait for the first verification.
    verify();

    const timer = window.setInterval(
      verify,
      INTERVAL
    );

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        verify();
      }
    };

    document.addEventListener(
      'visibilitychange',
      onVisible
    );

    return () => {
      cancelled = true;

      window.clearInterval(timer);

      document.removeEventListener(
        'visibilitychange',
        onVisible
      );
    };

  }, [validToken, retry]);

  const session = !validToken
    ? {
        status: 'denied',
        user: null
      }
    : result?.token === validToken
      ? result
      : {
          status: 'loading',
          user: null
        };

  const retrySession = () => {
    setResult(null);
    setRetry(value => value + 1);
  };

  const continueAsGuest = () => {
    clearAuthSession();
    setResult(null);
  };

  return (
    <SessionContext.Provider
      value={{
        ...session,
        initializeSession,
        retrySession,
        continueAsGuest
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);

  if (!session) {
    throw new Error('SessionProvider is required.');
  }

  return session;
}

export function SessionLoading() {
  return (
    <div
      className="min-h-screen flex items-center justify-center text-slate-500"
      role="status"
    >
      Verifying session...
    </div>
  );
}

export function SessionError({ allowGuest = false }) {
  const {
    retrySession,
    continueAsGuest
  } = useSession();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-slate-600">

      <p>
        Unable to verify your session. Please try again.
      </p>

      <button
        type="button"
        className="rounded-xl bg-moss-600 px-5 py-2 text-white"
        onClick={retrySession}
      >
        Retry
      </button>

      {allowGuest && (
        <button
          type="button"
          onClick={continueAsGuest}
          className="text-sm text-slate-500"
        >
          Continue as Guest
        </button>
      )}

    </div>
  );
}
