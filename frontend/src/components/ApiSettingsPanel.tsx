import { useEffect, useState } from "react";
import { fetchApiSettings, saveApiSettings, type ApiSettings, type ApiSettingsUpdate } from "../api";

const INITIAL_SETTINGS: ApiSettingsUpdate = {
  provider: "ollama",
  ollama_model: "qwen2.5:7b",
  ollama_base_url: "http://localhost:11434/v1",
  ollama_embed_model: "nomic-embed-text",
  ollama_vision_model: "",
  openai_api_key: "",
  openai_model: "gpt-4o-mini",
  openai_vision_model: "",
  openrouter_api_key: "",
  openrouter_model: "",
  openrouter_base_url: "https://openrouter.ai/api/v1",
  openrouter_vision_model: "",
  clear_openai_api_key: false,
  clear_openrouter_api_key: false,
};

function fromSavedSettings(settings: ApiSettings): ApiSettingsUpdate {
  return {
    ...INITIAL_SETTINGS,
    provider: settings.provider,
    ollama_model: settings.ollama_model,
    ollama_base_url: settings.ollama_base_url,
    ollama_embed_model: settings.ollama_embed_model,
    ollama_vision_model: settings.ollama_vision_model,
    openai_model: settings.openai_model,
    openai_vision_model: settings.openai_vision_model,
    openrouter_model: settings.openrouter_model,
    openrouter_base_url: settings.openrouter_base_url,
    openrouter_vision_model: settings.openrouter_vision_model,
  };
}

export default function ApiSettingsPanel() {
  const [settings, setSettings] = useState<ApiSettingsUpdate>(INITIAL_SETTINGS);
  const [saved, setSaved] = useState<ApiSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetchApiSettings().then((result) => {
      if (!active) return;
      setSaved(result);
      setSettings(fromSavedSettings(result));
      setLoading(false);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof Error ? reason.message : "Could not load API settings.");
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  function update<K extends keyof ApiSettingsUpdate>(key: K, value: ApiSettingsUpdate[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
    setStatus("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const result = await saveApiSettings(settings);
      setSaved(result);
      setSettings((current) => ({
        ...current,
        openai_api_key: "",
        openrouter_api_key: "",
        clear_openai_api_key: false,
        clear_openrouter_api_key: false,
      }));
      setStatus("Settings saved. Changes are active now.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save API settings.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="api-settings-status">Loading API settings…</p>;

  return (
    <form className="api-settings-form" onSubmit={(event) => void submit(event)}>
      <label>
        AI provider
        <select value={settings.provider} onChange={(event) => update("provider", event.target.value as ApiSettingsUpdate["provider"])}>
          <option value="ollama">Ollama (local)</option>
          <option value="openai">OpenAI</option>
          <option value="openrouter">OpenRouter</option>
        </select>
      </label>

      {settings.provider === "ollama" && (
        <div className="api-settings-fields">
          <label>Chat model<input value={settings.ollama_model} onChange={(event) => update("ollama_model", event.target.value)} placeholder="qwen2.5:7b" /></label>
          <label>Ollama URL<input value={settings.ollama_base_url} onChange={(event) => update("ollama_base_url", event.target.value)} placeholder="http://localhost:11434/v1" /></label>
          <label>Embeddings model<input value={settings.ollama_embed_model} onChange={(event) => update("ollama_embed_model", event.target.value)} placeholder="nomic-embed-text" /></label>
          <label>Vision model (optional)<input value={settings.ollama_vision_model} onChange={(event) => update("ollama_vision_model", event.target.value)} placeholder="Use chat model by default" /></label>
        </div>
      )}

      {settings.provider === "openai" && (
        <div className="api-settings-fields">
          <label>
            OpenAI API key {saved?.openai_api_key_configured && <small>Key saved</small>}
            <input type="password" autoComplete="new-password" value={settings.openai_api_key} onChange={(event) => {
              update("openai_api_key", event.target.value);
              if (event.target.value) update("clear_openai_api_key", false);
            }} placeholder={saved?.openai_api_key_configured ? "Leave blank to keep saved key" : "sk-…"} />
          </label>
          {saved?.openai_api_key_configured && <label className="api-settings-checkbox"><input type="checkbox" checked={settings.clear_openai_api_key} onChange={(event) => update("clear_openai_api_key", event.target.checked)} /> Remove saved OpenAI key</label>}
          <label>Chat model<input value={settings.openai_model} onChange={(event) => update("openai_model", event.target.value)} placeholder="gpt-4o-mini" /></label>
          <label>Vision model (optional)<input value={settings.openai_vision_model} onChange={(event) => update("openai_vision_model", event.target.value)} /></label>
        </div>
      )}

      {settings.provider === "openrouter" && (
        <div className="api-settings-fields">
          <label>
            OpenRouter API key {saved?.openrouter_api_key_configured && <small>Key saved</small>}
            <input type="password" autoComplete="new-password" value={settings.openrouter_api_key} onChange={(event) => {
              update("openrouter_api_key", event.target.value);
              if (event.target.value) update("clear_openrouter_api_key", false);
            }} placeholder={saved?.openrouter_api_key_configured ? "Leave blank to keep saved key" : "sk-or-…"} />
          </label>
          {saved?.openrouter_api_key_configured && <label className="api-settings-checkbox"><input type="checkbox" checked={settings.clear_openrouter_api_key} onChange={(event) => update("clear_openrouter_api_key", event.target.checked)} /> Remove saved OpenRouter key</label>}
          <label>Chat model<input value={settings.openrouter_model} onChange={(event) => update("openrouter_model", event.target.value)} placeholder="provider/model-name" /></label>
          <label>API URL<input value={settings.openrouter_base_url} onChange={(event) => update("openrouter_base_url", event.target.value)} placeholder="https://openrouter.ai/api/v1" /></label>
          <label>Vision model (optional)<input value={settings.openrouter_vision_model} onChange={(event) => update("openrouter_vision_model", event.target.value)} /></label>
        </div>
      )}

      <p className="api-settings-note">Ollama is still used for searching your uploaded files. API keys are saved locally and never sent back to this form.</p>
      {error && <p className="api-settings-error" role="alert">{error}</p>}
      {status && <p className="api-settings-status" role="status">{status}</p>}
      <button className="api-settings-save" type="submit" disabled={saving}>{saving ? "Saving…" : "Save API settings"}</button>
    </form>
  );
}
