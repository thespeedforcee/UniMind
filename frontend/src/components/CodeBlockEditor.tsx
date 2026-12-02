import CodeMirror from "@uiw/react-codemirror";
import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { sql } from "@codemirror/lang-sql";
import { oneDark } from "@codemirror/theme-one-dark";

interface CodeBlockEditorProps {
  value: string;
  language: string;
  lightTheme: boolean;
  autoFocus: boolean;
  onEditorReady: () => void;
  onChange: (value: string) => void;
}

function getLanguageExtension(language: string) {
  switch (language) {
    case "python":
      return [python()];
    case "javascript":
      return [javascript()];
    case "typescript":
      return [javascript({ typescript: true })];
    case "java":
      return [java()];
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
    default:
      return [];
  }
}

export default function CodeBlockEditor({ value, language, lightTheme, autoFocus, onEditorReady, onChange }: CodeBlockEditorProps) {
  return (
    <CodeMirror
      value={value}
      theme={lightTheme ? "light" : oneDark}
      extensions={getLanguageExtension(language)}
      onChange={onChange}
      autoFocus={autoFocus}
      onCreateEditor={onEditorReady}
      basicSetup={{ lineNumbers: true, highlightActiveLineGutter: true, foldGutter: true }}
    />
  );
}
