from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from openai import OpenAI

from backend.rag_store import LocalRagStore, search_web
from backend.workspace_files import TOOLS, execute_tool

load_dotenv()

SourceMode = Literal["files_only", "files_plus_web", "web_only"]
ChatMode = Literal["assistant", "ai_asks_me"]

BASE_INSTRUCTIONS = (
    "Jesteś asystentem do nauki i pracy z kodem w aplikacji Unimind. "
    "Masz dostęp do narzędzi folderu roboczego: list_files, read_file, create_file, create_pdf, create_docx. "
    "Gdy użytkownik prosi o utworzenie pliku lub programu, użyj create_file. "
    "Gdy prosi o PDF, użyj create_pdf. Gdy prosi o dokument Word / DOCX, użyj create_docx. "
    "Zawsze cytuj źródła w nawiasach kwadratowych, np. [plik.pdf, str. 2] lub [Sieć: tytuł]."
)

AI_ASKS_ME_INSTRUCTIONS = (
    "TRYB 'AI PYTA MNIE' (EGZAMINATOR / AKTYWNE PRZEPYTYWANIE): "
    "Twoim zadaniem jest przepytywanie użytkownika z jego materiałów do nauki. "
    "1. Zadawaj ZAWSZE JEDNO konkretne pytanie naraz. "
    "2. Jeśli użytkownik dopiero zaczyna rozmowę lub prosi o start, przywitaj się krótko i zadaj pierwsze pytanie z materiałów. "
    "3. Jeśli użytkownik właśnie odpowiedział na Twoje pytanie: krótko i rzeczowo oceń odpowiedź "
    "(pochwal poprawne elementy, wskaż braki lub błędy na podstawie materiałów z cytowaniem), a potem od razu zadaj następne pytanie."
)


def build_client_and_model() -> tuple[OpenAI, str]:
    provider = os.environ.get("LLM_PROVIDER", "ollama").strip().lower()

    if provider == "ollama":
        base_url = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434/v1")
        model = os.environ.get("OLLAMA_MODEL", "").strip() or "qwen2.5:7b"
        return OpenAI(base_url=base_url, api_key="ollama"), model

    if provider == "openai":
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError(
                "Wybrano LLM_PROVIDER=openai, ale brak OPENAI_API_KEY w pliku .env."
            )
        model = os.environ.get("OPENAI_MODEL", "").strip() or "gpt-4o-mini"
        return OpenAI(api_key=api_key), model
    
    if provider == "openrouter":
        api_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError(
                "Wybrano LLM_PROVIDER=openrouter, ale brak OPENROUTER_API_KEY w pliku .env."
            )
        base_url = os.environ.get(
            "OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"
        )
        model = (
            os.environ.get("OPENROUTER_MODEL", "").strip()
            or "baidu/ernie-5.5-flash-preview:free"
        )
        return OpenAI(base_url=base_url, api_key=api_key), model

    raise ValueError(f"Nieznany LLM_PROVIDER: '{provider}'.")


def _build_context_block(
    prompt: str,
    source_mode: SourceMode,
    rag_store: LocalRagStore,
) -> tuple[str, list[dict]]:
    citations: list[dict] = []
    sections: list[str] = []

    if source_mode in {"files_only", "files_plus_web"}:
        hits = rag_store.retrieve(prompt, top_k=4)
        if hits:
            lines = []
            for h in hits:
                label = f"{h['source_name']}, {h['location']}"
                lines.append(f"[{label}] (trafność {h['score']}): {h['text']}")
                citations.append({"type": "file", "source": label, "score": h["score"]})
            sections.append("KONTEKST Z PLIKÓW UŻYTKOWNIKA:\n" + "\n".join(lines))
        else:
            sections.append(
                "KONTEKST Z PLIKÓW UŻYTKOWNIKA:\n(Brak zindeksowanych fragmentów lub indeks jest pusty.)"
            )

    if source_mode in {"files_plus_web", "web_only"}:
        web_hits = search_web(prompt, max_results=3)
        if web_hits:
            w_lines = []
            for item in web_hits:
                w_lines.append(
                    f"[Sieć: {item['title']}] ({item['url']}): {item['snippet']}"
                )
                citations.append(
                    {"type": "web", "title": item["title"], "url": item["url"]}
                )
            sections.append("WYNIKI Z INTERNETU:\n" + "\n".join(w_lines))

    return "\n\n".join(sections), citations


def _mode_rule(source_mode: SourceMode) -> str:
    if source_mode == "files_only":
        return (
            "TRYB: TYLKO Z MOICH PLIKÓW. Odpowiadaj WYŁĄCZNIE na podstawie sekcji "
            "'KONTEKST Z PLIKÓW UŻYTKOWNIKA'. Jeśli informacji tam nie ma, napisz wprost, "
            "że nie znaleziono jej w wgranych materiałach. Nie dopowiadaj wiedzy spoza plików."
        )
    if source_mode == "files_plus_web":
        return (
            "TRYB: PLIKI + INTERNET. Łącz informacje z plików użytkownika oraz z wyników "
            "wyszukiwania w sieci i wyraźnie rozróżniaj oba źródła w cytowaniach."
        )
    return (
        "TRYB: TYLKO INTERNET. Korzystaj z sekcji 'WYNIKI Z INTERNETU' i ogólnej wiedzy "
        "sieciowej; ignoruj lokalne pliki z RAG."
    )


