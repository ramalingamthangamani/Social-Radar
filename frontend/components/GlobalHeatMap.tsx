"use client";

import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMapEvents } from "react-leaflet";
import type { LeafletMouseEvent } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useMapHotspots, type HotspotData } from "@/hooks/useMapHotspots";

interface GlobalHeatMapProps {
  onCountrySelect?: (country: string | null) => void;
}

const CATEGORY_LEGEND = [
  { label: "Politics", color: "#ff6b6b" },
  { label: "Technology", color: "#5ce1ff" },
  { label: "Finance", color: "#b7f36a" },
  { label: "Health", color: "#7dffb3" },
  { label: "Sports", color: "#f8d36d" },
  { label: "Entertainment", color: "#d78bff" },
  { label: "Emergencies", color: "#ff9f43" },
  { label: "General", color: "#9fb3c8" },
] as const;

const getCategoryColor = (category: string) => {
  const cat = category.toLowerCase();
  if (cat.includes("politic")) return "#ff6b6b";
  if (cat.includes("tech")) return "#5ce1ff";
  if (cat.includes("finance")) return "#b7f36a";
  if (cat.includes("health")) return "#7dffb3";
  if (cat.includes("sport")) return "#f8d36d";
  if (cat.includes("entertainment") || cat.includes("meme")) return "#d78bff";
  if (cat.includes("emergenc")) return "#ff9f43";
  return "#9fb3c8";
};

function InteractiveMapLayer({ onCountrySelect }: { onCountrySelect?: (country: string | null) => void }) {
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  useMapEvents({
    click() {
      setSelectedCountry(null);
      onCountrySelect?.(null);
    },
  });

  return (
    selectedCountry && (
      <div className="z-[1000]">
        {/* Invisible layer - actual highlighting is handled by CircleMarker update */}
      </div>
    )
  );
}

