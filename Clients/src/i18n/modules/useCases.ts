// useCases strings for de, fr and es. English is the key.
// Run `npm run i18n:build` after a change.

export const de: Record<string, string> = {
  "Rare": "Selten",
  "Unlikely": "Unwahrscheinlich",
  "Possible": "Möglich",
  "Likely": "Wahrscheinlich",
  "Almost certain": "Fast sicher",
  "Set by likelihood and severity": "Ergibt sich aus Eintrittswahrscheinlichkeit und Schweregrad",
  "Pick a likelihood and a severity to set the level":
    "Wählen Sie Eintrittswahrscheinlichkeit und Schweregrad, um die Stufe festzulegen",
  "close calls": "Grenzfälle",
  "missed of completed": "übersehen von abgeschlossen",
  "decisions": "Entscheidungen",
  "Second review open": "Zweitprüfung offen",
  "Second review missed": "Zweitprüfung: etwas übersehen",
  "Prohibited, pending": "Verboten, ausstehend",
  "Pending too long": "Zu lange ausstehend",
  "No active reviewer": "Kein aktiver Prüfer",
  "Former user": "Ehemaliger Benutzer",
  "That submission could not be found": "Diese Einreichung wurde nicht gefunden",
  "All forms": "Alle Formulare",
  "Band changed": "Stufe geändert",
  "Band kept": "Stufe beibehalten",
  "Check": "Prüfen",
  "Close call": "Grenzfall",
  "Counts the band in force at decision": "Zählt die Stufe, die bei der Entscheidung galt",
  "Decisions": "Entscheidungen",
  "Failed to load the oversight figures.":
    "Die Kennzahlen zur Aufsicht konnten nicht geladen werden.",
  "Last 12 weeks": "Letzte 12 Wochen",
  "Last 4 weeks": "Letzte 4 Wochen",
  "Last 8 weeks": "Letzte 8 Wochen",
  "Median time": "Mediane Zeit",
  "Median time to decision": "Mediane Zeit bis zur Entscheidung",
  "Never changed a band in": "Keine Stufe geändert in",
  "No decisions in this period.": "Keine Entscheidungen in diesem Zeitraum.",
  "No submissions in this period.": "Keine Einreichungen in diesem Zeitraum.",
  "Redlines caught": "Erkannte rote Linien",
  "Second reviews": "Zweitprüfungen",
  "Suggested risks accepted": "Übernommene Risikovorschläge",
  "Failed to save the second review. Please try again.":
    "Die Zweitprüfung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  "Prohibited practice": "Verbotene Praktik",
  "No usable score": "Keine verwertbare Bewertung",
  "below": "unter",
  "Band raised by a reviewer": "Stufe von einem Prüfer erhöht",
  "Only": "Nur",
  "can decide this submission.": "können über diese Einreichung entscheiden.",
  "Second review": "Zweitprüfung",
  "Required when something was missed": "Erforderlich, wenn etwas übersehen wurde",
  "Agree": "Zustimmen",
  "Missed something": "Etwas übersehen",
  "Agreed with the approval": "Der Genehmigung zugestimmt",
  "Something was missed": "Etwas wurde übersehen",
  "Note:": "Hinweis:",
  "Resolution:": "Lösung:",
  "Resolution note": "Hinweis zur Lösung",
  "What was done about it?": "Was wurde dagegen unternommen?",
  "Mark resolved": "Als gelöst markieren",
  "Assigned to me": "Mir zugewiesen",
  "Scores of": "Bewertungen ab",
  "Close-call margin": "Spanne für Grenzfälle",
  "Second review share %": "Anteil der Zweitprüfungen in %",
  "Points either side of the threshold": "Punkte auf beiden Seiten des Schwellenwerts",
  "No risk score was recorded for this submission.":
    "Für diese Einreichung wurde kein Risikowert erfasst.",
  "set to": "gesetzt auf",
  "band set to": "Stufe gesetzt auf",
  "Scoring…": "Bewertung läuft…",
  "No score yet": "Noch keine Bewertung",
  "at least": "mindestens",
  "(rules only)": "(nur Regeln)",
  "AI scores ranged": "KI-Bewertungen lagen zwischen",
  "The AI median set this score.": "Der KI-Median hat diesen Wert bestimmt.",
  "The rule minimum set this score. The AI scored it lower.":
    "Das Regelminimum hat diesen Wert bestimmt. Die KI hat niedriger bewertet.",
  "Band set to": "Stufe gesetzt auf",
  "AI scoring isn't set up for this form.":
    "Die KI-Bewertung ist für dieses Formular nicht eingerichtet.",
  "AI scoring failed. The score shown comes from the rules only.":
    "Die KI-Bewertung ist fehlgeschlagen. Der angezeigte Wert stammt nur aus den Regeln.",
  "Minimum based on your level change": "Minimum basiert auf Ihrer Stufenänderung",
  "Rules updated since this was scored": "Regeln wurden seit der Bewertung aktualisiert",
  "How this score is built": "So entsteht dieser Wert",
  "EU AI Act level": "Stufe nach EU AI Act",
  "EU AI Act questions apply to use cases, not models.":
    "Die Fragen zum EU AI Act gelten für Anwendungsfälle, nicht für Modelle.",
  "Not rule-checked: this form doesn't ask the EU AI Act questions.":
    "Nicht regelbasiert geprüft: Dieses Formular stellt die Fragen zum EU AI Act nicht.",
  "Rule minimum": "Regelminimum",
  "AI scores": "KI-Bewertungen",
  "Median": "Median",
  "Range": "Spanne",
  "No AI scores": "Keine KI-Bewertungen",
  "The keyword score set this score.": "Die Stichwortbewertung hat diesen Wert bestimmt.",
  "The rule minimum set this score. The keyword score was lower.":
    "Das Regelminimum hat diesen Wert bestimmt. Die Stichwortbewertung war niedriger.",
  "Basic keyword score": "Einfache Stichwortbewertung",
  "No LLM key was available when this was scored, so the score comes from matching keywords in the answers. With an LLM key on the form, new submissions get a much more accurate score and suggested risks.":
    "Beim Bewerten war kein LLM-Schlüssel verfügbar, daher beruht der Wert auf Stichwörtern in den Antworten. Mit einem LLM-Schlüssel im Formular erhalten neue Einreichungen einen deutlich genaueren Wert und Risikovorschläge.",
  "Keyword score": "Stichwortbewertung",
  "{weight}% weight": "Gewichtung {weight} %",
  "Weighted average of six risk dimensions, from keywords in the answers. No LLM key was available when this was scored.":
    "Gewichteter Durchschnitt aus sechs Risikodimensionen, ermittelt aus Stichwörtern in den Antworten. Beim Bewerten war kein LLM-Schlüssel verfügbar.",
  "The final score is the higher of the rule minimum and the keyword score.":
    "Der endgültige Wert ist der höhere von Regelminimum und Stichwortbewertung.",
  "Reasons": "Gründe",
  "Band override": "Manuelle Stufe",
  "Suggesting risks…": "Risiken werden vorgeschlagen…",
  "AI scoring isn't set up for this form, so no risks are suggested.":
    "Die KI-Bewertung ist für dieses Formular nicht eingerichtet, daher werden keine Risiken vorgeschlagen.",
  "Risk suggestions failed. Use Retry in the score section to try again.":
    "Die Risikovorschläge sind fehlgeschlagen. Nutzen Sie „Erneut versuchen“ im Bewertungsbereich.",
  "No risks were suggested for this submission.":
    "Für diese Einreichung wurden keine Risiken vorgeschlagen.",
  "Likelihood:": "Wahrscheinlichkeit:",
  "Severity:": "Schweregrad:",
  "lower-rated suggestions not shown": "niedriger bewertete Vorschläge werden nicht angezeigt",
  "Couldn't retry the assessment. Please try again.":
    "Die Bewertung konnte nicht wiederholt werden. Bitte versuchen Sie es erneut.",
  "Accepted risks are added to the register when you approve.":
    "Angenommene Risiken werden beim Genehmigen in das Register übernommen.",
  "Model risk category": "Modellrisikokategorie",
  "Model risk level": "Modellrisikostufe",
  "(default: 90 days after approval)": "(Standard: 90 Tage nach Genehmigung)",
  "Can't be lower than the rule minimum allows":
    "Darf nicht unter dem liegen, was das Regelminimum erlaubt",
  "Risk score:": "Risikowert:",
  "EU AI Act questions are off. Submissions won't get a rule-based EU AI Act classification, so their risk score has no rule-based minimum and is marked \"not rule-checked\". Use cases approved from this form won't get an EU AI Act classification either.":
    "Die Fragen zum EU AI Act sind deaktiviert. Einreichungen erhalten keine regelbasierte Einstufung nach dem EU AI Act, daher hat ihr Risikowert kein regelbasiertes Minimum und wird als „nicht regelbasiert geprüft“ markiert. Anwendungsfälle, die aus diesem Formular genehmigt werden, erhalten ebenfalls keine Einstufung nach dem EU AI Act.",
  "Used to score submissions and suggest risks. You can also generate suggested questions and field guidance text with AI.":
    "Wird verwendet, um Einreichungen zu bewerten und Risiken vorzuschlagen. Sie können mit KI auch Fragenvorschläge und Hilfetexte für Felder erstellen.",
  "Used to score submissions and suggest risks. Without a key, submissions get a basic keyword score and no suggested risks. Add a key in Settings > LLM keys.":
    "Wird verwendet, um Einreichungen zu bewerten und Risiken vorzuschlagen. Ohne Schlüssel erhalten Einreichungen eine einfache Stichwortbewertung und keine Risikovorschläge. Fügen Sie einen Schlüssel unter Einstellungen > LLM-Schlüssel hinzu.",
  "High-risk roles *": "Hochrisiko-Rollen *",
  "Not a high-risk role:": "Keine Hochrisiko-Rolle:",
  "Roles:": "Rollen:",
  "Roles": "Rollen",
  "Upload new": "Neu hochladen",
  "Manage all organization risks in risk management":
    "Alle Risiken der Organisation im Risikomanagement verwalten",
  "View and add risks for this use case":
    "Risiken für diesen Anwendungsfall anzeigen und hinzufügen",
  "A natural person inside the company (or its authorised representative),":
    "Eine natürliche Person innerhalb des Unternehmens (oder dessen bevollmächtigter Vertreter),",
  "Explain why this submission is being rejected (min. 10 characters)":
    "Erläutern Sie, warum diese Einreichung abgelehnt wird (mind. 10 Zeichen)",
  "Explain why you are overriding the assessed risk tier (min. 10 characters)":
    "Erläutern Sie, warum Sie die bewertete Risikostufe überschreiben (mind. 10 Zeichen)",
  "Note (optional)": "Notiz (optional)",
  "Publish anyway": "Trotzdem veröffentlichen",
  "System / project name": "System- oder Projektname",
  "Team & Compliance": "Team und Compliance",
  "Add a description...": "Beschreibung hinzufügen...",
  "Add question": "Frage hinzufügen",
  "Add risk": "Risiko hinzufügen",
  "Archive form": "Formular archivieren",
  "Captcha answer": "Captcha-Antwort",
  "Close editor": "Editor schließen",
  "Confirm owner change": "Verantwortlichenwechsel bestätigen",
  "External owner": "Externer Verantwortlicher",
  "(external)": "(extern)",
  "an external owner": "einen externen Verantwortlichen",
  "External owners receive email notices only. They have no login and no access to VerifyWise.":
    "Externe Verantwortliche erhalten nur E-Mail-Benachrichtigungen. Sie haben keine Anmeldung und keinen Zugriff auf VerifyWise.",
  "You are setting ownership": "Sie legen die Verantwortung fest",
  "from": "von",
  "Name is required": "Name ist erforderlich",
  "Email is required": "E-Mail ist erforderlich",
  "Enter a valid email address": "Geben Sie eine gültige E-Mail-Adresse ein",
  "Name must be at most 255 characters": "Der Name darf höchstens 255 Zeichen lang sein",
  "Email must be at most 254 characters": "Die E-Mail darf höchstens 254 Zeichen lang sein",
  "Create and manage intake forms for external submissions":
    "Eingangsformulare für externe Einreichungen erstellen und verwalten",
  "Create new form": "Neues Formular erstellen",
  "Delete form": "Formular löschen",
  "Delete question": "Frage löschen",
  "Delete risk item": "Risikoelement löschen",
  "Delete use case": "Anwendungsfall löschen",
  "Edit and resubmit": "Bearbeiten und erneut einreichen",
  "Edit declaration details": "Erklärungsdetails bearbeiten",
  "Edit declaration of conformity": "Konformitätserklärung bearbeiten",
  "Edit EU registration": "EU-Registrierung bearbeiten",
  "Edit EU registration details": "EU-Registrierungsdetails bearbeiten",
  "Edit question": "Frage bearbeiten",
  "Get new question": "Neue Frage abrufen",
  "Import from project risks": "Aus Projektrisiken importieren",
  "Link evidence files to CE Marking": "Nachweisdateien mit CE-Kennzeichnung verknüpfen",
  "Link incidents to CE Marking": "Vorfälle mit CE-Kennzeichnung verknüpfen",
  "Link policies to CE Marking": "Richtlinien mit CE-Kennzeichnung verknüpfen",
  "Move down": "Nach unten verschieben",
  "Move up": "Nach oben verschieben",
  "Regenerate": "Neu generieren",
  "Reset filters": "Filter zurücksetzen",
  "Save results": "Ergebnisse speichern",
  "Save snapshot": "Snapshot speichern",
  "Start new assessment": "Neue Bewertung starten",
  "Affected groups description": "Beschreibung der betroffenen Gruppen",
  "Annex III category": "Anhang-III-Kategorie",
  "Assessment owner": "Verantwortlicher für die Bewertung",
  "Assessment summary": "Zusammenfassung der Bewertung",
  "Completed date": "Abschlussdatum",
  "Consultation notes": "Konsultationsnotizen",
  "Data governance arrangements": "Data-Governance-Regelungen",
  "Declaration document": "Erklärungsdokument",
  "Deployer type": "Betreibertyp",
  "Deployment decision": "Bereitstellungsentscheidung",
  "DPO review status": "DSB-Prüfstatus",
  "EU AI Act reference:": "EU-KI-Verordnung-Referenz:",
  "EU AI Act risk classification": "Risikoklassifizierung gemäß EU-KI-Verordnung",
  "EU record URL": "EU-Datensatz-URL",
  "EU registration ID": "EU-Registrierungs-ID",
  "Existing controls": "Bestehende Kontrollen",
  "Fields": "Felder",
  "First use date": "Datum der ersten Nutzung",
  "Flagged only": "Nur markierte",
  "Font": "Schriftart",
  "Form": "Formular",
  "Form name": "Formularname",
  "FRIA rationale": "FRIA-Begründung",
  "Further action": "Weitere Aktion",
  "Help text": "Hilfetext",
  "High-risk basis": "Hochrisiko-Grundlage",
  "Human oversight measures": "Maßnahmen zur menschlichen Aufsicht",
  "Impact pathway": "Auswirkungspfad",
  "Is this a high-risk AI system?": "Handelt es sich um ein Hochrisiko-KI-System?",
  "Justification": "Begründung",
  "Last updated by": "Zuletzt aktualisiert von",
  "Legal review status": "Rechtlicher Prüfstatus",
  "Linked risk": "Verknüpftes Risiko",
  "Mitigation measures": "Minderungsmaßnahmen",
  "Monitoring schedule": "Überwachungsplan",
  "Operational context": "Operativer Kontext",
  "Organisation name": "Organisationsname",
  "Owner approval status": "Genehmigungsstatus des Verantwortlichen",
  "Project Details": "Projektdetails",
  "Provider information used": "Verwendete Anbieterinformationen",
  "Reason for rejection": "Ablehnungsgrund",
  "Explain what the submitter should change before resubmitting (min. 10 characters)":
    "Erklären Sie, was der Einreichende vor der erneuten Einreichung ändern sollte (mind. 10 Zeichen)",
  "Rejection reason:": "Ablehnungsgrund:",
  "Suggested fix": "Vorgeschlagene Korrektur",
  "Suggested fix:": "Vorgeschlagene Korrektur:",
  "Draft with AI": "Mit KI entwerfen",
  "Draft from risk results": "Aus Risikoergebnissen entwerfen",
  "Drafting suggestion...": "Vorschlag wird entworfen...",
  "Sends the answers, the risk results, and policy titles and summaries to the form's AI model.":
    "Sendet die Antworten, die Risikoergebnisse sowie Titel und Zusammenfassungen von Richtlinien an das KI-Modell des Formulars.",
  "Pre-filled by AI from the answers, the risk results and your policies. You can edit both fields before rejecting.":
    "Von der KI aus den Antworten, den Risikoergebnissen und Ihren Richtlinien vorausgefüllt. Sie können beide Felder vor dem Ablehnen bearbeiten.",
  "Pre-filled from the risk results. You can edit both fields before rejecting.":
    "Aus den Risikoergebnissen vorausgefüllt. Sie können beide Felder vor dem Ablehnen bearbeiten.",
  "The AI draft failed. Empty fields were filled from the risk results.":
    "Der KI-Entwurf ist fehlgeschlagen. Leere Felder wurden aus den Risikoergebnissen ausgefüllt.",
  "Could not draft the rejection. Try again or write both fields.":
    "Die Ablehnung konnte nicht entworfen werden. Versuchen Sie es erneut oder füllen Sie beide Felder selbst aus.",
  "Please provide a suggested fix.": "Bitte geben Sie eine vorgeschlagene Korrektur an.",
  "Suggested fix must be at least 10 characters.":
    "Die vorgeschlagene Korrektur muss mindestens 10 Zeichen lang sein.",
  "Please provide a reason for rejection.": "Bitte geben Sie einen Ablehnungsgrund an.",
  "Rejection reason must be at least 10 characters.":
    "Der Ablehnungsgrund muss mindestens 10 Zeichen lang sein.",
  "Redress and contestability process": "Beschwerde- und Anfechtungsverfahren",
  "Registration date": "Registrierungsdatum",
  "Required field": "Pflichtfeld",
  "Required fields not mapped": "Pflichtfelder nicht zugeordnet",
  "Review cycle": "Prüfzyklus",
  "Review submission": "Einreichung prüfen",
  "Rights flagged": "Markierte Rechte",
  "Risk scenarios": "Risikoszenarien",
  "Risk tier": "Risikostufe",
  "Search forms...": "Formulare suchen...",
  "Search submissions...": "Einreichungen suchen...",
  "Signed on": "Unterzeichnet am",
  "Stakeholders consulted": "Konsultierte Stakeholder",
  "Submissions will appear here when external users fill in your published forms.":
    "Einreichungen erscheinen hier, wenn externe Benutzer Ihre veröffentlichten Formulare ausfüllen.",
  "Submitted": "Eingereicht",
  "Submitter": "Einreicher",
  "Transparency measures": "Transparenzmaßnahmen",
  "Untitled form": "Unbenanntes Formular",
  "Use Case Overview": "Anwendungsfall-Übersicht",
  "Use case risks": "Anwendungsfall-Risiken",
  "Vulnerability context": "Kontext der Sicherheitslücke",
  "What type of entity will this form create?": "Welchen Entitätstyp erstellt dieses Formular?",
  "Who is a Signatory?": "Wer ist ein Unterzeichner?",
  "Whose name and role appear on the declaration document":
    "Wessen Name und Rolle auf dem Erklärungsdokument erscheinen",
  "No AI models linked to this project yet": "Noch keine KI-Modelle mit diesem Projekt verknüpft",
  "No project selected": "Kein Projekt ausgewählt",
  "Assess the potential impact of the AI system on each fundamental right from the EU Charter.":
    "Die potenzielle Auswirkung des KI-Systems auf jedes Grundrecht aus der EU-Charta bewerten.",
  "Configure the monitoring question details": "Details der Überwachungsfrage konfigurieren",
  "Describe any conditions that must be met before deployment, or explain the rationale behind the deployment decision...":
    "Bedingungen beschreiben, die vor der Bereitstellung erfüllt sein müssen, oder die Begründung für die Bereitstellungsentscheidung erläutern...",
  "Describe the measures in place to ensure human oversight, transparency, and the ability to contest AI-driven decisions.":
    "Maßnahmen beschreiben, die menschliche Aufsicht, Transparenz und die Möglichkeit zur Anfechtung KI-gesteuerter Entscheidungen gewährleisten.",
  "Determine if this AI system requires a FRIA under EU AI Act Article 27.":
    "Feststellen, ob dieses KI-System eine FRIA gemäß Artikel 27 der EU-KI-Verordnung erfordert.",
  "Enter document link or reference": "Dokumentlink oder Referenz eingeben",
  "Enter EU database record URL": "URL des EU-Datenbankeintrags eingeben",
  "Enter name or role": "Name oder Rolle eingeben",
  "Enter registration ID": "Registrierungs-ID eingeben",
  "Enter signatory name": "Name des Unterzeichners eingeben",
  "Explain why this field matters for governance...":
    "Erläutern Sie, warum dieses Feld für Governance wichtig ist...",
  "Identify specific risks of harm that the AI system may pose to fundamental rights.":
    "Spezifische Schadensrisiken identifizieren, die das KI-System für Grundrechte darstellen kann.",
  "Identify the categories of natural persons and groups likely to be affected by the AI system.":
    "Kategorien natürlicher Personen und Gruppen identifizieren, die vom KI-System voraussichtlich betroffen sind.",
  "Identify the deployer organisation and the AI system under assessment.":
    "Die Betreiberorganisation und das zu bewertende KI-System identifizieren.",
  "Map to entity field": "Einem Entitätsfeld zuordnen",
  "Officially authorised to sign regulatory declarations,":
    "Offiziell befugt, regulatorische Erklärungen zu unterzeichnen,",
  "Previously saved snapshots of this assessment.":
    "Zuvor gespeicherte Snapshots dieser Bewertung.",
  "Publish with unmapped fields?": "Mit nicht zugeordneten Feldern veröffentlichen?",
  "Record the consultation process and approvals required before deploying the AI system.":
    "Den Konsultationsprozess und erforderliche Genehmigungen vor der Bereitstellung des KI-Systems erfassen.",
  "Review the overall assessment and record the deployment decision.":
    "Die Gesamtbewertung prüfen und die Bereitstellungsentscheidung erfassen.",
  "Select evidence files to link with this CE Marking process. These files will serve as supporting documentation.":
    "Nachweisdateien auswählen, die mit diesem CE-Kennzeichnungsprozess verknüpft werden. Diese Dateien dienen als unterstützende Dokumentation.",
  "Select incidents to link with this CE Marking process. These incidents will be included in your compliance documentation.":
    "Vorfälle auswählen, die mit diesem CE-Kennzeichnungsprozess verknüpft werden. Diese Vorfälle werden in Ihre Compliance-Dokumentation einbezogen.",
  "Select policies to link with this CE Marking process. These policies will be included in your compliance documentation.":
    "Richtlinien auswählen, die mit diesem CE-Kennzeichnungsprozess verknüpft werden. Diese Richtlinien werden in Ihre Compliance-Dokumentation einbezogen.",
  "Select project risks to import into the FRIA risk register.":
    "Projektrisiken auswählen, die in das FRIA-Risikoregister importiert werden.",
  "Select recipients": "Empfänger auswählen",
  "Update the declaration status, signatory details, and documentation.":
    "Erklärungsstatus, Unterzeichnerdetails und Dokumentation aktualisieren.",
  "Update the EU registration status, ID, and database record details.":
    "EU-Registrierungsstatus, ID und Datenbankeintrag-Details aktualisieren.",
  "Update the status, ownership, and details for this conformity assessment step.":
    "Status, Verantwortlichkeit und Details für diesen Konformitätsbewertungsschritt aktualisieren.",
  "Decision conditions / rationale": "Entscheidungsbedingungen / Begründung",
  "Max length": "Max. Länge",
  "Max value": "Max. Wert",
  "Min length": "Min. Länge",
  "Min value": "Min. Wert",
  "Period / frequency details": "Zeitraum- / Häufigkeitsdetails",
  "Provide a detailed description of this conformity assessment step, including objectives, deliverables, and success criteria.":
    "Eine detaillierte Beschreibung dieses Konformitätsbewertungsschritts geben, einschließlich Ziele, Lieferobjekte und Erfolgskriterien.",
  "Wide": "Breit",
  "e.g. Completed sections 1-4": "z. B. Abschnitte 1-4 abgeschlossen",
  "of assessment complete": "der Bewertung abgeschlossen",
  "Condition": "Bedingung",
  "Standard": "Standard",
  "Prefix": "Präfix",
  "A concise name for your AI use case": "Ein prägnanter Name für Ihren KI-Anwendungsfall",
  "AI-suggested questions": "KI-vorgeschlagene Fragen",
  "ANNEX III CATEGORY": "ANHANG III KATEGORIE",
  "Add Framework": "Rahmenwerk hinzufügen",
  "Add all monitored regulations and standards of the use case.":
    "Fügen Sie alle überwachten Vorschriften und Standards des Anwendungsfalls hinzu.",
  "Add all team members of the use case.":
    "Fügen Sie alle Teammitglieder des Anwendungsfalls hinzu.",
  "Add at least 2 options for the user to choose from":
    "Fügen Sie mindestens 2 Optionen zur Auswahl hinzu",
  "Alignment": "Ausrichtung",
  "All suggested questions have been added. Click regenerate for more.":
    "Alle vorgeschlagenen Fragen wurden hinzugefügt. Klicken Sie auf Neu generieren für weitere.",
  "Allow flag for concern": "Markierung als Anliegen erlauben",
  "Annex I": "Anhang I",
  "Annex III": "Anhang III",
  "Are you sure you want to delete the use case?":
    "Möchten Sie den Anwendungsfall wirklich löschen?",
  "Article 27(1)": "Artikel 27(1)",
  "Article 27(1)(a)": "Artikel 27(1)(a)",
  "Article 27(1)(g)": "Artikel 27(1)(g)",
  "Article 27(3)": "Artikel 27(3)",
  "Article 27(4)": "Artikel 27(4)",
  "Article 27(5)": "Artikel 27(5)",
  "Article 6": "Artikel 6",
  "Basic settings": "Grundeinstellungen",
  "Calculate your AI risk classification": "Berechnen Sie Ihre KI-Risikoklassifizierung",
  "Classification and scope": "Klassifizierung und Geltungsbereich",
  "Conformity assessment steps": "Schritte der Konformitätsbewertung",
  "Contact information (always shown)": "Kontaktinformationen (immer sichtbar)",
  "Create form": "Formular erstellen",
  "Customize": "Anpassen",
  "DECLARATION DOCUMENT LINK": "ERKLÄRUNGSDOKUMENT-LINK",
  "Days before escalating": "Tage vor Eskalation",
  "Days before sending reminder": "Tage vor dem Senden einer Erinnerung",
  "Declaration of conformity": "Konformitätserklärung",
  "Design": "Design",
  "Development stage of this use case": "Entwicklungsstadium dieses Anwendungsfalls",
  "EU AI Act completion": "Fertigstellung EU-KI-Verordnung",
  "EU AI Act reference": "Referenz EU-KI-Verordnung",
  "EU Charter of Fundamental Rights": "EU-Charta der Grundrechte",
  "EU RECORD URL": "EU-DATENSATZ-URL",
  "EU REGISTRATION ID": "EU-REGISTRIERUNGS-ID",
  "EU registration": "EU-Registrierung",
  "EVIDENCE LINKED TO EU AI ACT REQUIREMENTS": "MIT EU-KI-VERORDNUNG VERKNÜPFTE NACHWEISE",
  "Entity mapping": "Entitätszuordnung",
  "Escalate after": "Eskalieren nach",
  "Escalation contact": "Eskalationskontakt",
  "Field settings": "Feldeinstellungen",
  "Show this field only if…": "Dieses Feld nur anzeigen, wenn…",
  "Always shown": "Immer angezeigt",
  "is one of": "ist eines von",
  "includes": "enthält",
  "does not include": "enthält nicht",
  "includes any of": "enthält eines von",
  "is checked": "ist ausgewählt",
  "is not checked": "ist nicht ausgewählt",
  "Required when shown": "Erforderlich, wenn angezeigt",
  "Type { to insert a field": "Geben Sie { ein, um ein Feld einzufügen",
  "Add condition": "Bedingung hinzufügen",
  "Conditional": "Bedingt",
  "Fix the highlighted fields before saving":
    "Korrigieren Sie die markierten Felder vor dem Speichern",
  "Remove condition": "Bedingung entfernen",
  "Risk dimension": "Risikodimension",
  "Advanced": "Erweitert",
  "Calculated": "Berechnet",
  "Other answers": "Weitere Antworten",
  "This field is always shown: it fills a required field of the new entity":
    "Dieses Feld wird immer angezeigt: Es füllt ein Pflichtfeld des neuen Eintrags",
  "Fix the highlighted fields before publishing":
    "Korrigieren Sie die markierten Felder vor dem Veröffentlichen",
  "Draft saved. Fix the highlighted fields before publishing":
    "Entwurf gespeichert. Korrigieren Sie die markierten Felder vor dem Veröffentlichen",
  "Additional answers": "Zusätzliche Antworten",
  "Calculation": "Berechnung",
  "Decimals": "Dezimalstellen",
  "Formula": "Formel",
  "Result with every input set to 1:": "Ergebnis, wenn jede Eingabe 1 ist:",
  "Suffix": "Suffix",
  "Field types": "Feldtypen",
  "Flag concern": "Anliegen markieren",
  "Flagged rights": "Markierte Rechte",
  "Form settings": "Formulareinstellungen",
  "Form unavailable": "Formular nicht verfügbar",
  "From:": "Von:",
  "Generating questions...": "Fragen werden generiert...",
  "Guidance text": "Anleitungstext",
  "HIGH RISK AI SYSTEM": "KI-SYSTEM MIT HOHEM RISIKO",
  "How often to run monitoring": "Wie oft die Überwachung ausgeführt werden soll",
  "If you are not sure about the high risk role,&nbsp;":
    "Wenn Sie sich bezüglich der Hochrisikorolle nicht sicher sind,&nbsp;",
  "Incidents for this use case": "Vorfälle für diesen Anwendungsfall",
  "Industry sector for this use case": "Branche für diesen Anwendungsfall",
  "Intake form submission": "Aufnahmeformular-Einreichung",
  "LLM key": "LLM-Schlüssel",
  "Loading project risks...": "Projektrisiken werden geladen...",
  "Manage frameworks/regulations": "Rahmenwerke/Vorschriften verwalten",
  "Manage linked evidence": "Verknüpfte Nachweise verwalten",
  "Manage linked policies": "Verknüpfte Richtlinien verwalten",
  "Monitoring cycle not found": "Überwachungszyklus nicht gefunden",
  "Monitoring questions": "Überwachungsfragen",
  "Monitoring reports": "Überwachungsberichte",
  "No compatible entity fields for this field type":
    "Keine kompatiblen Entitätsfelder für diesen Feldtyp",
  "No declaration document linked": "Kein Erklärungsdokument verknüpft",
  "No entity field mappings defined for this form.":
    "Keine Entitätsfeldzuordnungen für dieses Formular definiert.",
  "No evidence files available. Upload files in the Files section first.":
    "Keine Nachweisdateien verfügbar. Laden Sie zuerst Dateien im Abschnitt Dateien hoch.",
  "No frameworks installed": "Keine Rahmenwerke installiert",
  "No fundamental rights loaded. Save the FRIA to generate the rights matrix.":
    "Keine Grundrechte geladen. Speichern Sie die FRIA, um die Rechtsmatrix zu generieren.",
  "No incidents available. Create incidents in the Incident Management section first.":
    "Keine Vorfälle verfügbar. Erstellen Sie zuerst Vorfälle im Abschnitt Vorfallsmanagement.",
  "No policies available. Create policies in the Policies section first.":
    "Keine Richtlinien verfügbar. Erstellen Sie zuerst Richtlinien im Abschnitt Richtlinien.",
  "No questions configured. Add questions to start monitoring.":
    "Keine Fragen konfiguriert. Fügen Sie Fragen hinzu, um die Überwachung zu starten.",
  "No risk items yet. Add a risk to get started.":
    "Noch keine Risikoeinträge. Fügen Sie ein Risiko hinzu, um zu beginnen.",
  'No snapshots saved yet. Use "Save snapshot" to create one.':
    'Noch keine Snapshots gespeichert. Verwenden Sie "Snapshot speichern", um einen zu erstellen.',
  "Not sure about your risk level?&nbsp;": "Unsicher über Ihr Risikoniveau?&nbsp;",
  "Notification time": "Benachrichtigungszeit",
  'Optional article reference (e.g., "Article 9", "Article 72")':
    'Optionale Artikelreferenz (z. B. "Artikel 9", "Artikel 72")',
  'Optional guidance text shown when user answers "No"':
    'Optionaler Anleitungstext, der angezeigt wird, wenn der Benutzer mit "Nein" antwortet',
  "Overview of this use case": "Übersicht dieses Anwendungsfalls",
  "POLICIES LINKED TO EU AI ACT": "MIT EU-KI-VERORDNUNG VERKNÜPFTE RICHTLINIEN",
  "Please solve this simple math problem to verify you are human":
    "Bitte lösen Sie diese einfache Rechenaufgabe, um zu bestätigen, dass Sie ein Mensch sind",
  "Policies and evidence": "Richtlinien und Nachweise",
  "Powered by VerifyWise": "Bereitgestellt von VerifyWise",
  "Project are loading...": "Projekt wird geladen...",
  "Questions asked during each monitoring cycle":
    "Fragen, die in jedem Überwachungszyklus gestellt werden",
  "REGISTRATION DATE": "REGISTRIERUNGSDATUM",
  "ROLE IN PRODUCT": "ROLLE IM PRODUKT",
  "Reject submission": "Einreichung ablehnen",
  "Reject this submission instead": "Diese Einreichung stattdessen ablehnen",
  "Reminder after": "Erinnerung nach",
  "Required (blocks publishing):": "Erforderlich (blockiert Veröffentlichung):",
  "Required question": "Pflichtfrage",
  "Intake risk score pending...": "Risikobewertung aus dem Eingangsformular ausstehend...",
  "SIGNED ON": "UNTERSCHRIEBEN AM",
  "Saved key": "Gespeicherter Schlüssel",
  "Saved by": "Gespeichert von",
  "Security check": "Sicherheitsprüfung",
  "Show AI-suggested questions while building the form":
    "KI-vorgeschlagene Fragen beim Erstellen des Formulars anzeigen",
  "Signatory": "Unterzeichner",
  "Start building your form": "Beginnen Sie mit dem Aufbau Ihres Formulars",
  "Submission approved": "Einreichung genehmigt",
  "Submission received": "Einreichung empfangen",
  "Submission rejected": "Einreichung abgelehnt",
  "Submission responses will be emailed to selected recipients":
    "Einreichungsantworten werden per E-Mail an ausgewählte Empfänger gesendet",
  "Suggested questions": "Vorgeschlagene Fragen",
  'Suggestion when "No" is selected': 'Vorschlag bei Auswahl von "Nein"',
  "Summary of this use case against your EU AI Act mappings.":
    "Zusammenfassung dieses Anwendungsfalls anhand Ihrer EU-KI-Verordnung-Zuordnungen.",
  "TOTAL INCIDENTS": "GESAMTVORFÄLLE",
  "Time of day to send notifications": "Tageszeit zum Senden von Benachrichtigungen",
  "To:": "An:",
  "Type mismatch (blocks publishing):": "Typkonflikt (blockiert Veröffentlichung):",
  "Unable to load activity history": "Aktivitätsverlauf konnte nicht geladen werden",
  "Unsaved": "Nicht gespeichert",
  "Use-case general view": "Anwendungsfall-Gesamtansicht",
  "User can flag this question for immediate attention":
    "Der Benutzer kann diese Frage zur sofortigen Beachtung markieren",
  "User must answer this question to submit":
    "Der Benutzer muss diese Frage beantworten, um abzusenden",
  "View and download past monitoring cycle reports":
    "Vergangene Überwachungszyklus-Berichte anzeigen und herunterladen",
  "View detailed EU AI Act checklist": "Detaillierte Checkliste zur EU-KI-Verordnung anzeigen",
  "View incidents for this use case": "Vorfälle für diesen Anwendungsfall anzeigen",
  "Vulnerable group flags": "Markierungen für gefährdete Gruppen",
  "What you aim to achieve": "Was Sie erreichen möchten",
  "When to begin monitoring": "Wann mit der Überwachung beginnen",
  "Who to notify on escalation": "Wer bei Eskalation benachrichtigt werden soll",
  "Your contact information": "Ihre Kontaktinformationen",
  "AI risk suggestions": "KI-Risikovorschläge",
  "Access completed controls, linked policies, and uploaded evidence files. Maintain comprehensive documentation for audit readiness.":
    "Greifen Sie auf abgeschlossene Kontrollen, verknüpfte Richtlinien und hochgeladene Nachweisdateien zu. Pflegen Sie eine umfassende Dokumentation für die Audit-Bereitschaft.",
  "Add at least one field before publishing":
    "Fügen Sie mindestens ein Feld hinzu, bevor Sie veröffentlichen",
  "All submissions": "Alle Einreichungen",
  "An error occured while deleting the project.":
    "Beim Löschen des Projekts ist ein Fehler aufgetreten.",
  "An error occurred while adding the framework.":
    "Beim Hinzufügen des Rahmenwerks ist ein Fehler aufgetreten.",
  "An error occurred while removing the framework.":
    "Beim Entfernen des Rahmenwerks ist ein Fehler aufgetreten.",
  "Annex I product": "Anhang-I-Produkt",
  "Annex III use case": "Anhang-III-Anwendungsfall",
  "Annually": "Jährlich",
  "Arial": "Arial",
  "Body governed by public law": "Einrichtung des öffentlichen Rechts",
  "Checkbox": "Kontrollkästchen",
  "Collect information about an AI model": "Informationen über ein KI-Modell sammeln",
  "Collect information about an AI use case or project":
    "Informationen über einen KI-Anwendungsfall oder ein Projekt sammeln",
  "Component in a larger AI product or workflow":
    "Komponente in einem größeren KI-Produkt oder Arbeitsablauf",
  "Confirm Classification Change": "Klassifizierungsänderung bestätigen",
  "Controls and evidence": "Kontrollen und Nachweise",
  "Do not proceed": "Nicht fortfahren",
  "Dropdown": "Dropdown",
  "Elderly": "Ältere Menschen",
  "Ethnic minorities": "Ethnische Minderheiten",
  "Every 6 months": "Alle 6 Monate",
  "FINAL RISK LEVEL": "ENDGÜLTIGES RISIKONIVEAU",
  "Failed to archive form": "Archivieren des Formulars fehlgeschlagen",
  "Failed to copy link": "Kopieren des Links fehlgeschlagen",
  "Failed to delete project. Please try again.":
    "Löschen des Projekts fehlgeschlagen. Bitte erneut versuchen.",
  "Failed to generate risk suggestions. Please try again.":
    "Generieren der Risikovorschläge fehlgeschlagen. Bitte versuchen Sie es erneut.",
  "Failed to load form": "Laden des Formulars fehlgeschlagen",
  "Failed to load forms": "Laden der Formulare fehlgeschlagen",
  "Failed to load submissions": "Laden der Einreichungen fehlgeschlagen",
  "Failed to load version history": "Laden des Versionsverlaufs fehlgeschlagen",
  "Failed to publish form": "Veröffentlichen des Formulars fehlgeschlagen",
  "Failed to save form": "Speichern des Formulars fehlgeschlagen",
  "Form archived": "Formular archiviert",
  "Form archived successfully": "Formular erfolgreich archiviert",
  "Form created successfully": "Formular erfolgreich erstellt",
  "Form deleted": "Formular gelöscht",
  "Form link copied to clipboard": "Formularlink in die Zwischenablage kopiert",
  "Form name is required": "Formularname ist erforderlich",
  "Form published successfully": "Formular erfolgreich veröffentlicht",
  "Form saved successfully": "Formular erfolgreich gespeichert",
  "Form validation fails.": "Formularvalidierung fehlgeschlagen.",
  "Forms": "Formulare",
  "Framework compliance": "Rahmenwerk-Compliance",
  "Framework not found or could not be removed from the project":
    "Rahmenwerk nicht gefunden oder konnte nicht aus dem Projekt entfernt werden",
  "Full name": "Vollständiger Name",
  "Geist": "Geist",
  "General purpose or foundation model integrated into a downstream system":
    "Allzweck- oder Foundation-Modell, integriert in ein nachgelagertes System",
  "Georgia": "Georgia",
  "Inter": "Inter",
  "Low-income individuals": "Personen mit niedrigem Einkommen",
  "Migrants": "Migranten",
  "Minors": "Minderjährige",
  "Multi-select": "Mehrfachauswahl",
  "Multiple choice": "Mehrfachauswahl",
  "Navigate project sections": "Projektabschnitte navigieren",
  "Needs legal review": "Benötigt rechtliche Überprüfung",
  "Not registered": "Nicht registriert",
  "On material change": "Bei wesentlicher Änderung",
  "Only those who are added will be able to see the use case.":
    "Nur die hinzugefügten Personen können den Anwendungsfall sehen.",
  "Persons with disabilities": "Menschen mit Behinderungen",
  "Private entity": "Private Einrichtung",
  "Private entity serving public interest": "Private Einrichtung im öffentlichen Interesse",
  "Proceed": "Fortfahren",
  "Proceed with conditions": "Mit Bedingungen fortfahren",
  "Prohibited AI system": "Verbotenes KI-System",
  "Project updated successfully": "Projekt erfolgreich aktualisiert",
  "Publish the form first to generate a preview link":
    "Veröffentlichen Sie zuerst das Formular, um einen Vorschau-Link zu generieren",
  "Publish the form first to generate a shareable link":
    "Veröffentlichen Sie zuerst das Formular, um einen teilbaren Link zu generieren",
  "Quarterly": "Vierteljährlich",
  "REVIEW DATE": "ÜBERPRÜFUNGSDATUM",
  "Ready for signature": "Bereit zur Unterschrift",
  "Registered": "Registriert",
  "Risk classification": "Risikoklassifizierung",
  "Risk items": "Risikoeinträge",
  "Risk overview": "Risikoübersicht",
  "Roboto": "Roboto",
  "Safety component of a product": "Sicherheitskomponente eines Produkts",
  "Short text": "Kurztext",
  "Signed": "Unterzeichnet",
  "Standalone AI system": "Eigenständiges KI-System",
  "Switch between project overview, use case risks, and settings. Each tab provides detailed information and management capabilities for your AI use case.":
    "Wechseln Sie zwischen Projektübersicht, Anwendungsfallrisiken und Einstellungen. Jeder Tab bietet detaillierte Informationen und Verwaltungsfunktionen für Ihren KI-Anwendungsfall.",
  "Text response": "Textantwort",
  "Track your progress implementing compliance frameworks like ISO 42001. Monitor clause completion and identify gaps in your governance process.":
    "Verfolgen Sie Ihren Fortschritt bei der Umsetzung von Compliance-Rahmenwerken wie ISO 42001. Überwachen Sie den Klauselabschluss und identifizieren Sie Lücken in Ihrem Governance-Prozess.",
  "Unclear": "Unklar",
  "VENDOR NAME": "ANBIETERNAME",
  "Verdana": "Verdana",
  "View risk distribution across severity levels. Identify high-priority risks requiring immediate attention and mitigation.":
    "Sehen Sie die Risikoverteilung über Schweregrade hinweg. Identifizieren Sie Risiken mit hoher Priorität, die sofortige Aufmerksamkeit und Minderung erfordern.",
  "Workers": "Arbeitnehmer",
  "How is the AI use case deployed?": "Wie wird der KI-Anwendungsfall bereitgestellt?",
  "Select the category that best describes the use case.":
    "Wählen Sie die Kategorie, die den Anwendungsfall am besten beschreibt.",
  "Use case audience": "Zielgruppe des Anwendungsfalls",
  "Use case category": "Kategorie des Anwendungsfalls",
  "Use case purpose": "Zweck des Anwendungsfalls",
  "What business purpose does the use case serve?":
    "Welchem geschäftlichen Zweck dient der Anwendungsfall?",
  "Who is the intended audience for the use case?":
    "Wer ist die gewünschte Zielgruppe für den Anwendungsfall?",
  "AI readiness": "KI-Bereitschaft",
  "Risk added": "Risiko hinzugefügt",
  "No use case selected. Open a use case before asking for risk suggestions.":
    "Kein Anwendungsfall ausgewählt. Öffnen Sie einen Anwendungsfall, bevor Sie Risikovorschläge anfordern.",
  "A justification of at least 10 characters is required when changing the EU AI Act classification.":
    "Wenn Sie die Klassifizierung nach EU-KI-Verordnung ändern, ist eine Begründung mit mindestens 10 Zeichen erforderlich.",
  "Answer these questions about the AI system first. They follow the EU AI Act.":
    "Beantworten Sie zunächst diese Fragen zum KI-System. Sie folgen der EU-KI-Verordnung.",
  "Answers": "Antworten",
  "A justification of at least 10 characters is required to approve a prohibited use case.":
    "Für die Genehmigung eines verbotenen Anwendungsfalls ist eine Begründung mit mindestens 10 Zeichen erforderlich.",
  "Explain why you are approving a prohibited use case (min. 10 characters)":
    "Erläutern Sie, warum Sie einen verbotenen Anwendungsfall genehmigen (mind. 10 Zeichen)",
  "Justification for approving a prohibited use case":
    "Begründung für die Genehmigung eines verbotenen Anwendungsfalls",
  "Approving creates a use case classified as prohibited.":
    "Bei Genehmigung wird ein als verboten eingestufter Anwendungsfall erstellt.",
  "Classification for the new use case": "Klassifizierung für den neuen Anwendungsfall",
  "EU AI Act classification": "Klassifizierung nach EU-KI-Verordnung",
  "EU AI Act risk classification step": "Schritt zur Risikoklassifizierung nach EU-KI-Verordnung",
  "Submitters answer these questions first. The result is shown only to reviewers.":
    "Einreichende beantworten diese Fragen zuerst. Das Ergebnis sehen nur Prüfende.",
  "Loading questions...": "Fragen werden geladen...",
  "The questions could not be loaded.": "Die Fragen konnten nicht geladen werden.",
  "Questions": "Fragen",
  "View questions": "Fragen ansehen",
  "EU AI Act questionnaire": "Fragebogen zur EU-KI-Verordnung",
  "questions": "Fragen",
  "asked before the form": "vor dem Formular gestellt",
  "Scope and role": "Anwendungsbereich und Rolle",
  "Article 5 · Prohibited practices": "Artikel 5 · Verbotene Praktiken",
  "Annex I · Product safety": "Anhang I · Produktsicherheit",
  "Annex III · High-risk uses": "Anhang III · Hochrisiko-Verwendungen",
  "Article 50 · Transparency": "Artikel 50 · Transparenz",
  "Other questions": "Weitere Fragen",
  "Select all that apply": "Alle zutreffenden auswählen",
  "Cannot be combined with other answers": "Kann nicht mit anderen Antworten kombiniert werden",
  "Shown when": "Angezeigt bei",
  "Shown depending on earlier answers": "Abhängig von früheren Antworten angezeigt",
  "Explain why you are changing the computed classification (min. 10 characters)":
    "Erläutern Sie, warum Sie die berechnete Klassifizierung ändern (mind. 10 Zeichen)",
  "High-risk AI system": "Hochrisiko-KI-System",
  "Intake risk score": "Risikobewertung aus dem Eingangsformular",
  "Justification must be at least 10 characters":
    "Die Begründung muss mindestens 10 Zeichen lang sein",
  "No specific EU AI Act obligations apply beyond AI literacy.":
    "Über die KI-Kompetenz hinaus gelten keine besonderen Pflichten nach der EU-KI-Verordnung.",
  "Obligations": "Pflichten",
  "Outside the EU AI Act": "Außerhalb der EU-KI-Verordnung",
  "Justification is required when overriding the intake risk score.":
    "Beim Überschreiben der Risikobewertung aus dem Eingangsformular ist eine Begründung erforderlich.",
  "Review the intake risk score, EU AI Act classification and entity data before approving or rejecting":
    "Prüfen Sie die Risikobewertung aus dem Eingangsformular, die Klassifizierung nach EU-KI-Verordnung und die Entitätsdaten, bevor Sie genehmigen oder ablehnen",
  "Review the intake risk score and entity data before approving or rejecting":
    "Prüfen Sie die Risikobewertung aus dem Eingangsformular und die Entitätsdaten, bevor Sie genehmigen oder ablehnen",
  "Research and development systems not placed on the market or used are outside the EU AI Act.":
    "Forschungs- und Entwicklungssysteme, die weder in Verkehr gebracht noch verwendet werden, fallen nicht unter die EU-KI-Verordnung.",
  "Role:": "Rolle:",
  "Submitters answer the EU AI Act risk questionnaire before the form's questions. Reviewers see the result, and it becomes the use case's risk classification on approval.":
    "Einreicher beantworten den Risikofragebogen zur EU-KI-Verordnung vor den Fragen des Formulars. Prüfer sehen das Ergebnis, und bei Genehmigung wird es zur Risikoklassifizierung des Anwendungsfalls.",
  "The system falls under a prohibited practice in Article 5.":
    "Das System fällt unter eine verbotene Praktik nach Artikel 5.",
  "This system has transparency obligations under Article 50.":
    "Für dieses System gelten Transparenzpflichten nach Artikel 50.",
  "This system is high risk and must meet the EU AI Act requirements for high-risk systems.":
    "Dieses System ist ein Hochrisiko-System und muss die Anforderungen der EU-KI-Verordnung an Hochrisiko-Systeme erfüllen.",
  "Turning this on unmaps the questions that set the AI risk classification and the high-risk role. They stay on the form; delete them so submitters are not asked twice.":
    "Beim Aktivieren wird die Zuordnung der Fragen aufgehoben, die die KI-Risikoklassifizierung und die Hochrisiko-Rolle festlegen. Sie bleiben im Formular; löschen Sie sie, damit Einreichende nicht doppelt gefragt werden.",
  "Updated since submission": "Seit der Einreichung aktualisiert",
  "Why": "Warum",
  "This use case is waiting for approval. You can read this overview, but the other tabs stay disabled until the request is approved or rejected, and the frameworks picked at creation are added only once it is approved. Follow the request under Approval requests in the header.":
    "Dieser Anwendungsfall wartet auf Genehmigung. Sie können diese Übersicht lesen, aber die übrigen Tabs bleiben deaktiviert, bis die Anfrage genehmigt oder abgelehnt wird, und die bei der Erstellung gewählten Rahmenwerke werden erst nach der Genehmigung hinzugefügt. Verfolgen Sie die Anfrage unter Genehmigungsanfragen in der Kopfzeile.",
  "This use case was rejected, so it can no longer be used. The tabs stay disabled and the frameworks picked at creation were never added. See the rejection comment under Approval requests in the header.":
    "Dieser Anwendungsfall wurde abgelehnt und kann nicht mehr verwendet werden. Die Tabs bleiben deaktiviert und die bei der Erstellung gewählten Rahmenwerke wurden nie hinzugefügt. Den Ablehnungskommentar finden Sie unter Genehmigungsanfragen in der Kopfzeile.",
  "Back to use cases": "Zurück zu den Anwendungsfällen",
  "CE marking": "CE-Kennzeichnung",
  "Delete this use case?": "Diesen Anwendungsfall löschen?",
  "This deletes the use case, its framework progress and its files. Its risks stay in the risk register but are no longer linked to it. This cannot be undone.":
    "Dadurch werden der Anwendungsfall, sein Framework-Fortschritt und seine Dateien gelöscht. Seine Risiken bleiben im Risikoregister, sind aber nicht mehr mit ihm verknüpft. Dies kann nicht rückgängig gemacht werden.",
  "EU AI Act completion status": "Fertigstellungsstatus EU-KI-Verordnung",
  "EU AI Act (organization) completion status":
    "Fertigstellungsstatus EU-KI-Verordnung (Organisation)",
  "Applies when the EU AI Act is added. This tab stays because it holds saved work.":
    "Gilt, wenn die EU-KI-Verordnung hinzugefügt ist. Dieser Tab bleibt, weil er gespeicherte Arbeit enthält.",
  "Add EU AI Act": "EU-KI-Verordnung hinzufügen",
  "Applies when the EU AI Act is added.": "Gilt, wenn die EU-KI-Verordnung hinzugefügt ist.",
  "Applies to use cases with the EU AI Act. This tab stays because it holds saved work.":
    "Gilt für Anwendungsfälle mit der EU-KI-Verordnung. Dieser Tab bleibt, weil er gespeicherte Arbeit enthält.",
  "Applies to use cases with the EU AI Act.": "Gilt für Anwendungsfälle mit der EU-KI-Verordnung.",
  "ISO 42001 completion status": "Fertigstellungsstatus ISO 42001",
  "Framework not found or could not be removed from the use case":
    "Rahmenwerk nicht gefunden oder konnte nicht aus dem Anwendungsfall entfernt werden",
  "General risk": "Allgemeines Risiko",
  "Governance status, risks, frameworks and activity for this use case.":
    "Governance-Status, Risiken, Rahmenwerke und Aktivitäten für diesen Anwendungsfall.",
  "This use case could not be loaded. It may have been deleted, you may not have access to it, or the connection failed.":
    "Dieser Anwendungsfall konnte nicht geladen werden. Möglicherweise wurde er gelöscht, Sie haben keinen Zugriff darauf oder die Verbindung ist fehlgeschlagen.",
  "Use case details": "Details zum Anwendungsfall",
  "Use case updated successfully": "Anwendungsfall erfolgreich aktualisiert",
  "Use case deleted successfully.": "Anwendungsfall erfolgreich gelöscht.",
  "View use case": "Anwendungsfall anzeigen",
  "No use cases match your search or filters.":
    "Keine Anwendungsfälle entsprechen Ihrer Suche oder Ihren Filtern.",
  "Defaults for new use cases": "Standardwerte für neue Anwendungsfälle",
  "New use cases start with this region and these frameworks. People can change them on each use case.":
    "Neue Anwendungsfälle beginnen mit dieser Region und diesen Frameworks. Sie lassen sich in jedem Anwendungsfall ändern.",
  "No default frameworks": "Keine Standard-Frameworks",
  "Save use case defaults": "Standardwerte speichern",
  "Use case defaults saved": "Standardwerte für Anwendungsfälle gespeichert",
  "Failed to save use case defaults":
    "Standardwerte für Anwendungsfälle konnten nicht gespeichert werden",
  "RACI": "RACI",
  "RACI matrix": "RACI-Matrix",
  "Add person": "Person hinzufügen",
  "Give someone in your organization a role on this use case.":
    "Geben Sie einer Person aus Ihrer Organisation eine Rolle für diesen Anwendungsfall.",
  "No one has a RACI role on this use case yet.":
    "Für diesen Anwendungsfall hat noch niemand eine RACI-Rolle.",
  "Person": "Person",
  "Select a person": "Person auswählen",
  "The RACI matrix could not be loaded.": "Die RACI-Matrix konnte nicht geladen werden.",
  "The role change could not be saved. Please try again.":
    "Die Rollenänderung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  "Who is responsible, accountable, consulted and informed":
    "Wer verantwortlich, rechenschaftspflichtig, konsultiert und informiert ist",
  "Responsible": "Verantwortlich",
  "Accountable": "Rechenschaftspflichtig",
  "Consulted": "Konsultiert",
  "Informed": "Informiert",
  "Responsible: does the work": "Verantwortlich: erledigt die Arbeit",
  "Accountable: answers for the outcome": "Rechenschaftspflichtig: steht für das Ergebnis ein",
  "Consulted: gives input before decisions": "Konsultiert: gibt vor Entscheidungen Rückmeldung",
  "Informed: kept up to date": "Informiert: wird auf dem Laufenden gehalten",
  "Owner of this use case": "Eigentümer dieses Anwendungsfalls",
  "Team member of this use case": "Teammitglied dieses Anwendungsfalls",
  "Approver in this use case's approval workflow":
    "Genehmiger im Genehmigungsablauf dieses Anwendungsfalls",
  "Assigned to an open task linked to this use case":
    "Einer offenen Aufgabe zugewiesen, die mit diesem Anwendungsfall verknüpft ist",
  "Added manually": "Manuell hinzugefügt",
  "No one is accountable for this use case yet. Give one person the A role.":
    "Für diesen Anwendungsfall ist noch niemand rechenschaftspflichtig. Geben Sie einer Person die Rolle A.",
  "More than one person is accountable for this use case. Keep one person in the A role where you can.":
    "Für diesen Anwendungsfall ist mehr als eine Person rechenschaftspflichtig. Belassen Sie die Rolle A möglichst bei einer Person.",
  "Everyone is already in this matrix": "Alle sind bereits in dieser Matrix",
  "Loading people...": "Personen werden geladen...",
  "People could not be loaded.": "Die Personen konnten nicht geladen werden.",
  "No people found.": "Keine Personen gefunden.",
  "Checking linked risks...": "Verknüpfte Risiken werden geprüft...",
  "Risks linked only to this use case may become visible to everyone in the organization.":
    "Risiken, die nur mit diesem Anwendungsfall verknüpft sind, können für alle in der Organisation sichtbar werden.",
  "Your role does not allow archiving risks.":
    "Ihre Rolle erlaubt das Archivieren von Risiken nicht.",
  "The use case could not be deleted. Nothing was changed. Try again.":
    "Der Anwendungsfall konnte nicht gelöscht werden. Es wurde nichts geändert. Versuchen Sie es erneut.",
  "Hide risk names": "Risikonamen ausblenden",
  "Show risk names": "Risikonamen anzeigen",
  "Archive this risk": "Dieses Risiko archivieren",
  "Archive these risks": "Diese Risiken archivieren",
  "Keep it visible to everyone": "Für alle sichtbar lassen",
  "Keep them visible to everyone": "Für alle sichtbar lassen",
  "To keep it private, cancel and link it to another use case first.":
    "Damit es nicht für alle sichtbar wird, brechen Sie ab und verknüpfen Sie es zuerst mit einem anderen Anwendungsfall.",
  "To keep them private, cancel and link them to another use case first.":
    "Damit sie nicht für alle sichtbar werden, brechen Sie ab und verknüpfen Sie sie zuerst mit einem anderen Anwendungsfall.",
  "{count} risk is linked only to this use case. After you delete it, everyone in the organization can see it.":
    "{count} Risiko ist nur mit diesem Anwendungsfall verknüpft. Nach dem Löschen können alle in der Organisation es sehen.",
  "{count} risks are linked only to this use case. After you delete it, everyone in the organization can see them.":
    "{count} Risiken sind nur mit diesem Anwendungsfall verknüpft. Nach dem Löschen können alle in der Organisation sie sehen.",
  "Delete this calculation": "Diese Berechnung löschen",
  "Delete this calculation?": "Diese Berechnung löschen?",
  "Reports use public results only. Your private result stays out of them unless you select Public and calculate again, which shares it with everyone in your organization.":
    "Berichte verwenden nur öffentliche Ergebnisse. Ihr privates Ergebnis erscheint dort nur, wenn Sie „Öffentlich“ wählen und erneut berechnen. Damit teilen Sie es mit allen in Ihrer Organisation.",
  "Only you can see this calculation": "Nur Sie sehen diese Berechnung",
  "Could not delete the calculation": "Die Berechnung konnte nicht gelöscht werden",
  "Public results and your private ones": "Öffentliche Ergebnisse und Ihre privaten",
  "Results everyone in your organization can see":
    "Ergebnisse, die alle in Ihrer Organisation sehen",
  "Results only you can see": "Ergebnisse, die nur Sie sehen",
  "Public results and your private ones. Calculating now keeps each result's visibility, and a new result is public.":
    "Öffentliche Ergebnisse und Ihre privaten. Eine Berechnung jetzt behält die Sichtbarkeit jedes Ergebnisses bei, ein neues Ergebnis ist öffentlich.",
  "Results everyone in your organization can see. Calculating now shares the result.":
    "Ergebnisse, die alle in Ihrer Organisation sehen. Eine Berechnung jetzt teilt das Ergebnis.",
  "Results only you can see. Calculating now keeps the result to yourself.":
    "Ergebnisse, die nur Sie sehen. Eine Berechnung jetzt behält das Ergebnis für Sie.",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system): {done}/{total} requirements done, {answered}/{questions} questions answered":
    "Organisationsweite Pflichten (verbotene Praktiken, KI-Kompetenz, Qualitätsmanagementsystem): {done}/{total} Anforderungen erledigt, {answered}/{questions} Fragen beantwortet",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system) are tracked once for the organization on the Frameworks page by your Admins.":
    "Organisationsweite Pflichten (verbotene Praktiken, KI-Kompetenz, Qualitätsmanagementsystem) werden von Ihren Admins einmal für die gesamte Organisation auf der Seite „Rahmenwerke“ verfolgt.",
  "Checking this use case's analyzed files for evidence that matches this framework's requirements.":
    "Die analysierten Dateien dieses Anwendungsfalls werden auf Nachweise geprüft, die zu den Anforderungen dieses Frameworks passen.",
  "Add an LLM key in Settings to get evidence suggestions.":
    "Fügen Sie in den Einstellungen einen LLM-Schlüssel hinzu, um Vorschläge für Nachweise zu erhalten.",
  "1 file isn't analyzed yet, so it wasn't checked.":
    "1 Datei ist noch nicht analysiert und wurde daher nicht geprüft.",
  "{n} files aren't analyzed yet, so they weren't checked.":
    "{n} Dateien sind noch nicht analysiert und wurden daher nicht geprüft.",
  "1 analyzed file still needs to be checked against this framework.":
    "1 analysierte Datei muss noch mit diesem Framework abgeglichen werden.",
  "{n} analyzed files still need to be checked against this framework.":
    "{n} analysierte Dateien müssen noch mit diesem Framework abgeglichen werden.",
  "Analyze and match": "Analysieren und abgleichen",
  "Could not start the analysis. Try again.":
    "Die Analyse konnte nicht gestartet werden. Versuchen Sie es erneut.",
  "Suggested evidence: {file} (AI match, {score}%)":
    "Vorgeschlagener Nachweis: {file} (KI-Treffer, {score} %)",
  "Could not save this decision. Try again.":
    "Diese Entscheidung konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Could not check the files. Try again.":
    "Die Dateien konnten nicht geprüft werden. Versuchen Sie es erneut.",
  "Adding a framework checks this use case's analyzed files for matching evidence. This uses your organization's LLM key, up to {n} model calls.":
    "Beim Hinzufügen eines Frameworks werden die analysierten Dateien dieses Anwendungsfalls auf passende Nachweise geprüft. Dabei wird der LLM-Schlüssel Ihrer Organisation verwendet, für bis zu {n} Modellaufrufe.",
  "You can turn this off in Settings.": "Sie können dies in den Einstellungen deaktivieren.",

  // Risks of linked models and vendors (use case risks tab)
  "Risks from linked models and vendors": "Risiken aus verknüpften Modellen und Anbietern",
  "Shown because these models and vendors are linked to this use case. Edit them on the Model inventory and Vendors pages.":
    "Angezeigt, weil diese Modelle und Anbieter mit diesem Anwendungsfall verknüpft sind. Bearbeiten Sie sie auf den Seiten Modellinventar und Anbieter.",
  "The risks of linked models and vendors couldn't be loaded.":
    "Die Risiken der verknüpften Modelle und Anbieter konnten nicht geladen werden.",
  "No risks on the models and vendors linked to this use case.":
    "Die mit diesem Anwendungsfall verknüpften Modelle und Anbieter haben keine Risiken.",
  "Origin": "Herkunft",
  "From model:": "Aus Modell:",
  "From vendor:": "Von Anbieter:",
  "Linked to:": "Verknüpft mit:",
};

