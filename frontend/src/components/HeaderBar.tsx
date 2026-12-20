import {
  ScanEye,
  Download,
  ChartNoAxesColumn,
  Files,
  ListChecks,
} from "lucide-react";
import type { ForensicCase } from "@/lib/types";
export default function HeaderBar({
  cases,
  activeCaseId,
  onSelectCase,
  onOpenBenchmark,
  onExportDossier,
  left,
  right,
  toggle,
}: {
  cases: ForensicCase[];
  activeCaseId: string;
  onSelectCase: (id: string) => void;
  onOpenBenchmark: () => void;
  onExportDossier?: () => void;
  left: boolean;
  right: boolean;
  toggle: (left: boolean) => void;
}) {
  return (
    <header className="command">
      <strong>
        <ScanEye />
        <span>ChronoTrace</span>
      </strong>
      <select
        value={activeCaseId}
        aria-label="Case"
        onChange={(e) => onSelectCase(e.target.value)}
      >
        {cases.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
      <nav>
        <button
          className="studio-btn"
          title="Evidence"
          aria-pressed={left}
          onClick={() => toggle(true)}
        >
          <Files />
          <span>Evidence</span>
        </button>
        <button
          className="studio-btn"
          title="Findings"
          aria-pressed={right}
          onClick={() => toggle(false)}
        >
          <ListChecks />
          <span>Findings</span>
        </button>
        <button
          className="studio-btn"
          title="Benchmark"
          onClick={onOpenBenchmark}
        >
          <ChartNoAxesColumn />
          <span>Benchmark</span>
        </button>
        <button
          className="studio-btn"
          title="Export"
          disabled={!onExportDossier}
          onClick={onExportDossier}
        >
          <Download />
          <span>Export</span>
        </button>
      </nav>
    </header>
  );
}
