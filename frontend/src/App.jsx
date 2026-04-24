import { useEffect, useState, useTransition } from "react";

const DEFAULT_API_BASE =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

const STORAGE_KEYS = {
  apiBase: "agrimind_api_base",
  username: "agrimind_username",
};

function normalizeText(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value)
    .replace(/â€“/g, "-")
    .replace(/â€”/g, "-")
    .replace(/â€™/g, "'")
    .replace(/â€œ/g, '"')
    .replace(/â€\u009d/g, '"');
}

function getStoredValue(key, fallback) {
  const stored = localStorage.getItem(key);
  return stored || fallback;
}

function requestJson(url, options = {}) {
  return fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  }).then(async (response) => {
    if (!response.ok) {
      let detail = `Request failed with status ${response.status}`;
      try {
        const body = await response.json();
        detail = body.detail || JSON.stringify(body);
      } catch {
        detail = response.statusText || detail;
      }
      throw new Error(detail);
    }
    return response.json();
  });
}

function CategoryCard({ category, selected, onToggle }) {
  const initials = category.name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2);

  return (
    <button
      type="button"
      className={`category-card${selected ? " selected" : ""}`}
      onClick={onToggle}
    >
      <div className="category-icon">{initials}</div>
      <div>
        <strong>{normalizeText(category.name)}</strong>
        <span>
          {category.count} question{category.count === 1 ? "" : "s"}
        </span>
      </div>
    </button>
  );
}

