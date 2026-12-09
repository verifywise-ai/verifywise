// MCP tab strings (Settings → MCP and Super Admin → Settings → MCP) for de, fr
// and es. English is the key. Both routes load this module (routeModules.ts),
// so the tab's text is kept once instead of in settings and superAdmin.

export const de: Record<string, string> = {
  "{count} day": "{count} Tag",
  "{count} days": "{count} Tage",
  "Connect from Claude or ChatGPT": "Aus Claude oder ChatGPT verbinden",
  "All outcomes": "Alle Ergebnisse",
  "Call log": "Aufrufprotokoll",
  "Calls could not be loaded.": "Die Aufrufe konnten nicht geladen werden.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Aufrufe ohne Organisation: Ihre als Super-Admin und die Aufrufe aller Super-Admins an die Werkzeuge der Installation. Argumente werden ohne Geheimnisse gespeichert, Ergebnisse gar nicht.",
  "Console session": "Konsolensitzung",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Jeder Aufruf, den MCP-Clients in dieser Organisation gemacht haben, neueste zuerst. Argumente werden ohne Geheimnisse gespeichert, Ergebnisse gar nicht.",
  "Filter by outcome": "Nach Ergebnis filtern",
  "HTTP status": "HTTP-Status",
  "Loading calls...": "Aufrufe werden geladen...",
  "MCP client": "MCP-Client",
  "Method": "Methode",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Noch keine MCP-Aufrufe. Jeder Aufruf eines verbundenen Clients erscheint hier.",
  "No calls match these filters.": "Keine Aufrufe entsprechen diesen Filtern.",
  "Protocol error": "Protokollfehler",
  "Tool error": "Werkzeugfehler",
  "User agent": "User-Agent",
  "Add VerifyWise to Claude Code": "VerifyWise zu Claude Code hinzufügen",
  "Token expires in": "Token läuft ab in",
  "Connect with a token instead": "Stattdessen mit einem Token verbinden",
  "Connected clients": "Verbundene Clients",
  "Disconnect": "Trennen",
  "No clients signed in yet.": "Noch keine Clients angemeldet.",
  "Check it worked": "Prüfen, ob es funktioniert hat",
  "Your command appears here once it is created.":
    "Ihr Befehl erscheint hier, sobald er erstellt wurde.",
  "Tools it adds": "Hinzugefügte Tools",
  "Couldn't load the tool list. Reload the page to try again.":
    "Die Tool-Liste konnte nicht geladen werden. Laden Sie die Seite neu, um es erneut zu versuchen.",
  "Preparing...": "Wird vorbereitet...",
  "Failed to create the token.": "Das Token konnte nicht erstellt werden.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Beim Erstellen eines Befehls wird das Token widerrufen, das Ihnen hier zuletzt ausgestellt wurde. Alles, was mit dem vorherigen Befehl eingerichtet wurde, auf diesem oder einem anderen Rechner, funktioniert sofort nicht mehr.",
  "Unknown user": "Unbekannter Benutzer",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Fügen Sie VerifyWise mit dieser Server-URL als Connector hinzu. Sie melden sich wie oben im Browser bei VerifyWise an; es muss kein Token eingefügt werden.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude und ChatGPT verbinden sich von ihren eigenen Servern aus und brauchen daher eine öffentliche https-Adresse. {origin} ist keine: Öffnen Sie diese Seite unter der öffentlichen Adresse der Installation, um eine URL zu erhalten, die sie erreichen.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "Öffnen Sie in claude.ai oder der Desktop-App Settings → Connectors, wählen Sie Add custom connector, nennen Sie ihn VerifyWise, fügen Sie die URL ein und fügen Sie ihn hinzu, dann wählen Sie Connect. In Team- und Enterprise-Plänen muss ihn eventuell zuerst ein Owner für die Organisation hinzufügen.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Öffnen Sie Settings → Apps & Connectors, aktivieren Sie unter Advanced settings den Developer mode und wählen Sie dann Create. Nennen Sie ihn VerifyWise, fügen Sie die URL ein, wählen Sie OAuth als Authentifizierung und legen Sie ihn an.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "In beiden Fällen öffnet Ihr Browser VerifyWise: Prüfen Sie die Organisation und erlauben Sie die Verbindung. Sie erscheint unter Verbundene Clients, wo Sie sie trennen können.",
  "Show call details": "Aufrufdetails anzeigen",
  "Hide call details": "Aufrufdetails ausblenden",
  "The server did not return a token.": "Der Server hat kein Token zurückgegeben.",
  "Use VerifyWise from Claude Code, Claude, ChatGPT or any MCP client, with the tools listed on the right. The server runs here — nothing is installed on your machine.":
    "Nutzen Sie VerifyWise aus Claude Code, Claude, ChatGPT oder jedem MCP-Client, mit den rechts aufgeführten Tools. Der Server läuft hier – auf Ihrem Rechner wird nichts installiert.",
  "Run this in a terminal. It adds VerifyWise for your user account, so it works in every project.":
    "Führen Sie dies in einem Terminal aus. Es fügt VerifyWise für Ihr Benutzerkonto hinzu, sodass es in jedem Projekt funktioniert.",
  "Copy the sign-in command": "Anmeldebefehl kopieren",
  "Added VerifyWise to Claude Code before? If it says {message}, run this, then the command above again.":
    "VerifyWise schon einmal zu Claude Code hinzugefügt? Wenn {message} erscheint, führen Sie dies aus und danach erneut den Befehl oben.",
  "Copy the remove command": "Entfernen-Befehl kopieren",
  "In Claude Code, run {command}, choose {server} and authenticate. Your browser opens VerifyWise: check the organization and allow Claude Code. It stays signed in until you disconnect it under Connected clients.":
    "Führen Sie in Claude Code {command} aus, wählen Sie {server} und authentifizieren Sie sich. Ihr Browser öffnet VerifyWise: Prüfen Sie die Organisation und erlauben Sie Claude Code den Zugriff. Es bleibt angemeldet, bis Sie es unter Verbundene Clients trennen.",
  "{command} should list {server} as connected, with the tools shown under Tools it adds.":
    "{command} sollte {server} als verbunden anzeigen, mit den Tools unter Hinzugefügte Tools.",
  "To administer more than one deployment, repeat this on each and change {server} in both commands to a different name per deployment, for example {test} and {prod}.":
    "Um mehrere Bereitstellungen zu verwalten, wiederholen Sie dies auf jeder und ändern Sie {server} in beiden Befehlen in einen eigenen Namen pro Bereitstellung, zum Beispiel {test} und {prod}.",
  "Copy the server URL": "Server-URL kopieren",
  "For an MCP client without browser sign-in. This creates an API token for you and puts it into a command already pointed at this deployment. The token is shown only here and only until you leave this tab. Anyone who has the command can do everything those tools allow, as you, so don't share it. Your shell keeps the command in its history, token included.":
    "Für einen MCP-Client ohne Browser-Anmeldung. Dies erstellt ein API-Token für Sie und setzt es in einen Befehl ein, der bereits auf diese Bereitstellung zeigt. Das Token wird nur hier angezeigt und nur, bis Sie diesen Tab verlassen. Wer den Befehl hat, kann in Ihrem Namen alles tun, was diese Tools erlauben, also geben Sie ihn nicht weiter. Ihre Shell speichert den Befehl samt Token in ihrem Verlauf.",
  "Create command": "Befehl erstellen",
  "Copy the add command": "Hinzufügen-Befehl kopieren",
  "Loading the tools…": "Tools werden geladen…",
  "Loading…": "Wird geladen…",
  "No organization": "Keine Organisation",
  "{count} tool for your account": "{count} Tool für Ihr Konto",
  "{count} tools for your account": "{count} Tools für Ihr Konto",
  "{organization} · signed in {signedIn} · last used {lastUsed}":
    "{organization} · angemeldet {signedIn} · zuletzt genutzt {lastUsed}",
  "{organization} · signed in {signedIn}": "{organization} · angemeldet {signedIn}",
  "All tools": "Alle Tools",
  "Arguments": "Argumente",
  "IP address": "IP-Adresse",
  "Filter by tool": "Nach Tool filtern",
  "Denied": "Abgelehnt",
  "Call": "Aufruf",
  "Client": "Client",
  "You are also a super admin, so set up MCP from Super Admin → Settings → MCP. A connection made there gives you these tools and the super-admin ones together.":
    "Sie sind auch Super-Administrator. Richten Sie MCP daher unter Super-Administrator → Einstellungen → MCP ein. Eine dort eingerichtete Verbindung gibt Ihnen diese Tools und die des Super-Administrators zusammen.",
};

