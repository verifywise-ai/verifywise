// dashboard strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "New use case": "Neuer Anwendungsfall",
  "Loading dashboard": "Dashboard wird geladen",
  "Quick stats overview": "Schnellübersicht der Statistiken",
  "Quick add menu": "Schnellzugriffsmenü",
  "Create a new use case by filling in the following details":
    "Erstellen Sie einen neuen Anwendungsfall, indem Sie die folgenden Angaben ausfüllen",
  "Use case is a real-world scenario describing how an AI system is applied within an organization to achieve a defined purpose or outcome.":
    "Ein Anwendungsfall beschreibt ein reales Szenario, in dem ein KI-System in einer Organisation eingesetzt wird, um einen definierten Zweck oder ein Ergebnis zu erreichen.",
  "Dashboard Error": "Dashboard-Fehler",
  "Development Error Details:": "Entwicklungs-Fehlerdetails:",
  "Error Details (Development Only):": "Fehlerdetails (nur Entwicklung):",
  "Reload Page": "Seite neu laden",
  "This widget failed to load properly.":
    "Dieses Widget konnte nicht ordnungsgemäß geladen werden.",
  "Monitor your AI governance metrics at a glance. View counts for models, vendors, policies, trainings, and incidents. Click any card to navigate to its detailed view.":
    "Überwachen Sie Ihre KI-Governance-Metriken auf einen Blick. Zeigen Sie die Anzahl von Modellen, Anbietern, Richtlinien, Schulungen und Vorfällen an. Klicken Sie auf eine Karte, um zu deren Detailansicht zu navigieren.",
  "Quickly create new use cases, vendors, models, risks, or policies without navigating to different pages. Your shortcuts to common actions.":
    "Erstellen Sie schnell neue Anwendungsfälle, Anbieter, Modelle, Risiken oder Richtlinien, ohne zu verschiedenen Seiten zu navigieren. Ihre Verknüpfungen zu häufigen Aktionen.",
  "Start by creating a project that represents an AI activity or system in your organization. Each project helps you manage compliance, assessments, and vendor relationships.":
    "Beginnen Sie damit, ein Projekt zu erstellen, das eine KI-Aktivität oder ein KI-System in Ihrer Organisation repräsentiert. Jedes Projekt hilft Ihnen, Compliance, Bewertungen und Anbieterbeziehungen zu verwalten.",
  "Audit readiness": "Audit readiness",
  "Complete audit trail for every AI action (EU AI Act art. 12)":
    "Complete audit trail for every AI action (EU AI Act art. 12)",
  "Main dashboard with metrics and activity": "Main dashboard with metrics and activity",
  "Per-control readiness scores and audit preparation":
    "Per-control readiness scores and audit preparation",
  "Per-control readiness scores, framework aggregations, and improvement recommendations.":
    "Per-control readiness scores, framework aggregations, and improvement recommendations.",
  "Review and approve AI-generated content (EU AI Act art. 52)":
    "Review and approve AI-generated content (EU AI Act art. 52)",
  "Edit layout": "Layout bearbeiten",
  "Quick stats": "Schnellstatistiken",
  "Organizational frameworks": "Organisatorische Frameworks",
  "Quantitative risk portfolio": "Quantitatives Risikoportfolio",
  "Show, hide and reorder the widgets in this view. Only you see these changes.":
    "Blenden Sie die Widgets in dieser Ansicht ein oder aus und ändern Sie ihre Reihenfolge. Nur Sie sehen diese Änderungen.",
  "All widgets are hidden. Use Edit layout to show them.":
    "Alle Widgets sind ausgeblendet. Über „Layout bearbeiten“ können Sie sie wieder einblenden.",
  "Could not save your layout. Try again.":
    "Ihr Layout konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Show {widget}": "{widget} anzeigen",
  "Move {widget} up": "{widget} nach oben verschieben",
  "Move {widget} down": "{widget} nach unten verschieben",
  // Use case templates: the "Create use case" picker, and the template text served by
  // GET /v1/use-case-templates (Servers/structures/use-case-templates), translated with t().
  "Start from a template": "Mit einer Vorlage beginnen",
  "Blank use case": "Leerer Anwendungsfall",
  "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.":
    "Eine Vorlage füllt die Beschreibung, das Ziel, die Branche, die Risikoklassifizierung, die Hochrisikorolle und die Rahmenwerke aus. Sie können alles vor dem Speichern ändern.",
  "Suggested risk classification: {classification}":
    "Vorgeschlagene Risikoklassifizierung: {classification}",
  "Why: {reason}": "Begründung: {reason}",
  "Recommended frameworks: {names}": "Empfohlene Rahmenwerke: {names}",
  "Likely risks: {titles}": "Wahrscheinliche Risiken: {titles}",
  "Choose a high-risk role below: EU AI Act needs one before you can save.":
    "Wählen Sie unten eine Hochrisiko-Rolle: Der EU AI Act verlangt eine, bevor Sie speichern können.",
  "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.":
    "Die Risikoklassifizierung ist ein Ausgangspunkt. Bestätigen Sie sie mit „Berechnen Sie Ihre KI-Risikoklassifizierung“ auf der Registerkarte „Einstellungen“ des Anwendungsfalls.",
  "Templates could not be loaded.": "Vorlagen konnten nicht geladen werden.",
  "Your templates": "Ihre Vorlagen",
  "Built-in": "Integriert",
  "Risks added to the risk register: {names}":
    "Risiken, die dem Risikoregister hinzugefügt werden: {names}",
  "No risks will be added": "Es werden keine Risiken hinzugefügt",
  "Save your own standards as templates in Settings → Use case templates.":
    "Speichern Sie Ihre eigenen Standards als Vorlagen unter Einstellungen → Anwendungsfallvorlagen.",
  "Use case templates": "Anwendungsfallvorlagen",
  "Your Admin can add your organization's templates in Settings.":
    "Ihr Admin kann die Vorlagen Ihrer Organisation in den Einstellungen hinzufügen.",
  "Resume screening": "Screening von Lebensläufen",
  "Credit scoring of individuals": "Bonitätsbewertung natürlicher Personen",
  "Student assessment and exam proctoring":
    "Leistungsbewertung von Studierenden und Prüfungsaufsicht",
  "Customer support chatbot": "Chatbot für den Kundensupport",
  "Payment fraud detection": "Erkennung von Zahlungsbetrug",
  "Internal knowledge assistant": "Interner Wissensassistent",
  "An AI system that reads job applications and resumes, then ranks or filters candidates for a role.":
    "Ein KI-System, das Bewerbungen und Lebensläufe liest und die Bewerber für eine Stelle einstuft oder filtert.",
  "An AI system that evaluates the creditworthiness of individual applicants and produces a credit score used in lending decisions.":
    "Ein KI-System, das die Kreditwürdigkeit einzelner Antragsteller bewertet und einen Kredit-Score erstellt, der in Kreditentscheidungen einfließt.",
  "An AI system that grades student work and tests, and monitors students during exams to flag possible cheating.":
    "Ein KI-System, das Arbeiten und Tests von Studierenden bewertet und Studierende während Prüfungen überwacht, um mögliche Täuschungsversuche zu melden.",
  "A chatbot that answers customer questions on a website or in an app and hands other requests to support staff.":
    "Ein Chatbot, der Kundenfragen auf einer Website oder in einer App beantwortet und andere Anfragen an das Supportteam weitergibt.",
  "An AI system that scores payment transactions as they happen and flags the ones that look fraudulent for review or blocking.":
    "Ein KI-System, das Zahlungstransaktionen in Echtzeit bewertet und betrügerisch wirkende Transaktionen zur Prüfung oder Sperrung markiert.",
  "An AI assistant that answers employee questions using the organization's internal documents and policies.":
    "Ein KI-Assistent, der Fragen von Mitarbeitenden anhand der internen Dokumente und Richtlinien der Organisation beantwortet.",
  "Shortlist qualified candidates faster while recruiters keep the hiring decision.":
    "Qualifizierte Bewerber schneller vorauswählen, während die Einstellungsentscheidung bei den Recruitern bleibt.",
  "Assess credit applications consistently and support lending decisions.":
    "Kreditanträge einheitlich bewerten und Kreditentscheidungen unterstützen.",
  "Grade student work consistently and flag possible cheating during exams for staff to review.":
    "Arbeiten von Studierenden einheitlich bewerten und mögliche Täuschungsversuche in Prüfungen zur Kontrolle durch das Personal melden.",
  "Answer common customer questions quickly and route other requests to support staff.":
    "Häufige Kundenfragen schnell beantworten und andere Anfragen an das Supportteam weiterleiten.",
  "Detect and stop fraudulent payments while keeping false alerts low.":
    "Betrügerische Zahlungen erkennen und stoppen und dabei Fehlalarme gering halten.",
  "Help employees find accurate internal information faster.":
    "Mitarbeitenden helfen, zutreffende interne Informationen schneller zu finden.",
  "Human resources": "Personalwesen",
  "Financial services": "Finanzdienstleistungen",
  "All industries": "Alle Branchen",
  "Annex III, point 4(a): AI systems used to recruit or select people, including filtering job applications and evaluating candidates.":
    "Anhang III Nummer 4 Buchstabe a: KI-Systeme, die für die Einstellung oder Auswahl von Personen verwendet werden, einschließlich des Filterns von Bewerbungen und der Bewertung von Bewerbern.",
  "Annex III, point 5(b): AI systems used to evaluate the creditworthiness of people or set their credit score.":
    "Anhang III Nummer 5 Buchstabe b: KI-Systeme, die zur Bewertung der Kreditwürdigkeit von Personen oder zur Festlegung ihrer Bonitätsbewertung verwendet werden.",
  "Annex III, points 3(b) and 3(d): AI systems used to evaluate learning outcomes, or to detect prohibited behaviour of students during tests.":
    "Anhang III Nummer 3 Buchstaben b und d: KI-Systeme, die zur Bewertung von Lernergebnissen oder zur Erkennung verbotenen Verhaltens von Studierenden während Prüfungen verwendet werden.",
  "Article 50(1): the provider must make sure people are told they are talking to an AI system, unless it is obvious.":
    "Artikel 50 Absatz 1: Der Anbieter muss sicherstellen, dass Personen darüber informiert werden, dass sie mit einem KI-System interagieren, sofern dies nicht offensichtlich ist.",
  "Annex III, point 5(b) excludes AI systems used to detect financial fraud from the credit scoring category.":
    "Anhang III Nummer 5 Buchstabe b nimmt KI-Systeme zur Aufdeckung von Finanzbetrug von der Kategorie der Kreditwürdigkeitsprüfung aus.",
  "Article 50(1): the provider must make sure people, including employees, are told they are talking to an AI system, unless it is obvious.":
    "Artikel 50 Absatz 1: Der Anbieter muss sicherstellen, dass Personen, auch Mitarbeitende, darüber informiert werden, dass sie mit einem KI-System interagieren, sofern dies nicht offensichtlich ist.",
  // Dashboard walkthrough (#5626): the narrator's sentences and controls.
  "Explain this dashboard": "Dieses Dashboard erklären",
  "Dashboard walkthrough": "Dashboard-Rundgang",
  "{current} of {total}": "{current} von {total}",
  "That is everything on this dashboard.": "Das ist alles auf diesem Dashboard.",
  "This device has no built-in voice for this language, so captions are shown instead.":
    "Dieses Gerät hat keine integrierte Stimme für diese Sprache, daher werden stattdessen Untertitel angezeigt.",
  "Previous widget": "Vorheriges Widget",
  "Next widget": "Nächstes Widget",
  "Play again": "Erneut abspielen",
  "Pause": "Pausieren",
  "Resume": "Fortsetzen",
  "Turn sound on": "Ton einschalten",
  "Turn sound off": "Ton ausschalten",
  "Speed: {rate}. Change speed": "Geschwindigkeit: {rate}. Geschwindigkeit ändern",
  "Here is your dashboard in the operations view.":
    "Hier ist Ihr Dashboard in der Betriebsansicht.",
  "Here is your dashboard in the executive view.":
    "Hier ist Ihr Dashboard in der Executive-Ansicht.",
  "On record: {list}.": "Erfasst: {list}.",
  "{count} model": "{count} Modell",
  "{count} models": "{count} Modelle",
  "{count} vendor": "{count} Anbieter",
  "{count} vendors": "{count} Anbieter",
  "{count} policy": "{count} Richtlinie",
  "{count} policies": "{count} Richtlinien",
  "{count} training": "{count} Schulung",
  "{count} trainings": "{count} Schulungen",
  "{count} incident": "{count} Vorfall",
  "{count} incidents": "{count} Vorfälle",
  "No tasks are overdue, due soon or upcoming.":
    "Keine Aufgaben sind überfällig, bald fällig oder anstehend.",
  "{count} task is overdue.": "{count} Aufgabe ist überfällig.",
  "{count} tasks are overdue.": "{count} Aufgaben sind überfällig.",
  "No tasks are overdue.": "Keine Aufgaben sind überfällig.",
  "Due soon: {due}. Upcoming: {upcoming}.": "Bald fällig: {due}. Anstehend: {upcoming}.",
  "By status: {list}.": "Nach Status: {list}.",
  "By level: {list}.": "Nach Stufe: {list}.",
  "No incidents.": "Keine Vorfälle.",
  "{count} incident in total.": "Insgesamt {count} Vorfall.",
  "{count} incidents in total.": "Insgesamt {count} Vorfälle.",
  "No evidence data.": "Keine Nachweisdaten.",
  "{covered} of {total} models have evidence, which is {percent}% coverage.":
    "{covered} von {total} Modellen haben Nachweise, das entspricht einer Abdeckung von {percent} %.",
  "Evidence items: {items}. Files uploaded: {files}.":
    "Nachweiselemente: {items}. Hochgeladene Dateien: {files}.",
  "Add data to see your governance score.":
    "Fügen Sie Daten hinzu, um Ihre Governance-Punktzahl zu sehen.",
  "Your AI governance score is {score} out of 100.":
    "Ihre KI-Governance-Punktzahl beträgt {score} von 100.",
  "The lowest area is {name}, at {score}%.": "Der schwächste Bereich ist {name} mit {score} %.",
  "No risks identified.": "Keine Risiken identifiziert.",
  "{count} use case or framework risk.": "{count} Anwendungsfall- oder Rahmenwerksrisiko.",
  "{count} use case and framework risks.": "{count} Anwendungsfall- und Rahmenwerksrisiken.",
  "No vendor risks.": "Keine Anbieterrisiken.",
  "{count} vendor risk.": "{count} Anbieterrisiko.",
  "{count} vendor risks.": "{count} Anbieterrisiken.",
  "No model risks.": "Keine Modellrisiken.",
  "{count} model risk.": "{count} Modellrisiko.",
  "{count} model risks.": "{count} Modellrisiken.",
  "No use cases created yet.": "Noch keine Anwendungsfälle erstellt.",
  "{count} recent use case is listed.": "{count} aktueller Anwendungsfall ist aufgeführt.",
  "{count} recent use cases are listed.": "{count} aktuelle Anwendungsfälle sind aufgeführt.",
  "The first is {name}.": "Der erste ist {name}.",
  "No recent activity.": "Keine aktuelle Aktivität.",
  "The latest activity is: {title}.": "Die letzte Aktivität ist: {title}.",
  "These cards show where your use cases are in their lifecycle and what changed this quarter.":
    "Diese Karten zeigen, wo sich Ihre Anwendungsfälle im Lebenszyklus befinden und was sich in diesem Quartal geändert hat.",
  "No training data.": "Keine Schulungsdaten.",
  "{count} training in total.": "Insgesamt {count} Schulung.",
  "{count} trainings in total.": "Insgesamt {count} Schulungen.",
  "{percent}% are completed.": "{percent} % sind abgeschlossen.",
  "No policies.": "Keine Richtlinien.",
  "{count} policy in total.": "Insgesamt {count} Richtlinie.",
  "{count} policies in total.": "Insgesamt {count} Richtlinien.",
  "No models.": "Keine Modelle.",
  "{count} model in total.": "Insgesamt {count} Modell.",
  "{count} models in total.": "Insgesamt {count} Modelle.",
  "{name}: no data available.": "{name}: keine Daten verfügbar.",
  "{name}: {done} of {total} items implemented.": "{name}: {done} von {total} Elementen umgesetzt.",
  "{name}: {doneClauses} of {totalClauses} clauses and {doneAnnex} of {totalAnnex} annexes completed.":
    "{name}: {doneClauses} von {totalClauses} Klauseln und {doneAnnex} von {totalAnnex} Anhängen abgeschlossen.",
  "{name}: {done} of {total} clauses completed.":
    "{name}: {done} von {total} Klauseln abgeschlossen.",
  "{name}: {done} of {total} annexes completed.":
    "{name}: {done} von {total} Anhängen abgeschlossen.",
  "These cards show your AI portfolio exposure, its trend over 90 days and the losses by category.":
    "Diese Karten zeigen die Exposition Ihres KI-Portfolios, ihren Verlauf über 90 Tage und die Verluste nach Kategorie.",
  // Card titles and a legend label the dashboard shows and the walkthrough says.
  // They were only in other areas' dictionaries, so the dashboard had them in English.
  "Incident status": "Vorfallstatus",
  "Recent activity": "Letzte Aktivität",
  "Use case lifecycle": "Lebenszyklus der Anwendungsfälle",
  "Training status": "Schulungsstatus",
  "Not assessed": "Nicht bewertet",
};

