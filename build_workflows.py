"""Assemble les 4 workflows n8n (dossier workflows/) à partir de config.json, code/ et page.html.

    python build_workflows.py              écrit les fichiers
    python build_workflows.py --verifier   n'écrit rien, échoue si les fichiers ne sont plus à jour
"""
import html
import json
import sys
import uuid
from pathlib import Path

RACINE = Path(__file__).resolve().parent
CONFIG = json.loads((RACINE / "config.json").read_text(encoding="utf-8"))
COMMUN = (RACINE / "code/_commun.js").read_text(encoding="utf-8").replace("__CONFIG__", json.dumps(CONFIG, ensure_ascii=False))
CHEMIN = "appel-manque"  # préfixe des adresses /webhook/...

# Tables de données n8n
DEMANDES, VISITES = "appels_demandes", "appels_visites"
COLONNES = {
    DEMANDES: [("ref", "string"), ("etape", "string"), ("details", "string")],
    VISITES: [("ref", "string"), ("iso", "string"), ("heure", "string"), ("commune", "string"),
              ("lat", "number"), ("lon", "number"), ("client", "string"), ("type", "string")],
}


# ----- Fabrique de nœuds -----

def identifiant(texte):
    """Identifiant stable : deux générations successives donnent exactement les mêmes fichiers."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"{CHEMIN}/{texte}"))


def noeud(nom, type_, version, x, y, params, **extra):
    return {"id": identifiant(f"{nom}/{x}/{y}"), "name": nom, "type": "n8n-nodes-base." + type_,
            "typeVersion": version, "position": [x * 220, y * 180], "parameters": params, **extra}


def code(nom, x, y, fichier):
    js = (RACINE / "code" / fichier).read_text(encoding="utf-8")
    return noeud(nom, "code", 2, x, y, {"jsCode": js.replace("//#inclure commun\n", COMMUN)})


def webhook(nom, x, y, chemin="", methode="POST", reponse="onReceived"):
    chemin = f"{CHEMIN}/{chemin}" if chemin else CHEMIN
    return noeud(nom, "webhook", 2.1, x, y, {"httpMethod": methode, "path": chemin, "responseMode": reponse, "options": {}},
                 webhookId=identifiant("webhook/" + chemin))


def repondre_json(nom, x, y, expression):
    return noeud(nom, "respondToWebhook", 1.1, x, y, {"respondWith": "json", "responseBody": expression, "options": {}})


def table(nom):
    return {"__rl": True, "mode": "name", "value": nom}


def filtre_ref(valeur):
    return {"conditions": [{"keyName": "ref", "condition": "eq", "keyValue": valeur}]}


def creer(nom, x, y, t):
    colonnes = [{"name": n, "type": ty} for n, ty in COLONNES[t]]
    return noeud(nom, "dataTable", 1.1, x, y, {"resource": "table", "operation": "create", "tableName": t,
                 "columns": {"column": colonnes}, "options": {"createIfNotExists": True}}, executeOnce=True)


def vider(nom, x, y, t):
    return noeud(nom, "dataTable", 1.1, x, y, {"resource": "table", "operation": "clear", "dataTableId": table(t)}, executeOnce=True)


def lire(nom, x, y, t, ref=None):
    params = {"resource": "row", "operation": "get", "dataTableId": table(t), "matchType": "allConditions", "returnAll": True}
    if ref:
        params["filters"] = filtre_ref(ref)
    return noeud(nom, "dataTable", 1.1, x, y, params, executeOnce=True, alwaysOutputData=True)


def ecrire(nom, x, y, t, operation="upsert", source="$json"):
    schema = [{"id": n, "displayName": n, "required": False, "defaultMatch": False, "display": True, "type": ty, "canBeUsedToMatch": True}
              for n, ty in COLONNES[t]]
    params = {"resource": "row", "operation": operation, "dataTableId": table(t), "options": {},
              "columns": {"mappingMode": "defineBelow", "matchingColumns": [], "schema": schema,
                          "value": {n: "={{ " + source + "." + n + " }}" for n, _ in COLONNES[t]}}}
    if operation == "upsert":
        params |= {"matchType": "allConditions", "filters": filtre_ref("={{ " + source + ".ref }}")}
    return noeud(nom, "dataTable", 1.1, x, y, params)


def si(nom, x, y, expression):
    condition = {"id": "c1", "leftValue": expression, "rightValue": "",
                 "operator": {"type": "boolean", "operation": "true", "singleValue": True}}
    return noeud(nom, "if", 2.2, x, y, {"options": {}, "conditions": {
        "combinator": "and", "conditions": [condition],
        "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2}}})


def email(nom, x, y, piece=None):
    """Nœud Gmail livré sans compte : le lecteur choisit le sien dans n8n."""
    options = {"appendAttribution": False}
    if piece:
        options["attachmentsUi"] = {"attachmentsBinary": [{"property": piece}]}
    return noeud(nom, "gmail", 2.1, x, y, {"sendTo": "={{ $json.destinataire }}", "subject": "={{ $json.sujet }}", "emailType": "html",
                 "message": "={{ $json.html }}", "options": options}, onError="continueRegularOutput")


def modele_local(nom, x, y, requete):
    """Appel à Ollama. En cas de panne, le workflow continue : les règles prennent le relais."""
    return noeud(nom, "httpRequest", 4.2, x, y, {"method": "POST", "url": CONFIG["ollama"]["url"] + "/api/chat", "sendBody": True,
                 "specifyBody": "json", "jsonBody": requete, "options": {"timeout": 45000}}, onError="continueRegularOutput")


def situer_commune(nom, x, y, commune):
    parametres = [("q", commune), ("type", "municipality"), ("limit", "10")]
    return noeud(nom, "httpRequest", 4.2, x, y, {"url": "https://data.geopf.fr/geocodage/search", "sendQuery": True,
                 "queryParameters": {"parameters": [{"name": n, "value": v} for n, v in parametres]}, "options": {"timeout": 8000}},
                 onError="continueRegularOutput", alwaysOutputData=True)


def page_html(nom, x, y):
    page = (RACINE / "page.html").read_text(encoding="utf-8").replace("__ENTREPRISE__", html.escape(CONFIG["entreprise"]))
    assert "{{" not in page, "n8n prendrait {{ pour une expression"
    entetes = {"entries": [{"name": "Content-Type", "value": "text/html; charset=utf-8"}]}
    return noeud(nom, "respondToWebhook", 1.1, x, y, {"respondWith": "text", "responseBody": page, "options": {"responseHeaders": entetes}})


# ----- Assemblage -----

def chaine(*noms):
    return list(zip(noms, noms[1:]))


def workflow(ident, nom, noeuds, liens, **reglages):
    """liens : (source, destination) ou (source, destination, numéro de sortie)."""
    connexions = {}
    for source, destination, *sortie in liens:
        sorties = connexions.setdefault(source, {"main": []})["main"]
        numero = sortie[0] if sortie else 0
        while len(sorties) <= numero:
            sorties.append([])
        sorties[numero].append({"node": destination, "type": "main", "index": 0})
    return {"id": ident, "name": nom, "active": False, "nodes": noeuds, "connections": connexions,
            "settings": {"executionOrder": "v1", "timezone": "Europe/Paris", **reglages}}


def appel_manque():
    return workflow("appelManque01", "Appel manqué - 1. Appel manqué", [
        webhook("Appel manqué", 0, 0, "appel", reponse="responseNode"),
        code("Ouvrir la demande", 1, 0, "d1-appel-manque.js"),
        ecrire("Enregistrer la demande", 2, 0, DEMANDES),
        repondre_json("Confirmer", 3, 0, "={{ JSON.stringify({ ref: $json.ref }) }}"),
        noeud("Attendre une réponse", "wait", 1.1, 4, 0, {"amount": 60, "unit": "seconds"}, webhookId=identifiant("attente")),
        lire("Relire la demande", 5, 0, DEMANDES, "={{ $('Ouvrir la demande').first().json.ref }}"),
        code("Relancer une seule fois", 6, 0, "d1b-relance.js"),
        ecrire("Enregistrer la relance", 7, 0, DEMANDES),
    ], chaine("Appel manqué", "Ouvrir la demande", "Enregistrer la demande", "Confirmer", "Attendre une réponse",
              "Relire la demande", "Relancer une seule fois", "Enregistrer la relance"))


def reponse_client():
    return workflow("appelManque02", "Appel manqué - 2. Réponse du client", [
        webhook("Réponse du client", 0, 0, "reponse"),
        lire("Lire la demande", 1, 0, DEMANDES, "={{ $json.body.ref }}"),
        code("Ajouter le message", 2, 0, "d2a-recevoir.js"),
        ecrire("Enregistrer le message", 3, 0, DEMANDES),
        modele_local("Lire le nom et la commune", 4, 0, "={{ JSON.stringify($('Ajouter le message').first().json.requete) }}"),
        code("Vérifier les informations", 5, 0, "d2b-verifier.js"),
        ecrire("Enregistrer l'analyse", 6, 0, DEMANDES),
        si("Il manque une information ?", 7, 0, "={{ $('Vérifier les informations').first().json.question }}"),
        noeud("Attendre le client", "noOp", 1, 8, -1, {}),
        situer_commune("Situer la commune", 8, 0, "={{ $('Vérifier les informations').first().json.commune }}"),
        lire("Lire l'agenda", 9, 0, VISITES),
        code("Grouper les visites par secteur", 10, 0, "d2c-proposer.js"),
        ecrire("Enregistrer la proposition", 11, 0, DEMANDES),
        si("Urgent ?", 11, 1, "={{ $json.urgent }}"),
        email("Alerter l'artisan", 12, 1),
    ], chaine("Réponse du client", "Lire la demande", "Ajouter le message", "Enregistrer le message", "Lire le nom et la commune",
              "Vérifier les informations", "Enregistrer l'analyse", "Il manque une information ?", "Attendre le client")
       + [("Il manque une information ?", "Situer la commune", 1)]
       + chaine("Situer la commune", "Lire l'agenda", "Grouper les visites par secteur", "Enregistrer la proposition")
       + chaine("Grouper les visites par secteur", "Urgent ?", "Alerter l'artisan"))


def choix_creneau():
    return workflow("appelManque03", "Appel manqué - 3. Choix du créneau", [
        webhook("Choix du créneau", 0, 0, "creneau"),
        lire("Lire la demande", 1, 0, DEMANDES, "={{ $json.body.ref }}"),
        lire("Lire l'agenda", 2, 0, VISITES),
        code("Vérifier que c'est libre", 3, 0, "d3-creneau.js"),
        ecrire("Enregistrer la demande", 4, -1, DEMANDES),
        si("Réservé ?", 4, 0, "={{ $json.ok }}"),
        ecrire("Ajouter à l'agenda", 5, 0, VISITES, "insert", "$json.visite"),
        email("Envoyer la fiche de visite", 5, 1, "agenda"),
    ], chaine("Choix du créneau", "Lire la demande", "Lire l'agenda", "Vérifier que c'est libre", "Réservé ?", "Ajouter à l'agenda")
       + [("Vérifier que c'est libre", "Enregistrer la demande"), ("Réservé ?", "Envoyer la fiche de visite")])


def page_demo():
    return workflow("appelManque04", "Appel manqué - 4. Page de démonstration", [
        webhook("Ouvrir la page", 0, 0, methode="GET", reponse="responseNode"),
        page_html("Afficher la page", 1, 0),

        webhook("Demander l'état", 0, 1, "etat", "GET", "responseNode"),
        lire("Lire les demandes", 1, 1, DEMANDES),
        lire("Lire l'agenda", 2, 1, VISITES),
        code("Préparer l'affichage", 3, 1, "d4-etat.js"),
        repondre_json("Envoyer l'état", 4, 1, "={{ JSON.stringify($json) }}"),

        webhook("Remettre à zéro", 0, 2, "remise-a-zero", "POST", "responseNode"),
        creer("Créer la table des demandes", 1, 2, DEMANDES),
        creer("Créer la table des visites", 2, 2, VISITES),
        vider("Vider les demandes", 3, 2, DEMANDES),
        vider("Vider les visites", 4, 2, VISITES),
        code("Exemples fictifs", 5, 2, "d5-exemples.js"),
        ecrire("Remplir l'agenda", 6, 2, VISITES, "insert"),
        repondre_json("Terminé", 7, 2, "={{ JSON.stringify({ ok: true }) }}"),
    ], chaine("Ouvrir la page", "Afficher la page")
       + chaine("Demander l'état", "Lire les demandes", "Lire l'agenda", "Préparer l'affichage", "Envoyer l'état")
       + chaine("Remettre à zéro", "Créer la table des demandes", "Créer la table des visites", "Vider les demandes",
                "Vider les visites", "Exemples fictifs", "Remplir l'agenda", "Terminé"),
       saveDataSuccessExecution="none")  # la page interroge l'état toutes les 1,5 s : inutile d'en garder la trace


FICHIERS = {
    "1-appel-manque.json": appel_manque,
    "2-reponse-client.json": reponse_client,
    "3-choix-creneau.json": choix_creneau,
    "4-page-demo.json": page_demo,
}


def main():
    verifier = "--verifier" in sys.argv[1:]
    perimes = []
    for nom, construire in FICHIERS.items():
        chemin = RACINE / "workflows" / nom
        attendu = json.dumps(construire(), ensure_ascii=False, indent=2) + "\n"
        if verifier:
            if not chemin.exists() or chemin.read_text(encoding="utf-8") != attendu:
                perimes.append(nom)
        else:
            chemin.write_text(attendu, encoding="utf-8", newline="\n")
    if perimes:
        sys.exit("Fichiers à régénérer avec « python build_workflows.py » : " + ", ".join(perimes))
    print("Workflows à jour." if verifier else f"{len(FICHIERS)} workflows écrits.")


if __name__ == "__main__":
    main()
