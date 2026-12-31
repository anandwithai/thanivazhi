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
let line;
const latlng = (p) => [p[1], p[0]];
const map = L.map("map", {
  zoomControl: false,
  attributionControl: false,
  minZoom: 1,
  maxZoom: 19,
}).setView([12.976, 77.5946], 15);
L.control.attribution({ prefix: false }).addTo(map);
const tiles = new Roads().addTo(map);
tiles.on("tileunload", ({ tile }) => {
  tile.disposed = true;
  tile.vectorLayers = null;
});
tiles.on("tileerror", () =>
  note("Roads couldn't load. Check your connection and tap GPS to retry."),
);
$("appearance").value = preference;
function changeAppearance() {
  applyAppearance();
  tiles.recolor();
}
$("appearance").onchange = (event) => {
  preference = event.target.value;
  try {
    localStorage.setItem("appearance", preference);
  } catch {}
  changeAppearance();
};
systemDark.addEventListener("change", changeAppearance);
class Marker {
  constructor({ element }) {
    let node = element || el("div", "", "destination");
    let size = 22;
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
const myDot = el("div", "", "me");
const myTag = el("span", "", "live-name");
myDot.append(myTag);
const me = new Marker({ element: myDot });
// Separate nearby labels without displacing anyone's GPS dot.
function arrangeNames() {
  const used = [];
  const tags = Array.from(document.querySelectorAll(".live-name:not(:empty)"));
  const markers = tags.map((tag) => tag.parentElement.getBoundingClientRect());
  const limit = $("sheet").getBoundingClientRect().top;
  tags.forEach((tag, i) => {
    const r = markers[i],
      x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    const w = tag.offsetWidth,
      h = tag.offsetHeight;
    const shift = Math.max(
      5 + w / 2 - x,
      Math.min(innerWidth - 5 - w / 2 - x, 0),
    );
    let dy = -24 - h / 2;
    for (let n = 0; n < 16; n++) {
      const v = (n % 2 ? 1 : -1) * (19 + h / 2 + Math.floor(n / 2) * (h + 4));
      const box = {
        left: x + shift - w / 2,
        right: x + shift + w / 2,
        top: y + v - h / 2,
        bottom: y + v + h / 2,
      };
      if (box.top < 5 || box.bottom > limit - 4) continue;
      if (
        [...used, ...markers].some(
          (b) =>
            box.right + 3 > b.left &&
            box.left - 3 < b.right &&
            box.bottom + 3 > b.top &&
            box.top - 3 < b.bottom,
        )
      )
        continue;
      used.push(box);
      dy = v;
      break;
    }
    tag.style.transform =
      "translate(-50%,-50%) translate(" + shift + "px," + dy + "px)";
  });
}
map.on("moveend tagschanged layeradd layerremove", arrangeNames);
function cleanName(value) {
  if (typeof value !== "string") return "";
  return Array.from(
    value
      .slice(0, 100)
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "")
      .trim()
      .replace(/\s+/gu, " "),
  )
    .slice(0, 28)
    .join("");
}
let myName = "";
try {
  myName = cleanName(localStorage.getItem("displayName"));
} catch {}
$("displayName").value = myTag.textContent = myName;
$("displayName").oninput = () => {
  $("displayName").setCustomValidity("");
  $("profile").querySelector("button").textContent = "Save";
};
function saveName() {
  const input = $("displayName");
  const name = cleanName(input.value);
  if (!name) {
    input.setCustomValidity("Enter your name to continue.");
    input.focus();
    input.reportValidity();
    return false;
  }
  input.value = name;
  const changed = name !== myName;
  myName = myTag.textContent = name;
  try {
    localStorage.setItem("displayName", name);
    $("savedName").textContent =
      "Saved on this device. Visible when you request or share a location.";
  } catch {
    $("savedName").textContent = "Name saved for this session only.";
  }
  if (changed) {
    for (const l of links) if (!l.incoming && l.c.open) l.c.send({ name });
    broadcast();
    map.fire("tagschanged");
  }
  return true;
}
$("profile").onsubmit = (e) => {
  e.preventDefault();
  if (saveName()) {
    $("displayName").blur();
    $("profile").querySelector("button").textContent = "Saved";
  }
};
const fresh = () => here && Date.now() - fix < 30000;
const distance = (a, b) => map.distance(latlng(a), latlng(b));
const fmt = (m) =>
  m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m) + " m";
