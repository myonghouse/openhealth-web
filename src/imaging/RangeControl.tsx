export function RangeControl({
  label,
  value,
  min,
  max,
  onValueChange,
  output = value,
  accessibleLabel = label,
  step = 1,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onValueChange: (v: number) => void;
  output?: string | number;
  accessibleLabel?: string;
}) {
  return (
    <label className="iv-range">
      <span>
        {label}
        <output>{output}</output>
      </span>
      <input
        aria-label={accessibleLabel}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onValueChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
