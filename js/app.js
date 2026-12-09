// C-Note web — la même liste que sur l'iPhone, au clavier : consulter, chercher, modifier,
// ajouter par écrit, poser une question, lire le récap, transformer une idée en tâches.

import { creerDonnees } from "./donnees.js";

const D = creerDonnees();
const S = {
  session: null,
  elements: [],
  historique: false,     // afficher les éléments terminés ou abandonnés (60 derniers jours)
  recherche: "",
  choisi: null,          // id de l'élément ouvert dans le panneau
  liens: [],
  occupe: false,
  filtre: "tout",        // tout | jour | retard | tache | delegation | idee | note
};

const TYPES = {
  tache: { groupe: "Tâches", court: "Tâches", nom: "Tâche", icone: "✓", couleur: "var(--t-tache)" },
  delegation: { groupe: "En attente des autres", court: "Attente", nom: "Retour attendu", icone: "⏳", couleur: "var(--t-delegation)" },
  idee: { groupe: "Idées", court: "Idées", nom: "Idée", icone: "💡", couleur: "var(--t-idee)" },
  note: { groupe: "Notes", court: "Notes", nom: "Note", icone: "📝", couleur: "var(--t-note)" },
};
const STATUTS = { ouvert: "en cours", a_completer: "à compléter", fait: "fait", abandonne: "abandonné", reporte: "reporté" };
const PRIORITES = { haute: 1, normale: 2, basse: 3 };

// --- Outils ---------------------------------------------------------------------

const $ = (s) => document.querySelector(s);
const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sansAccents = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const aujourdhui = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
const plusJours = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const jourLisible = (iso) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
  .format(new Date(iso + "T00:00:00Z"));
const jourCourt = (horodatage) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Brussels" })
  .format(new Date(horodatage));
const estOuvert = (e) => ["ouvert", "a_completer"].includes(e.statut);
const enRetard = (e) => estOuvert(e) && e.echeance && e.echeance < aujourdhui();
const pourAujourdhui = (e) => estOuvert(e) && e.echeance === aujourdhui();
function quand(iso) {
  const ecart = Math.round((Date.parse(iso) - Date.parse(aujourdhui())) / 86400000);
  if (ecart === 0) return "aujourd'hui";
  if (ecart === -1) return "hier";
  if (ecart === 1) return "demain";
  return new Intl.DateTimeFormat("fr-FR", { weekday: ecart > 1 && ecart < 7 ? "long" : undefined, day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(iso + "T00:00:00Z"));
}
function prochainLundi() {
  const j = new Date(aujourdhui() + "T00:00:00Z").getUTCDay(); // 0 = dimanche
  return plusJours(aujourdhui(), ((8 - j) % 7) || 7);
}
const personnes = (e) => (e.liens ?? []).map((l) => l.personne?.nom).filter(Boolean);

let minuterie;
function toast(message, duree = 3500) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.add("visible");
  clearTimeout(minuterie);
  minuterie = setTimeout(() => t.classList.remove("visible"), duree);
}

async function tenter(action, message) {
  try {
    S.occupe = true;
    const r = await action();
    if (message) toast(message);
    return r;
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 6000);
    return undefined;
  } finally {
    S.occupe = false;
  }
}

// --- Démarrage ------------------------------------------------------------------

async function demarrer() {
  S.session = await D.session().catch(() => null);
  D.surChangement((s) => {
    const avant = !!S.session;
    S.session = s;
    if (avant !== !!s) { if (s) charger(); else afficher(); }
  });
  if (S.session) await charger(); else afficher();
}

async function charger() {
  const els = await tenter(() => D.elements(S.historique));
  if (els) S.elements = els;
  afficher();
  if (S.choisi) await ouvrir(S.choisi, false);
}

// --- Affichage principal --------------------------------------------------------

