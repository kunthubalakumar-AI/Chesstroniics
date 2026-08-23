import * as logs from "aws-cdk-lib/aws-logs";

const SUPPORTED_DAYS: [number, logs.RetentionDays][] = [
  [7, logs.RetentionDays.ONE_WEEK],
  [14, logs.RetentionDays.TWO_WEEKS],
  [30, logs.RetentionDays.ONE_MONTH],
  [90, logs.RetentionDays.THREE_MONTHS],
  [180, logs.RetentionDays.SIX_MONTHS],
  [365, logs.RetentionDays.ONE_YEAR],
  [400, logs.RetentionDays.THIRTEEN_MONTHS],
  [545, logs.RetentionDays.EIGHTEEN_MONTHS],
  [731, logs.RetentionDays.TWO_YEARS],
  [1827, logs.RetentionDays.FIVE_YEARS],
  [3653, logs.RetentionDays.TEN_YEARS],
];

/** Maps an approximate day count (StageConfig.logRetentionDays) onto the nearest logs.RetentionDays enum step. */
export function nearestLogRetentionDays(days: number): logs.RetentionDays {
  return SUPPORTED_DAYS.reduce((closest, [step, value]) =>
    Math.abs(step - days) < Math.abs(closest[0] - days) ? [step, value] : closest
  )[1];
}
