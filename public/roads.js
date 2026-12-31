// Leaflet grid tiles are 512 CSS pixels. OpenMapTiles uses one zoom level less.
const Roads = (() => {
  let source;
  const base = "https://tiles.openfreemap.org/planet";
  function template() {
    return (source ||= fetch(base, { signal: AbortSignal.timeout(12000) })
      .then((response) => response.json())
      .then((data) => data.tiles[0])
      .catch((error) => {
        source = null;
        throw error;
      }));
  }
  const classes = new Map([
    ["path", 0],
    ["track", 0],
    ["service", 1],
    ["minor", 2],
    ["unclassified", 2],
    ["tertiary", 3],
    ["secondary", 4],
    ["primary", 5],
    ["trunk", 6],
    ["motorway", 6],
  ]);
  const night = [
    "#203346",
    "#294159",
    "#385773",
    "#51799b",
    "#6b9abc",
    "#80c7ed",
    "#b4eaff",
  ];
  const day = [
    "#dcdfe2",
    "#c9cdd1",
    "#adb3ba",
    "#949ba4",
    "#707984",
    "#414c59",
    "#101c29",
  ];
  const widths = [0.48, 0.59, 0.74, 0.96, 1.28, 1.85, 2.5];

  // Keep labels separate from the road tiles so names can cross tile edges.
  function details(tile, ctx, dark) {
    const { factor, dx, dy } = tile.crop,
      zoom = tile.zoom,
      layers = tile.vectorLayers;
    const labels = (tile.names = []);
    for (const key of [
      "landuse",
      "landcover",
      "water",
      "building",
      "place",
      "water_name",
      "transportation_name",
      "poi",
    ]) {
      if (key === "building" && zoom < 16) continue;
      const layer = layers[key];
      for (let i = 0; i < (layer?.length || 0); i++) {
        const f = layer.feature(i),
          p = f.properties,
          c = p.class;
        const scale = (512 * factor) / f.extent;
        if (f.type === 3) {
          let fill;
          if (key === "water") fill = dark ? "#0c3652" : "#a3d7f5";
          else if (key === "building") fill = dark ? "#1b3045" : "#d5dce5";
          else if (
            [
              "grass",
              "wood",
              "park",
              "pitch",
              "playground",
              "recreation_ground",
            ].includes(c)
          )
            fill = dark ? "#0e3536" : "#cceadc";
          else if (key === "landuse") fill = dark ? "#111e31" : "#e9edf4";
          if (!fill) continue;
          ctx.beginPath();
          for (const ring of f.loadGeometry()) {
            ring.forEach(({ x, y }, j) =>
              ctx[j ? "lineTo" : "moveTo"](x * scale - dx, y * scale - dy),
            );
            ctx.closePath();
          }
          ctx.fillStyle = fill;
          ctx.fill("evenodd");
          continue;
        }
        let name = p["name:en"] || p.name || p.ref;
        if (!name || name.length > 48) continue;
        let kind = "place",
          priority = 0;
        if (key === "transportation_name") {
          kind = "street";
          priority = (classes.get(c) ?? 0) >= 4 ? 3 : 7;
          if (zoom < 15 && priority === 7) continue;
        } else if (key === "poi") {
          if (c === "railway") {
            kind = "station";
            priority = 2;
          } else if (
            [
              "park",
              "stadium",
              "attraction",
              "hospital",
              "university",
              "museum",
              "airport",
            ].includes(c)
          ) {
            kind = c === "park" ? "park" : "landmark";
            priority = 5;
          } else if (
            zoom >= 16 &&
            [
              "college",
              "school",
              "bus",
              "library",
              "fuel",
              "lodging",
              "restaurant",
              "cafe",
              "shop",
              "place_of_worship",
            ].includes(c)
          ) {
            kind = "local";
            priority = 10;
          } else continue;
        } else if (key === "water_name") {
          kind = "water";
          priority = 2;
        } else if (key === "place") {
          if (zoom > 14 && ["city", "state", "country"].includes(c)) continue;
          priority = ["neighbourhood", "quarter"].includes(c) ? 1 : 0;
        } else continue;
        const geom = f.loadGeometry();
        let x,
          y,
          angle = 0;
        if (f.type === 1) {
          x = geom[0][0].x * scale - dx;
          y = geom[0][0].y * scale - dy;
        } else if (f.type === 2) {
          let best = 0;
          for (const points of geom)
            for (let j = 1; j < points.length; j++) {
              const a = points[j - 1],
                b = points[j];
              const X = ((a.x + b.x) * scale) / 2 - dx,
                Y = ((a.y + b.y) * scale) / 2 - dy;
              if (X < 0 || Y < 0 || X > 512 || Y > 512) continue;
              const length = Math.hypot(b.x - a.x, b.y - a.y) * scale;
              if (length <= best) continue;
              best = length;
              x = X;
              y = Y;
              angle = Math.atan2(b.y - a.y, b.x - a.x);
              if (Math.abs(angle) > Math.PI / 2)
                angle += angle > 0 ? -Math.PI : Math.PI;
            }
          if (best < 13) continue;
        } else continue;
        if (x >= 0 && x < 512 && y >= 0 && y < 512)
          labels.push({ name, x, y, kind, priority, angle, rank: p.rank || 0 });
      }
    }
  }
  function installLabels(map, tiles) {
    const pane = map.createPane("streetNames");
    pane.style.cssText = "z-index:410;pointer-events:none";
    const canvas = L.DomUtil.create("canvas", "leaflet-zoom-hide", pane);
    const ctx = canvas.getContext("2d");
    let frame;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    function render() {
      frame = null;
      const { x: w, y: h } = map.getSize(),
        z = map.getZoom();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.width = w + "px";
        canvas.style.height = h + "px";
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = document.documentElement.dataset.theme === "dark";
      const occupied = [],
        names = new Set(),
        items = [];
      const bounds = map.getContainer().getBoundingClientRect();
      const obstacles = document.querySelectorAll(
        "header,#people,#tools,#sheet,.me,.friend,.live-name,.destination",
      );
      for (const el of obstacles) {
        const r = el.getBoundingClientRect();
        occupied.push([
          r.left - bounds.left - 3,
          r.top - bounds.top - 3,
          r.right - bounds.left + 3,
          r.bottom - bounds.top + 3,
        ]);
      }
      for (const tile of tiles.getContainer().querySelectorAll("canvas")) {
        if (tile.zoom !== z || !tile.names) continue;
        const r = tile.getBoundingClientRect();
        for (const a of tile.names) {
          const x = a.x + r.left - bounds.left,
            y = a.y + r.top - bounds.top;
          if (x > 0 && x < w && y > 0 && y < h) items.push({ ...a, x, y });
        }
      }
      items.sort((a, b) => a.priority - b.priority || a.rank - b.rank);
      const palette = dark
        ? {
            place: "#ebf7ff",
            street: "#b8d8ee",
            station: "#ffb16c",
            water: "#6dd8ff",
            park: "#68ebbe",
            landmark: "#abbdff",
            local: "#99bbd0",
          }
        : {
            place: "#172839",
            street: "#304660",
            station: "#a34700",
            water: "#106494",
            park: "#14704e",
            landmark: "#503b96",
            local: "#476481",
          };
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (let { name, x, y, kind, angle } of items) {
        if (names.has(name.toLowerCase())) continue;
        const place = kind === "place",
          street = kind === "street";
        const size = place ? 14 : street ? 11.5 : kind === "local" ? 11 : 12;
        ctx.font =
          (place ? 700 : street ? 500 : 600) +
          " " +
          size +
          "px -apple-system,BlinkMacSystemFont,Arial,sans-serif";
        if (place) name = name.toUpperCase();
        const width = ctx.measureText(name).width;
        if (width > w * 0.6) continue;
        const cos = Math.abs(Math.cos(angle)),
          sin = Math.abs(Math.sin(angle));
        const rx = (width * cos + size * sin) / 2 + 5,
          ry = (width * sin + size * cos) / 2 + 5;
        if (kind === "station") y -= 15;
        if (x - rx < 0 || y - ry < 0 || x + rx > w || y + ry > h - 14) continue;
        if (
          occupied.some(
            ([l, t, r, b]) =>
              x + rx > l && x - rx < r && y + ry > t && y - ry < b,
          )
        )
          continue;
        occupied.push([x - rx, y - ry, x + rx, y + ry]);
        names.add(name.toLowerCase());
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.lineWidth = 4;
        ctx.strokeStyle = dark ? "#061120f2" : "#fffffff0";
        ctx.strokeText(name, 0, 0);
        ctx.fillStyle = palette[kind];
        ctx.fillText(name, 0, 0);
        ctx.restore();
      }
      canvas.dataset.count = names.size;
    }
    tiles.on("tileload tileunload recolored", schedule);
    map.on("moveend zoomend resize layeradd layerremove tagschanged", schedule);
    new ResizeObserver(schedule).observe(document.getElementById("sheet"));
    schedule();
  }

  function paint(canvas) {
    const layers = canvas.vectorLayers;
    if (!layers) return;
    const dark = document.documentElement.dataset.theme === "dark";
    const ctx = canvas.getContext("2d");
    const z = canvas.zoom;
    const { factor, dx, dy } = canvas.crop;
    const ratio = canvas.width / 512;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = dark ? "#081322" : "#f4f6fa";
    ctx.fillRect(0, 0, 512, 512);
    details(canvas, ctx, dark);
    const roads = layers.transportation;
    const paths = widths.map(() => new Path2D());
    for (let i = 0; i < (roads?.length || 0); i++) {
      const f = roads.feature(i);
      if (f.type !== 2) continue;
      const level = classes.get(f.properties.class);
      if (level === undefined) continue;
      const scale = (512 * factor) / f.extent;
      for (const points of f.loadGeometry()) {
        const path = paths[level];
        path.moveTo(points[0].x * scale - dx, points[0].y * scale - dy);
        for (let j = 1; j < points.length; j++)
          path.lineTo(points[j].x * scale - dx, points[j].y * scale - dy);
      }
    }
    ctx.lineCap = ctx.lineJoin = "round";
    paths.forEach((path, i) => {
      ctx.strokeStyle = (dark ? night : day)[i];
      ctx.lineWidth = widths[i] * Math.max(0.55, 1 + (z - 14) * 0.16);
      if (dark && i >= 4) {
        ctx.save();
        ctx.lineWidth += i >= 5 ? 5 : 2;
        ctx.strokeStyle = i >= 5 ? "#169cff30" : "#488ed224";
        ctx.stroke(path);
        ctx.restore();
      }
      ctx.stroke(path);
    });
    const poi = layers.poi;
    ctx.fillStyle = dark ? "#ff811b" : "#dc5800";
    const positions = [];
    for (let i = 0; i < (poi?.length || 0); i++) {
      const f = poi.feature(i);
      if (f.type !== 1 || f.properties.class !== "railway") continue;
      const point = f.loadGeometry()[0][0];
      const x = (512 * factor * point.x) / f.extent - dx,
        y = (512 * factor * point.y) / f.extent - dy;
      if (positions.some(([a, b]) => Math.hypot(x - a, y - b) < 13)) continue;
      positions.push([x, y]);
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return L.GridLayer.extend({
    options: {
      tileSize: 512,
      minZoom: 1,
      maxZoom: 19,
      keepBuffer: 1,
      updateWhenIdle: false,
      attribution:
        '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>',
    },
    onAdd(map) {
      L.GridLayer.prototype.onAdd.call(this, map);
      installLabels(map, this);
    },
    createTile(coords, done) {
      const tile = document.createElement("canvas");
      tile.width = tile.height =
        512 * Math.min(2, Math.ceil(devicePixelRatio || 1));
      tile.zoom = coords.z;
      // Crop the source geometry above z14, keeping strokes at screen resolution.
      const factor = 2 ** Math.max(0, coords.z - 15);
      const address = {
        x: Math.floor(coords.x / factor),
        y: Math.floor(coords.y / factor),
        z: Math.min(coords.z - 1, 14),
      };
      tile.crop = {
        factor,
        dx: 512 * (coords.x % factor),
        dy: 512 * (coords.y % factor),
      };
      const load = async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const url = L.Util.template(await template(), address);
            const response = await fetch(url, {
              signal: AbortSignal.timeout(12000),
            });
            if (!response.ok) throw Error("Tile HTTP " + response.status);
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (tile.disposed) return;
            tile.vectorLayers = new MVT.VectorTile(new MVT.Pbf(bytes)).layers;
            paint(tile);
            done(null, tile);
            return;
          } catch (err) {
            if (tile.disposed) return;
            if (attempt) return done(err, tile);
            await new Promise((resolve) => setTimeout(resolve, 900));
          }
        }
      };
      load();
      return tile;
    },
    recolor() {
      this.getContainer().querySelectorAll("canvas").forEach(paint);
      this.fire("recolored");
    },
  });
})();
