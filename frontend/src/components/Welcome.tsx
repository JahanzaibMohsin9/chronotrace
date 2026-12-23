"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Clapperboard, FilePlus2, Waypoints } from "lucide-react";

const SEEN_KEY = "chronotrace.welcome.v1";

// Shown until dismissed once. Add ?welcome to the URL to show it again,
// for example when recording a demo.
function firstVisit() {
  try {
    return (
      localStorage.getItem(SEEN_KEY) !== "1" ||
      new URLSearchParams(location.search).has("welcome")
    );
  } catch {
    return false;
  }
}

const noop = () => () => {};

export default function Welcome({
  ready,
  onTour,
  onAddStatement,
}: {
  ready: boolean;
  onTour: () => void;
  onAddStatement: () => void;
}) {
  // The page is prerendered, so the server snapshot keeps the card hidden.
  const unseen = useSyncExternalStore(noop, firstVisit, () => false);
  const [dismissed, setDismissed] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);
  const open = unseen && !dismissed;

  function close(then?: () => void) {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
    setDismissed(true);
    then?.();
  }

  useEffect(() => {
    if (!open) return;
    primary.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, ready]);

  if (!open) return null;
  return (
    <div
      className="welcome-scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className="welcome glass"
        role="dialog"
        aria-modal="false"
        aria-labelledby="welcome-title"
        aria-describedby="welcome-body"
      >
        <p className="welcome-eyebrow">
          <Waypoints size={14} aria-hidden /> Incident reconstruction · Z3
          proofs
        </p>
        <h2 id="welcome-title">
          Test witness statements against the physics of the scene.
        </h2>
        <p id="welcome-body">
          ChronoTrace rebuilds an incident in 3D and shows which statements
          cannot all be true in that scene. AI reads a statement, you confirm
          what it understood, and geometry and the Z3 solver do the checking.
        </p>
        <ul>
          <li>
            <b>Ray tests</b> find views blocked by buildings and vehicles
          </li>
          <li>
            <b>Z3</b> checks travel times and finds the fewest claims to review
          </li>
          <li>
            <b>Every finding</b> links back to the quote and the measurement
          </li>
        </ul>
        <div className="welcome-actions">
          <button
            ref={primary}
            className="welcome-primary"
            disabled={!ready}
            onClick={() => close(onTour)}
          >
            <Clapperboard size={16} aria-hidden />
            {ready ? "Play the 35-second briefing" : "Preparing the case…"}
          </button>
          <button
            className="studio-btn"
            onClick={() => close(onAddStatement)}
          >
            <FilePlus2 size={16} aria-hidden />
            Add a witness statement
          </button>
          <button className="welcome-skip" onClick={() => close()}>
            Explore on my own
          </button>
        </div>
      </section>
    </div>
  );
}
