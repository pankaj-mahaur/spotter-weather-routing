import { Map, NavigationControl } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

export function TripMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;

    let map: Map;
    try {
      map = new Map({
        container: containerRef.current,
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [-98.5, 39.8],
        zoom: 3.4,
        renderWorldCopies: false,
      });
    } catch {
      setLoadFailed(true);
      return;
    }

    const showLoadError = () => setLoadFailed(true);
    map.on('error', showLoadError);
    map.once('load', () => {
      map.off('error', showLoadError);
      setLoadFailed(false);
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    return () => map.remove();
  }, []);

  return (
    <section className="map-panel" aria-label="Trip map">
      <div ref={containerRef} className="map-container" />
      {loadFailed && <p className="map-message" role="status">Map could not load.</p>}
    </section>
  );
}
