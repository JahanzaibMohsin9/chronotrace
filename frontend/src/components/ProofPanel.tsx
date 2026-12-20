import {Route,Eye,ChevronRight,Scale,ShieldAlert,ShieldCheck} from "lucide-react"
import type {ForensicCase,AnalysisReport,KinematicProof,RayHitProof} from "@/lib/types"
import {formatCaseTime} from "@/lib/api"
interface Props{
 caseData:ForensicCase;report:AnalysisReport|null;analyzing:boolean;povClaimId:string|null
 onEnterPov:(p:RayHitProof)=>void;highlightedKinematic:KinematicProof|null;onSelectKinematic:(p:KinematicProof|null)=>void
}
export default function ProofPanel({caseData:c,report:r,analyzing,povClaimId,onEnterPov,highlightedKinematic,onSelectKinematic}:Props){
 if(!r)return <div className="p-4">Waiting for analysis</div>
 const bad=r.global_status==='CONTRADICTION_UNSAT'
 return <div className="findings" aria-busy={analyzing}>
 <div className={'verdict '+(bad?'bad':'good')}>{bad?<ShieldAlert/>:<ShieldCheck/>}<strong>{analyzing?'Checking…':bad?'Inconsistent':'Consistent'}</strong><code>Z3 {bad?'UNSAT':'SAT'}</code></div>
 <p>{r.total_claims_evaluated} active claims · {r.maxsat.minimal_correction_set.length} flagged · {r.solver_runtime_ms} ms</p>
 {!!r.optical_proofs.length&&<h3><Eye/> Sightlines at claim time</h3>}
 {r.optical_proofs.map(p=><details key={p.claim_id}>
 <summary><ChevronRight/><b>{p.source_name}</b><span className={p.status==='CLEAR'?'good':'bad'}>{p.status==='CLEAR'?'Clear':p.status==='BLOCKED_STATIC'?'Static hit':'Moving hit'}</span></summary>
 <p>{p.explanation}</p>
 <p>{Math.round(p.window_clear_ratio*100)}% clear samples · {p.ray_length_m} m ray</p>
 {p.blocked_intervals.map((i,j)=><p key={j}>Blocked {formatCaseTime(c.epoch_label,i.t_start)} – {formatCaseTime(c.epoch_label,i.t_end)}</p>)}
 <button className="studio-btn" aria-pressed={povClaimId===p.claim_id} onClick={()=>onEnterPov(p)}><Eye/>View at {formatCaseTime(c.epoch_label,p.t_eval_sec)}</button>
 </details>)}
 {!!r.kinematic_contradictions.length&&<h3><Route/> Travel constraints</h3>}
 {r.kinematic_contradictions.map(k=>{
 const chosen=highlightedKinematic?.contradiction_id===k.contradiction_id
 return <details key={k.contradiction_id}>
 <summary><ChevronRight/><b>{k.actor_name.split(' (')[0]}</b><span className="bad">{(k.min_required_time_sec-k.max_available_time_sec).toFixed(1)} s short</span></summary>
 <p>{k.explanation}</p>
 <button className="studio-btn" aria-pressed={chosen} onClick={()=>onSelectKinematic(chosen?null:k)}><Route/>{chosen?'Hide route':'Inspect route'}</button>
 <details><summary>SMT-LIB2 · {k.claim_ids.join(' / ')}</summary><pre>{k.z3_smt_trace}</pre></details>
 </details>})}
 <h3><Scale/> Weighted MaxSAT</h3>
 <details><summary><ChevronRight/>Source credibility</summary>
 <p>{r.maxsat.summary}</p>
 {r.maxsat.source_credibility.map(s=><p key={s.source_id}>{s.source_name} · {s.reliability_score}% retained</p>)}
 </details>
 {r.ambiguity_alerts.map((a,i)=><p key={i}>{a.source_name} · {a.note}</p>)}
 <details><summary><ChevronRight/>Case notes</summary><p>{c.summary}</p><p>{r.responsible_ai_disclaimer}</p></details>
 </div>
}
