import { describe, expect, it } from "vitest";
import type { GrapheNotes } from "../lib/api";
import { construireGraphe, normaliser, notesIsolees, rayon, voisins } from "./graphe";
import { creerSimulation, pas, prechauffer } from "./simulation";

const maintenant = new Date("2026-12-13T12:00:00Z");
const revue = JSON.stringify({
  due: "2026-12-20T12:00:00Z",
  stability: 30,
  difficulty: 5,
  elapsed_days: 1,
  scheduled_days: 7,
  learning_steps: 0,
  reps: 3,
  lapses: 0,
  state: 2,
  last_review: "2026-12-12T12:00:00Z",
});

const donnees: GrapheNotes = {
  noeuds: [
    { chemin: "SVT/C1/Cours.md", titre: "Cours", matiere: "SVT", chapitre: "C1", genre: "cours", cartes: [revue, null] },
    { chemin: "SVT/C1/Fiche.md", titre: "Fiche", matiere: "SVT", chapitre: "C1", genre: "fiche_synthese", cartes: [] },
    { chemin: "SVT/Accueil.md", titre: "Accueil", matiere: "SVT", chapitre: null, genre: "accueil", cartes: [] },
    { chemin: "Maths/C2/Évolution.md", titre: "Évolution", matiere: "Maths", chapitre: "C2", genre: "cours", cartes: [] },
  ],
  liens: [
    { source: "SVT/C1/Fiche.md", cible: "SVT/C1/Cours.md" },
    { source: "SVT/Accueil.md", cible: "SVT/C1/Cours.md" },
    { source: "SVT/C1/Cours.md", cible: "Inconnue.md" },
  ],
};

const options = { parChapitre: false, avecAccueil: false, matieresCachees: new Set<string>() };

describe("graphe des notes", () => {
  it("garde les liens entre notes affichées, sans les pages d'accueil", () => {
    const g = construireGraphe(donnees, options, maintenant);
    expect(g.noeuds.map((n) => n.titre)).toEqual(["Cours", "Fiche", "Évolution"]);
    expect(g.aretes).toEqual([[1, 0]]);
    expect(g.noeuds[0].degre).toBe(1);
  });

  it("calcule la maîtrise d'une note à partir de ses cartes", () => {
    const g = construireGraphe(donnees, options, maintenant);
    const cours = g.noeuds[0];
    expect(cours.maitrise.total).toBe(2);
    expect(cours.maitrise.vues).toBe(1);
    expect(cours.maitrise.moyenne).toBeGreaterThan(0.4);
    expect(cours.maitrise.moyenne).toBeLessThan(0.5);
    expect(cours.statut).toBe("a-revoir");
    expect(g.noeuds[1].statut).toBe("pas-commence");
  });

  it("ajoute des points chapitre et matière quand on relie par chapitre", () => {
    const g = construireGraphe(donnees, { ...options, parChapitre: true }, maintenant);
    const chapitre = g.noeuds.findIndex((n) => n.id === "chapitre:SVT|C1");
    const matiere = g.noeuds.findIndex((n) => n.id === "matiere:SVT");
    expect(chapitre).toBeGreaterThan(-1);
    expect(matiere).toBeGreaterThan(-1);
    const v = voisins(g);
    expect([...v[chapitre]].sort()).toEqual([0, 1, matiere].sort());
    expect(g.noeuds[chapitre].maitrise.total).toBe(2);
    expect(rayon(g.noeuds[matiere])).toBeGreaterThan(rayon(g.noeuds[0]));
  });

  it("cache les matières choisies", () => {
    const g = construireGraphe(donnees, { ...options, matieresCachees: new Set(["SVT"]) }, maintenant);
    expect(g.noeuds.map((n) => n.titre)).toEqual(["Évolution"]);
    expect(g.aretes).toEqual([]);
  });

  it("liste les notes sans lien", () => {
    expect(notesIsolees(donnees).map((n) => n.titre)).toEqual(["Évolution"]);
  });

  it("cherche sans tenir compte des accents", () => {
    expect(normaliser("Évolution")).toBe("evolution");
  });
});

describe("disposition", () => {
  it("rapproche les points reliés et finit par s'arrêter", () => {
    const sim = creerSimulation(3);
    const aretes: [number, number][] = [[0, 1]];
    prechauffer(sim, aretes, [4, 4, 4], 2000);
    expect(pas(sim, aretes, [4, 4, 4])).toBe(false);
    const d = (i: number, j: number) => Math.hypot(sim.points[i].x - sim.points[j].x, sim.points[i].y - sim.points[j].y);
    expect(d(0, 1)).toBeLessThan(d(0, 2));
    expect(sim.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});
