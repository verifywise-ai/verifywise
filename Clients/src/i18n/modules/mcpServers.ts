// MCP server authentication and tool review strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "OAuth (client credentials)": "OAuth (Client Credentials)",
  "AWS IAM": "AWS IAM",
  "Client ID": "Client-ID",
  "Client secret": "Client-Secret",
  "Scope (optional)": "Scope (optional)",
  "Token URL": "Token-URL",
  "Find token URL": "Token-URL suchen",
  "Finding token URL...": "Token-URL wird gesucht...",
  "Found at {host}. Check this is your identity provider before saving.":
    "Gefunden unter {host}. Prüfen Sie vor dem Speichern, ob dies Ihr Identitätsanbieter ist.",
  "Advanced": "Erweitert",
  "Client authentication": "Client-Authentifizierung",
  "Keep current setting": "Aktuelle Einstellung beibehalten",
  "Basic (header)": "Basic (Header)",
  "In request body": "Im Anfrage-Body",
  "Resource (optional)": "Ressource (optional)",
  "Region": "Region",
  "Access key ID": "Zugriffsschlüssel-ID",
  "Secret access key": "Geheimer Zugriffsschlüssel",
  "Use the long-term access key of an IAM user with the AWSMCPSignInOAuthAccessPolicy policy. Tool calls run with that user's permissions.":
    "Verwenden Sie den langfristigen Zugriffsschlüssel eines IAM-Benutzers mit der Richtlinie AWSMCPSignInOAuthAccessPolicy. Tool-Aufrufe laufen mit den Berechtigungen dieses Benutzers.",
  "Current secret: {hint}. Leave blank to keep it.":
    "Aktuelles Geheimnis: {hint}. Leer lassen, um es beizubehalten.",
  "Current key: {hint}. Leave blank to keep it.":
    "Aktueller Schlüssel: {hint}. Leer lassen, um ihn beizubehalten.",
  "Enter the server URL first": "Geben Sie zuerst die Server-URL ein",
  "Could not find the token URL": "Die Token-URL konnte nicht gefunden werden",
  "New": "Neu",
  "Accepted at upgrade": "Beim Upgrade übernommen",
  "This tool was already in use when definition checks were turned on. Nobody reviewed its definition.":
    "Dieses Tool wurde bereits verwendet, als die Definitionsprüfungen eingeschaltet wurden. Niemand hat seine Definition geprüft.",
  "Changed, running": "Geändert, aktiv",
  "Removed": "Entfernt",
  "Not recorded before": "Zuvor nicht erfasst",
  "Offered": "Angeboten",
  "Annotations": "Annotationen",
  "{count} tool needs review": "{count} Tool muss geprüft werden",
  "{count} tools need review": "{count} Tools müssen geprüft werden",
  "{state}, review {tool}": "{state}, {tool} prüfen",
  "Agents still get the approved version": "Agenten erhalten weiterhin die genehmigte Version",
  "This definition was rejected": "Diese Definition wurde abgelehnt",
  "The offered definition is not available. Reload the page.":
    "Die angebotene Definition ist nicht verfügbar. Laden Sie die Seite neu.",
  "The schema changed outside the list of parameters":
    "Das Schema hat sich außerhalb der Parameterliste geändert",
  "Show raw schema": "Rohschema anzeigen",
  "Hide raw schema": "Rohschema ausblenden",
  "Approve anyway": "Trotzdem genehmigen",
  "Approve all": "Alle genehmigen",
  "Approve all definitions": "Alle Definitionen genehmigen",
  "Approve what {server} offers now for each tool below.":
    "Genehmigen Sie, was {server} jetzt für jedes Tool unten anbietet.",
  "Each tool keeps its risk level and approval setting.":
    "Jedes Tool behält seine Risikostufe und Genehmigungseinstellung.",
  "Definition approved: {tool}": "Definition genehmigt: {tool}",
  "Definition rejected: {tool}": "Definition abgelehnt: {tool}",
  "Definitions approved": "Definitionen genehmigt",
  "The definition changed. Reload and review it again":
    "Die Definition hat sich geändert. Laden Sie neu und prüfen Sie sie erneut",
  "Failed to approve the definitions": "Die Definitionen konnten nicht genehmigt werden",
  "Could not approve {tool}": "{tool} konnte nicht genehmigt werden",
  "Could not reject {tool}": "{tool} konnte nicht abgelehnt werden",
  "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.":
    "Die Definition des Servers unterscheidet sich von der genehmigten auf eine Weise, die dieser Bildschirm nicht zeigen kann. Die beiden Versionen können identisch aussehen, auch im Rohtext. Das passiert bei der Schreibweise von Zahlen, etwa 1 und 1.0. Lehnen Sie sie ab, es sei denn, Sie vertrauen diesem Server.",
  "Server approved. Its tools could not be read: {error}. Run Discover tools to try again.":
    "Server genehmigt. Seine Tools konnten nicht gelesen werden: {error}. Führen Sie „Tools entdecken“ aus, um es erneut zu versuchen.",
  "and {count} more parameter, see the raw text": "und {count} weiterer Parameter, siehe Rohtext",
  "and {count} more parameters, see the raw text": "und {count} weitere Parameter, siehe Rohtext",
  "{count} lines, scroll to read all": "{count} Zeilen, zum vollständigen Lesen scrollen",
  "When a tool changes": "Wenn sich ein Tool ändert",
  "Hold the tool until it is approved": "Tool bis zur Genehmigung zurückhalten",
  "Alert and keep the approved version": "Benachrichtigen und die genehmigte Version beibehalten",
  "New tools always wait for approval.": "Neue Tools warten immer auf eine Genehmigung.",
  "Changed tools keep running on the approved version until you review them. After you reject a change, the tool is held on every later change until you approve one.":
    "Geänderte Tools laufen mit der genehmigten Version weiter, bis Sie sie prüfen. Nachdem Sie eine Änderung abgelehnt haben, wird das Tool bei jeder weiteren Änderung zurückgehalten, bis Sie eine genehmigen.",
  "Alert only": "Nur Benachrichtigung",
  "{count} to review": "{count} zu prüfen",
  "Tools checked {time}": "Tools geprüft: {time}",
  "Never checked": "Nie geprüft",
  "Run Discover tools to approve this server's tools":
    "Führen Sie „Tools entdecken“ aus, um die Tools dieses Servers zu genehmigen",
  "This schema has content outside the parameter list. Read the raw schema below.":
    "Dieses Schema enthält Inhalte außerhalb der Parameterliste. Lesen Sie das Rohschema unten.",
  "Waiting for an Admin to run Discover tools": "Ein Admin muss zuerst „Tools entdecken“ ausführen",
  "Would have been blocked: tool definition not approved":
    "Wäre blockiert worden: Tool-Definition nicht genehmigt",
  "New tool": "Neues Tool",
  "Tool changed": "Tool geändert",
  "Tool restored": "Tool wiederhergestellt",
  "Tool approved": "Tool genehmigt",
  "Tool rejected": "Tool abgelehnt",
  "Tool removed": "Tool entfernt",
};

