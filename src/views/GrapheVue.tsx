// Graphe des cours, comme celui d'Obsidian : chaque note est un point, chaque lien [[...]] un trait.
// Couleur par matière, ou par maîtrise (rétention des cartes tirées de la note).
// Survol : la note et ses voisines s'allument ; clic : la note s'ouvre ; glisser : déplacer un point
// ou tout le graphe ; molette : zoom.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Search, Share2, Unlink } from "lucide-react";
import EntetePage from "../composants/EntetePage";
import Message from "../composants/Message";
import { api, EtatIndexation, GrapheNotes, messageErreur } from "../lib/api";
import { construireGraphe, normaliser, notesIsolees, rayon, voisins, type Graphe, type NoeudGraphe } from "../graphe/graphe";
import { creerSimulation, pas, prechauffer, type Point, type Simulation } from "../graphe/simulation";
import { couleurMatiere } from "../planning/grilleCalendrier";
import { LIBELLES_STATUT, type Statut } from "../revision/stats";

interface Props {
  onOuvrirNote: (chemin: string) => void;
  indexation: EtatIndexation | null;
}

type ModeCouleur = "matiere" | "maitrise";

const VARIABLES_STATUT: Record<Statut, string> = {
  solide: "--statut-bon",
  fragile: "--statut-alerte",
  "a-revoir": "--statut-critique",
  "pas-commence": "--graduation",
};

const SANS_MATIERE = "Sans matière";

interface Vue {
  x: number;
  y: number;
  zoom: number;
}

