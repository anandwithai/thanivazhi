const $ = (id) => document.getElementById(id);
function el(tag, text, cls = "") {
  let e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  return e;
}
function btn(text, fn, cls) {
  let b = el("button", text, cls);
  b.onclick = fn;
  return b;
}
let timer;
function note(s) {
  $("notice").textContent = s;
  $("notice").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("notice").hidden = true), 4500);
}
let map,
  raster = typeof L !== "undefined" && matchMedia("(max-width: 739px), (pointer: coarse)").matches,
  tiles,
  line;
const mapStyle = () => "https://tiles.openfreemap.org/styles/" +
  (document.documentElement.dataset.theme === "dark" ? "dark" : "liberty");
const latlng = (p) => [p[1], p[0]];
if (!raster) try {
  map = new maplibregl.Map({
    container: "map",
    style: mapStyle(),
    center: [77.5946, 12.976],
    zoom: 14,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    dragRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.on("error", () => {
    if (!map.isStyleLoaded() && !map.getStyle()?.layers?.length)
      note("Map unavailable. Check your connection and reload.");
  });
} catch {
  raster = true;
}
if (raster) {
  $("map").replaceChildren();
  $("map").className = "";
  map = L.map("map", { zoomControl: false }).setView([12.976, 77.5946], 15);
  tiles = L.tileLayer("https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png", {
    maxZoom: 19,
    keepBuffer: 3,
    updateWhenIdle: false,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://www.openstreetmap.fr/">OSM France</a>',
  }).addTo(map);
  tiles.on("tileerror", ({tile}) => {
    if (tile.dataset.retried) {
      note("Some streets failed to load. Check your connection.");
      return;
    }
    tile.dataset.retried = "true";
    setTimeout(() => {
      if (tile.isConnected && !tile.naturalWidth && navigator.onLine) tile.src = tile.src;
    }, 1800);
  });
}
$("appearance").value = preference;
function changeAppearance() {
  const previous = mapStyle();
  applyAppearance();
  if (raster || previous === mapStyle()) return;
  map.setStyle(mapStyle(), {
    // Carry the live driving route across basemap changes.
    transformStyle(oldStyle, next) {
      if (oldStyle?.sources.line) {
        next.sources.line = oldStyle.sources.line;
        next.layers.push(...oldStyle.layers.filter(layer => layer.source === "line"));
      }
      return next;
    }
  });
}
$("appearance").onchange = (event) => {
  preference = event.target.value;
  try { localStorage.setItem("appearance", preference); } catch {}
  changeAppearance();
};
systemDark.addEventListener("change", changeAppearance);
const Marker = raster
  ? class {
      constructor({ element }) {
        let node = element || el("div", "", "destination");
        let size = node.className === "friend" ? 44 : 22;
        this.marker = L.marker([0, 0], {
          icon: L.divIcon({
            html: node,
            className: "custom-pin",
            iconSize: [size, size],
          }),
        });
      }
      setLngLat(p) {
        this.marker.setLatLng(latlng(p));
        return this;
      }
      addTo(m) {
        this.marker.addTo(m);
        return this;
      }
      remove() {
        this.marker.remove();
      }
    }
  : maplibregl.Marker;
$("plus").onclick = () => map.zoomIn();
$("minus").onclick = () => map.zoomOut();
$("about").onclick = () => $("info").showModal();
document
  .querySelectorAll(".close")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
let here,
  watch,
  fix = 0,
  follow = true,
  pin,
  dest,
  trip,
  active = false,
  index = 0,
  epoch = 0,
  lastRoute = 0;
const me = new Marker({ element: el("div", "", "me") });
const fresh = () => here && Date.now() - fix < 30000;
const distance = (a, b) =>
  raster
    ? map.distance(latlng(a), latlng(b))
    : new maplibregl.LngLat(...a).distanceTo(new maplibregl.LngLat(...b));
const fmt = (m) =>
  m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m) + " m";
const center = (p, zoom = 16) =>
  raster
    ? map.setView(map.unproject(map.project(latlng(p), zoom).add([
        0, innerWidth < 740 ? Math.max(0, ($("sheet").offsetHeight - 38) / 2) : 0
      ]), zoom), zoom, { animate: false })
    : map.easeTo({
        center: p,
        zoom,
        duration: 500,
        offset: [0, innerWidth < 740 ? -$("sheet").offsetHeight / 2 : 0],
      });
// The standalone iOS viewport can settle after the map is created.
let resizeFrame;
function syncViewport() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (document.hidden) return;
    if (raster) map.invalidateSize({ animate: false, pan: true });
    else map.resize();
    if (follow && fresh()) center(here, map.getZoom());
  });
}
new ResizeObserver(syncViewport).observe($("map"));
window.visualViewport?.addEventListener("resize", syncViewport);
window.addEventListener("pageshow", syncViewport);
document.addEventListener("visibilitychange", syncViewport);
window.addEventListener("online", () => {
  if (raster) tiles.redraw();
  syncViewport();
});
map.on("dragstart", () => (follow = false));
function onGPS(pos) {
  here = [pos.coords.longitude, pos.coords.latitude];
  fix = pos.timestamp;
  me.setLngLat(here);
  if (raster ? !map.hasLayer(me.marker) : !me.getElement().isConnected) me.addTo(map);
  $("status").textContent = "GPS · ±" + fmt(pos.coords.accuracy);
  if (follow) center(here, active ? 17 : Math.max(map.getZoom(), 15));
  if (active) update();
  broadcast();
}
function locate() {
  if (!navigator.geolocation) return note("GPS unavailable in this browser");
  if (watch != null) return;
  $("status").textContent = "Finding your location…";
  watch = navigator.geolocation.watchPosition(
    onGPS,
    (err) => {
      $("status").textContent =
        err.code === 1
          ? "Location off · enable in site settings"
          : "Waiting for GPS…";
      fix = 0;
      me.remove();
      if (err.code === 1) {
        navigator.geolocation.clearWatch(watch);
        watch = null;
      }
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
  );
}
$("locate").onclick = () => {
  follow = true;
  locate();
  if (fresh()) center(here);
  else note("Waiting for location access…");
};
function reset() {
  epoch++;
  active = false;
  trip = null;
  dest = null;
  pin?.remove();
  if (raster) {
    line?.remove();
    line = null;
  } else {
    for (let id of ["path", "border"])
      if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource("line")) map.removeSource("line");
  }
  $("details").replaceChildren();
  $("results").replaceChildren();
  $("query").value = "";
}
function row(...items) {
  let r = el("div", "", "row");
  r.append(...items);
  return r;
}
function select(coords, label) {
  reset();
  follow = false;
  dest = coords;
  pin = new Marker({ color: "#f04559" }).setLngLat(coords).addTo(map);
  $("details").append(
    row(el("h3", label), btn("×", reset)),
    row(
      el(
        "small",
        coords
          .slice()
          .reverse()
          .map((x) => x.toFixed(5))
          .join(", "),
      ),
      btn("Driving directions", () => route(false), "primary"),
    ),
  );
  center(coords);
}
map.on("click", (e) => {
  if (!active)
    select(
      raster ? [e.latlng.lng, e.latlng.lat] : e.lngLat.toArray(),
      "Dropped pin",
    );
});
$("query").oninput = () => {
  epoch++;
  $("results").replaceChildren();
};
$("search").onsubmit = async (e) => {
  e.preventDefault();
  let q = $("query").value.trim();
  if (!q) return;
  reset();
  follow = false;
  $("query").value = q;
  $("query").blur();
  let seq = epoch,
    c = map.getCenter(),
    box = $("results");
  box.textContent = "Searching…";
  try {
    let res = await fetch(
      "https://photon.komoot.io/api/?" +
        new URLSearchParams({
          q,
          limit: 5,
          lat: c.lat.toFixed(2),
          lon: c.lng.toFixed(2),
        }),
      { signal: AbortSignal.timeout(14000) },
    );
    let { features } = await res.json();
    if (seq !== epoch) return;
    box.textContent = features.length ? "" : "No matches. Try adding the city.";
    for (let { properties: p, geometry: g } of features) {
      let name = p.name || p.street || p.city || q,
        b = btn(name, () => select(g.coordinates, name));
      b.append(
        el(
          "small",
          [p.district, p.city, p.state, p.country]
            .filter((x) => x && x !== name)
            .join(", "),
        ),
      );
      box.append(b);
    }
  } catch {
    if (seq === epoch)
      box.textContent = "Search unavailable. Tap the map to drop a pin.";
  }
};
function fit(points) {
  follow = false;
  if (raster)
    return map.fitBounds(points.map(latlng), {
      maxZoom: 16,
      paddingTopLeft: [innerWidth < 740 ? 35 : 430, 90],
      paddingBottomRight: [
        50,
        innerWidth < 740
          ? Math.min(innerHeight * 0.5, $("sheet").offsetHeight + 45)
          : 50,
      ],
    });
  let bounds = new maplibregl.LngLatBounds();
  points.forEach((p) => bounds.extend(p));
  map.fitBounds(bounds, {
    maxZoom: 16,
    padding: {
      top: 100,
      right: 60,
      bottom:
        innerWidth < 740
          ? Math.min(innerHeight * 0.55, $("sheet").offsetHeight + 65)
          : 80,
      left: innerWidth < 740 ? 40 : 450,
    },
  });
}
function instruction(s) {
  let m = s.maneuver;
  if (m.type === "arrive") return "Arrive at destination";
  let action =
    m.type === "depart"
      ? "Start"
      : m.type.includes("roundabout")
        ? "Roundabout" + (m.exit ? " · exit " + m.exit : "")
        : m.type === "turn"
          ? "Turn"
          : m.type === "fork"
            ? "Keep"
            : m.type === "new name"
              ? "Continue"
              : m.type;
  return [
    action,
    m.type === "depart" ? "" : m.modifier,
    s.name ? "· " + s.name : "",
  ]
    .filter(Boolean)
    .join(" ");
}
async function route(go) {
  if (!fresh()) {
    locate();
    return note("Allow location access and retry when GPS is ready.");
  }
  let seq = ++epoch;
  lastRoute = Date.now();
  note("Finding a driving route…");
  try {
    let res = await fetch(
      "https://router.project-osrm.org/route/v1/driving/" +
        here.join(",") +
        ";" +
        dest.join(",") +
        "?overview=full&geometries=geojson&steps=true",
      { signal: AbortSignal.timeout(15000) },
    );
    let data = await res.json();
    if (seq !== epoch) return;
    if (!data.routes?.length) throw Error();
    let r = data.routes[0],
      points = r.geometry.coordinates;
    if (raster) {
      line?.remove();
      line = L.polyline(points.map(latlng), {
        weight: 7,
        color: "#2563eb",
      }).addTo(map);
    } else if (!map.getSource("line")) {
      map.addSource("line", { type: "geojson", data: r.geometry });
      for (let [id, color, width] of [
        ["border", "#1846ac", 9],
        ["path", "#498cff", 6],
      ])
        map.addLayer({
          id,
          type: "line",
          source: "line",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": color, "line-width": width },
        });
    } else map.getSource("line").setData(r.geometry);
    trip = r;
    index = 0;
    $("notice").hidden = true;
    if (go) return start();
    let list = el("ol"),
      more = el("details");
    r.legs[0].steps.forEach((s) =>
      list.append(el("li", instruction(s) + " · " + fmt(s.distance))),
    );
    more.append(el("summary", "All turns"), list);
    $("details").replaceChildren(
      row(
        el("h3", Math.ceil(r.duration / 60) + " min · " + fmt(r.distance)),
        btn("Start", start, "primary"),
        btn("Cancel", reset),
      ),
      more,
    );
    fit(points);
  } catch {
    if (seq === epoch) note("Route unavailable. Check the pin and retry.");
  }
}
function start() {
  if (!fresh()) return note("Waiting for a fresh GPS position");
  active = follow = true;
  index = 0;
  $("details").replaceChildren(
    row(el("h3", ""), btn("End", reset, "danger")),
    el("small", ""),
  );
  center(here, 17);
  update();
}
function update() {
  let steps = trip.legs[0].steps,
    pts = trip.geometry.coordinates;
  let next = steps[Math.min(index + 1, steps.length - 1)];
  let d = distance(here, next.maneuver.location);
  if (d < 10 && index < steps.length - 2) {
    index++;
    next = steps[index + 1];
    d = distance(here, next.maneuver.location);
  }
  let off = true;
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1],
      b = pts[i],
      x = b[0] - a[0],
      y = b[1] - a[1],
      t = Math.min(
        1,
        Math.max(
          0,
          ((here[0] - a[0]) * x + (here[1] - a[1]) * y) / (x * x + y * y || 1),
        ),
      );
    if (distance(here, [a[0] + x * t, a[1] + y * t]) < 75) {
      off = false;
      break;
    }
  }
  let arrived = distance(here, pts.at(-1)) < 25;
  $("details").querySelector("h3").textContent = arrived
    ? "Destination reached"
    : off
      ? "Off route"
      : instruction(next);
  $("details").querySelector("small").textContent = arrived
    ? "Near your destination"
    : off
      ? "Checking for a new route…"
      : fmt(d) + " straight-line to next turn";
  if (off && !arrived && Date.now() - lastRoute > 25000) route(true);
}
let peer,
  code = "",
  links = new Set();
