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
import { freshnessColour } from '../domain/staleness';
import { brandImageIdFor, brandLogoImageId, BRAND_LOGO_FILES } from '../lib/brandLogos';
import { ensurePillImages, pillKey } from './pinImage';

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
  logoForBrand: (brand: string) => string,
) {
  const colourScale = createPriceColourScale(visiblePrices);
  const nowMs = Date.now();
  return {
    type: 'FeatureCollection' as const,
    features: stations.map((station) => {
      const stationPrice = priceForFuel(station, fuelType);
      const price = stationPrice?.price_cpl ?? null;
      const colour = colourScale(price);
      const priceLabel = price == null ? '' : price.toFixed(1);
      const fresh = priceColourHex[freshnessColour(stationPrice, nowMs)];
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
          priceLabel,
          colour: priceColourHex[colour],
          fresh,
          pill: priceLabel ? pillKey(priceLabel, fresh) : '',
          logo: logoForBrand(station.brand ?? ''),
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
  const brandImagesRef = useRef<Set<string>>(new Set());

  const updateSource = useCallback(() => {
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
    const data = stationFeatures(
      stationsRef.current,
      fuelTypeRef.current,
      visiblePrices,
      selectedIdRef.current,
      (brand) => {
        const id = brandImageIdFor(brand);
        return brandImagesRef.current.has(id) ? id : '';
      },
    );
    const pills = new Map<string, { key: string; label: string; fresh: string }>();
    for (const feature of data.features) {
      const { pill, priceLabel, fresh } = feature.properties;
      if (pill && !pills.has(pill)) pills.set(pill, { key: pill, label: priceLabel, fresh });
    }
    ensurePillImages(map, [...pills.values()]);
    source.setData(data);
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
        data: stationFeatures([], fuelTypeRef.current, [], null, () => ''),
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
        id: 'station-halo',
        type: 'circle',
        source: 'stations',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': 'rgba(0, 0, 0, 0)',
          'circle-radius': 19,
          'circle-stroke-color': '#0f6b4a',
          'circle-stroke-opacity': [
            'case',
            ['boolean', ['get', 'selected'], false],
            0.9,
            0,
          ],
          'circle-stroke-width': ['case', ['boolean', ['get', 'selected'], false], 3, 0],
        },
      });

      // Small brand chip on the pin's top-right corner; only stations whose
      // canonical brand maps to a vendored logo carry a non-empty `logo`.
      const addBrandLayer = () => {
        map.addLayer({
          id: 'station-brand',
          type: 'symbol',
          source: 'stations',
          filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'logo'], '']],
          layout: {
            'icon-image': ['get', 'logo'],
            'icon-size': 0.55,
            'icon-allow-overlap': true,
          },
          paint: {
            'icon-translate': [18, -18],
          },
        });
        addPinInteraction('station-brand');
      };

      const loadBrandImages = () => {
        let settled = 0;
        const done = () => {
          if (mapRef.current !== map) return;
          if (++settled === BRAND_LOGO_FILES.length) {
            addBrandLayer();
            updateSource();
          }
        };
        for (const file of BRAND_LOGO_FILES) {
          const id = brandLogoImageId(file);
          const image = new Image();
          image.onload = () => {
            if (mapRef.current !== map) return;
            if (!map.hasImage(id)) {
              map.addImage(id, image, { pixelRatio: 2 });
            }
            brandImagesRef.current.add(id);
            done();
          };
          image.onerror = done;
          image.src = `${import.meta.env.BASE_URL}brands/${file}`;
        }
      };

      const addPinInteraction = (layerId: string) => {
        map.on('click', layerId, (event: MapLayerMouseEvent) => {
          const feature = event.features?.[0];
          const stationId = feature?.properties?.id;
          if (typeof stationId === 'string') onSelectRef.current(stationId);
        });
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      };
      const reportView = () => {
        const viewCenter = map.getCenter();
        onViewChangeRef.current({ lat: viewCenter.lat, lon: viewCenter.lng });
      };
      map.on('moveend', () => {
        updateSource();
        reportView();
      });

      // The price pill is a canvas-rendered image (white box, shadow, freshness
      // dot) so padding/rounding are exact — symbol layers can't box text.
      // Cheapest prices win placement when pills collide.
      const addPricePills = () => {
        map.addLayer({
          id: 'station-price',
          type: 'symbol',
          source: 'stations',
          filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'pill'], '']],
          layout: {
            'icon-image': ['get', 'pill'],
            'symbol-sort-key': ['-', 10000, ['coalesce', ['get', 'price'], 10000]],
          },
          paint: {
            'icon-translate': [0, 24],
          },
        });
        addPinInteraction('station-price');
      };

      const addSymbolPin = () => {
        map.addLayer({
          id: 'station-pin',
          type: 'symbol',
          source: 'stations',
          filter: ['!', ['has', 'point_count']],
          layout: {
            'icon-image': 'servosaurus-pin',
            'icon-size': 1,
            'icon-allow-overlap': true,
          },
        });
        addPinInteraction('station-pin');
      };

      // Fallback if the pin image fails to load: keep the old coloured circle
      // so stations stay visible and selectable.
      const addCirclePin = () => {
        map.addLayer({
          id: 'station-pin',
          type: 'circle',
          source: 'stations',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': ['get', 'colour'],
            'circle-radius': 9,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          },
        });
        addPinInteraction('station-pin');
      };

      const pinImage = new Image();
      pinImage.onload = () => {
        if (mapRef.current !== map) return;
        if (!map.hasImage('servosaurus-pin')) {
          map.addImage('servosaurus-pin', pinImage, { pixelRatio: 2 });
        }
        addSymbolPin();
        loadBrandImages();
        addPricePills();
        updateSource();
      };
      pinImage.onerror = () => {
        if (mapRef.current !== map) return;
        addCirclePin();
        addPricePills();
        updateSource();
      };
      pinImage.src = `${import.meta.env.BASE_URL}pin.svg`;

      reportView();
    });

    return () => {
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
    updateSource();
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
