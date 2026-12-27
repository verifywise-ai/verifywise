// Strings of the AI Gateway's store of original prompts for de, fr and es.
// English is the key. The /ai-gateway and /settings routes load this module
// (routeModules.ts).

export const de: Record<string, string> = {
  "Original prompts": "Originale Prompts",
  "Original prompts (encrypted)": "Originale Prompts (verschlüsselt)",
  "Encrypted originals of AI Gateway chat prompts":
    "Verschlüsselte Originale der Chat-Prompts des AI Gateway",
  "Keep original prompts in a restricted store":
    "Originale Prompts in einem geschützten Speicher aufbewahren",
  "Keeps an encrypted copy of each chat prompt, including prompts the guardrails block. Only a custom role with the permission “Read original AI Gateway prompts” can read them. Prompts in the normal logs are then redacted automatically.":
    "Speichert eine verschlüsselte Kopie jedes Chat-Prompts, auch der von Guardrails blockierten. Nur eine benutzerdefinierte Rolle mit der Berechtigung „Read original AI Gateway prompts“ kann sie lesen. Prompts in den normalen Protokollen werden dann automatisch geschwärzt.",
  "Model responses are logged as returned, if response logging is on. While the store is off, originals already kept cannot be opened.":
    "Modellantworten werden unverändert protokolliert, wenn die Antwortprotokollierung aktiviert ist. Solange der Speicher ausgeschaltet ist, lassen sich bereits gespeicherte Originale nicht öffnen.",
  "Set how long originals are kept": "Aufbewahrungsdauer der Originale festlegen",
  "The store of original prompts could not be read.":
    "Der Speicher der originalen Prompts konnte nicht gelesen werden.",
  "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first":
    "Aus: Setzen Sie zuerst RAW_PROMPT_ENCRYPTION_KEY im AI Gateway",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Aus: RAW_PROMPT_ENCRYPTION_KEY im AI Gateway hat nicht 32 Byte in Base64",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Aus: RAW_PROMPT_ENCRYPTION_KEY im AI Gateway muss sich von ENCRYPTION_KEY unterscheiden",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway":
    "Prompts werden nicht gespeichert: RAW_PROMPT_ENCRYPTION_KEY ist im AI Gateway nicht gesetzt",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Prompts werden nicht gespeichert: RAW_PROMPT_ENCRYPTION_KEY im AI Gateway hat nicht 32 Byte in Base64",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Prompts werden nicht gespeichert: RAW_PROMPT_ENCRYPTION_KEY im AI Gateway muss sich von ENCRYPTION_KEY unterscheiden",
  "Off: turn on the audit ledger first": "Aus: Aktivieren Sie zuerst das Audit-Ledger",
  "{count} prompt could not be stored. Last: {time}":
    "{count} Prompt konnte nicht gespeichert werden. Zuletzt: {time}",
  "{count} prompts could not be stored. Last: {time}":
    "{count} Prompts konnten nicht gespeichert werden. Zuletzt: {time}",
  "Keep original prompts": "Originale Prompts aufbewahren",
  "Check these before you switch the store on.":
    "Prüfen Sie diese Punkte, bevor Sie den Speicher einschalten.",
  "Switch on": "Einschalten",
  "Originals are encrypted. Only a custom role with the permission “Read original AI Gateway prompts” can read them, and each read is recorded in the audit ledger.":
    "Die Originale sind verschlüsselt. Nur eine benutzerdefinierte Rolle mit der Berechtigung „Read original AI Gateway prompts“ kann sie lesen, und jeder Lesezugriff wird im Audit-Ledger erfasst.",
  "Prompts in the normal logs are redacted automatically, which can miss things. Logs already written stay as they are, but prompt previews in the response cache are cleared.":
    "Prompts in den normalen Protokollen werden automatisch geschwärzt, wobei etwas übersehen werden kann. Bereits geschriebene Protokolle bleiben unverändert, die Prompt-Vorschauen im Antwort-Cache werden jedoch gelöscht.",
  "Model responses are logged as returned, without redaction.":
    "Modellantworten werden unverändert und ohne Schwärzung protokolliert.",
  "If the encryption key is lost, the stored prompts are gone.":
    "Geht der Schlüssel verloren, sind die gespeicherten Prompts verloren.",
  "The store grows quickly with agents, which send the whole conversation on every call.":
    "Mit Agenten wächst der Speicher schnell, da sie bei jedem Aufruf die gesamte Unterhaltung senden.",
  "The audit ledger cannot be turned off while the store is on.":
    "Solange der Speicher eingeschaltet ist, lässt sich das Audit-Ledger nicht deaktivieren.",
  "Only an Admin can switch the store of original prompts on or off.":
    "Nur ein Admin kann den Speicher der originalen Prompts ein- oder ausschalten.",
  "Turn on the audit ledger first.": "Aktivieren Sie zuerst das Audit-Ledger.",
  "The AI Gateway cannot use RAW_PROMPT_ENCRYPTION_KEY, so nothing was changed.":
    "Das AI Gateway kann RAW_PROMPT_ENCRYPTION_KEY nicht verwenden, daher wurde nichts geändert.",
  "The store is busy with another change. Try again.":
    "Der Speicher ist mit einer anderen Änderung beschäftigt. Versuchen Sie es erneut.",
  "The change could not be recorded in the audit ledger, so nothing was changed.":
    "Die Änderung konnte nicht im Audit-Ledger erfasst werden, daher wurde nichts geändert.",
  "The saved setting could not be read, so nothing was changed. Try again.":
    "Die gespeicherte Einstellung konnte nicht gelesen werden, daher wurde nichts geändert. Versuchen Sie es erneut.",
  "The AI Gateway did not save the switch. Update the AI Gateway, then try again.":
    "Das AI Gateway hat die Umschaltung nicht gespeichert. Aktualisieren Sie das AI Gateway und versuchen Sie es erneut.",
  "The change could not be confirmed. Check the switch before you try again.":
    "Die Änderung konnte nicht bestätigt werden. Prüfen Sie den Schalter, bevor Sie es erneut versuchen.",
  "When enabled, request prompts and model responses are stored in the spend logs. Disabled by default for privacy. In-app chat keeps only the last 3 messages and cuts long text to 2,048 characters. API calls are not cut.":
    "Wenn aktiviert, werden Anfrage-Prompts und Modellantworten in den Ausgabenprotokollen gespeichert. Aus Datenschutzgründen standardmäßig deaktiviert. Der Chat in der App behält nur die letzten 3 Nachrichten und kürzt lange Texte auf 2.048 Zeichen. API-Aufrufe werden nicht gekürzt.",
  "The audit ledger cannot be turned off while original AI Gateway prompts are kept. Switch that store off first.":
    "Das Audit-Ledger lässt sich nicht deaktivieren, solange originale Prompts des AI Gateway aufbewahrt werden. Schalten Sie zuerst diesen Speicher aus.",
  "Open guardrail settings": "Guardrail-Einstellungen öffnen",
  "This setting applies to all AI Gateway log types.":
    "Diese Einstellung gilt für alle Protokolltypen des AI Gateway.",
  "Original prompts older than {days} days are deleted too.":
    "Originale Prompts, die älter als {days} Tage sind, werden ebenfalls gelöscht.",
  "Original prompts older than {days} days will be deleted permanently every day. Deleted prompts cannot be restored.":
    "Originale Prompts, die älter als {days} Tage sind, werden täglich endgültig gelöscht. Gelöschte Prompts können nicht wiederhergestellt werden.",
  "Leave empty to keep indefinitely. From {min} to {max} days.":
    "Leer lassen, um sie unbegrenzt aufzubewahren. {min} bis {max} Tage.",
};

