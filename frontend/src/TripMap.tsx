import type { HeatmapLayer as DeckHeatmapLayer } from '@deck.gl/aggregation-layers';
import type { PathLayer as DeckPathLayer, ScatterplotLayer as DeckScatterplotLayer } from '@deck.gl/layers';
import type { MapLibreOverlay } from '@deck.gl/maplibre';
import { skipToken, useQuery } from '@tanstack/react-query';
import { LngLatBounds, Map, NavigationControl } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ForecastControls } from './ForecastControls';
import { Icon } from './Icon';
import { RiskLabel } from './RouteResults';
import { forecastGridStep, forecastRamp, forecastSamples } from './forecastMap';
import {
  formatDuration, formatEta, formatMiles, getCorridorForecast, riskColors, riskLabels, routeColor, routeLabel,
  type Plan, type PlottedCheckpoint, type Route,
} from './routing';

interface HeatmapPoint {
  coordinate: [number, number];
  weight: number;
}

interface Props {
  plan: Plan | undefined;
  planning: boolean;
  showComparisonLink: boolean;
  activeId: string;
  selectedPoint: PlottedCheckpoint | null;
  onSelectRoute: (id: string) => void;
  onSelectPoint: (point: PlottedCheckpoint) => void;
  onClosePoint: () => void;
}

function CheckpointDetails({ point, onClose }: { point: PlottedCheckpoint; onClose: () => void }) {
  const { checkpoint } = point;
  return (
    <section className="checkpoint-card" aria-label="Checkpoint details">
      <button type="button" className="checkpoint-close" onClick={onClose} aria-label="Close checkpoint details"><Icon name="close" /></button>
      <div className="checkpoint-heading">
        <h3>{routeLabel(point.routeId)} · {formatMiles(checkpoint.mile)}</h3>
        <RiskLabel level={checkpoint.level} />
      </div>
      <p>ETA <time dateTime={checkpoint.eta}>{formatEta(checkpoint.eta)}</time></p>
      {checkpoint.wind_mph !== null && (
        <dl className="checkpoint-weather">
          <div><dt>Wind</dt><dd>{checkpoint.wind_mph.toFixed(1)} mph</dd></div>
          <div><dt>Rain</dt><dd>{checkpoint.rain_in_hr?.toFixed(2)} in/hr</dd></div>
          <div><dt>Snow</dt><dd>{checkpoint.snow_in_hr?.toFixed(2)} in/hr</dd></div>
        </dl>
      )}
    </section>
  );
}

