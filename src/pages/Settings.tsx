import { useEffect, useState, type FormEvent } from "react";
import { listApps, onAppsChanged, type AppSummary } from "../lib/apps";
import {
  loadAiSettings,
  maskKey,
  onAiSettingsChanged,
  saveAiSettings,
  type AiSettings,
  type VoiceChoice,
} from "../lib/capabilities/settings";
import { VOICE_PROVIDERS } from "../lib/capabilities/voice";
import { CAPABILITIES, allGrants, onPermissionsChanged, setGrant, type Capability, type Grants } from "../lib/permissions";
import { stopVoice } from "../lib/capabilities/voice";
import {
  loadPairedHost,
  onPairedHostChanged,
  pairHost,
  unpairHost,
  type PairedHost,
} from "../lib/actors/local-pairing";
import { hostOrigin } from "../lib/actors/local-host";

/** Settings: AI & voice (the user's own keys), and what each app may use. */
export function Settings() {
  const [ai, setAi] = useState<AiSettings | null>(null);
  useEffect(() => {
    const load = () => void loadAiSettings().then(setAi);
    load();
    return onAiSettingsChanged(load);
  }, []);
  return (
    <div className="page settings">
      <h1>Settings</h1>
      <section aria-labelledby="ai-voice">
        <h2 id="ai-voice">AI &amp; voice</h2>
        <p className="settings-hint">
          Apps that use AI or transcription call them through appOS. Your keys stay here, in appOS on this device; apps never
          see them. A stopgap until appOS has a credential vault.
        </p>
        {ai && (
          <>
            <KeyField
              label="Anthropic API key"
              placeholder="sk-ant-…"
              value={ai.anthropicKey}
              onSave={(v) => saveAiSettings({ anthropicKey: v })}
              help="Serves apps' AI calls."
            />
            <label className="settings-row">
              <span>Transcription</span>
              <select
                value={ai.voice ?? "device"}
                onChange={(e) => void saveAiSettings({ voice: e.target.value as VoiceChoice })}
                aria-label="Transcription provider"
              >
                {VOICE_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <KeyField
              label="ElevenLabs API key"
              placeholder="Optional"
              value={ai.elevenlabsKey}
              onSave={(v) => saveAiSettings({ elevenlabsKey: v })}
              help="For ElevenLabs transcription. On this device needs no key."
            />
          </>
        )}
      </section>
      <LocalHost />
      <AppPermissions />
    </div>
  );
}

/**
 * A pairing link from the host (`/settings#appos-host=<url>&k=<key>`), read
 * once and taken off the address bar. The key rides the fragment, so no
 * server sees it.
 */
function readPairingLink(): { url: string; key: string } | undefined {
  const m = /^#appos-host=([^&]+)&k=([A-Za-z0-9_-]{32,128})$/.exec(location.hash);
  if (!m) return undefined;
  history.replaceState(history.state, "", location.pathname + location.search);
  try {
    return { url: decodeURIComponent(m[1]), key: m[2] };
  } catch {
    return undefined;
  }
}

/** Settings → Local actor host: pair with a host on your own machine, for actors with placement "local". */
function LocalHost() {
  const [paired, setPaired] = useState<PairedHost | undefined | null>(null);
  const [offer] = useState(readPairingLink);
  const [url, setUrl] = useState(offer?.url ?? "");
  const [key, setKey] = useState(offer?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const load = () => void loadPairedHost().then((p) => setPaired(p));
    load();
    return onPairedHostChanged(load);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    pairHost({ url, key })
      .then(() => {
        setUrl("");
        setKey("");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  if (paired === null) return null;
  return (
    <section aria-labelledby="local-host">
      <h2 id="local-host">Local actor host</h2>
      <p className="settings-hint">
        Actors an app creates with placement "local" run on this host, on your own machine, not in the appOS cloud. Only
        you can reach them.
      </p>
      {paired ? (
        <label className="settings-row">
          <span>Paired with</span>
          <span className="settings-saved">
            <code>{new URL(paired.url).host}</code>
            <button type="button" className="ghost" onClick={() => void unpairHost()}>
              Unpair
            </button>
          </span>
        </label>
      ) : (
        <form className="settings-key" onSubmit={submit}>
          <label className="settings-row">
            <span>Host URL</span>
            <input
              type="url"
              placeholder="https://…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-label="Host URL"
              spellCheck={false}
            />
          </label>
          <label className="settings-row">
            <span>Pairing key</span>
            <span className="settings-saved">
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-label="Pairing key"
              />
              <button disabled={busy || !url.trim() || !key.trim()}>{busy ? "Pairing…" : "Pair"}</button>
            </span>
          </label>
          {error && <p className="settings-hint" role="alert">{error}</p>}
          <p className="settings-hint">
            {offer
              ? `${hostOrigin(offer.url) ?? offer.url} asked to pair. Pair only if it is your own machine: your account becomes its owner.`
              : "Open the pairing link your host shows, or paste its URL and key. Pairing makes your account its owner."}
          </p>
        </form>
      )}
    </section>
  );
}

function KeyField({
  label,
  placeholder,
  value,
  onSave,
  help,
}: {
  label: string;
  placeholder: string;
  value: string | undefined;
  onSave: (v: string | undefined) => Promise<void>;
  help: string;
}) {
  const [draft, setDraft] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = draft.trim();
    if (!v) return;
    void onSave(v).then(() => setDraft(""));
  };
  return (
    <form className="settings-key" onSubmit={submit}>
      <label className="settings-row">
        <span>{label}</span>
        {value ? (
          <span className="settings-saved">
            <code>{maskKey(value)}</code>
            <button type="button" className="ghost" onClick={() => void onSave(undefined)}>
              Remove
            </button>
          </span>
        ) : (
          <span className="settings-saved">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={placeholder}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={label}
            />
            <button disabled={!draft.trim()}>Save</button>
          </span>
        )}
      </label>
      <p className="settings-hint">{help}</p>
    </form>
  );
}

const GRANT_LABEL = { granted: "Allowed", denied: "Not allowed" } as const;

/** Every app's grants, revocable. Shared with App info. */
export function GrantList({ did, grants }: { did: string; grants: Grants }) {
  const caps = Object.keys(grants) as Capability[];
  if (caps.length === 0) return <p className="settings-hint">Nothing asked for yet.</p>;
  return (
    <ul className="grant-list">
      {caps.map((cap) => (
        <li key={cap}>
          <span>{CAPABILITIES[cap].label}</span>
          <span className="settings-saved">
            <span className="settings-hint">{GRANT_LABEL[grants[cap]!]}</span>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                if (cap === "microphone") stopVoice(did);
                void setGrant(did, cap, grants[cap] === "granted" ? "denied" : "granted");
              }}
            >
              {grants[cap] === "granted" ? "Turn off" : "Allow"}
            </button>
            <button type="button" className="ghost" title="Ask next time" onClick={() => void setGrant(did, cap, undefined)}>
              Reset
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function useGrants(): Record<string, Grants> {
  const [all, setAll] = useState<Record<string, Grants>>({});
  useEffect(() => {
    const load = () => void allGrants().then(setAll);
    load();
    return onPermissionsChanged(load);
  }, []);
  return all;
}

function AppPermissions() {
  const grants = useGrants();
  const [apps, setApps] = useState<AppSummary[]>([]);
  useEffect(() => {
    const load = () => void listApps().then(setApps);
    load();
    return onAppsChanged(load);
  }, []);
  const asked = apps.filter((a) => grants[a.bundleId]);
  return (
    <section aria-labelledby="app-permissions">
      <h2 id="app-permissions">App permissions</h2>
      {asked.length === 0 ? (
        <p className="settings-hint">No app has asked for AI or the microphone yet.</p>
      ) : (
        asked.map((a) => (
          <div key={a.id} className="settings-app">
            <h3>{a.name}</h3>
            <GrantList did={a.bundleId} grants={grants[a.bundleId]!} />
          </div>
        ))
      )}
    </section>
  );
}
