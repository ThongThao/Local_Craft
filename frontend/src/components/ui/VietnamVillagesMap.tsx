import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { VillageDto } from '@/services/api';

export interface VietnamVillagesMapProps {
  villages: VillageDto[];
  selectedRegion: string;
  onSelectVillage?: (slugOrId: string | number) => void;
  onFilterByVillage?: (village: VillageDto) => void;
  onResetRegion?: () => void;
}

const FALLBACK_VILLAGE_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=640&q=80';

// Fallback coordinates for Vietnamese provinces/cities if a village lacks explicit lat/lng
const VN_PROVINCE_COORDS: Array<{ keywords: string[]; coords: [number, number] }> = [
  { keywords: ['ha noi', 'hanoi'], coords: [21.0285, 105.8542] },
  { keywords: ['bac ninh'], coords: [21.1861, 106.0763] },
  { keywords: ['hai duong'], coords: [20.9373, 106.3146] },
  { keywords: ['hai phong'], coords: [20.8449, 106.6881] },
  { keywords: ['hung yen'], coords: [20.6464, 106.0511] },
  { keywords: ['nam dinh'], coords: [20.4388, 106.1621] },
  { keywords: ['ninh binh'], coords: [20.2506, 105.9745] },
  { keywords: ['thai binh'], coords: [20.4463, 106.3366] },
  { keywords: ['phu tho'], coords: [21.3227, 105.402] },
  { keywords: ['lao cai', 'sa pa'], coords: [22.3364, 103.8438] },
  { keywords: ['thanh hoa'], coords: [19.8067, 105.7852] },
  { keywords: ['nghe an'], coords: [18.6796, 105.6813] },
  { keywords: ['hue', 'thua thien'], coords: [16.4637, 107.5909] },
  { keywords: ['da nang'], coords: [16.0544, 108.2022] },
  { keywords: ['quang nam', 'hoi an'], coords: [15.8801, 108.338] },
  { keywords: ['binh dinh'], coords: [13.7829, 109.2197] },
  { keywords: ['phu yen'], coords: [13.0955, 109.3209] },
  { keywords: ['khanh hoa', 'nha trang'], coords: [12.2388, 109.1967] },
  { keywords: ['ninh thuan'], coords: [11.5643, 108.9886] },
  { keywords: ['lam dong', 'da lat'], coords: [11.9404, 108.4583] },
  { keywords: ['dak lak'], coords: [12.6667, 108.05] },
  { keywords: ['gia lai'], coords: [13.9833, 108.0] },
  { keywords: ['binh duong'], coords: [11.1695, 106.6788] },
  { keywords: ['dong nai'], coords: [10.9453, 106.8243] },
  { keywords: ['ho chi minh', 'sai gon'], coords: [10.8231, 106.6297] },
  { keywords: ['dong thap'], coords: [10.4938, 105.6882] },
  { keywords: ['ben tre'], coords: [10.2433, 106.3756] },
  { keywords: ['an giang'], coords: [10.5216, 105.1259] },
  { keywords: ['can tho'], coords: [10.0452, 105.7469] },
  { keywords: ['vinh long'], coords: [10.2537, 105.9722] },
  { keywords: ['soc trang'], coords: [9.6037, 105.98] },
  { keywords: ['ca mau'], coords: [9.1768, 105.1524] },
];

const normalizeText = (s?: string | null): string =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const resolveVillageCoords = (v: VillageDto): [number, number] | null => {
  const lat = Number(v.latitude);
  const lng = Number(v.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= 7 && lat <= 24 && lng >= 101 && lng <= 112) {
    return [lat, lng];
  }
  const haystack = normalizeText(`${v.province || ''} ${v.district || ''} ${v.address || ''} ${v.village_name || ''}`);
  for (const entry of VN_PROVINCE_COORDS) {
    if (entry.keywords.some((kw) => haystack.includes(kw))) {
      // Deterministic tiny offset so multiple villages in the same province don't overlap identically
      const seed = (v.village_id * 37) % 100;
      const dLat = ((seed % 10) - 4.5) * 0.018;
      const dLng = (Math.floor(seed / 10) - 4.5) * 0.018;
      return [entry.coords[0] + dLat, entry.coords[1] + dLng];
    }
  }
  return [16.0544, 108.2022]; // Central Vietnam default
};