function refresh() {
  let sharing = 0,
    pending = 0,
    showing = 0;
  $("connections").replaceChildren();
  for (let l of links) {
    let box = el("div"),
      label = l.c.peer.slice(6);
    box.append(el("strong", label));
    let state = el("small", "Connecting…");
    box.append(state);
    let buttons = row();
    if (l.incoming && l.until) {
      sharing++;
      state.textContent =
        "Sharing your GPS until " + new Date(l.until).toLocaleTimeString();
    } else if (l.incoming) {
      pending++;
      state.textContent = "Wants to see your live location";
      buttons.append(
        btn(
          "Share for 30 min",
          () => {
            if (!fresh()) {
              locate();
              state.textContent = "Allow GPS, then tap Share again";
              return;
            }
            l.until = Date.now() + 1800000;
            refresh();
            broadcast();
          },
          "primary",
        ),
      );
    } else if (l.pos) {
      showing++;
      state.textContent =
        "Last update " + new Date(l.seen).toLocaleTimeString();
      buttons.append(
        btn("Locate", () => {
          $("friends").close();
          follow = false;
          center(l.pos);
        }),
      );
    } else if (l.c.open) state.textContent = "Waiting for approval or GPS";
    buttons.append(
      btn(l.incoming && !l.until ? "Decline" : "Stop", () => drop(l), "danger"),
    );
    box.append(buttons);
    $("connections").append(box);
  }
  $("count").textContent = sharing
    ? "Sharing · " + sharing
    : pending
      ? "Requests · " + pending
      : showing
        ? "Friends · " + showing
        : "Friends";
  $("people").classList.toggle("active", !!(sharing || pending));
  $("fit").disabled = !showing;
}
function drop(l) {
  if (!links.delete(l)) return;
  l.marker?.remove();
  l.c.close();
  refresh();
}
function broadcast() {
  if (document.hidden || !fresh()) return;
  for (let l of links)
    if (l.incoming && l.until > Date.now() && l.c.open)
      l.c.send({ point: here });
}
function attach(c, incoming) {
  if (
    !/^vazhi-[A-F0-9]{12}$/.test(c.peer) ||
    links.size >= 16 ||
    [...links].some((l) => l.c.peer === c.peer && l.incoming === incoming)
  ) {
    c.close();
    return;
  }
  let l = { c, incoming, created: Date.now() };
  links.add(l);
  refresh();
  c.on("close", () => drop(l));
  c.on("error", () => drop(l));
  c.on("open", () => {
    refresh();
    if (incoming && !$("friends").open)
      note("New location request · open Friends");
  });
  c.on("data", (data) => {
    if (incoming || !links.has(l)) return;
    let p = data?.point;
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !p.every(Number.isFinite) ||
      Math.abs(p[0]) > 180 ||
      Math.abs(p[1]) > 90
    )
      return;
    l.pos = p;
    l.seen = Date.now();
    if (!l.marker)
      l.marker = new Marker({
        element: el("div", c.peer.slice(-3), "friend"),
      });
    l.marker.setLngLat(p).addTo(map);
    refresh();
  });
}
function end() {
  for (let l of links) drop(l);
  peer?.destroy();
  peer = null;
  code = "";
  $("code").textContent = "Connecting…";
  $("friends").close();
}
$("people").onclick = () => {
  $("friends").showModal();
  if (peer && !peer.destroyed) return;
  if (typeof Peer === "undefined") {
    $("code").textContent = "Sharing unavailable";
    return;
  }
  let id = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  let session = (peer = new Peer("vazhi-" + id, { secure: true }));
  session.on("open", () => {
    if (session === peer) {
      code = id;
      $("code").textContent = id;
    }
  });
  session.on("connection", (c) => attach(c, true));
  session.on("error", (err) => {
    if (session !== peer) return;
    if (err.type === "peer-unavailable") {
      for (let l of links) if (!l.c.open && !l.incoming) drop(l);
      $("other").setCustomValidity(
        "Friend unavailable. Check the code and try again.",
      );
      $("other").reportValidity();
    } else $("code").textContent = "Connection failed. End session and retry.";
  });
};
$("other").oninput = () => $("other").setCustomValidity("");
$("join").onsubmit = (e) => {
  e.preventDefault();
  let input = $("other"),
    id = input.value.trim().toUpperCase();
  if (!code || !id.match(/^[A-F0-9]{12}$/) || id === code) {
    input.setCustomValidity(
      "Wait for connection and enter a different 12-character code",
    );
    input.reportValidity();
    return;
  }
  attach(peer.connect("vazhi-" + id, { reliable: true }), false);
  input.value = "";
};
$("copy").onclick = async () => {
  if (code)
    try {
      await navigator.clipboard.writeText(code);
      $("copy").textContent = "Copied";
      setTimeout(() => ($("copy").textContent = "Copy code"), 1800);
    } catch {
      $("copy").textContent = "Select code";
    }
};
$("fit").onclick = () => {
  let points = [...links].map((l) => l.pos).filter(Boolean);
  if (fresh()) points.push(here);
  if (points.length) {
    $("friends").close();
    fit(points);
  }
};
$("stop").onclick = end;
window.addEventListener("pagehide", end);
setInterval(() => {
  for (let l of links) {
    if (
      (l.until && Date.now() >= l.until) ||
      (!l.until && !l.pos && Date.now() - l.created > 120000)
    )
      drop(l);
    else if (l.pos && Date.now() - l.seen > 30000) {
      l.pos = null;
      l.marker.remove();
      refresh();
    }
  }
  if (watch != null && !document.hidden && here && Date.now() - fix > 18000)
    navigator.geolocation.getCurrentPosition(onGPS, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 4500,
    });
  if (here && !fresh() && watch != null) {
    me.remove();
    $("status").textContent = "Waiting for fresh GPS…";
  }
  broadcast();
}, 5000);
locate();