function OptionButton({ option, index, disabled, state, onClick }) {
  const optionLabel = String.fromCharCode(65 + index);
  return (
    <button
      type="button"
      className={`option-button${state ? ` ${state}` : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="option-badge">{optionLabel}</span>
      <span>{normalizeText(option)}</span>
    </button>
  );
}

function FeedbackPanel({ title, children }) {
  return (
    <article className="feedback-panel">
      <h4>{title}</h4>
      {children}
    </article>
  );
}

function App() {
  const [apiBase, setApiBase] = useState(() =>
    getStoredValue(STORAGE_KEYS.apiBase, DEFAULT_API_BASE),
  );
  const [username, setUsername] = useState(() =>
    getStoredValue(STORAGE_KEYS.username, "guest_user"),
  );
  const [categories, setCategories] = useState([]);
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [connection, setConnection] = useState({
    status: "loading",
    message: "Checking backend connection...",
  });
  const [session, setSession] = useState({
    assessmentId: null,
    questions: [],
    currentIndex: 0,
    answersSubmitted: 0,
    correctAnswers: 0,
    feedback: null,
    selectedAnswer: null,
    submitting: false,
    results: null,
  });
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.apiBase, apiBase);
  }, [apiBase]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.username, username || "guest_user");
  }, [username]);

  useEffect(() => {
    loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadCategories() {
    if (!apiBase.trim()) {
      setConnection({
        status: "offline",
        message: "Enter the backend URL first.",
      });
      return;
    }

    setConnection({
      status: "loading",
      message: "Loading categories from the backend...",
    });

    try {
      const data = await requestJson(`${apiBase}/api/categories`);
      startTransition(() => {
        setCategories(Array.isArray(data) ? data : []);
        setSelectedCategories((previous) =>
          previous.filter((name) =>
            data.some((category) => category.name === name),
          ),
        );
      });
      setConnection({
        status: "online",
        message: "Backend connected and categories loaded.",
      });
    } catch (error) {
      setCategories([]);
      setConnection({
        status: "offline",
        message: error.message,
      });
    }
  }

  async function startAssessment() {
    if (!selectedCategories.length) {
      setConnection({
        status: "offline",
        message: "Select at least one category before starting.",
      });
      return;
    }

    setConnection({
      status: "loading",
      message: "Creating a new assessment...",
    });

    try {
      const data = await requestJson(`${apiBase}/api/start`, {
        method: "POST",
        body: JSON.stringify({
          username: username.trim() || "guest_user",
          categories: selectedCategories,
        }),
      });

      startTransition(() => {
        setSession({
          assessmentId: data.assessment_id,
          questions: data.questions || [],
          currentIndex: 0,
          answersSubmitted: 0,
          correctAnswers: 0,
          feedback: null,
          selectedAnswer: null,
          submitting: false,
          results: null,
        });
      });

      setConnection({
        status: "online",
        message: `Assessment #${data.assessment_id} is ready.`,
      });
    } catch (error) {
      setConnection({
        status: "offline",
        message: error.message,
      });
    }
  }

  async function submitAnswer(selectedIndex) {
    if (!currentQuestion || session.submitting || session.feedback) {
      return;
    }

    setSession((current) => ({
      ...current,
      submitting: true,
      selectedAnswer: selectedIndex,
    }));

    try {
      const data = await requestJson(`${apiBase}/api/submit`, {
        method: "POST",
        body: JSON.stringify({
          assessment_id: session.assessmentId,
          question_id: currentQuestion.id,
          selected_index: selectedIndex,
        }),
      });

      startTransition(() => {
        setSession((current) => ({
          ...current,
          submitting: false,
          feedback: data,
          answersSubmitted: current.answersSubmitted + 1,
          correctAnswers: current.correctAnswers + (data.is_correct ? 1 : 0),
        }));
      });
      setConnection({
        status: "online",
        message: data.is_correct
          ? "Answer graded successfully."
          : "Answer graded with AI coaching.",
      });
    } catch (error) {
      setSession((current) => ({
        ...current,
        submitting: false,
      }));
      setConnection({
        status: "offline",
        message: error.message,
      });
    }
  }

  async function moveForward() {
    if (!session.feedback) {
      return;
    }

    const isLastQuestion = session.currentIndex >= session.questions.length - 1;
    if (isLastQuestion) {
      try {
        setConnection({
          status: "loading",
          message: "Loading final results...",
        });
        const data = await requestJson(
          `${apiBase}/api/results/${session.assessmentId}`,
        );
        startTransition(() => {
          setSession((current) => ({
            ...current,
            results: data,
          }));
        });
        setConnection({
          status: "online",
          message: "Results are ready.",
        });
      } catch (error) {
        setConnection({
          status: "offline",
          message: error.message,
        });
      }
      return;
    }

    setSession((current) => ({
      ...current,
      currentIndex: current.currentIndex + 1,
      feedback: null,
      selectedAnswer: null,
      submitting: false,
    }));
  }

  function restartSession() {
    setSession({
      assessmentId: null,
      questions: [],
      currentIndex: 0,
      answersSubmitted: 0,
      correctAnswers: 0,
      feedback: null,
      selectedAnswer: null,
      submitting: false,
      results: null,
    });
  }

  function toggleCategory(name) {
    setSelectedCategories((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  }

  const currentQuestion = session.questions[session.currentIndex] || null;
  const totalQuestionCount = session.questions.length;
  const progress = totalQuestionCount
    ? ((session.currentIndex + (session.feedback ? 1 : 0)) / totalQuestionCount) * 100
    : 0;
  const statusClass =
    connection.status === "online"
      ? "online"
      : connection.status === "offline"
        ? "offline"
        : "loading";

  return (
    <div className="app-shell">
      <div className="orb orb-left" />
      <div className="orb orb-right" />

      <header className="hero-grid">
        <section className="hero-card">
          <div className="eyebrow">AI agriculture tutor</div>
          <h1>React dashboard for AgriMind, connected straight to FastAPI.</h1>
          <p className="hero-copy">
            Launch category-based assessments, score answers in real time, and
            surface retrieval-backed coaching when learners miss a concept.
          </p>

          <div className="hero-metrics">
            <div className="metric-tile">
              <strong>{categories.length}</strong>
              <span>tracks loaded</span>
            </div>
            <div className="metric-tile">
              <strong>{totalQuestionCount || 0}</strong>
              <span>session questions</span>
            </div>
            <div className="metric-tile">
              <strong>
                {session.results
                  ? "Done"
                  : session.assessmentId
                    ? "Live"
                    : "Idle"}
              </strong>
              <span>assessment state</span>
            </div>
          </div>
        </section>

        <aside className="status-card">
          <div className="status-row">
            <div>
              <h3>Backend status</h3>
              <p>{connection.message}</p>
            </div>
            <span className={`status-pill ${statusClass}`}>
              {connection.status}
            </span>
          </div>

          <div className="field-stack">
            <label htmlFor="apiBase">API base URL</label>
            <input
              id="apiBase"
              value={apiBase}
              onChange={(event) => setApiBase(event.target.value)}
              placeholder="http://127.0.0.1:8000"
            />
          </div>

          <div className="field-stack">
            <label htmlFor="username">Learner name</label>
            <input
              id="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="guest_user"
            />
          </div>

          <div className="button-row">
            <button className="ghost-button" type="button" onClick={loadCategories}>
              Refresh topics
            </button>
            <button className="ghost-button" type="button" onClick={restartSession}>
              Reset session
            </button>
          </div>
        </aside>
      </header>

      <main className="main-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="section-chip">React setup</span>
              <h2>Choose categories and start a session</h2>
            </div>
            <span className="selection-count">
              {selectedCategories.length} selected
            </span>
          </div>

          <div className="category-grid">
            {categories.length ? (
              categories.map((category) => (
                <CategoryCard
                  key={category.name}
                  category={category}
                  selected={selectedCategories.includes(category.name)}
                  onToggle={() => toggleCategory(category.name)}
                />
              ))
            ) : (
              <div className="empty-card">
                <h3>No categories loaded yet</h3>
                <p>Start the backend and refresh topics to begin.</p>
              </div>
            )}
          </div>

          <div className="button-row">
            <button
              className="primary-button"
              type="button"
              onClick={startAssessment}
              disabled={!selectedCategories.length}
            >
              Start assessment
            </button>
            <button
              className="ghost-button"
              type="button"
              onClick={() => setSelectedCategories(categories.map((item) => item.name))}
              disabled={!categories.length}
            >
              Select all
            </button>
            <button
              className="ghost-button"
              type="button"
              onClick={() => setSelectedCategories([])}
              disabled={!selectedCategories.length}
            >
              Clear
            </button>
          </div>
        </section>

        <aside className="panel side-panel">
          <div className="panel-head">
            <div>
              <span className="section-chip">Live summary</span>
              <h2>Session pulse</h2>
            </div>
          </div>

          <div className="summary-card">
            <strong>{username || "guest_user"}</strong>
            <span>Learner profile</span>
          </div>
          <div className="summary-card">
            <strong>{session.correctAnswers} correct</strong>
            <span>
              {session.answersSubmitted} of {totalQuestionCount || 0} answered
            </span>
          </div>
          <div className="summary-card">
            <strong>
              {selectedCategories.length
                ? selectedCategories.join(", ")
                : "No categories selected"}
            </strong>
            <span>Current focus areas</span>
          </div>
        </aside>

        <section className="panel quiz-panel">
          <div className="panel-head">
            <div>
              <span className="section-chip">Assessment</span>
              <h2>Question flow</h2>
            </div>
            {currentQuestion ? (
              <span className="selection-count">
                {normalizeText(currentQuestion.category)}
              </span>
            ) : null}
          </div>

          {currentQuestion ? (
            <>
              <div className="progress-block">
                <div>
                  <strong>
                    Question {session.currentIndex + 1} of {totalQuestionCount}
                  </strong>
                  <p>Submit one answer at a time to unlock feedback.</p>
                </div>
                <span className="question-tag">
                  Q{String(currentQuestion.id).padStart(2, "0")}
                </span>
              </div>

              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.max(progress, 6)}%` }}
                />
              </div>

              <div className="question-card">
                <h3>{normalizeText(currentQuestion.text)}</h3>
                <div className="options-grid">
                  {currentQuestion.options.map((option, index) => {
                    let optionState = "";
                    if (session.feedback) {
                      if (index === session.feedback.correct_index) {
                        optionState = "correct";
                      } else if (
                        !session.feedback.is_correct &&
                        index === session.selectedAnswer
                      ) {
                        optionState = "wrong";
                      }
                    }

                    return (
                      <OptionButton
                        key={`${currentQuestion.id}-${index}`}
                        option={option}
                        index={index}
                        disabled={session.submitting || Boolean(session.feedback)}
                        state={optionState}
                        onClick={() => submitAnswer(index)}
                      />
                    );
                  })}
                </div>
              </div>

              {session.feedback ? (
                <section className="feedback-shell">
                  <div className="feedback-head">
                    <span
                      className={`feedback-pill ${
                        session.feedback.is_correct ? "success" : "warning"
                      }`}
                    >
                      {session.feedback.is_correct ? "Correct" : "Coach mode"}
                    </span>
                    <button
                      className="primary-button"
                      type="button"
                      onClick={moveForward}
                    >
                      {session.currentIndex >= totalQuestionCount - 1
                        ? "View results"
                        : "Next question"}
                    </button>
                  </div>

                  <div className="feedback-grid">
                    <FeedbackPanel title="Correct answer">
                      <p>{normalizeText(session.feedback.correct_text)}</p>
                    </FeedbackPanel>

                    {session.feedback.is_correct ? (
                      <FeedbackPanel title="Why it worked">
                        <p>
                          You matched the concept correctly, so this one is logged
                          as a clean answer.
                        </p>
                      </FeedbackPanel>
                    ) : (
                      <>
                        <FeedbackPanel title="Why your choice missed">
                          <p>
                            {normalizeText(
                              session.feedback.rag_explanation?.why_wrong,
                            )}
                          </p>
                        </FeedbackPanel>
                        <FeedbackPanel title="Why the right answer fits">
                          <p>
                            {normalizeText(
                              session.feedback.rag_explanation?.why_correct,
                            )}
                          </p>
                        </FeedbackPanel>
                        <FeedbackPanel title="Key takeaway">
                          <p>
                            {normalizeText(
                              session.feedback.rag_explanation?.key_takeaway,
                            )}
                          </p>
                        </FeedbackPanel>
                        <FeedbackPanel title="Related topics">
                          <div className="chip-row">
                            {(session.feedback.rag_explanation?.related_topics || []).map(
                              (topic) => (
                                <span className="topic-chip" key={topic}>
                                  {normalizeText(topic)}
                                </span>
                              ),
                            )}
                          </div>
                        </FeedbackPanel>
                      </>
                    )}
                  </div>

                  {!session.feedback.is_correct &&
                  session.feedback.rag_context?.length ? (
                    <div className="context-box">
                      <strong>
                        Retrieval query:{" "}
                        {normalizeText(session.feedback.retrieval_query)}
                      </strong>
                      <div className="context-list">
                        {session.feedback.rag_context.map((entry) => (
                          <article className="context-card" key={entry.topic}>
                            <h4>{normalizeText(entry.topic)}</h4>
                            <p>{normalizeText(entry.text)}</p>
                          </article>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : (
                <div className="empty-card">
                  <h3>{session.submitting ? "Submitting answer..." : "Awaiting answer"}</h3>
                  <p>
                    {session.submitting
                      ? "The backend is grading this answer now."
                      : "Pick an option to score the question and load coaching."}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="empty-card">
              <h3>No active assessment</h3>
              <p>Start an assessment to render questions from the backend.</p>
            </div>
          )}
        </section>

        <section className="panel results-panel">
          <div className="panel-head">
            <div>
              <span className="section-chip">Results</span>
              <h2>Performance summary</h2>
            </div>
          </div>

          {session.results ? (
            <>
              <div className="results-hero">
                <div
                  className="score-ring"
                  style={{
                    background: `conic-gradient(var(--accent) ${
                      Number(session.results.percentage || 0) * 3.6
                    }deg, rgba(56, 86, 64, 0.12) 0deg)`,
                  }}
                >
                  <div className="score-core">
                    <strong>{session.results.percentage}%</strong>
                    <span>
                      {session.results.score} / {session.results.total} correct
                    </span>
                  </div>
                </div>

                <div className="results-summary">
                  <div className="summary-card">
                    <strong>
                      {session.results.weak_categories?.length
                        ? "Targeted revision needed"
                        : "Strong topic coverage"}
                    </strong>
                    <span>Assessment #{session.assessmentId}</span>
                  </div>

                  <div className="summary-card">
                    <strong>Weak categories</strong>
                    <div className="chip-row">
                      {session.results.weak_categories?.length ? (
                        session.results.weak_categories.map((category) => (
                          <span className="topic-chip" key={category}>
                            {normalizeText(category)}
                          </span>
                        ))
                      ) : (
                        <span className="topic-chip">None flagged</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="category-performance">
                {Object.entries(session.results.category_scores || {}).map(
                  ([category, score]) => {
                    const total = Number(score.total || 0);
                    const correct = Number(score.correct || 0);
                    const percent = total ? Math.round((correct / total) * 100) : 0;

                    return (
                      <article className="performance-card" key={category}>
                        <div className="performance-head">
                          <strong>{normalizeText(category)}</strong>
                          <span>
                            {correct}/{total} correct
                          </span>
                        </div>
                        <div className="progress-track compact">
                          <div
                            className="progress-fill"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </article>
                    );
                  },
                )}
              </div>
            </>
          ) : (
            <div className="empty-card">
              <h3>No results yet</h3>
              <p>
                Finish the current assessment and the backend results endpoint
                will populate this panel.
              </p>
            </div>
          )}
        </section>
      </main>

      <footer className="app-footer">
        <span>React frontend ready</span>
        <span>{isPending ? "Updating UI..." : "Synced with FastAPI"}</span>
      </footer>
    </div>
  );
}

export default App;
