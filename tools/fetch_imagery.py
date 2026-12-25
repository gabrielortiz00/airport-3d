"""Fetch public-domain USGS NAIP orthophotos used as the ground albedo.

The bounding boxes must match IMAGERY in src/scene/airport/ground.ts.
Usage: uv run --with pillow tools/fetch_imagery.py
"""
import io, pathlib, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"
CACHE = pathlib.Path(__file__).resolve().parent / ".cache/imagery"
OUT = pathlib.Path(__file__).resolve().parent.parent / "public/imagery"
# name: (west, south, east, north), tiles per side, (width, height) per tile.
# width/height must equal the tile's degree aspect: exportImage silently pads the extent otherwise.
SETS = {
    "airport": ((-71.0375, 42.3445, -70.9835, 42.3845), 4, (1080, 800)),
    "region": ((-71.1096, 42.2916, -70.9096, 42.4396), 4, (1000, 740)),
}

def fetch(job):
    name, bbox, n, px, i, j = job
    w, s, e, nn = bbox
    dx, dy = (e - w) / n, (nn - s) / n
    assert abs(px[0] / px[1] - dx / dy) < 1e-3, "tile aspect must match its bbox"
    box = (w + i * dx, nn - (j + 1) * dy, w + (i + 1) * dx, nn - j * dy)
    q = urllib.parse.urlencode({"bbox": ",".join(f"{v:.7f}" for v in box), "bboxSR": 4326,
        "imageSR": 4326, "size": f"{px[0]},{px[1]}", "format": "jpg", "f": "image"})
    tile = CACHE / f"{name}_{n}_{px[0]}x{px[1]}_{i}_{j}.jpg"          # cached, so a failed run resumes
    if tile.exists():
        return job, Image.open(tile).convert("RGB")
    for attempt in range(8):
        try:
            with urllib.request.urlopen(f"{URL}?{q}", timeout=22) as r:
                data = r.read()
            im = Image.open(io.BytesIO(data)).convert("RGB")
            tile.write_bytes(data)
            return job, im
        except Exception as ex:  # transient 502/504s and stalls are common
            print("retry", name, i, j, ex, flush=True)
            time.sleep(1 + attempt)
    raise SystemExit(f"failed tile {name} {i},{j}: rerun to resume")

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = [(k, b, n, px, i, j) for k, (b, n, px) in SETS.items() for i in range(n) for j in range(n)]
    sheets = {k: Image.new("RGB", (n * px[0], n * px[1])) for k, (b, n, px) in SETS.items()}
    with ThreadPoolExecutor(4) as pool:
        for (name, _, _, px, i, j), im in pool.map(fetch, jobs):
            sheets[name].paste(im, (i * px[0], j * px[1]))
    for name, im in sheets.items():
        im.save(OUT / f"{name}.jpg", quality=84, optimize=True, progressive=True)
        print(name, im.size, (OUT / f"{name}.jpg").stat().st_size)

if __name__ == "__main__":
    main()
