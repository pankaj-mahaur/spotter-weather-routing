import { useState, type FormEvent } from 'react';
import { DepartureFields, readDeparture } from './DepartureFields';
import { Icon } from './Icon';
import { LoadWeightField, loadWeightIn } from './LoadWeightField';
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
  const [loadWeight, setLoadWeight] = useState(() => loadWeightIn(null, 'lb'));
  const [validation, setValidation] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const departure = readDeparture(fields);
    const load = loadWeight.pounds;
    const interval = Number(fields.get('interval'));
    if (origin.text.trim().length < 2 || destination.text.trim().length < 2) {
      setValidation('Enter both an origin and a destination.');
      return;
    }
    if (!departure) {
      setValidation('Choose a valid departure date and time in your local time zone.');
      return;
    }
    if (load === null || !Number.isFinite(load) || load < 0
      || (interval !== 10 && interval !== 25 && interval !== 50)) {
      setValidation('Check the load weight and checkpoint interval.');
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
      <fieldset disabled={pending} className="trip-fields">
        <div className="place-fields">
          <PlaceField label="Origin" icon="origin" placeholder="City or address" value={origin} onChange={setOrigin} />
          <PlaceField label="Destination" icon="destination" placeholder="City or address" value={destination} onChange={setDestination} />
          <button
            className="swap-button"
            type="button"
            aria-label="Swap origin and destination"
            title="Swap origin and destination"
            disabled={!origin.text && !destination.text}
            onClick={() => {
              setOrigin(destination);
              setDestination(origin);
            }}
          ><Icon name="swap" /></button>
        </div>
        <DepartureFields />
        <LoadWeightField weight={loadWeight} onChange={setLoadWeight} />
        <label className="field interval-field">
          Checkpoint interval
          <select name="interval" defaultValue="25">
            <option value="10">10 miles</option>
            <option value="25">25 miles</option>
            <option value="50">50 miles</option>
          </select>
        </label>
        <button className="plan-button" type="submit">
          {pending ? 'Planning routes…' : 'Compare routes'}
          {!pending && <Icon name="routes" />}
        </button>
        {!origin.text && !destination.text && (
          <button className="example-button" type="button" onClick={() => {
            setOrigin({ text: 'Chicago, IL' });
            setDestination({ text: 'Joliet, IL' });
            setLoadWeight(loadWeightIn(32000, loadWeight.unit));
          }}>Try Chicago → Joliet</button>
        )}
      </fieldset>
      {pending && <span className="sr-only" role="status">Planning routes and checking weather…</span>}
      {message && <p className="notice notice-error" role="alert">{message}</p>}
    </form>
  );
}