function afficher() {
  const app = $("#app");
  if (!S.session) { app.innerHTML = ecranConnexion(); return; }
  const focus = document.activeElement?.id;
  app.innerHTML = `
    <header class="entete">
      <div class="marque"><img src="icons/icon-192.png" alt="">C-Note${D.demo ? ' <span class="badge">démo</span>' : ""}</div>
      <input id="recherche" class="recherche" type="search" placeholder="Titre, projet, personne" value="${echapper(S.recherche)}">
      <button data-action="question"><span class="ic">💬</span>Question</button>
      <button data-action="recap"><span class="ic">☀️</span>Récap</button>
      <span class="espace"></span>
      <label class="note"><input type="checkbox" data-action="historique" ${S.historique ? "checked" : ""} style="width:auto;accent-color:var(--accent)"> Terminés (60 jours)</label>
      <button class="lien" data-action="deconnecter">Se déconnecter</button>
    </header>
    <div class="colonnes">
      <section>
        ${S.historique ? "" : enTete()}
        ${S.historique ? "" : `
        <div class="saisie">
          <form data-form="ajouter">
            <textarea id="dictee" name="texte" rows="2" placeholder="Écris comme tu dicterais : « rappelle-moi de valider le devis de Namur jeudi »"></textarea>
            <button class="principal" type="submit">Ajouter</button>
          </form>
        </div>`}
        ${listeGroupes()}
      </section>
      <aside class="panneau" id="panneau">${panneau()}</aside>
    </div>`;
  if (focus === "recherche") {
    const r = $("#recherche");
    r.focus();
    r.setSelectionRange(r.value.length, r.value.length);
  }
}

function ecranConnexion() {
  return `
    <div class="connexion">
      <img src="icons/icon-192.png" alt="">
      <h1>C-Note</h1>
      <p class="note">Entre l'e-mail ajouté dans les Réglages de l'app iPhone : tu recevras un lien de connexion.</p>
      <form data-form="connexion">
        <input name="email" type="email" required autocomplete="email" placeholder="ton@e-mail.fr">
        <button class="principal" type="submit">Recevoir le lien</button>
      </form>
    </div>`;
}

function filtrer(liste) {
  const mots = sansAccents(S.recherche).split(/\s+/).filter(Boolean);
  if (!mots.length) return liste;
  return liste.filter((e) => {
    const t = sansAccents([e.titre, e.description, e.projet?.nom, ...personnes(e)].join(" "));
    return mots.every((m) => t.includes(m));
  });
}

function enTete() {
  const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Brussels" }).format(new Date());
  const heure = +new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Brussels" }).format(new Date());
  const ouverts = S.elements.filter(estOuvert);
  const compteur = (filtre, n, libelle, couleur) =>
    `<button class="compteur ${S.filtre === filtre ? "actif" : ""}" style="--c:${couleur}" data-filtre="${filtre}"><b>${n}</b><span>${libelle}</span></button>`;
  const pastille = (filtre, nom, couleur = "var(--accent)") =>
    `<button class="pastille ${S.filtre === filtre ? "actif" : ""}" style="--c:${couleur}" data-filtre="${filtre}">${nom}</button>`;
  return `
    <div class="bonjour">
      <div class="date">${date.charAt(0).toUpperCase() + date.slice(1)}</div>
      <h2>${heure >= 18 || heure < 5 ? "Bonsoir" : "Bonjour"}</h2>
    </div>
    <div class="compteurs">
      ${compteur("jour", ouverts.filter(pourAujourdhui).length, "aujourd'hui", "var(--accent)")}
      ${compteur("retard", ouverts.filter(enRetard).length, "en retard", "var(--rouge)")}
      ${compteur("delegation", ouverts.filter((e) => e.type === "delegation").length, "attendus", "var(--t-delegation)")}
    </div>
    <div class="pastilles">
      ${pastille("tout", "Tout")}
      ${Object.entries(TYPES).map(([type, t]) => pastille(type, t.court, t.couleur)).join("")}
    </div>`;
}

