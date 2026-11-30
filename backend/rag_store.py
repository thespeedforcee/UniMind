from __future__ import annotations

import base64
import html as html_lib
import json
import logging
import math
import mimetypes
import os
import re
import threading
from dataclasses import dataclass, asdict
from pathlib import Path
from urllib.parse import parse_qs, quote_plus, urlparse

import httpx
from docx import Document
from PIL import Image
from pypdf import PdfReader

logger = logging.getLogger(__name__)

EMBED_BATCH_SIZE = 32
DEFAULT_MIN_SCORE = 0.5  # dostrój na własnych materiałach (env: RAG_MIN_SCORE)


@dataclass
class ChunkRecord:
    chunk_id: str
    source_name: str
    location: str
    text: str
    embedding: list[float]


def _normalize(vec: list[float]) -> list[float]:
    """Normalizuje wektor do długości 1, wtedy cosinus = zwykły iloczyn skalarny."""
    norm = math.sqrt(sum(x * x for x in vec))
    if norm == 0.0:
        return vec
    return [x / norm for x in vec]


class LocalRagStore:
    def __init__(
        self,
        index_dir: Path,
        ollama_base_url: str = "http://localhost:11434",
        embed_model: str = "nomic-embed-text",
        min_score: float | None = None,
    ) -> None:
        self.index_dir = index_dir.resolve()
        self.index_dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.index_dir / "chunks_index.json"

        self.ollama_base_url = ollama_base_url.rstrip("/")
        # Jeśli ktoś podał http://localhost:11434/v1, sprowadzamy do bazowego hosta Ollamy
        if self.ollama_base_url.endswith("/v1"):
            self.ollama_base_url = self.ollama_base_url[:-3]

        self.embed_model = embed_model
        if min_score is None:
            min_score = float(os.environ.get("RAG_MIN_SCORE", DEFAULT_MIN_SCORE))
        self.min_score = min_score

        # nomic-embed-text działa lepiej z prefiksami zadania
        is_nomic = "nomic" in embed_model.lower()
        self.doc_prefix = "search_document: " if is_nomic else ""
        self.query_prefix = "search_query: " if is_nomic else ""

        self._lock = threading.Lock()
        self.records: list[ChunkRecord] = self._load()

    # ------------------------------------------------------------------
    # Zapis / odczyt indeksu
    # ------------------------------------------------------------------

    def _load(self) -> list[ChunkRecord]:
        if not self.index_path.exists():
            return []
        raw = json.loads(self.index_path.read_text(encoding="utf-8"))
        records = [ChunkRecord(**item) for item in raw]
        for r in records:
            r.embedding = _normalize(r.embedding)
        return records

    def _save(self) -> None:
        payload = [asdict(r) for r in self.records]
        tmp = self.index_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.index_path)  # zapis atomowy: brak uszkodzonego indeksu przy awarii

    # ------------------------------------------------------------------
    # Embeddingi
    # ------------------------------------------------------------------

    def embed_texts(self, texts: list[str], prefix: str = "") -> list[list[float]]:
        """Embeduje wiele tekstów w paczkach, jednym zapytaniem na paczkę."""
        if not texts:
            return []

        vectors: list[list[float]] = []
        with httpx.Client(timeout=120.0) as client:
            for start in range(0, len(texts), EMBED_BATCH_SIZE):
                batch = [prefix + t for t in texts[start : start + EMBED_BATCH_SIZE]]
                resp = client.post(
                    f"{self.ollama_base_url}/api/embed",
                    json={"model": self.embed_model, "input": batch},
                )

                if resp.status_code == 404:
                    # Starsze wersje Ollamy: /api/embeddings, po jednym tekście
                    for text in batch:
                        legacy = client.post(
                            f"{self.ollama_base_url}/api/embeddings",
                            json={"model": self.embed_model, "prompt": text},
                        )
                        legacy.raise_for_status()
                        vectors.append(_normalize(legacy.json()["embedding"]))
                    continue

                resp.raise_for_status()
                embeddings = resp.json().get("embeddings") or []
                if len(embeddings) != len(batch):
                    raise RuntimeError(
                        f"Ollama zwróciła {len(embeddings)} embeddingów dla {len(batch)} tekstów."
                    )
                vectors.extend(_normalize(e) for e in embeddings)

        return vectors

    # ------------------------------------------------------------------
    # Dzielenie na fragmenty i wczytywanie plików
    # ------------------------------------------------------------------

    @staticmethod
    def _split_chunks(
        text: str, chunk_size: int = 700, overlap: int = 120
    ) -> list[str]:
        cleaned = re.sub(r"\s+", " ", text).strip()
        if not cleaned:
            return []
        if len(cleaned) <= chunk_size:
            return [cleaned]

        chunks: list[str] = []
        start = 0
        while start < len(cleaned):
            end = min(len(cleaned), start + chunk_size)
            # Jeśli nie jesteśmy na końcu tekstu, tnij na spacji, a nie w środku słowa
            if end < len(cleaned):
                space = cleaned.rfind(" ", start + chunk_size // 2, end)
                if space != -1:
                    end = space
            chunk = cleaned[start:end].strip()
            if chunk:
                chunks.append(chunk)
            if end >= len(cleaned):
                break
            start = max(start + 1, end - overlap)
        return chunks

    def _extract_image_text(self, file_path: Path) -> str:
        """Odczytuje tekst i opis obrazu przez model vision (Ollama/OpenAI/OpenRouter)."""
        with Image.open(file_path) as img:
            width, height = img.size

        raw_bytes = file_path.read_bytes()
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        mime, _ = mimetypes.guess_type(str(file_path))
        mime = mime or "image/png"

        prompt = (
            "Przepisz dokładnie cały widoczny tekst (OCR) oraz krótko opisz "
            "schematy, wykresy, wzory lub notatki z tego obrazu po polsku."
        )
        provider = os.environ.get("LLM_PROVIDER", "ollama").strip().lower()

        try:
            if provider == "ollama":
                vision_model = os.environ.get(
                    "OLLAMA_VISION_MODEL",
                    os.environ.get("OLLAMA_MODEL", "qwen2.5:7b"),
                )
                with httpx.Client(timeout=90.0) as client:
                    resp = client.post(
                        f"{self.ollama_base_url}/api/chat",
                        json={
                            "model": vision_model,
                            "stream": False,
                            "messages": [
                                {"role": "user", "content": prompt, "images": [b64]}
                            ],
                        },
                    )
                    resp.raise_for_status()
                    text = (resp.json().get("message", {}).get("content") or "").strip()
                    if text:
                        return text
            elif provider in {"openai", "openrouter"}:
                from openai import OpenAI

                if provider == "openai":
                    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
                    model = os.environ.get("OPENAI_VISION_MODEL", os.environ.get("OPENAI_MODEL", "gpt-5.6-luna"))
                    client = OpenAI(api_key=api_key)
                else:
                    api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
                    base_url = os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
                    model = os.environ.get("OPENROUTER_VISION_MODEL", os.environ.get("OPENROUTER_MODEL", "baidu/ernie-5.5-flash-preview:free"))
                    client = OpenAI(base_url=base_url, api_key=api_key)

                if api_key:
                    comp = client.chat.completions.create(
                        model=model,
                        messages=[
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": prompt},
                                    {
                                        "type": "image_url",
                                        "image_url": {"url": f"data:{mime};base64,{b64}"},
                                    },
                                ],
                            }
                        ],
                    )
                    text = (comp.choices[0].message.content or "").strip()
                    if text:
                        return text
        except Exception as exc:
            logger.warning("Analiza obrazu '%s' przez LLM nie powiodła się: %s", file_path.name, exc)

        return (
            f"Obraz {file_path.name} ({width}x{height}px). "
            "Nie udało się automatycznie odczytać tekstu — upewnij się, że skonfigurowany model obsługuje obrazy (vision)."
        )

    def _extract_pages(self, file_path: Path) -> list[tuple[str, str]]:
        suffix = file_path.suffix.lower()
        if suffix == ".pdf":
            reader = PdfReader(str(file_path))
            pages: list[tuple[str, str]] = []
            for idx, page in enumerate(reader.pages, start=1):
                txt = page.extract_text() or ""
                if txt.strip():
                    pages.append((f"str. {idx}", txt))
            return pages
        if suffix == ".docx":
            doc = Document(str(file_path))
            parts: list[str] = []
            for para in doc.paragraphs:
                if para.text.strip():
                    parts.append(para.text.strip())
            for table in doc.tables:
                for row in table.rows:
                    cells = [c.text.strip() for c in row.cells if c.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))
            full_text = "\n".join(parts)
            return [("dokument DOCX", full_text)] if full_text.strip() else []
        if suffix in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}:
            extracted = self._extract_image_text(file_path)
            return [("obraz", extracted)] if extracted.strip() else []
        if suffix in {".txt", ".md"}:
            txt = file_path.read_text(encoding="utf-8", errors="replace")
            return [("plik tekstowy", txt)] if txt.strip() else []
        raise ValueError(f"Nieobsługiwany format pliku do RAG: {suffix}")

    # ------------------------------------------------------------------
    # Indeksowanie
    # ------------------------------------------------------------------

    def index_file(self, file_path: Path) -> int:
        resolved = file_path.resolve()
        if not resolved.is_file():
            raise FileNotFoundError(f"Brak pliku: {file_path}")

        source_name = resolved.name
        pages = self._extract_pages(resolved)
        if not pages:
            raise ValueError(
                f"W pliku '{source_name}' nie znaleziono tekstu. "
                "Jeśli to skan, potrzebny jest OCR."
            )

        # Najpierw budujemy nowe wpisy; stare usuwamy dopiero, gdy embedowanie się uda.
        metas: list[tuple[str, str]] = []  # (location, text)
        for loc, page_text in pages:
            for chunk in self._split_chunks(page_text):
                metas.append((loc, chunk))

        vectors = self.embed_texts([text for _, text in metas], prefix=self.doc_prefix)

        new_records: list[ChunkRecord] = []
        counters: dict[str, int] = {}
        for (loc, text), vec in zip(metas, vectors):
            counters[loc] = counters.get(loc, 0) + 1
            new_records.append(
                ChunkRecord(
                    chunk_id=f"{source_name}::{loc}::c{counters[loc]}",
                    source_name=source_name,
                    location=loc,
                    text=text,
                    embedding=vec,
                )
            )

        with self._lock:
            self.records = [r for r in self.records if r.source_name != source_name]
            self.records.extend(new_records)
            self._save()

        return len(new_records)

    def remove_source(self, source_name: str) -> int:
        with self._lock:
            before = len(self.records)
            self.records = [r for r in self.records if r.source_name != source_name]
            removed = before - len(self.records)
            if removed:
                self._save()
        return removed

    # ------------------------------------------------------------------
    # Wyszukiwanie
    # ------------------------------------------------------------------

    def retrieve(
        self, query: str, top_k: int = 4, min_score: float | None = None
    ) -> list[dict]:
        with self._lock:
            records = list(self.records)
        if not records:
            return []

        threshold = self.min_score if min_score is None else min_score
        q_vec = self.embed_texts([query], prefix=self.query_prefix)[0]

        scored: list[tuple[float, ChunkRecord]] = []
        for rec in records:
            if len(rec.embedding) != len(q_vec):
                continue  # indeks z innego modelu embeddingów
            score = sum(x * y for x, y in zip(q_vec, rec.embedding))
            if score >= threshold:
                scored.append((score, rec))

        scored.sort(key=lambda pair: pair[0], reverse=True)

        return [
            {
                "source_name": rec.source_name,
                "location": rec.location,
                "score": round(score, 4),
                "text": rec.text,
            }
            for score, rec in scored[:top_k]
        ]

    def list_indexed_sources(self) -> list[str]:
        with self._lock:
            return sorted({r.source_name for r in self.records})


