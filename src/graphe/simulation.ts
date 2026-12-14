// Disposition « à ressorts » du graphe : les points se repoussent, les traits les rapprochent,
// une légère gravité garde l'ensemble au centre. La température (`alpha`) baisse à chaque pas
// jusqu'à l'arrêt ; on la remonte quand l'élève déplace un point.

export interface Point {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Point tenu à la souris : il ne bouge plus tout seul. */
  fixe?: boolean;
}

export interface Simulation {
  points: Point[];
  alpha: number;
}

const LONGUEUR = 46;
const RESSORT = 0.06;
const REPULSION = 900;
const GRAVITE = 0.03;
const FROTTEMENT = 0.6;
const DISTANCE_MAX2 = 400 * 400;

/** Points placés en spirale (disposition de départ stable, sans hasard : même graphe → même dessin). */
export function creerSimulation(nombre: number, anciens?: Map<number, Point>): Simulation {
  const points: Point[] = [];
  for (let i = 0; i < nombre; i++) {
    const ancien = anciens?.get(i);
    if (ancien) {
      points.push({ ...ancien, vx: 0, vy: 0, fixe: false });
      continue;
    }
    const r = 12 * Math.sqrt(i + 0.5);
    const angle = i * 2.399963; // angle d'or
    points.push({ x: r * Math.cos(angle), y: r * Math.sin(angle), vx: 0, vy: 0 });
  }
  return { points, alpha: 1 };
}

/** Un pas de calcul ; renvoie `false` quand le graphe est stable. */
export function pas(sim: Simulation, aretes: [number, number][], rayons: number[]): boolean {
  const { points } = sim;
  const n = points.length;
  const a = sim.alpha;
  if (a < 0.005) return false;

  // Répulsion entre toutes les paires (suffisant pour quelques centaines de notes).
  for (let i = 0; i < n; i++) {
    const p = points[i];
    for (let j = i + 1; j < n; j++) {
      const q = points[j];
      let dx = p.x - q.x;
      let dy = p.y - q.y;
      let d2 = dx * dx + dy * dy;
      if (d2 > DISTANCE_MAX2) continue;
      if (d2 < 0.01) {
        dx = (i - j) * 0.01;
        dy = 0.01;
        d2 = dx * dx + dy * dy;
      }
      const f = (REPULSION * a) / d2;
      p.vx += dx * f;
      p.vy += dy * f;
      q.vx -= dx * f;
      q.vy -= dy * f;
    }
  }

  // Ressorts le long des traits.
  for (const [i, j] of aretes) {
    const p = points[i];
    const q = points[j];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const cible = LONGUEUR + rayons[i] + rayons[j];
    const f = ((d - cible) / d) * RESSORT * a;
    p.vx += dx * f;
    p.vy += dy * f;
    q.vx -= dx * f;
    q.vy -= dy * f;
  }

  for (const p of points) {
    if (p.fixe) {
      p.vx = p.vy = 0;
      continue;
    }
    p.vx -= p.x * GRAVITE * a;
    p.vy -= p.y * GRAVITE * a;
    p.vx *= FROTTEMENT;
    p.vy *= FROTTEMENT;
    p.x += p.vx;
    p.y += p.vy;
  }
  sim.alpha *= 0.985;
  return true;
}

/** Fait tourner la simulation sans dessiner (pour partir d'un graphe déjà déplié). */
export function prechauffer(sim: Simulation, aretes: [number, number][], rayons: number[], pasMax: number) {
  for (let i = 0; i < pasMax && pas(sim, aretes, rayons); i++);
}
