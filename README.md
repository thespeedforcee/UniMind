# UniMind


A desktop app for studying and working with files: chat with an AI model, search across your materials (RAG), take notes, and use an agent that can create files and PDFs in its workspace.


## Requirements


- Windows 10/11, Python 3.10 or later, and Node.js LTS
- Ollama with the `qwen2.5:7b` and `nomic-embed-text` models, or an OpenAI/OpenRouter API key for the chat model


Ollama is also used to generate embeddings for RAG, even when the chat model runs through OpenAI or OpenRouter.


## Running the desktop app in development mode


1. Install Ollama, start it, and download the models:

   ```powershell
   ollama pull qwen2.5:7b
   ollama pull nomic-embed-text
   ```

2. Copy `.env.example` to `.env` in the repository root and configure your chosen provider. Ollama is used by default. For OpenAI, set `LLM_PROVIDER=openai` and `OPENAI_API_KEY`. For OpenRouter, set `LLM_PROVIDER=openrouter`, `OPENROUTER_API_KEY`, and `OPENROUTER_MODEL`.

3. Install the backend:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r backend\requirements.txt
   ```

4. Install the frontend and launch the app in its own window:

   ```powershell
   cd frontend
   npm ci
   npm run desktop:dev
   ```


Electron starts the local backend with the app and shuts it down when you exit. The app opens in its own window rather than a browser. App data is stored in your user directory. In development mode, API keys are read from the `.env` file in the repository root.


## Windows installer


In PowerShell, from the `frontend` directory, run:


```powershell
npm run desktop:package:win
```


This command builds the backend into an executable and then creates a Windows installer with an icon in the Start menu and a desktop shortcut. The installer will be placed in `frontend\release`. After installation, launch the app from the UniMind icon—you do not need to start the backend or open a browser manually.


For the installed version, put provider settings and API keys in the `.env` file at `%APPDATA%\UniMind`. Do not add API keys to the code or frontend files.


## Interface features


- A tree view for folders, notes, and chats; pages can be nested inside folders.
- Three adjustable panels that adapt to the window size.
- `/title`, `/note`, `/page`, `/chat`, and `/code` commands in the editor and chat.
- Code blocks with language selection, three themes, and a customizable assistant name.
- Response modes: use your files, your files and the internet, or the internet only.
- Index PDF, TXT, and Markdown files. Scanned PDFs require OCR, which is not currently included.
- Agent tools for listing and reading files, and creating files and PDFs.


Notes, pages, chats, and preferences are currently stored locally in the Electron app. Materials, the RAG index, and files created by the agent are stored in the user data directory.
