export type SourceMode = "files_only" | "files_plus_web" | "web_only";
export type ChatMode = "assistant" | "ai_asks_me";

export interface Citation {
  type: "file" | "web";
  source?: string;
  score?: number;
  title?: string;
  url?: string;
}

export interface ChatResponse {
  reply: string;
  citations: Citation[];
  tools_used: string[];
  history: Record<string, unknown>[];
}

export interface HealthResponse {
  status: string;
  model: string;
  indexed_sources: string[];
  total_chunks: number;
  workspace: string;
}

export interface ApiSettings {
  provider: "ollama" | "openai" | "openrouter";
  ollama_model: string;
  ollama_base_url: string;
  ollama_embed_model: string;
  ollama_vision_model: string;
  openai_model: string;
  openai_vision_model: string;
  openai_api_key_configured: boolean;
  openrouter_model: string;
  openrouter_base_url: string;
  openrouter_vision_model: string;
  openrouter_api_key_configured: boolean;
}

export interface ApiSettingsUpdate {
  provider: ApiSettings["provider"];
  ollama_model: string;
  ollama_base_url: string;
  ollama_embed_model: string;
  ollama_vision_model: string;
  openai_api_key: string;
  openai_model: string;
  openai_vision_model: string;
  openrouter_api_key: string;
  openrouter_model: string;
  openrouter_base_url: string;
  openrouter_vision_model: string;
  clear_openai_api_key: boolean;
  clear_openrouter_api_key: boolean;
}

export interface StickyNote {
  id: string;
  line?: number;
  text: string;
  color: "yellow" | "blue" | "pink" | "green";
}

export type BlockType = "heading" | "paragraph" | "bullet" | "code" | "link";

export interface NoteBlock {
  id: string;
  type: BlockType;
  content: string;
  language?: string;
  targetId?: string;
  targetKind?: ItemKind;
  stickyNotes?: StickyNote[];
}

export type ItemKind = "folder" | "note" | "chat";

export interface WorkspaceItemSummary {
  id: string;
  kind: ItemKind;
  parent_id: string | null;
  title: string;
  updated_at: string;
}

export interface WorkspaceItemDocument {
  id: string;
  kind: ItemKind;
  parent_id: string | null;
  title: string;
  blocks: NoteBlock[];
  messages: Record<string, unknown>[];
  history: Record<string, unknown>[];
  updated_at?: string;
}

export interface NoteSummary {
  id: string;
  title: string;
  updated_at: string;
}

export interface NoteDocument {
  id: string;
  title: string;
  blocks: NoteBlock[];
  updated_at?: string;
}

export interface FlashcardItem {
  front: string;
  back: string;
  source?: string;
}

export interface QuizItem {
  question: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  source?: string;
}

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (window.location.protocol === "file:" || window.location.port == "5173"
    ? "http://127.0.0.1:8000"
    : window.location.origin);

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error("Nie udało się połączyć z backendem.");
  return res.json();
}

export async function fetchApiSettings(): Promise<ApiSettings> {
  const res = await fetch(`${API_BASE}/settings/api`);
  if (!res.ok) throw new Error("Could not load API settings.");
  return res.json();
}

export async function saveApiSettings(settings: ApiSettingsUpdate): Promise<ApiSettings> {
  const res = await fetch(`${API_BASE}/settings/api`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.detail || "Could not save API settings.");
  }
  return res.json();
}

export async function uploadMaterial(file: File): Promise<{
  filename: string;
  chunks_indexed: number;
  indexed_sources: string[];
}> {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${API_BASE}/rag/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Błąd wgrywania pliku.");
  }
  return res.json();
}

export async function sendChat(
  prompt: string,
  sourceMode: SourceMode,
  history: Record<string, unknown>[],
  chatMode: ChatMode = "assistant"
): Promise<ChatResponse> {
  const res = await fetch(`${API_BASE}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      source_mode: sourceMode,
      chat_mode: chatMode,
      history,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Błąd zapytania do czatu.");
  }
  return res.json();
}

export async function fetchWorkspaceFiles(): Promise<{
  workspace: string;
  files: string[];
}> {
  const res = await fetch(`${API_BASE}/workspace/files`);
  if (!res.ok) throw new Error("Nie udało się pobrać plików roboczych.");
  const data = await res.json();
  return { workspace: data.workspace || "", files: data.files || [] };
}

export async function selectWorkspace(
  path: string,
  createIfMissing = false
): Promise<{ workspace: string; files: string[] }> {
  const res = await fetch(`${API_BASE}/workspace/select`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, create_if_missing: createIfMissing }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Nie udało się zmienić folderu projektu.");
  }
  return res.json();
}

export async function pickWorkspaceFolder(): Promise<{
  cancelled: boolean;
  workspace: string;
  files?: string[];
}> {
  const res = await fetch(`${API_BASE}/workspace/pick`, { method: "POST" });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Nie udało się otworzyć okna wyboru folderu.");
  }
  return res.json();
}

export function getWorkspaceDownloadUrl(path: string): string {
  return `${API_BASE}/workspace/download?path=${encodeURIComponent(path)}`;
}

export async function fetchNotes(): Promise<NoteSummary[]> {
  const res = await fetch(`${API_BASE}/notes`);
  if (!res.ok) throw new Error("Nie udało się pobrać listy notatek.");
  const data = await res.json();
  return data.notes || [];
}

export async function fetchNote(noteId: string): Promise<NoteDocument> {
  const res = await fetch(`${API_BASE}/notes/${encodeURIComponent(noteId)}`);
  if (!res.ok) throw new Error("Nie udało się wczytać notatki.");
  return res.json();
}

export async function saveNote(doc: NoteDocument): Promise<NoteDocument> {
  const res = await fetch(`${API_BASE}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  });
  if (!res.ok) throw new Error("Nie udało się zapisać notatki.");
  return res.json();
}

export async function deleteNote(noteId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/notes/${encodeURIComponent(noteId)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Nie udało się usunąć notatki.");
}

export async function fetchItems(): Promise<WorkspaceItemSummary[]> {
  const res = await fetch(`${API_BASE}/items`);
  if (!res.ok) throw new Error("Nie udało się pobrać struktury stron.");
  const data = await res.json();
  return data.items || [];
}

export async function fetchItem(itemId: string): Promise<WorkspaceItemDocument> {
  const res = await fetch(`${API_BASE}/items/${encodeURIComponent(itemId)}`);
  if (!res.ok) throw new Error("Nie udało się wczytać elementu.");
  return res.json();
}

export async function saveItem(
  doc: WorkspaceItemDocument
): Promise<WorkspaceItemDocument> {
  const res = await fetch(`${API_BASE}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  });
  if (!res.ok) throw new Error("Nie udało się zapisać elementu.");
  return res.json();
}

export async function deleteItem(itemId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/items/${encodeURIComponent(itemId)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Nie udało się usunąć elementu.");
}

export async function generateStudy(
  kind: "flashcards" | "quiz",
  topic: string,
  count: number
): Promise<{ kind: "flashcards" | "quiz"; items: FlashcardItem[] | QuizItem[] }> {
  const res = await fetch(`${API_BASE}/study/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, topic, count }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Nie udało się wygenerować materiałów do nauki.");
  }
  return res.json();
}