function listeGroupes() {
  const els = filtrer(S.elements);
  const blocs = [];
  if (S.historique) {
    blocs.push(groupe("Terminés et abandonnés", els));
  } else if (S.filtre === "jour") {
    blocs.push(groupe("Pour aujourd'hui", els.filter(pourAujourdhui), "var(--accent)"));
  } else if (S.filtre === "retard") {
    blocs.push(groupe("En retard", els.filter(enRetard), "var(--rouge)"));
  } else if (TYPES[S.filtre]) {
    blocs.push(groupe(TYPES[S.filtre].groupe, els.filter((e) => e.type === S.filtre), TYPES[S.filtre].couleur));
  } else {
    const urgents = els.filter((e) => e.statut === "ouvert" && (enRetard(e) || pourAujourdhui(e)));
    const vus = new Set(urgents.map((e) => e.id));
    blocs.push(groupe("À traiter aujourd'hui", urgents, "var(--rouge)"));
    blocs.push(groupe("À compléter", els.filter((e) => e.statut === "a_completer"), "var(--accent)"));
    for (const [type, t] of Object.entries(TYPES)) {
      blocs.push(groupe(t.groupe, els.filter((e) => e.type === type && e.statut !== "a_completer" && !vus.has(e.id)), t.couleur));
    }
  }
  const html = blocs.join("");
  if (html) return html + (S.recherche ? boutonHistorique() : "");
  if (S.recherche) return `<p class="vide">Rien ne correspond.</p>${boutonHistorique()}`;
  if (S.filtre !== "tout" && !S.historique) return `<p class="vide">Rien ici pour l'instant. 🎉</p>`;
  return `<p class="vide">${S.historique ? "Rien de terminé ces 60 derniers jours." : "Rien en cours. Écris une première note ci-dessus."}</p>`;
}

const boutonHistorique = () =>
  `<p class="vide"><button data-action="chercher-partout">Demander à Claude dans tout l'historique</button></p>`;

function groupe(titre, liste, couleur = "var(--doux)") {
  if (!liste.length) return "";
  return `<div class="groupe"><h2 style="--c:${couleur}">${echapper(titre)} <small>${liste.length}</small></h2><div class="liste">${liste.map(ligne).join("")}</div></div>`;
}

