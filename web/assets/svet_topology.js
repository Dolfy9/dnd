const samePoint = ([x, y], [xx, yy]) => x === xx && y === yy;
export const junctionKeys = ["junctionStart", "junctionEnd"];

export function junctions(borders) {
  const result = new Map();
  borders.forEach((border, line) => junctionKeys.forEach(key => {
    const id = border[key];
    if (!id) return;
    const vertex = key === "junctionStart" ? 0 : border.body.length - 1, point = border.body[vertex];
    result.set(id, [...(result.get(id) ?? []), { line, vertex, point }]);
  }));
  return result;
}

const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const between = (a, x, b) => x >= Math.min(a,b) && x <= Math.max(a,b);
const interior = (p, a, b) => !samePoint(p, a) && !samePoint(p, b)
  && between(a[0], p[0], b[0]) && between(a[1], p[1], b[1]);
function crosses(a, b, c, d) {
  if (samePoint(a,b) || samePoint(c,d) || Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
      Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
      Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false;
  const ac = turn(a,b,c), ad = turn(a,b,d), ca = turn(c,d,a), cb = turn(c,d,b);
  return (ac * ad < 0 && ca * cb < 0) || (ac === 0 && interior(c,a,b)) ||
    (ad === 0 && interior(d,a,b)) || (ca === 0 && interior(a,c,d)) || (cb === 0 && interior(b,c,d)) ||
    ((samePoint(a,c) && samePoint(b,d)) || (samePoint(a,d) && samePoint(b,c)));
}

const segments = (line) => line?.body.slice(1).map((p, i) => [line.body[i], p]) ?? [];

const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
function crossingPoint(a, b, c, d) {
  const ac = turn(a,b,c), ad = turn(a,b,d);
  if (ac === ad) {
    return [a,b,c,d].filter(p => between(a[0], p[0], b[0]) && between(a[1], p[1], b[1])
      && between(c[0], p[0], d[0]) && between(c[1], p[1], d[1]))
      .sort((p,q) => p[0] - q[0] || p[1] - q[1])[0];
  }
  const t = ac / (ac - ad);
  return [c[0] + t * (d[0] - c[0]), c[1] + t * (d[1] - c[1])];
}
function crossingPairs(a, b, sameLine) {
  const found = [];
  const add = (point, i, j) => {
    const hit = found.find(crossing => near(crossing.point, point));
    if (hit) hit.segments.push([i,j]); else found.push({ point, segments: [[i,j]] });
  };
  for (let i = 0; i < a.length; i++) for (let j = sameLine ? i + 1 : 0; j < b.length; j++) {
    if (!crosses(...a[i], ...b[j])) continue;
    add(crossingPoint(...a[i], ...b[j]), i, j);
  }
  const vertices = new Map();
  for (let i = 1; i < a.length; i++) {
    const point = a[i][0];
    if (samePoint(a[i-1][0], point)) continue;
    let next = i;
    while (a[next] && samePoint(a[next][1], point)) next++;
    if (!a[next]) continue;
    const key = point.join(",");
    vertices.set(key, [...(vertices.get(key) ?? []), { point, before: a[i-1][0], after: a[next][1], index: i }]);
  }
  for (let j = 1; j < b.length; j++) {
    const point = b[j][0], before = b[j-1][0], others = vertices.get(point.join(","));
    if (!others || samePoint(before, point)) continue;
    let next = j;
    while (b[next] && samePoint(b[next][1], point)) next++;
    if (!b[next]) continue;
    for (const other of others) {
      if (sameLine && j <= other.index) continue;
      const rays = [other.before, other.after, before, b[next][1]].map(([x,y], i) =>
        ({ angle: (Math.atan2(y - point[1], x - point[0]) + 2 * Math.PI) % (2 * Math.PI), line: i < 2 }));
      rays.sort((u,v) => u.angle - v.angle);
      if (rays.every((ray, i) => ray.line !== rays[(i+1) % 4].line)
        && rays.every((ray, i) => i === 0 || ray.angle > rays[i-1].angle)) add(point, other.index, j);
    }
  }
  return found;
}
export function validateLines(lines, base, borders, checkBetween = borders) {
  if (borders) for (const [id, linked] of junctions(lines)) {
    if (new Set(linked.map(e => e.line)).size >= 2 &&
        (!linked[0].point || linked.some(e => !e.point || !samePoint(e.point, linked[0].point)))) {
      return `Rozpojený uzel hranic: ${id}.`;
    }
  }
  const edited = lines.map((line, i) => !base[i] || line.body !== base[i].body && JSON.stringify(line.body) !== JSON.stringify(base[i].body));
  for (let i = 0; i < lines.length; i++) {
    if (edited[i] && new Set(lines[i].body.map(p => p.join(","))).size < 2) return "Linie musí mít nejméně dva různé body.";
    for (let j = i; j < (checkBetween ? lines.length : i + 1); j++) {
      if (!edited[i] && !edited[j]) continue;
      const left = segments(lines[i]), right = segments(lines[j]);
      const next = crossingPairs(left, right, i === j);
      if (!next.length) continue;
      const oldLeft = segments(base[i]), oldRight = segments(base[j]);
      const original = crossingPairs(oldLeft, oldRight, i === j);
      const remaining = next.filter(hit => {
        const match = original.findIndex(old => near(old.point, hit.point));
        if (match < 0) return true;
        original.splice(match, 1);
        return false;
      });
      const matches = (old, hit) => left.length === oldLeft.length && right.length === oldRight.length
        && hit.segments.some(([a,b]) => old.segments.some(([c,d]) => a === c && b === d));
      if (remaining.some(hit => {
        const match = original.findIndex(old => matches(old, hit));
        if (match < 0) return true;
        original.splice(match, 1);
        return false;
      })) return `Křížení nebo překryv: ${lines[i].pozn || i+1} / ${lines[j].pozn || j+1}.`;
    }
  }
  return undefined;
}