export const fr: Record<string, string> = {
  "Original prompts": "Prompts originaux",
  "Original prompts (encrypted)": "Prompts originaux (chiffrés)",
  "Encrypted originals of AI Gateway chat prompts":
    "Originaux chiffrés des prompts de chat de l'AI Gateway",
  "Keep original prompts in a restricted store":
    "Conserver les prompts originaux dans un stockage à accès restreint",
  "Keeps an encrypted copy of each chat prompt, including prompts the guardrails block. Only a custom role with the permission “Read original AI Gateway prompts” can read them. Prompts in the normal logs are then redacted automatically.":
    "Conserve une copie chiffrée de chaque prompt de chat, y compris ceux que les garde-fous bloquent. Seul un rôle personnalisé disposant de l'autorisation « Read original AI Gateway prompts » peut les lire. Les prompts des journaux normaux sont alors caviardés automatiquement.",
  "Model responses are logged as returned, if response logging is on. While the store is off, originals already kept cannot be opened.":
    "Les réponses des modèles sont journalisées telles qu'elles sont renvoyées, si la journalisation des réponses est activée. Tant que le stockage est désactivé, les originaux déjà conservés ne peuvent pas être ouverts.",
  "Set how long originals are kept": "Définir la durée de conservation des originaux",
  "The store of original prompts could not be read.":
    "Impossible de lire le stockage des prompts originaux.",
  "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first":
    "Désactivé : définissez d'abord RAW_PROMPT_ENCRYPTION_KEY sur l'AI Gateway",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Désactivé : RAW_PROMPT_ENCRYPTION_KEY sur l'AI Gateway ne fait pas 32 octets en base64",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Désactivé : RAW_PROMPT_ENCRYPTION_KEY sur l'AI Gateway doit différer d'ENCRYPTION_KEY",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway":
    "Les prompts ne sont pas enregistrés : RAW_PROMPT_ENCRYPTION_KEY n'est pas définie sur l'AI Gateway",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Les prompts ne sont pas enregistrés : RAW_PROMPT_ENCRYPTION_KEY sur l'AI Gateway ne fait pas 32 octets en base64",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Les prompts ne sont pas enregistrés : RAW_PROMPT_ENCRYPTION_KEY sur l'AI Gateway doit différer d'ENCRYPTION_KEY",
  "Off: turn on the audit ledger first": "Désactivé : activez d'abord le registre d'audit",
  "{count} prompt could not be stored. Last: {time}":
    "{count} prompt n'a pas pu être enregistré. Dernier : {time}",
  "{count} prompts could not be stored. Last: {time}":
    "{count} prompts n'ont pas pu être enregistrés. Dernier : {time}",
  "Keep original prompts": "Conserver les prompts originaux",
  "Check these before you switch the store on.": "Vérifiez ces points avant d'activer le stockage.",
  "Switch on": "Activer",
  "Originals are encrypted. Only a custom role with the permission “Read original AI Gateway prompts” can read them, and each read is recorded in the audit ledger.":
    "Les originaux sont chiffrés. Seul un rôle personnalisé disposant de l'autorisation « Read original AI Gateway prompts » peut les lire, et chaque lecture est inscrite au registre d'audit.",
  "Prompts in the normal logs are redacted automatically, which can miss things. Logs already written stay as they are, but prompt previews in the response cache are cleared.":
    "Les prompts des journaux normaux sont caviardés automatiquement, mais des éléments peuvent échapper à la détection. Les journaux déjà écrits restent tels quels, mais les aperçus de prompts du cache des réponses sont effacés.",
  "Model responses are logged as returned, without redaction.":
    "Les réponses des modèles sont journalisées telles quelles, sans caviardage.",
  "If the encryption key is lost, the stored prompts are gone.":
    "Si la clé de chiffrement est perdue, les prompts enregistrés sont perdus.",
  "The store grows quickly with agents, which send the whole conversation on every call.":
    "Le stockage grossit vite avec les agents, qui envoient toute la conversation à chaque appel.",
  "The audit ledger cannot be turned off while the store is on.":
    "Le registre d'audit ne peut pas être désactivé tant que le stockage est activé.",
  "Only an Admin can switch the store of original prompts on or off.":
    "Seul un administrateur peut activer ou désactiver le stockage des prompts originaux.",
  "Turn on the audit ledger first.": "Activez d'abord le registre d'audit.",
  "The AI Gateway cannot use RAW_PROMPT_ENCRYPTION_KEY, so nothing was changed.":
    "L'AI Gateway ne peut pas utiliser RAW_PROMPT_ENCRYPTION_KEY : rien n'a été modifié.",
  "The store is busy with another change. Try again.":
    "Le stockage traite une autre modification. Réessayez.",
  "The change could not be recorded in the audit ledger, so nothing was changed.":
    "La modification n'a pas pu être inscrite au registre d'audit : rien n'a été modifié.",
  "The saved setting could not be read, so nothing was changed. Try again.":
    "Le réglage enregistré n'a pas pu être lu : rien n'a été modifié. Réessayez.",
  "The AI Gateway did not save the switch. Update the AI Gateway, then try again.":
    "L'AI Gateway n'a pas enregistré l'activation ou la désactivation. Mettez à jour l'AI Gateway, puis réessayez.",
  "The change could not be confirmed. Check the switch before you try again.":
    "La modification n'a pas pu être confirmée. Vérifiez l'interrupteur avant de réessayer.",
  "When enabled, request prompts and model responses are stored in the spend logs. Disabled by default for privacy. In-app chat keeps only the last 3 messages and cuts long text to 2,048 characters. API calls are not cut.":
    "Lorsque cette option est activée, les prompts des requêtes et les réponses des modèles sont enregistrés dans les journaux de dépenses. Désactivée par défaut pour des raisons de confidentialité. Le chat de l'application ne garde que les 3 derniers messages et coupe les textes longs à 2 048 caractères. Les appels d'API ne sont pas coupés.",
  "The audit ledger cannot be turned off while original AI Gateway prompts are kept. Switch that store off first.":
    "Le registre d'audit ne peut pas être désactivé tant que les prompts originaux de l'AI Gateway sont conservés. Désactivez d'abord ce stockage.",
  "Open guardrail settings": "Ouvrir les réglages des garde-fous",
  "This setting applies to all AI Gateway log types.":
    "Ce réglage s'applique à tous les types de journaux de l'AI Gateway.",
  "Original prompts older than {days} days are deleted too.":
    "Les prompts originaux de plus de {days} jours sont également supprimés.",
  "Original prompts older than {days} days will be deleted permanently every day. Deleted prompts cannot be restored.":
    "Les prompts originaux de plus de {days} jours seront supprimés définitivement chaque jour. Les prompts supprimés ne peuvent pas être restaurés.",
  "Leave empty to keep indefinitely. From {min} to {max} days.":
    "Laissez vide pour conserver indéfiniment. De {min} à {max} jours.",
};

