from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.agent_service import (
    ChatMode,
    SourceMode,
    build_client_and_model,
    generate_study_materials,
    run_agent_message,
)
from backend.rag_store import LocalRagStore
from backend.workspace_files import resolve_safe_path

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_WORKSPACE_DIR = Path(
    os.environ.get("WORKSPACE_DIR", BASE_DIR / "sandbox_project")
).resolve()
MATERIALS_DIR = Path(os.environ.get("MATERIALS_DIR", BASE_DIR / "materials")).resolve()
RAG_INDEX_DIR = Path(os.environ.get("RAG_INDEX_DIR", BASE_DIR / "rag_index")).resolve()
NOTES_DIR = Path(os.environ.get("NOTES_DIR", BASE_DIR / "notes")).resolve()

MATERIALS_DIR.mkdir(parents=True, exist_ok=True)
DEFAULT_WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
NOTES_DIR.mkdir(parents=True, exist_ok=True)

app_state: dict[str, Path] = {"workspace_dir": DEFAULT_WORKSPACE_DIR}

rag_store = LocalRagStore(
    index_dir=RAG_INDEX_DIR,
    ollama_base_url=os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434"),
    embed_model=os.environ.get("OLLAMA_EMBED_MODEL", "nomic-embed-text"),
)

app = FastAPI(title="Unimind API", version="0.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    source_mode: SourceMode = "files_plus_web"
    chat_mode: ChatMode = "assistant"
    history: list[dict] = Field(default_factory=list)


class WorkspaceSelectRequest(BaseModel):
    path: str = Field(..., min_length=1)
    create_if_missing: bool = False


class NoteSaveRequest(BaseModel):
    id: str = Field(..., min_length=1)
    title: str = "Bez tytułu"
    blocks: list[dict[str, Any]] = Field(default_factory=list)


class WorkspaceItemSaveRequest(BaseModel):
    id: str = Field(..., min_length=1)
    kind: Literal["folder", "note", "chat"] = "note"
    parent_id: str | None = None
    title: str = "Bez tytułu"
    blocks: list[dict[str, Any]] = Field(default_factory=list)
    messages: list[dict[str, Any]] = Field(default_factory=list)
    history: list[dict[str, Any]] = Field(default_factory=list)


class StudyGenerateRequest(BaseModel):
    kind: Literal["flashcards", "quiz"]
    topic: str = ""
    count: int = Field(default=5, ge=1, le=15)


def _current_workspace() -> Path:
    return app_state["workspace_dir"]


def _safe_note_path(note_id: str) -> Path:
    clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", note_id)
    if not clean_id:
        raise HTTPException(status_code=400, detail="Nieprawidłowe ID notatki.")
    return NOTES_DIR / f"{clean_id}.json"


@app.get("/health")
def health() -> dict:
    _, model = build_client_and_model()
    return {
        "status": "ok",
        "model": model,
        "indexed_sources": rag_store.list_indexed_sources(),
        "total_chunks": len(rag_store.records),
        "workspace": str(_current_workspace()),
    }


@app.post("/rag/upload")
async def upload_material(file: UploadFile = File(...)) -> dict:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Brak nazwy pliku.")

    safe_name = Path(file.filename).name
    allowed = {".pdf", ".txt", ".md", ".docx", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
    if Path(safe_name).suffix.lower() not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Nieobsługiwany typ pliku. Dozwolone: {', '.join(sorted(allowed))}",
        )

    dest = MATERIALS_DIR / safe_name
    content = await file.read()
    dest.write_bytes(content)

    try:
        chunks_added = rag_store.index_file(dest)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Błąd indeksowania: {exc}")

    return {
        "filename": safe_name,
        "chunks_indexed": chunks_added,
        "indexed_sources": rag_store.list_indexed_sources(),
    }


@app.post("/chat")
def chat(req: ChatRequest) -> dict:
    try:
        return run_agent_message(
            prompt=req.prompt,
            workspace_dir=_current_workspace(),
            rag_store=rag_store,
            history=req.history,
            source_mode=req.source_mode,
            chat_mode=req.chat_mode,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/workspace/files")
def get_workspace_files() -> dict:
    root = _current_workspace().resolve()
    root.mkdir(parents=True, exist_ok=True)
    files = [
        str(p.relative_to(root))
        for p in sorted(root.rglob("*"))
        if p.is_file()
    ]
    return {"workspace": str(root), "files": files}


@app.post("/workspace/select")
def select_workspace(req: WorkspaceSelectRequest) -> dict:
    target = Path(req.path).expanduser()
    if not target.is_absolute():
        target = (BASE_DIR / target).resolve()
    else:
        target = target.resolve()

    if not target.exists():
        if req.create_if_missing:
            target.mkdir(parents=True, exist_ok=True)
        else:
            raise HTTPException(status_code=404, detail=f"Folder nie istnieje: {target}")

    if not target.is_dir():
        raise HTTPException(status_code=400, detail=f"Ścieżka nie jest folderem: {target}")

    app_state["workspace_dir"] = target
    files = [
        str(p.relative_to(target))
        for p in sorted(target.rglob("*"))
        if p.is_file()
    ]
    return {"workspace": str(target), "files": files}


@app.post("/workspace/pick")
def pick_workspace_dialog() -> dict:
    """Otwiera natywne okno wyboru folderu (działa przy uruchomieniu lokalnym)."""
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        selected = filedialog.askdirectory(
            title="Wybierz folder projektu dla Unimind",
            initialdir=str(_current_workspace()),
        )
        root.destroy()
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Nie udało się otworzyć okna wyboru folderu: {exc}",
        )

    if not selected:
        return {"cancelled": True, "workspace": str(_current_workspace())}

    target = Path(selected).resolve()
    app_state["workspace_dir"] = target
    files = [
        str(p.relative_to(target))
        for p in sorted(target.rglob("*"))
        if p.is_file()
    ]
    return {"cancelled": False, "workspace": str(target), "files": files}


@app.get("/workspace/download")
def download_workspace_file(path: str = Query(..., min_length=1)) -> FileResponse:
    try:
        target = resolve_safe_path(_current_workspace(), path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not target.is_file():
        raise HTTPException(status_code=404, detail="Plik nie istnieje.")

    return FileResponse(path=str(target), filename=target.name)


# ----------------------------------------------------------------------
# Notatki (bloki tekstu, bloki kodu, sticky notes)
# ----------------------------------------------------------------------


@app.get("/notes")
def list_notes() -> dict:
    items = []
    for path in sorted(NOTES_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            items.append(
                {
                    "id": data.get("id", path.stem),
                    "title": data.get("title", "Bez tytułu"),
                    "updated_at": data.get("updated_at", ""),
                }
            )
        except Exception:
            continue
    return {"notes": items}


@app.get("/notes/{note_id}")
def get_note(note_id: str) -> dict:
    path = _safe_note_path(note_id)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Notatka nie istnieje.")
    return json.loads(path.read_text(encoding="utf-8"))


@app.post("/notes")
def save_note(req: NoteSaveRequest) -> dict:
    path = _safe_note_path(req.id)
    payload = {
        "id": re.sub(r"[^a-zA-Z0-9_-]", "", req.id),
        "title": req.title.strip() or "Bez tytułu",
        "blocks": req.blocks,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


@app.delete("/notes/{note_id}")
def delete_note(note_id: str) -> dict:
    path = _safe_note_path(note_id)
    if path.is_file():
        path.unlink()
    return {"deleted": True, "id": note_id}


# ----------------------------------------------------------------------
# Nauka: fiszki i quizy
# ----------------------------------------------------------------------


@app.post("/study/generate")
def study_generate(req: StudyGenerateRequest) -> dict:
    try:
        return generate_study_materials(
            kind=req.kind,
            rag_store=rag_store,
            topic=req.topic,
            count=req.count,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Błąd generowania materiałów: {exc}")


# ----------------------------------------------------------------------
# Drzewo stron, folderów, notatek i czatów (styl Notion / VS Code)
# ----------------------------------------------------------------------


def _load_all_items() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for path in sorted(NOTES_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            items.append(
                {
                    "id": data.get("id", path.stem),
                    "kind": data.get("kind", "note"),
                    "parent_id": data.get("parent_id", None),
                    "title": data.get("title", "Bez tytułu"),
                    "updated_at": data.get("updated_at", ""),
                }
            )
        except Exception:
            continue
    return items


@app.get("/items")
def list_items() -> dict:
    return {"items": _load_all_items()}


@app.get("/items/{item_id}")
def get_item(item_id: str) -> dict:
    path = _safe_note_path(item_id)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Element nie istnieje.")
    data = json.loads(path.read_text(encoding="utf-8"))
    data.setdefault("kind", "note")
    data.setdefault("parent_id", None)
    data.setdefault("blocks", [])
    data.setdefault("messages", [])
    data.setdefault("history", [])
    return data


@app.post("/items")
def save_item(req: WorkspaceItemSaveRequest) -> dict:
    clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", req.id)
    path = _safe_note_path(clean_id)
    payload = {
        "id": clean_id,
        "kind": req.kind,
        "parent_id": req.parent_id,
        "title": req.title.strip() or "Bez tytułu",
        "blocks": req.blocks,
        "messages": req.messages,
        "history": req.history,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


@app.delete("/items/{item_id}")
def delete_item(item_id: str) -> dict:
    clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", item_id)
    all_items = _load_all_items()
    to_delete = {clean_id}
    changed = True
    while changed:
        changed = False
        for it in all_items:
            if it.get("parent_id") in to_delete and it["id"] not in to_delete:
                to_delete.add(it["id"])
                changed = True

    for target_id in to_delete:
        p = _safe_note_path(target_id)
        if p.is_file():
            p.unlink()

    return {"deleted": sorted(to_delete)}


# ----------------------------------------------------------------------
# Serwowanie zbudowanego frontendu (dla aplikacji desktopowej pywebview)
# ----------------------------------------------------------------------

FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
if (FRONTEND_DIST / "assets").is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=str(FRONTEND_DIST / "assets")),
        name="assets",
    )


@app.get("/")
def serve_spa() -> FileResponse:
    index_file = FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        raise HTTPException(
            status_code=404,
            detail="Frontend nie został jeszcze zbudowany (uruchom 'npm run build' w frontend/).",
        )
    return FileResponse(str(index_file))
