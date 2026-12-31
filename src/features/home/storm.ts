/** Live lightning and circuit pulses, drawn over the artwork in the artwork's own pixels. */
export const ART = { width: 2576, height: 1449 };

type Point = readonly [x: number, y: number];

/** Where the painted lightning starts on the brain, and where it reaches to. */
const REACHES: [from: Point, to: Point][] = [
  [[880, 742], [470, 738]],
  [[850, 735], [560, 620]],
  [[835, 760], [600, 900]],
  [[1700, 735], [2120, 740]],
  [[1720, 725], [2010, 600]],
  [[1125, 530], [945, 330]],
  [[1120, 500], [1015, 325]],
  [[1495, 530], [1625, 330]],
  [[1510, 520], [1690, 335]],
  [[1195, 950], [1090, 1165]],
  [[1035, 915], [890, 1165]],
  [[1410, 1045], [1300, 1160]],
  [[1775, 890], [1900, 935]],
  [[810, 785], [690, 860]],
];

/** The painted circuit traces, from the title plate outwards and up from the lower left. */
const TRACES: Point[][] = [
  [[712, 126], [623, 126], [577, 81], [471, 81]],
  [[712, 147], [575, 147], [547, 118], [373, 118]],
  [[712, 168], [549, 168]],
  [[712, 189], [637, 189], [604, 223], [514, 223], [476, 187], [312, 187]],
  [[712, 209], [660, 209], [607, 259], [487, 259]],
  [[1864, 126], [1953, 126], [1998, 80], [2103, 80]],
  [[1864, 147], [1964, 147], [1994, 117], [2119, 117], [2160, 76], [2160, 0]],
  [[1864, 168], [1971, 168], [2004, 135], [2126, 135], [2176, 86], [2176, 0]],
  [[1864, 188], [1985, 188], [2019, 154], [2133, 154], [2192, 93], [2192, 0]],
  [[1864, 209], [1985, 209], [2004, 227], [2162, 227], [2200, 190]],
  [[1864, 231], [1935, 231], [1963, 259], [2005, 262]],
  [[0, 1248], [193, 1248], [266, 1324], [266, 1449]],
  [[369, 1449], [369, 1368], [464, 1271], [565, 1271]],
  [[405, 1449], [405, 1373], [472, 1307], [606, 1307], [660, 1247]],
  [[424, 1449], [424, 1388], [483, 1329], [615, 1329], [676, 1266], [739, 1266]],
  [[445, 1449], [445, 1398], [492, 1350], [720, 1350]],
];

const BRAIN = { x: 1288, y: 680, rx: 400, ry: 250 };
const PLATE: Point = [1288, 1226];

const GREEN = '0 255 136';
const CYAN = '94 240 255';
const YELLOW = '214 255 96';

interface Bolt {
  paths: { path: Path2D; width: number }[];
  color: string;
  born: number;
  life: number;
}
interface Pulse {
  trace: Point[];
  born: number;
}

const between = (low: number, high: number) => low + Math.random() * (high - low);
const oneOf = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** Midpoint displacement: keep splitting the line and nudging the middle sideways. */
function jagged(from: Point, to: Point, wildness: number): Point[] {
  let points: Point[] = [from, to];
  let nudge = Math.hypot(to[0] - from[0], to[1] - from[1]) * wildness;
  while (nudge > 5) {
    const next: Point[] = [points[0]!];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      const length = Math.hypot(bx - ax, by - ay) || 1;
      const shift = between(-nudge, nudge);
      next.push([(ax + bx) / 2 - ((by - ay) / length) * shift, (ay + by) / 2 + ((bx - ax) / length) * shift], points[i]!);
    }
    points = next;
    nudge /= 2.1;
  }
  return points;
}

