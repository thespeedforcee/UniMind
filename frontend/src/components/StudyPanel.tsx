import { useState } from "react";
import { Brain, CheckCircle2, HelpCircle, Layers, RotateCw, XCircle } from "lucide-react";
import { type FlashcardItem, type QuizItem, generateStudy } from "../api";

interface StudyPanelProps {
  hasMaterials: boolean;
  onStartAiAsksMe: (topic: string) => void;
}

export default function StudyPanel({ hasMaterials, onStartAiAsksMe }: StudyPanelProps) {
  const [tab, setTab] = useState<"flashcards" | "quiz" | "ai_asks_me">("flashcards");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fiszki
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Quiz
  const [quiz, setQuiz] = useState<QuizItem[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  async function handleGenerate(kind: "flashcards" | "quiz") {
    setLoading(true);
    setError(null);
    try {
      const res = await generateStudy(kind, topic, count);
      if (kind === "flashcards") {
        setCards(res.items as FlashcardItem[]);
        setCardIdx(0);
        setFlipped(false);
      } else {
        setQuiz(res.items as QuizItem[]);
        setAnswers({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd generowania.");
    } finally {
      setLoading(false);
    }
  }

  const score = quiz.reduce(
    (acc, q, idx) => (answers[idx] === q.correct_index ? acc + 1 : acc),
    0
  );

  return (
    <div className="study-panel">
      <div className="study-tabs">
        <button
          type="button"
          className={tab === "flashcards" ? "mode-btn active" : "mode-btn"}
          onClick={() => setTab("flashcards")}
        >
          <Layers size={14} /> Fiszki
        </button>
        <button
          type="button"
          className={tab === "quiz" ? "mode-btn active" : "mode-btn"}
          onClick={() => setTab("quiz")}
        >
          <HelpCircle size={14} /> Quiz
        </button>
        <button
          type="button"
          className={tab === "ai_asks_me" ? "mode-btn active" : "mode-btn"}
          onClick={() => setTab("ai_asks_me")}
        >
          <Brain size={14} /> AI pyta mnie
        </button>
      </div>

      {!hasMaterials && (
        <div className="info-box">
          Wgraj najpierw materiały (PDF, DOCX, TXT, MD lub zdjęcie) w panelu po lewej, aby generować fiszki i quizy ze swoich plików.
        </div>
      )}

      {error && <div className="error-box">⚠️ {error}</div>}

      {tab === "flashcards" && (
        <div className="study-section">
          <div className="study-controls">
            <input
              type="text"
              placeholder="Temat (opcjonalnie, np. drzewa binarne)..."
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
            <select
              className="select-input"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              <option value={3}>3 fiszki</option>
              <option value={5}>5 fiszek</option>
              <option value={8}>8 fiszek</option>
              <option value={10}>10 fiszek</option>
            </select>
            <button
              type="button"
              className="primary-sm-btn"
              disabled={loading || !hasMaterials}
              onClick={() => handleGenerate("flashcards")}
            >
              {loading ? "Generuję..." : "Generuj fiszki"}
            </button>
          </div>

          {cards.length > 0 && (
            <div className="flashcard-stage">
              <div
                className={`flashcard ${flipped ? "flipped" : ""}`}
                onClick={() => setFlipped((f) => !f)}
              >
                <div className="flashcard-label">
                  {flipped ? "ODPOWIEDŹ" : "PYTANIE / POJĘCIE"} (kliknij, aby odwrócić)
                </div>
                <div className="flashcard-text">
                  {flipped ? cards[cardIdx].back : cards[cardIdx].front}
                </div>
                {cards[cardIdx].source && (
                  <div className="flashcard-source">📑 {cards[cardIdx].source}</div>
                )}
              </div>

              <div className="flashcard-nav">
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={cardIdx === 0}
                  onClick={() => {
                    setCardIdx((i) => i - 1);
                    setFlipped(false);
                  }}
                >
                  ← Poprzednia
                </button>
                <span className="muted">
                  {cardIdx + 1} / {cards.length}
                </span>
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={cardIdx === cards.length - 1}
                  onClick={() => {
                    setCardIdx((i) => i + 1);
                    setFlipped(false);
                  }}
                >
                  Następna →
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setFlipped((f) => !f)}
                >
                  <RotateCw size={14} /> Odwróć
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "quiz" && (
        <div className="study-section">
          <div className="study-controls">
            <input
              type="text"
              placeholder="Temat quizu (opcjonalnie)..."
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
            <select
              className="select-input"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              <option value={3}>3 pytania</option>
              <option value={5}>5 pytań</option>
              <option value={8}>8 pytań</option>
            </select>
            <button
              type="button"
              className="primary-sm-btn"
              disabled={loading || !hasMaterials}
              onClick={() => handleGenerate("quiz")}
            >
              {loading ? "Generuję..." : "Generuj quiz"}
            </button>
          </div>

          {quiz.length > 0 && (
            <div className="quiz-list">
              <div className="quiz-score">
                Wynik: {score} / {quiz.length}
              </div>
              {quiz.map((q, qIdx) => {
                const picked = answers[qIdx];
                const answered = picked !== undefined;
                return (
                  <div key={qIdx} className="quiz-card">
                    <div className="quiz-question">
                      {qIdx + 1}. {q.question}
                    </div>
                    <div className="quiz-options">
                      {q.options.map((opt, optIdx) => {
                        let cls = "quiz-opt";
                        if (answered) {
                          if (optIdx === q.correct_index) cls += " correct";
                          else if (optIdx === picked) cls += " wrong";
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            className={cls}
                            disabled={answered}
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                            }
                          >
                            {answered && optIdx === q.correct_index && (
                              <CheckCircle2 size={14} />
                            )}
                            {answered &&
                              optIdx === picked &&
                              optIdx !== q.correct_index && <XCircle size={14} />}
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                    {answered && q.explanation && (
                      <div className="quiz-explanation">
                        💡 {q.explanation} {q.source ? `(${q.source})` : ""}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "ai_asks_me" && (
        <div className="study-section">
          <div className="ai-asks-card">
            <h3>Tryb „AI pyta mnie”</h3>
            <p className="muted">
              AI wcieli się w egzaminatora, zada Ci jedno pytanie na podstawie Twoich
              materiałów, oceni odpowiedź i od razu przejdzie do kolejnego.
            </p>
            <div className="study-controls">
              <input
                type="text"
                placeholder="Zakres / temat przepytywania (opcjonalnie)..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
              <button
                type="button"
                className="primary-sm-btn"
                onClick={() => onStartAiAsksMe(topic)}
              >
                <Brain size={14} /> Rozpocznij przepytywanie
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
