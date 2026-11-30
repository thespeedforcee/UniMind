from __future__ import annotations

import json
from pathlib import Path
from typing import Callable
from docx import Document
from fpdf import FPDF


def resolve_safe_path(workspace_dir: Path, relative_path: str) -> Path:
    root = workspace_dir.resolve()
    root.mkdir(parents=True, exist_ok=True)

    cleaned = relative_path.lstrip("/\\")
    candidate = (root / cleaned).resolve()

    if not candidate.is_relative_to(root):
        raise ValueError(
            f"Niedozwolona ścieżka '{relative_path}': wyjście poza folder roboczy."
        )
    return candidate


def create_file(
    workspace_dir: Path, path: str, content: str, overwrite: bool = False
) -> str:
    target = resolve_safe_path(workspace_dir, path)
    if target.exists() and not overwrite:
        return (
            f"Plik '{path}' już istnieje. Przeczytaj go przez read_file, "
            "a jeśli naprawdę trzeba go nadpisać, wywołaj create_file z overwrite=true."
        )
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return f"Zapisano plik: {target.relative_to(workspace_dir.resolve())}"


def list_files(workspace_dir: Path, path: str = ".") -> str:
    target = resolve_safe_path(workspace_dir, path)
    if not target.is_dir():
        return f"To nie jest folder: {path}"
    root = workspace_dir.resolve()
    items = sorted(
        str(p.relative_to(root)) + ("/" if p.is_dir() else "")
        for p in target.iterdir()
    )
    return "\n".join(items) or "(pusty folder)"


def read_file(workspace_dir: Path, path: str, max_chars: int = 20000) -> str:
    target = resolve_safe_path(workspace_dir, path)
    if not target.is_file():
        return f"Brak pliku: {path}"
    text = target.read_text(encoding="utf-8", errors="replace")
    if len(text) > max_chars:
        text = text[:max_chars] + "\n...[obcięto]"
    return text


def _find_utf8_font() -> Path | None:
    candidates = [
        Path("C:/Windows/Fonts/DejaVuSans.ttf"),
        Path("C:/Windows/Fonts/arial.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/System/Library/Fonts/Supplemental/Arial.ttf"),
    ]
    for font_path in candidates:
        if font_path.exists():
            return font_path
    return None


def create_pdf(
    workspace_dir: Path,
    path: str,
    title: str,
    content: str,
    overwrite: bool = False,
) -> str:
    if not path.lower().endswith(".pdf"):
        path = f"{path}.pdf"

    target = resolve_safe_path(workspace_dir, path)
    if target.exists() and not overwrite:
        return (
            f"Plik '{path}' już istnieje. Jeśli trzeba go nadpisać, "
            "wywołaj create_pdf z overwrite=true."
        )

    target.parent.mkdir(parents=True, exist_ok=True)
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    font_path = _find_utf8_font()
    if font_path:
        pdf.add_font("CustomUTF8", "", str(font_path))
        pdf.add_font("CustomUTF8", "B", str(font_path))
        font_family = "CustomUTF8"
    else:
        font_family = "Helvetica"

    pdf.set_font(font_family, "B", 16)
    pdf.multi_cell(0, 10, title.strip() or "Dokument")
    pdf.ln(4)

    pdf.set_font(font_family, "", 11)
    pdf.multi_cell(0, 6, content)

    pdf.output(str(target))
    return f"Utworzono plik PDF: {target.relative_to(workspace_dir.resolve())}"


def create_docx(
    workspace_dir: Path,
    path: str,
    title: str,
    content: str,
    overwrite: bool = False,
) -> str:
    """Generuje plik DOCX z tytułem i treścią wewnątrz folderu roboczego."""
    if not path.lower().endswith(".docx"):
        path = f"{path}.docx"

    target = resolve_safe_path(workspace_dir, path)
    if target.exists() and not overwrite:
        return (
            f"Plik '{path}' już istnieje. Jeśli trzeba go nadpisać, "
            "wywołaj create_docx z overwrite=true."
        )

    target.parent.mkdir(parents=True, exist_ok=True)
    doc = Document()
    doc.add_heading(title.strip() or "Dokument", level=1)

    for raw_line in content.splitlines():
        line = raw_line.rstrip()
        if not line.strip():
            continue
        if line.startswith("### "):
            doc.add_heading(line[4:].strip(), level=3)
        elif line.startswith("## "):
            doc.add_heading(line[3:].strip(), level=2)
        elif line.startswith("# "):
            doc.add_heading(line[2:].strip(), level=1)
        elif line.lstrip().startswith(("- ", "* ")):
            doc.add_paragraph(line.lstrip()[2:].strip(), style="List Bullet")
        else:
            doc.add_paragraph(line)

    doc.save(str(target))
    return f"Utworzono plik DOCX: {target.relative_to(workspace_dir.resolve())}"


TOOL_FUNCTIONS: dict[str, Callable[..., str]] = {
    "create_file": create_file,
    "list_files": list_files,
    "read_file": read_file,
    "create_pdf": create_pdf,
    "create_docx": create_docx,
}

TOOLS = [
    {
        "type": "function",
        "name": "create_file",
        "description": "Tworzy plik tekstowy lub kod źródłowy wewnątrz folderu roboczego.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Względna ścieżka pliku."},
                "content": {"type": "string", "description": "Pełna zawartość pliku."},
                "overwrite": {
                    "type": "boolean",
                    "description": "Czy nadpisać istniejący plik.",
                },
            },
            "required": ["path", "content"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "list_files",
        "description": "Wypisuje pliki i foldery w folderze roboczym.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Względna ścieżka folderu."},
            },
            "required": [],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "read_file",
        "description": "Czyta zawartość pliku tekstowego z folderu roboczego.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Względna ścieżka pliku."},
            },
            "required": ["path"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "create_pdf",
        "description": "Generuje plik PDF z tytułem i treścią wewnątrz folderu roboczego.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Względna ścieżka pliku PDF."},
                "title": {"type": "string", "description": "Tytuł dokumentu."},
                "content": {"type": "string", "description": "Treść dokumentu."},
                "overwrite": {
                    "type": "boolean",
                    "description": "Czy nadpisać istniejący PDF.",
                },
            },
            "required": ["path", "title", "content"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "create_docx",
        "description": "Generuje plik Word (DOCX) z tytułem i treścią wewnątrz folderu roboczego.",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Względna ścieżka pliku DOCX."},
                "title": {"type": "string", "description": "Tytuł dokumentu."},
                "content": {"type": "string", "description": "Treść dokumentu (obsługuje nagłówki # i listy - )."},
                "overwrite": {
                    "type": "boolean",
                    "description": "Czy nadpisać istniejący DOCX.",
                },
            },
            "required": ["path", "title", "content"],
            "additionalProperties": False,
        },
    },
]


def execute_tool(workspace_dir: Path, name: str, raw_arguments: str) -> str:
    func = TOOL_FUNCTIONS.get(name)
    if func is None:
        return f"Nieznane narzędzie: {name}"
    try:
        args = json.loads(raw_arguments or "{}")
        if not isinstance(args, dict):
            return f"Niepoprawne argumenty narzędzia {name}."
        return func(workspace_dir, **args)
    except Exception as exc:
        return f"Błąd narzędzia {name}: {exc}"