function ligne(e) {
  const ferme = !estOuvert(e);
  const morceaux = [];
  if (e.echeance) {
    const classe = enRetard(e) ? "retard" : pourAujourdhui(e) ? "jour" : "";
    morceaux.push(`<span class="quand ${classe}">📅 ${quand(e.echeance)}${e.echeance_heure ? " à " + e.echeance_heure.slice(0, 5) : ""}</span>`);
  }
  if (e.projet?.nom) morceaux.push(echapper(e.projet.nom));
  if (personnes(e).length) morceaux.push(echapper(personnes(e).join(", ")));
  if (ferme) morceaux.push(STATUTS[e.statut]);
  if (S.historique) morceaux.unshift(TYPES[e.type].nom);
  return `
    <div class="ligne ${S.choisi === e.id ? "choisie" : ""} ${ferme ? "statut-ferme" : ""}" style="--c:${TYPES[e.type].couleur}" data-ouvrir="${e.id}">
      ${ferme ? "" : `<button class="coche" title="${e.type === "delegation" ? "Retour reçu" : "C'est fait"}" data-fait="${e.id}"></button>`}
      <div class="corps">
        <div class="titre">${echapper(e.titre)}</div>
        ${morceaux.length ? `<div class="details">${morceaux.join(" · ")}</div>` : ""}
      </div>
      ${e.priorite === 1 && !ferme ? '<span class="drapeau" title="Priorité haute">⚑</span>' : ""}
    </div>`;
}

// --- Panneau : fiche d'un élément ----------------------------------------------

function panneau() {
  const e = S.elements.find((x) => x.id === S.choisi) ?? S.fiche;
  if (!e || e.id !== S.choisi) {
    return `<p class="note">Choisis un élément pour le modifier.<br><br>
      Raccourcis : <b>/</b> chercher · <b>N</b> nouvelle note.</p>`;
  }
  const ferme = !estOuvert(e);
  const t = TYPES[e.type];
  const dates = [["Aujourd'hui", aujourdhui()], ["Demain", plusJours(aujourdhui(), 1)], ["Lundi", prochainLundi()],
    ["+1 semaine", plusJours(aujourdhui(), 7)], ["Sans date", ""]];
  const prio = [[1, "⚑ Haute", "var(--rouge)"], [2, "Normale", "var(--doux)"], [3, "↓ Basse", "var(--t-delegation)"]];
  return `
    <span class="etiquette" style="--c:${t.couleur}">${t.nom}</span>
    ${e.statut !== "ouvert" ? `<span class="etiquette" style="--c:var(--doux)">${STATUTS[e.statut]}</span>` : ""}
    <form data-form="fiche">
      <input class="titre-fiche" name="titre" value="${echapper(e.titre)}" required aria-label="Titre">
      <textarea name="description" rows="2" placeholder="Détails">${echapper(e.description)}</textarea>
      ${e.projet?.nom || personnes(e).length ? `<p class="note">👥 ${[e.projet?.nom, ...personnes(e)].filter(Boolean).map(echapper).join(" · ")}</p>` : ""}
      <h3>Échéance <span class="note" style="font-weight:400" id="echeance-lue">${e.echeance ? quand(e.echeance) : "aucune"}</span></h3>
      <div class="rangee segment" style="margin-bottom:8px">
        ${dates.map(([n, v]) => `<button type="button" data-date="${v}" class="${(e.echeance ?? "") === v ? "actif" : ""}">${n}</button>`).join("")}
      </div>
      <div class="rangee">
        <input name="echeance" type="date" value="${e.echeance ?? ""}" style="width:auto">
        <input name="heure" type="time" value="${e.echeance_heure?.slice(0, 5) ?? ""}" style="width:auto">
      </div>
      <h3>Priorité</h3>
      <div class="rangee segment">
        ${prio.map(([v, n, c]) => `<button type="button" data-priorite="${v}" style="--c:${c}" class="${e.priorite === v ? "actif" : ""}">${n}</button>`).join("")}
      </div>
      <input type="hidden" name="priorite" value="${e.priorite}">
      <div class="rangee" style="margin-top:16px"><button class="principal" type="submit">Enregistrer</button></div>
    </form>
    ${e.type === "idee" && !ferme ? `
      <hr class="separateur">
      <button class="principal grand" data-action="decouper">✨ Transformer en tâches</button>
      <p class="note">Claude propose des tâches ; tu choisis lesquelles garder.</p>` : ""}
    <hr class="separateur">
    <div class="rangee pleine">
      ${ferme ? `<button data-statut="ouvert">Rouvrir</button>` : `
        <button class="vert" data-statut="fait">✓ ${e.type === "delegation" ? "Retour reçu" : "C'est fait"}</button>
        <button class="danger" data-statut="abandonne">✕ Abandonner</button>`}
    </div>
    ${S.liens.length ? `<hr class="separateur"><h3>Liens</h3><div class="liens">${S.liens.map((l) => {
      const autre = l.source.id === e.id ? l.cible : l.source;
      const nature = l.nature === "issue_de" ? (l.source.id === e.id ? "Tâche issue de cette idée" : "Issue de l'idée")
        : l.nature === "doublon_fusionne" ? "Fusionné" : "Lié";
      return `<a data-ouvrir="${autre.id}"><span class="etiquette" style="--c:${TYPES[autre.type].couleur}">${TYPES[autre.type].nom}</span> ${echapper(autre.titre)}
        <small> · ${nature}${autre.statut !== "ouvert" ? " · " + STATUTS[autre.statut] : ""}</small></a>`;
    }).join("")}</div>` : ""}
    <p class="note" style="margin-top:16px">Noté le ${jourCourt(e.cree_le)}</p>`;
}

async function ouvrir(id, redessiner = true) {
  S.choisi = id;
  if (!S.elements.some((e) => e.id === id)) S.fiche = await tenter(() => D.element(id));
  S.liens = (await tenter(() => D.liens(id))) ?? [];
  if (redessiner) afficher(); else $("#panneau") && ($("#panneau").innerHTML = panneau());
}

async function modifier(id, champs, message) {
  await tenter(() => D.modifier(id, champs), message);
  await charger();
}

// --- Fenêtres ---------------------------------------------------------------------

const fenetre = () => $("#fenetre");
function ouvrirFenetre(html) {
  const f = fenetre();
  f.innerHTML = html;
  if (!f.open) f.showModal();
}
const fermerFenetre = () => fenetre().close();

function cadre(titre, contenu, pied) {
  return `<div class="contenu"><h2>${titre}</h2>${contenu}</div><div class="pied">${pied}</div>`;
}

// Ajout par écrit : même interprétation que la dictée, mêmes questions, même confirmation.
let capture = null;

async function ajouter(texte) {
  capture = { texte, dialogue: [], id: null, resultat: null, choix: [] };
  ouvrirFenetre(cadre("Nouvelle note", `<p class="chargement">Je réfléchis…</p>`, `<button data-action="fermer">Annuler</button>`));
  await interpreter();
}

async function interpreter() {
  const r = await tenter(() => D.fonction("cnote-interpreter", {
    transcription: capture.texte, dialogue: capture.dialogue, capture_id: capture.id ?? undefined,
  }));
  if (!r) { fermerFenetre(); return; }
  capture.id = r.capture_id;
  capture.resultat = r;
  capture.choix = r.elements.map(() => ({ garder: true, doublon: "separer" }));
  afficherCapture();
}

function afficherCapture() {
  const r = capture.resultat;
  const question = r.question ? `
    <div class="question"><b>${echapper(r.question)}</b>
      <form data-form="repondre" class="rangee" style="margin-top:8px">
        <input name="reponse" placeholder="Ta réponse" style="flex:1" autofocus>
        <button type="submit">Répondre</button>
      </form>
    </div>` : "";
  const elements = r.elements.map((e, i) => `
    <div class="proposition">
      <label class="titre"><input type="checkbox" data-garder="${i}" ${capture.choix[i].garder ? "checked" : ""}>
        ${TYPES[e.type].icone} ${echapper(e.titre)}</label>
      <div class="note">${echapper(e.resume_vocal)}</div>
      ${e.manquants.length ? `<div class="note" style="color:var(--accent)">Manque : ${e.manquants.join(", ")} → sera « à compléter »</div>` : ""}
      ${e.similaire ? `
        <div class="doublon">Ça ressemble à « ${echapper(e.similaire.titre)} » (noté le ${jourCourt(e.similaire.cree_le)}).<br>
          ${[["fusionner", "Fusionner"], ["relier", "Relier"], ["separer", "Garder séparé"]].map(([v, n]) =>
            `<label><input type="radio" name="doublon${i}" data-doublon="${i}" value="${v}" ${capture.choix[i].doublon === v ? "checked" : ""}> ${n}</label>`).join("")}
        </div>` : ""}
    </div>`).join("");
  const vide = r.incomprehensible || !r.elements.length
    ? `<p>Je n'ai pas compris. Reformule ou complète ci-dessous.</p>` : "";
  ouvrirFenetre(cadre("Nouvelle note", `
    <p class="note">« ${echapper(capture.texte)} »</p>
    ${question}${vide}${elements}
    <form data-form="corriger" class="rangee">
      <input name="correction" placeholder="Corriger : « non, c'est pour jeudi »" style="flex:1">
      <button type="submit">Corriger</button>
    </form>`,
    `<button data-action="fermer">Annuler</button>
     ${r.elements.length ? `<button class="principal" data-action="enregistrer-capture">Enregistrer</button>` : ""}`));
}

