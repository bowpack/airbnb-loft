import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Approximate neighborhood center (rounded) and radius in meters.
const APPROX_CENTER: [number, number] = [47.6774, -122.3899];
const APPROX_RADIUS_METERS = 125;

const ESRI_TOPO_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}";
const ESRI_ATTRIBUTION =
  "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ";

function mountMap(el: HTMLElement) {
  if (el.dataset.mapReady === "true") return;
  el.dataset.mapReady = "true";

  const isNarrow = window.matchMedia("(max-width: 639px)").matches;
  const initialZoom = isNarrow ? 15 : 16;

  const map = L.map(el, {
    center: APPROX_CENTER,
    zoom: initialZoom,
    minZoom: 12,
    maxZoom: 17,
    scrollWheelZoom: false,
    dragging: true,
    zoomControl: true,
  });

  L.tileLayer(ESRI_TOPO_URL, {
    attribution: ESRI_ATTRIBUTION,
    maxZoom: 18,
  }).addTo(map);

  L.circle(APPROX_CENTER, {
    radius: APPROX_RADIUS_METERS,
    color: "#2E4B5E",
    weight: 2.25,
    opacity: 0.9,
    fillColor: "#2E4B5E",
    fillOpacity: 0.16,
    interactive: false,
  }).addTo(map);

  // Cooperative touch handling: let one-finger swipes scroll the page normally;
  // two-finger touch enables map pan/zoom on touch screens.
  const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
  if (isCoarsePointer) {
    map.dragging.disable();
    el.addEventListener(
      "touchstart",
      (event: TouchEvent) => {
        if (event.touches.length >= 2) {
          map.dragging.enable();
        } else {
          map.dragging.disable();
        }
      },
      { passive: true },
    );
    el.addEventListener(
      "touchend",
      (event: TouchEvent) => {
        if (event.touches.length < 2) {
          map.dragging.disable();
        }
      },
      { passive: true },
    );
  }
}

export function initLocationMap(el: HTMLElement) {
  if (!("IntersectionObserver" in window)) {
    mountMap(el);
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        mountMap(el);
      }
    },
    { rootMargin: "240px 0px" },
  );

  observer.observe(el);
}
