// Intake form builder logic overview strings for de, fr and es. English is the key.
// Run `npm run i18n:build` after a change. Numbers and field names stay outside these
// strings, so sentences around them are split into parts.

export const de: Record<string, string> = {
  "Other problems": "Weitere Probleme",
  "missing field": "fehlendes Feld",
  "Scores less than": "Bewertungen weniger als",
  "points from": "Punkte von",
  "of regular review approvals by reviewers who are not expert reviewers are picked at random for a second review by an expert reviewer.":
    "der regulären Genehmigungen durch Prüfer, die keine Expertenprüfer sind, werden zufällig für eine zweite Prüfung durch einen Expertenprüfer ausgewählt.",
  "Logic": "Logik",
  "What each rule and formula reads. Click a row to edit it.":
    "Was jede Regel und Formel liest. Klicken Sie auf eine Zeile, um sie zu bearbeiten.",
  "Calculated values": "Berechnete Werte",
  "No calculated values yet. Add a calculated field from the Advanced section.":
    "Noch keine berechneten Werte. Fügen Sie ein berechnetes Feld aus dem Bereich Erweitert hinzu.",
  "No formula yet": "Noch keine Formel",
  "Conditional fields": "Bedingte Felder",
  "No conditional fields yet.": "Noch keine bedingten Felder.",
  "Feeds": "Fließt ein in",
  "Reviewer assignment": "Prüferzuweisung",
  "Reviewer assignment is off. Turn it on in Form settings.":
    "Die Prüferzuweisung ist aus. Schalten Sie sie in den Formulareinstellungen ein.",
  "Prohibited practices go to expert reviewers.": "Verbotene Praktiken gehen an Expertenprüfer.",
  "Submissions without a score go to expert reviewers.":
    "Einreichungen ohne Bewertung gehen an Expertenprüfer.",
  "or more go to expert reviewers.": "oder mehr gehen an Expertenprüfer.",
  "Other submissions go to regular reviewers.": "Andere Einreichungen gehen an reguläre Prüfer.",
  "Expert reviewers:": "Expertenprüfer:",
  "Regular reviewers:": "Reguläre Prüfer:",
  // Routing number tooltips
  "About the threshold": "Über den Schwellenwert",
  "About the close-call margin": "Über die Spanne für Grenzfälle",
  "About the second review share": "Über den Anteil der Zweitprüfungen",
  "Scores at or above the threshold go to expert reviewers. Lower scores go to regular reviewers, unless they are within the close-call margin.":
    "Werte ab dem Schwellenwert gehen an Expertenprüfer. Niedrigere Werte gehen an reguläre Prüfer, außer sie liegen innerhalb der Spanne für Grenzfälle.",
  "Scores below the threshold by less than this margin also go to expert reviewers.":
    "Werte, die weniger als diese Spanne unter dem Schwellenwert liegen, gehen ebenfalls an Expertenprüfer.",
  "Approvals in the regular lane by anyone who isn't an expert reviewer are picked at random at this rate for a second review. Rejections aren't picked.":
    "Genehmigungen in der regulären Spur von Personen, die keine Expertenprüfer sind, werden mit dieser Rate zufällig für eine Zweitprüfung ausgewählt. Ablehnungen werden nicht ausgewählt.",
  "Risk scores run from 0 to 100": "Risikowerte reichen von 0 bis 100",
  "Prohibited practices always go to expert reviewers. So do submissions that have no score or whose AI scoring failed.":
    "Verbotene Praktiken gehen immer an Expertenprüfer. Das gilt auch für Einreichungen ohne Wert oder mit fehlgeschlagener KI-Bewertung.",
  // Intake questions mapped to custom fields (#5262)
  "This custom field no longer exists": "Dieses benutzerdefinierte Feld existiert nicht mehr",
  "This custom field's type does not match this question":
    "Der Typ dieses benutzerdefinierten Felds passt nicht zu dieser Frage",
  "Some questions map to custom fields that no longer exist or no longer match them. Fix them before publishing.":
    "Einige Fragen sind benutzerdefinierten Feldern zugeordnet, die nicht mehr existieren oder nicht mehr zu ihnen passen. Beheben Sie das vor dem Veröffentlichen.",
  "Some options of this question are not options of this custom field":
    "Einige Optionen dieser Frage sind keine Optionen dieses benutzerdefinierten Felds",
  "Custom field options do not match": "Optionen des benutzerdefinierten Felds passen nicht",
  "Custom field problems (blocks publishing):":
    "Probleme mit benutzerdefinierten Feldern (blockiert die Veröffentlichung):",
  "Custom field no longer exists": "Benutzerdefiniertes Feld existiert nicht mehr",
  "Custom field type does not match": "Typ des benutzerdefinierten Felds passt nicht",
  "Filled from the answers when you approve.":
    "Wird bei der Genehmigung aus den Antworten befüllt.",
  "Will not be saved:": "Wird nicht gespeichert:",
  "Approved. 1 custom field value was not saved: {fields}":
    "Genehmigt. 1 Wert eines benutzerdefinierten Felds wurde nicht gespeichert: {fields}",
  "Approved. {count} custom field values were not saved: {fields}":
    "Genehmigt. {count} Werte benutzerdefinierter Felder wurden nicht gespeichert: {fields}",
};