async function enregistrerCapture() {
  const r = capture.resultat;
  const aCompleter = !!r.question;
  const elements = r.elements.map((e, i) => ({ e, c: capture.choix[i] })).filter(({ c }) => c.garder).map(({ e, c }) => ({
    type: e.type, titre: e.titre, description: e.description, echeance: e.echeance, echeance_heure: e.echeance_heure,
    priorite: PRIORITES[e.priorite] ?? 2, statut: aCompleter || e.manquants.length ? "a_completer" : "ouvert",
    projet: e.projet, personnes: e.personnes,
    fusionner_avec: e.similaire && c.doublon === "fusionner" ? e.similaire.id : undefined,
    relier_a: e.similaire && c.doublon === "relier" ? e.similaire.id : undefined,
  }));
  if (!elements.length) { fermerFenetre(); return; }
  const ok = await tenter(() => D.confirmer(capture.id, elements), elements.length > 1 ? `C'est noté, ${elements.length} éléments.` : "C'est noté.");
  if (ok !== undefined) { fermerFenetre(); await charger(); }
}

// Question : préparation de réunion ou recherche dans tout l'historique.
async function poserQuestion(texte) {
  ouvrirFenetre(cadre("Question", formulaireQuestion(texte) + `<p class="chargement">Je cherche…</p>`, `<button data-action="fermer">Fermer</button>`));
  const r = await tenter(() => D.fonction("cnote-question", { texte }));
  if (!r) { ouvrirQuestion(texte); return; }
  ouvrirFenetre(cadre("Question", `${formulaireQuestion(texte)}
    <p>${echapper(r.reponse_vocale)}</p>
    ${r.elements.length ? `<div class="liens">${r.elements.map((e) => `<a data-ouvrir="${e.id}">${TYPES[e.type].icone} ${echapper(e.titre)}
      <small> · ${STATUTS[e.statut] ?? e.statut}${e.echeance ? " · " + jourLisible(e.echeance) : ""}</small></a>`).join("")}</div>` : ""}`,
    `<button data-action="fermer">Fermer</button>`));
}

