"""육지 비트 지도 만들기: Natural Earth 1:10m land(TopoJSON) → frontend/src/lib/landmask.ts

사용:
  curl -o /tmp/ne/land-10m.json https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-10m.json
  python3 -I scripts/landmask.py /tmp/ne/land-10m.json frontend/src/lib/landmask.ts

범위는 북위 31.75~39.25°, 동경 123.75~131.75°, 0.05° 단위 (어종별 영역 색을 바다에만 칠하는 데 쓴다).
"""
import json, sys, base64, bisect
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
sx, sy = d['transform']['scale']; tx, ty = d['transform']['translate']
arcs = []
for a in d['arcs']:
    x = y = 0; pts = []
    for dx, dy in a:
        x += dx; y += dy
        pts.append((x * sx + tx, y * sy + ty))
    arcs.append(pts)
def arc(i):
    return arcs[i] if i >= 0 else arcs[~i][::-1]
def ring(idxs):
    pts = []
    for n, i in enumerate(idxs):
        a = arc(i)
        pts.extend(a if n == 0 else a[1:])
    return pts
rings = []
def polys(g):
    if g['type'] == 'Polygon': yield g['arcs']
    elif g['type'] == 'MultiPolygon': yield from g['arcs']
    elif g['type'] == 'GeometryCollection':
        for h in g['geometries']: yield from polys(h)
for poly in polys(d['objects']['land']):
    for r in poly:
        pts = ring(r)
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        if max(xs) < 122 or min(xs) > 134 or max(ys) < 30 or min(ys) > 41: continue
        rings.append(pts)
LAT0, LON0, STEP, NLAT, NLON = 31.75, 123.75, 0.05, 151, 161
edges = []
for pts in rings:
    for k in range(len(pts) - 1):
        edges.append((pts[k], pts[k + 1]))
bits = bytearray((NLAT * NLON + 7) // 8)
land = 0
for r in range(NLAT):  # 북쪽 행부터
    lat = LAT0 + (NLAT - 1 - r) * STEP
    xs = []
    for (x1, y1), (x2, y2) in edges:
        if (y1 > lat) != (y2 > lat):
            xs.append(x1 + (lat - y1) * (x2 - x1) / (y2 - y1))
    xs.sort()
    for c in range(NLON):
        lon = LON0 + c * STEP
        if bisect.bisect_left(xs, lon) % 2 == 1:
            k = r * NLON + c
            bits[k >> 3] |= 1 << (k & 7)
            land += 1
b64 = base64.b64encode(bytes(bits)).decode()
open(out, 'w').write(f"""// 육지 지도 (약 5km 단위). 어종별 영역 색을 바다에만 칠하려고 쓴다.
// 출처: Natural Earth 1:10m land (퍼블릭 도메인), world-atlas@2.0.2 land-10m.json을 래스터화.
// 행은 북쪽부터, 각 행은 서쪽부터. 비트 1 = 육지. 아주 작은 섬(5km 미만)은 빠질 수 있다.
// 다시 만들기: scripts/landmask.py

export const LAND = {{
  /** 남서쪽 픽셀 중심 */
  lat0: {LAT0},
  lon0: {LON0},
  step: {STEP},
  nlat: {NLAT},
  nlon: {NLON},
  bits: '{b64}'
}};

let decoded: Uint8Array | null = null;

/** r: 북쪽부터 행, c: 서쪽부터 열 */
export function isLandPx(r: number, c: number): boolean {{
  decoded ??= Uint8Array.from(atob(LAND.bits), (ch) => ch.charCodeAt(0));
  const k = r * LAND.nlon + c;
  return (decoded[k >> 3] & (1 << (k & 7))) !== 0;
}}
""")
print('rings', len(rings), 'edges', len(edges), 'land px', land, 'of', NLAT * NLON, 'b64', len(b64))
# 미리보기 (4칸마다)
for r in range(0, NLAT, 6):
    print(''.join('#' if bits[(r*NLON+c)>>3] & (1 << ((r*NLON+c)&7)) else '.' for c in range(0, NLON, 3)))
