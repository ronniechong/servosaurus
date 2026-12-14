import {
  GeoJSONSource,
  Map as MaplibreMap,
  MapLayerMouseEvent,
  Marker,
  NavigationControl,
} from 'maplibre-gl';
import { useCallback, useEffect, useRef } from 'react';
import { config } from '../config';
import type { Station } from '../data/types';
import { createPriceColourScale, priceColourHex } from '../domain/colour';
import type { Coordinates } from '../domain/distance';
import { priceForFuel } from '../domain/filter';

interface FuelMapProps {
  stations: Station[];
  fuelType: string;
  center: Coordinates;
  zoom?: number;
  selectedId: string | null;
  userLocation: Coordinates | null;
  onSelect: (stationId: string) => void;
  onViewChange: (center: Coordinates) => void;
}

function stationFeatures(
  stations: Station[],
  fuelType: string,
  visiblePrices: number[],
  selectedId: string | null,
) {
  const colourScale = createPriceColourScale(visiblePrices);
  return {
    type: 'FeatureCollection' as const,
    features: stations.map((station) => {
      const price = priceForFuel(station, fuelType)?.price_cpl ?? null;
      const colour = colourScale(price);
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [station.lon, station.lat] as [number, number],
        },
        properties: {
          id: station.station_id,
          name: station.name,
          price,
          colour: priceColourHex[colour],
          selected: station.station_id === selectedId,
        },
      };
    }),
  };
}

export function FuelMap({
  stations,
  fuelType,
  center,
  zoom,
  selectedId,
  userLocation,
  onSelect,
  onViewChange,
}: FuelMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MaplibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const stationsRef = useRef(stations);
  const fuelTypeRef = useRef(fuelType);
  const selectedIdRef = useRef(selectedId);
  const onSelectRef = useRef(onSelect);
  const onViewChangeRef = useRef(onViewChange);
  const initialCenterRef = useRef(center);
  const initialZoomRef = useRef(zoom ?? config.defaultZoom);
  const fadeFrameRef = useRef(0);

  const updateSource = useCallback((fade = false) => {
    const map = mapRef.current;
    const source = map?.getSource('stations') as GeoJSONSource | undefined;
    if (!map || !source) return;

    const bounds = map.getBounds();
    const inView = stationsRef.current.filter((station) =>
      bounds.contains([station.lon, station.lat]),
    );
    const visiblePrices = inView.flatMap((station) => {
      const price = priceForFuel(station, fuelTypeRef.current)?.price_cpl;
      return price == null ? [] : [price];
    });
    source.setData(
      stationFeatures(
        stationsRef.current,
        fuelTypeRef.current,
        visiblePrices,
        selectedIdRef.current,
      ),
    );

    // Pins live on the map canvas, so CSS can't animate them — ramp layer opacity instead.
    // Only fade on data changes; viewport pans reload the same features and shouldn't blink.
    if (!fade) return;
    cancelAnimationFrame(fadeFrameRef.current);
    const startedAt = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startedAt) / 350);
      map.setPaintProperty('station-pins', 'circle-opacity', t);
      map.setPaintProperty('clusters', 'circle-opacity', 0.82 * t);
      map.setPaintProperty('cluster-count', 'text-opacity', t);
      if (t < 1) fadeFrameRef.current = requestAnimationFrame(step);
    };
    fadeFrameRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new MaplibreMap({
      container: containerRef.current,
      style: config.mapStyleUrl,
      center: [initialCenterRef.current.lon, initialCenterRef.current.lat],
      zoom: initialZoomRef.current,
      minZoom: 3,
      maxBounds: config.australiaBounds,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new NavigationControl(), 'top-right');

    map.on('load', () => {
      map.addSource('stations', {
        type: 'geojson',
        data: stationFeatures([], fuelTypeRef.current, [], null),
        cluster: true,
        clusterMaxZoom: 13,
        clusterRadius: 48,
      });

      map.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'stations',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#155e75',
          'circle-opacity': 0.82,
          'circle-radius': ['step', ['get', 'point_count'], 16, 25, 21, 100, 27],
        },
      });

      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'stations',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': '{point_count_abbreviated}',
          'text-size': 12,
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      map.addLayer({
        id: 'station-pins',
        type: 'circle',
        source: 'stations',
        filter: ['!', ['has', 'point_count']],
        layout: {
          'circle-sort-key': ['case', ['boolean', ['get', 'selected'], false], 1, 0],
        },
        paint: {
          'circle-color': ['get', 'colour'],
          'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 9, 7],
          'circle-stroke-color': [
            'case',
            ['boolean', ['get', 'selected'], false],
            '#0f172a',
            '#ffffff',
          ],
          'circle-stroke-width': ['case', ['boolean', ['get', 'selected'], false], 3, 2],
        },
      });

      map.on('click', 'station-pins', (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0];
        const stationId = feature?.properties?.id;
        if (typeof stationId === 'string') onSelectRef.current(stationId);
      });
      map.on('mouseenter', 'station-pins', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'station-pins', () => {
        map.getCanvas().style.cursor = '';
      });
      const reportView = () => {
        const viewCenter = map.getCenter();
        onViewChangeRef.current({ lat: viewCenter.lat, lon: viewCenter.lng });
      };
      map.on('moveend', () => {
        updateSource();
        reportView();
      });
      updateSource(true);
      reportView();
    });

    return () => {
      cancelAnimationFrame(fadeFrameRef.current);
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [updateSource]);

  useEffect(() => {
    stationsRef.current = stations;
    fuelTypeRef.current = fuelType;
    onSelectRef.current = onSelect;
    onViewChangeRef.current = onViewChange;
  });

  useEffect(() => {
    updateSource(true);
  }, [stations, fuelType, updateSource]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    updateSource();
  }, [selectedId, updateSource]);

  useEffect(() => {
    mapRef.current?.flyTo({
      center: [center.lon, center.lat],
      zoom: zoom ?? config.defaultZoom,
      essential: true,
    });
  }, [center, zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (userLocation) {
      markerRef.current = new Marker({ color: '#2563eb' })
        .setLngLat([userLocation.lon, userLocation.lat])
        .addTo(map);
    }
  }, [userLocation]);

  return <div ref={containerRef} className="h-full min-h-0 w-full" aria-label="Fuel station map" />;
}
