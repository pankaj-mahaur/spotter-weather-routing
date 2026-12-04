import { useState, type FormEvent } from 'react';
import { PlaceField } from './PlaceField';
import type { PlaceInput, PlanRequest } from './routing';

function placeValue(input: PlaceInput) {
  return input.place ? { lat: input.place.lat, lng: input.place.lng } : input.text.trim();
}

interface Props {
  pending: boolean;
  error: Error | null;
  onPlan: (trip: PlanRequest) => void;
}

export function TripForm({ pending, error, onPlan }: Props) {
  const [origin, setOrigin] = useState<PlaceInput>({ text: '' });
  const [destination, setDestination] = useState<PlaceInput>({ text: '' });
  const [validation, setValidation] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const departure = new Date(String(fields.get('departure') ?? ''));
    const load = Number(fields.get('load'));
    const interval = Number(fields.get('interval'));
    if (origin.text.trim().length < 2 || destination.text.trim().length < 2) {
      setValidation('Enter both an origin and a destination.');
      return;
    }
    if (!Number.isFinite(departure.getTime()) || !Number.isFinite(load) || load < 0
      || (interval !== 10 && interval !== 25 && interval !== 50)) {
      setValidation('Check the departure time, load weight, and interval.');
      return;
    }
    setValidation('');
    onPlan({
      origin: placeValue(origin),
      destination: placeValue(destination),
      departure_iso: departure.toISOString(),
      load_lb: load,
      interval_miles: interval,
    });
  }

  const message = validation || error?.message;

  return (
    <form className="trip-form" aria-label="Trip details" onSubmit={submit}>
      <fieldset disabled={pending} className="grid gap-4">
        <PlaceField label="Origin" placeholder="e.g. Chicago, IL" value={origin} onChange={setOrigin} />
        <PlaceField label="Destination" placeholder="e.g. Joliet, IL" value={destination} onChange={setDestination} />
        <label className="field">
          Departure date and time
          <input type="datetime-local" name="departure" required />
        </label>
        <div className="form-pair">
          <label className="field">
            Load weight (lb)
            <input type="number" name="load" min="0" step="any" placeholder="30,000" required />
          </label>
          <label className="field">
            Checkpoint interval
            <select name="interval" defaultValue="25">
              <option value="10">10 miles</option>
              <option value="25">25 miles</option>
              <option value="50">50 miles</option>
            </select>
          </label>
        </div>
        <button className="plan-button" type="submit">
          {pending ? 'Planning routes…' : 'Compare routes'}
        </button>
      </fieldset>
      {pending && <span className="sr-only" role="status">Planning routes and checking weather…</span>}
      {message && <p className="notice notice-error" role="alert">{message}</p>}
    </form>
  );
}