function toPath(points: Point[]): Path2D {
  const path = new Path2D();
  points.forEach(([x, y], index) => (index === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
  return path;
}

function bolt(from: Point, to: Point, { width = 5, wildness = 0.16, color = CYAN, life = 260, delay = 0, forks = 2 } = {}): Bolt {
  const trunk = jagged(from, to, wildness);
  const paths = [{ path: toPath(trunk), width }];
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const reach = Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let i = 0; i < forks; i++) {
    const start = trunk[Math.floor(between(0.25, 0.8) * trunk.length)]!;
    const turn = angle + between(0.35, 0.9) * oneOf([-1, 1]);
    const length = reach * between(0.2, 0.42);
    const end: Point = [start[0] + Math.cos(turn) * length, start[1] + Math.sin(turn) * length];
    paths.push({ path: toPath(jagged(start, end, wildness)), width: width * 0.55 });
  }
  return { paths, color, born: performance.now() + delay, life };
}

export class Storm {
  private readonly canvas: HTMLCanvasElement;
  private readonly draw: CanvasRenderingContext2D;
  private bolts: Bolt[] = [];
  private pulses: Pulse[] = [];
  private flashAt = -Infinity;
  private next = { reach: 0, crawl: 0, pulse: 0 };
  private frame = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.draw = canvas.getContext('2d')!;
  }

  resize(width: number, height: number): void {
    const density = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * density);
    this.canvas.height = Math.round(height * density);
  }

  start(): void {
    if (this.frame === 0) this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.bolts = [];
    this.pulses = [];
    this.draw.setTransform(1, 0, 0, 1, 0, 0);
    this.draw.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** A thought goes in: up from the capture bar, through the <J/> plate, into the brain. */
  strike(): void {
    const now = performance.now();
    this.flashAt = now + 90;
    this.bolts.push(
      bolt([PLATE[0] + between(-90, 90), ART.height], [PLATE[0], 1290], { width: 9, color: GREEN, life: 380, forks: 1 }),
      bolt([PLATE[0], 1170], [BRAIN.x + between(-60, 60), BRAIN.y + 60], { width: 10, color: GREEN, life: 460, delay: 60, forks: 4 }),
    );
    for (const [from, to] of REACHES) {
      this.bolts.push(bolt(from, to, { width: 6, color: oneOf([CYAN, GREEN]), life: between(260, 480), delay: between(120, 300), forks: 3 }));
    }
    for (const trace of TRACES) this.pulses.push({ trace, born: now + between(100, 420) });
  }

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    this.spawn(now);
    const { draw, canvas } = this;
    const scale = canvas.width / ART.width;
    draw.setTransform(1, 0, 0, 1, 0, 0);
    draw.clearRect(0, 0, canvas.width, canvas.height);
    draw.setTransform(scale, 0, 0, scale, 0, 0);
    draw.lineCap = 'round';
    draw.lineJoin = 'round';
    draw.globalCompositeOperation = 'lighter';
    this.drawFlash(now);
    this.bolts = this.bolts.filter((item) => now < item.born + item.life);
    for (const item of this.bolts) if (now >= item.born) this.drawBolt(item, now);
    this.pulses = this.pulses.filter((pulse) => this.drawPulse(pulse, now));
  };

  private spawn(now: number): void {
    if (now >= this.next.reach) {
      const [from, to] = oneOf(REACHES);
      this.bolts.push(bolt(from, to, { color: oneOf([CYAN, CYAN, GREEN, YELLOW]), life: between(180, 340) }));
      this.next.reach = now + between(260, 1100);
    }
    if (now >= this.next.crawl) {
      const angle = between(0, Math.PI * 2);
      const distance = Math.sqrt(Math.random());
      const from: Point = [BRAIN.x + Math.cos(angle) * BRAIN.rx * distance, BRAIN.y + Math.sin(angle) * BRAIN.ry * distance];
      const to: Point = [from[0] + between(-190, 190), from[1] + between(-120, 120)];
      this.bolts.push(bolt(from, to, { width: 3.2, wildness: 0.22, color: oneOf([CYAN, GREEN]), life: between(120, 240), forks: 1 }));
      this.next.crawl = now + between(140, 480);
    }
    if (now >= this.next.pulse) {
      this.pulses.push({ trace: oneOf(TRACES), born: now });
      this.next.pulse = now + between(260, 900);
    }
  }

  private drawBolt({ paths, color, born, life }: Bolt, now: number): void {
    const age = (now - born) / life;
    // Bright at once, then a dip and a second surge on the way out.
    const strength = (1 - age) * (age > 0.3 && age < 0.45 ? 0.45 : 1);
    for (const { path, width } of paths) {
      this.stroke(path, width * 6, `rgb(${color} / ${0.07 * strength})`);
      this.stroke(path, width * 2.6, `rgb(${color} / ${0.24 * strength})`);
      this.stroke(path, width, `rgb(226 255 246 / ${0.92 * strength})`);
    }
  }

  private stroke(path: Path2D, width: number, style: string): void {
    this.draw.lineWidth = width;
    this.draw.strokeStyle = style;
    this.draw.stroke(path);
  }

  /** False once the pulse has run off the end of its trace. */
  private drawPulse({ trace, born }: Pulse, now: number): boolean {
    const head = ((now - born) / 1000) * 620;
    const tail = 120;
    if (head < 0) return true;
    let start = 0;
    let visible = false;
    for (let i = 1; i < trace.length; i++) {
      const [ax, ay] = trace[i - 1]!;
      const [bx, by] = trace[i]!;
      const length = Math.hypot(bx - ax, by - ay);
      const from = Math.max(0, head - tail - start);
      const to = Math.min(length, head - start);
      if (to > from) {
        visible = true;
        const at = (distance: number): Point => [ax + ((bx - ax) * distance) / length, ay + ((by - ay) * distance) / length];
        const path = toPath([at(from), at(to)]);
        const strength = 1 - (head - start - to) / tail;
        this.stroke(path, 16, `rgb(${GREEN} / ${0.13 * strength})`);
        this.stroke(path, 4.5, `rgb(150 255 200 / ${0.85 * strength})`);
      }
      start += length;
    }
    return visible;
  }

  private drawFlash(now: number): void {
    const age = (now - this.flashAt) / 620;
    if (age < 0 || age > 1) return;
    const { draw } = this;
    for (const [x, y, radius, power] of [
      [BRAIN.x, BRAIN.y, 760, 0.42],
      [PLATE[0], PLATE[1], 260, 0.6],
    ] as const) {
      const glow = draw.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, `rgb(${GREEN} / ${power * (1 - age) ** 2})`);
      glow.addColorStop(1, `rgb(${GREEN} / 0)`);
      draw.fillStyle = glow;
      draw.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  }
}
