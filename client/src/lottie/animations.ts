/*
 * Our own Lottie animations, written as data. Nothing is downloaded.
 * To use a file from a designer: put the .json here, import it, and add it to the list at the bottom.
 */
type Point = [number, number];
type Key = { t: number; s: number[] };
const ease = { i: { x: [0.35], y: [1] }, o: { x: [0.65], y: [0] } };
const still = (k: number | number[]) => ({ a: 0, k });
const move = (keys: Key[]) => ({ a: 1, k: keys.map((key, n) => (n < keys.length - 1 ? { ...key, ...ease } : key)) });
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).concat(1);
const [BLUE, LIGHT, GREEN, WHITE, TRACE] = ['#2743a6', '#9db0ea', '#1f6b45', '#ffffff', '#f6cf4a'].map(rgb);

const fill = (c: number[], o = 100) => ({ ty: 'fl', c: still(c), o: still(o), r: 1 });
const stroke = (c: number[], w: number) => ({ ty: 'st', c: still(c), o: still(100), w: still(w), lc: 2, lj: 2 });
const circle = (d: number) => ({ ty: 'el', p: still([0, 0]), s: still([d, d]) });
const box = (w: number, h: number, r = 0) => ({ ty: 'rc', p: still([0, 0]), s: still([w, h]), r: still(r) });
const line = (points: Point[], closed = false) => ({ ty: 'sh', ks: still({ c: closed, v: points, i: points.map(() => [0, 0]), o: points.map(() => [0, 0]) } as never) });
/** Draws a line from its start to its end between two frames. */
const draw = (from: number, to: number) => ({ ty: 'tm', s: still(0), e: move([{ t: from, s: [0] }, { t: to, s: [100] }]), o: still(0), m: 1 });

let index = 0;
const layer = (shapes: object[], ks: Record<string, unknown>, op: number) => ({
  ddd: 0, ind: ++index, ty: 4, sr: 1, ip: 0, op, st: 0, bm: 0, ao: 0,
  ks: { o: still(100), r: still(0), p: still([0, 0, 0]), a: still([0, 0, 0]), s: still([100, 100, 100]), ...ks },
  shapes: [{ ty: 'gr', it: [...shapes, { ty: 'tr', p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) }] }],
});
const animation = (op: number, layers: object[], w = 100, h = 100) => ({ v: '5.7.0', fr: 60, ip: 0, op, w, h, ddd: 0, assets: [], layers });
const bubble = (x: number, y: number, d: number, from: number, op: number) =>
  layer([circle(d), stroke(LIGHT, 1.5)], { p: move([{ t: from, s: [x, y, 0] }, { t: from + 80, s: [x + 5, y - 48, 0] }]), o: move([{ t: from, s: [0] }, { t: from + 20, s: [90] }, { t: from + 80, s: [0] }]) }, op);

const loader = animation(72, [0, 1, 2].map((n) => layer([circle(16), fill(n === 1 ? TRACE : BLUE)], {
  p: move([{ t: n * 8, s: [26 + n * 24, 62, 0] }, { t: n * 8 + 18, s: [26 + n * 24, 36, 0] }, { t: n * 8 + 40, s: [26 + n * 24, 62, 0] }]),
  s: move([{ t: n * 8, s: [112, 86, 100] }, { t: n * 8 + 18, s: [94, 106, 100] }, { t: n * 8 + 40, s: [112, 86, 100] }]),
}, 72)));

const success = animation(60, [
  layer([line([[-15, 1], [-4, 12], [17, -11]]), draw(16, 36), stroke(WHITE, 7)], { p: still([50, 50, 0]) }, 60),
  layer([circle(72), fill(GREEN)], { p: still([50, 50, 0]), s: move([{ t: 0, s: [0, 0, 100] }, { t: 18, s: [112, 112, 100] }, { t: 28, s: [100, 100, 100] }]) }, 60),
  ...[0, 60, 120, 180, 240, 300].map((deg) => {
    const [x, y] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    return layer([circle(6), fill(LIGHT)], { p: move([{ t: 14, s: [50 + x * 30, 50 + y * 30, 0] }, { t: 44, s: [50 + x * 47, 50 + y * 47, 0] }]), o: move([{ t: 14, s: [100] }, { t: 48, s: [0] }]) }, 60);
  }),
]);

const empty = animation(150, [
  ...[-8, 0, 8].map((y, n) => layer([line([[-11, y], [n === 2 ? 3 : 11, y]]), stroke(LIGHT, 3)], { p: move([{ t: 0, s: [50, 52, 0] }, { t: 75, s: [50, 46, 0] }, { t: 150, s: [50, 52, 0] }]) }, 150)),
  layer([box(42, 52, 6), fill(WHITE), stroke(BLUE, 3)], { p: move([{ t: 0, s: [50, 52, 0] }, { t: 75, s: [50, 46, 0] }, { t: 150, s: [50, 52, 0] }]) }, 150),
  layer([circle(40), fill(LIGHT, 45)], { p: still([50, 88, 0]), s: move([{ t: 0, s: [100, 14, 100] }, { t: 75, s: [78, 10, 100] }, { t: 150, s: [100, 14, 100] }]) }, 150),
]);

/** A house draws itself like a drawing on paper, with bubbles rising beside it. */
const wall = (points: Point[], from: number, to: number, colour: number[], width = 3) => layer([line(points), draw(from, to), stroke(colour, width)], {}, 180);
const house = (walls: number[], details: number[]) => animation(180, [
  wall([[10, 84], [130, 84]], 0, 30, details), wall([[28, 84], [28, 46], [66, 20], [104, 46], [104, 84]], 14, 74, walls),
  wall([[18, 53], [66, 20], [114, 53]], 60, 92, walls, 4), wall([[58, 84], [58, 62], [74, 62], [74, 84]], 78, 104, TRACE),
  wall([[38, 54], [50, 54], [50, 66], [38, 66], [38, 54]], 92, 116, details), wall([[82, 54], [94, 54], [94, 66], [82, 66], [82, 54]], 100, 124, details),
  bubble(14, 76, 8, 60, 180), bubble(120, 74, 11, 84, 180), bubble(126, 60, 5, 98, 180),
], 140, 100);
const building = house(BLUE, LIGHT);
/** The same house in white lines, for use on blueprint blue. */
const blueprint = house(WHITE, LIGHT);

export const animations = { loader, success, empty, building, blueprint };
export type AnimationName = keyof typeof animations;