const formulaireQuestion = (texte = "") => `
  <form data-form="question" class="rangee" style="margin-bottom:14px">
    <input name="texte" value="${echapper(texte)}" placeholder="« Je vois Mathieu et Marie », « qu'avais-je dit sur le CRM ? »" style="flex:1" autofocus>
    <button class="principal" type="submit">Demander</button>
  </form>`;

function ouvrirQuestion(texte = "") {
  ouvrirFenetre(cadre("Question", formulaireQuestion(texte), `<button data-action="fermer">Fermer</button>`));
}

// Récap, puis idées à revoir.
let recap = null;
async function lancerRecap() {
  ouvrirFenetre(cadre("Récap du jour", `<p class="chargement">Je prépare le récap…</p>`, `<button data-action="fermer">Fermer</button>`));
  recap = await tenter(() => D.fonction("cnote-recap", {}));
  if (!recap) { fermerFenetre(); return; }
  recap.choix = {};
  afficherRecap();
}

function afficherRecap() {
  const idees = recap.idees ?? [];
  ouvrirFenetre(cadre("Récap du jour", `
    <p class="texte-recap">${echapper(recap.texte)}</p>
    ${idees.length ? `<hr class="separateur"><h3>Idées à revoir</h3>${idees.map((i) => `
      <div class="proposition">💡 ${echapper(i.titre)}
        <div class="rangee" style="margin-top:6px">${recap.choix[i.id]
          ? `<span class="note">${recap.choix[i.id]}</span>`
          : `<button data-idee="${i.id}" data-choix="garder">Garder</button>
             <button data-idee="${i.id}" data-choix="transformer">Transformer en tâches</button>
             <button class="danger" data-idee="${i.id}" data-choix="abandonner">Abandonner</button>`}
        </div>
      </div>`).join("")}` : ""}`,
    `<button data-action="fermer">Fermer</button>`));
}

// Idée → tâches.
let decoupage = null;
async function decouper(idee) {
  decoupage = { idee, dialogue: [], taches: [], garder: [] };
  await proposerTaches();
}

async function proposerTaches() {
  ouvrirFenetre(cadre("Transformer en tâches", `<p>💡 ${echapper(decoupage.idee.titre)}</p><p class="chargement">Je réfléchis…</p>`,
    `<button data-action="fermer">Annuler</button>`));
  const r = await tenter(() => D.fonction("cnote-decouper", { element_id: decoupage.idee.id, dialogue: decoupage.dialogue }));
  if (!r) { fermerFenetre(); return; }
  decoupage.taches = r.taches;
  decoupage.garder = r.taches.map(() => true);
  ouvrirFenetre(cadre("Transformer en tâches", `
    <p>💡 ${echapper(decoupage.idee.titre)}</p>
    ${r.taches.map((t, i) => `
      <div class="proposition">
        <label class="titre"><input type="checkbox" data-tache="${i}" checked>
          <input data-titre-tache="${i}" value="${echapper(t.titre)}" style="font-weight:600"></label>
        ${t.echeance || t.personnes.length ? `<div class="note">${[t.echeance && jourLisible(t.echeance), t.personnes.join(", ")].filter(Boolean).join(" · ")}</div>` : ""}
      </div>`).join("")}
    <form data-form="ajuster" class="rangee">
      <input name="remarque" placeholder="Ajuster : « ajoute une tâche pour prévenir Sophie »" style="flex:1">
      <button type="submit">Refaire</button>
    </form>
    <p class="note">L'idée sera classée et reliée aux tâches enregistrées.</p>`,
    `<button data-action="fermer">Garder l'idée telle quelle</button>
     <button class="principal" data-action="enregistrer-taches">Enregistrer les tâches</button>`));
}

