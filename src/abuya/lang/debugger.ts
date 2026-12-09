import type { AbuyaBytecodeModule } from "./codegen.js";
import type { EffectKind } from "./spec.js";
import { RegisterVm, type VmExecutionResult, type VmStepSnapshot } from "./vm.js";

export interface Breakpoint {
  fnName: string;
  ip: number;
}

export interface ProfileReport {
  totalSteps: number;
  instructionsByOpcode: Record<string, number>;
  stepsByFunction: Record<string, number>;
  callCounts: Record<string, number>;
  dropCount: number;
  peakLiveBytes: number;
  snapshotsCaptured: number;
}

export class AbuyaDebuggerProfiler {
  private breakpoints: Breakpoint[] = [];
  private snapshots: VmStepSnapshot[] = [];
  private opCounts = new Map<string, number>();
  private fnSteps = new Map<string, number>();
  private callCounts = new Map<string, number>();
  private dropCount = 0;

  addBreakpoint(fnName: string, ip: number): void {
    if (!this.breakpoints.some((b) => b.fnName === fnName && b.ip === ip)) {
      this.breakpoints.push({ fnName, ip });
    }
  }

  clearBreakpoints(): void {
    this.breakpoints = [];
  }

  runWithTrace(
    mod: AbuyaBytecodeModule,
    options?: { capabilities?: EffectKind[]; maxSteps?: number; captureSnapshots?: boolean; maxSnapshots?: number },
  ): { execution: VmExecutionResult; profile: ProfileReport; snapshots: VmStepSnapshot[]; truncated?: boolean } {
    this.snapshots = [];
    this.opCounts.clear();
    this.fnSteps.clear();
    this.callCounts.clear();
    this.dropCount = 0;

    const capture = options?.captureSnapshots ?? true;
    const maxSnaps = options?.maxSnapshots ?? 1000;
    let truncated = false;
    const vm = new RegisterVm(mod, { capabilities: options?.capabilities });

    const execution = vm.run({
      capabilities: options?.capabilities,
      maxSteps: options?.maxSteps ?? 100_000,
      traceHook: {
        onStep: (snap) => {
          this.opCounts.set(snap.op.op, (this.opCounts.get(snap.op.op) ?? 0) + 1);
          this.fnSteps.set(snap.fnName, (this.fnSteps.get(snap.fnName) ?? 0) + 1);
          if (capture) {
            if (this.snapshots.length < maxSnaps) {
              this.snapshots.push(snap);
            } else {
              truncated = true;
            }
          }
          const hit = this.breakpoints.some((b) => b.fnName === snap.fnName && b.ip === snap.ip);
          if (hit) return false;
        },
        onDrop: () => {
          this.dropCount += 1;
        },
        onCall: (callee) => {
          this.callCounts.set(callee, (this.callCounts.get(callee) ?? 0) + 1);
        },
      },
    });

    const profile: ProfileReport = {
      totalSteps: execution.stepsExecuted,
      instructionsByOpcode: Object.fromEntries(this.opCounts.entries()),
      stepsByFunction: Object.fromEntries(this.fnSteps.entries()),
      callCounts: Object.fromEntries(this.callCounts.entries()),
      dropCount: this.dropCount,
      peakLiveBytes: execution.memory.peakBytes,
      snapshotsCaptured: this.snapshots.length,
    };

    return { execution, profile, snapshots: [...this.snapshots], truncated };
  }

  getSnapshotAt(step1Based: number): VmStepSnapshot | undefined {
    return this.snapshots.find((s) => s.step === step1Based);
  }
}
