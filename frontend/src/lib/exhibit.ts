import type { ForensicCase, AnalysisReport } from "./types";
import { formatCaseTime } from "./api";
import { REASONS } from "./review";

export type Views = Array<{ title: string; time: number; image: string }>;
export function exhibit(
  c: ForensicCase,
  r: AnalysisReport,
  capture: () => Views,
  simulation: boolean,
) {
  const win = window.open("", "_blank");
  if (!win) throw Error("Allow pop-ups for the printable exhibit.");
  const d = win.document;
  d.title = c.title + " · ChronoTrace";
  const style = d.createElement("style");
  style.textContent = `
 @page{margin:15mm}
 body{font:15px/1.55 system-ui;color:#182637;margin:36px auto;padding:0 22px;max-width:920px}
 h1{letter-spacing:-1px;font-size:32px;line-height:1.2}
 h2{margin-top:32px;padding-top:12px;border-top:2px solid #213853;break-after:avoid}
 h3{margin-bottom:4px;break-after:avoid}
 figure{margin:18px 0;break-inside:avoid}img{width:100%;max-height:50vh;object-fit:contain}
 figcaption,small{font:13px monospace;color:#496478}
 blockquote{margin:12px 0;padding:8px 14px;border-left:4px solid #ed9860;background:#faf3e9}
 table{width:100%;text-align:left;border-collapse:collapse}td,th{border-bottom:1px solid #ccd6e3;padding:8px}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;background:#f4f7fa;padding:12px}
 button{padding:10px 18px;margin-right:8px;background:#112e4a;color:white;border:none;border-radius:6px;cursor:pointer}
 @media print{nav{display:none}body{margin:0;font-size:11pt}mark{print-color-adjust:exact}}
 `;
  d.head.append(style);
  function add<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = "",
    parent: HTMLElement = d.body,
  ) {
    const node = d.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  const nav = add("nav");
  add("button", "Print / Save PDF", nav).onclick = () => win.print();
  add("button", "Download JSON", nav).onclick = () => {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              exported_at: new Date().toISOString(),
              case: c,
              report: r,
              simulation,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = d.createElement("a");
    a.href = url;
    a.download = "chronotrace-" + c.id + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  add("h1", c.title);
  add(
    "small",
    (simulation ? "SIMULATION · " : "") +
      "CHRONOTRACE / " +
      r.global_status +
      " / " +
      new Date().toISOString(),
  );
  add("p", c.summary);
  add("p", r.responsible_ai_disclaimer);
  if (c.attribution)
    add("p", c.attribution + " · https://www.openstreetmap.org/copyright");
  add("h2", "Reconstruction");
  for (const v of capture()) {
    const figure = add("figure"),
      img = add("img", "", figure);
    img.alt = v.title;
    img.src = v.image;
    add(
      "figcaption",
      v.title +
        " · " +
        formatCaseTime(c.epoch_label, v.time) +
        (v.title.startsWith("Kinematic")
          ? " · Cyan from start · Rose to destination · Green overlap · Estimated grid"
          : ""),
      figure,
    );
  }
  add("h2", "Evidence and physical checks");
  for (const q of c.claims.filter((q) => q.enabled)) {
    add(
      "h3",
      q.id +
        " · " +
        q.source_name +
        " · T+" +
        q.t_center_sec +
        " ± " +
        q.uncertainty_sec +
        " s",
    );
    if (q.verbatim_quote) add("mark", q.verbatim_quote, add("blockquote"));
    const p = r.optical_proofs.find((p) => p.claim_id === q.id);
    if (p) add("p", p.measurement + " " + p.explanation);
    if (q.untested_reason)
      add("p", "Recorded, not tested: " + REASONS[q.untested_reason] + ".");
  }
  add("h2", "Smallest set of claims to review");
  add("p", r.maxsat.summary);
  const table = add("table");
  const tr = add("tr", "", table);
  for (const h of ["Source", "Claims tested", "To review", "Kept"])
    add("th", h, tr);
  for (const s of r.maxsat.source_credibility) {
    const row = add("tr", "", table);
    for (const x of [
      s.source_name,
      s.total_claims,
      s.contradicted_claims,
      s.retained_pct + "%",
    ])
      add("td", String(x), row);
  }
  for (const k of r.kinematic_contradictions) {
    add("h2", "SMT-LIB2 · " + k.claim_ids.join(" / "));
    add("p", k.explanation);
    add("pre", k.z3_smt_trace);
  }
}
