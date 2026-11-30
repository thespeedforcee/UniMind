import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Citation,
  type SourceMode,
  fetchHealth,
  fetchWorkspaceFiles,
  getWorkspaceDownloadUrl,
  sendChat,
  uploadMaterial,
} from "./api";
import "./App.css";

type PageKind = "folder" | "note" | "chat";
type Theme = "light" | "navy" | "black";

interface UiMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolsUsed?: string[];
}

interface WorkspacePage {
  id: string;
  parentId: string | null;
  kind: PageKind;
  title: string;
  content: string;
  messages: UiMessage[];
  history: Record<string, unknown>[];
}

interface Preferences {
  theme: Theme;
  agentName: string;
  leftWidth: number;
  rightWidth: number;
}

const STORAGE_KEY = "unimind.workspace.v1";
const PREFERENCES_KEY = "unimind.preferences.v1";
const MODE_LABELS: Record<SourceMode, string> = {
  files_only: "Moje pliki",
  files_plus_web: "Pliki + internet",
  web_only: "Internet",
};

const COMMANDS = [
  { command: "/title", label: "Tytuł", detail: "Dodaj nagłówek do strony" },
  { command: "/note", label: "Nowa notatka", detail: "Utwórz podstronę z notatką" },
  { command: "/page", label: "Nowa strona", detail: "Utwórz pustą podstronę" },
  { command: "/chat", label: "Nowy chat", detail: "Utwórz chat w tej stronie" },
  { command: "/code", label: "Blok kodu", detail: "Wstaw blok z wybranym językiem" },
];

function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function defaultPages(): WorkspacePage[] {
  return [
    { id: "home", parentId: null, kind: "folder", title: "Moja przestrzeń", content: "", messages: [], history: [] },
    { id: "welcome", parentId: "home", kind: "chat", title: "Pierwszy chat", content: "", messages: [], history: [] },
  ];
}

function loadPages(): WorkspacePage[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (
      Array.isArray(stored) &&
      stored.length > 0 &&
      stored.every(
        (page) =>
          typeof page.id === "string" &&
          (page.kind === "folder" || page.kind === "note" || page.kind === "chat") &&
          typeof page.title === "string",
      )
    ) {
      return stored as WorkspacePage[];
    }
  } catch {
    // A malformed local workspace should not prevent the app from opening.
  }
  return defaultPages();
}

function loadPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "null") as Partial<Preferences> | null;
    return {
      theme: saved?.theme === "light" || saved?.theme === "black" ? saved.theme : "navy",
      agentName: typeof saved?.agentName === "string" ? saved.agentName : "UniMind",
      leftWidth: typeof saved?.leftWidth === "number" ? saved.leftWidth : 250,
      rightWidth: typeof saved?.rightWidth === "number" ? saved.rightWidth : 270,
    };
  } catch {
    return { theme: "navy", agentName: "UniMind", leftWidth: 250, rightWidth: 270 };
  }
}

function PageIcon({ kind }: { kind: PageKind }) {
  return <span className={`page-icon icon-${kind}`} aria-hidden="true">{kind === "folder" ? "▰" : kind === "chat" ? "◌" : "▤"}</span>;
}