export const fr: Record<string, string> = {
  "OAuth (client credentials)": "OAuth (identifiants client)",
  "AWS IAM": "AWS IAM",
  "Client ID": "ID client",
  "Client secret": "Secret client",
  "Scope (optional)": "Scope (facultatif)",
  "Token URL": "URL du jeton",
  "Find token URL": "Trouver l'URL du jeton",
  "Finding token URL...": "Recherche de l'URL du jeton...",
  "Found at {host}. Check this is your identity provider before saving.":
    "Trouvée sur {host}. Vérifiez qu'il s'agit bien de votre fournisseur d'identité avant d'enregistrer.",
  "Advanced": "Avancé",
  "Client authentication": "Authentification du client",
  "Keep current setting": "Conserver le réglage actuel",
  "Basic (header)": "Basic (en-tête)",
  "In request body": "Dans le corps de la requête",
  "Resource (optional)": "Ressource (facultatif)",
  "Region": "Région",
  "Access key ID": "ID de clé d'accès",
  "Secret access key": "Clé d'accès secrète",
  "Use the long-term access key of an IAM user with the AWSMCPSignInOAuthAccessPolicy policy. Tool calls run with that user's permissions.":
    "Utilisez la clé d'accès à long terme d'un utilisateur IAM disposant de la stratégie AWSMCPSignInOAuthAccessPolicy. Les appels d'outils s'exécutent avec les autorisations de cet utilisateur.",
  "Current secret: {hint}. Leave blank to keep it.":
    "Secret actuel : {hint}. Laissez vide pour le conserver.",
  "Current key: {hint}. Leave blank to keep it.":
    "Clé actuelle : {hint}. Laissez vide pour la conserver.",
  "Enter the server URL first": "Saisissez d'abord l'URL du serveur",
  "Could not find the token URL": "Impossible de trouver l'URL du jeton",
  "New": "Nouveau",
  "Accepted at upgrade": "Accepté lors de la mise à niveau",
  "This tool was already in use when definition checks were turned on. Nobody reviewed its definition.":
    "Cet outil était déjà utilisé lorsque les vérifications des définitions ont été activées. Personne n'a examiné sa définition.",
  "Changed, running": "Modifié, en service",
  "Removed": "Supprimé",
  "Not recorded before": "Non enregistré auparavant",
  "Offered": "Proposé",
  "Annotations": "Annotations",
  "{count} tool needs review": "{count} outil à examiner",
  "{count} tools need review": "{count} outils à examiner",
  "{state}, review {tool}": "{state}, examiner {tool}",
  "Agents still get the approved version": "Les agents reçoivent toujours la version approuvée",
  "This definition was rejected": "Cette définition a été rejetée",
  "The offered definition is not available. Reload the page.":
    "La définition proposée n'est pas disponible. Rechargez la page.",
  "The schema changed outside the list of parameters":
    "Le schéma a changé en dehors de la liste des paramètres",
  "Show raw schema": "Afficher le schéma brut",
  "Hide raw schema": "Masquer le schéma brut",
  "Approve anyway": "Approuver quand même",
  "Approve all": "Tout approuver",
  "Approve all definitions": "Approuver toutes les définitions",
  "Approve what {server} offers now for each tool below.":
    "Approuvez ce que {server} propose maintenant pour chaque outil ci-dessous.",
  "Each tool keeps its risk level and approval setting.":
    "Chaque outil conserve son niveau de risque et son réglage d'approbation.",
  "Definition approved: {tool}": "Définition approuvée : {tool}",
  "Definition rejected: {tool}": "Définition rejetée : {tool}",
  "Definitions approved": "Définitions approuvées",
  "The definition changed. Reload and review it again":
    "La définition a changé. Rechargez et examinez-la à nouveau",
  "Failed to approve the definitions": "Impossible d'approuver les définitions",
  "Could not approve {tool}": "Impossible d'approuver {tool}",
  "Could not reject {tool}": "Impossible de rejeter {tool}",
  "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.":
    "La définition du serveur diffère de celle approuvée d'une manière que cet écran ne peut pas montrer. Les deux versions peuvent sembler identiques, texte brut compris. Cela arrive avec l'écriture des nombres, comme 1 et 1.0. Rejetez-la, sauf si vous faites confiance à ce serveur.",
  "Server approved. Its tools could not be read: {error}. Run Discover tools to try again.":
    "Serveur approuvé. Ses outils n'ont pas pu être lus : {error}. Lancez « Découvrir des outils » pour réessayer.",
  "and {count} more parameter, see the raw text": "et {count} autre paramètre, voir le texte brut",
  "and {count} more parameters, see the raw text":
    "et {count} autres paramètres, voir le texte brut",
  "{count} lines, scroll to read all": "{count} lignes, faites défiler pour tout lire",
  "When a tool changes": "Lorsqu'un outil change",
  "Hold the tool until it is approved": "Bloquer l'outil jusqu'à son approbation",
  "Alert and keep the approved version": "Alerter et conserver la version approuvée",
  "New tools always wait for approval.": "Les nouveaux outils attendent toujours une approbation.",
  "Changed tools keep running on the approved version until you review them. After you reject a change, the tool is held on every later change until you approve one.":
    "Les outils modifiés continuent de fonctionner avec la version approuvée jusqu'à ce que vous les examiniez. Après le rejet d'une modification, l'outil est bloqué à chaque modification ultérieure jusqu'à ce que vous en approuviez une.",
  "Alert only": "Alerte uniquement",
  "{count} to review": "{count} à examiner",
  "Tools checked {time}": "Outils vérifiés {time}",
  "Never checked": "Jamais vérifié",
  "Run Discover tools to approve this server's tools":
    "Lancez « Découvrir des outils » pour approuver les outils de ce serveur",
  "This schema has content outside the parameter list. Read the raw schema below.":
    "Ce schéma contient des éléments en dehors de la liste des paramètres. Lisez le schéma brut ci-dessous.",
  "Waiting for an Admin to run Discover tools":
    "En attente qu'un administrateur lance « Découvrir des outils »",
  "Would have been blocked: tool definition not approved":
    "Aurait été bloqué : définition de l'outil non approuvée",
  "New tool": "Nouvel outil",
  "Tool changed": "Outil modifié",
  "Tool restored": "Outil rétabli",
  "Tool approved": "Outil approuvé",
  "Tool rejected": "Outil rejeté",
  "Tool removed": "Outil retiré",
};