const center = (p, zoom = 16) =>
  map.setView(
    map.unproject(
      map
        .project(latlng(p), zoom)
        .add([
          0,
          innerWidth < 740
            ? Math.max(0, ($("sheet").offsetHeight - 38) / 2)
            : 0,
        ]),
      zoom,
    ),
    zoom,
    { animate: false },
  );
// The standalone iOS viewport can settle after the map is created.
let resizeFrame;
function syncViewport() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (document.hidden) return;
    map.invalidateSize({ animate: false, pan: true });

    if (follow && fresh()) center(here, map.getZoom());
  });
}
new ResizeObserver(syncViewport).observe($("map"));
window.visualViewport?.addEventListener("resize", syncViewport);
window.addEventListener("pageshow", syncViewport);
document.addEventListener("visibilitychange", syncViewport);
window.addEventListener("online", () => {
  tiles.redraw();
  syncViewport();
});
map.on("dragstart", () => (follow = false));
function onGPS(pos) {
  here = [pos.coords.longitude, pos.coords.latitude];
  fix = pos.timestamp;
  me.setLngLat(here);
  if (!map.hasLayer(me.marker)) me.addTo(map);
  if (myName) map.fire("tagschanged");
  $("status").textContent = "GPS · ±" + fmt(pos.coords.accuracy);
  if (follow) center(here, active ? 17 : map.getZoom());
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
  if (document.querySelector(".leaflet-tile:not(.leaflet-tile-loaded)"))
    tiles.redraw();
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
  line?.remove();
  line = null;
  $("details").replaceChildren();
  $("results").replaceChildren();
  $("query").value = "";
}
function row(...items) {
  let r = el("div", "", "row");
  r.append(...items);
  return r;
}
function select(coords, label, dropped = false) {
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
  if (!dropped) return center(coords);
  // Keep the current scale and move only far enough to clear the controls.
  const point = map.latLngToContainerPoint(latlng(coords));
  const sheet = $("sheet").getBoundingClientRect();
  const tools = $("tools").getBoundingClientRect();
  const bottom = point.x < sheet.right + 16 ? sheet.top - 20 : innerHeight - 24;
  const y = Math.min(Math.max(80, bottom), Math.max(80, point.y));
  const right =
    y > tools.top - 16 && y < tools.bottom + 16
      ? tools.left - 20
      : innerWidth - 18;
  const x = Math.min(right, Math.max(18, point.x));
  if (x !== point.x || y !== point.y)
    map.panBy([point.x - x, point.y - y], { animate: false });
}
map.on("click", (e) => {
  if (!active) select([e.latlng.lng, e.latlng.lat], "Dropped pin", true);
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
    line?.remove();
    line = L.polyline(points.map(latlng), {
      weight: 5,
      color: "#348cff",
    }).addTo(map);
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
    box.append(
      el("strong", l.name || "Friend"),
      el("small", "Session code · " + label),
    );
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
            if (!saveName()) return;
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
      l.c.send({ point: here, name: myName });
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
    if (!incoming && links.has(l)) c.send({ name: myName });
    refresh();
    if (incoming && !$("friends").open)
      note("New location request · open Friends");
  });
  c.on("data", (data) => {
    if (!links.has(l)) return;
    const name = cleanName(data?.name);
    if (incoming) {
      if (name && name !== l.name) {
        l.name = name;
        refresh();
      }
      return;
    }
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
    l.name = name || l.name || "Friend";
    if (!l.marker) {
      const dot = el("div", "", "friend");
      l.tag = el("span", "", "live-name");
      dot.append(l.tag);
      l.marker = new Marker({ element: dot });
    }
    l.tag.textContent = l.name;
    l.marker.setLngLat(p);
    if (!map.hasLayer(l.marker.marker)) l.marker.addTo(map);
    map.fire("tagschanged");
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
  if (!saveName()) return;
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
