import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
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

const CodeBlockEditor = lazy(() => import("./components/CodeBlockEditor"));
const ApiSettingsPanel = lazy(() => import("./components/ApiSettingsPanel"));

type PageKind = "folder" | "note" | "chat";
type Theme = "light" | "navy" | "black";

interface UiMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  toolsUsed?: string[];
}

interface PageReminder {
  id: string;
  text: string;
  at: string;
}

interface WorkspacePage {
  id: string;
  parentId: string | null;
  kind: PageKind;
  title: string;
  icon?: string;
  cover?: string;
  reminders?: PageReminder[];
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
  { command: "/h1", aliases: ["/title", "/heading1"], label: "Heading 1", detail: "Insert a large heading", template: "# " },
  { command: "/h2", aliases: ["/heading2"], label: "Heading 2", detail: "Insert a medium heading", template: "## " },
  { command: "/h3", aliases: ["/heading3"], label: "Heading 3", detail: "Insert a small heading", template: "### " },
  { command: "/text", aliases: ["/paragraph"], label: "Text", detail: "Insert a paragraph", template: "" },
  { command: "/list", aliases: ["/bullet"], label: "Bulleted list", detail: "Start a bulleted list", template: "- " },
  { command: "/todo", aliases: ["/task", "/checkbox"], label: "To-do", detail: "Insert an unchecked task", template: "- [ ] " },
  { command: "/quote", aliases: ["/blockquote"], label: "Quote", detail: "Insert a quote block", template: "> " },
  { command: "/callout", aliases: ["/box"], label: "Callout", detail: "Insert a highlighted tip", template: "> 💡 " },
  { command: "/toggle", aliases: ["/collapse"], label: "Toggle", detail: "Insert collapsible content", template: "<details>\n<summary>Toggle title</summary>\n\nContent\n</details>" },
  { command: "/line", aliases: ["/divider", "/hr"], label: "Divider", detail: "Insert a horizontal divider", template: "---" },
  { command: "/table", aliases: [], label: "Table", detail: "Insert a 2-column table", template: "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |" },
  { command: "/columns", aliases: [], label: "Columns", detail: "Insert a 2-column layout", template: ":::columns\n:::column\nColumn 1\n:::\n:::column\nColumn 2\n:::\n:::/columns" },
  { command: "/toc", aliases: ["/contents"], label: "Table of contents", detail: "Insert a heading-based contents placeholder", template: "[[TOC]]" },
  { command: "/page", aliases: ["/subpage", "/note"], label: "Page", detail: "Create a nested page here", template: "" },
  { command: "/chat", aliases: [], label: "New chat", detail: "Create a chat inside this page", template: "" },
  { command: "/link", aliases: ["/wikilink"], label: "Link to page", detail: "Search and link another page", template: "" },
  { command: "/date", aliases: ["/today"], label: "Today", detail: "Insert today's date", template: "" },
  { command: "/time", aliases: ["/now"], label: "Current time", detail: "Insert the current time", template: "" },
  { command: "/reminder", aliases: [], label: "Reminder", detail: "Add a reminder note", template: "⏰ Reminder: " },
  { command: "/template", aliases: [], label: "Meeting template", detail: "Insert a meeting notes template", template: "# Meeting notes\n\n## Attendees\n- \n\n## Agenda\n- \n\n## Notes\n\n## Action items\n- [ ] " },
  { command: "/code", aliases: [], label: "Code", detail: "Insert a fenced code block", template: "```python\n\n```" },
  { command: "/math", aliases: ["/equation"], label: "Equation", detail: "Insert a LaTeX equation", template: "$$\n\n$$" },
  { command: "/image", aliases: ["/picture"], label: "Image", detail: "Insert an image from a URL", template: "![](https://)" },
  { command: "/file", aliases: ["/attachment"], label: "File", detail: "Insert a file link", template: "[File name](https://)" },
  { command: "/bookmark", aliases: [], label: "Bookmark", detail: "Insert a rich link card", template: "[Bookmark](https://)" },
  { command: "/draw", aliases: ["/canvas"], label: "Drawing canvas", detail: "Insert a drawing placeholder", template: "[Drawing canvas]" },
  { command: "/summarize", aliases: ["/summary"], label: "Summarize", detail: "Summarize this page with AI", template: "" },
  { command: "/improve", aliases: ["/proofread"], label: "Improve writing", detail: "Improve the last paragraph with AI", template: "" },
  { command: "/brainstorm", aliases: ["/ideas"], label: "Brainstorm", detail: "Generate ideas from this page title", template: "" },
  { command: "/translate", aliases: [], label: "Translate", detail: "Translate this page with AI", template: "" },
  { command: "/help", aliases: [], label: "Help", detail: "Open the command guide", template: "" },
];

const CODE_LANGUAGES = [
  { value: "python", label: "Python" },
  { value: "javascript", label: "JavaScript" },
  { value: "typescript", label: "TypeScript" },
  { value: "java", label: "Java" },
  { value: "cpp", label: "C / C++" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "sql", label: "SQL" },
  { value: "json", label: "JSON" },
];

interface NoteEditorSegment {
  type: "text" | "code";
  content: string;
  start: number;
  end: number;
  language?: string;
  codeStart?: number;
  codeEnd?: number;
  languageStart?: number;
  languageEnd?: number;
}