export const fr: Record<string, string> = {
  "Rare": "Rare",
  "Unlikely": "Peu probable",
  "Possible": "Possible",
  "Likely": "Probable",
  "Almost certain": "Presque certain",
  "Set by likelihood and severity": "Déterminé par la probabilité et la gravité",
  "Pick a likelihood and a severity to set the level":
    "Choisissez une probabilité et une gravité pour définir le niveau",
  "close calls": "cas limites",
  "missed of completed": "manquées sur terminées",
  "decisions": "décisions",
  "Second review open": "Seconde revue ouverte",
  "Second review missed": "Seconde revue : élément manqué",
  "Prohibited, pending": "Interdit, en attente",
  "Pending too long": "En attente depuis trop longtemps",
  "No active reviewer": "Aucun relecteur actif",
  "Former user": "Ancien utilisateur",
  "That submission could not be found": "Cette soumission est introuvable",
  "All forms": "Tous les formulaires",
  "Band changed": "Niveau modifié",
  "Band kept": "Niveau conservé",
  "Check": "À vérifier",
  "Close call": "Cas limite",
  "Counts the band in force at decision": "Compte le niveau en vigueur au moment de la décision",
  "Decisions": "Décisions",
  "Failed to load the oversight figures.": "Impossible de charger les chiffres de supervision.",
  "Last 12 weeks": "12 dernières semaines",
  "Last 4 weeks": "4 dernières semaines",
  "Last 8 weeks": "8 dernières semaines",
  "Median time": "Délai médian",
  "Median time to decision": "Délai médian de décision",
  "Never changed a band in": "N'a jamais modifié un niveau sur",
  "No decisions in this period.": "Aucune décision sur cette période.",
  "No submissions in this period.": "Aucune soumission sur cette période.",
  "Redlines caught": "Lignes rouges détectées",
  "Second reviews": "Secondes revues",
  "Suggested risks accepted": "Risques suggérés acceptés",
  "Failed to save the second review. Please try again.":
    "Échec de l'enregistrement de la seconde revue. Veuillez réessayer.",
  "Prohibited practice": "Pratique interdite",
  "No usable score": "Aucun score exploitable",
  "below": "inférieur à",
  "Band raised by a reviewer": "Niveau relevé par un réviseur",
  "Only": "Seuls",
  "can decide this submission.": "peuvent décider de cette soumission.",
  "Second review": "Seconde revue",
  "Required when something was missed": "Obligatoire si un point a été manqué",
  "Agree": "D'accord",
  "Missed something": "Point manqué",
  "Agreed with the approval": "D'accord avec l'approbation",
  "Something was missed": "Un point a été manqué",
  "Note:": "Note :",
  "Resolution:": "Résolution :",
  "Resolution note": "Note de résolution",
  "What was done about it?": "Qu'a-t-on fait à ce sujet ?",
  "Mark resolved": "Marquer comme résolu",
  "Assigned to me": "Assignées à moi",
  "Scores of": "Les scores de",
  "Close-call margin": "Marge des cas limites",
  "Second review share %": "Part des secondes révisions en %",
  "Points either side of the threshold": "Points de part et d'autre du seuil",
  "No risk score was recorded for this submission.":
    "Aucun score de risque n'a été enregistré pour cette soumission.",
  "set to": "fixé à",
  "band set to": "niveau fixé à",
  "Scoring…": "Évaluation en cours…",
  "No score yet": "Pas encore de score",
  "at least": "au moins",
  "(rules only)": "(règles uniquement)",
  "AI scores ranged": "Les scores de l'IA allaient de",
  "The AI median set this score.": "La médiane de l'IA a fixé ce score.",
  "The rule minimum set this score. The AI scored it lower.":
    "Le minimum des règles a fixé ce score. L'IA l'a évalué plus bas.",
  "Band set to": "Niveau fixé à",
  "AI scoring isn't set up for this form.":
    "L'évaluation par IA n'est pas configurée pour ce formulaire.",
  "AI scoring failed. The score shown comes from the rules only.":
    "L'évaluation par IA a échoué. Le score affiché provient uniquement des règles.",
  "Minimum based on your level change": "Minimum basé sur votre changement de niveau",
  "Rules updated since this was scored": "Règles mises à jour depuis l'évaluation",
  "How this score is built": "Comment ce score est calculé",
  "EU AI Act level": "Niveau selon l'AI Act de l'UE",
  "EU AI Act questions apply to use cases, not models.":
    "Les questions sur l'AI Act de l'UE s'appliquent aux cas d'usage, pas aux modèles.",
  "Not rule-checked: this form doesn't ask the EU AI Act questions.":
    "Non vérifié par les règles : ce formulaire ne pose pas les questions sur l'AI Act de l'UE.",
  "Rule minimum": "Minimum des règles",
  "AI scores": "Scores de l'IA",
  "Median": "Médiane",
  "Range": "Plage",
  "No AI scores": "Aucun score de l'IA",
  "The keyword score set this score.": "Le score par mots-clés a fixé ce score.",
  "The rule minimum set this score. The keyword score was lower.":
    "Le minimum des règles a fixé ce score. Le score par mots-clés était plus bas.",
  "Basic keyword score": "Score de base par mots-clés",
  "No LLM key was available when this was scored, so the score comes from matching keywords in the answers. With an LLM key on the form, new submissions get a much more accurate score and suggested risks.":
    "Aucune clé LLM n'était disponible lors de l'évaluation : le score provient des mots-clés trouvés dans les réponses. Avec une clé LLM sur le formulaire, les nouvelles soumissions obtiennent un score bien plus précis et des suggestions de risques.",
  "Keyword score": "Score par mots-clés",
  "{weight}% weight": "Poids de {weight} %",
  "Weighted average of six risk dimensions, from keywords in the answers. No LLM key was available when this was scored.":
    "Moyenne pondérée de six dimensions de risque, à partir des mots-clés des réponses. Aucune clé LLM n'était disponible lors de l'évaluation.",
  "The final score is the higher of the rule minimum and the keyword score.":
    "Le score final est le plus élevé entre le minimum des règles et le score par mots-clés.",
  "Reasons": "Raisons",
  "Band override": "Niveau modifié",
  "Suggesting risks…": "Suggestion des risques…",
  "AI scoring isn't set up for this form, so no risks are suggested.":
    "L'évaluation par IA n'est pas configurée pour ce formulaire, aucun risque n'est donc suggéré.",
  "Risk suggestions failed. Use Retry in the score section to try again.":
    "Les suggestions de risques ont échoué. Utilisez « Réessayer » dans la section du score.",
  "No risks were suggested for this submission.":
    "Aucun risque n'a été suggéré pour cette soumission.",
  "Likelihood:": "Probabilité :",
  "Severity:": "Gravité :",
  "lower-rated suggestions not shown": "suggestions moins bien notées non affichées",
  "Couldn't retry the assessment. Please try again.":
    "Impossible de relancer l'évaluation. Veuillez réessayer.",
  "Accepted risks are added to the register when you approve.":
    "Les risques acceptés sont ajoutés au registre lorsque vous approuvez.",
  "Model risk category": "Catégorie de risque du modèle",
  "Model risk level": "Niveau de risque du modèle",
  "(default: 90 days after approval)": "(par défaut : 90 jours après l'approbation)",
  "Can't be lower than the rule minimum allows":
    "Ne peut pas être inférieur à ce que permet le minimum des règles",
  "Risk score:": "Score de risque :",
  "EU AI Act questions are off. Submissions won't get a rule-based EU AI Act classification, so their risk score has no rule-based minimum and is marked \"not rule-checked\". Use cases approved from this form won't get an EU AI Act classification either.":
    "Les questions sur l'AI Act de l'UE sont désactivées. Les soumissions n'obtiendront pas de classification fondée sur les règles de l'AI Act de l'UE : leur score de risque n'a donc pas de minimum fondé sur les règles et est marqué « non vérifié par les règles ». Les cas d'usage approuvés depuis ce formulaire n'obtiendront pas non plus de classification selon l'AI Act de l'UE.",
  "Used to score submissions and suggest risks. You can also generate suggested questions and field guidance text with AI.":
    "Sert à évaluer les soumissions et à suggérer des risques. Vous pouvez aussi générer avec l'IA des questions suggérées et des textes d'aide pour les champs.",
  "Used to score submissions and suggest risks. Without a key, submissions get a basic keyword score and no suggested risks. Add a key in Settings > LLM keys.":
    "Sert à évaluer les soumissions et à suggérer des risques. Sans clé, les soumissions obtiennent un score de base par mots-clés et aucune suggestion de risques. Ajoutez une clé dans Paramètres > Clés LLM.",
  "High-risk roles *": "Rôles à haut risque *",
  "Not a high-risk role:": "Pas un rôle à haut risque :",
  "Roles:": "Rôles :",
  "Roles": "Rôles",
  "Upload new": "Téléverser nouveau",
  "Manage all organization risks in risk management":
    "Gérer tous les risques de l'organisation dans la gestion des risques",
  "View and add risks for this use case": "Consulter et ajouter des risques pour ce cas d'usage",
  "A natural person inside the company (or its authorised representative),":
    "Une personne physique au sein de l'entreprise (ou son représentant autorisé),",
  "Explain why this submission is being rejected (min. 10 characters)":
    "Expliquez pourquoi cette soumission est rejetée (min. 10 caractères)",
  "Explain why you are overriding the assessed risk tier (min. 10 characters)":
    "Expliquez pourquoi vous remplacez le niveau de risque évalué (min. 10 caractères)",
  "Note (optional)": "Note (optionnelle)",
  "Publish anyway": "Publier quand même",
  "System / project name": "Nom du système ou du projet",
  "Team & Compliance": "Équipe et conformité",
  "Add a description...": "Ajouter une description...",
  "Add question": "Ajouter une question",
  "Add risk": "Ajouter un risque",
  "Archive form": "Archiver le formulaire",
  "Captcha answer": "Réponse au captcha",
  "Close editor": "Fermer l'éditeur",
  "Confirm owner change": "Confirmer le changement de responsable",
  "External owner": "Responsable externe",
  "(external)": "(externe)",
  "an external owner": "un responsable externe",
  "External owners receive email notices only. They have no login and no access to VerifyWise.":
    "Les responsables externes reçoivent uniquement des notifications par e-mail. Ils n'ont ni identifiant ni accès à VerifyWise.",
  "You are setting ownership": "Vous définissez la responsabilité",
  "from": "de",
  "Name is required": "Le nom est requis",
  "Email is required": "L'e-mail est requis",
  "Enter a valid email address": "Saisissez une adresse e-mail valide",
  "Name must be at most 255 characters": "Le nom ne doit pas dépasser 255 caractères",
  "Email must be at most 254 characters": "L'e-mail ne doit pas dépasser 254 caractères",
  "Create and manage intake forms for external submissions":
    "Créer et gérer des formulaires d'entrée pour les soumissions externes",
  "Create new form": "Créer un nouveau formulaire",
  "Delete form": "Supprimer le formulaire",
  "Delete question": "Supprimer la question",
  "Delete risk item": "Supprimer l'élément de risque",
  "Delete use case": "Supprimer le cas d'usage",
  "Edit and resubmit": "Modifier et soumettre à nouveau",
  "Edit declaration details": "Modifier les détails de la déclaration",
  "Edit declaration of conformity": "Modifier la déclaration de conformité",
  "Edit EU registration": "Modifier l'enregistrement UE",
  "Edit EU registration details": "Modifier les détails d'enregistrement UE",
  "Edit question": "Modifier la question",
  "Get new question": "Obtenir une nouvelle question",
  "Import from project risks": "Importer depuis les risques du projet",
  "Link evidence files to CE Marking": "Relier les fichiers de preuve au marquage CE",
  "Link incidents to CE Marking": "Relier les incidents au marquage CE",
  "Link policies to CE Marking": "Relier les politiques au marquage CE",
  "Move down": "Déplacer vers le bas",
  "Move up": "Déplacer vers le haut",
  "Regenerate": "Régénérer",
  "Reset filters": "Réinitialiser les filtres",
  "Save results": "Enregistrer les résultats",
  "Save snapshot": "Enregistrer l'instantané",
  "Start new assessment": "Démarrer une nouvelle évaluation",
  "Affected groups description": "Description des groupes affectés",
  "Annex III category": "Catégorie de l'annexe III",
  "Assessment owner": "Responsable de l'évaluation",
  "Assessment summary": "Résumé de l'évaluation",
  "Completed date": "Date d'achèvement",
  "Consultation notes": "Notes de consultation",
  "Data governance arrangements": "Dispositions de gouvernance des données",
  "Declaration document": "Document de déclaration",
  "Deployer type": "Type de déployeur",
  "Deployment decision": "Décision de déploiement",
  "DPO review status": "Statut de relecture du DPO",
  "EU AI Act reference:": "Référence du règlement IA de l'UE :",
  "EU AI Act risk classification": "Classification des risques du règlement IA de l'UE",
  "EU record URL": "URL de l'enregistrement UE",
  "EU registration ID": "ID d'enregistrement UE",
  "Existing controls": "Contrôles existants",
  "Fields": "Champs",
  "First use date": "Date de première utilisation",
  "Flagged only": "Signalés uniquement",
  "Font": "Police",
  "Form": "Formulaire",
  "Form name": "Nom du formulaire",
  "FRIA rationale": "Justification FRIA",
  "Further action": "Action suivante",
  "Help text": "Texte d'aide",
  "High-risk basis": "Fondement de risque élevé",
  "Human oversight measures": "Mesures de supervision humaine",
  "Impact pathway": "Cheminement de l'impact",
  "Is this a high-risk AI system?": "Ce système d'IA est-il à haut risque ?",
  "Justification": "Justification",
  "Last updated by": "Dernière mise à jour par",
  "Legal review status": "Statut de revue juridique",
  "Linked risk": "Risque lié",
  "Mitigation measures": "Mesures d'atténuation",
  "Monitoring schedule": "Calendrier de surveillance",
  "Operational context": "Contexte opérationnel",
  "Organisation name": "Nom de l'organisation",
  "Owner approval status": "Statut d'approbation du responsable",
  "Project Details": "Détails du projet",
  "Provider information used": "Informations fournisseur utilisées",
  "Reason for rejection": "Motif de rejet",
  "Explain what the submitter should change before resubmitting (min. 10 characters)":
    "Expliquez ce que le demandeur doit modifier avant de soumettre à nouveau (min. 10 caractères)",
  "Rejection reason:": "Motif de rejet :",
  "Suggested fix": "Correction suggérée",
  "Suggested fix:": "Correction suggérée :",
  "Draft with AI": "Rédiger avec l'IA",
  "Draft from risk results": "Rédiger à partir des résultats de risque",
  "Drafting suggestion...": "Rédaction de la suggestion...",
  "Sends the answers, the risk results, and policy titles and summaries to the form's AI model.":
    "Envoie les réponses, les résultats de risque ainsi que les titres et résumés des politiques au modèle d'IA du formulaire.",
  "Pre-filled by AI from the answers, the risk results and your policies. You can edit both fields before rejecting.":
    "Prérempli par l'IA à partir des réponses, des résultats de risque et de vos politiques. Vous pouvez modifier les deux champs avant de rejeter.",
  "Pre-filled from the risk results. You can edit both fields before rejecting.":
    "Prérempli à partir des résultats de risque. Vous pouvez modifier les deux champs avant de rejeter.",
  "The AI draft failed. Empty fields were filled from the risk results.":
    "La rédaction par l'IA a échoué. Les champs vides ont été remplis à partir des résultats de risque.",
  "Could not draft the rejection. Try again or write both fields.":
    "Impossible de rédiger le rejet. Réessayez ou remplissez les deux champs.",
  "Please provide a suggested fix.": "Veuillez indiquer une correction suggérée.",
  "Suggested fix must be at least 10 characters.":
    "La correction suggérée doit comporter au moins 10 caractères.",
  "Please provide a reason for rejection.": "Veuillez indiquer un motif de rejet.",
  "Rejection reason must be at least 10 characters.":
    "Le motif de rejet doit comporter au moins 10 caractères.",
  "Redress and contestability process": "Processus de recours et de contestation",
  "Registration date": "Date d'enregistrement",
  "Required field": "Champ requis",
  "Required fields not mapped": "Champs requis non mappés",
  "Review cycle": "Cycle de relecture",
  "Review submission": "Examiner la soumission",
  "Rights flagged": "Droits signalés",
  "Risk scenarios": "Scénarios de risque",
  "Risk tier": "Niveau de risque",
  "Search forms...": "Rechercher des formulaires...",
  "Search submissions...": "Rechercher des soumissions...",
  "Signed on": "Signé le",
  "Stakeholders consulted": "Parties prenantes consultées",
  "Submissions will appear here when external users fill in your published forms.":
    "Les soumissions apparaîtront ici lorsque des utilisateurs externes rempliront vos formulaires publiés.",
  "Submitted": "Soumis",
  "Submitter": "Soumetteur",
  "Transparency measures": "Mesures de transparence",
  "Untitled form": "Formulaire sans titre",
  "Use Case Overview": "Vue d'ensemble du cas d'usage",
  "Use case risks": "Risques du cas d'usage",
  "Vulnerability context": "Contexte de la vulnérabilité",
  "What type of entity will this form create?": "Quel type d'entité ce formulaire créera-t-il ?",
  "Who is a Signatory?": "Qui est signataire ?",
  "Whose name and role appear on the declaration document":
    "Dont le nom et le rôle figurent sur le document de déclaration",
  "No AI models linked to this project yet": "Aucun modèle IA n'est encore relié à ce projet",
  "No project selected": "Aucun projet sélectionné",
  "Assess the potential impact of the AI system on each fundamental right from the EU Charter.":
    "Évaluez l'impact potentiel du système IA sur chaque droit fondamental de la Charte de l'UE.",
  "Configure the monitoring question details":
    "Configurer les détails de la question de surveillance",
  "Describe any conditions that must be met before deployment, or explain the rationale behind the deployment decision...":
    "Décrivez les conditions à remplir avant le déploiement, ou expliquez la justification de la décision de déploiement...",
  "Describe the measures in place to ensure human oversight, transparency, and the ability to contest AI-driven decisions.":
    "Décrivez les mesures mises en place pour garantir la supervision humaine, la transparence et la possibilité de contester les décisions prises par l'IA.",
  "Determine if this AI system requires a FRIA under EU AI Act Article 27.":
    "Déterminez si ce système IA requiert une FRIA au titre de l'article 27 du règlement IA de l'UE.",
  "Enter document link or reference": "Saisir le lien ou la référence du document",
  "Enter EU database record URL": "Saisir l'URL de l'enregistrement dans la base UE",
  "Enter name or role": "Saisir le nom ou le rôle",
  "Enter registration ID": "Saisir l'ID d'enregistrement",
  "Enter signatory name": "Saisir le nom du signataire",
  "Explain why this field matters for governance...":
    "Expliquez pourquoi ce champ est important pour la gouvernance...",
  "Identify specific risks of harm that the AI system may pose to fundamental rights.":
    "Identifiez les risques spécifiques de préjudice que le système IA peut faire peser sur les droits fondamentaux.",
  "Identify the categories of natural persons and groups likely to be affected by the AI system.":
    "Identifiez les catégories de personnes physiques et de groupes susceptibles d'être affectés par le système IA.",
  "Identify the deployer organisation and the AI system under assessment.":
    "Identifiez l'organisation déployeuse et le système IA évalué.",
  "Map to entity field": "Mapper à un champ d'entité",
  "Officially authorised to sign regulatory declarations,":
    "Officiellement autorisé à signer les déclarations réglementaires,",
  "Previously saved snapshots of this assessment.":
    "Instantanés précédemment enregistrés de cette évaluation.",
  "Publish with unmapped fields?": "Publier avec des champs non mappés ?",
  "Record the consultation process and approvals required before deploying the AI system.":
    "Consignez le processus de consultation et les approbations requises avant de déployer le système IA.",
  "Review the overall assessment and record the deployment decision.":
    "Examinez l'évaluation globale et enregistrez la décision de déploiement.",
  "Select evidence files to link with this CE Marking process. These files will serve as supporting documentation.":
    "Sélectionnez les fichiers de preuve à relier à ce processus de marquage CE. Ces fichiers serviront de documentation justificative.",
  "Select incidents to link with this CE Marking process. These incidents will be included in your compliance documentation.":
    "Sélectionnez les incidents à relier à ce processus de marquage CE. Ces incidents seront inclus dans votre documentation de conformité.",
  "Select policies to link with this CE Marking process. These policies will be included in your compliance documentation.":
    "Sélectionnez les politiques à relier à ce processus de marquage CE. Ces politiques seront incluses dans votre documentation de conformité.",
  "Select project risks to import into the FRIA risk register.":
    "Sélectionnez les risques du projet à importer dans le registre FRIA.",
  "Select recipients": "Sélectionner les destinataires",
  "Update the declaration status, signatory details, and documentation.":
    "Mettre à jour le statut de la déclaration, les détails du signataire et la documentation.",
  "Update the EU registration status, ID, and database record details.":
    "Mettre à jour le statut d'enregistrement UE, l'ID et les détails de l'enregistrement dans la base.",
  "Update the status, ownership, and details for this conformity assessment step.":
    "Mettre à jour le statut, la responsabilité et les détails pour cette étape d'évaluation de conformité.",
  "Decision conditions / rationale": "Conditions de décision / justification",
  "Max length": "Longueur max.",
  "Max value": "Valeur max.",
  "Min length": "Longueur min.",
  "Min value": "Valeur min.",
  "Period / frequency details": "Détails de période / fréquence",
  "Provide a detailed description of this conformity assessment step, including objectives, deliverables, and success criteria.":
    "Fournissez une description détaillée de cette étape d'évaluation de conformité, incluant objectifs, livrables et critères de réussite.",
  "Wide": "Large",
  "e.g. Completed sections 1-4": "ex. Sections 1 à 4 terminées",
  "of assessment complete": "de l'évaluation terminée",
  "Condition": "Condition",
  "Standard": "Standard",
  "Prefix": "Préfixe",
  "A concise name for your AI use case": "Un nom concis pour votre cas d'usage IA",
  "AI-suggested questions": "Questions suggérées par l'IA",
  "ANNEX III CATEGORY": "CATÉGORIE ANNEXE III",
  "Add Framework": "Ajouter un référentiel",
  "Add all monitored regulations and standards of the use case.":
    "Ajoutez toutes les réglementations et normes surveillées du cas d'usage.",
  "Add all team members of the use case.": "Ajoutez tous les membres de l'équipe du cas d'usage.",
  "Add at least 2 options for the user to choose from": "Ajoutez au moins 2 options à choisir",
  "Alignment": "Alignement",
  "All suggested questions have been added. Click regenerate for more.":
    "Toutes les questions suggérées ont été ajoutées. Cliquez sur Régénérer pour en obtenir plus.",
  "Allow flag for concern": "Permettre le signalement d'une préoccupation",
  "Annex I": "Annexe I",
  "Annex III": "Annexe III",
  "Are you sure you want to delete the use case?":
    "Voulez-vous vraiment supprimer le cas d'usage ?",
  "Article 27(1)": "Article 27(1)",
  "Article 27(1)(a)": "Article 27(1)(a)",
  "Article 27(1)(g)": "Article 27(1)(g)",
  "Article 27(3)": "Article 27(3)",
  "Article 27(4)": "Article 27(4)",
  "Article 27(5)": "Article 27(5)",
  "Article 6": "Article 6",
  "Basic settings": "Paramètres de base",
  "Calculate your AI risk classification": "Calculer votre classification de risque IA",
  "Classification and scope": "Classification et portée",
  "Conformity assessment steps": "Étapes de l'évaluation de conformité",
  "Contact information (always shown)": "Informations de contact (toujours affichées)",
  "Create form": "Créer un formulaire",
  "Customize": "Personnaliser",
  "DECLARATION DOCUMENT LINK": "LIEN DU DOCUMENT DE DÉCLARATION",
  "Days before escalating": "Jours avant escalade",
  "Days before sending reminder": "Jours avant l'envoi d'un rappel",
  "Declaration of conformity": "Déclaration de conformité",
  "Design": "Conception",
  "Development stage of this use case": "Stade de développement de ce cas d'usage",
  "EU AI Act completion": "Achèvement du Règlement IA de l'UE",
  "EU AI Act reference": "Référence Règlement IA de l'UE",
  "EU Charter of Fundamental Rights": "Charte des droits fondamentaux de l'UE",
  "EU RECORD URL": "URL DE L'ENREGISTREMENT UE",
  "EU REGISTRATION ID": "ID D'ENREGISTREMENT UE",
  "EU registration": "Enregistrement UE",
  "EVIDENCE LINKED TO EU AI ACT REQUIREMENTS":
    "PREUVES LIÉES AUX EXIGENCES DU RÈGLEMENT IA DE L'UE",
  "Entity mapping": "Mappage d'entité",
  "Escalate after": "Escalader après",
  "Escalation contact": "Contact d'escalade",
  "Field settings": "Paramètres du champ",
  "Show this field only if…": "Afficher ce champ uniquement si…",
  "Always shown": "Toujours affiché",
  "is one of": "est l'un de",
  "includes": "inclut",
  "does not include": "n'inclut pas",
  "includes any of": "inclut l'un de",
  "is checked": "est coché",
  "is not checked": "n'est pas coché",
  "Required when shown": "Requis lorsqu'il est affiché",
  "Type { to insert a field": "Tapez { pour insérer un champ",
  "Add condition": "Ajouter une condition",
  "Conditional": "Conditionnel",
  "Fix the highlighted fields before saving":
    "Corrigez les champs en surbrillance avant d'enregistrer",
  "Remove condition": "Supprimer la condition",
  "Risk dimension": "Dimension de risque",
  "Advanced": "Avancé",
  "Calculated": "Calculé",
  "Other answers": "Autres réponses",
  "This field is always shown: it fills a required field of the new entity":
    "Ce champ est toujours affiché : il remplit un champ obligatoire de la nouvelle entité",
  "Fix the highlighted fields before publishing":
    "Corrigez les champs en surbrillance avant de publier",
  "Draft saved. Fix the highlighted fields before publishing":
    "Brouillon enregistré. Corrigez les champs en surbrillance avant de publier",
  "Additional answers": "Réponses supplémentaires",
  "Calculation": "Calcul",
  "Decimals": "Décimales",
  "Formula": "Formule",
  "Result with every input set to 1:": "Résultat avec chaque entrée à 1 :",
  "Suffix": "Suffixe",
  "Field types": "Types de champ",
  "Flag concern": "Signaler une préoccupation",
  "Flagged rights": "Droits signalés",
  "Form settings": "Paramètres du formulaire",
  "Form unavailable": "Formulaire non disponible",
  "From:": "De :",
  "Generating questions...": "Génération des questions...",
  "Guidance text": "Texte d'orientation",
  "HIGH RISK AI SYSTEM": "SYSTÈME IA À HAUT RISQUE",
  "How often to run monitoring": "Fréquence d'exécution de la surveillance",
  "If you are not sure about the high risk role,&nbsp;":
    "Si vous n'êtes pas sûr du rôle à haut risque,&nbsp;",
  "Incidents for this use case": "Incidents pour ce cas d'usage",
  "Industry sector for this use case": "Secteur d'activité pour ce cas d'usage",
  "Intake form submission": "Soumission du formulaire d'admission",
  "LLM key": "Clé LLM",
  "Loading project risks...": "Chargement des risques de projet...",
  "Manage frameworks/regulations": "Gérer les référentiels/réglementations",
  "Manage linked evidence": "Gérer les preuves liées",
  "Manage linked policies": "Gérer les politiques liées",
  "Monitoring cycle not found": "Cycle de surveillance introuvable",
  "Monitoring questions": "Questions de surveillance",
  "Monitoring reports": "Rapports de surveillance",
  "No compatible entity fields for this field type":
    "Aucun champ d'entité compatible pour ce type de champ",
  "No declaration document linked": "Aucun document de déclaration lié",
  "No entity field mappings defined for this form.":
    "Aucun mappage de champs d'entité défini pour ce formulaire.",
  "No evidence files available. Upload files in the Files section first.":
    "Aucun fichier de preuve disponible. Téléversez d'abord des fichiers dans la section Fichiers.",
  "No frameworks installed": "Aucun référentiel installé",
  "No fundamental rights loaded. Save the FRIA to generate the rights matrix.":
    "Aucun droit fondamental chargé. Enregistrez la FRIA pour générer la matrice des droits.",
  "No incidents available. Create incidents in the Incident Management section first.":
    "Aucun incident disponible. Créez d'abord des incidents dans la section Gestion des incidents.",
  "No policies available. Create policies in the Policies section first.":
    "Aucune politique disponible. Créez d'abord des politiques dans la section Politiques.",
  "No questions configured. Add questions to start monitoring.":
    "Aucune question configurée. Ajoutez des questions pour commencer la surveillance.",
  "No risk items yet. Add a risk to get started.":
    "Pas encore d'éléments de risque. Ajoutez un risque pour commencer.",
  'No snapshots saved yet. Use "Save snapshot" to create one.':
    'Aucun instantané encore enregistré. Utilisez "Enregistrer l\'instantané" pour en créer un.',
  "Not sure about your risk level?&nbsp;": "Pas sûr de votre niveau de risque ?&nbsp;",
  "Notification time": "Heure de notification",
  'Optional article reference (e.g., "Article 9", "Article 72")':
    'Référence d\'article optionnelle (par ex. "Article 9", "Article 72")',
  'Optional guidance text shown when user answers "No"':
    "Texte d'orientation optionnel affiché lorsque l'utilisateur répond \"Non\"",
  "Overview of this use case": "Aperçu de ce cas d'usage",
  "POLICIES LINKED TO EU AI ACT": "POLITIQUES LIÉES AU RÈGLEMENT IA DE L'UE",
  "Please solve this simple math problem to verify you are human":
    "Veuillez résoudre ce problème mathématique simple pour vérifier que vous êtes humain",
  "Policies and evidence": "Politiques et preuves",
  "Powered by VerifyWise": "Propulsé par VerifyWise",
  "Project are loading...": "Le projet est en cours de chargement...",
  "Questions asked during each monitoring cycle": "Questions posées à chaque cycle de surveillance",
  "REGISTRATION DATE": "DATE D'ENREGISTREMENT",
  "ROLE IN PRODUCT": "RÔLE DANS LE PRODUIT",
  "Reject submission": "Rejeter la soumission",
  "Reject this submission instead": "Rejeter cette soumission à la place",
  "Reminder after": "Rappel après",
  "Required (blocks publishing):": "Obligatoire (bloque la publication) :",
  "Required question": "Question obligatoire",
  "Intake risk score pending...": "Score de risque du formulaire d'entrée en attente...",
  "SIGNED ON": "SIGNÉ LE",
  "Saved key": "Clé enregistrée",
  "Saved by": "Enregistré par",
  "Security check": "Vérification de sécurité",
  "Show AI-suggested questions while building the form":
    "Afficher les questions suggérées par l'IA lors de la création du formulaire",
  "Signatory": "Signataire",
  "Start building your form": "Commencez à construire votre formulaire",
  "Submission approved": "Soumission approuvée",
  "Submission received": "Soumission reçue",
  "Submission rejected": "Soumission rejetée",
  "Submission responses will be emailed to selected recipients":
    "Les réponses de soumission seront envoyées par e-mail aux destinataires sélectionnés",
  "Suggested questions": "Questions suggérées",
  'Suggestion when "No" is selected': 'Suggestion lorsque "Non" est sélectionné',
  "Summary of this use case against your EU AI Act mappings.":
    "Résumé de ce cas d'usage par rapport à vos mappages du Règlement IA de l'UE.",
  "TOTAL INCIDENTS": "TOTAL DES INCIDENTS",
  "Time of day to send notifications": "Heure du jour pour envoyer des notifications",
  "To:": "À :",
  "Type mismatch (blocks publishing):": "Incompatibilité de type (bloque la publication) :",
  "Unable to load activity history": "Impossible de charger l'historique d'activité",
  "Unsaved": "Non enregistré",
  "Use-case general view": "Vue générale du cas d'usage",
  "User can flag this question for immediate attention":
    "L'utilisateur peut signaler cette question pour une attention immédiate",
  "User must answer this question to submit":
    "L'utilisateur doit répondre à cette question pour soumettre",
  "View and download past monitoring cycle reports":
    "Voir et télécharger les rapports des cycles de surveillance passés",
  "View detailed EU AI Act checklist":
    "Voir la liste de contrôle détaillée du Règlement IA de l'UE",
  "View incidents for this use case": "Voir les incidents pour ce cas d'usage",
  "Vulnerable group flags": "Marqueurs de groupes vulnérables",
  "What you aim to achieve": "Ce que vous visez à atteindre",
  "When to begin monitoring": "Quand commencer la surveillance",
  "Who to notify on escalation": "Qui notifier en cas d'escalade",
  "Your contact information": "Vos informations de contact",
  "AI risk suggestions": "Suggestions de risques IA",
  "Access completed controls, linked policies, and uploaded evidence files. Maintain comprehensive documentation for audit readiness.":
    "Accédez aux contrôles terminés, aux politiques liées et aux fichiers de preuve téléversés. Maintenez une documentation complète pour la préparation à l'audit.",
  "Add at least one field before publishing": "Ajoutez au moins un champ avant de publier",
  "All submissions": "Toutes les soumissions",
  "An error occured while deleting the project.":
    "Une erreur s'est produite lors de la suppression du projet.",
  "An error occurred while adding the framework.":
    "Une erreur s'est produite lors de l'ajout du référentiel.",
  "An error occurred while removing the framework.":
    "Une erreur s'est produite lors de la suppression du référentiel.",
  "Annex I product": "Produit de l'annexe I",
  "Annex III use case": "Cas d'usage de l'annexe III",
  "Annually": "Annuellement",
  "Arial": "Arial",
  "Body governed by public law": "Organisme de droit public",
  "Checkbox": "Case à cocher",
  "Collect information about an AI model": "Collecter des informations sur un modèle IA",
  "Collect information about an AI use case or project":
    "Collecter des informations sur un cas d'usage ou projet IA",
  "Component in a larger AI product or workflow": "Composant dans un produit ou flux IA plus vaste",
  "Confirm Classification Change": "Confirmer le changement de classification",
  "Controls and evidence": "Contrôles et preuves",
  "Do not proceed": "Ne pas continuer",
  "Dropdown": "Liste déroulante",
  "Elderly": "Personnes âgées",
  "Ethnic minorities": "Minorités ethniques",
  "Every 6 months": "Tous les 6 mois",
  "FINAL RISK LEVEL": "NIVEAU DE RISQUE FINAL",
  "Failed to archive form": "Échec de l'archivage du formulaire",
  "Failed to copy link": "Échec de la copie du lien",
  "Failed to delete project. Please try again.":
    "Échec de la suppression du projet. Veuillez réessayer.",
  "Failed to generate risk suggestions. Please try again.":
    "Échec de la génération des suggestions de risques. Veuillez réessayer.",
  "Failed to load form": "Échec du chargement du formulaire",
  "Failed to load forms": "Échec du chargement des formulaires",
  "Failed to load submissions": "Échec du chargement des soumissions",
  "Failed to load version history": "Échec du chargement de l'historique des versions",
  "Failed to publish form": "Échec de la publication du formulaire",
  "Failed to save form": "Échec de l'enregistrement du formulaire",
  "Form archived": "Formulaire archivé",
  "Form archived successfully": "Formulaire archivé avec succès",
  "Form created successfully": "Formulaire créé avec succès",
  "Form deleted": "Formulaire supprimé",
  "Form link copied to clipboard": "Lien du formulaire copié dans le presse-papiers",
  "Form name is required": "Le nom du formulaire est requis",
  "Form published successfully": "Formulaire publié avec succès",
  "Form saved successfully": "Formulaire enregistré avec succès",
  "Form validation fails.": "La validation du formulaire échoue.",
  "Forms": "Formulaires",
  "Framework compliance": "Conformité du référentiel",
  "Framework not found or could not be removed from the project":
    "Référentiel introuvable ou n'a pas pu être supprimé du projet",
  "Full name": "Nom complet",
  "Geist": "Geist",
  "General purpose or foundation model integrated into a downstream system":
    "Modèle généraliste ou de base intégré dans un système en aval",
  "Georgia": "Georgia",
  "Inter": "Inter",
  "Low-income individuals": "Personnes à faible revenu",
  "Migrants": "Migrants",
  "Minors": "Mineurs",
  "Multi-select": "Sélection multiple",
  "Multiple choice": "Choix multiple",
  "Navigate project sections": "Naviguer dans les sections du projet",
  "Needs legal review": "Nécessite un examen juridique",
  "Not registered": "Non enregistré",
  "On material change": "En cas de changement matériel",
  "Only those who are added will be able to see the use case.":
    "Seules les personnes ajoutées pourront voir le cas d'usage.",
  "Persons with disabilities": "Personnes handicapées",
  "Private entity": "Entité privée",
  "Private entity serving public interest": "Entité privée servant l'intérêt public",
  "Proceed": "Continuer",
  "Proceed with conditions": "Continuer avec conditions",
  "Prohibited AI system": "Système IA interdit",
  "Project updated successfully": "Projet mis à jour avec succès",
  "Publish the form first to generate a preview link":
    "Publiez d'abord le formulaire pour générer un lien d'aperçu",
  "Publish the form first to generate a shareable link":
    "Publiez d'abord le formulaire pour générer un lien partageable",
  "Quarterly": "Trimestriel",
  "REVIEW DATE": "DATE D'EXAMEN",
  "Ready for signature": "Prêt pour la signature",
  "Registered": "Enregistré",
  "Risk classification": "Classification de risque",
  "Risk items": "Éléments de risque",
  "Risk overview": "Aperçu des risques",
  "Roboto": "Roboto",
  "Safety component of a product": "Composant de sécurité d'un produit",
  "Short text": "Texte court",
  "Signed": "Signé",
  "Standalone AI system": "Système IA autonome",
  "Switch between project overview, use case risks, and settings. Each tab provides detailed information and management capabilities for your AI use case.":
    "Basculez entre l'aperçu du projet, les risques du cas d'usage et les paramètres. Chaque onglet fournit des informations détaillées et des capacités de gestion pour votre cas d'usage IA.",
  "Text response": "Réponse textuelle",
  "Track your progress implementing compliance frameworks like ISO 42001. Monitor clause completion and identify gaps in your governance process.":
    "Suivez votre progression dans la mise en œuvre de référentiels de conformité comme ISO 42001. Surveillez l'achèvement des clauses et identifiez les lacunes dans votre processus de gouvernance.",
  "Unclear": "Peu clair",
  "VENDOR NAME": "NOM DU FOURNISSEUR",
  "Verdana": "Verdana",
  "View risk distribution across severity levels. Identify high-priority risks requiring immediate attention and mitigation.":
    "Visualisez la répartition des risques par niveaux de gravité. Identifiez les risques prioritaires nécessitant attention immédiate et atténuation.",
  "Workers": "Travailleurs",
  "How is the AI use case deployed?": "Comment le cas d'usage d'IA est-il déployé ?",
  "Select the category that best describes the use case.":
    "Sélectionnez la catégorie qui décrit le mieux le cas d'usage.",
  "Use case audience": "Public du cas d'usage",
  "Use case category": "Catégorie du cas d'usage",
  "Use case purpose": "Objectif du cas d'usage",
  "What business purpose does the use case serve?":
    "Quel objectif commercial sert le cas d'usage ?",
  "Who is the intended audience for the use case?": "Quel est le public cible du cas d'usage ?",
  "AI readiness": "Préparation à l'IA",
  "Risk added": "Risque ajouté",
  "No use case selected. Open a use case before asking for risk suggestions.":
    "Aucun cas d'usage sélectionné. Ouvrez un cas d'usage avant de demander des suggestions de risques.",
  "A justification of at least 10 characters is required when changing the EU AI Act classification.":
    "Une justification d'au moins 10 caractères est requise pour modifier la classification selon le règlement IA de l'UE.",
  "Answer these questions about the AI system first. They follow the EU AI Act.":
    "Répondez d'abord à ces questions sur le système d'IA. Elles suivent le règlement IA de l'UE.",
  "Answers": "Réponses",
  "A justification of at least 10 characters is required to approve a prohibited use case.":
    "Une justification d'au moins 10 caractères est requise pour approuver un cas d'usage interdit.",
  "Explain why you are approving a prohibited use case (min. 10 characters)":
    "Expliquez pourquoi vous approuvez un cas d'usage interdit (10 caractères min.)",
  "Justification for approving a prohibited use case":
    "Justification de l'approbation d'un cas d'usage interdit",
  "Approving creates a use case classified as prohibited.":
    "L'approbation crée un cas d'usage classé comme interdit.",
  "Classification for the new use case": "Classification du nouveau cas d'usage",
  "EU AI Act classification": "Classification selon le règlement IA de l'UE",
  "EU AI Act risk classification step":
    "Étape de classification des risques selon le règlement IA de l'UE",
  "Submitters answer these questions first. The result is shown only to reviewers.":
    "Les demandeurs répondent d'abord à ces questions. Seuls les réviseurs voient le résultat.",
  "Loading questions...": "Chargement des questions...",
  "The questions could not be loaded.": "Les questions n'ont pas pu être chargées.",
  "Questions": "Questions",
  "View questions": "Voir les questions",
  "EU AI Act questionnaire": "Questionnaire sur le règlement européen sur l'IA",
  "questions": "questions",
  "asked before the form": "posées avant le formulaire",
  "Scope and role": "Champ d'application et rôle",
  "Article 5 · Prohibited practices": "Article 5 · Pratiques interdites",
  "Annex I · Product safety": "Annexe I · Sécurité des produits",
  "Annex III · High-risk uses": "Annexe III · Utilisations à haut risque",
  "Article 50 · Transparency": "Article 50 · Transparence",
  "Other questions": "Autres questions",
  "Select all that apply": "Sélectionnez toutes les réponses applicables",
  "Cannot be combined with other answers": "Ne peut pas être combinée avec d'autres réponses",
  "Shown when": "Affichée si",
  "Shown depending on earlier answers": "Affichée selon les réponses précédentes",
  "Explain why you are changing the computed classification (min. 10 characters)":
    "Expliquez pourquoi vous modifiez la classification calculée (10 caractères min.)",
  "High-risk AI system": "Système d'IA à haut risque",
  "Intake risk score": "Score de risque du formulaire d'entrée",
  "Justification must be at least 10 characters":
    "La justification doit comporter au moins 10 caractères",
  "No specific EU AI Act obligations apply beyond AI literacy.":
    "Aucune obligation spécifique au titre du règlement IA de l'UE ne s'applique au-delà de la maîtrise de l'IA.",
  "Obligations": "Obligations",
  "Outside the EU AI Act": "Hors du champ du règlement IA de l'UE",
  "Justification is required when overriding the intake risk score.":
    "Une justification est requise pour remplacer le score de risque du formulaire d'entrée.",
  "Review the intake risk score, EU AI Act classification and entity data before approving or rejecting":
    "Vérifiez le score de risque du formulaire d'entrée, la classification selon le règlement IA de l'UE et les données de l'entité avant d'approuver ou de rejeter",
  "Review the intake risk score and entity data before approving or rejecting":
    "Vérifiez le score de risque du formulaire d'entrée et les données de l'entité avant d'approuver ou de rejeter",
  "Research and development systems not placed on the market or used are outside the EU AI Act.":
    "Les systèmes de recherche et de développement qui ne sont ni mis sur le marché ni utilisés ne relèvent pas du règlement IA de l'UE.",
  "Role:": "Rôle :",
  "Submitters answer the EU AI Act risk questionnaire before the form's questions. Reviewers see the result, and it becomes the use case's risk classification on approval.":
    "Les soumetteurs répondent au questionnaire de risque du règlement IA de l'UE avant les questions du formulaire. Les relecteurs voient le résultat, qui devient la classification des risques du cas d'usage lors de l'approbation.",
  "The system falls under a prohibited practice in Article 5.":
    "Le système relève d'une pratique interdite au titre de l'article 5.",
  "This system has transparency obligations under Article 50.":
    "Ce système est soumis aux obligations de transparence de l'article 50.",
  "This system is high risk and must meet the EU AI Act requirements for high-risk systems.":
    "Ce système est à haut risque et doit satisfaire aux exigences du règlement IA de l'UE applicables aux systèmes à haut risque.",
  "Turning this on unmaps the questions that set the AI risk classification and the high-risk role. They stay on the form; delete them so submitters are not asked twice.":
    "L'activation supprime l'association des questions qui définissent la classification du risque IA et le rôle à haut risque. Elles restent dans le formulaire ; supprimez-les pour que les demandeurs ne répondent pas deux fois.",
  "Updated since submission": "Mis à jour depuis la soumission",
  "Why": "Pourquoi",
  "This use case is waiting for approval. You can read this overview, but the other tabs stay disabled until the request is approved or rejected, and the frameworks picked at creation are added only once it is approved. Follow the request under Approval requests in the header.":
    "Ce cas d'usage est en attente d'approbation. Vous pouvez consulter cette vue d'ensemble, mais les autres onglets restent désactivés tant que la demande n'est pas approuvée ou rejetée, et les référentiels choisis à la création ne sont ajoutés qu'une fois l'approbation obtenue. Suivez la demande sous Demandes d'approbation dans l'en-tête.",
  "This use case was rejected, so it can no longer be used. The tabs stay disabled and the frameworks picked at creation were never added. See the rejection comment under Approval requests in the header.":
    "Ce cas d'usage a été rejeté : il ne peut plus être utilisé. Les onglets restent désactivés et les référentiels choisis à la création n'ont jamais été ajoutés. Consultez le commentaire de rejet sous Demandes d'approbation dans l'en-tête.",
  "Back to use cases": "Retour aux cas d'usage",
  "CE marking": "Marquage CE",
  "Delete this use case?": "Supprimer ce cas d'usage ?",
  "This deletes the use case, its framework progress and its files. Its risks stay in the risk register but are no longer linked to it. This cannot be undone.":
    "Cela supprime le cas d'usage, sa progression dans les référentiels et ses fichiers. Ses risques restent dans le registre des risques, mais ne lui sont plus liés. Cette action est irréversible.",
  "EU AI Act completion status": "Statut d'achèvement du Règlement IA de l'UE",
  "EU AI Act (organization) completion status":
    "Statut d'achèvement du Règlement IA de l'UE (organisation)",
  "Applies when the EU AI Act is added. This tab stays because it holds saved work.":
    "S'applique lorsque le Règlement IA de l'UE est ajouté. Cet onglet reste affiché car il contient du travail enregistré.",
  "Add EU AI Act": "Ajouter le Règlement IA de l'UE",
  "Applies when the EU AI Act is added.": "S'applique lorsque le Règlement IA de l'UE est ajouté.",
  "Applies to use cases with the EU AI Act. This tab stays because it holds saved work.":
    "S'applique aux cas d'usage soumis au Règlement IA de l'UE. Cet onglet reste affiché car il contient du travail enregistré.",
  "Applies to use cases with the EU AI Act.":
    "S'applique aux cas d'usage soumis au Règlement IA de l'UE.",
  "ISO 42001 completion status": "Statut d'achèvement ISO 42001",
  "Framework not found or could not be removed from the use case":
    "Référentiel introuvable ou impossible à retirer du cas d'usage",
  "General risk": "Risque général",
  "Governance status, risks, frameworks and activity for this use case.":
    "Statut de gouvernance, risques, référentiels et activité de ce cas d'usage.",
  "This use case could not be loaded. It may have been deleted, you may not have access to it, or the connection failed.":
    "Ce cas d'usage n'a pas pu être chargé. Il a peut-être été supprimé, vous n'y avez peut-être pas accès, ou la connexion a échoué.",
  "Use case details": "Détails du cas d'usage",
  "Use case updated successfully": "Cas d'usage mis à jour avec succès",
  "Use case deleted successfully.": "Cas d'usage supprimé avec succès.",
  "View use case": "Voir le cas d'usage",
  "No use cases match your search or filters.":
    "Aucun cas d'usage ne correspond à votre recherche ou à vos filtres.",
  "Defaults for new use cases": "Valeurs par défaut des nouveaux cas d'usage",
  "New use cases start with this region and these frameworks. People can change them on each use case.":
    "Les nouveaux cas d'usage commencent avec cette région et ces cadres. Ils restent modifiables dans chaque cas d'usage.",
  "No default frameworks": "Aucun cadre par défaut",
  "Save use case defaults": "Enregistrer les valeurs par défaut",
  "Use case defaults saved": "Valeurs par défaut des cas d'usage enregistrées",
  "Failed to save use case defaults":
    "Impossible d'enregistrer les valeurs par défaut des cas d'usage",
  "RACI": "RACI",
  "RACI matrix": "Matrice RACI",
  "Add person": "Ajouter une personne",
  "Give someone in your organization a role on this use case.":
    "Attribuez à une personne de votre organisation un rôle sur ce cas d'usage.",
  "No one has a RACI role on this use case yet.":
    "Personne n'a encore de rôle RACI sur ce cas d'usage.",
  "Person": "Personne",
  "Select a person": "Sélectionner une personne",
  "The RACI matrix could not be loaded.": "La matrice RACI n'a pas pu être chargée.",
  "The role change could not be saved. Please try again.":
    "La modification du rôle n'a pas pu être enregistrée. Veuillez réessayer.",
  "Who is responsible, accountable, consulted and informed":
    "Qui est responsable, redevable, consulté et informé",
  "Responsible": "Responsable",
  "Accountable": "Redevable",
  "Consulted": "Consulté",
  "Informed": "Informé",
  "Responsible: does the work": "Responsable : réalise le travail",
  "Accountable: answers for the outcome": "Redevable : répond du résultat",
  "Consulted: gives input before decisions": "Consulté : donne son avis avant les décisions",
  "Informed: kept up to date": "Informé : tenu au courant",
  "Owner of this use case": "Propriétaire de ce cas d'usage",
  "Team member of this use case": "Membre de l'équipe de ce cas d'usage",
  "Approver in this use case's approval workflow":
    "Approbateur dans le circuit d'approbation de ce cas d'usage",
  "Assigned to an open task linked to this use case":
    "Affecté à une tâche ouverte liée à ce cas d'usage",
  "Added manually": "Ajouté manuellement",
  "No one is accountable for this use case yet. Give one person the A role.":
    "Personne n'est encore redevable de ce cas d'usage. Attribuez le rôle A à une personne.",
  "More than one person is accountable for this use case. Keep one person in the A role where you can.":
    "Plusieurs personnes sont redevables de ce cas d'usage. Dans la mesure du possible, gardez une seule personne dans le rôle A.",
  "Everyone is already in this matrix": "Tout le monde figure déjà dans cette matrice",
  "Loading people...": "Chargement des personnes...",
  "People could not be loaded.": "Les personnes n'ont pas pu être chargées.",
  "No people found.": "Aucune personne trouvée.",
  "Checking linked risks...": "Vérification des risques liés...",
  "Risks linked only to this use case may become visible to everyone in the organization.":
    "Les risques liés uniquement à ce cas d'usage peuvent devenir visibles par tous les membres de l'organisation.",
  "Your role does not allow archiving risks.": "Votre rôle ne permet pas d'archiver des risques.",
  "The use case could not be deleted. Nothing was changed. Try again.":
    "Le cas d'usage n'a pas pu être supprimé. Rien n'a été modifié. Réessayez.",
  "Hide risk names": "Masquer les noms des risques",
  "Show risk names": "Afficher les noms des risques",
  "Archive this risk": "Archiver ce risque",
  "Archive these risks": "Archiver ces risques",
  "Keep it visible to everyone": "Le laisser visible par tous",
  "Keep them visible to everyone": "Les laisser visibles par tous",
  "To keep it private, cancel and link it to another use case first.":
    "Pour qu'il reste privé, annulez et liez-le d'abord à un autre cas d'usage.",
  "To keep them private, cancel and link them to another use case first.":
    "Pour qu'ils restent privés, annulez et liez-les d'abord à un autre cas d'usage.",
  "{count} risk is linked only to this use case. After you delete it, everyone in the organization can see it.":
    "{count} risque est lié uniquement à ce cas d'usage. Après la suppression, tous les membres de l'organisation pourront le voir.",
  "{count} risks are linked only to this use case. After you delete it, everyone in the organization can see them.":
    "{count} risques sont liés uniquement à ce cas d'usage. Après la suppression, tous les membres de l'organisation pourront les voir.",
  "Delete this calculation": "Supprimer ce calcul",
  "Delete this calculation?": "Supprimer ce calcul ?",
  "Reports use public results only. Your private result stays out of them unless you select Public and calculate again, which shares it with everyone in your organization.":
    "Les rapports n'utilisent que les résultats publics. Votre résultat privé n'y figure que si vous sélectionnez Public et relancez le calcul, ce qui le partage avec toute votre organisation.",
  "Only you can see this calculation": "Vous seul voyez ce calcul",
  "Could not delete the calculation": "Impossible de supprimer le calcul",
  "Public results and your private ones": "Résultats publics et vos résultats privés",
  "Results everyone in your organization can see":
    "Résultats visibles par toute votre organisation",
  "Results only you can see": "Résultats que vous seul voyez",
  "Public results and your private ones. Calculating now keeps each result's visibility, and a new result is public.":
    "Résultats publics et vos résultats privés. Calculer maintenant conserve la visibilité de chaque résultat, et un nouveau résultat est public.",
  "Results everyone in your organization can see. Calculating now shares the result.":
    "Résultats visibles par toute votre organisation. Calculer maintenant partage le résultat.",
  "Results only you can see. Calculating now keeps the result to yourself.":
    "Résultats que vous seul voyez. Calculer maintenant garde le résultat pour vous.",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system): {done}/{total} requirements done, {answered}/{questions} questions answered":
    "Obligations à l'échelle de l'organisation (pratiques interdites, maîtrise de l'IA, système de management de la qualité) : {done}/{total} exigences terminées, {answered}/{questions} questions répondues",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system) are tracked once for the organization on the Frameworks page by your Admins.":
    "Les obligations à l'échelle de l'organisation (pratiques interdites, maîtrise de l'IA, système de management de la qualité) sont suivies une seule fois pour l'organisation par vos administrateurs, sur la page Référentiels.",
  "Checking this use case's analyzed files for evidence that matches this framework's requirements.":
    "Recherche, dans les fichiers analysés de ce cas d'usage, de preuves correspondant aux exigences de ce référentiel.",
  "Add an LLM key in Settings to get evidence suggestions.":
    "Ajoutez une clé LLM dans les paramètres pour obtenir des suggestions de preuves.",
  "1 file isn't analyzed yet, so it wasn't checked.":
    "1 fichier n'est pas encore analysé, il n'a donc pas été vérifié.",
  "{n} files aren't analyzed yet, so they weren't checked.":
    "{n} fichiers ne sont pas encore analysés, ils n'ont donc pas été vérifiés.",
  "1 analyzed file still needs to be checked against this framework.":
    "1 fichier analysé doit encore être comparé à ce référentiel.",
  "{n} analyzed files still need to be checked against this framework.":
    "{n} fichiers analysés doivent encore être comparés à ce référentiel.",
  "Analyze and match": "Analyser et associer",
  "Could not start the analysis. Try again.": "Impossible de lancer l'analyse. Réessayez.",
  "Suggested evidence: {file} (AI match, {score}%)":
    "Preuve suggérée : {file} (correspondance IA, {score} %)",
  "Could not save this decision. Try again.": "Impossible d'enregistrer cette décision. Réessayez.",
  "Could not check the files. Try again.": "Impossible de vérifier les fichiers. Réessayez.",
  "Adding a framework checks this use case's analyzed files for matching evidence. This uses your organization's LLM key, up to {n} model calls.":
    "L'ajout d'un cadre recherche des preuves correspondantes dans les fichiers analysés de ce cas d'usage. Cela utilise la clé LLM de votre organisation, jusqu'à {n} appels au modèle.",
  "You can turn this off in Settings.": "Vous pouvez désactiver cette option dans les paramètres.",

  // Risks of linked models and vendors (use case risks tab)
  "Risks from linked models and vendors": "Risques des modèles et fournisseurs liés",
  "Shown because these models and vendors are linked to this use case. Edit them on the Model inventory and Vendors pages.":
    "Affichés parce que ces modèles et fournisseurs sont liés à ce cas d'usage. Modifiez-les dans les pages Inventaire des modèles et Fournisseurs.",
  "The risks of linked models and vendors couldn't be loaded.":
    "Les risques des modèles et fournisseurs liés n'ont pas pu être chargés.",
  "No risks on the models and vendors linked to this use case.":
    "Les modèles et fournisseurs liés à ce cas d'usage n'ont aucun risque.",
  "Origin": "Origine",
  "From model:": "Du modèle :",
  "From vendor:": "Du fournisseur :",
  "Linked to:": "Lié à :",
};