async function enregistrerTaches() {
  const taches = decoupage.taches.map((t, i) => ({ t, i })).filter(({ i }) => decoupage.garder[i]).map(({ t, i }) => ({
    type: "tache", titre: document.querySelector(`[data-titre-tache="${i}"]`)?.value.trim() || t.titre,
    echeance: t.echeance, priorite: PRIORITES[t.priorite] ?? 2, statut: "ouvert",
    projet: t.projet, personnes: t.personnes, issue_de: decoupage.idee.id,
  }));
  if (!taches.length) { toast("Aucune tâche cochée."); return; }
  const ok = await tenter(() => D.confirmer(null, taches), `C'est noté, ${taches.length} tâche${taches.length > 1 ? "s" : ""}. L'idée est classée.`);
  if (ok !== undefined) {
    fermerFenetre();
    if (recap?.choix && decoupage.idee.id in (recap.choix ?? {})) recap.choix[decoupage.idee.id] = "transformée";
    await charger();
  }
}

// --- Événements -------------------------------------------------------------------

document.addEventListener("click", async (ev) => {
  const c = ev.target.closest("[data-action],[data-ouvrir],[data-fait],[data-statut],[data-priorite],[data-idee],[data-filtre],[data-date]");
  if (!c) return;
  const e = S.elements.find((x) => x.id === S.choisi) ?? S.fiche;

  if (c.dataset.fait) {
    ev.stopPropagation();
    const el = S.elements.find((x) => x.id === c.dataset.fait);
    S.elements = S.elements.filter((x) => x.id !== c.dataset.fait);
    afficher();
    await modifier(c.dataset.fait, { statut: "fait" }, `« ${el?.titre} » : ${el?.type === "delegation" ? "retour reçu" : "fait"}.`);
    return;
  }
  if (c.dataset.ouvrir) {
    if (fenetre().open) fermerFenetre();
    if (S.historique && !S.elements.some((x) => x.id === c.dataset.ouvrir)) S.fiche = null;
    await ouvrir(c.dataset.ouvrir);
    return;
  }
  if (c.dataset.filtre) {
    S.filtre = S.filtre === c.dataset.filtre && c.dataset.filtre !== "tout" ? "tout" : c.dataset.filtre;
    afficher();
    return;
  }
  if (c.dataset.date !== undefined) {
    const form = c.closest("form");
    form.echeance.value = c.dataset.date;
    if (!c.dataset.date) form.heure.value = "";
    form.querySelectorAll("[data-date]").forEach((b) => b.classList.toggle("actif", b === c));
    $("#echeance-lue").textContent = c.dataset.date ? quand(c.dataset.date) : "aucune";
    return;
  }
  if (c.dataset.priorite) {
    const form = c.closest("form");
    form.priorite.value = c.dataset.priorite;
    form.querySelectorAll("[data-priorite]").forEach((b) => b.classList.toggle("actif", b === c));
    return;
  }
  if (c.dataset.statut && e) {
    const noms = { fait: e.type === "delegation" ? "retour reçu" : "fait", abandonne: "abandonné", ouvert: "rouvert" };
    await modifier(e.id, { statut: c.dataset.statut }, `« ${e.titre} » : ${noms[c.dataset.statut]}.`);
    return;
  }
  if (c.dataset.idee) {
    const idee = recap.idees.find((i) => i.id === c.dataset.idee);
    if (c.dataset.choix === "garder") recap.choix[idee.id] = "gardée";
    if (c.dataset.choix === "abandonner") {
      await tenter(() => D.modifier(idee.id, { statut: "abandonne" }));
      recap.choix[idee.id] = "abandonnée";
      charger();
    }
    if (c.dataset.choix === "transformer") { recap.choix[idee.id] = undefined; await decouper(idee); return; }
    afficherRecap();
    return;
  }

  switch (c.dataset.action) {
    case "fermer": fermerFenetre(); break;
    case "deconnecter": await D.deconnecter(); S.session = null; S.elements = []; afficher(); break;
    case "question": ouvrirQuestion(); break;
    case "chercher-partout": poserQuestion(`Qu'est-ce que j'ai noté sur : ${S.recherche} ?`); break;
    case "recap": lancerRecap(); break;
    case "enregistrer-capture": enregistrerCapture(); break;
    case "enregistrer-taches": enregistrerTaches(); break;
    case "demain": if (e) await modifier(e.id, { statut: "ouvert", echeance: plusJours(aujourdhui(), 1) }, `« ${e.titre} » : reporté à demain.`); break;
    case "decouper": if (e) decouper({ id: e.id, titre: e.titre }); break;
  }
});

