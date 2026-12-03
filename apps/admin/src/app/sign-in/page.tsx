"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";

export default function AdminSignInPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || "Sign-in failed.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error connecting to authentication service.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-interlink-app-bg px-4">
      <div className="w-full max-w-md rounded-2xl border border-interlink-border bg-interlink-surface p-8 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-interlink-forest/15 text-interlink-forest">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-interlink-forest">
              Interlink Operations
            </p>
            <h1 className="font-display text-xl font-semibold text-interlink-ink">
              Admin Console Sign In
            </h1>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-interlink-muted">
          Sign in with an Interlink administrator account to manage plans, subscriptions,
          organisations, commissions, payouts, and trust &amp; safety reviews.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-500">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block text-xs font-semibold text-interlink-ink">
            Email or Username
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@interlink.local"
              required
              className="mt-1.5 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3.5 py-2.5 text-sm text-interlink-ink focus:border-interlink-forest focus:outline-none"
            />
          </label>

          <label className="block text-xs font-semibold text-interlink-ink">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1.5 w-full rounded-xl border border-interlink-border bg-interlink-app-bg px-3.5 py-2.5 text-sm text-interlink-ink focus:border-interlink-forest focus:outline-none"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-interlink-forest py-2.5 text-sm font-semibold text-white transition-colors hover:bg-interlink-forest-hover disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign In to Admin Dashboard"}
          </button>
        </form>
      </div>
    </div>
  );
}