export const es: Record<string, string> = {
  "Rare": "Raro",
  "Unlikely": "Improbable",
  "Possible": "Posible",
  "Likely": "Probable",
  "Almost certain": "Casi seguro",
  "Set by likelihood and severity": "Determinado por la probabilidad y la gravedad",
  "Pick a likelihood and a severity to set the level":
    "Elija una probabilidad y una gravedad para definir el nivel",
  "close calls": "casos límite",
  "missed of completed": "omitidas de completadas",
  "decisions": "decisiones",
  "Second review open": "Segunda revisión abierta",
  "Second review missed": "Segunda revisión: algo omitido",
  "Prohibited, pending": "Prohibido, pendiente",
  "Pending too long": "Pendiente demasiado tiempo",
  "No active reviewer": "Ningún revisor activo",
  "Former user": "Usuario anterior",
  "That submission could not be found": "No se encontró ese envío",
  "All forms": "Todos los formularios",
  "Band changed": "Nivel cambiado",
  "Band kept": "Nivel mantenido",
  "Check": "Revisar",
  "Close call": "Caso límite",
  "Counts the band in force at decision": "Cuenta el nivel vigente en el momento de la decisión",
  "Decisions": "Decisiones",
  "Failed to load the oversight figures.": "No se pudieron cargar las cifras de supervisión.",
  "Last 12 weeks": "Últimas 12 semanas",
  "Last 4 weeks": "Últimas 4 semanas",
  "Last 8 weeks": "Últimas 8 semanas",
  "Median time": "Tiempo mediano",
  "Median time to decision": "Tiempo mediano hasta la decisión",
  "Never changed a band in": "Nunca cambió un nivel en",
  "No decisions in this period.": "Ninguna decisión en este período.",
  "No submissions in this period.": "Ningún envío en este período.",
  "Redlines caught": "Líneas rojas detectadas",
  "Second reviews": "Segundas revisiones",
  "Suggested risks accepted": "Riesgos sugeridos aceptados",
  "Failed to save the second review. Please try again.":
    "No se pudo guardar la segunda revisión. Inténtelo de nuevo.",
  "Prohibited practice": "Práctica prohibida",
  "No usable score": "Sin puntuación utilizable",
  "below": "por debajo de",
  "Band raised by a reviewer": "Nivel elevado por un revisor",
  "Only": "Solo",
  "can decide this submission.": "pueden decidir sobre este envío.",
  "Second review": "Segunda revisión",
  "Required when something was missed": "Obligatoria si se pasó algo por alto",
  "Agree": "De acuerdo",
  "Missed something": "Se pasó algo por alto",
  "Agreed with the approval": "De acuerdo con la aprobación",
  "Something was missed": "Se pasó algo por alto",
  "Note:": "Nota:",
  "Resolution:": "Resolución:",
  "Resolution note": "Nota de resolución",
  "What was done about it?": "¿Qué se hizo al respecto?",
  "Mark resolved": "Marcar como resuelto",
  "Assigned to me": "Asignados a mí",
  "Scores of": "Las puntuaciones de",
  "Close-call margin": "Margen de casos límite",
  "Second review share %": "Porcentaje de segundas revisiones",
  "Points either side of the threshold": "Puntos a cada lado del umbral",
  "No risk score was recorded for this submission.":
    "No se registró ninguna puntuación de riesgo para este envío.",
  "set to": "fijado en",
  "band set to": "banda fijada en",
  "Scoring…": "Calculando la puntuación…",
  "No score yet": "Aún no hay puntuación",
  "at least": "al menos",
  "(rules only)": "(solo reglas)",
  "AI scores ranged": "Las puntuaciones de la IA oscilaron entre",
  "The AI median set this score.": "La mediana de la IA fijó esta puntuación.",
  "The rule minimum set this score. The AI scored it lower.":
    "El mínimo de las reglas fijó esta puntuación. La IA la puntuó más baja.",
  "Band set to": "Banda fijada en",
  "AI scoring isn't set up for this form.":
    "La puntuación con IA no está configurada para este formulario.",
  "AI scoring failed. The score shown comes from the rules only.":
    "La puntuación con IA falló. La puntuación mostrada procede solo de las reglas.",
  "Minimum based on your level change": "Mínimo basado en tu cambio de nivel",
  "Rules updated since this was scored": "Las reglas cambiaron desde que se puntuó",
  "How this score is built": "Cómo se calcula esta puntuación",
  "EU AI Act level": "Nivel según la Ley de IA de la UE",
  "EU AI Act questions apply to use cases, not models.":
    "Las preguntas de la Ley de IA de la UE se aplican a los casos de uso, no a los modelos.",
  "Not rule-checked: this form doesn't ask the EU AI Act questions.":
    "Sin comprobación de reglas: este formulario no hace las preguntas de la Ley de IA de la UE.",
  "Rule minimum": "Mínimo de las reglas",
  "AI scores": "Puntuaciones de la IA",
  "Median": "Mediana",
  "Range": "Rango",
  "No AI scores": "Sin puntuaciones de la IA",
  "The keyword score set this score.": "La puntuación por palabras clave fijó esta puntuación.",
  "The rule minimum set this score. The keyword score was lower.":
    "El mínimo de las reglas fijó esta puntuación. La puntuación por palabras clave fue menor.",
  "Basic keyword score": "Puntuación básica por palabras clave",
  "No LLM key was available when this was scored, so the score comes from matching keywords in the answers. With an LLM key on the form, new submissions get a much more accurate score and suggested risks.":
    "No había ninguna clave LLM disponible al puntuar, así que la puntuación sale de las palabras clave de las respuestas. Con una clave LLM en el formulario, los nuevos envíos obtienen una puntuación mucho más precisa y riesgos sugeridos.",
  "Keyword score": "Puntuación por palabras clave",
  "{weight}% weight": "Peso del {weight} %",
  "Weighted average of six risk dimensions, from keywords in the answers. No LLM key was available when this was scored.":
    "Media ponderada de seis dimensiones de riesgo, a partir de las palabras clave de las respuestas. No había ninguna clave LLM disponible al puntuar.",
  "The final score is the higher of the rule minimum and the keyword score.":
    "La puntuación final es la más alta entre el mínimo de las reglas y la puntuación por palabras clave.",
  "Reasons": "Motivos",
  "Band override": "Banda modificada",
  "Suggesting risks…": "Sugiriendo riesgos…",
  "AI scoring isn't set up for this form, so no risks are suggested.":
    "La puntuación con IA no está configurada para este formulario, así que no se sugieren riesgos.",
  "Risk suggestions failed. Use Retry in the score section to try again.":
    "Las sugerencias de riesgos fallaron. Usa «Reintentar» en la sección de puntuación.",
  "No risks were suggested for this submission.": "No se sugirieron riesgos para este envío.",
  "Likelihood:": "Probabilidad:",
  "Severity:": "Gravedad:",
  "lower-rated suggestions not shown": "sugerencias con menor puntuación no se muestran",
  "Couldn't retry the assessment. Please try again.":
    "No se pudo reintentar la evaluación. Inténtalo de nuevo.",
  "Accepted risks are added to the register when you approve.":
    "Los riesgos aceptados se añaden al registro cuando apruebas.",
  "Model risk category": "Categoría de riesgo del modelo",
  "Model risk level": "Nivel de riesgo del modelo",
  "(default: 90 days after approval)": "(por defecto: 90 días después de la aprobación)",
  "Can't be lower than the rule minimum allows":
    "No puede ser inferior a lo que permite el mínimo de las reglas",
  "Risk score:": "Puntuación de riesgo:",
  "EU AI Act questions are off. Submissions won't get a rule-based EU AI Act classification, so their risk score has no rule-based minimum and is marked \"not rule-checked\". Use cases approved from this form won't get an EU AI Act classification either.":
    "Las preguntas de la Ley de IA de la UE están desactivadas. Los envíos no obtendrán una clasificación basada en reglas de la Ley de IA de la UE, así que su puntuación de riesgo no tiene un mínimo basado en reglas y se marca como «sin comprobación de reglas». Los casos de uso aprobados desde este formulario tampoco obtendrán una clasificación de la Ley de IA de la UE.",
  "Used to score submissions and suggest risks. You can also generate suggested questions and field guidance text with AI.":
    "Se usa para puntuar envíos y sugerir riesgos. También puedes generar con IA preguntas sugeridas y textos de ayuda para los campos.",
  "Used to score submissions and suggest risks. Without a key, submissions get a basic keyword score and no suggested risks. Add a key in Settings > LLM keys.":
    "Se usa para puntuar envíos y sugerir riesgos. Sin clave, los envíos reciben una puntuación básica por palabras clave y ningún riesgo sugerido. Añade una clave en Configuración > Claves LLM.",
  "High-risk roles *": "Roles de alto riesgo *",
  "Not a high-risk role:": "No es un rol de alto riesgo:",
  "Roles:": "Roles:",
  "Roles": "Roles",
  "Upload new": "Subir nuevo",
  "Manage all organization risks in risk management":
    "Gestionar todos los riesgos de la organización en gestión de riesgos",
  "View and add risks for this use case": "Ver y añadir riesgos para este caso de uso",
  "A natural person inside the company (or its authorised representative),":
    "Una persona física dentro de la empresa (o su representante autorizado),",
  "Explain why this submission is being rejected (min. 10 characters)":
    "Explique por qué se rechaza este envío (mín. 10 caracteres)",
  "Explain why you are overriding the assessed risk tier (min. 10 characters)":
    "Explique por qué anula el nivel de riesgo evaluado (mín. 10 caracteres)",
  "Note (optional)": "Nota (opcional)",
  "Publish anyway": "Publicar de todos modos",
  "System / project name": "Nombre del sistema / proyecto",
  "Team & Compliance": "Equipo y cumplimiento",
  "Add a description...": "Añadir una descripción...",
  "Add question": "Añadir pregunta",
  "Add risk": "Añadir riesgo",
  "Archive form": "Archivar formulario",
  "Captcha answer": "Respuesta del captcha",
  "Close editor": "Cerrar editor",
  "Confirm owner change": "Confirmar el cambio de propietario",
  "External owner": "Propietario externo",
  "(external)": "(externo)",
  "an external owner": "un propietario externo",
  "External owners receive email notices only. They have no login and no access to VerifyWise.":
    "Los propietarios externos solo reciben avisos por correo electrónico. No tienen inicio de sesión ni acceso a VerifyWise.",
  "You are setting ownership": "Está estableciendo la propiedad",
  "from": "de",
  "Name is required": "El nombre es obligatorio",
  "Email is required": "El correo electrónico es obligatorio",
  "Enter a valid email address": "Introduzca una dirección de correo electrónico válida",
  "Name must be at most 255 characters": "El nombre debe tener como máximo 255 caracteres",
  "Email must be at most 254 characters":
    "El correo electrónico debe tener como máximo 254 caracteres",
  "Create and manage intake forms for external submissions":
    "Cree y gestione formularios de admisión para envíos externos",
  "Create new form": "Crear nuevo formulario",
  "Delete form": "Eliminar formulario",
  "Delete question": "Eliminar pregunta",
  "Delete risk item": "Eliminar elemento de riesgo",
  "Delete use case": "Eliminar caso de uso",
  "Edit and resubmit": "Editar y reenviar",
  "Edit declaration details": "Editar detalles de la declaración",
  "Edit declaration of conformity": "Editar declaración de conformidad",
  "Edit EU registration": "Editar registro de la UE",
  "Edit EU registration details": "Editar detalles del registro de la UE",
  "Edit question": "Editar pregunta",
  "Get new question": "Obtener nueva pregunta",
  "Import from project risks": "Importar desde los riesgos del proyecto",
  "Link evidence files to CE Marking": "Vincular archivos de evidencia al marcado CE",
  "Link incidents to CE Marking": "Vincular incidentes al marcado CE",
  "Link policies to CE Marking": "Vincular políticas al marcado CE",
  "Move down": "Mover abajo",
  "Move up": "Mover arriba",
  "Regenerate": "Regenerar",
  "Reset filters": "Restablecer filtros",
  "Save results": "Guardar resultados",
  "Save snapshot": "Guardar instantánea",
  "Start new assessment": "Iniciar nueva evaluación",
  "Affected groups description": "Descripción de los grupos afectados",
  "Annex III category": "Categoría del Anexo III",
  "Assessment owner": "Responsable de la evaluación",
  "Assessment summary": "Resumen de la evaluación",
  "Completed date": "Fecha de finalización",
  "Consultation notes": "Notas de la consulta",
  "Data governance arrangements": "Disposiciones de gobernanza de datos",
  "Declaration document": "Documento de declaración",
  "Deployer type": "Tipo de responsable del despliegue",
  "Deployment decision": "Decisión de despliegue",
  "DPO review status": "Estado de revisión del DPO",
  "EU AI Act reference:": "Referencia del EU AI Act:",
  "EU AI Act risk classification": "Clasificación de riesgo del EU AI Act",
  "EU record URL": "URL del registro de la UE",
  "EU registration ID": "ID de registro de la UE",
  "Existing controls": "Controles existentes",
  "Fields": "Campos",
  "First use date": "Fecha de primer uso",
  "Flagged only": "Solo marcados",
  "Font": "Fuente",
  "Form": "Formulario",
  "Form name": "Nombre del formulario",
  "FRIA rationale": "Justificación de la FRIA",
  "Further action": "Acción adicional",
  "Help text": "Texto de ayuda",
  "High-risk basis": "Base de alto riesgo",
  "Human oversight measures": "Medidas de supervisión humana",
  "Impact pathway": "Vía de impacto",
  "Is this a high-risk AI system?": "¿Es este un sistema de IA de alto riesgo?",
  "Justification": "Justificación",
  "Last updated by": "Última actualización por",
  "Legal review status": "Estado de revisión jurídica",
  "Linked risk": "Riesgo vinculado",
  "Mitigation measures": "Medidas de mitigación",
  "Monitoring schedule": "Calendario de supervisión",
  "Operational context": "Contexto operativo",
  "Organisation name": "Nombre de la organización",
  "Owner approval status": "Estado de aprobación del propietario",
  "Project Details": "Detalles del proyecto",
  "Provider information used": "Información del proveedor utilizada",
  "Reason for rejection": "Motivo del rechazo",
  "Explain what the submitter should change before resubmitting (min. 10 characters)":
    "Explique qué debe cambiar el remitente antes de volver a enviar (mín. 10 caracteres)",
  "Rejection reason:": "Motivo del rechazo:",
  "Suggested fix": "Solución sugerida",
  "Suggested fix:": "Solución sugerida:",
  "Draft with AI": "Redactar con IA",
  "Draft from risk results": "Redactar a partir de los resultados de riesgo",
  "Drafting suggestion...": "Redactando la sugerencia...",
  "Sends the answers, the risk results, and policy titles and summaries to the form's AI model.":
    "Envía las respuestas, los resultados de riesgo y los títulos y resúmenes de las políticas al modelo de IA del formulario.",
  "Pre-filled by AI from the answers, the risk results and your policies. You can edit both fields before rejecting.":
    "Rellenado por la IA a partir de las respuestas, los resultados de riesgo y sus políticas. Puede editar ambos campos antes de rechazar.",
  "Pre-filled from the risk results. You can edit both fields before rejecting.":
    "Rellenado a partir de los resultados de riesgo. Puede editar ambos campos antes de rechazar.",
  "The AI draft failed. Empty fields were filled from the risk results.":
    "El borrador de la IA ha fallado. Los campos vacíos se han rellenado a partir de los resultados de riesgo.",
  "Could not draft the rejection. Try again or write both fields.":
    "No se pudo redactar el rechazo. Inténtelo de nuevo o escriba ambos campos.",
  "Please provide a suggested fix.": "Indique una solución sugerida.",
  "Suggested fix must be at least 10 characters.":
    "La solución sugerida debe tener al menos 10 caracteres.",
  "Please provide a reason for rejection.": "Indique un motivo de rechazo.",
  "Rejection reason must be at least 10 characters.":
    "El motivo de rechazo debe tener al menos 10 caracteres.",
  "Redress and contestability process": "Proceso de reparación y recurribilidad",
  "Registration date": "Fecha de registro",
  "Required field": "Campo obligatorio",
  "Required fields not mapped": "Campos obligatorios sin asignar",
  "Review cycle": "Ciclo de revisión",
  "Review submission": "Revisar el envío",
  "Rights flagged": "Derechos señalados",
  "Risk scenarios": "Escenarios de riesgo",
  "Risk tier": "Nivel de riesgo",
  "Search forms...": "Buscar formularios...",
  "Search submissions...": "Buscar envíos...",
  "Signed on": "Firmado el",
  "Stakeholders consulted": "Partes interesadas consultadas",
  "Submissions will appear here when external users fill in your published forms.":
    "Los envíos aparecerán aquí cuando los usuarios externos rellenen sus formularios publicados.",
  "Submitted": "Enviado",
  "Submitter": "Remitente",
  "Transparency measures": "Medidas de transparencia",
  "Untitled form": "Formulario sin título",
  "Use Case Overview": "Resumen del caso de uso",
  "Use case risks": "Riesgos del caso de uso",
  "Vulnerability context": "Contexto de la vulnerabilidad",
  "What type of entity will this form create?": "¿Qué tipo de entidad creará este formulario?",
  "Who is a Signatory?": "¿Quién es un firmante?",
  "Whose name and role appear on the declaration document":
    "Cuyo nombre y cargo aparecen en el documento de declaración",
  "No AI models linked to this project yet": "Aún no hay modelos de IA vinculados a este proyecto",
  "No project selected": "No se ha seleccionado ningún proyecto",
  "Assess the potential impact of the AI system on each fundamental right from the EU Charter.":
    "Evalúe el impacto potencial del sistema de IA en cada derecho fundamental de la Carta de la UE.",
  "Configure the monitoring question details":
    "Configura los detalles de la pregunta de supervisión",
  "Describe any conditions that must be met before deployment, or explain the rationale behind the deployment decision...":
    "Describa cualquier condición que deba cumplirse antes del despliegue, o explique la justificación de la decisión de despliegue...",
  "Describe the measures in place to ensure human oversight, transparency, and the ability to contest AI-driven decisions.":
    "Describa las medidas establecidas para garantizar la supervisión humana, la transparencia y la posibilidad de impugnar las decisiones basadas en IA.",
  "Determine if this AI system requires a FRIA under EU AI Act Article 27.":
    "Determine si este sistema de IA requiere una FRIA en virtud del artículo 27 del EU AI Act.",
  "Enter document link or reference": "Introduce el enlace o referencia del documento",
  "Enter EU database record URL": "Introduce la URL del registro de la base de datos de la UE",
  "Enter name or role": "Introduce el nombre o el rol",
  "Enter registration ID": "Introduce el ID de registro",
  "Enter signatory name": "Introduce el nombre del firmante",
  "Explain why this field matters for governance...":
    "Explique por qué este campo es importante para la gobernanza...",
  "Identify specific risks of harm that the AI system may pose to fundamental rights.":
    "Identifique los riesgos específicos de daño que el sistema de IA puede suponer para los derechos fundamentales.",
  "Identify the categories of natural persons and groups likely to be affected by the AI system.":
    "Identifique las categorías de personas físicas y grupos que probablemente se vean afectados por el sistema de IA.",
  "Identify the deployer organisation and the AI system under assessment.":
    "Identifique la organización responsable del despliegue y el sistema de IA objeto de evaluación.",
  "Map to entity field": "Asignar al campo de entidad",
  "Officially authorised to sign regulatory declarations,":
    "Autorizado oficialmente para firmar declaraciones normativas,",
  "Previously saved snapshots of this assessment.":
    "Instantáneas guardadas anteriormente de esta evaluación.",
  "Publish with unmapped fields?": "¿Publicar con campos sin asignar?",
  "Record the consultation process and approvals required before deploying the AI system.":
    "Registre el proceso de consulta y las aprobaciones necesarias antes de desplegar el sistema de IA.",
  "Review the overall assessment and record the deployment decision.":
    "Revise la evaluación general y registre la decisión de despliegue.",
  "Select evidence files to link with this CE Marking process. These files will serve as supporting documentation.":
    "Seleccione los archivos de evidencia para vincularlos con este proceso de marcado CE. Estos archivos servirán como documentación de apoyo.",
  "Select incidents to link with this CE Marking process. These incidents will be included in your compliance documentation.":
    "Seleccione los incidentes para vincularlos con este proceso de marcado CE. Estos incidentes se incluirán en su documentación de cumplimiento.",
  "Select policies to link with this CE Marking process. These policies will be included in your compliance documentation.":
    "Seleccione las políticas para vincularlas con este proceso de marcado CE. Estas políticas se incluirán en su documentación de cumplimiento.",
  "Select project risks to import into the FRIA risk register.":
    "Seleccione los riesgos del proyecto que desea importar al registro de riesgos de la FRIA.",
  "Select recipients": "Selecciona destinatarios",
  "Update the declaration status, signatory details, and documentation.":
    "Actualice el estado de la declaración, los datos del firmante y la documentación.",
  "Update the EU registration status, ID, and database record details.":
    "Actualice el estado de registro en la UE, el ID y los detalles del registro en la base de datos.",
  "Update the status, ownership, and details for this conformity assessment step.":
    "Actualice el estado, la responsabilidad y los detalles de este paso de evaluación de la conformidad.",
  "Decision conditions / rationale": "Condiciones / justificación de la decisión",
  "Max length": "Longitud máxima",
  "Max value": "Valor máximo",
  "Min length": "Longitud mínima",
  "Min value": "Valor mínimo",
  "Period / frequency details": "Detalles de periodo / frecuencia",
  "Provide a detailed description of this conformity assessment step, including objectives, deliverables, and success criteria.":
    "Proporcione una descripción detallada de este paso de evaluación de la conformidad, incluyendo los objetivos, los entregables y los criterios de éxito.",
  "Wide": "Ancho",
  "e.g. Completed sections 1-4": "p. ej. Secciones 1-4 completadas",
  "of assessment complete": "de la evaluación completada",
  "Condition": "Condición",
  "Standard": "Estándar",
  "Prefix": "Prefijo",
  "A concise name for your AI use case": "Un nombre conciso para tu caso de uso de IA",
  "AI-suggested questions": "Preguntas sugeridas por IA",
  "ANNEX III CATEGORY": "CATEGORÍA DEL ANEXO III",
  "Add Framework": "Añadir marco",
  "Add all monitored regulations and standards of the use case.":
    "Añada todas las regulaciones y normas monitorizadas del caso de uso.",
  "Add all team members of the use case.": "Añadir todos los miembros del equipo del caso de uso.",
  "Add at least 2 options for the user to choose from":
    "Añada al menos 2 opciones para que el usuario elija",
  "Alignment": "Alineación",
  "All suggested questions have been added. Click regenerate for more.":
    "Se han añadido todas las preguntas sugeridas. Haga clic en regenerar para obtener más.",
  "Allow flag for concern": "Permitir marcar como preocupación",
  "Annex I": "Anexo I",
  "Annex III": "Anexo III",
  "Are you sure you want to delete the use case?": "¿Seguro que quiere eliminar el caso de uso?",
  "Article 27(1)": "Artículo 27(1)",
  "Article 27(1)(a)": "Artículo 27(1)(a)",
  "Article 27(1)(g)": "Artículo 27(1)(g)",
  "Article 27(3)": "Artículo 27(3)",
  "Article 27(4)": "Artículo 27(4)",
  "Article 27(5)": "Artículo 27(5)",
  "Article 6": "Artículo 6",
  "Basic settings": "Configuración básica",
  "Calculate your AI risk classification": "Calcula tu clasificación de riesgo de IA",
  "Classification and scope": "Clasificación y alcance",
  "Conformity assessment steps": "Pasos de la evaluación de conformidad",
  "Contact information (always shown)": "Información de contacto (siempre visible)",
  "Create form": "Crear formulario",
  "Customize": "Personalizar",
  "DECLARATION DOCUMENT LINK": "ENLACE DEL DOCUMENTO DE DECLARACIÓN",
  "Days before escalating": "Días antes de escalar",
  "Days before sending reminder": "Días antes de enviar el recordatorio",
  "Declaration of conformity": "Declaración de conformidad",
  "Design": "Diseño",
  "Development stage of this use case": "Etapa de desarrollo de este caso de uso",
  "EU AI Act completion": "Finalización del EU AI Act",
  "EU AI Act reference": "Referencia del EU AI Act",
  "EU Charter of Fundamental Rights": "Carta de los Derechos Fundamentales de la UE",
  "EU RECORD URL": "URL DEL REGISTRO DE LA UE",
  "EU REGISTRATION ID": "ID DE REGISTRO DE LA UE",
  "EU registration": "Registro de la UE",
  "EVIDENCE LINKED TO EU AI ACT REQUIREMENTS": "EVIDENCIA VINCULADA A LOS REQUISITOS DEL EU AI ACT",
  "Entity mapping": "Asignación de entidades",
  "Escalate after": "Escalar después de",
  "Escalation contact": "Contacto de escalado",
  "Field settings": "Configuración del campo",
  "Show this field only if…": "Mostrar este campo solo si…",
  "Always shown": "Siempre visible",
  "is one of": "es uno de",
  "includes": "incluye",
  "does not include": "no incluye",
  "includes any of": "incluye alguno de",
  "is checked": "está marcado",
  "is not checked": "no está marcado",
  "Required when shown": "Obligatorio cuando se muestra",
  "Type { to insert a field": "Escriba { para insertar un campo",
  "Add condition": "Agregar condición",
  "Conditional": "Condicional",
  "Fix the highlighted fields before saving": "Corrija los campos resaltados antes de guardar",
  "Remove condition": "Eliminar condición",
  "Risk dimension": "Dimensión de riesgo",
  "Advanced": "Avanzado",
  "Calculated": "Calculado",
  "Other answers": "Otras respuestas",
  "This field is always shown: it fills a required field of the new entity":
    "Este campo se muestra siempre: rellena un campo obligatorio de la nueva entidad",
  "Fix the highlighted fields before publishing": "Corrija los campos resaltados antes de publicar",
  "Draft saved. Fix the highlighted fields before publishing":
    "Borrador guardado. Corrija los campos resaltados antes de publicar",
  "Additional answers": "Respuestas adicionales",
  "Calculation": "Cálculo",
  "Decimals": "Decimales",
  "Formula": "Fórmula",
  "Result with every input set to 1:": "Resultado con cada entrada en 1:",
  "Suffix": "Sufijo",
  "Field types": "Tipos de campo",
  "Flag concern": "Marcar preocupación",
  "Flagged rights": "Derechos marcados",
  "Form settings": "Configuración del formulario",
  "Form unavailable": "Formulario no disponible",
  "From:": "De:",
  "Generating questions...": "Generando preguntas...",
  "Guidance text": "Texto de orientación",
  "HIGH RISK AI SYSTEM": "SISTEMA DE IA DE ALTO RIESGO",
  "How often to run monitoring": "Con qué frecuencia ejecutar la monitorización",
  "If you are not sure about the high risk role,&nbsp;":
    "Si no está seguro del rol de alto riesgo,&nbsp;",
  "Incidents for this use case": "Incidentes de este caso de uso",
  "Industry sector for this use case": "Sector industrial de este caso de uso",
  "Intake form submission": "Envío del formulario de admisión",
  "LLM key": "Clave de LLM",
  "Loading project risks...": "Cargando riesgos del proyecto...",
  "Manage frameworks/regulations": "Gestionar marcos/regulaciones",
  "Manage linked evidence": "Gestionar evidencia vinculada",
  "Manage linked policies": "Gestionar políticas vinculadas",
  "Monitoring cycle not found": "Ciclo de monitorización no encontrado",
  "Monitoring questions": "Preguntas de monitorización",
  "Monitoring reports": "Informes de monitorización",
  "No compatible entity fields for this field type":
    "No hay campos de entidad compatibles para este tipo de campo",
  "No declaration document linked": "No hay ningún documento de declaración vinculado",
  "No entity field mappings defined for this form.":
    "No hay asignaciones de campos de entidad definidas para este formulario.",
  "No evidence files available. Upload files in the Files section first.":
    "No hay archivos de evidencia disponibles. Suba primero archivos en la sección Archivos.",
  "No frameworks installed": "No hay marcos instalados",
  "No fundamental rights loaded. Save the FRIA to generate the rights matrix.":
    "No hay derechos fundamentales cargados. Guarde la FRIA para generar la matriz de derechos.",
  "No incidents available. Create incidents in the Incident Management section first.":
    "No hay incidentes disponibles. Cree primero incidentes en la sección de Gestión de incidentes.",
  "No policies available. Create policies in the Policies section first.":
    "No hay políticas disponibles. Cree primero políticas en la sección Políticas.",
  "No questions configured. Add questions to start monitoring.":
    "No hay preguntas configuradas. Añada preguntas para empezar a monitorizar.",
  "No risk items yet. Add a risk to get started.":
    "Aún no hay elementos de riesgo. Añada un riesgo para empezar.",
  'No snapshots saved yet. Use "Save snapshot" to create one.':
    "Aún no se han guardado instantáneas. Utilice «Guardar instantánea» para crear una.",
  "Not sure about your risk level?&nbsp;": "¿No estás seguro de tu nivel de riesgo?&nbsp;",
  "Notification time": "Hora de notificación",
  'Optional article reference (e.g., "Article 9", "Article 72")':
    "Referencia de artículo opcional (p. ej., «Artículo 9», «Artículo 72»)",
  'Optional guidance text shown when user answers "No"':
    "Texto de orientación opcional que se muestra cuando el usuario responde «No»",
  "Overview of this use case": "Resumen de este caso de uso",
  "POLICIES LINKED TO EU AI ACT": "POLÍTICAS VINCULADAS A EU AI ACT",
  "Please solve this simple math problem to verify you are human":
    "Resuelva este sencillo problema de matemáticas para verificar que es una persona",
  "Policies and evidence": "Políticas y evidencia",
  "Powered by VerifyWise": "Con tecnología de VerifyWise",
  "Project are loading...": "Cargando proyectos...",
  "Questions asked during each monitoring cycle":
    "Preguntas formuladas durante cada ciclo de monitorización",
  "REGISTRATION DATE": "FECHA DE REGISTRO",
  "ROLE IN PRODUCT": "ROL EN EL PRODUCTO",
  "Reject submission": "Rechazar envío",
  "Reject this submission instead": "Rechazar este envío en su lugar",
  "Reminder after": "Recordatorio después de",
  "Required (blocks publishing):": "Obligatorio (bloquea la publicación):",
  "Required question": "Pregunta obligatoria",
  "Intake risk score pending...": "Puntuación de riesgo del formulario de admisión pendiente...",
  "SIGNED ON": "FIRMADO EL",
  "Saved key": "Clave guardada",
  "Saved by": "Guardado por",
  "Security check": "Comprobación de seguridad",
  "Show AI-suggested questions while building the form":
    "Mostrar preguntas sugeridas por IA mientras se crea el formulario",
  "Signatory": "Firmante",
  "Start building your form": "Empieza a crear tu formulario",
  "Submission approved": "Envío aprobado",
  "Submission received": "Envío recibido",
  "Submission rejected": "Envío rechazado",
  "Submission responses will be emailed to selected recipients":
    "Las respuestas del envío se enviarán por correo electrónico a los destinatarios seleccionados",
  "Suggested questions": "Preguntas sugeridas",
  'Suggestion when "No" is selected': 'Sugerencia cuando se selecciona "No"',
  "Summary of this use case against your EU AI Act mappings.":
    "Resumen de este caso de uso frente a sus asignaciones del EU AI Act.",
  "TOTAL INCIDENTS": "TOTAL DE INCIDENTES",
  "Time of day to send notifications": "Hora del día para enviar notificaciones",
  "To:": "Para:",
  "Type mismatch (blocks publishing):": "Discrepancia de tipo (bloquea la publicación):",
  "Unable to load activity history": "No se ha podido cargar el historial de actividad",
  "Unsaved": "Sin guardar",
  "Use-case general view": "Vista general del caso de uso",
  "User can flag this question for immediate attention":
    "El usuario puede marcar esta pregunta para atención inmediata",
  "User must answer this question to submit":
    "El usuario debe responder a esta pregunta para enviar",
  "View and download past monitoring cycle reports":
    "Vea y descargue informes de ciclos de supervisión anteriores",
  "View detailed EU AI Act checklist": "Ver lista de comprobación detallada de EU AI Act",
  "View incidents for this use case": "Ver incidentes de este caso de uso",
  "Vulnerable group flags": "Indicadores de grupos vulnerables",
  "What you aim to achieve": "Lo que quieres lograr",
  "When to begin monitoring": "Cuándo comenzar la monitorización",
  "Who to notify on escalation": "A quién notificar en caso de escalada",
  "Your contact information": "Tu información de contacto",
  "AI risk suggestions": "Sugerencias de riesgos de IA",
  "Access completed controls, linked policies, and uploaded evidence files. Maintain comprehensive documentation for audit readiness.":
    "Acceda a los controles completados, las políticas vinculadas y los archivos de evidencia cargados. Mantenga una documentación exhaustiva para estar preparado para las auditorías.",
  "Add at least one field before publishing": "Añada al menos un campo antes de publicar",
  "All submissions": "Todos los envíos",
  "An error occured while deleting the project.": "Se produjo un error al eliminar el proyecto.",
  "An error occurred while adding the framework.": "Se produjo un error al añadir el marco.",
  "An error occurred while removing the framework.": "Se produjo un error al eliminar el marco.",
  "Annex I product": "Producto del Anexo I",
  "Annex III use case": "Caso de uso del Anexo III",
  "Annually": "Anualmente",
  "Arial": "Arial",
  "Body governed by public law": "Organismo de derecho público",
  "Checkbox": "Casilla de verificación",
  "Collect information about an AI model": "Recopilar información sobre un modelo de IA",
  "Collect information about an AI use case or project":
    "Recopile información sobre un caso de uso o proyecto de IA",
  "Component in a larger AI product or workflow":
    "Componente de un producto o flujo de trabajo de IA más amplio",
  "Confirm Classification Change": "Confirmar cambio de clasificación",
  "Controls and evidence": "Controles y evidencia",
  "Do not proceed": "No continuar",
  "Dropdown": "Menú desplegable",
  "Elderly": "Personas mayores",
  "Ethnic minorities": "Minorías étnicas",
  "Every 6 months": "Cada 6 meses",
  "FINAL RISK LEVEL": "NIVEL DE RIESGO FINAL",
  "Failed to archive form": "Error al archivar el formulario",
  "Failed to copy link": "Error al copiar el enlace",
  "Failed to delete project. Please try again.":
    "No se pudo eliminar el proyecto. Inténtelo de nuevo.",
  "Failed to generate risk suggestions. Please try again.":
    "Error al generar las sugerencias de riesgos. Inténtelo de nuevo.",
  "Failed to load form": "Error al cargar el formulario",
  "Failed to load forms": "Error al cargar los formularios",
  "Failed to load submissions": "Error al cargar los envíos",
  "Failed to load version history": "Error al cargar el historial de versiones",
  "Failed to publish form": "Error al publicar el formulario",
  "Failed to save form": "Error al guardar el formulario",
  "Form archived": "Formulario archivado",
  "Form archived successfully": "Formulario archivado correctamente",
  "Form created successfully": "Formulario creado correctamente",
  "Form deleted": "Formulario eliminado",
  "Form link copied to clipboard": "Enlace del formulario copiado al portapapeles",
  "Form name is required": "El nombre del formulario es obligatorio",
  "Form published successfully": "Formulario publicado correctamente",
  "Form saved successfully": "Formulario guardado correctamente",
  "Form validation fails.": "La validación del formulario falla.",
  "Forms": "Formularios",
  "Framework compliance": "Cumplimiento del marco",
  "Framework not found or could not be removed from the project":
    "Marco no encontrado o no se pudo eliminar del proyecto",
  "Full name": "Nombre completo",
  "Geist": "Geist",
  "General purpose or foundation model integrated into a downstream system":
    "Modelo de propósito general o fundacional integrado en un sistema posterior",
  "Georgia": "Georgia",
  "Inter": "Inter",
  "Low-income individuals": "Personas de bajos ingresos",
  "Migrants": "Migrantes",
  "Minors": "Menores",
  "Multi-select": "Selección múltiple",
  "Multiple choice": "Opción múltiple",
  "Navigate project sections": "Navegar por las secciones del proyecto",
  "Needs legal review": "Requiere revisión legal",
  "Not registered": "No registrado",
  "On material change": "Ante un cambio sustancial",
  "Only those who are added will be able to see the use case.":
    "Solo quienes sean añadidos podrán ver el caso de uso.",
  "Persons with disabilities": "Personas con discapacidad",
  "Private entity": "Entidad privada",
  "Private entity serving public interest": "Entidad privada al servicio del interés público",
  "Proceed": "Continuar",
  "Proceed with conditions": "Continuar con condiciones",
  "Prohibited AI system": "Sistema de IA prohibido",
  "Project updated successfully": "Proyecto actualizado correctamente",
  "Publish the form first to generate a preview link":
    "Publique primero el formulario para generar un enlace de vista previa",
  "Publish the form first to generate a shareable link":
    "Publique primero el formulario para generar un enlace para compartir",
  "Quarterly": "Trimestral",
  "REVIEW DATE": "FECHA DE REVISIÓN",
  "Ready for signature": "Listo para firmar",
  "Registered": "Registrado",
  "Risk classification": "Clasificación de riesgos",
  "Risk items": "Elementos de riesgo",
  "Risk overview": "Resumen de riesgos",
  "Roboto": "Roboto",
  "Safety component of a product": "Componente de seguridad de un producto",
  "Short text": "Texto corto",
  "Signed": "Firmado",
  "Standalone AI system": "Sistema de IA independiente",
  "Switch between project overview, use case risks, and settings. Each tab provides detailed information and management capabilities for your AI use case.":
    "Cambia entre la vista general del proyecto, los riesgos del caso de uso y la configuración. Cada pestaña ofrece información detallada y funciones de gestión para tu caso de uso de IA.",
  "Text response": "Respuesta de texto",
  "Track your progress implementing compliance frameworks like ISO 42001. Monitor clause completion and identify gaps in your governance process.":
    "Haz seguimiento de tu progreso en la implementación de marcos de cumplimiento como ISO 42001. Supervisa la finalización de las cláusulas e identifica lagunas en tu proceso de gobernanza.",
  "Unclear": "Poco claro",
  "VENDOR NAME": "NOMBRE DEL PROVEEDOR",
  "Verdana": "Verdana",
  "View risk distribution across severity levels. Identify high-priority risks requiring immediate attention and mitigation.":
    "Consulta la distribución de riesgos por niveles de gravedad. Identifica los riesgos de alta prioridad que requieren atención y mitigación inmediatas.",
  "Workers": "Procesos de trabajo",
  "How is the AI use case deployed?": "¿Cómo se implementa el caso de uso de IA?",
  "Select the category that best describes the use case.":
    "Seleccione la categoría que mejor describa el caso de uso.",
  "Use case audience": "Audiencia del caso de uso",
  "Use case category": "Categoría del caso de uso",
  "Use case purpose": "Propósito del caso de uso",
  "What business purpose does the use case serve?":
    "¿Qué propósito empresarial cumple el caso de uso?",
  "Who is the intended audience for the use case?":
    "¿Quién es la audiencia prevista para el caso de uso?",
  "AI readiness": "Preparación para la IA",
  "Risk added": "Riesgo añadido",
  "No use case selected. Open a use case before asking for risk suggestions.":
    "No se ha seleccionado ningún caso de uso. Abra un caso de uso antes de solicitar sugerencias de riesgos.",
  "A justification of at least 10 characters is required when changing the EU AI Act classification.":
    "Se requiere una justificación de al menos 10 caracteres para cambiar la clasificación según el Reglamento de IA de la UE.",
  "Answer these questions about the AI system first. They follow the EU AI Act.":
    "Responda primero a estas preguntas sobre el sistema de IA. Siguen el Reglamento de IA de la UE.",
  "Answers": "Respuestas",
  "A justification of at least 10 characters is required to approve a prohibited use case.":
    "Se requiere una justificación de al menos 10 caracteres para aprobar un caso de uso prohibido.",
  "Explain why you are approving a prohibited use case (min. 10 characters)":
    "Explique por qué aprueba un caso de uso prohibido (mín. 10 caracteres)",
  "Justification for approving a prohibited use case":
    "Justificación de la aprobación de un caso de uso prohibido",
  "Approving creates a use case classified as prohibited.":
    "Al aprobar se crea un caso de uso clasificado como prohibido.",
  "Classification for the new use case": "Clasificación del nuevo caso de uso",
  "EU AI Act classification": "Clasificación según el Reglamento de IA de la UE",
  "EU AI Act risk classification step":
    "Paso de clasificación de riesgos según el Reglamento de IA de la UE",
  "Submitters answer these questions first. The result is shown only to reviewers.":
    "Los solicitantes responden primero a estas preguntas. Solo los revisores ven el resultado.",
  "Loading questions...": "Cargando preguntas...",
  "The questions could not be loaded.": "No se pudieron cargar las preguntas.",
  "Questions": "Preguntas",
  "View questions": "Ver preguntas",
  "EU AI Act questionnaire": "Cuestionario de la Ley de IA de la UE",
  "questions": "preguntas",
  "asked before the form": "se preguntan antes del formulario",
  "Scope and role": "Ámbito y función",
  "Article 5 · Prohibited practices": "Artículo 5 · Prácticas prohibidas",
  "Annex I · Product safety": "Anexo I · Seguridad de los productos",
  "Annex III · High-risk uses": "Anexo III · Usos de alto riesgo",
  "Article 50 · Transparency": "Artículo 50 · Transparencia",
  "Other questions": "Otras preguntas",
  "Select all that apply": "Seleccione todas las que correspondan",
  "Cannot be combined with other answers": "No se puede combinar con otras respuestas",
  "Shown when": "Se muestra si",
  "Shown depending on earlier answers": "Se muestra según las respuestas anteriores",
  "Explain why you are changing the computed classification (min. 10 characters)":
    "Explique por qué cambia la clasificación calculada (mín. 10 caracteres)",
  "High-risk AI system": "Sistema de IA de alto riesgo",
  "Intake risk score": "Puntuación de riesgo del formulario de admisión",
  "Justification must be at least 10 characters":
    "La justificación debe tener al menos 10 caracteres",
  "No specific EU AI Act obligations apply beyond AI literacy.":
    "No se aplican obligaciones específicas del Reglamento de IA de la UE más allá de la alfabetización en materia de IA.",
  "Obligations": "Obligaciones",
  "Outside the EU AI Act": "Fuera del Reglamento de IA de la UE",
  "Justification is required when overriding the intake risk score.":
    "Se requiere una justificación para anular la puntuación de riesgo del formulario de admisión.",
  "Review the intake risk score, EU AI Act classification and entity data before approving or rejecting":
    "Revise la puntuación de riesgo del formulario de admisión, la clasificación según el Reglamento de IA de la UE y los datos de la entidad antes de aprobar o rechazar",
  "Review the intake risk score and entity data before approving or rejecting":
    "Revise la puntuación de riesgo del formulario de admisión y los datos de la entidad antes de aprobar o rechazar",
  "Research and development systems not placed on the market or used are outside the EU AI Act.":
    "Los sistemas de investigación y desarrollo que no se introducen en el mercado ni se utilizan quedan fuera del Reglamento de IA de la UE.",
  "Role:": "Rol:",
  "Submitters answer the EU AI Act risk questionnaire before the form's questions. Reviewers see the result, and it becomes the use case's risk classification on approval.":
    "Los remitentes responden al cuestionario de riesgos del Reglamento de IA de la UE antes de las preguntas del formulario. Los revisores ven el resultado, que se convierte en la clasificación de riesgos del caso de uso al aprobarlo.",
  "The system falls under a prohibited practice in Article 5.":
    "El sistema constituye una práctica prohibida en virtud del artículo 5.",
  "This system has transparency obligations under Article 50.":
    "Este sistema está sujeto a las obligaciones de transparencia del artículo 50.",
  "This system is high risk and must meet the EU AI Act requirements for high-risk systems.":
    "Este sistema es de alto riesgo y debe cumplir los requisitos del Reglamento de IA de la UE para los sistemas de alto riesgo.",
  "Turning this on unmaps the questions that set the AI risk classification and the high-risk role. They stay on the form; delete them so submitters are not asked twice.":
    "Al activarlo se elimina la asignación de las preguntas que establecen la clasificación de riesgo de IA y el rol de alto riesgo. Permanecen en el formulario; elimínelas para que no se pregunte dos veces a los solicitantes.",
  "Updated since submission": "Actualizado desde el envío",
  "Why": "Por qué",
  "This use case is waiting for approval. You can read this overview, but the other tabs stay disabled until the request is approved or rejected, and the frameworks picked at creation are added only once it is approved. Follow the request under Approval requests in the header.":
    "Este caso de uso está esperando aprobación. Puede leer esta vista general, pero las demás pestañas permanecen deshabilitadas hasta que la solicitud se apruebe o se rechace, y los marcos elegidos al crearlo solo se añaden una vez aprobado. Siga la solicitud en Solicitudes de aprobación en la cabecera.",
  "This use case was rejected, so it can no longer be used. The tabs stay disabled and the frameworks picked at creation were never added. See the rejection comment under Approval requests in the header.":
    "Este caso de uso fue rechazado, por lo que ya no se puede usar. Las pestañas permanecen deshabilitadas y los marcos elegidos al crearlo nunca se añadieron. Consulte el comentario de rechazo en Solicitudes de aprobación en la cabecera.",
  "Back to use cases": "Volver a los casos de uso",
  "CE marking": "Marcado CE",
  "Delete this use case?": "¿Eliminar este caso de uso?",
  "This deletes the use case, its framework progress and its files. Its risks stay in the risk register but are no longer linked to it. This cannot be undone.":
    "Esto elimina el caso de uso, su progreso en los marcos y sus archivos. Sus riesgos permanecen en el registro de riesgos, pero ya no están vinculados a él. Esta acción no se puede deshacer.",
  "EU AI Act completion status": "Estado de finalización del EU AI Act",
  "EU AI Act (organization) completion status":
    "Estado de finalización del EU AI Act (organización)",
  "Applies when the EU AI Act is added. This tab stays because it holds saved work.":
    "Se aplica cuando se añade el EU AI Act. Esta pestaña se mantiene porque contiene trabajo guardado.",
  "Add EU AI Act": "Añadir EU AI Act",
  "Applies when the EU AI Act is added.": "Se aplica cuando se añade el EU AI Act.",
  "Applies to use cases with the EU AI Act. This tab stays because it holds saved work.":
    "Se aplica a los casos de uso con el EU AI Act. Esta pestaña se mantiene porque contiene trabajo guardado.",
  "Applies to use cases with the EU AI Act.": "Se aplica a los casos de uso con el EU AI Act.",
  "ISO 42001 completion status": "Estado de finalización de ISO 42001",
  "Framework not found or could not be removed from the use case":
    "Marco no encontrado o no se pudo quitar del caso de uso",
  "General risk": "Riesgo general",
  "Governance status, risks, frameworks and activity for this use case.":
    "Estado de gobernanza, riesgos, marcos y actividad de este caso de uso.",
  "This use case could not be loaded. It may have been deleted, you may not have access to it, or the connection failed.":
    "No se pudo cargar este caso de uso. Puede que se haya eliminado, que no tenga acceso a él o que la conexión haya fallado.",
  "Use case details": "Detalles del caso de uso",
  "Use case updated successfully": "Caso de uso actualizado correctamente",
  "Use case deleted successfully.": "Caso de uso eliminado correctamente.",
  "View use case": "Ver caso de uso",
  "No use cases match your search or filters.":
    "Ningún caso de uso coincide con su búsqueda o filtros.",
  "Defaults for new use cases": "Valores predeterminados para nuevos casos de uso",
  "New use cases start with this region and these frameworks. People can change them on each use case.":
    "Los nuevos casos de uso empiezan con esta región y estos marcos. Se pueden cambiar en cada caso de uso.",
  "No default frameworks": "Sin marcos predeterminados",
  "Save use case defaults": "Guardar valores predeterminados",
  "Use case defaults saved": "Valores predeterminados de casos de uso guardados",
  "Failed to save use case defaults":
    "No se pudieron guardar los valores predeterminados de los casos de uso",
  "RACI": "RACI",
  "RACI matrix": "Matriz RACI",
  "Add person": "Añadir persona",
  "Give someone in your organization a role on this use case.":
    "Asigne a alguien de su organización un rol en este caso de uso.",
  "No one has a RACI role on this use case yet.":
    "Nadie tiene todavía un rol RACI en este caso de uso.",
  "Person": "Persona",
  "Select a person": "Seleccionar una persona",
  "The RACI matrix could not be loaded.": "No se pudo cargar la matriz RACI.",
  "The role change could not be saved. Please try again.":
    "No se pudo guardar el cambio de rol. Inténtelo de nuevo.",
  "Who is responsible, accountable, consulted and informed":
    "Quién es responsable, rinde cuentas, es consultado y es informado",
  "Responsible": "Responsable",
  "Accountable": "Rinde cuentas",
  "Consulted": "Consultado",
  "Informed": "Informado",
  "Responsible: does the work": "Responsable: realiza el trabajo",
  "Accountable: answers for the outcome": "Rinde cuentas: responde por el resultado",
  "Consulted: gives input before decisions":
    "Consultado: aporta su opinión antes de las decisiones",
  "Informed: kept up to date": "Informado: se le mantiene al día",
  "Owner of this use case": "Propietario de este caso de uso",
  "Team member of this use case": "Miembro del equipo de este caso de uso",
  "Approver in this use case's approval workflow":
    "Aprobador en el flujo de aprobación de este caso de uso",
  "Assigned to an open task linked to this use case":
    "Asignado a una tarea abierta vinculada a este caso de uso",
  "Added manually": "Añadido manualmente",
  "No one is accountable for this use case yet. Give one person the A role.":
    "Todavía nadie rinde cuentas de este caso de uso. Asigne el rol A a una persona.",
  "More than one person is accountable for this use case. Keep one person in the A role where you can.":
    "Más de una persona rinde cuentas de este caso de uso. Siempre que pueda, mantenga a una sola persona en el rol A.",
  "Everyone is already in this matrix": "Todos están ya en esta matriz",
  "Loading people...": "Cargando personas...",
  "People could not be loaded.": "No se pudieron cargar las personas.",
  "No people found.": "No se encontraron personas.",
  "Checking linked risks...": "Comprobando los riesgos vinculados...",
  "Risks linked only to this use case may become visible to everyone in the organization.":
    "Los riesgos vinculados solo a este caso de uso pueden quedar visibles para todos en la organización.",
  "Your role does not allow archiving risks.": "Su rol no permite archivar riesgos.",
  "The use case could not be deleted. Nothing was changed. Try again.":
    "No se pudo eliminar el caso de uso. No se ha cambiado nada. Inténtelo de nuevo.",
  "Hide risk names": "Ocultar los nombres de los riesgos",
  "Show risk names": "Mostrar los nombres de los riesgos",
  "Archive this risk": "Archivar este riesgo",
  "Archive these risks": "Archivar estos riesgos",
  "Keep it visible to everyone": "Mantenerlo visible para todos",
  "Keep them visible to everyone": "Mantenerlos visibles para todos",
  "To keep it private, cancel and link it to another use case first.":
    "Para que siga siendo privado, cancele y vincúlelo primero a otro caso de uso.",
  "To keep them private, cancel and link them to another use case first.":
    "Para que sigan siendo privados, cancele y vincúlelos primero a otro caso de uso.",
  "{count} risk is linked only to this use case. After you delete it, everyone in the organization can see it.":
    "{count} riesgo está vinculado solo a este caso de uso. Después de eliminarlo, todos en la organización podrán verlo.",
  "{count} risks are linked only to this use case. After you delete it, everyone in the organization can see them.":
    "{count} riesgos están vinculados solo a este caso de uso. Después de eliminarlo, todos en la organización podrán verlos.",
  "Delete this calculation": "Eliminar este cálculo",
  "Delete this calculation?": "¿Eliminar este cálculo?",
  "Reports use public results only. Your private result stays out of them unless you select Public and calculate again, which shares it with everyone in your organization.":
    "Los informes solo usan resultados públicos. Su resultado privado no aparece en ellos salvo que seleccione Público y vuelva a calcular, lo que lo comparte con toda su organización.",
  "Only you can see this calculation": "Solo usted ve este cálculo",
  "Could not delete the calculation": "No se pudo eliminar el cálculo",
  "Public results and your private ones": "Resultados públicos y sus resultados privados",
  "Results everyone in your organization can see": "Resultados que ve toda su organización",
  "Results only you can see": "Resultados que solo usted ve",
  "Public results and your private ones. Calculating now keeps each result's visibility, and a new result is public.":
    "Resultados públicos y sus resultados privados. Calcular ahora mantiene la visibilidad de cada resultado, y un resultado nuevo es público.",
  "Results everyone in your organization can see. Calculating now shares the result.":
    "Resultados que ve toda su organización. Calcular ahora comparte el resultado.",
  "Results only you can see. Calculating now keeps the result to yourself.":
    "Resultados que solo usted ve. Calcular ahora guarda el resultado para usted.",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system): {done}/{total} requirements done, {answered}/{questions} questions answered":
    "Obligaciones de toda la organización (prácticas prohibidas, alfabetización en IA, sistema de gestión de la calidad): {done}/{total} requisitos completados, {answered}/{questions} preguntas respondidas",
  "Organization-wide obligations (prohibited practices, AI literacy, quality management system) are tracked once for the organization on the Frameworks page by your Admins.":
    "Sus administradores gestionan las obligaciones de toda la organización (prácticas prohibidas, alfabetización en IA, sistema de gestión de la calidad) una sola vez para la organización, en la página Marcos.",
  "Checking this use case's analyzed files for evidence that matches this framework's requirements.":
    "Buscando en los archivos analizados de este caso de uso evidencias que coincidan con los requisitos de este marco.",
  "Add an LLM key in Settings to get evidence suggestions.":
    "Añada una clave LLM en Configuración para recibir sugerencias de evidencias.",
  "1 file isn't analyzed yet, so it wasn't checked.":
    "1 archivo aún no se ha analizado, así que no se revisó.",
  "{n} files aren't analyzed yet, so they weren't checked.":
    "{n} archivos aún no se han analizado, así que no se revisaron.",
  "1 analyzed file still needs to be checked against this framework.":
    "1 archivo analizado aún debe compararse con este marco.",
  "{n} analyzed files still need to be checked against this framework.":
    "{n} archivos analizados aún deben compararse con este marco.",
  "Analyze and match": "Analizar y asociar",
  "Could not start the analysis. Try again.": "No se pudo iniciar el análisis. Inténtelo de nuevo.",
  "Suggested evidence: {file} (AI match, {score}%)":
    "Evidencia sugerida: {file} (coincidencia de IA, {score} %)",
  "Could not save this decision. Try again.":
    "No se pudo guardar esta decisión. Inténtelo de nuevo.",
  "Could not check the files. Try again.":
    "No se pudieron revisar los archivos. Inténtelo de nuevo.",
  "Adding a framework checks this use case's analyzed files for matching evidence. This uses your organization's LLM key, up to {n} model calls.":
    "Añadir un marco busca evidencias coincidentes en los archivos analizados de este caso de uso. Esto usa la clave LLM de su organización, hasta {n} llamadas al modelo.",
  "You can turn this off in Settings.": "Puede desactivarlo en Configuración.",

  // Risks of linked models and vendors (use case risks tab)
  "Risks from linked models and vendors": "Riesgos de los modelos y proveedores vinculados",
  "Shown because these models and vendors are linked to this use case. Edit them on the Model inventory and Vendors pages.":
    "Se muestran porque estos modelos y proveedores están vinculados a este caso de uso. Edítelos en las páginas Inventario de modelos y Proveedores.",
  "The risks of linked models and vendors couldn't be loaded.":
    "No se pudieron cargar los riesgos de los modelos y proveedores vinculados.",
  "No risks on the models and vendors linked to this use case.":
    "Los modelos y proveedores vinculados a este caso de uso no tienen riesgos.",
  "Origin": "Origen",
  "From model:": "Del modelo:",
  "From vendor:": "Del proveedor:",
  "Linked to:": "Vinculado a:",
};
