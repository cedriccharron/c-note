// C-Note web — accès aux données. Deux versions à l'interface identique :
// Supabase (réel) et démo (?demo dans l'adresse : données fictives, rien n'est envoyé).

import { CONFIG } from "./config.js";

const SELECTION = "id,type,titre,description,statut,echeance,echeance_heure,priorite,cree_le,"
  + "projet:projets(nom),liens:element_personnes(personne:personnes(nom))";

export function creerDonnees() {
  return new URLSearchParams(location.search).has("demo") ? donneesDemo() : donneesSupabase();
}

// --- Supabase ------------------------------------------------------------------

function donneesSupabase() {
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_CLE, {
    db: { schema: CONFIG.SCHEMA },
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const verifier = ({ data, error }) => {
    if (error) throw new Error(traduire(error.message));
    return data;
  };
  const adresse = location.origin + location.pathname;

  return {
    demo: false,
    async session() {
      // Retour du lien e-mail : ?code=… est échangé contre une session, puis retiré de l'adresse.
      const { data } = await sb.auth.getSession();
      if (location.search.includes("code=")) history.replaceState(null, "", adresse + location.hash);
      return data.session;
    },
    surChangement(rappel) { sb.auth.onAuthStateChange((_e, s) => rappel(s)); },
    async envoyerLien(email) {
      verifier(await sb.auth.signInWithOtp({
        email, options: { shouldCreateUser: false, emailRedirectTo: adresse },
      }));
    },
    async deconnecter() { await sb.auth.signOut(); },

    async elements(historique) {
      let q = sb.from("elements").select(SELECTION);
      if (historique) {
        const depuis = new Date(Date.now() - 60 * 86400000).toISOString();
        q = q.in("statut", ["fait", "abandonne", "reporte"]).gte("maj_le", depuis).order("maj_le", { ascending: false }).limit(200);
      } else {
        q = q.in("statut", ["ouvert", "a_completer"]).order("echeance", { ascending: true, nullsFirst: false })
          .order("priorite").order("cree_le", { ascending: false });
      }
      return verifier(await q);
    },
    async element(id) {
      return verifier(await sb.from("elements").select(SELECTION).eq("id", id).maybeSingle());
    },
    async modifier(id, champs) { verifier(await sb.from("elements").update(champs).eq("id", id)); },
    async liens(id) {
      const bout = "(id,type,titre,statut)";
      return verifier(await sb.from("liens")
        .select(`nature,source:elements!source_id${bout},cible:elements!cible_id${bout}`)
        .or(`source_id.eq.${id},cible_id.eq.${id}`).order("cree_le"));
    },
    async confirmer(captureId, elements) {
      return verifier(await sb.rpc("confirmer_capture", { p_capture_id: captureId, p_elements: elements }));
    },
    async fonction(nom, corps) {
      const { data, error } = await sb.functions.invoke(nom, { body: corps });
      if (error) {
        let message = error.message;
        try {
          const j = await error.context.json();
          message = j.erreur ?? j.message ?? message;
          if (j.utilisateur) message += ` (identifiant : ${j.utilisateur})`;
        } catch { /* réponse non JSON */ }
        throw new Error(message);
      }
      return data;
    },
  };
}

function traduire(m) {
  if (/rate limit|security purposes/i.test(m)) return "Trop de demandes : attends une minute avant de redemander un lien.";
  if (/signups not allowed|user not found/i.test(m)) return "Cet e-mail n'est rattaché à aucun compte C-Note. Ajoute-le d'abord dans les Réglages de l'app iPhone.";
  if (/fetch/i.test(m)) return "Pas de réseau.";
  return m;
}

// --- Démo --------------------------------------------------------------------------

function donneesDemo() {
  const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const p = (...noms) => noms.map((nom) => ({ personne: { nom } }));
  let base = [
    { id: "t1", type: "tache", titre: "Valider le devis du câblage de Namur", statut: "ouvert", echeance: jour(0), priorite: 1, projet: { nom: "Namur" }, liens: p("Mathieu Dubois") },
    { id: "t2", type: "tache", titre: "Préparer la note budgétaire 2027", statut: "ouvert", echeance: jour(-2), priorite: 2, projet: null, liens: [] },
    { id: "t3", type: "tache", titre: "Appeler le fournisseur de badges", statut: "a_completer", echeance: null, priorite: 2, projet: null, liens: [] },
    { id: "d1", type: "delegation", titre: "Retour de Marie sur le planning", statut: "ouvert", echeance: jour(1), priorite: 2, projet: { nom: "Helpdesk" }, liens: p("Marie Lambert") },
    { id: "i1", type: "idee", titre: "Unifier les trois helpdesks", description: "Un seul outil, une seule file", statut: "ouvert", echeance: null, priorite: 2, projet: { nom: "Helpdesk" }, liens: p("Karim") },
    { id: "n1", type: "note", titre: "Code du portail : 4512", statut: "ouvert", echeance: null, priorite: 3, projet: null, liens: [] },
    { id: "f1", type: "tache", titre: "Envoyer le compte rendu du CODIR", statut: "fait", echeance: jour(-5), priorite: 2, projet: null, liens: [] },
  ].map((e) => ({ description: null, echeance_heure: null, cree_le: new Date(Date.now() - 20 * 86400000).toISOString(), ...e }));
  let liens = [];
  const attendre = () => new Promise((r) => setTimeout(r, 300));

  return {
    demo: true,
    async session() { return { user: { email: "demo@exemple.fr" } }; },
    surChangement() {},
    async envoyerLien() {},
    async deconnecter() { location.search = ""; },
    async elements(historique) {
      const ouverts = ["ouvert", "a_completer"];
      return structuredClone(base.filter((e) => ouverts.includes(e.statut) !== historique));
    },
    async element(id) { return structuredClone(base.find((e) => e.id === id) ?? null); },
    async modifier(id, champs) { base = base.map((e) => (e.id === id ? { ...e, ...champs } : e)); },
    async liens(id) {
      const bout = (i) => { const e = base.find((x) => x.id === i); return { id: e.id, type: e.type, titre: e.titre, statut: e.statut }; };
      return liens.filter((l) => l.s === id || l.c === id).map((l) => ({ nature: l.n, source: bout(l.s), cible: bout(l.c) }));
    },
    async confirmer(_capture, elements) {
      await attendre();
      const ids = [];
      for (const el of elements) {
        if (el.fusionner_avec) { ids.push(el.fusionner_avec); continue; }
        const id = "x" + Math.random().toString(36).slice(2, 8);
        base.push({ id, type: el.type, titre: el.titre, description: el.description ?? null, statut: el.statut ?? "ouvert",
          echeance: el.echeance ?? null, echeance_heure: null, priorite: el.priorite ?? 2, cree_le: new Date().toISOString(),
          projet: el.projet ? { nom: el.projet } : null, liens: p(...(el.personnes ?? [])) });
        if (el.issue_de) { liens.push({ s: el.issue_de, c: id, n: "issue_de" }); base = base.map((e) => (e.id === el.issue_de ? { ...e, statut: "fait" } : e)); }
        if (el.relier_a) liens.push({ s: el.relier_a, c: id, n: "idee_liee" });
        ids.push(id);
      }
      return ids;
    },
    async fonction(nom, corps) {
      await attendre();
      if (nom === "cnote-interpreter") {
        const texte = corps.transcription;
        return {
          capture_id: "demo", question: null, incomprehensible: false,
          elements: [{
            type: "tache", titre: texte.slice(0, 60), description: null, projet: null, projet_nouveau: false,
            personnes: [], personnes_nouvelles: [], echeance: jour(3), echeance_heure: null, priorite: "normale",
            manquants: [], resume_vocal: `Tâche : ${texte.slice(0, 60)}, pour dans 3 jours.`,
            similaire: /devis/i.test(texte) ? { id: "t1", type: "tache", titre: "Valider le devis du câblage de Namur", cree_le: base[0].cree_le } : null,
          }],
        };
      }
      if (nom === "cnote-question") {
        return { genre: "recherche", reponse_vocale: `(démo) Voici ce que j'ai trouvé pour « ${corps.texte} ».`,
          elements: base.slice(0, 2).map(({ id, type, titre, statut, echeance }) => ({ id, type, titre, statut, echeance })) };
      }
      if (nom === "cnote-recap") {
        return { texte: "Bonjour. (démo) Aujourd'hui, valider le devis du câblage de Namur. Un retard : la note budgétaire.",
          rubriques: {}, idees: [{ id: "i1", titre: "Unifier les trois helpdesks" }] };
      }
      if (nom === "cnote-decouper") {
        const t = (titre) => ({ type: "tache", titre, description: null, projet: "Helpdesk", projet_nouveau: false, personnes: [],
          personnes_nouvelles: [], echeance: null, echeance_heure: null, priorite: "normale", manquants: [], resume_vocal: titre, similaire: null });
        return { taches: [t("Lister les outils des trois helpdesks"), t("Demander les volumes de tickets à Karim")],
          resume_vocal: "Je propose deux tâches." };
      }
      throw new Error("Inconnu en démo");
    },
  };
}
