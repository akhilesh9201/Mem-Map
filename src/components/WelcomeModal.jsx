const STEPS = [
  {
    title: "Chat normally",
    text: "Ask anything. After your first reply, the topics you talk about appear as themes.",
    art: (
      <svg viewBox="0 0 120 56" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="6" y="6" width="68" height="18" />
        <rect x="46" y="32" width="68" height="18" className="art-fill" />
        <path d="M16 15h38M56 41h40" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "See how it connects",
    text: "Open Themes or Knowledge base to see what it understood and how topics link up.",
    art: (
      <svg viewBox="0 0 120 56" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M26 16L62 40M62 40L96 14M26 16L96 14" strokeDasharray="3 3" />
        <rect x="14" y="8" width="24" height="16" className="art-fill" />
        <rect x="50" y="32" width="24" height="16" />
        <rect x="84" y="6" width="24" height="16" />
      </svg>
    ),
  },
  {
    title: "Fork into a new chat",
    text: "Carry chosen themes forward so the next conversation starts out already knowing you.",
    art: (
      <svg viewBox="0 0 120 56" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M10 28h40M50 28c14 0 14-16 28-16h30M50 28c14 0 14 16 28 16h30" strokeLinecap="round" />
        <rect x="100" y="4" width="14" height="16" className="art-fill" />
        <rect x="100" y="36" width="14" height="16" />
        <rect x="4" y="20" width="14" height="16" />
      </svg>
    ),
  },
];

import { useState } from "react";

export default function WelcomeModal({ onClose }) {
  // phones: one step at a time (desktop still shows all three side by side)
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const last = step === STEPS.length - 1;
  const go = (n) => { setDir(n > step ? 1 : -1); setStep(n); };
  const cur = STEPS[step];
  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal welcome-modal" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <div className="welcome-head">
          <div>
            <div className="welcome-kicker">mem/map</div>
            <div className="welcome-title" id="welcome-title">An AI chat that remembers what matters</div>
            <div className="welcome-sub">Three steps, and nothing to set up.</div>
          </div>
          <button className="panel-close-btn" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
          </button>
        </div>

        <div className="welcome-stepper">
          <div className="welcome-stage" key={step} data-dir={dir > 0 ? "next" : "prev"} aria-live="polite">
            <div className="welcome-art welcome-art-lg" aria-hidden="true">{cur.art}</div>
            <div className="welcome-step-num">Step {step + 1} of {STEPS.length}</div>
            <div className="welcome-step-title">{cur.title}</div>
            <div className="welcome-step-text">{cur.text}</div>
            {last && (
              <div className="privacy-note">
                Your chats and themes stay in this browser. To write replies, your messages are sent to AI models hosted by Google (Gemini) and Groq, which may use them to improve their services.
              </div>
            )}
          </div>
          <div className="welcome-dots" role="tablist" aria-label="Steps">
            {STEPS.map((s, i) => (
              <button key={s.title} type="button" role="tab" aria-selected={i === step} aria-label={`Step ${i + 1}: ${s.title}`} className={`welcome-dot ${i === step ? "on" : ""}`} onClick={() => go(i)} />
            ))}
          </div>
          <div className="welcome-nav">
            {step > 0 ? (
              <button type="button" className="welcome-btn ghost" onClick={() => go(step - 1)}>Back</button>
            ) : (
              <button type="button" className="welcome-btn ghost" onClick={onClose}>Skip</button>
            )}
            <button type="button" className="welcome-btn" onClick={() => (last ? onClose() : go(step + 1))}>{last ? "Start chatting" : "Next"}</button>
          </div>
        </div>

        <ol className="welcome-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="welcome-step">
              <div className="welcome-art" aria-hidden="true">{s.art}</div>
              <div className="welcome-step-num">0{i + 1}</div>
              <div className="welcome-step-title">{s.title}</div>
              <div className="welcome-step-text">{s.text}</div>
            </li>
          ))}
        </ol>

        <div className="welcome-foot">
          <div className="privacy-note">
            Your chats and themes stay in this browser.{" "}
            {import.meta.env.DEV
              ? "Replies come from a model running on this computer."
              : "To write replies, your messages are sent to AI models hosted by Google (Gemini) and Groq, which may use them to improve their services."}
          </div>
          <button type="button" className="welcome-btn" onClick={onClose}>Start chatting</button>
        </div>
      </div>
    </div>
  );
}