export const fr: Record<string, string> = {
  "New use case": "Nouveau cas d'usage",
  "Loading dashboard": "Chargement du tableau de bord",
  "Quick stats overview": "Vue d'ensemble rapide des statistiques",
  "Quick add menu": "Menu d'ajout rapide",
  "Create a new use case by filling in the following details":
    "Créez un nouveau cas d'usage en remplissant les informations ci-dessous",
  "Use case is a real-world scenario describing how an AI system is applied within an organization to achieve a defined purpose or outcome.":
    "Un cas d'usage est un scénario réel décrivant comment un système IA est utilisé dans une organisation pour atteindre un objectif défini.",
  "Dashboard Error": "Erreur du tableau de bord",
  "Development Error Details:": "Détails d'erreur de développement :",
  "Error Details (Development Only):": "Détails d'erreur (développement uniquement) :",
  "Reload Page": "Recharger la page",
  "This widget failed to load properly.": "Ce widget n'a pas pu se charger correctement.",
  "Monitor your AI governance metrics at a glance. View counts for models, vendors, policies, trainings, and incidents. Click any card to navigate to its detailed view.":
    "Surveillez vos métriques de gouvernance IA en un coup d'œil. Affichez les compteurs pour les modèles, fournisseurs, politiques, formations et incidents. Cliquez sur n'importe quelle carte pour accéder à sa vue détaillée.",
  "Quickly create new use cases, vendors, models, risks, or policies without navigating to different pages. Your shortcuts to common actions.":
    "Créez rapidement de nouveaux cas d'usage, fournisseurs, modèles, risques ou politiques sans naviguer vers différentes pages. Vos raccourcis vers les actions courantes.",
  "Start by creating a project that represents an AI activity or system in your organization. Each project helps you manage compliance, assessments, and vendor relationships.":
    "Commencez par créer un projet qui représente une activité ou un système IA dans votre organisation. Chaque projet vous aide à gérer la conformité, les évaluations et les relations fournisseurs.",
  "Audit readiness": "Audit readiness",
  "Complete audit trail for every AI action (EU AI Act art. 12)":
    "Complete audit trail for every AI action (EU AI Act art. 12)",
  "Main dashboard with metrics and activity": "Main dashboard with metrics and activity",
  "Per-control readiness scores and audit preparation":
    "Per-control readiness scores and audit preparation",
  "Per-control readiness scores, framework aggregations, and improvement recommendations.":
    "Per-control readiness scores, framework aggregations, and improvement recommendations.",
  "Review and approve AI-generated content (EU AI Act art. 52)":
    "Review and approve AI-generated content (EU AI Act art. 52)",
  "Edit layout": "Modifier la disposition",
  "Quick stats": "Statistiques rapides",
  "Organizational frameworks": "Cadres organisationnels",
  "Quantitative risk portfolio": "Portefeuille de risques quantitatif",
  "Show, hide and reorder the widgets in this view. Only you see these changes.":
    "Affichez, masquez et réorganisez les widgets de cette vue. Vous seul voyez ces modifications.",
  "All widgets are hidden. Use Edit layout to show them.":
    "Tous les widgets sont masqués. Utilisez « Modifier la disposition » pour les afficher.",
  "Could not save your layout. Try again.":
    "Impossible d'enregistrer votre disposition. Réessayez.",
  "Show {widget}": "Afficher {widget}",
  "Move {widget} up": "Monter {widget}",
  "Move {widget} down": "Descendre {widget}",
  // Use case templates: the "Create use case" picker, and the template text served by
  // GET /v1/use-case-templates (Servers/structures/use-case-templates), translated with t().
  "Start from a template": "Partir d'un modèle",
  "Blank use case": "Cas d'usage vierge",
  "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.":
    "Un modèle remplit la description, l'objectif, le secteur, la classification du risque, le rôle à haut risque et les référentiels. Vous pouvez tout modifier avant d'enregistrer.",
  "Suggested risk classification: {classification}":
    "Classification du risque suggérée : {classification}",
  "Why: {reason}": "Pourquoi : {reason}",
  "Recommended frameworks: {names}": "Référentiels recommandés : {names}",
  "Likely risks: {titles}": "Risques probables : {titles}",
  "Choose a high-risk role below: EU AI Act needs one before you can save.":
    "Choisissez un rôle à haut risque ci-dessous : l'EU AI Act en demande un avant l'enregistrement.",
  "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.":
    "La classification du risque est un point de départ. Confirmez-la avec « Calculer votre classification de risque IA » dans l'onglet « Paramètres » du cas d'usage.",
  "Templates could not be loaded.": "Les modèles n'ont pas pu être chargés.",
  "Your templates": "Vos modèles",
  "Built-in": "Intégrés",
  "Risks added to the risk register: {names}": "Risques ajoutés au registre des risques : {names}",
  "No risks will be added": "Aucun risque ne sera ajouté",
  "Save your own standards as templates in Settings → Use case templates.":
    "Enregistrez vos propres standards comme modèles dans Paramètres → Modèles de cas d'usage.",
  "Use case templates": "Modèles de cas d'usage",
  "Your Admin can add your organization's templates in Settings.":
    "Votre administrateur peut ajouter les modèles de votre organisation dans les Paramètres.",
  "Resume screening": "Tri des CV",
  "Credit scoring of individuals": "Notation de crédit des particuliers",
  "Student assessment and exam proctoring": "Évaluation des étudiants et surveillance des examens",
  "Customer support chatbot": "Chatbot de support client",
  "Payment fraud detection": "Détection de la fraude aux paiements",
  "Internal knowledge assistant": "Assistant de connaissances interne",
  "An AI system that reads job applications and resumes, then ranks or filters candidates for a role.":
    "Un système d'IA qui lit les candidatures et les CV, puis classe ou filtre les candidats pour un poste.",
  "An AI system that evaluates the creditworthiness of individual applicants and produces a credit score used in lending decisions.":
    "Un système d'IA qui évalue la solvabilité de chaque demandeur et produit une note de crédit utilisée dans les décisions de prêt.",
  "An AI system that grades student work and tests, and monitors students during exams to flag possible cheating.":
    "Un système d'IA qui note les travaux et les tests des étudiants, et surveille les étudiants pendant les examens pour signaler une possible tricherie.",
  "A chatbot that answers customer questions on a website or in an app and hands other requests to support staff.":
    "Un chatbot qui répond aux questions des clients sur un site web ou dans une application et transmet les autres demandes à l'équipe de support.",
  "An AI system that scores payment transactions as they happen and flags the ones that look fraudulent for review or blocking.":
    "Un système d'IA qui note les transactions de paiement en temps réel et signale celles qui semblent frauduleuses pour examen ou blocage.",
  "An AI assistant that answers employee questions using the organization's internal documents and policies.":
    "Un assistant d'IA qui répond aux questions des employés à partir des documents et des politiques internes de l'organisation.",
  "Shortlist qualified candidates faster while recruiters keep the hiring decision.":
    "Présélectionner plus vite les candidats qualifiés, tandis que les recruteurs gardent la décision d'embauche.",
  "Assess credit applications consistently and support lending decisions.":
    "Évaluer les demandes de crédit de façon cohérente et appuyer les décisions de prêt.",
  "Grade student work consistently and flag possible cheating during exams for staff to review.":
    "Noter les travaux des étudiants de façon cohérente et signaler une possible tricherie pendant les examens pour que le personnel la vérifie.",
  "Answer common customer questions quickly and route other requests to support staff.":
    "Répondre rapidement aux questions fréquentes des clients et transmettre les autres demandes à l'équipe de support.",
  "Detect and stop fraudulent payments while keeping false alerts low.":
    "Détecter et bloquer les paiements frauduleux tout en limitant les fausses alertes.",
  "Help employees find accurate internal information faster.":
    "Aider les employés à trouver plus vite des informations internes exactes.",
  "Human resources": "Ressources humaines",
  "Financial services": "Services financiers",
  "All industries": "Tous les secteurs",
  "Annex III, point 4(a): AI systems used to recruit or select people, including filtering job applications and evaluating candidates.":
    "Annexe III, point 4 a) : systèmes d'IA utilisés pour recruter ou sélectionner des personnes, notamment pour filtrer les candidatures et évaluer les candidats.",
  "Annex III, point 5(b): AI systems used to evaluate the creditworthiness of people or set their credit score.":
    "Annexe III, point 5 b) : systèmes d'IA utilisés pour évaluer la solvabilité des personnes ou établir leur note de crédit.",
  "Annex III, points 3(b) and 3(d): AI systems used to evaluate learning outcomes, or to detect prohibited behaviour of students during tests.":
    "Annexe III, point 3 b) et d) : systèmes d'IA utilisés pour évaluer les acquis d'apprentissage ou pour détecter un comportement interdit des étudiants pendant les épreuves.",
  "Article 50(1): the provider must make sure people are told they are talking to an AI system, unless it is obvious.":
    "Article 50, paragraphe 1 : le fournisseur doit veiller à ce que les personnes soient informées qu'elles échangent avec un système d'IA, sauf si cela est évident.",
  "Annex III, point 5(b) excludes AI systems used to detect financial fraud from the credit scoring category.":
    "L'annexe III, point 5 b), exclut de la catégorie de la notation de crédit les systèmes d'IA utilisés pour détecter la fraude financière.",
  "Article 50(1): the provider must make sure people, including employees, are told they are talking to an AI system, unless it is obvious.":
    "Article 50, paragraphe 1 : le fournisseur doit veiller à ce que les personnes, y compris les employés, soient informées qu'elles échangent avec un système d'IA, sauf si cela est évident.",
  // Dashboard walkthrough (#5626): the narrator's sentences and controls.
  "Explain this dashboard": "Expliquer ce tableau de bord",
  "Dashboard walkthrough": "Visite guidée du tableau de bord",
  "{current} of {total}": "{current} sur {total}",
  "That is everything on this dashboard.": "C'est tout pour ce tableau de bord.",
  "This device has no built-in voice for this language, so captions are shown instead.":
    "Cet appareil n'a pas de voix intégrée pour cette langue ; des sous-titres sont donc affichés à la place.",
  "Previous widget": "Widget précédent",
  "Next widget": "Widget suivant",
  "Play again": "Relire",
  "Pause": "Mettre en pause",
  "Resume": "Reprendre",
  "Turn sound on": "Activer le son",
  "Turn sound off": "Couper le son",
  "Speed: {rate}. Change speed": "Vitesse : {rate}. Changer la vitesse",
  "Here is your dashboard in the operations view.":
    "Voici votre tableau de bord en vue opérationnelle.",
  "Here is your dashboard in the executive view.": "Voici votre tableau de bord en vue direction.",
  "On record: {list}.": "Enregistrés : {list}.",
  "{count} model": "{count} modèle",
  "{count} models": "{count} modèles",
  "{count} vendor": "{count} fournisseur",
  "{count} vendors": "{count} fournisseurs",
  "{count} policy": "{count} politique",
  "{count} policies": "{count} politiques",
  "{count} training": "{count} formation",
  "{count} trainings": "{count} formations",
  "{count} incident": "{count} incident",
  "{count} incidents": "{count} incidents",
  "No tasks are overdue, due soon or upcoming.":
    "Aucune tâche n'est en retard, bientôt due ou à venir.",
  "{count} task is overdue.": "{count} tâche est en retard.",
  "{count} tasks are overdue.": "{count} tâches sont en retard.",
  "No tasks are overdue.": "Aucune tâche n'est en retard.",
  "Due soon: {due}. Upcoming: {upcoming}.": "Bientôt dues : {due}. À venir : {upcoming}.",
  "By status: {list}.": "Par statut : {list}.",
  "By level: {list}.": "Par niveau : {list}.",
  "No incidents.": "Aucun incident.",
  "{count} incident in total.": "{count} incident au total.",
  "{count} incidents in total.": "{count} incidents au total.",
  "No evidence data.": "Aucune donnée de preuve.",
  "{covered} of {total} models have evidence, which is {percent}% coverage.":
    "{covered} modèles sur {total} ont des preuves, soit une couverture de {percent} %.",
  "Evidence items: {items}. Files uploaded: {files}.":
    "Éléments de preuve : {items}. Fichiers téléversés : {files}.",
  "Add data to see your governance score.":
    "Ajoutez des données pour voir votre score de gouvernance.",
  "Your AI governance score is {score} out of 100.":
    "Votre score de gouvernance IA est de {score} sur 100.",
  "The lowest area is {name}, at {score}%.": "Le domaine le plus faible est {name}, à {score} %.",
  "No risks identified.": "Aucun risque identifié.",
  "{count} use case or framework risk.": "{count} risque de cas d'usage ou de référentiel.",
  "{count} use case and framework risks.": "{count} risques de cas d'usage et de référentiels.",
  "No vendor risks.": "Aucun risque fournisseur.",
  "{count} vendor risk.": "{count} risque fournisseur.",
  "{count} vendor risks.": "{count} risques fournisseurs.",
  "No model risks.": "Aucun risque de modèle.",
  "{count} model risk.": "{count} risque de modèle.",
  "{count} model risks.": "{count} risques de modèle.",
  "No use cases created yet.": "Aucun cas d'usage créé pour le moment.",
  "{count} recent use case is listed.": "{count} cas d'usage récent est affiché.",
  "{count} recent use cases are listed.": "{count} cas d'usage récents sont affichés.",
  "The first is {name}.": "Le premier est {name}.",
  "No recent activity.": "Aucune activité récente.",
  "The latest activity is: {title}.": "La dernière activité est : {title}.",
  "These cards show where your use cases are in their lifecycle and what changed this quarter.":
    "Ces cartes montrent où en sont vos cas d'usage dans leur cycle de vie et ce qui a changé ce trimestre.",
  "No training data.": "Aucune donnée de formation.",
  "{count} training in total.": "{count} formation au total.",
  "{count} trainings in total.": "{count} formations au total.",
  "{percent}% are completed.": "{percent} % sont terminées.",
  "No policies.": "Aucune politique.",
  "{count} policy in total.": "{count} politique au total.",
  "{count} policies in total.": "{count} politiques au total.",
  "No models.": "Aucun modèle.",
  "{count} model in total.": "{count} modèle au total.",
  "{count} models in total.": "{count} modèles au total.",
  "{name}: no data available.": "{name} : aucune donnée disponible.",
  "{name}: {done} of {total} items implemented.":
    "{name} : {done} éléments sur {total} mis en œuvre.",
  "{name}: {doneClauses} of {totalClauses} clauses and {doneAnnex} of {totalAnnex} annexes completed.":
    "{name} : {doneClauses} clauses sur {totalClauses} et {doneAnnex} annexes sur {totalAnnex} terminées.",
  "{name}: {done} of {total} clauses completed.": "{name} : {done} clauses sur {total} terminées.",
  "{name}: {done} of {total} annexes completed.": "{name} : {done} annexes sur {total} terminées.",
  "These cards show your AI portfolio exposure, its trend over 90 days and the losses by category.":
    "Ces cartes montrent l'exposition de votre portefeuille d'IA, son évolution sur 90 jours et les pertes par catégorie.",
  // Card titles and a legend label the dashboard shows and the walkthrough says.
  // They were only in other areas' dictionaries, so the dashboard had them in English.
  "Incident status": "Statut de l'incident",
  "Recent activity": "Activité récente",
  "Use case lifecycle": "Cycle de vie des cas d'usage",
  "Training status": "Statut de la formation",
  "Not assessed": "Non évalué",
};