export const fr: Record<string, string> = {
  "{count} day": "{count} jour",
  "{count} days": "{count} jours",
  "Connect from Claude or ChatGPT": "Se connecter depuis Claude ou ChatGPT",
  "All outcomes": "Tous les résultats",
  "Call log": "Journal des appels",
  "Calls could not be loaded.": "Les appels n'ont pas pu être chargés.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Appels effectués sans organisation : les vôtres en tant que super administrateur, et les appels de chaque super administrateur aux outils du déploiement. Les arguments sont enregistrés sans les secrets ; les résultats ne sont pas enregistrés.",
  "Console session": "Session de la console",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Chaque appel effectué par des clients MCP dans cette organisation, du plus récent au plus ancien. Les arguments sont enregistrés sans les secrets ; les résultats ne sont pas enregistrés.",
  "Filter by outcome": "Filtrer par résultat",
  "HTTP status": "Statut HTTP",
  "Loading calls...": "Chargement des appels...",
  "MCP client": "Client MCP",
  "Method": "Méthode",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Aucun appel MCP pour l'instant. Chaque appel d'un client connecté apparaît ici.",
  "No calls match these filters.": "Aucun appel ne correspond à ces filtres.",
  "Protocol error": "Erreur de protocole",
  "Tool error": "Erreur de l'outil",
  "User agent": "Agent utilisateur",
  "Add VerifyWise to Claude Code": "Ajouter VerifyWise à Claude Code",
  "Token expires in": "Le jeton expire dans",
  "Connect with a token instead": "Se connecter plutôt avec un jeton",
  "Connected clients": "Clients connectés",
  "Disconnect": "Déconnecter",
  "No clients signed in yet.": "Aucun client connecté pour l'instant.",
  "Check it worked": "Vérifier que cela fonctionne",
  "Your command appears here once it is created.": "Votre commande apparaît ici une fois créée.",
  "Tools it adds": "Outils ajoutés",
  "Couldn't load the tool list. Reload the page to try again.":
    "Impossible de charger la liste des outils. Rechargez la page pour réessayer.",
  "Preparing...": "Préparation...",
  "Failed to create the token.": "Impossible de créer le jeton.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Créer une commande révoque le jeton qui vous a été délivré ici la dernière fois. Tout ce qui a été configuré avec la commande précédente, sur cette machine ou une autre, cesse immédiatement de fonctionner.",
  "Unknown user": "Utilisateur inconnu",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Ajoutez VerifyWise comme connecteur avec cette URL de serveur. Vous vous connectez à VerifyWise dans le navigateur, comme ci-dessus ; aucun jeton à coller.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude et ChatGPT se connectent depuis leurs propres serveurs et ont donc besoin d'une adresse https publique. {origin} n'en est pas une : ouvrez cette page à l'adresse publique du déploiement pour obtenir une URL qu'ils peuvent joindre.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "Dans claude.ai ou l'application de bureau, ouvrez Settings → Connectors, choisissez Add custom connector, nommez-le VerifyWise, collez l'URL et ajoutez-le, puis choisissez Connect. Avec les offres Team et Enterprise, un propriétaire devra peut-être d'abord l'ajouter pour l'organisation.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Ouvrez Settings → Apps & Connectors, activez Developer mode sous Advanced settings, puis choisissez Create. Nommez-le VerifyWise, collez l'URL, choisissez OAuth pour l'authentification et créez-le.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "Dans les deux cas, votre navigateur ouvre VerifyWise : vérifiez l'organisation et autorisez la connexion. Elle apparaît sous Clients connectés, où vous pouvez la déconnecter.",
  "Show call details": "Afficher les détails de l'appel",
  "Hide call details": "Masquer les détails de l'appel",
  "The server did not return a token.": "Le serveur n'a renvoyé aucun jeton.",
  "Use VerifyWise from Claude Code, Claude, ChatGPT or any MCP client, with the tools listed on the right. The server runs here — nothing is installed on your machine.":
    "Utilisez VerifyWise depuis Claude Code, Claude, ChatGPT ou tout client MCP, avec les outils listés à droite. Le serveur tourne ici : rien n'est installé sur votre machine.",
  "Run this in a terminal. It adds VerifyWise for your user account, so it works in every project.":
    "Exécutez ceci dans un terminal. VerifyWise est ajouté pour votre compte utilisateur et fonctionne donc dans tous vos projets.",
  "Copy the sign-in command": "Copier la commande de connexion",
  "Added VerifyWise to Claude Code before? If it says {message}, run this, then the command above again.":
    "Vous avez déjà ajouté VerifyWise à Claude Code ? S'il affiche {message}, exécutez ceci, puis de nouveau la commande ci-dessus.",
  "Copy the remove command": "Copier la commande de suppression",
  "In Claude Code, run {command}, choose {server} and authenticate. Your browser opens VerifyWise: check the organization and allow Claude Code. It stays signed in until you disconnect it under Connected clients.":
    "Dans Claude Code, exécutez {command}, choisissez {server} et authentifiez-vous. Votre navigateur ouvre VerifyWise : vérifiez l'organisation et autorisez Claude Code. Il reste connecté jusqu'à ce que vous le déconnectiez sous Clients connectés.",
  "{command} should list {server} as connected, with the tools shown under Tools it adds.":
    "{command} doit afficher {server} comme connecté, avec les outils listés sous Outils ajoutés.",
  "To administer more than one deployment, repeat this on each and change {server} in both commands to a different name per deployment, for example {test} and {prod}.":
    "Pour administrer plusieurs déploiements, répétez ceci sur chacun et remplacez {server} dans les deux commandes par un nom différent par déploiement, par exemple {test} et {prod}.",
  "Copy the server URL": "Copier l'URL du serveur",
  "For an MCP client without browser sign-in. This creates an API token for you and puts it into a command already pointed at this deployment. The token is shown only here and only until you leave this tab. Anyone who has the command can do everything those tools allow, as you, so don't share it. Your shell keeps the command in its history, token included.":
    "Pour un client MCP sans connexion par navigateur. Cela crée un jeton d'API pour vous et l'insère dans une commande qui pointe déjà vers ce déploiement. Le jeton n'est affiché qu'ici, et seulement jusqu'à ce que vous quittiez cet onglet. Toute personne qui possède la commande peut faire, en votre nom, tout ce que ces outils permettent : ne la partagez pas. Votre shell conserve la commande dans son historique, jeton compris.",
  "Create command": "Créer la commande",
  "Copy the add command": "Copier la commande d'ajout",
  "Loading the tools…": "Chargement des outils…",
  "Loading…": "Chargement…",
  "No organization": "Aucune organisation",
  "{count} tool for your account": "{count} outil pour votre compte",
  "{count} tools for your account": "{count} outils pour votre compte",
  "{organization} · signed in {signedIn} · last used {lastUsed}":
    "{organization} · connecté {signedIn} · dernière utilisation {lastUsed}",
  "{organization} · signed in {signedIn}": "{organization} · connecté {signedIn}",
  "All tools": "Tous les outils",
  "Arguments": "Arguments",
  "IP address": "Adresse IP",
  "Filter by tool": "Filtrer par outil",
  "Denied": "Refusé",
  "Call": "Appel",
  "Client": "Client",
  "You are also a super admin, so set up MCP from Super Admin → Settings → MCP. A connection made there gives you these tools and the super-admin ones together.":
    "Vous êtes aussi super administrateur : configurez donc MCP depuis Super administrateur → Paramètres → MCP. Une connexion établie à cet endroit vous donne ces outils et ceux du super administrateur ensemble.",
};

