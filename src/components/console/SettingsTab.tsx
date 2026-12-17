"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConsoleApiError, ownerFetch } from "./api";

interface SettingsData {
  publicKey: string;
  displayName: string;
  greeting: string;
  color: string;
  position: "left" | "right";
  timezone: string;
  settingsVersion: number;
  origins: Array<{ id: string; origin: string; addedAt: string }>;
  scriptTag: string;
}

function relativeLuminance(hex: string): number | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastWithWhite(hex: string): number | null {
  const lum = relativeLuminance(hex);
  if (lum === null) return null;
  return (1 + 0.05) / (lum + 0.05);
}

export function SettingsTab(props: {
  csrfToken: string;
  onTimezoneChange: (tz: string) => void;
  onUnauthorized: () => void;
}) {
  const [loaded, setLoaded] = useState<SettingsData | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [greeting, setGreeting] = useState("");
  const [color, setColor] = useState("#1f4e5f");
  const [position, setPosition] = useState<"left" | "right">("right");
  const [timezone, setTimezone] = useState("America/Los_Angeles");
  const [originsText, setOriginsText] = useState("");
  const [confirmDisable, setConfirmDisable] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const s = await ownerFetch<SettingsData>("/api/owner/settings");
      setLoaded(s);
      setDisplayName(s.displayName);
      setGreeting(s.greeting);
      setColor(s.color);
      setPosition(s.position);
      setTimezone(s.timezone);
      setOriginsText(s.origins.map((o) => o.origin).join("\n"));
      setConfirmDisable(false);
      props.onTimezoneChange(s.timezone);
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 401) {
        props.onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load settings.");
    }
  }, [props]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const parsedOrigins = originsText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const removingLastOrigin = Boolean(loaded && loaded.origins.length > 0 && parsedOrigins.length === 0);
  const contrast = contrastWithWhite(color);
  const lowContrast = contrast !== null && contrast < 4.5;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!loaded) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await ownerFetch<SettingsData>("/api/owner/settings", {
        method: "PUT",
        csrfToken: props.csrfToken,
        body: {
          expectedVersion: loaded.settingsVersion,
          displayName,
          greeting,
          color,
          position,
          timezone,
          origins: parsedOrigins,
          confirmDisable: removingLastOrigin ? confirmDisable : undefined,
        },
      });
      setLoaded(updated);
      setOriginsText(updated.origins.map((o) => o.origin).join("\n"));
      setConfirmDisable(false);
      props.onTimezoneChange(updated.timezone);
      setSavedNotice("Settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyTag() {
    if (!loaded) return;
    try {
      await navigator.clipboard.writeText(loaded.scriptTag);
      setCopyStatus("Copied!");
      setTimeout(() => setCopyStatus(null), 2000);
    } catch {
      setCopyStatus("Clipboard blocked—select and copy the tag below manually.");
    }
  }

  if (!loaded) {
    return <p className="p-6 text-sm text-slate-500">Loading settings…</p>;
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
      <form onSubmit={handleSave} className="space-y-4 border border-stone-300 bg-white p-6 lg:col-span-7">
        <h2 className="text-sm font-bold uppercase tracking-wider text-stone-900">Widget appearance & allowed websites</h2>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            {error}
          </div>
        )}
        {savedNotice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            {savedNotice}
          </div>
        )}

        <div>
          <label htmlFor="set-name" className="block text-xs font-medium text-slate-700">
            Business display name (1–60 characters)
          </label>
          <input
            id="set-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="set-greeting" className="block text-xs font-medium text-slate-700">
            Greeting (1–240 characters)
          </label>
          <textarea
            id="set-greeting"
            rows={2}
            required
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-color" className="block text-xs font-medium text-slate-700">
              Brand color
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="set-color"
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(color) ? color : "#1f4e5f"}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
              />
              <input
                type="text"
                aria-label="Brand color hex"
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            {lowContrast && (
              <p className="mt-1 text-xs text-amber-700">
                Contrast with white text is {contrast?.toFixed(2)}:1 (recommended ≥ 4.5:1).
              </p>
            )}
          </div>
          <div>
            <label htmlFor="set-pos" className="block text-xs font-medium text-slate-700">
              Launcher corner
            </label>
            <select
              id="set-pos"
              value={position}
              onChange={(e) => setPosition(e.target.value as "left" | "right")}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="right">Bottom right</option>
              <option value="left">Bottom left</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="set-tz" className="block text-xs font-medium text-slate-700">
            Time zone (IANA, e.g. America/Los_Angeles)
          </label>
          <input
            id="set-tz"
            type="text"
            required
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="set-origins" className="block text-xs font-medium text-slate-700">
            Allowed website origins (one exact origin per line, e.g. https://shop.example.com)
          </label>
          <textarea
            id="set-origins"
            rows={4}
            value={originsText}
            onChange={(e) => setOriginsText(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
          />
        </div>

        {removingLastOrigin && (
          <label className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <input
              type="checkbox"
              checked={confirmDisable}
              onChange={(e) => setConfirmDisable(e.target.checked)}
            />
            Removing all origins disables the embedded widget on every website. Confirm disable.
          </label>
        )}

        <button
          type="submit"
          disabled={saving}
          className="border border-orange-800 bg-orange-700 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-orange-800 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
      </form>

      {/* Right Preview & Tag */}
      <div className="space-y-4 lg:col-span-5">
        <div className="border border-stone-300 bg-white p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-900">Install tag</h3>
          <p className="mt-1 text-xs text-stone-600">
            Paste this tag before the closing &lt;/body&gt; on any allowed origin above.
          </p>
          <textarea
            readOnly
            rows={3}
            value={loaded.scriptTag}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-2 block w-full border border-stone-300 bg-stone-50 p-2 font-mono text-xs text-stone-900"
          />
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyTag()}
              className="border border-stone-400 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-800 hover:border-orange-600 hover:text-orange-800"
            >
              Copy tag
            </button>
            {copyStatus && <span className="text-xs text-stone-600">{copyStatus}</span>}
          </div>
        </div>

        <div className="border border-stone-300 bg-white p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-900">Live preview ({position})</h3>
          <div className="mt-3 overflow-hidden border border-stone-300">
            <div className="px-4 py-3 text-sm font-semibold text-white" style={{ backgroundColor: color }}>
              {displayName || "Business Name"}
            </div>
            <div className="bg-stone-50 p-4">
              <div className="border border-stone-200 bg-white p-3 text-xs text-stone-800">
                {greeting || "Greeting message"}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
