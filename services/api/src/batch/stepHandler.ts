import "dotenv/config";
import { stepValidate, stepAggregate, stepCalculate, stepReconcile, stepGenerateAndDeliverReports, stepNotifyGeneratedSettlements, type BatchContext } from "./nightlyBatch";

type StepName = "VALIDATE" | "AGGREGATE" | "CALCULATE" | "RECONCILE" | "GENERATE_AND_DELIVER_REPORTS" | "NOTIFY";

interface StepEvent {
  step: StepName;
  context: BatchContext;
}

/**
 * Lambda entrypoint for one Step Functions task state (see infra/lib/workflow-stack.ts and
 * docs/sequences.md #3). Each state invokes this same Lambda with a different `step` name and
 * passes the accumulated BatchContext forward as state, so context (exceptions found, settlements
 * generated) threads through the whole state machine exactly like it does in the single-process
 * `runNightlyBatch` CLI path used for local development.
 */
export async function handler(event: StepEvent): Promise<BatchContext> {
  const ctx = event.context;
  // EventBridge Scheduler triggers this state machine with a static input (it cannot interpolate
  // "today" at schedule-authoring time), so the first step fills in businessDate from the Lambda's
  // actual invocation time if the caller didn't supply one.
  if (!ctx.businessDate) ctx.businessDate = new Date().toISOString().slice(0, 10);
  if (!ctx.exceptions) ctx.exceptions = [];
  if (!ctx.settlementsGenerated) ctx.settlementsGenerated = [];

  switch (event.step) {
    case "VALIDATE":
      await stepValidate(ctx);
      return ctx;
    case "AGGREGATE": {
      const withRevenue = await stepAggregate(ctx);
      return { ...ctx, aggregated: withRevenue } as BatchContext & { aggregated: unknown };
    }
    case "CALCULATE": {
      const withRevenue = (ctx as unknown as { aggregated: { franchiseId: string }[] }).aggregated ?? [];
      await stepCalculate(ctx, withRevenue);
      return ctx;
    }
    case "RECONCILE":
      await stepReconcile();
      return ctx;
    case "GENERATE_AND_DELIVER_REPORTS":
      await stepGenerateAndDeliverReports(ctx);
      return ctx;
    case "NOTIFY":
      await stepNotifyGeneratedSettlements(ctx);
      return ctx;
    default:
      throw new Error(`Unknown batch step: ${event.step}`);
  }
}