export const fr: Record<string, string> = {
  "Other problems": "Autres problèmes",
  "missing field": "champ manquant",
  "Scores less than": "Les scores à moins de",
  "points from": "points de",
  "of regular review approvals by reviewers who are not expert reviewers are picked at random for a second review by an expert reviewer.":
    "des approbations en revue habituelle par des réviseurs qui ne sont pas experts sont tirées au hasard pour une deuxième revue par un réviseur expert.",
  "Logic": "Logique",
  "What each rule and formula reads. Click a row to edit it.":
    "Ce que lit chaque règle et chaque formule. Cliquez sur une ligne pour la modifier.",
  "Calculated values": "Valeurs calculées",
  "No calculated values yet. Add a calculated field from the Advanced section.":
    "Aucune valeur calculée pour le moment. Ajoutez un champ calculé depuis la section Avancé.",
  "No formula yet": "Pas encore de formule",
  "Conditional fields": "Champs conditionnels",
  "No conditional fields yet.": "Aucun champ conditionnel pour le moment.",
  "Feeds": "Alimente",
  "Reviewer assignment": "Attribution des réviseurs",
  "Reviewer assignment is off. Turn it on in Form settings.":
    "L'attribution des réviseurs est désactivée. Activez-la dans les paramètres du formulaire.",
  "Prohibited practices go to expert reviewers.":
    "Les pratiques interdites vont aux réviseurs experts.",
  "Submissions without a score go to expert reviewers.":
    "Les soumissions sans score vont aux réviseurs experts.",
  "or more go to expert reviewers.": "ou plus vont aux réviseurs experts.",
  "Other submissions go to regular reviewers.":
    "Les autres soumissions vont aux réviseurs habituels.",
  "Expert reviewers:": "Réviseurs experts :",
  "Regular reviewers:": "Réviseurs habituels :",
  // Routing number tooltips
  "About the threshold": "À propos du seuil",
  "About the close-call margin": "À propos de la marge des cas limites",
  "About the second review share": "À propos de la part de seconds examens",
  "Scores at or above the threshold go to expert reviewers. Lower scores go to regular reviewers, unless they are within the close-call margin.":
    "Les scores égaux ou supérieurs au seuil vont aux réviseurs experts. Les scores inférieurs vont aux réviseurs habituels, sauf s'ils sont dans la marge des cas limites.",
  "Scores below the threshold by less than this margin also go to expert reviewers.":
    "Les scores inférieurs au seuil de moins que cette marge vont aussi aux réviseurs experts.",
  "Approvals in the regular lane by anyone who isn't an expert reviewer are picked at random at this rate for a second review. Rejections aren't picked.":
    "Les approbations du circuit habituel faites par une personne qui n'est pas réviseur expert sont tirées au hasard à ce taux pour un second examen. Les refus ne sont pas tirés.",
  "Risk scores run from 0 to 100": "Les scores de risque vont de 0 à 100",
  "Prohibited practices always go to expert reviewers. So do submissions that have no score or whose AI scoring failed.":
    "Les pratiques interdites vont toujours aux réviseurs experts. Les soumissions sans score ou dont l'évaluation par IA a échoué aussi.",
  // Intake questions mapped to custom fields (#5262)
  "This custom field no longer exists": "Ce champ personnalisé n'existe plus",
  "This custom field's type does not match this question":
    "Le type de ce champ personnalisé ne correspond pas à cette question",
  "Some questions map to custom fields that no longer exist or no longer match them. Fix them before publishing.":
    "Certaines questions sont associées à des champs personnalisés qui n'existent plus ou qui ne leur correspondent plus. Corrigez-les avant de publier.",
  "Some options of this question are not options of this custom field":
    "Certaines options de cette question ne sont pas des options de ce champ personnalisé",
  "Custom field options do not match": "Les options du champ personnalisé ne correspondent pas",
  "Custom field problems (blocks publishing):":
    "Problèmes de champs personnalisés (bloque la publication) :",
  "Custom field no longer exists": "Le champ personnalisé n'existe plus",
  "Custom field type does not match": "Le type du champ personnalisé ne correspond pas",
  "Filled from the answers when you approve.":
    "Rempli à partir des réponses lors de l'approbation.",
  "Will not be saved:": "Ne sera pas enregistré :",
  "Approved. 1 custom field value was not saved: {fields}":
    "Approuvé. 1 valeur de champ personnalisé n'a pas été enregistrée : {fields}",
  "Approved. {count} custom field values were not saved: {fields}":
    "Approuvé. {count} valeurs de champs personnalisés n'ont pas été enregistrées : {fields}",
};

