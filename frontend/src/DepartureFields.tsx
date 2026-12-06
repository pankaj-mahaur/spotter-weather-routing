import { useState } from 'react';

function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function readDeparture(fields: FormData) {
  const input = `${fields.get('departure-date') ?? ''}T${fields.get('departure-time') ?? ''}`;
  const departure = new Date(input);
  return Number.isFinite(departure.getTime()) && localDateTime(departure) === input ? departure : null;
}

function nextDeparture() {
  const now = new Date();
  now.setHours(now.getHours() + 1, 0, 0, 0);
  return localDateTime(now).split('T');
}

function localDay(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return localDateTime(date).slice(0, 10);
}

export function DepartureFields() {
  const [[initialDate, initialTime]] = useState(nextDeparture);
  const [date, setDate] = useState(initialDate);

  return (
    <div className="departure-fields" role="group" aria-labelledby="departure-heading">
      <div className="field-heading">
        <p className="departure-heading" id="departure-heading">Departure <span>Local time</span></p>
        <div className="departure-presets">
          <button type="button" aria-pressed={date === localDay(0)} onClick={() => setDate(localDay(0))}>Today</button>
          <button type="button" aria-pressed={date === localDay(1)} onClick={() => setDate(localDay(1))}>Tomorrow</button>
        </div>
      </div>
      <div className="departure-pair">
        <label className="field">
          Date
          <input type="date" name="departure-date" value={date} onChange={(event) => setDate(event.currentTarget.value)} required />
        </label>
        <label className="field">
          Time
          <input type="time" name="departure-time" defaultValue={initialTime} required />
        </label>
      </div>
    </div>
  );
}
