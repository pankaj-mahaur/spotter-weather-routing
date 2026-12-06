import swap from './icons/phosphor/arrows-down-up-bold.svg';
import previous from './icons/phosphor/caret-left-bold.svg';
import next from './icons/phosphor/caret-right-bold.svg';
import forecast from './icons/phosphor/cloud-sun-duotone.svg';
import fit from './icons/phosphor/crosshair-simple-duotone.svg';
import destination from './icons/phosphor/flag-checkered-duotone.svg';
import origin from './icons/phosphor/map-pin-duotone.svg';
import routes from './icons/phosphor/path-duotone.svg';
import close from './icons/phosphor/x-bold.svg';

const icons = { swap, previous, next, forecast, fit, destination, origin, routes, close };

export function Icon({ name }: { name: keyof typeof icons }) {
  return <span className="ui-icon" aria-hidden="true" style={{ maskImage: `url("${icons[name]}")` }} />;
}