export const es: Record<string, string> = {
  "{count} day": "{count} día",
  "{count} days": "{count} días",
  "Connect from Claude or ChatGPT": "Conectar desde Claude o ChatGPT",
  "All outcomes": "Todos los resultados",
  "Call log": "Registro de llamadas",
  "Calls could not be loaded.": "No se pudieron cargar las llamadas.",
  "Calls made without an organization: yours as a super admin, and every super admin's calls to the deployment tools. Arguments are stored with secrets removed; results are not stored.":
    "Llamadas hechas sin organización: las tuyas como superadministrador y las de cada superadministrador a las herramientas de la instalación. Los argumentos se guardan sin secretos; los resultados no se guardan.",
  "Console session": "Sesión de la consola",
  "Every call MCP clients made in this organization, newest first. Arguments are stored with secrets removed; results are not stored.":
    "Cada llamada que los clientes MCP hicieron en esta organización, las más recientes primero. Los argumentos se guardan sin secretos; los resultados no se guardan.",
  "Filter by outcome": "Filtrar por resultado",
  "HTTP status": "Estado HTTP",
  "Loading calls...": "Cargando llamadas...",
  "MCP client": "Cliente MCP",
  "Method": "Método",
  "No MCP calls yet. Every call a connected client makes appears here.":
    "Aún no hay llamadas MCP. Cada llamada de un cliente conectado aparece aquí.",
  "No calls match these filters.": "Ninguna llamada coincide con estos filtros.",
  "Protocol error": "Error de protocolo",
  "Tool error": "Error de la herramienta",
  "User agent": "Agente de usuario",
  "Add VerifyWise to Claude Code": "Añade VerifyWise a Claude Code",
  "Token expires in": "El token caduca en",
  "Connect with a token instead": "Conéctate con un token",
  "Connected clients": "Clientes conectados",
  "Disconnect": "Desconectar",
  "No clients signed in yet.": "Aún no hay clientes conectados.",
  "Check it worked": "Comprobar que funcionó",
  "Your command appears here once it is created.": "Tu comando aparecerá aquí una vez creado.",
  "Tools it adds": "Herramientas que añade",
  "Couldn't load the tool list. Reload the page to try again.":
    "No se pudo cargar la lista de herramientas. Recarga la página para volver a intentarlo.",
  "Preparing...": "Preparando...",
  "Failed to create the token.": "No se pudo crear el token.",
  "Creating a command revokes the token issued to you here last time. Anything set up with the previous command, on this machine or another, stops working immediately.":
    "Al crear un comando se revoca el token que se te emitió aquí la última vez. Todo lo configurado con el comando anterior, en este equipo o en otro, deja de funcionar de inmediato.",
  "Unknown user": "Usuario desconocido",
  "Add VerifyWise as a connector with this server URL. You sign in to VerifyWise in the browser, the same way as above; there is no token to paste.":
    "Añada VerifyWise como conector con esta URL del servidor. Iniciará sesión en VerifyWise en el navegador, igual que arriba; no hace falta pegar ningún token.",
  "Claude and ChatGPT connect from their own servers, so they need a public https address. {origin} is not one: open this page on the deployment's public address to get a URL they can reach.":
    "Claude y ChatGPT se conectan desde sus propios servidores, por lo que necesitan una dirección https pública. {origin} no lo es: abra esta página en la dirección pública de la instalación para obtener una URL a la que puedan acceder.",
  "In claude.ai or the desktop app, open Settings → Connectors, choose Add custom connector, name it VerifyWise, paste the URL and add it, then choose Connect. On Team and Enterprise plans an owner may need to add it for the organization first.":
    "En claude.ai o la aplicación de escritorio, abra Settings → Connectors, elija Add custom connector, llámelo VerifyWise, pegue la URL y añádalo; después elija Connect. En los planes Team y Enterprise, puede que un propietario tenga que añadirlo antes para la organización.",
  "Open Settings → Apps & Connectors, turn on Developer mode under Advanced settings, then choose Create. Name it VerifyWise, paste the URL, choose OAuth for authentication, and create it.":
    "Abra Settings → Apps & Connectors, active Developer mode en Advanced settings y elija Create. Llámelo VerifyWise, pegue la URL, elija OAuth como autenticación y créelo.",
  "Either way your browser opens VerifyWise: check the organization and allow the connection. It appears under Connected clients, where you can disconnect it.":
    "En ambos casos, su navegador abre VerifyWise: compruebe la organización y permita la conexión. Aparece en Clientes conectados, donde puede desconectarla.",
  "Show call details": "Mostrar detalles de la llamada",
  "Hide call details": "Ocultar detalles de la llamada",
  "The server did not return a token.": "El servidor no devolvió ningún token.",
  "Use VerifyWise from Claude Code, Claude, ChatGPT or any MCP client, with the tools listed on the right. The server runs here — nothing is installed on your machine.":
    "Use VerifyWise desde Claude Code, Claude, ChatGPT o cualquier cliente MCP, con las herramientas que aparecen a la derecha. El servidor se ejecuta aquí: no se instala nada en su equipo.",
  "Run this in a terminal. It adds VerifyWise for your user account, so it works in every project.":
    "Ejecute esto en un terminal. Añade VerifyWise para su cuenta de usuario, así que funciona en todos los proyectos.",
  "Copy the sign-in command": "Copiar el comando de inicio de sesión",
  "Added VerifyWise to Claude Code before? If it says {message}, run this, then the command above again.":
    "¿Ya añadió VerifyWise a Claude Code? Si aparece {message}, ejecute esto y después otra vez el comando de arriba.",
  "Copy the remove command": "Copiar el comando de eliminación",
  "In Claude Code, run {command}, choose {server} and authenticate. Your browser opens VerifyWise: check the organization and allow Claude Code. It stays signed in until you disconnect it under Connected clients.":
    "En Claude Code, ejecute {command}, elija {server} y autentíquese. Su navegador abre VerifyWise: compruebe la organización y permita el acceso a Claude Code. Seguirá con la sesión iniciada hasta que lo desconecte en Clientes conectados.",
  "{command} should list {server} as connected, with the tools shown under Tools it adds.":
    "{command} debería mostrar {server} como conectado, con las herramientas de Herramientas que añade.",
  "To administer more than one deployment, repeat this on each and change {server} in both commands to a different name per deployment, for example {test} and {prod}.":
    "Para administrar más de un despliegue, repita esto en cada uno y cambie {server} en ambos comandos por un nombre distinto para cada despliegue, por ejemplo {test} y {prod}.",
  "Copy the server URL": "Copiar la URL del servidor",
  "For an MCP client without browser sign-in. This creates an API token for you and puts it into a command already pointed at this deployment. The token is shown only here and only until you leave this tab. Anyone who has the command can do everything those tools allow, as you, so don't share it. Your shell keeps the command in its history, token included.":
    "Para un cliente MCP sin inicio de sesión en el navegador. Crea un token de API para usted y lo coloca en un comando que ya apunta a este despliegue. El token solo se muestra aquí y solo hasta que salga de esta pestaña. Quien tenga el comando puede hacer, en su nombre, todo lo que permiten esas herramientas, así que no lo comparta. Su shell guarda el comando en su historial, token incluido.",
  "Create command": "Crear comando",
  "Copy the add command": "Copiar el comando para añadir",
  "Loading the tools…": "Cargando las herramientas…",
  "Loading…": "Cargando…",
  "No organization": "Sin organización",
  "{count} tool for your account": "{count} herramienta para su cuenta",
  "{count} tools for your account": "{count} herramientas para su cuenta",
  "{organization} · signed in {signedIn} · last used {lastUsed}":
    "{organization} · sesión iniciada {signedIn} · último uso {lastUsed}",
  "{organization} · signed in {signedIn}": "{organization} · sesión iniciada {signedIn}",
  "All tools": "Todas las herramientas",
  "Arguments": "Argumentos",
  "IP address": "Dirección IP",
  "Filter by tool": "Filtrar por herramienta",
  "Denied": "Denegado",
  "Call": "Llamada",
  "Client": "Cliente",
  "You are also a super admin, so set up MCP from Super Admin → Settings → MCP. A connection made there gives you these tools and the super-admin ones together.":
    "También es superadministrador, así que configure MCP desde Superadministrador → Configuración → MCP. Una conexión creada allí le da estas herramientas y las de superadministrador a la vez.",
};