export default function GrapheVue({ onOuvrirNote, indexation }: Props) {
  const [donnees, setDonnees] = useState<GrapheNotes | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [mode, setMode] = useState<ModeCouleur>("matiere");
  const [parChapitre, setParChapitre] = useState(true);
  const [avecAccueil, setAvecAccueil] = useState(false);
  const [matieresCachees, setMatieresCachees] = useState<Set<string>>(new Set());
  const [recherche, setRecherche] = useState("");
  const [survol, setSurvol] = useState<number | null>(null);

  // Relu après chaque indexation : une note ajoutée apparaît sans quitter l'écran.
  useEffect(() => {
    api
      .grapheNotes()
      .then(setDonnees)
      .catch((e) => setErreur(messageErreur(e)));
  }, [indexation?.dernier]);

  const graphe = useMemo<Graphe | null>(
    () => (donnees ? construireGraphe(donnees, { parChapitre, avecAccueil, matieresCachees }) : null),
    [donnees, parChapitre, avecAccueil, matieresCachees],
  );
  const lesVoisins = useMemo(() => (graphe ? voisins(graphe) : []), [graphe]);
  const matieres = useMemo(() => {
    const m = new Set<string>();
    for (const n of donnees?.noeuds ?? []) m.add(n.matiere ?? "");
    return [...m].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "fr")));
  }, [donnees]);
  const isolees = useMemo(() => (donnees ? notesIsolees(donnees) : []), [donnees]);
  const trouves = useMemo(() => {
    const t = normaliser(recherche.trim());
    if (!t || !graphe) return [];
    return graphe.noeuds
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => normaliser(n.titre).includes(t))
      .slice(0, 8);
  }, [recherche, graphe]);
  const surligne = useMemo(() => new Set(trouves.map((t) => t.i)), [trouves]);

  const toile = useRef<HTMLCanvasElement>(null);
  /** Simulation en cours, avec l'identifiant de chaque point (pour garder les places quand le graphe change). */
  const sim = useRef<(Simulation & { ids: string[] }) | null>(null);
  const vue = useRef<Vue>({ x: 0, y: 0, zoom: 1 });
  const dessiner = useRef<() => void>(() => {});
  const animation = useRef<number | null>(null);

  // Nouvelle simulation à chaque changement du graphe ; les points déjà placés gardent leur place.
  useEffect(() => {
    if (!graphe) return;
    const anciens = new Map<number, Point>();
    const avant = sim.current;
    if (avant) {
      const parId = new Map(avant.ids.map((id, i) => [id, avant.points[i]]));
      graphe.noeuds.forEach((n, i) => {
        const p = parId.get(n.id);
        if (p) anciens.set(i, p);
      });
    }
    const s = { ...creerSimulation(graphe.noeuds.length, anciens), ids: graphe.noeuds.map((n) => n.id) };
    const rayons = graphe.noeuds.map(rayon);
    if (!anciens.size) prechauffer(s, graphe.aretes, rayons, 300);
    else s.alpha = 0.4;
    sim.current = s;
    relancer();
  }, [graphe]);

  const relancer = useCallback(() => {
    if (animation.current !== null) return;
    const boucle = () => {
      const s = sim.current;
      const g = grapheRef.current;
      const continuer = !!s && !!g && pas(s, g.aretes, g.noeuds.map(rayon));
      dessiner.current();
      animation.current = continuer ? requestAnimationFrame(boucle) : null;
    };
    animation.current = requestAnimationFrame(boucle);
  }, []);
  useEffect(
    () => () => {
      if (animation.current !== null) cancelAnimationFrame(animation.current);
    },
    [],
  );

  const grapheRef = useRef(graphe);
  grapheRef.current = graphe;

  const couleurNoeud = useCallback(
    (n: NoeudGraphe, styles: CSSStyleDeclaration) =>
      mode === "maitrise"
        ? styles.getPropertyValue(VARIABLES_STATUT[n.statut]).trim()
        : n.matiere
          ? couleurMatiere(n.matiere)
          : styles.getPropertyValue("--graduation").trim(),
    [mode],
  );

  // Dessin du graphe (canvas, net sur les écrans haute densité).
  dessiner.current = () => {
    const c = toile.current;
    const g = graphe;
    const s = sim.current;
    if (!c || !g || !s || s.points.length !== g.noeuds.length) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const largeur = c.clientWidth;
    const hauteur = c.clientHeight;
    if (c.width !== Math.round(largeur * dpr) || c.height !== Math.round(hauteur * dpr)) {
      c.width = Math.round(largeur * dpr);
      c.height = Math.round(hauteur * dpr);
    }
    const styles = getComputedStyle(c);
    const texte = styles.getPropertyValue("--texte").trim();
    const fond = styles.getPropertyValue("--fond-panneau").trim();
    const trait = styles.getPropertyValue("--bordure-forte").trim();
    const accent = styles.getPropertyValue("--accent").trim();
    const { x: vx, y: vy, zoom } = vue.current;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, largeur, hauteur);
    ctx.translate(largeur / 2 + vx, hauteur / 2 + vy);
    ctx.scale(zoom, zoom);

    // Dézoomé, les points rapetissent moins que le reste : ils restent visibles et cliquables.
    const echelle = zoom < 1 ? Math.pow(zoom, -0.6) : 1;
    const r = (n: NoeudGraphe) => rayon(n) * echelle;
    const actif = survol;
    const proches = actif !== null ? lesVoisins[actif] : null;
    const allume = (i: number) => actif === null || i === actif || !!proches?.has(i);

    ctx.lineWidth = 1 / zoom;
    for (const [a, b] of g.aretes) {
      const pa = s.points[a];
      const pb = s.points[b];
      const fort = actif !== null && (a === actif || b === actif);
      ctx.strokeStyle = fort ? accent : trait;
      ctx.globalAlpha = actif === null ? 0.8 : fort ? 1 : 0.15;
      ctx.lineWidth = (fort ? 1.8 : 1) / zoom;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    g.noeuds.forEach((n, i) => {
      const p = s.points[i];
      const ray = r(n);
      ctx.globalAlpha = allume(i) ? 1 : 0.2;
      ctx.fillStyle = couleurNoeud(n, styles);
      ctx.beginPath();
      ctx.arc(p.x, p.y, ray, 0, Math.PI * 2);
      ctx.fill();
      if (n.genre === "chapitre" || n.genre === "matiere") {
        ctx.lineWidth = 2 / zoom;
        ctx.strokeStyle = fond;
        ctx.stroke();
      }
      if (i === actif || surligne.has(i)) {
        ctx.lineWidth = 2.5 / zoom;
        ctx.strokeStyle = texte;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ray + 3 / zoom, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // Titres : toujours pour matières et chapitres, pour les notes quand on zoome ou qu'on les survole.
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    g.noeuds.forEach((n, i) => {
      const montre =
        i === actif ||
        surligne.has(i) ||
        !!proches?.has(i) ||
        (actif === null && (n.genre === "matiere" || (n.genre === "chapitre" && zoom > 0.3) || zoom > 1.4));
      if (!montre) return;
      const p = s.points[i];
      const taille = (n.genre === "matiere" ? 14 : 12) / Math.max(zoom, 0.6);
      ctx.font = `${n.genre === "matiere" || i === actif ? 600 : 500} ${taille}px Inter Variable, system-ui, sans-serif`;
      const titre = n.titre.length > 42 ? n.titre.slice(0, 40) + "…" : n.titre;
      const y = p.y + r(n) + 4 / zoom;
      ctx.globalAlpha = allume(i) ? 1 : 0.3;
      ctx.lineWidth = 3 / zoom;
      ctx.strokeStyle = fond;
      ctx.strokeText(titre, p.x, y);
      ctx.fillStyle = texte;
      ctx.fillText(titre, p.x, y);
    });
    ctx.globalAlpha = 1;
  };

  // Redessine quand l'apparence change (survol, couleurs, recherche) même si la simulation est arrêtée.
  useEffect(() => dessiner.current(), [survol, mode, surligne, graphe]);

  useEffect(() => {
    const c = toile.current;
    if (!c) return;
    const obs = new ResizeObserver(() => dessiner.current());
    obs.observe(c);
    return () => obs.disconnect();
  }, [donnees]);

  // Coordonnées souris → coordonnées du graphe, et point sous la souris.
  const versGraphe = (e: { clientX: number; clientY: number }) => {
    const c = toile.current!;
    const b = c.getBoundingClientRect();
    const { x, y, zoom } = vue.current;
    return { x: (e.clientX - b.left - b.width / 2 - x) / zoom, y: (e.clientY - b.top - b.height / 2 - y) / zoom };
  };
  const pointSous = (e: { clientX: number; clientY: number }): number | null => {
    const s = sim.current;
    const g = graphe;
    if (!s || !g) return null;
    const { x, y } = versGraphe(e);
    let meilleur: number | null = null;
    let distance = Infinity;
    s.points.forEach((p, i) => {
      const d = Math.hypot(p.x - x, p.y - y);
      const z = vue.current.zoom;
      const marge = rayon(g.noeuds[i]) * (z < 1 ? Math.pow(z, -0.6) : 1) + 4 / z;
      if (d < marge && d < distance) {
        meilleur = i;
        distance = d;
      }
    });
    return meilleur;
  };

  const glisse = useRef<{ point: number | null; depart: { x: number; y: number }; bouge: boolean } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const i = pointSous(e);
    glisse.current = { point: i, depart: { x: e.clientX, y: e.clientY }, bouge: false };
    if (i !== null && sim.current) sim.current.points[i].fixe = true;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = glisse.current;
    if (!g) {
      const i = pointSous(e);
      if (i !== survol) setSurvol(i);
      return;
    }
    const dx = e.clientX - g.depart.x;
    const dy = e.clientY - g.depart.y;
    if (!g.bouge && Math.hypot(dx, dy) < 4) return;
    g.bouge = true;
    if (g.point !== null && sim.current) {
      const p = sim.current.points[g.point];
      const pos = versGraphe(e);
      p.x = pos.x;
      p.y = pos.y;
      sim.current.alpha = Math.max(sim.current.alpha, 0.3);
      relancer();
    } else {
      vue.current.x += dx;
      vue.current.y += dy;
      g.depart = { x: e.clientX, y: e.clientY };
      dessiner.current();
    }
  };

  const onPointerUp = () => {
    const g = glisse.current;
    glisse.current = null;
    if (!g) return;
    if (g.point !== null && sim.current) sim.current.points[g.point].fixe = false;
    if (!g.bouge && g.point !== null) ouvrir(g.point);
  };

  const ouvrir = (i: number) => {
    const n = graphe?.noeuds[i];
    if (n?.chemin) onOuvrirNote(n.chemin);
    else if (n) centrerSur(i);
  };

  const centrerSur = (i: number) => {
    const p = sim.current?.points[i];
    if (!p) return;
    vue.current.zoom = Math.max(vue.current.zoom, 1.5);
    vue.current.x = -p.x * vue.current.zoom;
    vue.current.y = -p.y * vue.current.zoom;
    setSurvol(i);
    dessiner.current();
  };

  // Molette : zoom autour du pointeur (écouteur non passif pour bloquer le défilement de la page).
  useEffect(() => {
    const c = toile.current;
    if (!c) return;
    const molette = (e: WheelEvent) => {
      e.preventDefault();
      const b = c.getBoundingClientRect();
      const mx = e.clientX - b.left - b.width / 2;
      const my = e.clientY - b.top - b.height / 2;
      const v = vue.current;
      const nouveau = Math.min(4, Math.max(0.2, v.zoom * Math.exp(-e.deltaY * 0.0015)));
      v.x = mx - ((mx - v.x) * nouveau) / v.zoom;
      v.y = my - ((my - v.y) * nouveau) / v.zoom;
      v.zoom = nouveau;
      dessiner.current();
    };
    c.addEventListener("wheel", molette, { passive: false });
    return () => c.removeEventListener("wheel", molette);
  }, [donnees]);

  const recentrer = () => {
    const s = sim.current;
    const c = toile.current;
    if (!s || !c || !s.points.length) return;
    const xs = s.points.map((p) => p.x);
    const ys = s.points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const zoom = Math.min(2, Math.max(0.2, Math.min(c.clientWidth / (x1 - x0 + 120), c.clientHeight / (y1 - y0 + 120))));
    vue.current = { zoom, x: (-(x0 + x1) / 2) * zoom, y: (-(y0 + y1) / 2) * zoom };
    setSurvol(null);
    dessiner.current();
  };

  // Premier affichage : tout le graphe tient dans le cadre.
  const cadre = useRef(false);
  useEffect(() => {
    if (graphe && !cadre.current && sim.current) {
      cadre.current = true;
      recentrer();
    }
  }, [graphe]);

  const basculerMatiere = (m: string) =>
    setMatieresCachees((avant) => {
      const s = new Set(avant);
      if (s.has(m)) s.delete(m);
      else s.add(m);
      return s;
    });

  const noeudSurvole = survol !== null ? graphe?.noeuds[survol] : null;
  const nbNotes = graphe?.noeuds.filter((n) => n.chemin).length ?? 0;
  const nbLiens = donnees?.liens.length ?? 0;

  return (
    <div className="page page-large graphe-page">
      <EntetePage
        icone={Share2}
        surTitre="Ressources"
        titre="Graphe des cours"
        description="Chaque point est une note, chaque trait un lien entre deux notes. Clique sur un point pour ouvrir la note, glisse pour déplacer, molette pour zoomer."
        actions={
          <div className="segmente" role="radiogroup" aria-label="Couleur des points">
            <button role="radio" aria-checked={mode === "matiere"} className={"segment" + (mode === "matiere" ? " actif" : "")} onClick={() => setMode("matiere")}>
              Par matière
            </button>
            <button role="radio" aria-checked={mode === "maitrise"} className={"segment" + (mode === "maitrise" ? " actif" : "")} onClick={() => setMode("maitrise")}>
              Par maîtrise
            </button>
          </div>
        }
      />
      {erreur && <Message genre="erreur">{erreur}</Message>}

      <div className="rangee graphe-outils">
        <div className="champ-icone graphe-recherche">
          <Search className="icone" size={16} aria-hidden />
          <input
            className="champ"
            type="search"
            placeholder="Trouver une note…"
            aria-label="Trouver une note dans le graphe"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && trouves[0]) centrerSur(trouves[0].i);
            }}
          />
        </div>
        <label className="case">
          <input type="checkbox" checked={parChapitre} onChange={(e) => setParChapitre(e.target.checked)} />
          Relier par chapitre
        </label>
        <label className="case">
          <input type="checkbox" checked={avecAccueil} onChange={(e) => setAvecAccueil(e.target.checked)} />
          Pages d'accueil
        </label>
        <button className="bouton" onClick={recentrer}>
          <Crosshair size={15} aria-hidden /> Recentrer
        </button>
      </div>

      {trouves.length > 0 && (
        <ul className="graphe-trouves" aria-label="Notes trouvées">
          {trouves.map(({ n, i }) => (
            <li key={n.id}>
              <button className="lien-discret" onClick={() => centrerSur(i)} onDoubleClick={() => ouvrir(i)}>
                {n.titre}
                {n.genre === "chapitre" ? " (chapitre)" : n.genre === "matiere" ? " (matière)" : ""}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="graphe-cadre">
        <canvas
          ref={toile}
          className={"graphe-toile" + (survol !== null ? " sur-point" : "")}
          role="img"
          aria-label={`Graphe de ${nbNotes} notes et ${nbLiens} liens`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => !glisse.current && setSurvol(null)}
        />
        {noeudSurvole && (
          <div className="graphe-bulle" aria-live="polite">
            <strong>{noeudSurvole.titre}</strong>
            <span className="texte-doux">
              {noeudSurvole.genre === "matiere"
                ? "Matière"
                : noeudSurvole.genre === "chapitre"
                  ? noeudSurvole.matiere
                  : [noeudSurvole.matiere, noeudSurvole.chapitre].filter(Boolean).join(" · ") || "Hors matière"}
            </span>
            <span className="graphe-bulle-maitrise">
              <span className={"point-statut statut-" + noeudSurvole.statut} aria-hidden />
              {noeudSurvole.maitrise.total
                ? `${LIBELLES_STATUT[noeudSurvole.statut]} · ${Math.round(noeudSurvole.maitrise.moyenne * 100)} % retenu · ${noeudSurvole.maitrise.total} carte${noeudSurvole.maitrise.total > 1 ? "s" : ""}`
                : "Aucune carte"}
            </span>
          </div>
        )}
        {donnees && !donnees.noeuds.length && (
          <div className="etat-vide graphe-vide">
            <p>Aucune note pour l'instant. Ajoute des photos de cours ou des notes : elles apparaîtront ici.</p>
          </div>
        )}
      </div>

      <div className="graphe-legende">
        {mode === "matiere" ? (
          <div className="rangee" role="group" aria-label="Matières affichées">
            {matieres.map((m) => {
              const cachee = matieresCachees.has(m);
              return (
                <button
                  key={m || "_"}
                  className={"graphe-pastille" + (cachee ? " cachee" : "")}
                  aria-pressed={!cachee}
                  title={cachee ? "Afficher cette matière" : "Cacher cette matière"}
                  onClick={() => basculerMatiere(m)}
                >
                  <span className="graphe-point" style={{ background: m ? couleurMatiere(m) : "var(--graduation)" }} aria-hidden />
                  {m || SANS_MATIERE}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rangee petit">
            {(Object.keys(VARIABLES_STATUT) as Statut[]).map((s) => (
              <span key={s} className="case">
                <span className={"point-statut statut-" + s} aria-hidden /> {LIBELLES_STATUT[s]}
              </span>
            ))}
            <span className="texte-doux">Selon la rétention moyenne des cartes tirées de chaque note.</span>
          </div>
        )}
      </div>

      {isolees.length > 0 && (
        <details className="carte graphe-isolees">
          <summary>
            <Unlink size={15} aria-hidden /> {isolees.length} note{isolees.length > 1 ? "s" : ""} sans lien vers une autre note
          </summary>
          <ul>
            {isolees.map((n) => (
              <li key={n.chemin}>
                <button className="lien-discret" onClick={() => onOuvrirNote(n.chemin)}>
                  {n.titre}
                </button>
                <span className="texte-doux petit"> · {[n.matiere, n.chapitre].filter(Boolean).join(" · ") || "Hors matière"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
