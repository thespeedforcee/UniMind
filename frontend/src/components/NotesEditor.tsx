import { useEffect, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { python } from "@codemirror/lang-python";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { cpp } from "@codemirror/lang-cpp";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { sql } from "@codemirror/lang-sql";
import { json } from "@codemirror/lang-json";
import {
  ArrowDown,
  ArrowUp,
  Code2,
  FileText,
  Heading1,
  List,
  MessageSquare,
  Plus,
  Save,
  Sparkles,
  StickyNote as StickyIcon,
  Trash2,
  Type,
} from "lucide-react";
import {
  type BlockType,
  type ItemKind,
  type NoteBlock,
  type StickyNote,
  type WorkspaceItemDocument,
  type WorkspaceItemSummary,
} from "../api";

interface NotesEditorProps {
  noteDoc: WorkspaceItemDocument;
  childItems: WorkspaceItemSummary[];
  appTheme: "light" | "navy" | "black";
  onSaveDoc: (doc: WorkspaceItemDocument) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onCreateChildItem: (
    kind: ItemKind,
    parentId: string,
    customTitle?: string
  ) => Promise<WorkspaceItemDocument | null>;
  onOpenItem: (itemId: string) => void;
  onAskAiAboutSelection: (selectedText: string) => void;
}

const LANGUAGES = [
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "cpp", label: "C / C++" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
  { id: "sql", label: "SQL" },
  { id: "json", label: "JSON" },
];

const SLASH_COMMANDS = [
  { cmd: "/title", label: "Tytuł / Nagłówek", desc: "Zmienia blok na duży nagłówek" },
  { cmd: "/text", label: "Tekst", desc: "Zwykły akapit notatki" },
  { cmd: "/list", label: "Lista punktowana", desc: "Element listy" },
  { cmd: "/code", label: "Blok kodu (VS Code)", desc: "Kod z wyborem języka (Java, Python, C++...)" },
  { cmd: "/chat", label: "Przejście do Czatu AI", desc: "Tworzy czat AI w tej stronie/folderze" },
  { cmd: "/note", label: "Nowa podstrona / notatka", desc: "Tworzy zagnieżdżoną notatkę jak w Notion" },
];

function getLanguageExtension(lang = "python") {
  switch (lang) {
    case "java":
      return [java()];
    case "javascript":
      return [javascript()];
    case "typescript":
      return [javascript({ typescript: true })];
    case "cpp":
      return [cpp()];
    case "html":
      return [html()];
    case "css":
      return [css()];
    case "sql":
      return [sql()];
    case "json":
      return [json()];
    case "python":
    default:
      return [python()];
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function NotesEditor({
  noteDoc,
  childItems,
  appTheme,
  onSaveDoc,
  onDeleteDoc,
  onCreateChildItem,
  onOpenItem,
  onAskAiAboutSelection,
}: NotesEditorProps) {
  const [doc, setDoc] = useState<WorkspaceItemDocument>(noteDoc);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [selectedText, setSelectedText] = useState<string>("");

  // Menu komend "/"
  const [slashBlockId, setSlashBlockId] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string>("");

  // Formularz sticky note
  const [stickyDraftForBlock, setStickyDraftForBlock] = useState<string | null>(null);
  const [stickyText, setStickyText] = useState("");
  const [stickyLine, setStickyLine] = useState<string>("");
  const [stickyColor, setStickyColor] = useState<StickyNote["color"]>("yellow");

  useEffect(() => {
    setDoc(noteDoc);
    setSlashBlockId(null);
  }, [noteDoc]);

  function captureSelection() {
    const active = document.activeElement;
    if (
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLInputElement
    ) {
      const start = active.selectionStart ?? 0;
      const end = active.selectionEnd ?? 0;
      const slice = active.value.slice(start, end).trim();
      if (slice) {
        setSelectedText(slice);
        return;
      }
    }
    const winSel = window.getSelection()?.toString().trim() || "";
    if (winSel) {
      setSelectedText(winSel);
    }
  }

  async function handleSave() {
    setSaving(true);
    setSaveStatus(null);
    try {
      await onSaveDoc(doc);
      setSaveStatus("Zapisano.");
      setTimeout(() => setSaveStatus(null), 2000);
    } catch (err) {
      setSaveStatus(err instanceof Error ? err.message : "Błąd zapisu.");
    } finally {
      setSaving(false);
    }
  }

  function addBlock(type: BlockType) {
    const newBlock: NoteBlock = {
      id: makeId("blk"),
      type,
      content: "",
      language: type === "code" ? "python" : undefined,
      stickyNotes: [],
    };
    setDoc((prev) => ({ ...prev, blocks: [...prev.blocks, newBlock] }));
  }

  function updateBlock(blockId: string, patch: Partial<NoteBlock>) {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    }));
  }

  function handleBlockTextChange(blockId: string, value: string) {
    updateBlock(blockId, { content: value });
    if (value.startsWith("/")) {
      setSlashBlockId(blockId);
      setSlashQuery(value.toLowerCase());
    } else if (slashBlockId === blockId) {
      setSlashBlockId(null);
      setSlashQuery("");
    }
  }

  async function applySlashCommand(blockId: string, cmd: string) {
    setSlashBlockId(null);
    setSlashQuery("");

    if (cmd === "/title") {
      updateBlock(blockId, { type: "heading", content: "" });
    } else if (cmd === "/text") {
      updateBlock(blockId, { type: "paragraph", content: "" });
    } else if (cmd === "/list") {
      updateBlock(blockId, { type: "bullet", content: "" });
    } else if (cmd === "/code") {
      updateBlock(blockId, { type: "code", language: "java", content: "" });
    } else if (cmd === "/chat") {
      const created = await onCreateChildItem("chat", doc.id, "Czat AI");
      if (created) {
        updateBlock(blockId, {
          type: "link",
          content: created.title,
          targetId: created.id,
          targetKind: "chat",
        });
      }
    } else if (cmd === "/note") {
      const created = await onCreateChildItem("note", doc.id, "Podstrona");
      if (created) {
        updateBlock(blockId, {
          type: "link",
          content: created.title,
          targetId: created.id,
          targetKind: "note",
        });
      }
    }
  }

  function removeBlock(blockId: string) {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== blockId),
    }));
  }

  function moveBlock(index: number, dir: -1 | 1) {
    setDoc((prev) => {
      const next = [...prev.blocks];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, blocks: next };
    });
  }

  function handleAddSticky(blockId: string) {
    const trimmed = stickyText.trim();
    if (!trimmed) return;
    const lineNum = stickyLine.trim() ? Number.parseInt(stickyLine, 10) : undefined;
    const note: StickyNote = {
      id: makeId("st"),
      text: trimmed,
      color: stickyColor,
      line: Number.isFinite(lineNum) ? lineNum : undefined,
    };
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) =>
        b.id === blockId
          ? { ...b, stickyNotes: [...(b.stickyNotes || []), note] }
          : b
      ),
    }));
    setStickyText("");
    setStickyLine("");
    setStickyDraftForBlock(null);
  }

  function removeSticky(blockId: string, stickyId: string) {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) =>
        b.id === blockId
          ? {
              ...b,
              stickyNotes: (b.stickyNotes || []).filter((s) => s.id !== stickyId),
            }
          : b
      ),
    }));
  }

  const filteredSlash = SLASH_COMMANDS.filter((c) =>
    c.cmd.startsWith(slashQuery.trim() || "/")
  );

  return (
    <div
      className="notes-workspace"
      onMouseUp={captureSelection}
      onKeyUp={captureSelection}
    >
      {/* Górny pasek notatki */}
      <div className="notes-toolbar">
        <div className="notes-toolbar-left">
          <button
            type="button"
            className="primary-sm-btn"
            onClick={handleSave}
            disabled={saving}
          >
            <Save size={14} /> {saving ? "Zapisuję..." : "Zapisz"}
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => onCreateChildItem("note", doc.id)}
          >
            <Plus size={14} /> Podstrona
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => onCreateChildItem("chat", doc.id)}
          >
            <MessageSquare size={14} /> Czat w tej stronie
          </button>
          <button
            type="button"
            className="ghost-btn danger"
            onClick={() => onDeleteDoc(doc.id)}
            title="Usuń stronę"
          >
            <Trash2 size={14} />
          </button>
          {saveStatus && <span className="save-pill">{saveStatus}</span>}
        </div>

        {selectedText && (
          <button
            type="button"
            className="ask-selection-btn"
            onClick={() => {
              onAskAiAboutSelection(selectedText);
              setSelectedText("");
            }}
          >
            <Sparkles size={14} /> Zapytaj AI o zaznaczenie
          </button>
        )}
      </div>

      {/* Tytuł strony */}
      <input
        type="text"
        className="note-title-input"
        value={doc.title}
        onChange={(e) => setDoc((prev) => ({ ...prev, title: e.target.value }))}
        placeholder="Tytuł strony..."
      />

      {/* Zagnieżdżone podstrony / czaty (styl Notion) */}
      {childItems.length > 0 && (
        <div className="subpages-bar">
          {childItems.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className="subpage-pill"
              onClick={() => onOpenItem(ch.id)}
            >
              {ch.kind === "chat" ? <MessageSquare size={13} /> : <FileText size={13} />}
              <span>{ch.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* Lista bloków */}
      <div className="blocks-list">
        {doc.blocks.map((block, index) => (
          <div key={block.id} className="block-card">
            <div className="block-controls">
              <span className="block-type-tag">
                {block.type === "heading" && "Tytuł / Nagłówek"}
                {block.type === "paragraph" && "Tekst (wpisz / dla komend)"}
                {block.type === "bullet" && "Lista"}
                {block.type === "code" && "Kod (VS Code)"}
                {block.type === "link" && "Odnośnik"}
              </span>

              <div className="block-actions">
                {block.type === "code" && (
                  <select
                    className="lang-select"
                    value={block.language || "python"}
                    onChange={(e) =>
                      updateBlock(block.id, { language: e.target.value })
                    }
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title="Dodaj sticky note"
                  onClick={() =>
                    setStickyDraftForBlock(
                      stickyDraftForBlock === block.id ? null : block.id
                    )
                  }
                >
                  <StickyIcon size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Przesuń w górę"
                  onClick={() => moveBlock(index, -1)}
                  disabled={index === 0}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Przesuń w dół"
                  onClick={() => moveBlock(index, 1)}
                  disabled={index === doc.blocks.length - 1}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  title="Usuń blok"
                  onClick={() => removeBlock(block.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {block.type === "heading" && (
              <input
                type="text"
                className="block-heading-input"
                value={block.content}
                onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                placeholder="Wpisz nagłówek lub /..."
              />
            )}

            {block.type === "paragraph" && (
              <textarea
                className="block-textarea"
                rows={Math.max(2, block.content.split("\n").length)}
                value={block.content}
                onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                placeholder="Wpisz notatkę lub / aby zobaczyć komendy (/code, /chat, /note, /title)..."
              />
            )}

            {block.type === "bullet" && (
              <div className="bullet-row">
                <span className="bullet-dot">•</span>
                <textarea
                  className="block-textarea"
                  rows={Math.max(1, block.content.split("\n").length)}
                  value={block.content}
                  onChange={(e) => handleBlockTextChange(block.id, e.target.value)}
                  placeholder="Element listy lub /..."
                />
              </div>
            )}

            {block.type === "code" && (
              <div className="vscode-block">
                <CodeMirror
                  value={block.content}
                  theme={appTheme === "light" ? "light" : oneDark}
                  extensions={getLanguageExtension(block.language)}
                  onChange={(val) => updateBlock(block.id, { content: val })}
                  basicSetup={{
                    lineNumbers: true,
                    highlightActiveLineGutter: true,
                    foldGutter: true,
                  }}
                />
              </div>
            )}

            {block.type === "link" && block.targetId && (
              <button
                type="button"
                className="block-link-card"
                onClick={() => onOpenItem(block.targetId!)}
              >
                {block.targetKind === "chat" ? (
                  <MessageSquare size={16} />
                ) : (
                  <FileText size={16} />
                )}
                <span>Otwórz: {block.content}</span>
              </button>
            )}

            {/* Menu komend "/" */}
            {slashBlockId === block.id && filteredSlash.length > 0 && (
              <div className="slash-menu">
                {filteredSlash.map((item) => (
                  <button
                    key={item.cmd}
                    type="button"
                    className="slash-item"
                    onClick={() => applySlashCommand(block.id, item.cmd)}
                  >
                    <span className="slash-cmd">{item.cmd}</span>
                    <span className="slash-label">{item.label}</span>
                    <span className="slash-desc">{item.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Formularz nowej sticky note */}
            {stickyDraftForBlock === block.id && (
              <div className="sticky-form">
                {block.type === "code" && (
                  <input
                    type="number"
                    min={1}
                    className="sticky-line-input"
                    placeholder="Linia (opcj.)"
                    value={stickyLine}
                    onChange={(e) => setStickyLine(e.target.value)}
                  />
                )}
                <input
                  type="text"
                  className="sticky-text-input"
                  placeholder="Treść adnotacji / sticky note..."
                  value={stickyText}
                  onChange={(e) => setStickyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddSticky(block.id);
                    }
                  }}
                />
                <select
                  className="lang-select"
                  value={stickyColor}
                  onChange={(e) =>
                    setStickyColor(e.target.value as StickyNote["color"])
                  }
                >
                  <option value="yellow">Żółta</option>
                  <option value="blue">Niebieska</option>
                  <option value="pink">Różowa</option>
                  <option value="green">Zielona</option>
                </select>
                <button
                  type="button"
                  className="primary-sm-btn"
                  onClick={() => handleAddSticky(block.id)}
                >
                  Przypnij
                </button>
              </div>
            )}

            {/* Przypięte sticky notes */}
            {block.stickyNotes && block.stickyNotes.length > 0 && (
              <div className="sticky-list">
                {block.stickyNotes.map((st) => (
                  <div key={st.id} className={`sticky-note sticky-${st.color}`}>
                    <div className="sticky-content">
                      {st.line !== undefined && (
                        <span className="sticky-line-badge">Linia {st.line}</span>
                      )}
                      <span>{st.text}</span>
                    </div>
                    <button
                      type="button"
                      className="sticky-del"
                      onClick={() => removeSticky(block.id, st.id)}
                      title="Usuń adnotację"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Pasek dodawania nowych bloków */}
      <div className="add-block-bar">
        <button type="button" className="ghost-btn" onClick={() => addBlock("paragraph")}>
          <Type size={14} /> + Tekst
        </button>
        <button type="button" className="ghost-btn" onClick={() => addBlock("heading")}>
          <Heading1 size={14} /> + Tytuł
        </button>
        <button type="button" className="ghost-btn" onClick={() => addBlock("bullet")}>
          <List size={14} /> + Lista
        </button>
        <button type="button" className="ghost-btn" onClick={() => addBlock("code")}>
          <Code2 size={14} /> + Kod (VS Code)
        </button>
      </div>
    </div>
  );
}