export default function GlobalHeatMap({ onCountrySelect }: GlobalHeatMapProps) {
  const { hotspots, isLoading, error } = useMapHotspots();
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);

  const rankedHotspots = useMemo(
    () => [...hotspots].sort((left, right) => right.score - left.score),
    [hotspots],
  );
  const topHotspots = rankedHotspots.slice(0, 4);
  const handleCountryClick = (country: string, e: { originalEvent: Pick<Event, "stopPropagation"> }) => {
    e.originalEvent.stopPropagation();
    setSelectedCountry(country);
    onCountrySelect?.(country);
  };

  useEffect(() => {
    // Allow pressing Escape to close panel
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedCountry(null);
        onCountrySelect?.(null);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onCountrySelect]);

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="font-mono text-sm uppercase tracking-[0.35em] text-cyan-glow animate-pulse">
          Calibrating map sensors...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="font-mono text-sm uppercase tracking-[0.35em] text-danger">
          Map telemetry offline
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[24px]">
      <MapContainer
        center={[20, 0]}
        zoom={2}
        minZoom={2}
        style={{ height: "100%", width: "100%", background: "#061019" }}
        zoomControl={false}
        maxBounds={[
          [-90, -180],
          [90, 180],
        ]}
      >
        <TileLayer
          attribution='&copy; <a href="https://carto.com/attributions">CARTO</a>'
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        />

        <InteractiveMapLayer onCountrySelect={onCountrySelect} />

        {rankedHotspots.map((hotspot: HotspotData, i: number) => {
          const category = hotspot.dominant_category || "General";
          const color = getCategoryColor(category);
          const isSelected = selectedCountry === hotspot.country;
          const radius = Math.max(6, Math.min(28, hotspot.score / 2.15));
          const selectedRadius = isSelected ? radius * 1.4 : radius;
          const topTrends = hotspot.top_trends || [];
          const platformMix = Object.entries(hotspot.platform_mix || {}).slice(0, 3);

          return (
            <CircleMarker
              key={`${hotspot.country}-${i}`}
              center={[hotspot.lat, hotspot.lng]}
              radius={selectedRadius}
              pathOptions={{
                color: isSelected ? "#ffffff" : color,
                fillColor: color,
                fillOpacity: isSelected ? 0.86 : 0.62,
                opacity: isSelected ? 1 : 0.9,
                weight: isSelected ? 2.5 : 1.2,
              }}
              eventHandlers={{
                click: (e: LeafletMouseEvent) => handleCountryClick(hotspot.country, e),
              }}
              className="cursor-pointer transition-all hover:opacity-80"
            >
              <Popup className="tactical-popup">
                <div className="min-w-[240px] p-2">
                  <div className="mb-1 text-xs uppercase tracking-widest text-muted">
                    Live Trend Cluster
                  </div>
                  <button
                    type="button"
                    className="mb-3 block text-left text-lg font-bold text-foreground hover:text-cyan-glow"
                    onClick={() => handleCountryClick(hotspot.country, { originalEvent: { stopPropagation: () => {} } })}
                  >
                    {hotspot.country}
                  </button>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-gray-400">Activity Score</span>
                      <span style={{ color }}>{hotspot.score.toFixed(1)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-gray-400">Dominant Trend</span>
                      <span style={{ color }}>{category}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-gray-400">Mapped Signals</span>
                      <span className="text-foreground">{hotspot.trend_count || 1}</span>
                    </div>
                  </div>
                  {topTrends.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                      {topTrends.slice(0, 3).map((trend) => (
                        <div key={`${trend.platform}-${trend.keyword}`} className="rounded-lg bg-white/5 px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.16em] text-muted">
                            <span>{trend.platform}</span>
                            <span>{trend.score.toFixed(1)}</span>
                          </div>
                          <div className="mt-1 text-xs font-semibold leading-5 text-foreground">
                            {trend.keyword}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {platformMix.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {platformMix.map(([platform, count]) => (
                        <span key={platform} className="rounded-full border border-white/10 px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-muted">
                          {platform} {count}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 border-t border-white/10 pt-3">
                    <button
                      className="w-full rounded-lg bg-cyan-glow/20 px-3 py-2 text-xs uppercase tracking-wider text-cyan-glow transition-colors hover:bg-cyan-glow/30"
                      onClick={() => handleCountryClick(hotspot.country, { originalEvent: { stopPropagation: () => {} } })}
                    >
                      Open Intelligence
                    </button>
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {/* Tactical overlay effects */}
      <div className="pointer-events-none absolute inset-0 z-[400] bg-[radial-gradient(circle_at_center,transparent_40%,rgba(6,16,25,0.4)_100%)]" />
      <div className="pointer-events-none absolute inset-0 z-[400] bg-[linear-gradient(rgba(92,225,255,0.03)_1px,transparent_1px)] bg-[size:100%_4px]" />

      <div className="pointer-events-none absolute left-4 top-4 z-[500] w-[min(22rem,calc(100%-2rem))] rounded-2xl border border-card-border/80 bg-black/60 p-4 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="tactical-label">World Trend Pulse</div>
            <div className="mt-1 text-sm font-semibold text-foreground">
              {hotspots.length} active regions mapped
            </div>
          </div>
          <div className="rounded-full border border-green-glow/25 bg-green-glow/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-green-glow">
            Live
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {CATEGORY_LEGEND.slice(0, 7).map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-muted">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      </div>

      {topHotspots.length > 0 && (
        <div className="absolute bottom-4 left-4 right-4 z-[500] grid gap-2 md:grid-cols-4">
          {topHotspots.map((hotspot) => {
            const category = hotspot.dominant_category || "General";
            const color = getCategoryColor(category);
            return (
              <button
                key={hotspot.country}
                type="button"
                onClick={(event) => handleCountryClick(hotspot.country, { originalEvent: event })}
                className="rounded-2xl border border-card-border/80 bg-black/65 p-3 text-left backdrop-blur transition-all hover:border-cyan-glow/30 hover:bg-black/75"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-foreground">{hotspot.country}</span>
                  <span className="text-[10px] uppercase tracking-[0.16em]" style={{ color }}>
                    {category}
                  </span>
                </div>
                <div className="mt-2 truncate text-[11px] text-muted">{hotspot.category}</div>
                <div className="mt-2 h-1.5 rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.min(100, Math.max(12, hotspot.score))}%`, backgroundColor: color }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