export default function App() {
  const [pages, setPages] = useState<WorkspacePage[]>(loadPages);
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);
  const [selectedId, setSelectedId] = useState("welcome");
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["home"]));
  const [sourceMode, setSourceMode] = useState<SourceMode>("files_plus_web");
  const [sources, setSources] = useState<string[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);
  const [modelName, setModelName] = useState("łączenie...");
  const [prompt, setPrompt] = useState("");
  const [codeLanguage, setCodeLanguage] = useState("python");
  const [creating, setCreating] = useState<PageKind | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [slashOpen, setSlashOpen] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resizing, setResizing] = useState<"left" | "right" | null>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const page = pages.find((item) => item.id === selectedId) ?? pages[0];

  const childrenByParent = useMemo(() => {
    const tree = new Map<string | null, WorkspacePage[]>();
    for (const item of pages) {
      const children = tree.get(item.parentId) ?? [];
      children.push(item);
      tree.set(item.parentId, children);
    }
    return tree;
  }, [pages]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pages));
  }, [pages]);

  useEffect(() => {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  }, [preferences]);

  useEffect(() => {
    void refreshState();
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      if (resizing === "left") {
        setPreferences((current) => ({ ...current, leftWidth: Math.min(420, Math.max(180, event.clientX)) }));
      } else {
        setPreferences((current) => ({
          ...current,
          rightWidth: Math.min(420, Math.max(200, window.innerWidth - event.clientX)),
        }));
      }
    };
    const onUp = () => setResizing(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    document.body.classList.add("is-resizing");
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.classList.remove("is-resizing");
    };
  }, [resizing]);

  async function refreshState() {
    try {
      const [health, files] = await Promise.all([fetchHealth(), fetchWorkspaceFiles()]);
      setModelName(health.model);
      setSources(health.indexed_sources);
      setTotalChunks(health.total_chunks);
      setWorkspaceFiles(files.files);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nie można połączyć się z backendem.");
    }
  }

  function updatePage(id: string, changes: Partial<WorkspacePage>) {
    setPages((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));
  }

  function createPage(kind: PageKind, title?: string, parentId?: string | null) {
    const parent = parentId ?? (page.kind === "folder" ? page.id : page.parentId);
    const next: WorkspacePage = {
      id: makeId(),
      parentId: parent,
      kind,
      title: title?.trim() || (kind === "folder" ? "Nowy folder" : kind === "chat" ? "Nowy chat" : "Nowa notatka"),
      content: "",
      messages: [],
      history: [],
    };
    setPages((current) => [...current, next]);
    if (parent) setExpanded((current) => new Set(current).add(parent));
    setSelectedId(next.id);
    setCreating(null);
    setNewTitle("");
    setSlashOpen(false);
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function startCreate(kind: PageKind) {
    setCreating(kind);
    setNewTitle("");
  }

  function commitCreate() {
    if (creating) createPage(creating, newTitle);
  }

  function applyCommand(command: string, inChat: boolean) {
    setSlashOpen(false);
    if (command === "/note") return createPage("note");
    if (command === "/page") return createPage("note", "Nowa strona");
    if (command === "/chat") return createPage("chat");
    if (command === "/title") {
      if (page && !inChat) {
        updatePage(page.id, {
          content: `${page.content.replace(/(?:^|\s)\/[\w-]*$/, "").trimEnd()}${page.content.trim() ? "\n\n" : ""}# `,
        });
      }
      setTimeout(() => (inChat ? chatInputRef.current : editorRef.current)?.focus(), 0);
      if (inChat) setPrompt("");
      return;
    }
    if (command === "/code") {
      const block = `\`\`\`${codeLanguage}\n\n\`\`\``;
      if (inChat) setPrompt((current) => `${current.replace(/(?:^|\s)\/[\w-]*$/, "").trimEnd()}${current.trim() ? "\n\n" : ""}${block}`);
      else if (page) {
        updatePage(page.id, {
          content: `${page.content.replace(/(?:^|\s)\/[\w-]*$/, "").trimEnd()}${page.content.trim() ? "\n\n" : ""}${block}`,
        });
      }
      setTimeout(() => (inChat ? chatInputRef.current : editorRef.current)?.focus(), 0);
    }
  }

  function handleSlashInput(value: string) {
    const line = value.split("\n").at(-1) ?? "";
    setSlashOpen(/(?:^|\s)\/[\w-]*$/.test(line));
  }

  function filterCommands(value: string) {
    const query = value.split("\n").at(-1)?.match(/(?:^|\s)(\/[\w-]*)$/)?.[1]?.toLowerCase() ?? "/";
    return COMMANDS.filter((item) => item.command.startsWith(query));
  }

  function selectSlashCommand(command: string, inChat: boolean) {
    applyCommand(command, inChat);
  }

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatusMsg(`Indeksowanie: ${file.name}...`);
    setErrorMsg(null);
    try {
      const result = await uploadMaterial(file);
      setSources(result.indexed_sources);
      setStatusMsg(`Dodano ${result.filename} (${result.chunks_indexed} fragmentów).`);
      await refreshState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nie udało się dodać pliku.");
      setStatusMsg(null);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || loadingChat || page?.kind !== "chat") return;
    const chatId = page.id;
    const nextMessages = [...page.messages, { role: "user" as const, content: text }];
    updatePage(chatId, { messages: nextMessages });
    setPrompt("");
    setLoadingChat(true);
    setErrorMsg(null);
    try {
      const result = await sendChat(text, sourceMode, page.history);
      setPages((current) => current.map((item) => item.id === chatId ? {
        ...item,
        history: result.history,
        messages: [...nextMessages, {
          role: "assistant",
          content: result.reply || "(Brak treści odpowiedzi)",
          citations: result.citations,
          toolsUsed: result.tools_used,
        }],
      } : item));
      setWorkspaceFiles((await fetchWorkspaceFiles()).files);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nie udało się wysłać wiadomości.");
    } finally {
      setLoadingChat(false);
    }
  }

  function clearChat() {
    if (!page || page.kind !== "chat") return;
    updatePage(page.id, { messages: [], history: [] });
  }

  function renderTree(items: WorkspacePage[], depth = 0): React.ReactNode {
    return items.map((item) => {
      const children = childrenByParent.get(item.id) ?? [];
      const isExpanded = expanded.has(item.id);
      return (
        <div key={item.id}>
          <div className={`tree-row ${item.id === selectedId ? "selected" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
            {item.kind === "folder" ? (
              <button className="tree-chevron" type="button" aria-label={isExpanded ? "Zwiń folder" : "Rozwiń folder"} onClick={() => toggleExpanded(item.id)}>
                {isExpanded ? "⌄" : "›"}
              </button>
            ) : <span className="tree-chevron-spacer" />}
            <button className="tree-item" type="button" onClick={() => setSelectedId(item.id)}>
              <PageIcon kind={item.kind} /><span className="tree-title">{item.title}</span>
            </button>
            <button className="tree-add" type="button" aria-label={`Dodaj stronę w ${item.title}`} onClick={() => { setSelectedId(item.id); startCreate("note"); }}>+</button>
          </div>
          {isExpanded && children.length > 0 && renderTree(children, depth + 1)}
        </div>
      );
    });
  }

  return (
    <div className={`app-shell theme-${preferences.theme}`} data-theme={preferences.theme}>
      <header className="titlebar">
        <div className="titlebar-brand"><img className="brand-logo" src="/unimind-logo.png" alt="" /><strong>UniMind</strong></div>
        <span className="titlebar-context">{page?.title ?? "Moja przestrzeń"}</span>
        <button className="icon-button settings-trigger" type="button" title="Ustawienia" onClick={() => setSettingsOpen((open) => !open)}>⚙</button>
      </header>

      <div className="workspace-grid" style={{ gridTemplateColumns: `${preferences.leftWidth}px 5px minmax(320px, 1fr) 5px ${preferences.rightWidth}px` }}>
        <aside className="sidebar left-sidebar">
          <div className="side-heading"><span>PRZESTRZEŃ</span><button className="icon-button" title="Utwórz folder" onClick={() => startCreate("folder")}>＋</button></div>
          <div className="quick-create">
            <button onClick={() => startCreate("note")}><span>＋</span> Nowa strona</button>
            <button onClick={() => startCreate("chat")}><span>◌</span> Nowy chat</button>
          </div>
          <div className="tree-scroll">{renderTree(childrenByParent.get(null) ?? [])}</div>
          {creating && (
            <form className="create-inline" onSubmit={(event) => { event.preventDefault(); commitCreate(); }}>
              <PageIcon kind={creating} />
              <input autoFocus value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder={creating === "folder" ? "Nazwa folderu" : creating === "chat" ? "Nazwa chatu" : "Nazwa strony"} />
              <button type="submit" aria-label="Utwórz">↵</button>
              <button type="button" aria-label="Anuluj" onClick={() => setCreating(null)}>×</button>
            </form>
          )}
          <div className="sources-section">
            <div className="side-heading"><span>MATERIAŁY DO NAUKI</span><span className="chunk-count">{totalChunks}</span></div>
            <label className="upload-button">
              {uploading ? "Indeksuję..." : "＋ Dodaj PDF / TXT / MD"}
              <input type="file" accept=".pdf,.txt,.md" onChange={handleUpload} disabled={uploading} hidden />
            </label>
            {statusMsg && <div className="inline-status">{statusMsg}</div>}
            <ul className="source-list">
              {sources.length === 0 ? <li className="empty-caption">Nie dodano jeszcze materiałów</li> : sources.map((source) => <li key={source}><span>▤</span>{source}</li>)}
            </ul>
          </div>
          <div className="sidebar-footer"><span className="connection-dot" />{modelName}</div>
        </aside>

        <div className="resize-handle" role="separator" aria-label="Zmień szerokość lewego panelu" onPointerDown={(event) => { event.preventDefault(); setResizing("left"); }} />

        <main className="main-panel">
          {settingsOpen && (
            <section className="settings-popover">
              <div className="popover-heading">Wygląd i agent</div>
              <label>Motyw
                <select value={preferences.theme} onChange={(event) => setPreferences((current) => ({ ...current, theme: event.target.value as Theme }))}>
                  <option value="light">Jasny</option><option value="navy">Granatowy</option><option value="black">Czarny</option>
                </select>
              </label>
              <label>Imię asystenta
                <input value={preferences.agentName} onChange={(event) => setPreferences((current) => ({ ...current, agentName: event.target.value }))} maxLength={32} />
              </label>
            </section>
          )}
          {errorMsg && <div className="error-banner">⚠ {errorMsg}<button onClick={() => setErrorMsg(null)}>×</button></div>}

          {page?.kind === "folder" ? (
            <div className="folder-view">
              <div className="page-breadcrumb">PRZESTRZEŃ / FOLDER</div>
              <h1 className="page-title"><PageIcon kind="folder" />{page.title}</h1>
              <p className="folder-hint">Strony, notatki i rozmowy w tym folderze.</p>
              <div className="folder-actions">
                <button onClick={() => startCreate("note")}>＋ Nowa strona</button>
                <button onClick={() => startCreate("chat")}>◌ Nowy chat</button>
                <button onClick={() => startCreate("folder")}>▰ Nowy folder</button>
              </div>
              <div className="folder-grid">
                {(childrenByParent.get(page.id) ?? []).map((child) => (
                  <button className="folder-card" key={child.id} onClick={() => setSelectedId(child.id)}>
                    <PageIcon kind={child.kind} /><span>{child.title}</span><small>{child.kind === "folder" ? "Folder" : child.kind === "chat" ? "Chat" : "Notatka"}</small>
                  </button>
                ))}
                {(childrenByParent.get(page.id) ?? []).length === 0 && <div className="folder-empty">Ten folder jest pusty. Utwórz stronę lub chat, aby zacząć.</div>}
              </div>
            </div>
          ) : page?.kind === "note" ? (
            <div className="note-view">
              <div className="page-breadcrumb">MOJA PRZESTRZEŃ / NOTATKA</div>
              <input className="page-title-input" aria-label="Tytuł strony" value={page.title} onChange={(event) => updatePage(page.id, { title: event.target.value })} />
              <div className="note-toolbar">
                <span>Strona</span><span className="toolbar-spacer" />
                <label className="language-picker">Kod:
                  <select value={codeLanguage} onChange={(event) => setCodeLanguage(event.target.value)}>
                    {["python", "javascript", "typescript", "java", "cpp", "c", "csharp", "rust", "go", "html", "css", "sql"].map((language) => <option key={language} value={language}>{language}</option>)}
                  </select>
                </label>
              </div>
              <div className="editor-wrap">
                <textarea
                  ref={editorRef}
                  className="note-editor"
                  value={page.content}
                  placeholder={"Zacznij pisać notatkę...\n\nWpisz /, aby zobaczyć komendy."}
                  onChange={(event) => { updatePage(page.id, { content: event.target.value }); handleSlashInput(event.target.value); }}
                  spellCheck
                />
                {slashOpen && filterCommands(page.content).length > 0 && (
                  <div className="slash-menu">{filterCommands(page.content).map((item) => <button key={item.command} onMouseDown={(event) => event.preventDefault()} onClick={() => selectSlashCommand(item.command, false)}><kbd>{item.command}</kbd><span>{item.label}<small>{item.detail}</small></span></button>)}</div>
                )}
              </div>
              <div className="editor-footer">Zmiany zapisywane lokalnie · Wpisz <kbd>/</kbd>, aby wstawić element</div>
            </div>
          ) : (
            <section className="chat-view">
              <header className="chat-topbar">
                <div><div className="page-breadcrumb">MOJA PRZESTRZEŃ / CHAT</div><h1>{page?.title ?? "Nowy chat"}</h1></div>
                <div className="chat-actions">
                  <select aria-label="Źródła odpowiedzi" value={sourceMode} onChange={(event) => setSourceMode(event.target.value as SourceMode)}>
                    {(Object.keys(MODE_LABELS) as SourceMode[]).map((mode) => <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>)}
                  </select>
                  <button className="subtle-button" onClick={clearChat}>Nowa rozmowa</button>
                </div>
              </header>
              <div className="messages">
                {page?.messages.length === 0 && <div className="chat-empty"><div className="empty-orbit">✳</div><h2>W czym mogę pomóc?</h2><p>Pytaj o swoje materiały, ucz się z AI albo poproś o utworzenie pliku.</p><div className="suggestion-row"><button onClick={() => setPrompt("Podsumuj moje materiały")}>Podsumuj materiały</button><button onClick={() => setPrompt("Stwórz quiz do nauki")}>Stwórz quiz</button></div></div>}
                {page?.messages.map((message, index) => (
                  <article key={`${index}-${message.role}`} className={`message message-${message.role}`}>
                    <div className="message-avatar">{message.role === "user" ? "Ty" : "✳"}</div>
                    <div className="message-content"><div className="message-author">{message.role === "user" ? "Ty" : preferences.agentName || "UniMind"}</div><div className="message-text">{message.content}</div>
                      {message.toolsUsed && message.toolsUsed.length > 0 && <div className="message-meta">Narzędzia: {message.toolsUsed.join(", ")}</div>}
                      {message.citations && message.citations.length > 0 && <div className="citation-list">{message.citations.map((citation, index) => citation.type === "file" ? <span className="citation" key={index}>▤ {citation.source}</span> : <a className="citation" href={citation.url} target="_blank" rel="noreferrer" key={index}>↗ {citation.title}</a>)}</div>}
                    </div>
                  </article>
                ))}
                {loadingChat && <div className="thinking"><span />{preferences.agentName || "UniMind"} myśli…</div>}
              </div>
              <form className="chat-composer" onSubmit={handleSend}>
                <div className="composer-wrap">
                  {slashOpen && filterCommands(prompt).length > 0 && <div className="slash-menu composer-slash-menu">{filterCommands(prompt).map((item) => <button key={item.command} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => selectSlashCommand(item.command, true)}><kbd>{item.command}</kbd><span>{item.label}<small>{item.detail}</small></span></button>)}</div>}
                  <textarea ref={chatInputRef} value={prompt} onChange={(event) => { setPrompt(event.target.value); handleSlashInput(event.target.value); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !slashOpen) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Napisz wiadomość lub wpisz /…" rows={2} disabled={loadingChat} />
                  <div className="composer-bottom"><span>AI może popełniać błędy. Sprawdzaj ważne informacje.</span><button type="submit" disabled={loadingChat || !prompt.trim()} aria-label="Wyślij wiadomość">↑</button></div>
                </div>
              </form>
            </section>
          )}
        </main>

        <div className="resize-handle" role="separator" aria-label="Zmień szerokość prawego panelu" onPointerDown={(event) => { event.preventDefault(); setResizing("right"); }} />

        <aside className="sidebar right-sidebar">
          <div className="right-panel-header"><div><span className="section-eyebrow">AKTYWNY FOLDER</span><h2>Pliki robocze</h2></div><button className="icon-button" onClick={() => void refreshState()} title="Odśwież">↻</button></div>
          <p className="right-description">Pliki utworzone przez asystenta można pobrać stąd.</p>
          <div className="workspace-file-list">
            {workspaceFiles.length === 0 ? <div className="right-empty"><span>▧</span><p>Tu pojawią się pliki utworzone przez AI.</p></div> : workspaceFiles.map((file) => <div className="workspace-file" key={file}><span className="file-symbol">▤</span><span className="file-name" title={file}>{file}</span><a href={getWorkspaceDownloadUrl(file)} download title="Pobierz">↓</a></div>)}
          </div>
          <div className="right-panel-bottom"><span>Tryb źródeł</span><strong>{MODE_LABELS[sourceMode]}</strong></div>
        </aside>
      </div>
    </div>
  );
}
