# UniMind

Lokalna aplikacja desktopowa do nauki i pracy z plikami: czat z modelem AI,
wyszukiwanie w materiałach (RAG), notatki oraz agent, który może tworzyć pliki
i PDF-y w swoim folderze roboczym.

## Wymagania

- Windows 10/11, Python 3.10 lub nowszy i Node.js LTS
- Ollama z modelami `qwen2.5:7b` i `nomic-embed-text` (lub klucz OpenAI /
  OpenRouter do modelu czatu)

Ollama jest używana do embeddingów RAG również wtedy, gdy główny model czatu
działa przez OpenAI lub OpenRouter.

## Uruchomienie aplikacji desktopowej w trybie developerskim

1. Zainstaluj Ollamę, uruchom ją i pobierz modele:

   ```powershell
   ollama pull qwen2.5:7b
   ollama pull nomic-embed-text
   ```

2. Skopiuj `.env.example` do `.env` w katalogu głównym repozytorium i uzupełnij
   ustawienia wybranego dostawcy. Domyślnie używana jest Ollama. Dla OpenAI
   ustaw `LLM_PROVIDER=openai` i `OPENAI_API_KEY`; dla OpenRouter ustaw
   `LLM_PROVIDER=openrouter`, `OPENROUTER_API_KEY` i `OPENROUTER_MODEL`.

3. Zainstaluj backend:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r backend\requirements.txt
   ```

4. Zainstaluj frontend i uruchom aplikację jako osobne okno:

   ```powershell
   cd frontend
   npm ci
   npm run desktop:dev
   ```

Electron uruchamia lokalny backend razem z aplikacją i zamyka go po wyjściu.
Do samego interfejsu nie otwiera przeglądarki. Dane aplikacji są przechowywane
w katalogu użytkownika; w trybie developerskim klucze API są czytane z `.env`
w katalogu głównym repozytorium.

## Instalator Windows

W PowerShellu, w katalogu `frontend`, uruchom:

```powershell
npm run desktop:package:win
```

Polecenie buduje backend do pliku wykonywalnego, a następnie tworzy instalator
Windows z ikoną aplikacji w menu Start i skrótem na pulpicie. Instalator
znajdziesz w `frontend\release`. Po instalacji aplikację uruchamia się z ikony
UniMind — nie trzeba ręcznie otwierać backendu ani przeglądarki. Ustawienia
dostawcy i klucze API dla zainstalowanej wersji umieść w pliku `.env` w
`%APPDATA%\UniMind`; kluczy nie dodawaj do kodu ani plików frontendu.

## Funkcje interfejsu

- Drzewo folderów, notatek i chatów; strony można zagnieżdżać w folderach.
- Trzy regulowane panele, które dopasowują się do rozmiaru okna.
- Komendy `/title`, `/note`, `/page`, `/chat` i `/code` w edytorze oraz chacie.
- Bloki kodu z wyborem języka, trzy motywy oraz własna nazwa asystenta.
- Tryby odpowiedzi: własne pliki, pliki + internet oraz sam internet.
- Indeksowanie PDF, TXT i Markdown; skanowane PDF-y wymagają OCR, którego
  obecnie aplikacja nie zawiera.
- Narzędzia agenta: listowanie i odczyt plików, tworzenie plików oraz PDF-ów.

Notatki, strony, charty i preferencje są obecnie zapisywane lokalnie w
przeglądarce Electron. Materiały, indeks RAG i pliki utworzone przez agenta
znajdują się w katalogu danych użytkownika.
