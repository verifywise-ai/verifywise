// Home queue (Today tab) strings for de, fr and es. English is the key.
// Templates keep their {placeholders}; fill() puts the values in.
// Run `npm run i18n:build` after a change.

export const de: Record<string, string> = {
  // Greeting (also used by Start here)
  "Good morning": "Guten Morgen",
  "Good afternoon": "Guten Tag",
  "Good evening": "Guten Abend",
  "Good night": "Gute Nacht",
  "Burning the midnight oil": "Noch spät bei der Arbeit",
  "Still up? You're dedicated": "Noch wach? Sie sind engagiert",
  "Night owl mode activated": "Nachteulen-Modus aktiviert",
  "Coffee might be needed": "Vielleicht ist ein Kaffee fällig",
  "Early bird or night owl": "Frühaufsteher oder Nachteule",
  "{greeting}, {name}": "{greeting}, {name}",
  "Everything that needs you today, in one list.":
    "Alles, was heute Ihre Aufmerksamkeit braucht, in einer Liste.",

  // Queue card
  "Needs your attention": "Braucht Ihre Aufmerksamkeit",
  "Show": "Anzeigen",
  "Filter by source": "Nach Quelle filtern",
  "Nothing needs you right now.": "Gerade braucht nichts Ihre Aufmerksamkeit.",
  "Nothing from this source needs you right now.":
    "Aus dieser Quelle braucht gerade nichts Ihre Aufmerksamkeit.",
  "That request is no longer waiting on you.": "Diese Anfrage wartet nicht mehr auf Sie.",
  "Home couldn't be loaded": "Die Startseite konnte nicht geladen werden",
  "Try again in a moment.": "Versuchen Sie es gleich noch einmal.",
  "Loading your queue": "Ihre Liste wird geladen",
  "{source} couldn't be loaded.": "{source} konnte nicht geladen werden.",
  "Agent approvals aren't shown here yet.": "Agentenfreigaben werden hier noch nicht angezeigt.",

  // Sources
  "Policy reviews": "Richtlinienprüfungen",
  "Vendor reviews": "Anbieterprüfungen",
  "Model risk findings": "Modellrisiko-Feststellungen",

  // Item titles
  "Approval: {name}": "Freigabe: {name}",
  "Task: {name}": "Aufgabe: {name}",
  "Second review: {name}": "Zweitprüfung: {name}",
  "Intake review: {name}": "Intake-Prüfung: {name}",
  "Anonymous": "Anonym",
  "Risk: {name}": "Risiko: {name}",
  "Policy review: {name}": "Richtlinienprüfung: {name}",
  "Next vendor review: {name}": "Nächste Anbieterprüfung: {name}",
  "Vendor review: {name}": "Anbieterprüfung: {name}",
  "Incident: {name}": "Vorfall: {name}",
  "Untitled": "Ohne Titel",
  "Finding: {name}": "Feststellung: {name}",

  // Item context
  "waiting since today": "wartet seit heute",
  "waiting {count} day": "wartet seit {count} Tag",
  "waiting {count} days": "wartet seit {count} Tagen",
  "due {date}": "fällig am {date}",
  "review due {date}": "Prüfung fällig am {date}",

  // Why an item is on the list
  "Waiting for your decision at step {step} of {count}":
    "Wartet auf Ihre Entscheidung in Schritt {step} von {count}",
  "Waiting for your decision at step {step}": "Wartet auf Ihre Entscheidung in Schritt {step}",
  "Waiting for your decision": "Wartet auf Ihre Entscheidung",
  "Assigned to you": "Ihnen zugewiesen",
  "Approved once, second review still open": "Einmal genehmigt, Zweitprüfung noch offen",
  'Submitted through "{form}" and waiting for a reviewer':
    "Über „{form}“ eingereicht, wartet auf eine Prüfung",
  "Waiting for a reviewer": "Wartet auf eine Prüfung",
  "You own this risk and mitigation hasn't started":
    "Sie verantworten dieses Risiko, die Minderung hat noch nicht begonnen",
  "You own this risk and its mitigation requires review":
    "Sie verantworten dieses Risiko, die Minderung muss überprüft werden",
  "You own this risk and its mitigation deadline has passed":
    "Sie verantworten dieses Risiko, die Frist für die Minderung ist abgelaufen",
  "Yours to review": "Von Ihnen zu prüfen",
  "Assigned to you and still open": "Ihnen zugewiesen und noch offen",
  "You own this finding and it isn't resolved":
    "Sie verantworten diese Feststellung, sie ist noch nicht behoben",

  // Next step
  "Next up": "Als Nächstes",
  "Review request": "Anfrage prüfen",
  // Same key and text as the submission modal title in useCases.ts.
  "Review submission": "Einreichung prüfen",
  "You own this risk": "Sie verantworten dieses Risiko",
  "Open task": "Aufgabe öffnen",
  "Plan mitigation": "Minderung planen",
  "Review mitigation": "Minderung prüfen",
  "Update mitigation": "Minderung aktualisieren",
  "Review policy": "Richtlinie prüfen",
  "Review vendor": "Anbieter prüfen",
  "Open incident": "Vorfall öffnen",
  "Open finding": "Feststellung öffnen",

  // Counts strip
  "Intake waiting": "Wartende Intake-Anfragen",
  "Agents to review": "Zu prüfende Agenten",
  "Skills waiting for review": "Skills, die auf Prüfung warten",
  "AI on the record": "Erfasste KI",
  "Risks needing attention": "Risiken mit Handlungsbedarf",
  "Vendor reviews due": "Fällige Anbieterprüfungen",
  "Policy reviews due": "Fällige Richtlinienprüfungen",
  "Blocked or masked by guardrails (last 24 hours)":
    "Von Guardrails blockiert oder maskiert (letzte 24 Stunden)",
  "Couldn't be loaded": "Konnte nicht geladen werden",
};

