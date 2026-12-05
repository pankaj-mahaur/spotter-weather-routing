import { skipToken, useQuery } from '@tanstack/react-query';
import type {
  HeatmapLayer as DeckHeatmapLayer, MapLibreOverlay, PathLayer as DeckPathLayer,
  ScatterplotLayer as DeckScatterplotLayer,
} from 'deck.gl';
import { LngLatBounds, Map, NavigationControl } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ForecastControls } from './ForecastControls';
import { RiskLabel } from './RouteResults';
import {
  formatEta, formatMiles, getCorridorForecast, riskColors, riskLabels, routeColor, routeLabel,
  type Plan, type PlottedCheckpoint, type Route,
} from './routing';

interface HeatmapPoint {
  coordinate: [number, number];
  weight: number;
}

const heatmapColors = [
  riskColors.low, riskColors.low, riskColors.moderate, riskColors.high, riskColors.severe, riskColors.no_travel,
];

function gridStep(grid: [number, number][], axis: 0 | 1) {
  const values = [...new Set(grid.map((point) => point[axis]))].sort((a, b) => a - b);
  return values.length < 2 ? 0 : Math.min(...values.slice(1).map((value, index) => value - values[index]));
}

interface Props {
  plan: Plan | undefined;
  planning: boolean;
  activeId: string;
  selectedPoint: PlottedCheckpoint | null;
  onSelectPoint: (point: PlottedCheckpoint) => void;
  onClosePoint: () => void;
}

function CheckpointDetails({ point, onClose }: { point: PlottedCheckpoint; onClose: () => void }) {
  const { checkpoint } = point;
  return (
    <section className="checkpoint-card" aria-label="Checkpoint details">
      <button type="button" className="checkpoint-close" onClick={onClose} aria-label="Close checkpoint details">×</button>
      <h3>{routeLabel(point.routeId)} · {formatMiles(checkpoint.mile)}</h3>
      <RiskLabel level={checkpoint.level} />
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

export function TripMap({ plan, planning, activeId, selectedPoint, onSelectPoint, onClosePoint }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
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
  const [heatRadius, setHeatRadius] = useState(52);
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

  const heatPoints = useMemo<HeatmapPoint[]>(() => {
    if (!frame || !grid || !showHeatmap) return [];
    return grid.flatMap((coordinate, index) => {
      const risk = frame.risk[index];
      return risk === null || risk === undefined ? [] : [{ coordinate, weight: risk + 1 }];
    });
  }, [frame, grid, showHeatmap]);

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
      setMap(map);
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    return () => map.remove();
  }, []);

  useEffect(() => {
    if (!map || !needsOverlay || renderer) return;
    let current = true;
    setOverlayFailed(false);
    void import('deck.gl').then(({ MapLibreOverlay, PathLayer, ScatterplotLayer, HeatmapLayer }) => {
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
    if (!map || !grid) return;
    const longitudeStep = gridStep(grid, 0);
    const latitudeStep = gridStep(grid, 1);
    const updateRadius = () => {
      const { lng, lat } = map.getCenter();
      const center = map.project([lng, lat]);
      const nearbyColumn = map.project([lng + longitudeStep, lat]);
      const nearbyRow = map.project([lng, lat + (lat > 0 ? -latitudeStep : latitudeStep)]);
      const cellWidth = center.dist(nearbyColumn);
      const cellHeight = center.dist(nearbyRow);
      setHeatRadius(Math.round(Math.min(170, Math.max(40, 1.45 * Math.max(cellWidth, cellHeight)))));
    };

    updateRadius();
    map.on('moveend', updateRadius);
    map.on('resize', updateRadius);
    return () => {
      map.off('moveend', updateRadius);
      map.off('resize', updateRadius);
    };
  }, [map, grid]);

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
  }, [renderer, plan, paths, checkpoints, activeId, selectedPoint, onSelectPoint]);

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
      colorRange: heatmapColors,
      opacity: 0.45,
      radiusPixels: heatRadius,
      weightsTextureSize: 512,
      debounceTimeout: 120,
    }), ...routeLayers] : routeLayers;

    overlay.setProps({
      layers,
      getTooltip: ({ object, layer }) => {
        if (!object || layer?.id !== 'truck-route-checkpoints') return null;
        const point = object as PlottedCheckpoint;
        if (selectedPoint?.routeId === point.routeId && selectedPoint.checkpoint === point.checkpoint) return null;
        const { routeId, checkpoint } = point;
        return `${routeLabel(routeId)} · ${formatMiles(checkpoint.mile)}\n${riskLabels[checkpoint.level ?? 'unknown']} · ETA ${formatEta(checkpoint.eta)}`;
      },
    });
  }, [renderer, routeLayers, heatPoints, heatRadius, selectedPoint]);

  useEffect(() => {
    if (!map || routes.length === 0) return;
    const bounds = new LngLatBounds();
    for (const route of routes) {
      for (const coordinate of route.geometry.coordinates) bounds.extend(coordinate);
    }
    if (bounds.isEmpty()) return;

    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550;
    map.fitBounds(bounds, {
      padding: { top: 130, right: 42, bottom: 118, left: 42 }, maxZoom: 12, duration,
    });
  }, [map, routes]);

  useEffect(() => {
    if (!map || !selectedPoint) return;
    const { lng, lat } = selectedPoint.checkpoint;
    if (!map.getBounds().contains([lng, lat])) map.panTo([lng, lat]);
  }, [map, selectedPoint]);

  return (
    <section id="trip-map" className="map-panel" aria-label="Trip map" tabIndex={-1}>
      <div ref={containerRef} className="map-container" />
      <div className="map-overlays">
        {loadFailed && <p className="map-message" role="status">Map could not load.</p>}
        {overlayFailed && <p className="map-message" role="status">Map routes could not be drawn.</p>}
        {plan && map && !renderer && !overlayFailed && <p className="map-message" role="status">Drawing routes…</p>}
        {corridorId && (
          <ForecastControls
            frame={frame} hour={hour} showHeatmap={showHeatmap}
            loading={forecast.isFetching} error={forecast.error}
            onHour={(value) => setSelection({ id: corridorId, hour: value })}
            onToggle={setShowHeatmap}
            onRetry={() => { void forecast.refetch(); }}
          />
        )}
        {selectedPoint && <CheckpointDetails point={selectedPoint} onClose={onClosePoint} />}
      </div>
      {plan && renderer && !loadFailed && (
        <div className="risk-legend" aria-label="Weather risk legend">
          <strong>{frame && showHeatmap ? 'Weather risk' : 'Checkpoint risk'}</strong>
          <ul>
            <li><RiskLabel level="low" /></li>
            <li><RiskLabel level="moderate" /></li>
            <li><RiskLabel level="high" /></li>
            <li><RiskLabel level="severe" /></li>
            <li><RiskLabel level="no_travel" /></li>
            {plan.routes.some((route) => !route.summary.forecast_complete) && <li><RiskLabel level={null} /></li>}
          </ul>
        </div>
      )}
    </section>
  );
}