export const es: Record<string, string> = {
  "Original prompts": "Prompts originales",
  "Original prompts (encrypted)": "Prompts originales (cifrados)",
  "Encrypted originals of AI Gateway chat prompts":
    "Originales cifrados de los prompts de chat del AI Gateway",
  "Keep original prompts in a restricted store":
    "Conservar los prompts originales en un almacén restringido",
  "Keeps an encrypted copy of each chat prompt, including prompts the guardrails block. Only a custom role with the permission “Read original AI Gateway prompts” can read them. Prompts in the normal logs are then redacted automatically.":
    "Guarda una copia cifrada de cada prompt de chat, incluidos los que bloquean las barreras de protección. Solo un rol personalizado con el permiso «Read original AI Gateway prompts» puede leerlos. Los prompts de los registros normales se censuran entonces automáticamente.",
  "Model responses are logged as returned, if response logging is on. While the store is off, originals already kept cannot be opened.":
    "Las respuestas de los modelos se registran tal como se devuelven, si el registro de respuestas está activado. Mientras el almacén está desactivado, los originales ya guardados no se pueden abrir.",
  "Set how long originals are kept": "Definir cuánto tiempo se conservan los originales",
  "The store of original prompts could not be read.":
    "No se pudo leer el almacén de prompts originales.",
  "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first":
    "Desactivado: primero defina RAW_PROMPT_ENCRYPTION_KEY en el AI Gateway",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Desactivado: RAW_PROMPT_ENCRYPTION_KEY en el AI Gateway no tiene 32 bytes en base64",
  "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Desactivado: RAW_PROMPT_ENCRYPTION_KEY en el AI Gateway debe ser distinta de ENCRYPTION_KEY",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway":
    "Los prompts no se están guardando: RAW_PROMPT_ENCRYPTION_KEY no está definida en el AI Gateway",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64":
    "Los prompts no se están guardando: RAW_PROMPT_ENCRYPTION_KEY en el AI Gateway no tiene 32 bytes en base64",
  "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY":
    "Los prompts no se están guardando: RAW_PROMPT_ENCRYPTION_KEY en el AI Gateway debe ser distinta de ENCRYPTION_KEY",
  "Off: turn on the audit ledger first": "Desactivado: primero active el libro de auditoría",
  "{count} prompt could not be stored. Last: {time}":
    "No se pudo guardar {count} prompt. Último: {time}",
  "{count} prompts could not be stored. Last: {time}":
    "No se pudieron guardar {count} prompts. Último: {time}",
  "Keep original prompts": "Conservar los prompts originales",
  "Check these before you switch the store on.": "Revise estos puntos antes de activar el almacén.",
  "Switch on": "Activar",
  "Originals are encrypted. Only a custom role with the permission “Read original AI Gateway prompts” can read them, and each read is recorded in the audit ledger.":
    "Los originales están cifrados. Solo un rol personalizado con el permiso «Read original AI Gateway prompts» puede leerlos, y cada lectura queda anotada en el libro de auditoría.",
  "Prompts in the normal logs are redacted automatically, which can miss things. Logs already written stay as they are, but prompt previews in the response cache are cleared.":
    "Los prompts de los registros normales se censuran automáticamente, y algo puede pasarse por alto. Los registros ya escritos no cambian, pero se borran las vistas previas de prompts de la caché de respuestas.",
  "Model responses are logged as returned, without redaction.":
    "Las respuestas de los modelos se registran tal como se devuelven, sin censura.",
  "If the encryption key is lost, the stored prompts are gone.":
    "Si se pierde la clave de cifrado, los prompts guardados se pierden.",
  "The store grows quickly with agents, which send the whole conversation on every call.":
    "El almacén crece rápido con los agentes, que envían toda la conversación en cada llamada.",
  "The audit ledger cannot be turned off while the store is on.":
    "El libro de auditoría no se puede desactivar mientras el almacén está activado.",
  "Only an Admin can switch the store of original prompts on or off.":
    "Solo un administrador puede activar o desactivar el almacén de prompts originales.",
  "Turn on the audit ledger first.": "Primero active el libro de auditoría.",
  "The AI Gateway cannot use RAW_PROMPT_ENCRYPTION_KEY, so nothing was changed.":
    "El AI Gateway no puede usar RAW_PROMPT_ENCRYPTION_KEY, así que no se cambió nada.",
  "The store is busy with another change. Try again.":
    "El almacén está ocupado con otro cambio. Inténtelo de nuevo.",
  "The change could not be recorded in the audit ledger, so nothing was changed.":
    "No se pudo anotar el cambio en el libro de auditoría, así que no se cambió nada.",
  "The saved setting could not be read, so nothing was changed. Try again.":
    "No se pudo leer el ajuste guardado, así que no se cambió nada. Inténtelo de nuevo.",
  "The AI Gateway did not save the switch. Update the AI Gateway, then try again.":
    "El AI Gateway no guardó el cambio del interruptor. Actualice el AI Gateway e inténtelo de nuevo.",
  "The change could not be confirmed. Check the switch before you try again.":
    "No se pudo confirmar el cambio. Revise el interruptor antes de volver a intentarlo.",
  "When enabled, request prompts and model responses are stored in the spend logs. Disabled by default for privacy. In-app chat keeps only the last 3 messages and cuts long text to 2,048 characters. API calls are not cut.":
    "Cuando está activado, los prompts de las solicitudes y las respuestas de los modelos se guardan en los registros de gasto. Desactivado de forma predeterminada por privacidad. El chat de la aplicación conserva solo los 3 últimos mensajes y recorta los textos largos a 2048 caracteres. Las llamadas a la API no se recortan.",
  "The audit ledger cannot be turned off while original AI Gateway prompts are kept. Switch that store off first.":
    "El libro de auditoría no se puede desactivar mientras se conserven los prompts originales del AI Gateway. Primero desactive ese almacén.",
  "Open guardrail settings": "Abrir los ajustes de las barreras de protección",
  "This setting applies to all AI Gateway log types.":
    "Este ajuste se aplica a todos los tipos de registro del AI Gateway.",
  "Original prompts older than {days} days are deleted too.":
    "Los prompts originales de más de {days} días también se eliminan.",
  "Original prompts older than {days} days will be deleted permanently every day. Deleted prompts cannot be restored.":
    "Los prompts originales de más de {days} días se eliminarán de forma permanente cada día. Los prompts eliminados no se pueden recuperar.",
  "Leave empty to keep indefinitely. From {min} to {max} days.":
    "Déjelo vacío para conservarlos indefinidamente. De {min} a {max} días.",
};
