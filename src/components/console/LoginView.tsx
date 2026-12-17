"use client";

import { useState, type FormEvent } from "react";
import { ConsoleApiError, ownerFetch } from "./api";

export interface OwnerIdentity {
  id: string;
  email: string;
  siteId: string;
}

export function LoginView(props: {
  signedOutMessage?: string | null;
  onSuccess: (owner: OwnerIdentity, csrfToken: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await ownerFetch<{ owner: OwnerIdentity; csrfToken: string }>("/api/owner/login", {
        method: "POST",
        body: { email, password },
      });
      props.onSuccess(res.owner, res.csrfToken);
    } catch (err) {
      if (err instanceof ConsoleApiError) {
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-100 px-4 py-12">
      <div className="w-full max-w-sm border-2 border-stone-900 bg-white p-7 shadow-[6px_6px_0px_0px_rgba(234,88,12,1)]">
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 bg-orange-600" aria-hidden="true" />
          <p className="text-xs font-bold uppercase tracking-widest text-stone-600">PageBell</p>
        </div>
        <h1 className="mt-2 text-xl font-bold tracking-tight text-stone-900">
          Owner Console Sign In
        </h1>

        {props.signedOutMessage && (
          <p className="mt-3 border border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-700">
            {props.signedOutMessage}
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 border border-red-400 bg-red-50 px-3 py-2 text-xs font-medium text-red-900"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="owner-email" className="block text-xs font-semibold uppercase tracking-wide text-stone-700">
              Email
            </label>
            <input
              id="owner-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block w-full border border-stone-400 px-3 py-2 text-sm text-stone-900 focus:border-orange-600 focus:outline-none focus:ring-1 focus:ring-orange-600"
            />
          </div>

          <div>
            <label htmlFor="owner-password" className="block text-xs font-semibold uppercase tracking-wide text-stone-700">
              Password
            </label>
            <div className="relative mt-1">
              <input
                id="owner-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="block w-full border border-stone-400 px-3 py-2 pr-14 text-sm text-stone-900 focus:border-orange-600 focus:outline-none focus:ring-1 focus:ring-orange-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-2 flex items-center px-2 text-xs font-semibold uppercase text-stone-600 hover:text-orange-700"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full border border-orange-800 bg-orange-700 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-orange-800 disabled:opacity-50"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}