function splitNoteContent(content: string): NoteEditorSegment[] {
  const segments: NoteEditorSegment[] = [];
  const codeBlock = /```([^\r\n]*)\r?\n([\s\S]*?)\r?\n```/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = codeBlock.exec(content)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: "text", content: content.slice(cursor, match.index), start: cursor, end: match.index });
    }

    const openingLineEnd = match[0].indexOf("\n");
    const codeStart = match.index + openingLineEnd + 1;
    segments.push({
      type: "code",
      content: match[2],
      start: match.index,
      end: codeBlock.lastIndex,
      language: match[1].trim() || "plaintext",
      codeStart,
      codeEnd: codeStart + match[2].length,
      languageStart: match.index + 3,
      languageEnd: match.index + 3 + match[1].length,
    });
    cursor = codeBlock.lastIndex;
  }

  if (cursor < content.length || segments.length === 0 || segments[segments.length - 1].type === "code") {
    segments.push({ type: "text", content: content.slice(cursor), start: cursor, end: content.length });
  }
  return segments;
}

function replaceContentRange(content: string, start: number, end: number, replacement: string): string {
  return `${content.slice(0, start)}${replacement}${content.slice(end)}`;
}

function removeSlashCommand(value: string): string {
  return value.replace(/(?:^|\s)\/[\w-]*$/, "").trimEnd();
}

