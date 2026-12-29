/** How much of something is done. `labelledBy`: the text that says it in words. */
export function ProgressBar({
  labelledBy,
  done,
  total,
}: {
  labelledBy: string;
  done: number;
  total: number;
}) {
  return (
    <div
      role="progressbar"
      aria-labelledby={labelledBy}
      aria-valuemin={0}
      aria-valuemax={total || 1}
      aria-valuenow={done}
      className="h-2 overflow-hidden rounded-full bg-neutral-100"
    >
      <div
        className="h-full rounded-full bg-primary-600"
        style={{ inlineSize: total === 0 ? '0%' : `${(done / total) * 100}%` }}
      />
    </div>
  );
}