# ----------------------------------------------------------------------
# Wyszukiwanie w sieci
# ----------------------------------------------------------------------

_RESULT_LINK = re.compile(
    r'<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', re.DOTALL
)
_RESULT_SNIPPET = re.compile(
    r'class="result__snippet"[^>]*>(.*?)</(?:a|div)>', re.DOTALL
)


def _clean_html(raw: str) -> str:
    return html_lib.unescape(re.sub(r"<[^>]+>", "", raw)).strip()


def _unwrap_ddg_url(href: str) -> str:
    """DuckDuckGo owija linki w przekierowania (//duckduckgo.com/l/?uddg=...)."""
    href = html_lib.unescape(href)
    if href.startswith("//"):
        href = "https:" + href
    parsed = urlparse(href)
    if parsed.netloc.endswith("duckduckgo.com") and parsed.path.startswith("/l/"):
        target = parse_qs(parsed.query).get("uddg")
        if target:
            return target[0]
    return href


def search_web(query: str, max_results: int = 4) -> list[dict]:
    """Proste wyszukiwanie przez HTML DuckDuckGo (bez klucza).
    Przy błędzie zwraca pustą listę, żeby błąd nie trafił do kontekstu jako 'źródło'."""
    url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}"
    headers = {"User-Agent": "Mozilla/5.0 (Unimind Study App)"}
    try:
        with httpx.Client(timeout=15.0, follow_redirects=True) as client:
            resp = client.get(url, headers=headers)
            resp.raise_for_status()
            page = resp.text
    except Exception as exc:
        logger.warning("Wyszukiwanie w sieci nie powiodło się: %s", exc)
        return []

    matches = list(_RESULT_LINK.finditer(page))
    items: list[dict] = []
    for i, m in enumerate(matches[:max_results]):
        # Snippet szukamy tylko między tym wynikiem a następnym, żeby nie rozjechały się pary
        block_end = matches[i + 1].start() if i + 1 < len(matches) else len(page)
        sm = _RESULT_SNIPPET.search(page, m.end(), block_end)
        items.append(
            {
                "title": _clean_html(m.group(2)),
                "url": _unwrap_ddg_url(m.group(1)),
                "snippet": _clean_html(sm.group(1)) if sm else "",
            }
        )
    return items