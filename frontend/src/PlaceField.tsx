import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { suggestPlaces, type Place, type PlaceInput } from './routing';

interface Props {
  label: string;
  placeholder: string;
  value: PlaceInput;
  onChange: (value: PlaceInput) => void;
}

export function PlaceField({ label, placeholder, value, onChange }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [debounced, setDebounced] = useState('');
  const query = value.text.trim();
  const canSuggest = open && !value.place && query.length >= 2;

  useEffect(() => {
    if (!canSuggest) return;
    const timer = window.setTimeout(() => setDebounced(query), 300);
    return () => window.clearTimeout(timer);
  }, [canSuggest, query]);

  const suggestions = useQuery({
    queryKey: ['geocode', debounced],
    queryFn: ({ signal }) => suggestPlaces(debounced, signal),
    enabled: canSuggest && debounced === query,
    staleTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const places = canSuggest && debounced === query ? suggestions.data ?? [] : [];
  const expanded = places.length > 0;
  const activePlace = places[active];

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function choose(place: Place) {
    onChange({ text: place.label, place });
    close();
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && activePlace) {
      event.preventDefault();
      choose(activePlace);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setOpen(true);
      if (!expanded) return;
      event.preventDefault();
      const last = places.length - 1;
      setActive((index) => event.key === 'ArrowDown'
        ? (index >= last ? 0 : index + 1)
        : (index <= 0 ? last : index - 1));
    }
  }

  return (
    <div className="field relative">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? `${id}-suggestions` : undefined}
        aria-activedescendant={activePlace ? `${id}-place-${active}` : undefined}
        value={value.text}
        maxLength={200}
        minLength={2}
        required
        placeholder={placeholder}
        onBlur={close}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKey}
        onChange={(event) => {
          onChange({ text: event.currentTarget.value });
          setActive(-1);
          setOpen(true);
        }}
      />
      {expanded && (
        <ul className="suggestions" id={`${id}-suggestions`} role="listbox" aria-label={`${label} suggestions`}>
          {places.map((place, index) => (
            <li
              id={`${id}-place-${index}`}
              key={`${place.label}:${place.lng}:${place.lat}:${index}`}
              role="option"
              aria-selected={active === index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(place)}
            >
              {place.label}
            </li>
          ))}
        </ul>
      )}
      {canSuggest && debounced === query && (
        <span className="sr-only" role="status">
          {suggestions.isFetching && 'Finding places…'}
          {suggestions.isError && 'Suggestions unavailable. You can enter a place directly.'}
          {suggestions.isSuccess && `${places.length} suggestions available.`}
        </span>
      )}
    </div>
  );
}