function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function defaultPages(): WorkspacePage[] {
  return [
    { id: "home", parentId: null, kind: "folder", title: "My workspace", content: "", messages: [], history: [] },
    { id: "welcome", parentId: "home", kind: "chat", title: "First chat", content: "", messages: [], history: [] },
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

function PageIcon({ kind, icon }: { kind: PageKind; icon?: string }) {
  return <span className={`page-icon icon-${kind}`} aria-hidden="true">{icon || (kind === "folder" ? "▰" : kind === "chat" ? "◌" : "▤")}</span>;
}

function renderMarkdownPreview({
  content,
  pages,
  onOpenPage,
  onToggleTask,
}: {
  content: string;
  pages: WorkspacePage[];
  onOpenPage: (id: string) => void;
  onToggleTask: (line: number, checked: boolean) => void;
}) {
  const lines = content.split("\n");
  const headings = lines.flatMap((line) => {
    const match = line.match(/^(#{1,3})\s+(.+)$/);
    return match ? [{ level: match[1].length, title: match[2], id: match[2].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") }] : [];
  });
  const copyCode = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      window.prompt("Copy code", value);
    }
  };
  const validUrl = (value: string) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" || (url.protocol === "data:" && url.pathname.startsWith("image/"));
    } catch {
      return false;
    }
  };
  const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
  const output: React.ReactNode[] = [];

  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) code.push(lines[index++]);
      index += 1;
      output.push(<pre className="preview-code" key={`code-${index}`}><code data-language={language}>{code.join("\n")}</code><button type="button" onClick={() => void copyCode(code.join("\n"))}>Copy</button></pre>);
      continue;
    }

    if (line.trim() === "$$") {
      const equation: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== "$$") equation.push(lines[index++]);
      index += 1;
      output.push(<pre className="preview-equation" key={`math-${index}`}>{equation.join("\n")}</pre>);
      continue;
    }

    if (line.startsWith("<details>")) {
      const end = lines.indexOf("</details>", index + 1);
      const section = lines.slice(index + 1, end < 0 ? lines.length : end);
      const summaryIndex = section.findIndex((part) => part.startsWith("<summary>"));
      const title = summaryIndex >= 0 ? section[summaryIndex].replace(/<\/?summary>/g, "") : "Toggle";
      const body = section.filter((_, partIndex) => partIndex !== summaryIndex).join("\n").trim();
      output.push(<details className="preview-toggle" key={`toggle-${index}`}><summary>{title}</summary><p>{body}</p></details>);
      index = end < 0 ? lines.length : end + 1;
      continue;
    }

    if (line.trim() === ":::columns") {
      const end = lines.indexOf(":::/columns", index + 1);
      const contentLines = lines.slice(index + 1, end < 0 ? lines.length : end);
      const columns: string[][] = [];
      let current: string[] | null = null;
      for (const columnLine of contentLines) {
        if (columnLine.trim() === ":::column") {
          current = [];
          columns.push(current);
        } else if (columnLine.trim() === ":::" && current) {
          current = null;
        } else if (current) {
          current.push(columnLine);
        }
      }
      output.push(<div className="preview-columns" key={`columns-${index}`}>{columns.map((column, columnIndex) => <div key={columnIndex}>{column.map((item, itemIndex) => item.trim() ? <p key={itemIndex}>{item}</p> : null)}</div>)}</div>);
      index = end < 0 ? lines.length : end + 1;
      continue;
    }

    if (line.startsWith("|") && index + 1 < lines.length && /^\|?\s*:?-+/.test(lines[index + 1])) {
      const rows = [cells(line)];
      index += 2;
      while (index < lines.length && lines[index].startsWith("|")) rows.push(cells(lines[index++]));
      output.push(<div className="preview-table-wrap" key={`table-${index}`}><table className="preview-table"><thead><tr>{rows[0].map((cell, cellIndex) => <th key={cellIndex}>{cell}</th>)}</tr></thead><tbody>{rows.slice(1).map((row, rowIndex) => <tr key={rowIndex}>{rows[0].map((_, cellIndex) => <td key={cellIndex}>{row[cellIndex] ?? ""}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }

    if (/^#{1,3}\s/.test(line)) {
      const level = line.match(/^#+/)?.[0].length ?? 1;
      const title = line.replace(/^#{1,3}\s+/, "");
      const id = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
      const Heading = `h${level}` as "h1" | "h2" | "h3";
      output.push(<Heading id={id} key={`heading-${index}`}>{title}</Heading>);
      index += 1;
      continue;
    }

    if (line.trim() === "[[TOC]]") {
      output.push(<nav className="preview-toc" key={`toc-${index}`}><strong>Contents</strong>{headings.map((heading, itemIndex) => <a style={{ marginLeft: (heading.level - 1) * 12 }} key={itemIndex} href={`#${heading.id}`}>{heading.title}</a>)}</nav>);
      index += 1;
      continue;
    }

    if (/^- \[( |x|X)\]\s/.test(line)) {
      const checked = /^- \[(x|X)\]/.test(line);
      output.push(<label className="preview-task" key={`task-${index}`}><input type="checkbox" checked={checked} onChange={(event) => onToggleTask(index, event.target.checked)} />{line.replace(/^- \[(?: |x|X)\]\s/, "")}</label>);
      index += 1;
      continue;
    }

    if (/^[-*]\s/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s/.test(lines[index])) items.push(lines[index++].replace(/^[-*]\s/, ""));
      output.push(<ul key={`list-${index}`}>{items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>);
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^>\s?/, ""));
      const isCallout = quote[0].startsWith("💡");
      output.push(isCallout
        ? <aside className="preview-callout" key={`callout-${index}`}>{quote.join(" ")}</aside>
        : <blockquote key={`quote-${index}`}>{quote.join(" ")}</blockquote>);
      continue;
    }

    if (/^-{3,}$/.test(line.trim())) {
      output.push(<hr key={`hr-${index}`} />);
      index += 1;
      continue;
    }

    const imageMatch = line.match(/^!\[([^\]]*)\]\((.+)\)$/);
    if (imageMatch && validUrl(imageMatch[2])) {
      output.push(<img className="preview-image" key={`image-${index}`} src={imageMatch[2]} alt={imageMatch[1]} />);
      index += 1;
      continue;
    }

    const pageLinkMatch = line.match(/^\[\[(.+)\]\]$/);
    if (pageLinkMatch) {
      const linkedPage = pages.find((item) => item.title.toLowerCase() === pageLinkMatch[1].toLowerCase());
      output.push(linkedPage
        ? <button className="preview-page-link" key={`page-link-${index}`} onClick={() => onOpenPage(linkedPage.id)}><PageIcon kind={linkedPage.kind} icon={linkedPage.icon} />{linkedPage.title}</button>
        : <p key={`page-link-${index}`}>Unlinked page: {pageLinkMatch[1]}</p>);
      index += 1;
      continue;
    }

    const linkMatch = line.match(/^\[([^\]]+)\]\((.+)\)$/);
    if (linkMatch && validUrl(linkMatch[2])) {
      output.push(<a className={linkMatch[1] === "Bookmark" ? "preview-bookmark" : "preview-link"} href={linkMatch[2]} target="_blank" rel="noreferrer" key={`link-${index}`}><span>↗</span><strong>{linkMatch[1]}</strong><small>{linkMatch[2]}</small></a>);
      index += 1;
      continue;
    }

    output.push(<p key={`paragraph-${index}`}>{line}</p>);
    index += 1;
  }

  return <div className="markdown-preview">{output}</div>;
}

function MarkdownPreview(props: {
  content: string;
  pages: WorkspacePage[];
  onOpenPage: (id: string) => void;
  onToggleTask: (line: number, checked: boolean) => void;
}) {
  return renderMarkdownPreview(props);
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
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [activeSlashBlockIndex, setActiveSlashBlockIndex] = useState<number | null>(null);
  const [focusCodeBlockIndex, setFocusCodeBlockIndex] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [drawingOpen, setDrawingOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resizing, setResizing] = useState<"left" | "right" | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const drawingCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingActiveRef = useRef(false);
  const notifiedReminderIds = useRef(new Set<string>());
  const page = pages.find((item) => item.id === selectedId) ?? pages[0];
  const noteSegments = page?.kind === "note" ? splitNoteContent(page.content) : [];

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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pages));
    } catch {
      window.setTimeout(() => setErrorMsg("Could not save your pages. Remove large images or drawings to free local storage."), 0);
    }
  }, [pages]);

  useEffect(() => {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  }, [preferences]);

  useEffect(() => {
    void refreshState();
  }, []);

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      const due = pages.flatMap((item) => (item.reminders ?? []).filter((reminder) => Date.parse(reminder.at) <= now).map((reminder) => ({ page: item, reminder })));
      for (const { page: reminderPage, reminder } of due) {
        if (notifiedReminderIds.current.has(reminder.id)) continue;
        notifiedReminderIds.current.add(reminder.id);
        const message = reminder.text || reminderPage.title;
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(`UniMind · ${reminderPage.title}`, { body: message });
        } else {
          setStatusMsg(`Reminder: ${message}`);
        }
      }
      if (due.length) {
        const dueIds = new Set(due.map(({ reminder }) => reminder.id));
        setPages((current) => current.map((item) => ({
          ...item,
          reminders: (item.reminders ?? []).filter((reminder) => !dueIds.has(reminder.id)),
        })));
      }
    };
    const timer = window.setInterval(checkReminders, 10_000);
    return () => window.clearInterval(timer);
  }, [pages]);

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

  function toggleTask(lineNumber: number, checked: boolean) {
    if (!page) return;
    const lines = page.content.split("\n");
    const line = lines[lineNumber];
    if (!line) return;
    lines[lineNumber] = line.replace(/^- \[(?: |x|X)\]/, `- [${checked ? "x" : " "}]`);
    updatePage(page.id, { content: lines.join("\n") });
  }

  function createPage(kind: PageKind, title?: string, parentId?: string | null) {
    const parent = parentId !== undefined ? parentId : page.kind === "folder" || page.kind === "note" ? page.id : page.parentId;
    const next: WorkspacePage = {
      id: makeId(),
      parentId: parent,
      kind,
      title: title?.trim() || (kind === "folder" ? "Untitled folder" : kind === "chat" ? "New chat" : "Untitled page"),
      content: "",
      messages: [],
      history: [],
    };
    setPages((current) => [...current, next]);
    if (parent) setExpanded((current) => new Set(current).add(parent));
    setSelectedId(next.id);
    setOpenMenuId(null);
    setRenamingId(null);
    setSlashOpen(false);
  }

  function beginRename(item: WorkspacePage) {
    setOpenMenuId(null);
    setRenamingId(item.id);
    setRenameValue(item.title);
  }

  function commitRename() {
    const title = renameValue.trim();
    if (renamingId && title) updatePage(renamingId, { title });
    setRenamingId(null);
    setRenameValue("");
  }

  function deletePage(id: string) {
    const target = pages.find((item) => item.id === id);
    if (!target) return;
    const removedIds = new Set([id]);
    let foundChild = true;
    while (foundChild) {
      foundChild = false;
      for (const item of pages) {
        if (item.parentId && removedIds.has(item.parentId) && !removedIds.has(item.id)) {
          removedIds.add(item.id);
          foundChild = true;
        }
      }
    }

    const removedCount = removedIds.size;
    const confirmText = target.parentId === null
      ? `Delete "${target.title}" and all ${removedCount - 1} items inside it? A new empty workspace will be created if needed.`
      : `Delete "${target.title}"${removedCount > 1 ? ` and its ${removedCount - 1} nested items` : ""}?`;
    if (!window.confirm(confirmText)) return;

    const remaining = pages.filter((item) => !removedIds.has(item.id));
    const remainingRoots = remaining.filter((item) => item.parentId === null);
    if (remainingRoots.length === 0) {
      const newRoot: WorkspacePage = {
        id: makeId(),
        parentId: null,
        kind: "folder",
        title: "My workspace",
        content: "",
        messages: [],
        history: [],
      };
      remaining.push(newRoot);
      setSelectedId(newRoot.id);
    } else if (removedIds.has(selectedId)) {
      setSelectedId(remaining.some((item) => item.id === target.parentId) ? target.parentId! : remainingRoots[0].id);
    }

    setPages(remaining);
    setExpanded((current) => new Set([...current].filter((expandedId) => !removedIds.has(expandedId))));
    setOpenMenuId(null);
    setRenamingId(null);
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function applyCommand(command: string, inChat: boolean, blockIndex?: number) {
    setSlashOpen(false);
    setActiveSlashBlockIndex(null);
    const selectedCommand = COMMANDS.find((item) => item.command === command);
    if (!selectedCommand) return;
    if (command === "/help") {
      clearSlashTrigger(inChat, blockIndex);
      setHelpOpen(true);
      return;
    }
    if (command === "/draw") {
      if (inChat) insertCommandText("[Drawing canvas]", true);
      else {
        clearSlashTrigger(false, blockIndex);
        setDrawingOpen(true);
      }
      return;
    }
    if (command === "/code" && !inChat && page) {
      const codeBlock = "```python\n\n```";
      const activeBlock = blockIndex === undefined ? undefined : splitNoteContent(page.content)[blockIndex];
      setFocusCodeBlockIndex(blockIndex === undefined
        ? null
        : blockIndex + (activeBlock?.type === "text" && removeSlashCommand(activeBlock.content) ? 1 : 0));
      insertCommandText(codeBlock, false, blockIndex, true);
      return;
    }
    if (command === "/note" || command === "/page" || command === "/chat") {
      clearSlashTrigger(inChat, blockIndex);
      return createPage(command === "/chat" ? "chat" : "note");
    }
    if (command === "/link") {
      if (inChat) {
        insertCommandText("[[", true);
        return;
      }
      const query = window.prompt("Search for a page to link");
      if (!query) {
        clearSlashTrigger(false, blockIndex);
        return;
      }
      const matches = pages.filter((item) => item.kind === "note" && item.id !== page.id && item.title.toLowerCase().includes(query.toLowerCase()));
      const chosen = matches.length === 1 ? matches[0] : matches.find((item) => item.title.toLowerCase() === query.toLowerCase());
      if (chosen) insertCommandText(`[[${chosen.title}]]`, false, blockIndex);
      else {
        clearSlashTrigger(false, blockIndex);
        setErrorMsg(matches.length ? `More than one page matches “${query}”. Type a more specific title.` : `No page found for “${query}”.`);
      }
      return;
    }
    if (command === "/image" || command === "/file" || command === "/bookmark") {
      const label = command === "/image" ? "Image URL" : command === "/file" ? "File URL" : "Bookmark URL";
      const url = window.prompt(label, "https://");
      if (url) {
        const text = command === "/image"
          ? `![Image](${url})`
          : command === "/file"
            ? `[File](${url})`
            : `[Bookmark](${url})`;
        insertCommandText(text, inChat, blockIndex);
      } else if (!inChat) clearSlashTrigger(false, blockIndex);
      return;
    }
    if (command === "/summarize" || command === "/improve" || command === "/brainstorm" || command === "/translate") {
      if (inChat) {
        insertCommandText(`${command.slice(1)}: `, true);
      } else {
        void runAiCommand(command, blockIndex);
      }
      return;
    }
    if (command === "/reminder") {
      const when = window.prompt("Reminder date and time (for example 2026-12-10 14:30)");
      if (when) {
        if (inChat) insertCommandText(`⏰ Reminder: ${when}`, true);
        else {
          clearSlashTrigger(false, blockIndex);
          void addReminder(when);
        }
      } else if (!inChat) clearSlashTrigger(false, blockIndex);
      return;
    }
    const template = command === "/date"
      ? new Date().toLocaleDateString()
      : command === "/time"
        ? new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : selectedCommand.template;
    insertCommandText(template, inChat, blockIndex);
  }

  function insertCommandText(text: string, inChat: boolean, blockIndex?: number, codeBlock = false) {
    const append = (value: string) => {
      const clean = removeSlashCommand(value);
      const gap = clean && text ? "\n\n" : "";
      const suffix = codeBlock ? "\n\n" : "";
      return `${clean}${gap}${text}${suffix}`;
    };
    if (inChat) setPrompt(append(prompt));
    else if (page) {
      if (blockIndex !== undefined) {
        const segments = splitNoteContent(page.content);
        const segment = segments[blockIndex];
        if (!segment || segment.type !== "text") return;
        const replacement = append(segment.content);
        updatePage(page.id, { content: replaceContentRange(page.content, segment.start, segment.end, replacement) });
      } else {
        updatePage(page.id, { content: `${page.content}${page.content ? "\n\n" : ""}${text}` });
      }
    }
    window.setTimeout(() => {
      if (inChat) chatInputRef.current?.focus();
      else if (blockIndex !== undefined) {
        document.querySelector<HTMLTextAreaElement>(`.note-text-block[data-block-index="${blockIndex}"] textarea`)?.focus();
      }
    }, 0);
  }

  function clearSlashTrigger(inChat: boolean, blockIndex?: number) {
    if (inChat) setPrompt((current) => removeSlashCommand(current));
    else if (page) {
      if (blockIndex !== undefined) {
        const segment = splitNoteContent(page.content)[blockIndex];
        if (!segment || segment.type !== "text") return;
        updatePage(page.id, { content: replaceContentRange(page.content, segment.start, segment.end, removeSlashCommand(segment.content)) });
      } else {
        updatePage(page.id, { content: removeSlashCommand(page.content) });
      }
    }
  }

  async function runAiCommand(command: string, blockIndex?: number) {
    if (!page || page.kind !== "note") return;
    const content = blockIndex === undefined
      ? removeSlashCommand(page.content)
      : (() => {
          const segment = splitNoteContent(page.content)[blockIndex];
          return segment?.type === "text"
            ? replaceContentRange(page.content, segment.start, segment.end, removeSlashCommand(segment.content))
            : page.content;
        })();
    updatePage(page.id, { content });
    const language = command === "/translate" ? window.prompt("Translate to which language?", "English") : null;
    if (command === "/translate" && !language) return;
    const instructions: Record<string, string> = {
      "/summarize": "Summarize the following note clearly and concisely. Return only the summary.",
      "/improve": "Correct and improve the writing in the following note while preserving its meaning. Return only the revised text.",
      "/brainstorm": `Generate a concise list of useful ideas for a note titled "${page.title}".`,
      "/translate": `Translate the following note into ${language}. Return only the translation.`,
    };
    const paragraphs = content.split(/\n\s*\n/);
    const text = command === "/brainstorm" ? page.title : command === "/improve" ? paragraphs[paragraphs.length - 1]?.trim() ?? "" : content.trim();
    if (!text) {
      setErrorMsg("Add some text to this page first.");
      return;
    }
    setLoadingChat(true);
    setErrorMsg(null);
    try {
      const result = await sendChat(`${instructions[command]}\n\n${text}`, sourceMode, []);
      const answer = result.reply.trim();
      if (!answer) throw new Error("The AI returned an empty response.");
      if (command === "/improve") {
        const target = text;
        const targetIndex = content.lastIndexOf(target);
        updatePage(page.id, { content: targetIndex < 0 ? content : `${content.slice(0, targetIndex)}${answer}${content.slice(targetIndex + target.length)}` });
      } else {
        updatePage(page.id, { content: `${content.trimEnd()}${content.trim() ? "\n\n" : ""}${answer}` });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "The AI command failed.");
    } finally {
      setLoadingChat(false);
    }
  }

  async function addReminder(value: string) {
    if (!page) return;
    const at = new Date(value.replace(" ", "T"));
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
      setErrorMsg("Enter a future date and time for the reminder.");
      return;
    }
    const text = window.prompt("What should UniMind remind you about?", page.title) ?? page.title;
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        setErrorMsg("Notification permission could not be requested; the reminder will still appear in the app.");
      }
    }
    const reminder = { id: makeId(), text, at: at.toISOString() };
    updatePage(page.id, { reminders: [...(page.reminders ?? []), reminder] });
    setStatusMsg(`Reminder set for ${at.toLocaleString()}. UniMind must be open to deliver it.`);
    setErrorMsg(null);
  }

  function handleSlashInput(value: string, blockIndex?: number) {
    const line = value.split("\n").at(-1) ?? "";
    const opensMenu = /(?:^|\s)\/[\w-]*$/.test(line);
    setSlashOpen(opensMenu);
    setActiveSlashBlockIndex(opensMenu ? blockIndex ?? null : null);
    setSlashIndex(0);
  }

  function filterCommands(value: string) {
    const query = value.split("\n").at(-1)?.match(/(?:^|\s)(\/[\w-]*)$/)?.[1]?.toLowerCase() ?? "/";
    return COMMANDS.filter((item) => item.command.startsWith(query) || item.aliases.some((alias) => alias.startsWith(query)));
  }

  function selectSlashCommand(command: string, inChat: boolean, blockIndex?: number) {
    applyCommand(command, inChat, blockIndex);
  }

  function handleSlashKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>, inChat: boolean, value: string, blockIndex?: number) {
    const commands = filterCommands(value);
    if (!slashOpen || (!inChat && activeSlashBlockIndex !== blockIndex) || commands.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setSlashIndex((index) => (index + (event.key === "ArrowDown" ? 1 : commands.length - 1)) % commands.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      selectSlashCommand(commands[slashIndex]?.command ?? commands[0].command, inChat, blockIndex);
    } else if (event.key === "Escape") {
      setSlashOpen(false);
      setActiveSlashBlockIndex(null);
    }
  }

  function drawPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = drawingCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    context.beginPath();
    context.moveTo((event.clientX - rect.left) * (canvas.width / rect.width), (event.clientY - rect.top) * (canvas.height / rect.height));
    drawingActiveRef.current = true;
    canvas.setPointerCapture(event.pointerId);
  }

  function drawPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = drawingCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !drawingActiveRef.current) return;
    const rect = canvas.getBoundingClientRect();
    context.lineTo((event.clientX - rect.left) * (canvas.width / rect.width), (event.clientY - rect.top) * (canvas.height / rect.height));
    context.strokeStyle = preferences.theme === "light" ? "#22232a" : "#f0f0f2";
    context.lineWidth = 3;
    context.lineCap = "round";
    context.stroke();
  }

  function saveDrawing() {
    const canvas = drawingCanvasRef.current;
    if (!canvas || !page) return;
    insertCommandText(`![Drawing](${canvas.toDataURL("image/jpeg", 0.72)})`, false);
    setDrawingOpen(false);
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

  function handleCoverUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg("Choose an image file for the page cover.");
      return;
    }
    if (file.size > 900_000) {
      setErrorMsg("Cover images must be smaller than 900 KB so they fit in local storage.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string" && page) {
        updatePage(page.id, { cover: reader.result });
        setErrorMsg(null);
      }
    };
    reader.onerror = () => setErrorMsg("Could not read the selected image.");
    reader.readAsDataURL(file);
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
          <div className={`tree-row ${item.id === selectedId ? "selected" : ""} ${openMenuId === item.id ? "menu-open" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
            {item.kind === "folder" || children.length > 0 ? (
              <button className="tree-chevron" type="button" aria-label={isExpanded ? `Collapse ${item.title}` : `Expand ${item.title}`} onClick={() => toggleExpanded(item.id)}>
                {isExpanded ? "⌄" : "›"}
              </button>
            ) : <span className="tree-chevron-spacer" />}
            {renamingId === item.id ? (
              <form className="tree-rename-form" onSubmit={(event) => { event.preventDefault(); commitRename(); }}>
                <input
                  autoFocus
                  aria-label="Rename"
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setRenamingId(null);
                      setRenameValue("");
                    }
                  }}
                />
                <button type="submit" title="Save name" aria-label="Save name">✓</button>
              </form>
            ) : (
              <button className="tree-item" type="button" onClick={() => { setSelectedId(item.id); setOpenMenuId(null); }}>
                <PageIcon kind={item.kind} icon={item.icon} /><span className="tree-title">{item.title}</span>
              </button>
            )}
            <button
              className={`tree-menu-trigger ${openMenuId === item.id ? "open" : ""}`}
              type="button"
              aria-label={`Options for ${item.title}`}
              aria-haspopup="menu"
              aria-expanded={openMenuId === item.id}
              onClick={() => setOpenMenuId((current) => current === item.id ? null : item.id)}
            >
              ⋯
            </button>
            {openMenuId === item.id && (
              <div className="tree-context-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => createPage("note", undefined, item.id)}>Add page</button>
                <button type="button" role="menuitem" onClick={() => createPage("chat", undefined, item.id)}>Add chat</button>
                <button type="button" role="menuitem" onClick={() => createPage("folder", undefined, item.id)}>Add folder</button>
                <div className="tree-menu-divider" />
                <button type="button" role="menuitem" onClick={() => beginRename(item)}>Rename</button>
                <button className="tree-menu-delete" type="button" role="menuitem" onClick={() => deletePage(item.id)}>Delete</button>
              </div>
            )}
          </div>
          {isExpanded && children.length > 0 && renderTree(children, depth + 1)}
        </div>
      );
    });
  }

  return (
    <div className={`app-shell theme-${preferences.theme}`} data-theme={preferences.theme}>
      <header className="titlebar">
        <div className="titlebar-brand"><img className="brand-logo" src="./unimind-logo.png" alt="" /><strong>UniMind</strong></div>
        <span className="titlebar-context">{page?.title ?? "My workspace"}</span>
        <button className="icon-button settings-trigger" type="button" title="Settings" aria-label="Settings" onClick={() => setSettingsOpen((open) => !open)}>⚙</button>
      </header>

      <div className="workspace-grid" style={{ gridTemplateColumns: `${preferences.leftWidth}px 5px minmax(320px, 1fr) 5px ${preferences.rightWidth}px` }}>
        <aside className="sidebar left-sidebar">
          <div className="side-heading"><span>WORKSPACE</span><button className="icon-button" title="Add folder" onClick={() => createPage("folder")}>＋</button></div>
          <div className="quick-create">
            <button onClick={() => createPage("note")}><span>＋</span> New page</button>
            <button onClick={() => createPage("chat")}><span>◌</span> New chat</button>
          </div>
          <div className="tree-scroll">{renderTree(childrenByParent.get(null) ?? [])}</div>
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
              <div className="popover-heading">Settings</div>
              <label>Appearance theme
                <select value={preferences.theme} onChange={(event) => setPreferences((current) => ({ ...current, theme: event.target.value as Theme }))}>
                  <option value="light">Light</option><option value="navy">Navy</option><option value="black">Black</option>
                </select>
              </label>
              <label>Assistant name
                <input value={preferences.agentName} onChange={(event) => setPreferences((current) => ({ ...current, agentName: event.target.value }))} maxLength={32} />
              </label>
              <div className="settings-section-heading">API configuration</div>
              <Suspense fallback={<p className="api-settings-status">Loading API settings…</p>}>
                <ApiSettingsPanel />
              </Suspense>
            </section>
          )}
          {errorMsg && <div className="error-banner">⚠ {errorMsg}<button onClick={() => setErrorMsg(null)}>×</button></div>}

          {helpOpen ? (
            <section className="help-view">
              <div className="help-header">
                <div><div className="page-breadcrumb">UNIMIND GUIDE</div><h1>Slash commands</h1></div>
                <button className="subtle-button" onClick={() => setHelpOpen(false)}>Close</button>
              </div>
              <p>Type <kbd>/</kbd> in a page or chat, then search, use ↑/↓ to select, and Enter to insert.</p>
              <div className="help-command-list">
                {COMMANDS.map((item) => (
                  <div className="help-command" key={item.command}>
                    <kbd>{item.command}</kbd><span>{item.label}</span><small>{item.detail}{item.aliases.length ? ` · Aliases: ${item.aliases.join(", ")}` : ""}</small>
                  </div>
                ))}
              </div>
            </section>
          ) : page?.kind === "folder" ? (
            <div className="folder-view">
              <div className="page-breadcrumb">WORKSPACE / FOLDER</div>
              <h1 className="page-title">
                <PageIcon kind="folder" icon={page.icon} />
                <input className="page-title-input folder-title-input" aria-label="Folder name" value={page.title} onChange={(event) => updatePage(page.id, { title: event.target.value })} />
              </h1>
              <p className="folder-hint">Pages, notes, and chats in this folder.</p>
              <div className="folder-actions">
                <button onClick={() => createPage("note")}>＋ Add page</button>
                <button onClick={() => createPage("chat")}>◌ Add chat</button>
                <button onClick={() => createPage("folder")}>▰ Add folder</button>
              </div>
              <div className="folder-grid">
                {(childrenByParent.get(page.id) ?? []).map((child) => (
                  <button className="folder-card" key={child.id} onClick={() => setSelectedId(child.id)}>
                    <PageIcon kind={child.kind} icon={child.icon} /><span>{child.title}</span><small>{child.kind === "folder" ? "Folder" : child.kind === "chat" ? "Chat" : "Page"}</small>
                  </button>
                ))}
                {(childrenByParent.get(page.id) ?? []).length === 0 && <div className="folder-empty">This folder is empty. Add a page or chat to get started.</div>}
              </div>
            </div>
          ) : page?.kind === "note" ? (
            <div className="note-view">
              <div className="page-breadcrumb">MOJA PRZESTRZEŃ / NOTATKA</div>
              {page.cover && <div className="page-cover" style={{ backgroundImage: `url("${page.cover}")` }} />}
              <div className="page-identity">
                <button className="page-emoji" type="button" title="Change page icon" onClick={() => {
                  const icon = window.prompt("Choose a page icon (emoji)", page.icon || "📄");
                  if (icon !== null) updatePage(page.id, { icon: icon.trim() || undefined });
                }}>{page.icon || "📄"}</button>
                <input className="page-title-input" aria-label="Page title" value={page.title} onChange={(event) => updatePage(page.id, { title: event.target.value })} />
              </div>
              <div className="page-media-actions">
                <button type="button" onClick={() => coverInputRef.current?.click()}>{page.cover ? "Change cover" : "Add cover"}</button>
                {page.cover && <button type="button" onClick={() => updatePage(page.id, { cover: undefined })}>Remove cover</button>}
                <input ref={coverInputRef} type="file" accept="image/*" hidden onChange={handleCoverUpload} />
              </div>
              {(childrenByParent.get(page.id) ?? []).length > 0 && (
                <section className="nested-pages">
                  <h2>Pages inside {page.title}</h2>
                  <div className="folder-grid">
                    {(childrenByParent.get(page.id) ?? []).map((child) => (
                      <button className="folder-card" key={child.id} onClick={() => setSelectedId(child.id)}>
                        <PageIcon kind={child.kind} icon={child.icon} /><span>{child.title}</span><small>{child.kind === "chat" ? "Chat" : child.kind === "folder" ? "Folder" : "Page"}</small>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <div className="note-toolbar">
                <span>Strona</span><span className="toolbar-spacer" />
                <button className="preview-toggle-button" type="button" onClick={() => setPreviewOpen((open) => !open)}>{previewOpen ? "Hide preview" : "Preview"}</button>
              </div>
              <div className="editor-wrap">
                <div className="note-block-editor">
                  {noteSegments.map((segment, blockIndex) => segment.type === "code" ? (
                    <section className="note-code-block" data-block-index={blockIndex} key={`code-${blockIndex}`}>
                      <div className="note-code-toolbar">
                        <span>CODE</span>
                        <label>
                          Language
                          <select
                            value={segment.language}
                            onChange={(event) => {
                              if (segment.languageStart === undefined || segment.languageEnd === undefined) return;
                              updatePage(page.id, {
                                content: replaceContentRange(page.content, segment.languageStart, segment.languageEnd, event.target.value),
                              });
                            }}
                          >
                            {!CODE_LANGUAGES.some((language) => language.value === segment.language) && <option value={segment.language}>{segment.language}</option>}
                            {CODE_LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <Suspense fallback={<div className="code-editor-loading">Loading code editor…</div>}>
                        <CodeBlockEditor
                          value={segment.content}
                          language={segment.language ?? "plaintext"}
                          lightTheme={preferences.theme === "light"}
                          autoFocus={focusCodeBlockIndex === blockIndex}
                          onEditorReady={() => {
                            if (focusCodeBlockIndex === blockIndex) setFocusCodeBlockIndex(null);
                          }}
                          onChange={(value) => {
                            if (segment.codeStart === undefined || segment.codeEnd === undefined) return;
                            updatePage(page.id, {
                              content: replaceContentRange(page.content, segment.codeStart, segment.codeEnd, value),
                            });
                          }}
                        />
                      </Suspense>
                    </section>
                  ) : (
                    <div className="note-text-block" data-block-index={blockIndex} key={`text-${blockIndex}`}>
                      <textarea
                        className="note-textarea"
                        value={segment.content}
                        rows={Math.max(2, segment.content.split("\n").length)}
                        placeholder={blockIndex === 0 ? "Start writing...\n\nType / to browse commands." : ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          updatePage(page.id, {
                            content: replaceContentRange(page.content, segment.start, segment.end, value),
                          });
                          handleSlashInput(value, blockIndex);
                        }}
                        onKeyDown={(event) => handleSlashKeyDown(event, false, segment.content, blockIndex)}
                        spellCheck
                      />
                      {slashOpen && activeSlashBlockIndex === blockIndex && filterCommands(segment.content).length > 0 && (
                        <div className="slash-menu">
                          {filterCommands(segment.content).map((item, index) => (
                            <button
                              className={index === slashIndex ? "active" : ""}
                              key={item.command}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => selectSlashCommand(item.command, false, blockIndex)}
                            >
                              <kbd>{item.command}</kbd><span>{item.label}<small>{item.detail}</small></span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <button className="help-shortcut" type="button" title="Command guide" onClick={() => setHelpOpen(true)}>?</button>
              </div>
              {previewOpen && <MarkdownPreview content={page.content} pages={pages} onOpenPage={setSelectedId} onToggleTask={toggleTask} />}
              <div className="editor-footer">Saved locally · Type <kbd>/</kbd> for commands · Type <kbd>/help</kbd> for the guide</div>
            </div>
          ) : (
            <section className="chat-view">
              <header className="chat-topbar">
                <div>
                  <div className="page-breadcrumb">WORKSPACE / CHAT</div>
                  <input className="chat-title-input" aria-label="Chat name" value={page?.title ?? "New chat"} onChange={(event) => page && updatePage(page.id, { title: event.target.value })} />
                </div>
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
                  {slashOpen && filterCommands(prompt).length > 0 && <div className="slash-menu composer-slash-menu">{filterCommands(prompt).map((item, index) => <button className={index === slashIndex ? "active" : ""} key={item.command} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => selectSlashCommand(item.command, true)}><kbd>{item.command}</kbd><span>{item.label}<small>{item.detail}</small></span></button>)}</div>}
                  <textarea ref={chatInputRef} value={prompt} onChange={(event) => { setPrompt(event.target.value); handleSlashInput(event.target.value); }} onKeyDown={(event) => { handleSlashKeyDown(event, true, prompt); if (event.key === "Enter" && !event.shiftKey && !slashOpen) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Write a message or type /…" rows={2} disabled={loadingChat} />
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
      {drawingOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDrawingOpen(false);
        }}>
          <section className="drawing-dialog" role="dialog" aria-modal="true" aria-labelledby="drawing-title">
            <header><h2 id="drawing-title">Drawing canvas</h2><button className="subtle-button" onClick={() => setDrawingOpen(false)}>Cancel</button></header>
            <canvas
              ref={drawingCanvasRef}
              className="drawing-canvas"
              width={900}
              height={500}
              onPointerDown={drawPointerDown}
              onPointerMove={drawPointerMove}
              onPointerUp={() => { drawingActiveRef.current = false; }}
              onPointerCancel={() => { drawingActiveRef.current = false; }}
            />
            <footer>
              <button className="subtle-button" onClick={() => {
                const canvas = drawingCanvasRef.current;
                const context = canvas?.getContext("2d");
                if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
              }}>Clear</button>
              <button className="primary-sm-btn" onClick={saveDrawing}>Add drawing to page</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
