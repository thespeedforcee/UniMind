# UniMind

UniMind is a local desktop application for learning and working with files. It features an AI chat, search across your materials, pages and notes with subpages, and an agent capable of creating files.

## Features

- Nested pages, folders, and chats.
- Text editor with `/` commands; `/help` opens the command guide.
- Separate code blocks with language selection and syntax highlighting.
- Emoji icons and page header images.
- Adding PDF, TXT, and Markdown materials to search.
- Local storage for pages, chats, and settings.

Data is not synced with the cloud. Pages, chats, and settings are stored locally; materials, the search index, and files created by the agent go into the application's data directory.

## Installing the Pre-built Application

The pre-built installer does not require cloning the repository or installing Python or Node.js. To use AI features, you need Ollama or an OpenAI/OpenRouter API key. Searching through your own materials uses Ollama to generate embeddings.

### Windows

1. Download the UniMind `.exe` installer from the Releases section.
2. Run it and go through the installation process.
3. Launch UniMind from the Start menu or desktop shortcut.

### macOS

1. Download the `.dmg` file from the Releases section.
2. Open the disk image and drag UniMind to the **Applications** folder.
3. Launch the application from the **Applications** folder. If macOS blocks the unsigned app, use the **Open** context menu option or allow it to open in your security settings.

### Linux

`.deb` and `.AppImage` packages are available.

For `.deb`:

```bash
sudo apt install ./UniMind*.deb
```

For `.AppImage`:

```bash
chmod +x UniMind*.AppImage
./UniMind*.AppImage
```

## AI Configuration

By default, UniMind uses Ollama. Install Ollama from [ollama.com/download](https://ollama.com/download), start it, and pull the models:

```bash
ollama pull qwen2.5:7b
ollama pull nomic-embed-text
```

If you are using the pre-built application, open **Settings → API configuration**
to choose a provider and model and enter your API key. UniMind creates and updates
the `.env` file in the application's user data directory automatically. Saved
API keys are never displayed back in the form or added to the repository.

Default Ollama configuration:

```env
LLM_PROVIDER=ollama
OLLAMA_MODEL=qwen2.5:7b
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_EMBED_MODEL=nomic-embed-text
```

You can use OpenAI instead of Ollama for chat:

```env
LLM_PROVIDER=openai
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-4o-mini
```

Or OpenRouter:

```env
LLM_PROVIDER=openrouter
OPENROUTER_API_KEY=your_key_here
OPENROUTER_MODEL=your_model_id_here
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
```

When using OpenAI or OpenRouter, Ollama is still required for searching within added materials. If you configure a development install by editing `.env` manually, restart the application after modifying it. Do not share your `.env` file or commit keys inside it to the repository.

## Running from Source

This mode is intended for developers working on the application. It requires Git, Python 3.10 or newer, and Node.js LTS.

### Windows

In PowerShell, inside the repository directory:

```powershell
py -3.10 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
```

Copy `.env.example` to `.env` in the repository root directory and fill in your chosen AI configuration. Then:

```powershell
Set-Location frontend
npm ci
$env:PYTHON_EXECUTABLE = (Resolve-Path ..\.venv\Scripts\python.exe).Path
npm run desktop:dev
```

### macOS and Linux

In the terminal, inside the repository directory:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
cp .env.example .env
```

Fill in `.env`, then run the application:

```bash
cd frontend
npm ci
PYTHON_EXECUTABLE="$(cd .. && pwd)/.venv/bin/python" npm run desktop:dev
```

In development mode, Electron starts the local backend together with the application and shuts it down upon exit.

## Building Installers

The installer must be built on the operating system it is intended for. The script creates a native backend executable, so it does not support building macOS or Linux installers on Windows or vice versa.

First, install the frontend and activate the Python environment described above. From the `frontend` directory, run:

```bash
npm ci
npm run desktop:package:win
```

Available commands:

- `npm run desktop:package:win` — Windows NSIS installer.
- `npm run desktop:package:mac` — DMG and ZIP for macOS.
- `npm run desktop:package:linux` — AppImage and DEB for Linux.

The output can be found in `frontend/release`. Building installs the backend requirements and PyInstaller in the active Python environment.