export const es: Record<string, string> = {
  "OAuth (client credentials)": "OAuth (credenciales de cliente)",
  "AWS IAM": "AWS IAM",
  "Client ID": "ID de cliente",
  "Client secret": "Secreto de cliente",
  "Scope (optional)": "Scope (opcional)",
  "Token URL": "URL del token",
  "Find token URL": "Buscar la URL del token",
  "Finding token URL...": "Buscando la URL del token...",
  "Found at {host}. Check this is your identity provider before saving.":
    "Encontrada en {host}. Comprueba que es tu proveedor de identidad antes de guardar.",
  "Advanced": "Avanzado",
  "Client authentication": "Autenticación del cliente",
  "Keep current setting": "Mantener la configuración actual",
  "Basic (header)": "Basic (cabecera)",
  "In request body": "En el cuerpo de la solicitud",
  "Resource (optional)": "Recurso (opcional)",
  "Region": "Región",
  "Access key ID": "ID de clave de acceso",
  "Secret access key": "Clave de acceso secreta",
  "Use the long-term access key of an IAM user with the AWSMCPSignInOAuthAccessPolicy policy. Tool calls run with that user's permissions.":
    "Usa la clave de acceso de larga duración de un usuario de IAM con la política AWSMCPSignInOAuthAccessPolicy. Las llamadas a herramientas se ejecutan con los permisos de ese usuario.",
  "Current secret: {hint}. Leave blank to keep it.":
    "Secreto actual: {hint}. Déjalo en blanco para conservarlo.",
  "Current key: {hint}. Leave blank to keep it.":
    "Clave actual: {hint}. Déjalo en blanco para conservarla.",
  "Enter the server URL first": "Introduce primero la URL del servidor",
  "Could not find the token URL": "No se pudo encontrar la URL del token",
  "New": "Nuevo",
  "Accepted at upgrade": "Aceptada al actualizar",
  "This tool was already in use when definition checks were turned on. Nobody reviewed its definition.":
    "Esta herramienta ya estaba en uso cuando se activaron las comprobaciones de definiciones. Nadie revisó su definición.",
  "Changed, running": "Modificado, en uso",
  "Removed": "Eliminado",
  "Not recorded before": "No registrado antes",
  "Offered": "Ofrecido",
  "Annotations": "Anotaciones",
  "{count} tool needs review": "{count} herramienta por revisar",
  "{count} tools need review": "{count} herramientas por revisar",
  "{state}, review {tool}": "{state}, revisar {tool}",
  "Agents still get the approved version": "Los agentes siguen recibiendo la versión aprobada",
  "This definition was rejected": "Esta definición fue rechazada",
  "The offered definition is not available. Reload the page.":
    "La definición ofrecida no está disponible. Recarga la página.",
  "The schema changed outside the list of parameters":
    "El esquema cambió fuera de la lista de parámetros",
  "Show raw schema": "Mostrar el esquema sin procesar",
  "Hide raw schema": "Ocultar el esquema sin procesar",
  "Approve anyway": "Aprobar de todos modos",
  "Approve all": "Aprobar todo",
  "Approve all definitions": "Aprobar todas las definiciones",
  "Approve what {server} offers now for each tool below.":
    "Aprueba lo que {server} ofrece ahora para cada herramienta de la lista.",
  "Each tool keeps its risk level and approval setting.":
    "Cada herramienta conserva su nivel de riesgo y su ajuste de aprobación.",
  "Definition approved: {tool}": "Definición aprobada: {tool}",
  "Definition rejected: {tool}": "Definición rechazada: {tool}",
  "Definitions approved": "Definiciones aprobadas",
  "The definition changed. Reload and review it again":
    "La definición cambió. Recarga y revísala de nuevo",
  "Failed to approve the definitions": "No se pudieron aprobar las definiciones",
  "Could not approve {tool}": "No se pudo aprobar {tool}",
  "Could not reject {tool}": "No se pudo rechazar {tool}",
  "The server's definition differs from the approved one in a way this screen cannot show. The two versions can look identical, raw text included. This happens with number formatting such as 1 and 1.0. Reject it unless you trust this server.":
    "La definición del servidor difiere de la aprobada de una forma que esta pantalla no puede mostrar. Las dos versiones pueden parecer idénticas, incluso en el texto sin procesar. Ocurre con el formato de los números, como 1 y 1.0. Recházala, salvo que confíes en este servidor.",
  "Server approved. Its tools could not be read: {error}. Run Discover tools to try again.":
    "Servidor aprobado. No se pudieron leer sus herramientas: {error}. Ejecuta «Descubrir herramientas» para volver a intentarlo.",
  "and {count} more parameter, see the raw text":
    "y {count} parámetro más, consulta el texto sin procesar",
  "and {count} more parameters, see the raw text":
    "y {count} parámetros más, consulta el texto sin procesar",
  "{count} lines, scroll to read all": "{count} líneas, desplázate para leerlo todo",
  "When a tool changes": "Cuando una herramienta cambia",
  "Hold the tool until it is approved": "Retener la herramienta hasta que se apruebe",
  "Alert and keep the approved version": "Alertar y mantener la versión aprobada",
  "New tools always wait for approval.": "Las herramientas nuevas siempre esperan aprobación.",
  "Changed tools keep running on the approved version until you review them. After you reject a change, the tool is held on every later change until you approve one.":
    "Las herramientas modificadas siguen funcionando con la versión aprobada hasta que las revises. Después de rechazar un cambio, la herramienta queda retenida en cada cambio posterior hasta que apruebes uno.",
  "Alert only": "Solo alerta",
  "{count} to review": "{count} por revisar",
  "Tools checked {time}": "Herramientas comprobadas {time}",
  "Never checked": "Nunca comprobado",
  "Run Discover tools to approve this server's tools":
    "Ejecuta «Descubrir herramientas» para aprobar las herramientas de este servidor",
  "This schema has content outside the parameter list. Read the raw schema below.":
    "Este esquema tiene contenido fuera de la lista de parámetros. Lee el esquema sin procesar de abajo.",
  "Waiting for an Admin to run Discover tools":
    "A la espera de que un administrador ejecute «Descubrir herramientas»",
  "Would have been blocked: tool definition not approved":
    "Habría sido bloqueado: definición de la herramienta no aprobada",
  "New tool": "Herramienta nueva",
  "Tool changed": "Herramienta modificada",
  "Tool restored": "Herramienta restaurada",
  "Tool approved": "Herramienta aprobada",
  "Tool rejected": "Herramienta rechazada",
  "Tool removed": "Herramienta retirada",
};