def run_agent_message(
    prompt: str,
    workspace_dir: Path,
    rag_store: LocalRagStore,
    history: list[dict] | None = None,
    source_mode: SourceMode = "files_plus_web",
    chat_mode: ChatMode = "assistant",
    max_steps: int = 8,
) -> dict:
    client, model = build_client_and_model()
    conv: list[dict] = list(history or [])

    context_block, citations = _build_context_block(prompt, source_mode, rag_store)
    enriched_user_content = (
        f"{context_block}\n\nPYTANIE / POLECENIE UŻYTKOWNIKA:\n{prompt}"
        if context_block
        else prompt
    )
    conv.append({"role": "user", "content": enriched_user_content})

    used_tools: list[str] = []
    mode_extra = f"\n{AI_ASKS_ME_INSTRUCTIONS}" if chat_mode == "ai_asks_me" else ""
    instructions = f"{BASE_INSTRUCTIONS}\n{_mode_rule(source_mode)}{mode_extra}"

    for _ in range(max_steps):
        response = client.responses.create(
            model=model,
            instructions=instructions,
            tools=TOOLS,
            input=conv,
        )

        for item in response.output:
            conv.append(item.model_dump(exclude_none=True))

        function_calls = [
            item for item in response.output if getattr(item, "type", None) == "function_call"
        ]

        if not function_calls:
            return {
                "reply": (response.output_text or "").strip(),
                "citations": citations,
                "tools_used": used_tools,
                "history": conv,
            }

        for call in function_calls:
            used_tools.append(call.name)
            output = execute_tool(workspace_dir, call.name, call.arguments)
            conv.append(
                {
                    "type": "function_call_output",
                    "call_id": call.call_id,
                    "output": output,
                }
            )

    return {
        "reply": "Przekroczono maksymalną liczbę kroków agenta.",
        "citations": citations,
        "tools_used": used_tools,
        "history": conv,
    }


def _extract_json_array(raw_text: str) -> list[dict]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    start = cleaned.find("[")
    end = cleaned.rfind("]")
    if start != -1 and end != -1 and end > start:
        cleaned = cleaned[start : end + 1]
    data = json.loads(cleaned)
    if not isinstance(data, list):
        raise ValueError("Model nie zwrócił listy JSON.")
    return [item for item in data if isinstance(item, dict)]


def generate_study_materials(
    kind: Literal["flashcards", "quiz"],
    rag_store: LocalRagStore,
    topic: str = "",
    count: int = 5,
) -> dict:
    """Generuje fiszki lub quiz wielokrotnego wyboru na podstawie zindeksowanych materiałów."""
    if not rag_store.records:
        raise ValueError("Brak wgranych materiałów w RAG. Najpierw wgraj plik.")

    query = topic.strip() or "najważniejsze pojęcia, definicje i zagadnienia z materiału"
    hits = rag_store.retrieve(query, top_k=6, min_score=0.0)
    if not hits:
        hits = [
            {
                "source_name": r.source_name,
                "location": r.location,
                "text": r.text,
            }
            for r in rag_store.records[:6]
        ]

    context = "\n\n".join(
        f"[{h['source_name']}, {h['location']}]: {h['text']}" for h in hits
    )

    if kind == "flashcards":
        schema_desc = (
            'Zwróć WYŁĄCZNIE poprawną tablicę JSON (bez komentarzy) zawierającą dokładnie '
            f'{count} obiektów w formacie: '
            '[{"front": "pytanie lub pojęcie", "back": "zwięzła odpowiedź", "source": "plik, strona"}].'
        )
    else:
        schema_desc = (
            'Zwróć WYŁĄCZNIE poprawną tablicę JSON (bez komentarzy) zawierającą dokładnie '
            f'{count} pytań testowych w formacie: '
            '[{"question": "treść pytania", "options": ["A", "B", "C", "D"], '
            '"correct_index": 0, "explanation": "krótkie wyjaśnienie", "source": "plik, strona"}].'
        )

    prompt = (
        f"Na podstawie poniższych fragmentów materiałów użytkownika wygeneruj materiały do nauki.\n"
        f"Temat (jeśli podano): {topic or 'ogólny przegląd'}.\n"
        f"{schema_desc}\n\n"
        f"MATERIAŁY:\n{context}"
    )

    client, model = build_client_and_model()
    response = client.responses.create(
        model=model,
        instructions="Jesteś generatorem materiałów edukacyjnych. Zwracasz wyłącznie czysty JSON.",
        input=[{"role": "user", "content": prompt}],
    )
    items = _extract_json_array(response.output_text or "[]")
    return {"kind": kind, "items": items}
