export type ExecutionAction = "idle" | "running" | "building";

export interface BuildProgressStep {
  percent: number;
  label: string;
  dholuoLabel: string;
}

export const RUN_PROGRESS_STAGES: BuildProgressStep[] = [
  { percent: 22, label: "Lex & Parse", dholuoLabel: "Somo..." },
  { percent: 48, label: "Sema & Effects", dholuoLabel: "Rango..." },
  { percent: 74, label: "MIR & Bytecode", dholuoLabel: "Loko..." },
  { percent: 92, label: "Register VM", dholuoLabel: "Ringo..." },
];

export const BUILD_PROGRESS_STAGES: BuildProgressStep[] = [
  { percent: 20, label: "Lex & Parse", dholuoLabel: "Somo..." },
  { percent: 45, label: "Type & Ownership", dholuoLabel: "Rango..." },
  { percent: 72, label: "SSA IR Lowering", dholuoLabel: "Gero..." },
  { percent: 91, label: "Target Codegen", dholuoLabel: "Chopo..." },
];

export function getExecutionStages(action: ExecutionAction): BuildProgressStep[] {
  if (action === "running") return RUN_PROGRESS_STAGES;
  if (action === "building") return BUILD_PROGRESS_STAGES;
  return [];
}

export function getStageForTick(action: ExecutionAction, tick: number): BuildProgressStep {
  const stages = getExecutionStages(action);
  if (stages.length === 0) {
    return { percent: 0, label: "Idle", dholuoLabel: "Owe" };
  }
  const idx = Math.min(Math.max(0, tick), stages.length - 1);
  return stages[idx];
}

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}