export const fr: Record<string, string> = {
  // Greeting (also used by Start here)
  "Good morning": "Bonjour",
  "Good afternoon": "Bon après-midi",
  "Good evening": "Bonsoir",
  "Good night": "Bonne nuit",
  "Burning the midnight oil": "Vous travaillez tard",
  "Still up? You're dedicated": "Encore debout ? Quel engagement",
  "Night owl mode activated": "Mode oiseau de nuit activé",
  "Coffee might be needed": "Un café s'impose peut-être",
  "Early bird or night owl": "Lève-tôt ou couche-tard",
  "{greeting}, {name}": "{greeting}, {name}",
  "Everything that needs you today, in one list.":
    "Tout ce qui demande votre attention aujourd'hui, dans une seule liste.",

  // Queue card
  "Needs your attention": "Demande votre attention",
  "Show": "Afficher",
  "Filter by source": "Filtrer par source",
  "Nothing needs you right now.": "Rien ne demande votre attention pour le moment.",
  "Nothing from this source needs you right now.":
    "Rien de cette source ne demande votre attention pour le moment.",
  "That request is no longer waiting on you.": "Cette demande n'attend plus votre décision.",
  "Home couldn't be loaded": "L'accueil n'a pas pu être chargé",
  "Try again in a moment.": "Réessayez dans un instant.",
  "Loading your queue": "Chargement de votre liste",
  "{source} couldn't be loaded.": "{source} : chargement impossible.",
  "Agent approvals aren't shown here yet.":
    "Les approbations d'agents ne sont pas encore affichées ici.",

  // Sources
  "Policy reviews": "Revues de politiques",
  "Vendor reviews": "Revues de fournisseurs",
  "Model risk findings": "Constats de risque de modèle",

  // Item titles
  "Approval: {name}": "Approbation : {name}",
  "Task: {name}": "Tâche : {name}",
  "Second review: {name}": "Deuxième revue : {name}",
  "Intake review: {name}": "Revue de demande : {name}",
  "Anonymous": "Anonyme",
  "Risk: {name}": "Risque : {name}",
  "Policy review: {name}": "Revue de politique : {name}",
  "Next vendor review: {name}": "Prochaine revue fournisseur : {name}",
  "Vendor review: {name}": "Revue fournisseur : {name}",
  "Incident: {name}": "Incident : {name}",
  "Untitled": "Sans titre",
  "Finding: {name}": "Constat : {name}",

  // Item context
  "waiting since today": "en attente depuis aujourd'hui",
  "waiting {count} day": "en attente depuis {count} jour",
  "waiting {count} days": "en attente depuis {count} jours",
  "due {date}": "échéance le {date}",
  "review due {date}": "revue prévue le {date}",

  // Why an item is on the list
  "Waiting for your decision at step {step} of {count}":
    "En attente de votre décision à l'étape {step} sur {count}",
  "Waiting for your decision at step {step}": "En attente de votre décision à l'étape {step}",
  "Waiting for your decision": "En attente de votre décision",
  "Assigned to you": "Vous est assignée",
  "Approved once, second review still open": "Approuvée une fois, deuxième revue encore ouverte",
  'Submitted through "{form}" and waiting for a reviewer':
    "Soumise via « {form} », en attente d'un réviseur",
  "Waiting for a reviewer": "En attente d'un réviseur",
  "You own this risk and mitigation hasn't started":
    "Vous êtes responsable de ce risque et l'atténuation n'a pas commencé",
  "You own this risk and its mitigation requires review":
    "Vous êtes responsable de ce risque et son atténuation doit être revue",
  "You own this risk and its mitigation deadline has passed":
    "Vous êtes responsable de ce risque et l'échéance d'atténuation est dépassée",
  "Yours to review": "À revoir par vous",
  "Assigned to you and still open": "Vous est assigné et toujours ouvert",
  "You own this finding and it isn't resolved":
    "Vous êtes responsable de ce constat et il n'est pas résolu",

  // Next step
  "Next up": "À faire ensuite",
  "Review request": "Examiner la demande",
  "Review submission": "Examiner la soumission",
  "You own this risk": "Vous êtes responsable de ce risque",
  "Open task": "Ouvrir la tâche",
  "Plan mitigation": "Planifier l'atténuation",
  "Review mitigation": "Revoir l'atténuation",
  "Update mitigation": "Mettre à jour l'atténuation",
  "Review policy": "Revoir la politique",
  "Review vendor": "Revoir le fournisseur",
  "Open incident": "Ouvrir l'incident",
  "Open finding": "Ouvrir le constat",

  // Counts strip
  "Intake waiting": "Demandes en attente",
  "Agents to review": "Agents à examiner",
  "Skills waiting for review": "Compétences en attente d'examen",
  "AI on the record": "IA répertoriées",
  "Risks needing attention": "Risques nécessitant une action",
  "Vendor reviews due": "Revues de fournisseurs à faire",
  "Policy reviews due": "Revues de politiques à faire",
  "Blocked or masked by guardrails (last 24 hours)":
    "Bloqués ou masqués par les garde-fous (dernières 24 heures)",
  "Couldn't be loaded": "Chargement impossible",
};

