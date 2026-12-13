// Graphe des notes (comme la vue « Graphe » d'Obsidian) : fonctions pures, testées dans graphe.test.ts.
import type { GenreNote, GrapheNotes } from "../lib/api";
import { retention } from "../revision/fsrs";
import { statut, type Maitrise, type Statut } from "../revision/stats";

export type GenreNoeud = GenreNote | "chapitre" | "matiere";

export interface NoeudGraphe {
  id: string;
  titre: string;
  genre: GenreNoeud;
  matiere: string | null;
  chapitre: string | null;
  /** Chemin de la note ; nul pour les points « chapitre » et « matière ». */
  chemin: string | null;
  maitrise: Maitrise;
  statut: Statut;
  /** Nombre de traits qui touchent ce point. */
  degre: number;
}

export interface Graphe {
  noeuds: NoeudGraphe[];
  /** Paires d'indices dans `noeuds`. */
  aretes: [number, number][];
}

export interface OptionsGraphe {
  /** Relie chaque note à un point par chapitre, et chaque chapitre à sa matière. */
  parChapitre: boolean;
  /** Garde les pages d'accueil (elles relient tout à tout et brouillent le graphe). */
  avecAccueil: boolean;
  /** Matières cachées (`""` pour les notes sans matière). */
  matieresCachees: ReadonlySet<string>;
}

const vide = (): Maitrise => ({ moyenne: 0, vues: 0, total: 0 });

function cumuler(m: Maitrise, autre: Maitrise) {
  // `moyenne` est ici une somme de rétentions, divisée à la fin.
  m.moyenne += autre.moyenne;
  m.vues += autre.vues;
  m.total += autre.total;
}

const finir = (m: Maitrise): Maitrise => ({ ...m, moyenne: m.total ? m.moyenne / m.total : 0 });

export function construireGraphe(donnees: GrapheNotes, options: OptionsGraphe, maintenant = new Date()): Graphe {
  const noeuds: NoeudGraphe[] = [];
  const index = new Map<string, number>();
  const sommes = new Map<string, Maitrise>();

  for (const n of donnees.noeuds) {
    if (!options.avecAccueil && n.genre === "accueil") continue;
    if (options.matieresCachees.has(n.matiere ?? "")) continue;
    const somme = vide();
    for (const etat of n.cartes) cumuler(somme, { moyenne: retention(etat, maintenant), vues: etat ? 1 : 0, total: 1 });
    sommes.set(n.chemin, somme);
    index.set(n.chemin, noeuds.length);
    noeuds.push({
      id: n.chemin,
      titre: n.titre,
      genre: n.genre,
      matiere: n.matiere,
      chapitre: n.chapitre,
      chemin: n.chemin,
      maitrise: finir(somme),
      statut: "pas-commence",
      degre: 0,
    });
  }

  const vus = new Set<string>();
  const aretes: [number, number][] = [];
  const relier = (a: number, b: number) => {
    if (a === b) return;
    const cle = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    aretes.push([a, b]);
  };

  for (const l of donnees.liens) {
    const a = index.get(l.source);
    const b = index.get(l.cible);
    if (a !== undefined && b !== undefined) relier(a, b);
  }

  if (options.parChapitre) {
    const pointDe = (id: string, titre: string, genre: "chapitre" | "matiere", matiere: string | null, chapitre: string | null) => {
      let i = index.get(id);
      if (i === undefined) {
        i = noeuds.length;
        index.set(id, i);
        sommes.set(id, vide());
        noeuds.push({ id, titre, genre, matiere, chapitre, chemin: null, maitrise: vide(), statut: "pas-commence", degre: 0 });
      }
      return i;
    };
    const nbNotes = noeuds.length;
    for (let i = 0; i < nbNotes; i++) {
      const n = noeuds[i];
      if (!n.matiere) continue;
      const iMatiere = pointDe(`matiere:${n.matiere}`, n.matiere, "matiere", n.matiere, null);
      cumuler(sommes.get(`matiere:${n.matiere}`)!, sommes.get(n.id)!);
      if (!n.chapitre) {
        relier(i, iMatiere);
        continue;
      }
      const idChapitre = `chapitre:${n.matiere}|${n.chapitre}`;
      const iChapitre = pointDe(idChapitre, n.chapitre, "chapitre", n.matiere, n.chapitre);
      cumuler(sommes.get(idChapitre)!, sommes.get(n.id)!);
      relier(i, iChapitre);
      relier(iChapitre, iMatiere);
    }
    for (const n of noeuds) if (!n.chemin) n.maitrise = finir(sommes.get(n.id)!);
  }

  for (const [a, b] of aretes) {
    noeuds[a].degre++;
    noeuds[b].degre++;
  }
  for (const n of noeuds) n.statut = n.maitrise.total ? statut(n.maitrise) : "pas-commence";
  return { noeuds, aretes };
}

/** Voisins directs de chaque point (pour allumer ceux d'une note survolée). */
export function voisins(g: Graphe): Set<number>[] {
  const v = g.noeuds.map(() => new Set<number>());
  for (const [a, b] of g.aretes) {
    v[a].add(b);
    v[b].add(a);
  }
  return v;
}

/** Rayon d'un point : plus il a de liens, plus il est gros ; chapitres et matières ressortent. */
export function rayon(n: NoeudGraphe): number {
  const base = n.genre === "matiere" ? 12 : n.genre === "chapitre" ? 8 : 5;
  return base + Math.min(8, Math.sqrt(n.degre) * 1.3);
}

/** Notes sans aucun lien vers une autre note (hors points chapitre / matière). */
export function notesIsolees(donnees: GrapheNotes): GrapheNotes["noeuds"] {
  const relies = new Set<string>();
  for (const l of donnees.liens) {
    relies.add(l.source);
    relies.add(l.cible);
  }
  return donnees.noeuds.filter((n) => n.genre !== "accueil" && !relies.has(n.chemin));
}

/** Recherche sans accents ni majuscules dans les titres. */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}
