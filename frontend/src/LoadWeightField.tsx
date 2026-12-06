type WeightUnit = 'lb' | 'kg';

const kilogramsPerPound = 0.45359237;

interface LoadWeight {
  unit: WeightUnit;
  value: string;
  pounds: number | null;
}

export function loadWeightIn(pounds: number | null, unit: WeightUnit): LoadWeight {
  if (pounds === null) return { unit, pounds, value: '' };
  const amount = unit === 'kg' ? pounds * kilogramsPerPound : pounds;
  const rounded = Math.abs(amount) < 0.01 ? amount.toPrecision(3) : amount.toFixed(2);
  return { unit, pounds, value: String(Number(rounded)) };
}

interface Props {
  weight: LoadWeight;
  onChange: (weight: LoadWeight) => void;
}

export function LoadWeightField({ weight, onChange }: Props) {
  const { unit, value, pounds } = weight;

  return (
    <div className="field">
      <label htmlFor="trip-load">Load weight <span className="sr-only">({unit})</span></label>
      <div className="load-entry">
        <input id="trip-load" type="number" name="load" min="0" step="any" inputMode="decimal"
          placeholder={unit === 'kg' ? 'e.g. 14,500' : 'e.g. 32,000'} value={value} required
          onChange={(event) => {
            const input = event.currentTarget.value;
            const amount = Number(input);
            // Strip floating-point noise so exact weight thresholds survive a unit conversion.
            const converted = unit === 'kg' ? Number((amount / kilogramsPerPound).toPrecision(15)) : amount;
            onChange({ unit, value: input, pounds: input === '' ? null : converted });
          }} />
        <div className="weight-units" role="group" aria-label="Weight unit">
          <button type="button" aria-label="Pounds (LB)" aria-pressed={unit === 'lb'}
            onClick={() => { if (unit !== 'lb') onChange(loadWeightIn(pounds, 'lb')); }}>LB</button>
          <button type="button" aria-label="Kilograms (KG)" aria-pressed={unit === 'kg'}
            onClick={() => { if (unit !== 'kg') onChange(loadWeightIn(pounds, 'kg')); }}>KG</button>
        </div>
      </div>
    </div>
  );
}