export const es: Record<string, string> = {
  "Other problems": "Otros problemas",
  "missing field": "campo faltante",
  "Scores less than": "Las puntuaciones a menos de",
  "points from": "puntos de",
  "of regular review approvals by reviewers who are not expert reviewers are picked at random for a second review by an expert reviewer.":
    "de las aprobaciones en revisión habitual hechas por revisores que no son expertos se eligen al azar para una segunda revisión de un revisor experto.",
  "Logic": "Lógica",
  "What each rule and formula reads. Click a row to edit it.":
    "Lo que lee cada regla y fórmula. Haga clic en una fila para editarla.",
  "Calculated values": "Valores calculados",
  "No calculated values yet. Add a calculated field from the Advanced section.":
    "Aún no hay valores calculados. Agregue un campo calculado desde la sección Avanzado.",
  "No formula yet": "Aún no hay fórmula",
  "Conditional fields": "Campos condicionales",
  "No conditional fields yet.": "Aún no hay campos condicionales.",
  "Feeds": "Alimenta",
  "Reviewer assignment": "Asignación de revisores",
  "Reviewer assignment is off. Turn it on in Form settings.":
    "La asignación de revisores está desactivada. Actívela en la configuración del formulario.",
  "Prohibited practices go to expert reviewers.":
    "Las prácticas prohibidas pasan a los revisores expertos.",
  "Submissions without a score go to expert reviewers.":
    "Los envíos sin puntuación pasan a los revisores expertos.",
  "or more go to expert reviewers.": "o más pasan a los revisores expertos.",
  "Other submissions go to regular reviewers.":
    "Los demás envíos pasan a los revisores habituales.",
  "Expert reviewers:": "Revisores expertos:",
  "Regular reviewers:": "Revisores habituales:",
  // Routing number tooltips
  "About the threshold": "Acerca del umbral",
  "About the close-call margin": "Acerca del margen de casos límite",
  "About the second review share": "Acerca de la proporción de segundas revisiones",
  "Scores at or above the threshold go to expert reviewers. Lower scores go to regular reviewers, unless they are within the close-call margin.":
    "Las puntuaciones iguales o superiores al umbral pasan a los revisores expertos. Las inferiores pasan a los revisores habituales, salvo que estén dentro del margen de casos límite.",
  "Scores below the threshold by less than this margin also go to expert reviewers.":
    "Las puntuaciones inferiores al umbral por menos que este margen también pasan a los revisores expertos.",
  "Approvals in the regular lane by anyone who isn't an expert reviewer are picked at random at this rate for a second review. Rejections aren't picked.":
    "Las aprobaciones del circuito habitual hechas por alguien que no es revisor experto se eligen al azar con esta tasa para una segunda revisión. Los rechazos no se eligen.",
  "Risk scores run from 0 to 100": "Las puntuaciones de riesgo van de 0 a 100",
  "Prohibited practices always go to expert reviewers. So do submissions that have no score or whose AI scoring failed.":
    "Las prácticas prohibidas siempre pasan a los revisores expertos. También los envíos sin puntuación o cuya evaluación por IA falló.",
  // Intake questions mapped to custom fields (#5262)
  "This custom field no longer exists": "Este campo personalizado ya no existe",
  "This custom field's type does not match this question":
    "El tipo de este campo personalizado no coincide con esta pregunta",
  "Some questions map to custom fields that no longer exist or no longer match them. Fix them before publishing.":
    "Algunas preguntas están asignadas a campos personalizados que ya no existen o que ya no coinciden con ellas. Corríjalas antes de publicar.",
  "Some options of this question are not options of this custom field":
    "Algunas opciones de esta pregunta no son opciones de este campo personalizado",
  "Custom field options do not match": "Las opciones del campo personalizado no coinciden",
  "Custom field problems (blocks publishing):":
    "Problemas de campos personalizados (bloquea la publicación):",
  "Custom field no longer exists": "El campo personalizado ya no existe",
  "Custom field type does not match": "El tipo del campo personalizado no coincide",
  "Filled from the answers when you approve.": "Se rellena con las respuestas al aprobar.",
  "Will not be saved:": "No se guardará:",
  "Approved. 1 custom field value was not saved: {fields}":
    "Aprobado. No se guardó 1 valor de campo personalizado: {fields}",
  "Approved. {count} custom field values were not saved: {fields}":
    "Aprobado. No se guardaron {count} valores de campos personalizados: {fields}",
};
