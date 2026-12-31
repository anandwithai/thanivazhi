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
    "#252628",
    "#393a3e",
    "#56575c",
    "#77787d",
    "#a3a4a8",
    "#dedee1",
    "#fff",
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

  function paint(canvas) {
    const layers = canvas.vectorLayers;
    if (!layers) return;
    const dark = document.documentElement.dataset.theme === "dark";
    const ctx = canvas.getContext("2d");
    const z = canvas.zoom;
    const { factor, dx, dy } = canvas.crop;
    const ratio = canvas.width / 512;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = dark ? "#030304" : "#fafafa";
    ctx.fillRect(0, 0, 512, 512);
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
    },
  });
})();