document.addEventListener("change", async (ev) => {
  const t = ev.target;
  if (t.name === "echeance" && t.form?.dataset.form === "fiche") {
    t.form.querySelectorAll("[data-date]").forEach((b) => b.classList.toggle("actif", b.dataset.date === t.value));
    $("#echeance-lue").textContent = t.value ? quand(t.value) : "aucune";
  }
  if (t.dataset.action === "historique") { S.historique = t.checked; S.choisi = null; S.liens = []; await charger(); }
  if (t.dataset.garder) capture.choix[+t.dataset.garder].garder = t.checked;
  if (t.dataset.doublon) capture.choix[+t.dataset.doublon].doublon = t.value;
  if (t.dataset.tache) decoupage.garder[+t.dataset.tache] = t.checked;
});

document.addEventListener("input", (ev) => {
  if (ev.target.id !== "recherche") return;
  S.recherche = ev.target.value;
  afficher();
});

document.addEventListener("submit", async (ev) => {
  const f = ev.target.closest("form[data-form]");
  if (!f) return;
  ev.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  switch (f.dataset.form) {
    case "connexion": {
      const email = v.email.trim().toLowerCase();
      const ok = await tenter(() => D.envoyerLien(email));
      if (ok !== undefined) f.outerHTML = `<p>Lien envoyé à <b>${echapper(email)}</b>. Ouvre-le dans ce navigateur pour te connecter.</p>`;
      break;
    }
    case "ajouter":
      if (v.texte.trim()) { await ajouter(v.texte.trim()); }
      break;
    case "repondre":
      if (!v.reponse.trim()) break;
      capture.dialogue.push({ question: capture.resultat.question, reponse: v.reponse.trim() });
      ouvrirFenetre(cadre("Nouvelle note", `<p class="chargement">Je réfléchis…</p>`, `<button data-action="fermer">Annuler</button>`));
      await interpreter();
      break;
    case "corriger":
      if (!v.correction.trim()) break;
      capture.dialogue.push({ question: "C'est bon ?", reponse: v.correction.trim(), correction: true });
      ouvrirFenetre(cadre("Nouvelle note", `<p class="chargement">Je corrige…</p>`, `<button data-action="fermer">Annuler</button>`));
      await interpreter();
      break;
    case "question":
      if (v.texte.trim()) await poserQuestion(v.texte.trim());
      break;
    case "ajuster":
      if (!v.remarque.trim()) break;
      decoupage.dialogue.push({ question: "C'est bon ?", reponse: v.remarque.trim(), correction: true });
      await proposerTaches();
      break;
    case "fiche": {
      const e = S.elements.find((x) => x.id === S.choisi) ?? S.fiche;
      const champs = {
        titre: v.titre.trim(), description: v.description.trim() || null,
        echeance: v.echeance || null, echeance_heure: v.echeance && v.heure ? v.heure : null, priorite: +v.priorite,
      };
      // Compléter un élément le sort de « à compléter ».
      if (e.statut === "a_completer" && (champs.echeance || ["idee", "note"].includes(e.type))) champs.statut = "ouvert";
      await modifier(e.id, champs, "Enregistré.");
      break;
    }
  }
});

document.addEventListener("keydown", (ev) => {
  // Entrée envoie la note (Maj + Entrée pour aller à la ligne).
  if (ev.target.id === "dictee" && ev.key === "Enter" && !ev.shiftKey) {
    ev.preventDefault();
    ev.target.form.requestSubmit();
    return;
  }
  if (fenetre().open || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
  if (ev.key === "/") { ev.preventDefault(); $("#recherche")?.focus(); }
  if (ev.key === "n" || ev.key === "N") { ev.preventDefault(); $("#dictee")?.focus(); }
});

demarrer();
