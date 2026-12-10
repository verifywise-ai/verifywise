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
};
