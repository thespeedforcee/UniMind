import { Terminal, X } from "lucide-react";
import { type ChatMode, type Citation, type SourceMode } from "../api";

export interface UiMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolsUsed?: string[];
}

interface ChatTerminalPanelProps {
  open: boolean;
  onClose: () => void;
  sourceMode: SourceMode;
  onChangeSourceMode: (mode: SourceMode) => void;
  chatMode: ChatMode;
  onChangeChatMode: (mode: ChatMode) => void;
  messages: UiMessage[];
  prompt: string;
  onChangePrompt: (val: string) => void;
  quotedSelection: string | null;
  onClearQuotedSelection: () => void;
  loading: boolean;
  errorMsg: string | null;
  onSend: (e: React.FormEvent) => void;
  onReset: () => void;
}

const MODE_LABELS: Record<SourceMode, string> = {
  files_only: "Tylko z plików",
  files_plus_web: "Pliki + Internet",
  web_only: "Tylko Internet",
};

export default function ChatTerminalPanel({
  open,
  onClose,
  sourceMode,
  onChangeSourceMode,
  chatMode,
  onChangeChatMode,
  messages,
  prompt,
  onChangePrompt,
  quotedSelection,
  onClearQuotedSelection,
  loading,
  errorMsg,
  onSend,
  onReset,
}: ChatTerminalPanelProps) {
  if (!open) return null;

  return (
    <aside className="chat-drawer">
      <header className="chat-drawer-header">
        <div className="drawer-title">
          <Terminal size={15} />
          <span>Terminal AI</span>
          <span className="shortcut-hint">Ctrl+`</span>
        </div>
        <div className="drawer-header-actions">
          <button type="button" className="ghost-btn" onClick={onReset}>
            Nowa rozmowa
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Ukryj (Ctrl+`)"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="drawer-modes">
        <div className="mode-switch">
          {(Object.keys(MODE_LABELS) as SourceMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={sourceMode === mode ? "mode-btn active" : "mode-btn"}
              onClick={() => onChangeSourceMode(mode)}
            >
              {MODE_LABELS[mode]}
            </button>
          ))}
        </div>

        <div className="mode-switch">
          <button
            type="button"
            className={chatMode === "assistant" ? "mode-btn active" : "mode-btn"}
            onClick={() => onChangeChatMode("assistant")}
          >
            Asystent
          </button>
          <button
            type="button"
            className={chatMode === "ai_asks_me" ? "mode-btn active" : "mode-btn"}
            onClick={() => onChangeChatMode("ai_asks_me")}
          >
            AI pyta mnie
          </button>
        </div>
      </div>

      {errorMsg && <div className="error-box">⚠️ {errorMsg}</div>}

      <div className="messages">
        {messages.length === 0 && (
          <div className="empty-state">
            <p>
              {chatMode === "ai_asks_me"
                ? "Napisz np. 'Zacznij' lub temat, z którego AI ma Cię przepytać."
                : "Zadaj pytanie do notatek, zaznacz fragment w edytorze albo poproś agenta o utworzenie pliku, PDF lub DOCX."}
            </p>
          </div>
        )}

        {messages.map((m, idx) => (
          <div key={idx} className={`msg msg-${m.role}`}>
            <div className="msg-role">
              {m.role === "user" ? "Ty" : "Unimind"}
            </div>
            <div className="msg-body">{m.content}</div>

            {m.toolsUsed && m.toolsUsed.length > 0 && (
              <div className="meta-row">
                Narzędzia: {m.toolsUsed.join(", ")}
              </div>
            )}

            {m.citations && m.citations.length > 0 && (
              <div className="citations">
                {m.citations.map((c, i) =>
                  c.type === "file" ? (
                    <span key={i} className="citation-chip">
                      📑 {c.source} ({c.score})
                    </span>
                  ) : (
                    <a
                      key={i}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="citation-chip"
                    >
                      🌐 {c.title}
                    </a>
                  )
                )}
              </div>
            )}
          </div>
        ))}

        {loading && <div className="muted">Myślę...</div>}
      </div>

      {quotedSelection && (
        <div className="quoted-box">
          <div className="quoted-header">
            <span>Zaznaczony fragment z notatki:</span>
            <button
              type="button"
              className="sticky-del"
              onClick={onClearQuotedSelection}
            >
              ×
            </button>
          </div>
          <pre className="quoted-preview">{quotedSelection}</pre>
        </div>
      )}

      <form className="chat-input-row" onSubmit={onSend}>
        <input
          type="text"
          placeholder={
            chatMode === "ai_asks_me"
              ? "Twoja odpowiedź..."
              : "Napisz pytanie lub polecenie..."
          }
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          disabled={loading}
        />
        <button type="submit" disabled={loading || !prompt.trim()}>
          Wyślij
        </button>
      </form>
    </aside>
  );
}
