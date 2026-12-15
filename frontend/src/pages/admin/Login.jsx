
import React, { useState, useEffect } from 'react';

import {
  useNavigate,
  useLocation
} from 'react-router-dom';

import { Eye, EyeOff } from 'lucide-react';

import {
  login,
  clearAuthSession
} from '../../services/api';

import logo from '../../assets/dalogo.png';

import {
  RAED_REPORT_URL
} from '../../components/auth/RaedRedirect';

import {
  useSession
} from '../../components/auth/SessionContext';

function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  const { initializeSession } = useSession();

  useEffect(() => {
    if (error) {
      const timer = setTimeout(
        () => setError(''),
        3000
      );

      return () => clearTimeout(timer);
    }
  }, [error]);

  const handleInputChange = (setter) => (e) => {
    setter(e.target.value);

    if (error) {
      setError('');
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();

    if (isLoading) return;

    setIsLoading(true);
    setError('');

    try {
      clearAuthSession();

      const res = await login({
        username: username.trim(),
        password
      });

      const { token, ...user } = res.data;

      if (
        !token ||
        typeof token !== 'string' ||
        !user.id ||
        !user.isActive ||
        !['Admin', 'Staff', 'RAED'].includes(user.role)
      ) {
        throw new Error(
          'Invalid authentication response.'
        );
      }

      // Immediately initialize the verified session.
      // No additional blocking verification is needed.
      initializeSession(token, user);

      if (user.role === 'RAED') {
        window.location.replace(RAED_REPORT_URL);
        return;
      }

      const requested = location.state?.from;

      const requestedPath = requested?.pathname
        ? `${requested.pathname}${requested.search || ''}${requested.hash || ''}`
        : null;

      const adminPaths = [
        '/reports',
        '/users',
        '/office-division-management',
        '/activity-logs',
        '/feedback-management'
      ];

      const isAdminPath = adminPaths.some(path =>
        requested?.pathname === path ||
        requested?.pathname?.startsWith(`${path}/`)
      );

      const isSafePath =
        requestedPath &&
        requestedPath.startsWith('/') &&
        !requestedPath.startsWith('//') &&
        !requestedPath.includes('\\');

      const isAuthPath = [
        '/login',
        '/register'
      ].includes(requested?.pathname);

      const canVisitRequested =
        isSafePath &&
        !isAuthPath &&
        (user.role === 'Admin' || !isAdminPath);

      navigate(
        canVisitRequested
          ? requestedPath
          : user.role === 'Admin'
            ? '/reports'
            : '/',
        { replace: true }
      );

    } catch (err) {
      clearAuthSession();

      setError(
        err.response?.data?.message ||
        'Login failed. Please check your username and password.'
      );

    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">

      <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl border border-slate-100 p-8">

        <div className="text-center mb-8">

          <div className="w-16 h-16 mx-auto mb-4 flex items-center justify-center transition-transform hover:scale-105 duration-300">

            <img
              src={logo}
              alt="DA Logo"
              className="w-full h-full object-contain drop-shadow-md"
            />

          </div>

          <img
            src="/I-DAMAG%20NAME%20LOGO.png"
            alt="I-DAMAG"
            className="mx-auto mb-2 h-auto max-h-20 w-full max-w-[260px] object-contain"
          />

          <p className="text-sm font-bold text-slate-500 mt-1.5 uppercase tracking-widest">
            Staff Portal
          </p>

        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 px-4 py-2 bg-red-50 text-red-600 rounded-xl text-[11px] font-bold border border-red-100 animate-in fade-in slide-in-from-top-2 duration-300 flex items-center gap-2"
          >

            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-3 w-3 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={3}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>

            {error}

          </div>
        )}

        <form
          onSubmit={handleLogin}
          className="space-y-4"
        >

          <div>

            <label
              htmlFor="username"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Username
            </label>

            <input
              id="username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={handleInputChange(setUsername)}
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-4 focus:ring-moss-600/10 focus:border-moss-600 transition-all outline-none"
              placeholder="Enter your username"
            />

          </div>

          <div>

            <label
              htmlFor="password"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Password
            </label>

            <div className="relative">

              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={handleInputChange(setPassword)}
                className="w-full pl-4 pr-12 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-4 focus:ring-moss-600/10 focus:border-moss-600 transition-all outline-none"
                placeholder="••••••••"
              />

              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                onClick={() =>
                  setShowPassword(previous => !previous)
                }
                aria-label={
                  showPassword
                    ? 'Hide password'
                    : 'Show password'
                }
                tabIndex={-1}
              >
                {showPassword
                  ? <EyeOff size={18} />
                  : <Eye size={18} />
                }
              </button>

            </div>

          </div>

          <button
            type="submit"
            disabled={isLoading}
            className={`w-full bg-moss-600 hover:bg-moss-700 text-white text-sm font-bold py-3.5 rounded-xl mt-2 shadow-lg shadow-moss-600/20 transition-all transform active:scale-[0.98] ${
              isLoading
                ? 'opacity-70 cursor-not-allowed'
                : ''
            }`}
          >
            {isLoading ? 'Signing In...' : 'Sign In'}
          </button>

        </form>

      </div>

    </div>
  );
}

export default Login;
