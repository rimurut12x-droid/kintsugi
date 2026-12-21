export type PipelineVerdict = "fixed" | "not_fixed" | "no_repro" | "infra";
export type ScoredVerdict = PipelineVerdict | "fixed_wrong";

// A backtest "fixed" must also pass the maintainers' own regression test, which the agent never saw.
// hiddenPass is undefined when the hidden tests did not run.
export function scoredVerdict(pipeline: PipelineVerdict, hiddenPass: boolean | undefined): ScoredVerdict {
  if (pipeline !== "fixed") return pipeline;
  if (hiddenPass === undefined) return "infra";
  return hiddenPass ? "fixed" : "fixed_wrong";
}

export type Score = { total: number; fixed: number; fixedWrong: number; notFixed: number; noRepro: number; infra: number };

export function score(rows: { verdict: string }[]): Score {
  const n = (v: string) => rows.filter((r) => r.verdict === v).length;
  return {
    total: rows.length,
    fixed: n("fixed"),
    fixedWrong: n("fixed_wrong"),
    notFixed: n("not_fixed"),
    noRepro: n("no_repro"),
    infra: n("infra"),
  };
}