const createPinIcon = (isActive: boolean): L.DivIcon =>
  L.divIcon({
    className: 'lc-leaflet-pin-wrapper',
    html: `<div style="
      width: ${isActive ? 34 : 26}px;
      height: ${isActive ? 34 : 26}px;
      border-radius: 50%;
      background: ${isActive ? '#984628' : '#002720'};
      border: 3px solid #fcf9f3;
      box-shadow: ${isActive ? '0 0 0 6px rgba(152,70,40,0.28), 0 6px 16px rgba(0,39,32,0.34)' : '0 4px 12px rgba(0,39,32,0.28)'};
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.18s ease;
    ">
      <span style="
        width: ${isActive ? 10 : 8}px;
        height: ${isActive ? 10 : 8}px;
        border-radius: 50%;
        background: #fcf9f3;
        display: block;
      "></span>
    </div>`,
    iconSize: isActive ? [34, 34] : [26, 26],
    iconAnchor: isActive ? [17, 17] : [13, 13],
  });

export const VietnamVillagesMap: React.FC<VietnamVillagesMapProps> = ({
  villages,
  selectedRegion,
  onSelectVillage,
  onFilterByVillage,
  onResetRegion,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const mappableVillages = useMemo(
    () =>
      villages
        .map((v) => ({ village: v, coords: resolveVillageCoords(v) }))
        .filter((item): item is { village: VillageDto; coords: [number, number] } => item.coords !== null),
    [villages]
  );

  const [activeVillageId, setActiveVillageId] = useState<number | null>(null);

  // Sync active village when list changes
  useEffect(() => {
    if (mappableVillages.length === 0) {
      setActiveVillageId(null);
      return;
    }
    setActiveVillageId((prev) =>
      prev && mappableVillages.some((m) => m.village.village_id === prev)
        ? prev
        : mappableVillages[0].village.village_id
    );
  }, [mappableVillages]);

  const activeEntry = useMemo(
    () => mappableVillages.find((m) => m.village.village_id === activeVillageId) || mappableVillages[0] || null,
    [mappableVillages, activeVillageId]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [16.0, 106.8],
      zoom: 5.6,
      minZoom: 5,
      maxZoom: 16,
      scrollWheelZoom: false,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Re-render markers whenever villages or activeVillageId changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    mappableVillages.forEach(({ village, coords }) => {
      const isActive = village.village_id === activeVillageId;
      const marker = L.marker(coords, {
        icon: createPinIcon(isActive),
        zIndexOffset: isActive ? 500 : 0,
      });

      marker.bindTooltip(
        `<div style="font-family: 'Plus Jakarta Sans', sans-serif; padding: 2px 4px;">
          <strong style="color: #002720; font-size: 12.5px;">${village.village_name}</strong>
          <div style="color: #64706c; font-size: 11px;">${village.province || ''}</div>
        </div>`,
        { direction: 'top', offset: [0, -14], opacity: 0.96 }
      );

      marker.on('click', () => {
        setActiveVillageId(village.village_id);
        map.flyTo(coords, Math.max(map.getZoom(), 9), { duration: 0.7 });
      });

      marker.addTo(layer);
    });
  }, [mappableVillages, activeVillageId]);

  // Fit bounds when region filter changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || mappableVillages.length === 0) return;

    if (mappableVillages.length === 1) {
      map.flyTo(mappableVillages[0].coords, 10, { duration: 0.75 });
      return;
    }

    const bounds = L.latLngBounds(mappableVillages.map((m) => m.coords));
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 10 });
  }, [selectedRegion, mappableVillages.length]);

  const handleResetMapView = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (onResetRegion && selectedRegion !== 'all') {
      onResetRegion();
    }
    map.flyTo([16.0, 106.8], 5.6, { duration: 0.75 });
  };

  return (
    <div className="lc-vn-map-layout">
      {/* Left: Interactive Leaflet Map */}
      <div className="lc-vn-map-stage">
        <div
          ref={mapContainerRef}
          className="lc-vn-map-canvas"
          aria-label="Bản đồ tương tác các làng nghề thủ công Việt Nam"
        />

        {/* Floating Map Legend & Reset Control */}
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 500,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              background: 'rgba(252, 249, 243, 0.94)',
              border: '1px solid #dfd5c3',
              borderRadius: 999,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              color: '#002720',
              boxShadow: '0 4px 12px rgba(0,39,32,0.1)',
            }}
          >
            {mappableVillages.length} làng nghề trên bản đồ
          </span>
          <button
            type="button"
            onClick={handleResetMapView}
            style={{
              background: '#002720',
              color: '#fcf9f3',
              border: 'none',
              borderRadius: 999,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,39,32,0.16)',
            }}
          >
            Toàn Việt Nam
          </button>
        </div>
      </div>

      {/* Right: Selected Village Spotlight + Scrollable Village Pins List */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 18,
          border: '1px solid rgba(212, 197, 171, 0.85)',
          boxShadow: '0 10px 28px rgba(0, 39, 32, 0.06)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          maxHeight: 460,
        }}
      >
        {activeEntry ? (
          <div style={{ padding: 16, borderBottom: '1px solid #f0e8da', background: '#fcfaf6' }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <img
                src={activeEntry.village.cover_image_url || FALLBACK_VILLAGE_IMG}
                alt={activeEntry.village.village_name}
                style={{
                  width: 78,
                  height: 78,
                  borderRadius: 12,
                  objectFit: 'cover',
                  border: '1px solid #e6d8c5',
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: '#984628',
                  }}
                >
                  {activeEntry.village.province || 'Việt Nam'}
                </div>
                <h3
                  style={{
                    margin: '3px 0 4px',
                    fontSize: 16,
                    fontWeight: 800,
                    color: '#002720',
                    lineHeight: 1.3,
                  }}
                >
                  {activeEntry.village.village_name}
                </h3>
                <div style={{ fontSize: 12, color: '#5c6763' }}>
                  {activeEntry.village.product_count ?? 0} sản phẩm · {activeEntry.village.workshop_count ?? 0} workshop
                </div>
              </div>
            </div>

            {activeEntry.village.description && (
              <p
                style={{
                  margin: '10px 0 12px',
                  fontSize: 12.5,
                  color: '#46524e',
                  lineHeight: 1.5,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {activeEntry.village.description}
              </p>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onSelectVillage?.(activeEntry.village.slug || activeEntry.village.village_id)}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#002720',
                  color: '#fcf9f3',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Khám phá làng nghề →
              </button>
              {onFilterByVillage && (
                <button
                  type="button"
                  onClick={() => onFilterByVillage(activeEntry.village)}
                  style={{
                    padding: '8px 11px',
                    borderRadius: 10,
                    border: '1px solid #d4c5ab',
                    background: '#ffffff',
                    color: '#002720',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Lọc SP/WS
                </button>
              )}
            </div>
          </div>
        ) : (
          <div style={{ padding: 24, textAlign: 'center', color: '#6b7672', fontSize: 13 }}>
            Chưa có làng nghề nào trong khu vực đang chọn.
          </div>
        )}

        {/* Scrollable List of Village Pins */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {mappableVillages.map(({ village, coords }) => {
            const isActive = village.village_id === activeEntry?.village.village_id;
            return (
              <button
                key={village.village_id}
                type="button"
                onClick={() => {
                  setActiveVillageId(village.village_id);
                  mapInstanceRef.current?.flyTo(coords, 10, { duration: 0.7 });
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '9px 11px',
                  borderRadius: 10,
                  border: isActive ? '1.5px solid #984628' : '1px solid #f0ebe0',
                  background: isActive ? '#fdf6f2' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: isActive ? '#984628' : '#002720',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {village.village_name}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#6b7672' }}>
                    {village.district ? `${village.district}, ` : ''}
                    {village.province}
                  </div>
                </div>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: isActive ? '#984628' : '#002720',
                    flexShrink: 0,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default VietnamVillagesMap;