export const es: Record<string, string> = {
  // Greeting (also used by Start here)
  "Good morning": "Buenos días",
  "Good afternoon": "Buenas tardes",
  "Good evening": "Buenas noches",
  "Good night": "Buenas noches",
  "Burning the midnight oil": "Trabajando hasta tarde",
  "Still up? You're dedicated": "¿Sigue despierto? Qué dedicación",
  "Night owl mode activated": "Modo noctámbulo activado",
  "Coffee might be needed": "Quizá haga falta un café",
  "Early bird or night owl": "Madrugador o noctámbulo",
  "{greeting}, {name}": "{greeting}, {name}",
  "Everything that needs you today, in one list.":
    "Todo lo que necesita su atención hoy, en una sola lista.",

  // Queue card
  "Needs your attention": "Necesita su atención",
  "Show": "Mostrar",
  "Filter by source": "Filtrar por origen",
  "Nothing needs you right now.": "Ahora mismo nada necesita su atención.",
  "Nothing from this source needs you right now.":
    "Ahora mismo nada de este origen necesita su atención.",
  "That request is no longer waiting on you.": "Esa solicitud ya no está esperando su decisión.",
  "Home couldn't be loaded": "No se pudo cargar el inicio",
  "Try again in a moment.": "Vuelva a intentarlo en un momento.",
  "Loading your queue": "Cargando su lista",
  "{source} couldn't be loaded.": "No se pudo cargar {source}.",
  "Agent approvals aren't shown here yet.": "Las aprobaciones de agentes aún no se muestran aquí.",

  // Sources
  "Policy reviews": "Revisiones de políticas",
  "Vendor reviews": "Revisiones de proveedores",
  "Model risk findings": "Hallazgos de riesgo de modelos",

  // Item titles
  "Approval: {name}": "Aprobación: {name}",
  "Task: {name}": "Tarea: {name}",
  "Second review: {name}": "Segunda revisión: {name}",
  "Intake review: {name}": "Revisión de solicitud: {name}",
  "Anonymous": "Anónimo",
  "Risk: {name}": "Riesgo: {name}",
  "Policy review: {name}": "Revisión de política: {name}",
  "Next vendor review: {name}": "Próxima revisión de proveedor: {name}",
  "Vendor review: {name}": "Revisión de proveedor: {name}",
  "Incident: {name}": "Incidente: {name}",
  "Untitled": "Sin título",
  "Finding: {name}": "Hallazgo: {name}",

  // Item context
  "waiting since today": "en espera desde hoy",
  "waiting {count} day": "en espera desde hace {count} día",
  "waiting {count} days": "en espera desde hace {count} días",
  "due {date}": "vence el {date}",
  "review due {date}": "revisión el {date}",

  // Why an item is on the list
  "Waiting for your decision at step {step} of {count}":
    "A la espera de su decisión en el paso {step} de {count}",
  "Waiting for your decision at step {step}": "A la espera de su decisión en el paso {step}",
  "Waiting for your decision": "A la espera de su decisión",
  "Assigned to you": "Asignada a usted",
  "Approved once, second review still open": "Aprobada una vez, segunda revisión aún abierta",
  'Submitted through "{form}" and waiting for a reviewer':
    "Enviada mediante «{form}», a la espera de un revisor",
  "Waiting for a reviewer": "A la espera de un revisor",
  "You own this risk and mitigation hasn't started":
    "Usted es responsable de este riesgo y la mitigación no ha comenzado",
  "You own this risk and its mitigation requires review":
    "Usted es responsable de este riesgo y su mitigación requiere revisión",
  "You own this risk and its mitigation deadline has passed":
    "Usted es responsable de este riesgo y el plazo de mitigación ha vencido",
  "Yours to review": "Le corresponde revisarlo",
  "Assigned to you and still open": "Asignado a usted y aún abierto",
  "You own this finding and it isn't resolved":
    "Usted es responsable de este hallazgo y no está resuelto",

  // Next step
  "Next up": "Lo siguiente",
  "Review request": "Revisar la solicitud",
  "Review submission": "Revisar el envío",
  "You own this risk": "Usted es responsable de este riesgo",
  "Open task": "Abrir la tarea",
  "Plan mitigation": "Planificar la mitigación",
  "Review mitigation": "Revisar la mitigación",
  "Update mitigation": "Actualizar la mitigación",
  "Review policy": "Revisar la política",
  "Review vendor": "Revisar el proveedor",
  "Open incident": "Abrir el incidente",
  "Open finding": "Abrir el hallazgo",

  // Counts strip
  "Intake waiting": "Solicitudes en espera",
  "Agents to review": "Agentes por revisar",
  "Skills waiting for review": "Habilidades pendientes de revisión",
  "AI on the record": "IA registrada",
  "Risks needing attention": "Riesgos que requieren atención",
  "Vendor reviews due": "Revisiones de proveedores pendientes",
  "Policy reviews due": "Revisiones de políticas pendientes",
  "Blocked or masked by guardrails (last 24 hours)":
    "Bloqueados o enmascarados por las barreras de protección (últimas 24 horas)",
  "Couldn't be loaded": "No se pudo cargar",
};
