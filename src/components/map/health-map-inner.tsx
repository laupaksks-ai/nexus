"use client";

import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { Circle, CircleMarker, MapContainer, Popup, TileLayer } from "react-leaflet";
import { MAP_STATUS, type MapPoint } from "@/components/map/map-types";

export default function HealthMapInner({ points }: { points: MapPoint[] }) {
  const center: [number, number] = points.length
    ? [points.reduce((s, p) => s + p.lat, 0) / points.length, points.reduce((s, p) => s + p.lng, 0) / points.length]
    : [-34.6, -63.6];
  const bounds = points.length > 1 ? (points.map((p) => [p.lat, p.lng]) as [number, number][]) : undefined;
  return (
    <MapContainer
      center={center}
      zoom={points.length === 1 ? 11 : 5}
      bounds={bounds}
      boundsOptions={{ padding: [40, 40], maxZoom: 12 }}
      scrollWheelZoom={false}
      className="h-full w-full rounded-xl"
      style={{ background: "#0b1220" }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
      />
      {points.map((p) => {
        const color = MAP_STATUS[p.status].color;
        const popup = (
          <Popup>
            <div className="grid gap-1 text-sm">
              <p className="font-semibold">{p.title}</p>
              <p className="text-xs opacity-70">{p.subtitle}</p>
              <p>
                {p.animals} animales · {p.followUp} en seguimiento
              </p>
              <p>
                {p.activeIncidents} casos activos{p.outbreaks ? ` · ${p.outbreaks} sospecha(s) de brote` : ""}
              </p>
              <p className="font-medium" style={{ color }}>
                {MAP_STATUS[p.status].label}
              </p>
              {p.href ? <Link href={p.href}>Ver detalle</Link> : null}
            </div>
          </Popup>
        );
        return p.approxRadius ? (
          <Circle key={p.id} center={[p.lat, p.lng]} radius={p.approxRadius} pathOptions={{ color, weight: 2, fillColor: color, fillOpacity: 0.18 }}>
            {popup}
          </Circle>
        ) : (
          <CircleMarker key={p.id} center={[p.lat, p.lng]} radius={Math.min(22, 7 + Math.sqrt(p.animals) * 1.6)} pathOptions={{ color: "#0d1520", weight: 2, fillColor: color, fillOpacity: 0.9 }}>
            {popup}
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