export function TripMap({
  plan, planning, showComparisonLink, activeId, selectedPoint, onSelectRoute, onSelectPoint, onClosePoint,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInfoRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Map>();
  const [renderer, setRenderer] = useState<{
    overlay: MapLibreOverlay;
    PathLayer: typeof DeckPathLayer;
    ScatterplotLayer: typeof DeckScatterplotLayer;
    HeatmapLayer: typeof DeckHeatmapLayer;
  }>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [overlayFailed, setOverlayFailed] = useState(false);
  const needsOverlay = planning || Boolean(plan);
  const corridorId = plan?.corridor_id;
  const [selection, setSelection] = useState<{ id: string; hour: number }>();
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [heatStyle, setHeatStyle] = useState({ radius: 36, divisions: 3 });
  const hour = selection && selection.id === corridorId ? selection.hour : 0;
  const forecast = useQuery({
    queryKey: ['corridor-forecast', corridorId],
    queryFn: corridorId ? ({ signal }) => getCorridorForecast(corridorId, signal) : skipToken,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const frame = forecast.data?.frames[hour];
  const grid = forecast.data?.grid;
  const cellStep = useMemo<[number, number] | undefined>(() => grid && [
    forecastGridStep(grid, 0), forecastGridStep(grid, 1),
  ], [grid]);
  const samples = useMemo(() => grid && cellStep ? forecastSamples(grid, cellStep, heatStyle.divisions) : [], [
    grid, cellStep, heatStyle.divisions,
  ]);

  const heatPoints = useMemo<HeatmapPoint[]>(() => {
    if (!frame || !showHeatmap) return [];
    return samples.flatMap((coordinates, index) => {
      const risk = frame.risk[index];
      return risk === null || risk === undefined ? [] : coordinates.map((coordinate) => ({ coordinate, weight: risk + 1 }));
    });
  }, [frame, samples, showHeatmap]);

  useEffect(() => {
    if (!containerRef.current) return;

    let map: Map;
    try {
      map = new Map({
        container: containerRef.current,
        style: 'https://tiles.openfreemap.org/styles/positron',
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
      if (map.getLayer('water')) map.setPaintProperty('water', 'fill-color', '#c1d7e1');
      setLoadFailed(false);
      setMap(map);
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    return () => map.remove();
  }, []);

  useEffect(() => {
    if (!map || !needsOverlay || renderer) return;
    let current = true;
    setOverlayFailed(false);
    void import('./mapLayers').then(({ MapLibreOverlay, PathLayer, ScatterplotLayer, HeatmapLayer }) => {
      if (!current) return;
      const overlay = new MapLibreOverlay({ layers: [], interleaved: false });
      map.addControl(overlay);
      setRenderer({ overlay, PathLayer, ScatterplotLayer, HeatmapLayer });
    }).catch(() => {
      if (current) setOverlayFailed(true);
    });
    return () => { current = false; };
  }, [map, needsOverlay, renderer]);

  useEffect(() => {
    if (!map || !cellStep) return;
    const [longitudeStep, latitudeStep] = cellStep;
    const updateRadius = () => {
      const { lng, lat } = map.getCenter();
      const center = map.project([lng, lat]);
      const nearbyColumn = map.project([lng + longitudeStep, lat]);
      const nearbyRow = map.project([lng, lat + (lat > 0 ? -latitudeStep : latitudeStep)]);
      const cellWidth = center.dist(nearbyColumn);
      const cellHeight = center.dist(nearbyRow);
      const cellSize = Math.max(cellWidth, cellHeight);
      const radius = Math.round(Math.min(180, Math.max(14, cellSize)));
      const divisions = cellSize < 9 ? 1 : cellSize < 20 ? 2 : 4;
      setHeatStyle((previous) => previous.radius === radius && previous.divisions === divisions
        ? previous : { radius, divisions });
    };

    updateRadius();
    map.on('moveend', updateRadius);
    map.on('resize', updateRadius);
    return () => {
      map.off('moveend', updateRadius);
      map.off('resize', updateRadius);
    };
  }, [map, cellStep]);

  const routes = useMemo(() => plan?.routes ?? [], [plan]);
  const paths = useMemo(() => {
    const priority = (route: Route) => route.id === plan?.recommended_route_id ? 2 : Number(route.id === activeId);
    return [...routes].sort((a, b) => priority(a) - priority(b));
  }, [routes, plan?.recommended_route_id, activeId]);
  const checkpoints = useMemo(() => {
    const plotted = paths.flatMap((route) => route.checkpoints.map((checkpoint) => ({ routeId: route.id, checkpoint })));
    return plotted.sort((a, b) => Number(a.routeId === activeId) - Number(b.routeId === activeId));
  }, [paths, activeId]);

  const routeLayers = useMemo(() => {
    if (!renderer || !plan) return [];
    const { PathLayer, ScatterplotLayer } = renderer;

    const recommended = plan.recommended_route_id;
    const isSelected = (point: PlottedCheckpoint) => selectedPoint?.routeId === point.routeId
      && selectedPoint.checkpoint === point.checkpoint;

    const pathWidth = (route: Route) => {
      if (route.id === recommended) return 6;
      const remainingAlternates = paths.slice(paths.indexOf(route) + 1).filter((path) => path.id !== recommended);
      return 3.5 + remainingAlternates.length * 3;
    };

    return [
      new PathLayer<Route>({
        id: 'truck-route-outline', data: paths,
        getPath: (route) => route.geometry.coordinates,
        getColor: [255, 255, 255, 225],
        getWidth: (route) => pathWidth(route) + 2,
        widthUnits: 'pixels', jointRounded: true, capRounded: true,
        wrapLongitude: true,
      }),
      new PathLayer<Route>({
        id: 'truck-route-lines', data: paths,
        getPath: (route) => route.geometry.coordinates,
        getColor: (route) => [...routeColor(plan, route.id), route.id === recommended ? 255 : 205],
        getWidth: pathWidth,
        widthUnits: 'pixels', jointRounded: true, capRounded: true,
        wrapLongitude: true,
        pickable: true,
        onClick: ({ object }) => {
          if (!object) return false;
          onSelectRoute(object.id);
          return true;
        },
      }),
      new ScatterplotLayer<PlottedCheckpoint>({
        id: 'truck-route-checkpoints', data: checkpoints,
        getPosition: ({ checkpoint }) => [checkpoint.lng, checkpoint.lat],
        getFillColor: ({ checkpoint }) => riskColors[checkpoint.level ?? 'unknown'],
        getLineColor: (point) => isSelected(point) ? [20, 40, 44] : [255, 255, 255],
        getRadius: (point) => isSelected(point) ? 9 : point.routeId === activeId ? 6 : 4.5,
        radiusUnits: 'pixels', stroked: true, getLineWidth: 2, lineWidthUnits: 'pixels',
        pickable: true,
        onClick: ({ object }) => {
          if (!object) return false;
          onSelectPoint(object);
          return true;
        },
        updateTriggers: { getRadius: [activeId, selectedPoint], getLineColor: selectedPoint },
      }),
    ];
  }, [renderer, plan, paths, checkpoints, activeId, selectedPoint, onSelectRoute, onSelectPoint]);

  useEffect(() => {
    if (!renderer) return;
    const { overlay, HeatmapLayer } = renderer;
    const layers = heatPoints.length > 0 ? [new HeatmapLayer<HeatmapPoint>({
      id: 'corridor-forecast-heatmap',
      data: heatPoints,
      getPosition: (point) => point.coordinate,
      getWeight: (point) => point.weight,
      aggregation: 'MEAN',
      colorDomain: [1, 5],
      colorRange: forecastRamp,
      opacity: 0.72,
      radiusPixels: heatStyle.radius,
      weightsTextureSize: 512,
      debounceTimeout: 120,
    }), ...routeLayers] : routeLayers;

    overlay.setProps({
      layers,
      getTooltip: ({ object, layer }) => {
        if (!object) return null;
        if (layer?.id === 'truck-route-lines') {
          const route = object as Route;
          return `${routeLabel(route.id)} · ${formatDuration(route.summary.duration_seconds)} · ${formatMiles(route.summary.distance_miles)}`;
        }
        if (layer?.id !== 'truck-route-checkpoints') return null;
        const point = object as PlottedCheckpoint;
        if (selectedPoint?.routeId === point.routeId && selectedPoint.checkpoint === point.checkpoint) return null;
        const { routeId, checkpoint } = point;
        return `${routeLabel(routeId)} · ${formatMiles(checkpoint.mile)}\n${riskLabels[checkpoint.level ?? 'unknown']} · ETA ${formatEta(checkpoint.eta)}`;
      },
    });
  }, [renderer, routeLayers, heatPoints, heatStyle.radius, selectedPoint]);

  const fitRoutes = useCallback(() => {
    if (!map || routes.length === 0) return;
    const bounds = new LngLatBounds();
    for (const route of routes) {
      for (const coordinate of route.geometry.coordinates) bounds.extend(coordinate);
    }
    if (bounds.isEmpty()) return;

    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550;
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    const canvas = map.getContainer().getBoundingClientRect();
    const dock = mapInfoRef.current?.getBoundingClientRect();
    const dockPadding = dock && dock.height > 0 ? canvas.bottom - dock.top + 10 : 56;
    map.fitBounds(bounds, {
      padding: {
        top: 56,
        right: mobile ? 24 : 44,
        bottom: Math.min(245, Math.round(canvas.height * 0.42), mobile ? dockPadding : Infinity),
        left: mobile ? 24 : 44,
      },
      maxZoom: 12, duration,
    });
  }, [map, routes]);

  useEffect(fitRoutes, [fitRoutes]);

  useEffect(() => {
    if (!map || !selectedPoint) return;
    const { lng, lat } = selectedPoint.checkpoint;
    if (!map.getBounds().contains([lng, lat])) map.panTo([lng, lat]);
  }, [map, selectedPoint]);

  return (
    <section id="trip-map" className="map-panel" aria-label="Trip map" tabIndex={-1}>
      <div ref={containerRef} className="map-container" />
      <div className="map-overlays">
        {showComparisonLink && (
          <a className="panel-action map-comparison-link" href="#route-comparison" aria-label="Route comparison">
            <Icon name="routes" />Routes
          </a>
        )}
        {!map && !loadFailed && <p className="map-message" role="status">Loading map…</p>}
        {loadFailed && <p className="map-message" role="status">Map could not load.</p>}
        {overlayFailed && <p className="map-message" role="status">Map routes could not be drawn.</p>}
        {plan && map && !renderer && !overlayFailed && <p className="map-message" role="status">Drawing routes…</p>}
      </div>
      {plan && map && <button type="button" className="fit-map-button" onClick={fitRoutes}><Icon name="fit" />Fit routes</button>}
      <div className="map-info" ref={mapInfoRef}>
        {selectedPoint && (
          <div className="map-checkpoint">
            <CheckpointDetails point={selectedPoint} onClose={onClosePoint} />
          </div>
        )}
        {corridorId && (
          <div className="map-forecast">
            <ForecastControls
              frame={frame} hour={hour} showHeatmap={showHeatmap}
              checkpointOpen={Boolean(selectedPoint)} onExpand={onClosePoint}
              loading={forecast.isFetching} error={forecast.error}
              onHour={(value) => setSelection({ id: corridorId, hour: value })}
              onToggle={setShowHeatmap}
              onRetry={() => { void forecast.refetch(); }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