export const es: Record<string, string> = {
  "New use case": "Nuevo caso de uso",
  "Loading dashboard": "Cargando panel",
  "Quick stats overview": "Resumen rápido de estadísticas",
  "Quick add menu": "Menú de adición rápida",
  "Create a new use case by filling in the following details":
    "Cree un nuevo caso de uso rellenando los siguientes datos",
  "Use case is a real-world scenario describing how an AI system is applied within an organization to achieve a defined purpose or outcome.":
    "Un caso de uso es un escenario del mundo real que describe cómo se aplica un sistema de IA dentro de una organización para lograr una finalidad o un resultado definidos.",
  "Dashboard Error": "Error del panel",
  "Development Error Details:": "Detalles del error de desarrollo:",
  "Error Details (Development Only):": "Detalles del error (solo desarrollo):",
  "Reload Page": "Recargar página",
  "This widget failed to load properly.": "Este widget no se cargó correctamente.",
  "Monitor your AI governance metrics at a glance. View counts for models, vendors, policies, trainings, and incidents. Click any card to navigate to its detailed view.":
    "Supervise sus métricas de gobernanza de IA de un vistazo. Vea los recuentos de modelos, proveedores, políticas, formaciones e incidentes. Haga clic en cualquier tarjeta para acceder a su vista detallada.",
  "Quickly create new use cases, vendors, models, risks, or policies without navigating to different pages. Your shortcuts to common actions.":
    "Cree rápidamente nuevos casos de uso, proveedores, modelos, riesgos o políticas sin tener que navegar a páginas diferentes. Sus atajos para las acciones habituales.",
  "Start by creating a project that represents an AI activity or system in your organization. Each project helps you manage compliance, assessments, and vendor relationships.":
    "Empieza creando un proyecto que represente una actividad o un sistema de IA de tu organización. Cada proyecto te ayuda a gestionar el cumplimiento, las evaluaciones y las relaciones con los proveedores.",
  "Audit readiness": "Preparación para auditoría",
  "Complete audit trail for every AI action (EU AI Act art. 12)":
    "Registro de auditoría completo de cada acción de IA (EU AI Act art. 12)",
  "Main dashboard with metrics and activity": "Panel principal con métricas y actividad",
  "Per-control readiness scores and audit preparation":
    "Puntuaciones de preparación por control y preparación para auditorías",
  "Per-control readiness scores, framework aggregations, and improvement recommendations.":
    "Puntuaciones de preparación por control, agregaciones por marco y recomendaciones de mejora.",
  "Review and approve AI-generated content (EU AI Act art. 52)":
    "Revisa y aprueba el contenido generado por IA (EU AI Act art. 52)",
  "Edit layout": "Editar diseño",
  "Quick stats": "Estadísticas rápidas",
  "Organizational frameworks": "Marcos organizativos",
  "Quantitative risk portfolio": "Cartera de riesgos cuantitativa",
  "Show, hide and reorder the widgets in this view. Only you see these changes.":
    "Muestre, oculte y reordene los widgets de esta vista. Solo usted ve estos cambios.",
  "All widgets are hidden. Use Edit layout to show them.":
    "Todos los widgets están ocultos. Use «Editar diseño» para mostrarlos.",
  "Could not save your layout. Try again.": "No se pudo guardar su diseño. Inténtelo de nuevo.",
  "Show {widget}": "Mostrar {widget}",
  "Move {widget} up": "Subir {widget}",
  "Move {widget} down": "Bajar {widget}",
  // Use case templates: the "Create use case" picker, and the template text served by
  // GET /v1/use-case-templates (Servers/structures/use-case-templates), translated with t().
  "Start from a template": "Empezar con una plantilla",
  "Blank use case": "Caso de uso en blanco",
  "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.":
    "Una plantilla rellena la descripción, el objetivo, el sector, la clasificación de riesgo, el rol de alto riesgo y los marcos. Puede cambiar cualquiera de ellos antes de guardar.",
  "Suggested risk classification: {classification}":
    "Clasificación de riesgo sugerida: {classification}",
  "Why: {reason}": "Motivo: {reason}",
  "Recommended frameworks: {names}": "Marcos recomendados: {names}",
  "Likely risks: {titles}": "Riesgos probables: {titles}",
  "Choose a high-risk role below: EU AI Act needs one before you can save.":
    "Elija un rol de alto riesgo a continuación: la EU AI Act exige uno antes de guardar.",
  "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.":
    "La clasificación de riesgo es un punto de partida. Confírmela con «Calcula tu clasificación de riesgo de IA» en la pestaña «Configuración» del caso de uso.",
  "Templates could not be loaded.": "No se pudieron cargar las plantillas.",
  "Your templates": "Sus plantillas",
  "Built-in": "Integradas",
  "Risks added to the risk register: {names}": "Riesgos añadidos al registro de riesgos: {names}",
  "No risks will be added": "No se añadirá ningún riesgo",
  "Save your own standards as templates in Settings → Use case templates.":
    "Guarde sus propios estándares como plantillas en Configuración → Plantillas de casos de uso.",
  "Use case templates": "Plantillas de casos de uso",
  "Your Admin can add your organization's templates in Settings.":
    "Su administrador puede añadir las plantillas de su organización en Configuración.",
  "Resume screening": "Selección de currículums",
  "Credit scoring of individuals": "Calificación crediticia de personas",
  "Student assessment and exam proctoring": "Evaluación de estudiantes y supervisión de exámenes",
  "Customer support chatbot": "Chatbot de atención al cliente",
  "Payment fraud detection": "Detección de fraude en pagos",
  "Internal knowledge assistant": "Asistente de conocimiento interno",
  "An AI system that reads job applications and resumes, then ranks or filters candidates for a role.":
    "Un sistema de IA que lee solicitudes de empleo y currículums, y luego clasifica o filtra a los candidatos para un puesto.",
  "An AI system that evaluates the creditworthiness of individual applicants and produces a credit score used in lending decisions.":
    "Un sistema de IA que evalúa la solvencia de cada solicitante y genera una puntuación de crédito que se usa en las decisiones de préstamo.",
  "An AI system that grades student work and tests, and monitors students during exams to flag possible cheating.":
    "Un sistema de IA que califica trabajos y pruebas de los estudiantes, y los supervisa durante los exámenes para señalar posibles trampas.",
  "A chatbot that answers customer questions on a website or in an app and hands other requests to support staff.":
    "Un chatbot que responde a las preguntas de los clientes en un sitio web o en una aplicación y pasa las demás solicitudes al personal de soporte.",
  "An AI system that scores payment transactions as they happen and flags the ones that look fraudulent for review or blocking.":
    "Un sistema de IA que puntúa las transacciones de pago en el momento en que ocurren y señala las que parecen fraudulentas para su revisión o bloqueo.",
  "An AI assistant that answers employee questions using the organization's internal documents and policies.":
    "Un asistente de IA que responde a las preguntas de los empleados a partir de los documentos y las políticas internas de la organización.",
  "Shortlist qualified candidates faster while recruiters keep the hiring decision.":
    "Preseleccionar más rápido a los candidatos cualificados, mientras los reclutadores mantienen la decisión de contratación.",
  "Assess credit applications consistently and support lending decisions.":
    "Evaluar las solicitudes de crédito de forma coherente y apoyar las decisiones de préstamo.",
  "Grade student work consistently and flag possible cheating during exams for staff to review.":
    "Calificar los trabajos de los estudiantes de forma coherente y señalar posibles trampas en los exámenes para que el personal las revise.",
  "Answer common customer questions quickly and route other requests to support staff.":
    "Responder rápidamente a las preguntas frecuentes de los clientes y derivar las demás solicitudes al personal de soporte.",
  "Detect and stop fraudulent payments while keeping false alerts low.":
    "Detectar y detener los pagos fraudulentos manteniendo bajas las falsas alertas.",
  "Help employees find accurate internal information faster.":
    "Ayudar a los empleados a encontrar más rápido información interna precisa.",
  "Human resources": "Recursos humanos",
  "Financial services": "Servicios financieros",
  "All industries": "Todos los sectores",
  "Annex III, point 4(a): AI systems used to recruit or select people, including filtering job applications and evaluating candidates.":
    "Anexo III, punto 4, letra a): sistemas de IA utilizados para contratar o seleccionar personas, incluido el filtrado de solicitudes de empleo y la evaluación de candidatos.",
  "Annex III, point 5(b): AI systems used to evaluate the creditworthiness of people or set their credit score.":
    "Anexo III, punto 5, letra b): sistemas de IA utilizados para evaluar la solvencia de las personas o establecer su calificación crediticia.",
  "Annex III, points 3(b) and 3(d): AI systems used to evaluate learning outcomes, or to detect prohibited behaviour of students during tests.":
    "Anexo III, punto 3, letras b) y d): sistemas de IA utilizados para evaluar los resultados del aprendizaje o para detectar comportamientos prohibidos de los estudiantes durante las pruebas.",
  "Article 50(1): the provider must make sure people are told they are talking to an AI system, unless it is obvious.":
    "Artículo 50, apartado 1: el proveedor debe garantizar que se informe a las personas de que están hablando con un sistema de IA, salvo que resulte evidente.",
  "Annex III, point 5(b) excludes AI systems used to detect financial fraud from the credit scoring category.":
    "El anexo III, punto 5, letra b), excluye de la categoría de calificación crediticia los sistemas de IA utilizados para detectar el fraude financiero.",
  "Article 50(1): the provider must make sure people, including employees, are told they are talking to an AI system, unless it is obvious.":
    "Artículo 50, apartado 1: el proveedor debe garantizar que se informe a las personas, incluidos los empleados, de que están hablando con un sistema de IA, salvo que resulte evidente.",
  // Dashboard walkthrough (#5626): the narrator's sentences and controls.
  "Explain this dashboard": "Explicar este panel",
  "Dashboard walkthrough": "Recorrido por el panel",
  "{current} of {total}": "{current} de {total}",
  "That is everything on this dashboard.": "Eso es todo en este panel.",
  "This device has no built-in voice for this language, so captions are shown instead.":
    "Este dispositivo no tiene una voz integrada para este idioma, por lo que se muestran subtítulos en su lugar.",
  "Previous widget": "Widget anterior",
  "Next widget": "Widget siguiente",
  "Play again": "Reproducir de nuevo",
  "Pause": "Pausar",
  "Resume": "Reanudar",
  "Turn sound on": "Activar el sonido",
  "Turn sound off": "Desactivar el sonido",
  "Speed: {rate}. Change speed": "Velocidad: {rate}. Cambiar la velocidad",
  "Here is your dashboard in the operations view.": "Este es su panel en la vista de operaciones.",
  "Here is your dashboard in the executive view.": "Este es su panel en la vista ejecutiva.",
  "On record: {list}.": "Registrados: {list}.",
  "{count} model": "{count} modelo",
  "{count} models": "{count} modelos",
  "{count} vendor": "{count} proveedor",
  "{count} vendors": "{count} proveedores",
  "{count} policy": "{count} política",
  "{count} policies": "{count} políticas",
  "{count} training": "{count} formación",
  "{count} trainings": "{count} formaciones",
  "{count} incident": "{count} incidente",
  "{count} incidents": "{count} incidentes",
  "No tasks are overdue, due soon or upcoming.":
    "No hay tareas vencidas, próximas a vencer ni próximas.",
  "{count} task is overdue.": "{count} tarea está vencida.",
  "{count} tasks are overdue.": "{count} tareas están vencidas.",
  "No tasks are overdue.": "No hay tareas vencidas.",
  "Due soon: {due}. Upcoming: {upcoming}.": "Próximas a vencer: {due}. Próximas: {upcoming}.",
  "By status: {list}.": "Por estado: {list}.",
  "By level: {list}.": "Por nivel: {list}.",
  "No incidents.": "No hay incidentes.",
  "{count} incident in total.": "{count} incidente en total.",
  "{count} incidents in total.": "{count} incidentes en total.",
  "No evidence data.": "No hay datos de evidencias.",
  "{covered} of {total} models have evidence, which is {percent}% coverage.":
    "{covered} de {total} modelos tienen evidencias, lo que supone una cobertura del {percent} %.",
  "Evidence items: {items}. Files uploaded: {files}.":
    "Elementos de evidencia: {items}. Archivos subidos: {files}.",
  "Add data to see your governance score.": "Añada datos para ver su puntuación de gobernanza.",
  "Your AI governance score is {score} out of 100.":
    "Su puntuación de gobernanza de IA es de {score} sobre 100.",
  "The lowest area is {name}, at {score}%.": "El área más baja es {name}, con un {score} %.",
  "No risks identified.": "No se han identificado riesgos.",
  "{count} use case or framework risk.": "{count} riesgo de caso de uso o de marco.",
  "{count} use case and framework risks.": "{count} riesgos de casos de uso y marcos.",
  "No vendor risks.": "No hay riesgos de proveedores.",
  "{count} vendor risk.": "{count} riesgo de proveedor.",
  "{count} vendor risks.": "{count} riesgos de proveedores.",
  "No model risks.": "No hay riesgos de modelos.",
  "{count} model risk.": "{count} riesgo de modelo.",
  "{count} model risks.": "{count} riesgos de modelos.",
  "No use cases created yet.": "Aún no se ha creado ningún caso de uso.",
  "{count} recent use case is listed.": "Se muestra {count} caso de uso reciente.",
  "{count} recent use cases are listed.": "Se muestran {count} casos de uso recientes.",
  "The first is {name}.": "El primero es {name}.",
  "No recent activity.": "No hay actividad reciente.",
  "The latest activity is: {title}.": "La actividad más reciente es: {title}.",
  "These cards show where your use cases are in their lifecycle and what changed this quarter.":
    "Estas tarjetas muestran en qué punto de su ciclo de vida están sus casos de uso y qué ha cambiado este trimestre.",
  "No training data.": "No hay datos de formación.",
  "{count} training in total.": "{count} formación en total.",
  "{count} trainings in total.": "{count} formaciones en total.",
  "{percent}% are completed.": "El {percent} % está completado.",
  "No policies.": "No hay políticas.",
  "{count} policy in total.": "{count} política en total.",
  "{count} policies in total.": "{count} políticas en total.",
  "No models.": "No hay modelos.",
  "{count} model in total.": "{count} modelo en total.",
  "{count} models in total.": "{count} modelos en total.",
  "{name}: no data available.": "{name}: no hay datos disponibles.",
  "{name}: {done} of {total} items implemented.":
    "{name}: {done} de {total} elementos implementados.",
  "{name}: {doneClauses} of {totalClauses} clauses and {doneAnnex} of {totalAnnex} annexes completed.":
    "{name}: {doneClauses} de {totalClauses} cláusulas y {doneAnnex} de {totalAnnex} anexos completados.",
  "{name}: {done} of {total} clauses completed.":
    "{name}: {done} de {total} cláusulas completadas.",
  "{name}: {done} of {total} annexes completed.": "{name}: {done} de {total} anexos completados.",
  "These cards show your AI portfolio exposure, its trend over 90 days and the losses by category.":
    "Estas tarjetas muestran la exposición de su cartera de IA, su evolución en 90 días y las pérdidas por categoría.",
  // Card titles and a legend label the dashboard shows and the walkthrough says.
  // They were only in other areas' dictionaries, so the dashboard had them in English.
  "Incident status": "Estado del incidente",
  "Recent activity": "Actividad reciente",
  "Use case lifecycle": "Ciclo de vida de los casos de uso",
  "Training status": "Estado de la formación",
  "Not assessed": "Sin evaluar",
};
