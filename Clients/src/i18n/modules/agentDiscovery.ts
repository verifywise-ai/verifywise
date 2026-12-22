// agentDiscovery strings for de, fr and es. English is the key.
// Spread into ../translations.ts. Other areas stay in that file for now.

export const de: Record<string, string> = {
  "Lifecycle": "Lebenszyklus",
  "Each stage shows who is in charge and when it happened":
    "Jede Phase zeigt, wer verantwortlich ist und wann sie stattfand",
  "Ownership & capabilities": "Verantwortung & Fähigkeiten",
  "Who is accountable, and what this agent can access":
    "Wer verantwortlich ist und worauf dieser Agent zugreifen kann",
  "Accountable owner": "Verantwortlicher Eigentümer",
  "No owner assigned": "Kein Eigentümer zugewiesen",
  "Access categories": "Zugriffskategorien",
  "None recorded": "Keine erfasst",
  "Governance actions taken on this agent": "Governance-Aktionen für diesen Agenten",
  "No activity recorded yet.": "Noch keine Aktivität erfasst.",
  "Agent not found": "Agent nicht gefunden",
  "Could not load this agent.": "Dieser Agent konnte nicht geladen werden.",
  "Back to AI agents": "Zurück zu KI-Agenten",
  "Accountable owners": "Verantwortliche Eigentümer",
  "Manually entered": "Manuell erfasst",
  "Inactive 30+ days": "Seit über 30 Tagen inaktiv",
  "Active (stale)": "Aktiv (veraltet)",
  "Stale: no activity from this agent for 30+ days. Re-sync or review whether it is still in use.":
    "Veraltet: seit über 30 Tagen keine Aktivität dieses Agenten. Synchronisieren Sie erneut oder prüfen Sie, ob er noch verwendet wird.",
  "Delete this agent?": "Diesen Agenten löschen?",
  "When you delete this agent, all data related to this agent will be removed. This action is non-recoverable.":
    "Wenn Sie diesen Agenten löschen, werden alle zugehörigen Daten entfernt. Diese Aktion kann nicht rückgängig gemacht werden.",
  "No agents found. Make sure the Azure AI Foundry extension is enabled and configured.":
    "Keine Agenten gefunden. Stellen Sie sicher, dass die Erweiterung Azure AI Foundry aktiviert und konfiguriert ist.",
  "Sync failed. Check that the Azure AI Foundry extension is enabled and configured.":
    "Synchronisierung fehlgeschlagen. Prüfen Sie, ob die Erweiterung Azure AI Foundry aktiviert und konfiguriert ist.",
  "Agent updated.": "Agent aktualisiert.",
  "Agent updated successfully.": "Agent erfolgreich aktualisiert.",
  "Agent added successfully.": "Agent erfolgreich hinzugefügt.",
  "Agent deleted successfully.": "Agent erfolgreich gelöscht.",
  "Failed to delete agent.": "Agent konnte nicht gelöscht werden.",
  "Updated {field}": "{field} aktualisiert",
  "Configure and sync": "Konfigurieren und synchronisieren",
  "Connect a source": "Quelle verbinden",
  "Review and govern": "Prüfen und steuern",
  "Unreviewed": "Nicht geprüft",
  "LAST ACTIVITY": "LETZTE AKTIVITÄT",
  "Permissions": "Berechtigungen",
  "PERMISSIONS": "BERECHTIGUNGEN",
  "Search agents...": "Agenten suchen...",
  "No agents discovered yet": "Noch keine Agenten erkannt",
  "Each discovered agent can be confirmed, rejected, or linked to a model in your inventory for compliance tracking.":
    "Jeder erkannte Agent kann für die Compliance-Verfolgung bestätigt, abgelehnt oder einem Modell in Ihrem Inventar zugeordnet werden.",
  "Automatically discover and inventory AI agents across your organization. Review discovered agents, confirm or reject them, and link them to your model inventory for governance tracking.":
    "KI-Agenten in Ihrer Organisation automatisch erkennen und inventarisieren. Erkannte Agenten prüfen, bestätigen oder ablehnen und für die Governance-Verfolgung mit Ihrem Modellinventar verknüpfen.",
  "After enabling the extension, add your project endpoint and API key in its settings. Then click Sync on this page to pull in your agents.":
    "Nach dem Aktivieren der Erweiterung fügen Sie in den Einstellungen Ihren Projekt-Endpunkt und API-Schlüssel hinzu. Klicken Sie dann auf dieser Seite auf Synchronisieren, um Ihre Agenten abzurufen.",
  "Agent discovery pulls AI agents from your cloud platforms. Enable the Azure AI Foundry extension to discover agents deployed in your Azure subscription.":
    "Die Agentenerkennung ruft KI-Agenten von Ihren Cloud-Plattformen ab. Aktivieren Sie die Azure-AI-Foundry-Erweiterung, um in Ihrem Azure-Abonnement bereitgestellte Agenten zu erkennen.",
  "Enable Azure AI Foundry": "Azure AI Foundry aktivieren",
  // Skills tab and form
  "Skills": "Skills",
  "skills": "Skills",
  "skill": "Skill",
  "Skills per page": "Skills pro Seite",
  "Showing": "Angezeigt:",
  "Current version": "Aktuelle Version",
  "Version {version} in review": "Version {version} in Prüfung",
  "Version {version} in draft": "Version {version} im Entwurf",
  "Keep a record of the skills your agents use, and review each version before it is approved.":
    "Erfassen Sie die Skills, die Ihre Agenten verwenden, und prüfen Sie jede Version vor der Genehmigung.",
  "Search skills": "Skills suchen",
  "No skills yet": "Noch keine Skills",
  "No skills match your filters": "Keine Skills entsprechen Ihren Filtern",
  "Could not load the skills.": "Die Skills konnten nicht geladen werden.",
  "Add skill": "Skill hinzufügen",
  "Edit skill": "Skill bearbeiten",
  "Paste a SKILL.md or write the text. It is saved as a draft.":
    "Fügen Sie eine SKILL.md ein oder schreiben Sie den Text. Er wird als Entwurf gespeichert.",
  "Change the draft. It is not submitted for review yet.":
    "Ändern Sie den Entwurf. Er ist noch nicht zur Prüfung eingereicht.",
  "Skill saved as a draft.": "Skill als Entwurf gespeichert.",
  "What the skill does and when an agent should use it":
    "Was der Skill tut und wann ein Agent ihn verwenden soll",
  "Skill text": "Skill-Text",
  "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text.":
    "Geben Sie keine Passwörter, Schlüssel oder anderen Geheimnisse ein. Nach der Genehmigung können alle in Ihrer Organisation diesen Text lesen.",
  "Source link": "Link zur Quelle",
  "The tools this skill uses, one per line":
    "Die Tools, die dieser Skill verwendet, eines pro Zeile",
  "Only an Admin can rename an approved skill.":
    "Nur ein Admin kann einen genehmigten Skill umbenennen.",
  "Could not save the skill. Try again.":
    "Der Skill konnte nicht gespeichert werden. Versuchen Sie es erneut.",
  "Could not save the changes. Try again.":
    "Die Änderungen konnten nicht gespeichert werden. Versuchen Sie es erneut.",
  "The new name is saved, the other changes are not.":
    "Der neue Name ist gespeichert, die anderen Änderungen nicht.",
  "Name is required": "Name ist erforderlich",
  "Name must be 255 characters or fewer": "Der Name darf höchstens 255 Zeichen lang sein",
  "Description is required": "Beschreibung ist erforderlich",
  "Description must be 1,024 characters or fewer":
    "Die Beschreibung darf höchstens 1.024 Zeichen lang sein",
  "Skill text is required": "Skill-Text ist erforderlich",
  "Skill text must be 100,000 characters or fewer":
    "Der Skill-Text darf höchstens 100.000 Zeichen lang sein",
  "Source link must start with http:// or https:// and be a valid address":
    "Der Link zur Quelle muss mit http:// oder https:// beginnen und eine gültige Adresse sein",
  "Source link must be 2,000 characters or fewer":
    "Der Link zur Quelle darf höchstens 2.000 Zeichen lang sein",
  "A skill can list up to 100 tools": "Ein Skill kann bis zu 100 Tools auflisten",
  "Each tool name must be 255 characters or fewer":
    "Jeder Tool-Name darf höchstens 255 Zeichen lang sein",
  // Skill refusals from the server, translated where they are shown
  "Another approved or retired skill already uses this name":
    "Ein anderer genehmigter oder stillgelegter Skill verwendet diesen Namen bereits",
  "This version changed since you opened it. Reload it and try again.":
    "Diese Version wurde geändert, seit Sie sie geöffnet haben. Laden Sie sie neu und versuchen Sie es erneut.",
  "This skill is retired. Restore it first.":
    "Dieser Skill ist stillgelegt. Stellen Sie ihn zuerst wieder her.",
  "Only a draft can be changed, submitted or discarded":
    "Nur ein Entwurf kann geändert, eingereicht oder verworfen werden",
  "You do not have permission to do this with the skill":
    "Sie haben keine Berechtigung, dies mit dem Skill zu tun",
  "Skill not found": "Skill nicht gefunden",
  "Version not found": "Version nicht gefunden",
  "The text contains a character that cannot be saved":
    "Der Text enthält ein Zeichen, das nicht gespeichert werden kann",
};

export const fr: Record<string, string> = {
  "Lifecycle": "Cycle de vie",
  "Each stage shows who is in charge and when it happened":
    "Chaque étape indique qui en est responsable et quand elle a eu lieu",
  "Ownership & capabilities": "Responsabilité et capacités",
  "Who is accountable, and what this agent can access":
    "Qui est responsable et à quoi cet agent peut accéder",
  "Accountable owner": "Propriétaire responsable",
  "No owner assigned": "Aucun propriétaire attribué",
  "Access categories": "Catégories d'accès",
  "None recorded": "Aucune enregistrée",
  "Governance actions taken on this agent": "Actions de gouvernance effectuées sur cet agent",
  "No activity recorded yet.": "Aucune activité enregistrée pour le moment.",
  "Agent not found": "Agent introuvable",
  "Could not load this agent.": "Impossible de charger cet agent.",
  "Back to AI agents": "Retour aux agents IA",
  "Accountable owners": "Propriétaires responsables",
  "Manually entered": "Saisi manuellement",
  "Inactive 30+ days": "Inactif depuis plus de 30 jours",
  "Active (stale)": "Actif (périmé)",
  "Stale: no activity from this agent for 30+ days. Re-sync or review whether it is still in use.":
    "Périmé : aucune activité de cet agent depuis plus de 30 jours. Resynchronisez ou vérifiez s'il est toujours utilisé.",
  "Delete this agent?": "Supprimer cet agent ?",
  "When you delete this agent, all data related to this agent will be removed. This action is non-recoverable.":
    "Si vous supprimez cet agent, toutes les données associées seront supprimées. Cette action est irréversible.",
  "No agents found. Make sure the Azure AI Foundry extension is enabled and configured.":
    "Aucun agent trouvé. Vérifiez que l'extension Azure AI Foundry est activée et configurée.",
  "Sync failed. Check that the Azure AI Foundry extension is enabled and configured.":
    "Échec de la synchronisation. Vérifiez que l'extension Azure AI Foundry est activée et configurée.",
  "Agent updated.": "Agent mis à jour.",
  "Agent updated successfully.": "Agent mis à jour avec succès.",
  "Agent added successfully.": "Agent ajouté avec succès.",
  "Agent deleted successfully.": "Agent supprimé avec succès.",
  "Failed to delete agent.": "Impossible de supprimer l'agent.",
  "Updated {field}": "{field} mis à jour",
  "Configure and sync": "Configurer et synchroniser",
  "Connect a source": "Connecter une source",
  "Review and govern": "Examiner et gouverner",
  "Unreviewed": "Non examiné",
  "LAST ACTIVITY": "DERNIÈRE ACTIVITÉ",
  "Permissions": "Autorisations",
  "PERMISSIONS": "AUTORISATIONS",
  "Search agents...": "Rechercher des agents...",
  "No agents discovered yet": "Aucun agent découvert pour le moment",
  "Each discovered agent can be confirmed, rejected, or linked to a model in your inventory for compliance tracking.":
    "Chaque agent découvert peut être confirmé, rejeté ou relié à un modèle de votre inventaire pour le suivi de conformité.",
  "Automatically discover and inventory AI agents across your organization. Review discovered agents, confirm or reject them, and link them to your model inventory for governance tracking.":
    "Découvrez et inventoriez automatiquement les agents IA dans votre organisation. Examinez les agents découverts, confirmez-les ou rejetez-les, et reliez-les à votre inventaire de modèles pour le suivi de gouvernance.",
  "After enabling the extension, add your project endpoint and API key in its settings. Then click Sync on this page to pull in your agents.":
    "Après avoir activé l'extension, ajoutez votre point de terminaison de projet et votre clé API dans ses paramètres. Cliquez ensuite sur Synchroniser sur cette page pour importer vos agents.",
  "Agent discovery pulls AI agents from your cloud platforms. Enable the Azure AI Foundry extension to discover agents deployed in your Azure subscription.":
    "La découverte d'agents récupère les agents IA depuis vos plateformes cloud. Activez l'extension Azure AI Foundry pour découvrir les agents déployés dans votre abonnement Azure.",
  "Enable Azure AI Foundry": "Activer Azure AI Foundry",
  // Skills tab and form
  "Skills": "Compétences",
  "skills": "compétences",
  "skill": "compétence",
  "Skills per page": "Compétences par page",
  "Showing": "Affichage de",
  "Current version": "Version actuelle",
  "Version {version} in review": "Version {version} en examen",
  "Version {version} in draft": "Version {version} en brouillon",
  "Keep a record of the skills your agents use, and review each version before it is approved.":
    "Recensez les compétences utilisées par vos agents et examinez chaque version avant son approbation.",
  "Search skills": "Rechercher des compétences",
  "No skills yet": "Aucune compétence pour le moment",
  "No skills match your filters": "Aucune compétence ne correspond à vos filtres",
  "Could not load the skills.": "Impossible de charger les compétences.",
  "Add skill": "Ajouter une compétence",
  "Edit skill": "Modifier la compétence",
  "Paste a SKILL.md or write the text. It is saved as a draft.":
    "Collez un fichier SKILL.md ou rédigez le texte. Il est enregistré comme brouillon.",
  "Change the draft. It is not submitted for review yet.":
    "Modifiez le brouillon. Il n'est pas encore soumis pour examen.",
  "Skill saved as a draft.": "Compétence enregistrée comme brouillon.",
  "What the skill does and when an agent should use it":
    "Ce que fait la compétence et quand un agent doit l'utiliser",
  "Skill text": "Texte de la compétence",
  "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text.":
    "N'incluez pas de mots de passe, de clés ou d'autres secrets. Une fois approuvé, ce texte est lisible par toute votre organisation.",
  "Source link": "Lien vers la source",
  "The tools this skill uses, one per line":
    "Les outils utilisés par cette compétence, un par ligne",
  "Only an Admin can rename an approved skill.":
    "Seul un Admin peut renommer une compétence approuvée.",
  "Could not save the skill. Try again.": "Impossible d'enregistrer la compétence. Réessayez.",
  "Could not save the changes. Try again.":
    "Impossible d'enregistrer les modifications. Réessayez.",
  "The new name is saved, the other changes are not.":
    "Le nouveau nom est enregistré, mais pas les autres modifications.",
  "Name is required": "Le nom est obligatoire",
  "Name must be 255 characters or fewer": "Le nom ne doit pas dépasser 255 caractères",
  "Description is required": "La description est obligatoire",
  "Description must be 1,024 characters or fewer":
    "La description ne doit pas dépasser 1 024 caractères",
  "Skill text is required": "Le texte de la compétence est obligatoire",
  "Skill text must be 100,000 characters or fewer":
    "Le texte de la compétence ne doit pas dépasser 100 000 caractères",
  "Source link must start with http:// or https:// and be a valid address":
    "Le lien vers la source doit commencer par http:// ou https:// et être une adresse valide",
  "Source link must be 2,000 characters or fewer":
    "Le lien vers la source ne doit pas dépasser 2 000 caractères",
  "A skill can list up to 100 tools": "Une compétence peut répertorier jusqu'à 100 outils",
  "Each tool name must be 255 characters or fewer":
    "Chaque nom d'outil ne doit pas dépasser 255 caractères",
  // Skill refusals from the server, translated where they are shown
  "Another approved or retired skill already uses this name":
    "Une autre compétence approuvée ou retirée utilise déjà ce nom",
  "This version changed since you opened it. Reload it and try again.":
    "Cette version a changé depuis que vous l'avez ouverte. Rechargez-la et réessayez.",
  "This skill is retired. Restore it first.": "Cette compétence est retirée. Restaurez-la d'abord.",
  "Only a draft can be changed, submitted or discarded":
    "Seul un brouillon peut être modifié, soumis ou supprimé",
  "You do not have permission to do this with the skill":
    "Vous n'avez pas l'autorisation d'effectuer cette action sur la compétence",
  "Skill not found": "Compétence introuvable",
  "Version not found": "Version introuvable",
  "The text contains a character that cannot be saved":
    "Le texte contient un caractère qui ne peut pas être enregistré",
};

export const es: Record<string, string> = {
  "Lifecycle": "Ciclo de vida",
  "Each stage shows who is in charge and when it happened":
    "Cada etapa muestra quién es responsable y cuándo ocurrió",
  "Ownership & capabilities": "Responsabilidad y capacidades",
  "Who is accountable, and what this agent can access":
    "Quién es responsable y a qué puede acceder este agente",
  "Accountable owner": "Propietario responsable",
  "No owner assigned": "Ningún propietario asignado",
  "Access categories": "Categorías de acceso",
  "None recorded": "Ninguna registrada",
  "Governance actions taken on this agent": "Acciones de gobernanza realizadas sobre este agente",
  "No activity recorded yet.": "Aún no se ha registrado ninguna actividad.",
  "Agent not found": "Agente no encontrado",
  "Could not load this agent.": "No se pudo cargar este agente.",
  "Back to AI agents": "Volver a agentes de IA",
  "Accountable owners": "Propietarios responsables",
  "Manually entered": "Introducido manualmente",
  "Inactive 30+ days": "Inactivo desde hace más de 30 días",
  "Active (stale)": "Activo (obsoleto)",
  "Stale: no activity from this agent for 30+ days. Re-sync or review whether it is still in use.":
    "Obsoleto: este agente no tiene actividad desde hace más de 30 días. Vuelva a sincronizar o revise si sigue en uso.",
  "Delete this agent?": "¿Eliminar este agente?",
  "When you delete this agent, all data related to this agent will be removed. This action is non-recoverable.":
    "Si elimina este agente, se eliminarán todos los datos relacionados con él. Esta acción no se puede deshacer.",
  "No agents found. Make sure the Azure AI Foundry extension is enabled and configured.":
    "No se encontraron agentes. Asegúrese de que la extensión Azure AI Foundry esté habilitada y configurada.",
  "Sync failed. Check that the Azure AI Foundry extension is enabled and configured.":
    "La sincronización falló. Compruebe que la extensión Azure AI Foundry esté habilitada y configurada.",
  "Agent updated.": "Agente actualizado.",
  "Agent updated successfully.": "Agente actualizado correctamente.",
  "Agent added successfully.": "Agente añadido correctamente.",
  "Agent deleted successfully.": "Agente eliminado correctamente.",
  "Failed to delete agent.": "No se pudo eliminar el agente.",
  "Updated {field}": "{field} actualizado",
  "Configure and sync": "Configurar y sincronizar",
  "Connect a source": "Conectar una fuente",
  "Review and govern": "Revisar y gobernar",
  "Unreviewed": "Sin revisar",
  "LAST ACTIVITY": "ÚLTIMA ACTIVIDAD",
  "Permissions": "Permisos",
  "PERMISSIONS": "PERMISOS",
  "Search agents...": "Buscar agentes...",
  "No agents discovered yet": "Aún no se ha descubierto ningún agente",
  "Each discovered agent can be confirmed, rejected, or linked to a model in your inventory for compliance tracking.":
    "Cada agente descubierto puede confirmarse, rechazarse o vincularse a un modelo de su inventario para el seguimiento del cumplimiento.",
  "Automatically discover and inventory AI agents across your organization. Review discovered agents, confirm or reject them, and link them to your model inventory for governance tracking.":
    "Descubra e inventaríe automáticamente los agentes de IA en toda su organización. Revise los agentes descubiertos, confírmelos o rechácelos y vincúlelos a su inventario de modelos para el seguimiento de la gobernanza.",
  "After enabling the extension, add your project endpoint and API key in its settings. Then click Sync on this page to pull in your agents.":
    "Después de activar la extensión, añada su punto de conexión del proyecto y la clave API en sus ajustes. Luego, haga clic en Sincronizar en esta página para importar sus agentes.",
  "Agent discovery pulls AI agents from your cloud platforms. Enable the Azure AI Foundry extension to discover agents deployed in your Azure subscription.":
    "El descubrimiento de agentes extrae los agentes de IA de sus plataformas en la nube. Active la extensión de Azure AI Foundry para descubrir agentes desplegados en su suscripción de Azure.",
  "Enable Azure AI Foundry": "Activar Azure AI Foundry",
  // Skills tab and form
  "Skills": "Habilidades",
  "skills": "habilidades",
  "skill": "habilidad",
  "Skills per page": "Habilidades por página",
  "Showing": "Mostrando",
  "Current version": "Versión actual",
  "Version {version} in review": "Versión {version} en revisión",
  "Version {version} in draft": "Versión {version} en borrador",
  "Keep a record of the skills your agents use, and review each version before it is approved.":
    "Lleve un registro de las habilidades que usan sus agentes y revise cada versión antes de aprobarla.",
  "Search skills": "Buscar habilidades",
  "No skills yet": "Aún no hay habilidades",
  "No skills match your filters": "Ninguna habilidad coincide con sus filtros",
  "Could not load the skills.": "No se pudieron cargar las habilidades.",
  "Add skill": "Añadir habilidad",
  "Edit skill": "Editar habilidad",
  "Paste a SKILL.md or write the text. It is saved as a draft.":
    "Pegue un SKILL.md o escriba el texto. Se guarda como borrador.",
  "Change the draft. It is not submitted for review yet.":
    "Modifique el borrador. Aún no se ha enviado a revisión.",
  "Skill saved as a draft.": "Habilidad guardada como borrador.",
  "What the skill does and when an agent should use it":
    "Qué hace la habilidad y cuándo debe usarla un agente",
  "Skill text": "Texto de la habilidad",
  "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text.":
    "No incluya contraseñas, claves ni otros secretos. Una vez aprobado, todos en su organización pueden leer este texto.",
  "Source link": "Enlace a la fuente",
  "The tools this skill uses, one per line":
    "Las herramientas que usa esta habilidad, una por línea",
  "Only an Admin can rename an approved skill.":
    "Solo un Admin puede cambiar el nombre de una habilidad aprobada.",
  "Could not save the skill. Try again.": "No se pudo guardar la habilidad. Inténtelo de nuevo.",
  "Could not save the changes. Try again.":
    "No se pudieron guardar los cambios. Inténtelo de nuevo.",
  "The new name is saved, the other changes are not.":
    "El nuevo nombre está guardado, pero los demás cambios no.",
  "Name is required": "El nombre es obligatorio",
  "Name must be 255 characters or fewer": "El nombre debe tener 255 caracteres como máximo",
  "Description is required": "La descripción es obligatoria",
  "Description must be 1,024 characters or fewer":
    "La descripción debe tener 1.024 caracteres como máximo",
  "Skill text is required": "El texto de la habilidad es obligatorio",
  "Skill text must be 100,000 characters or fewer":
    "El texto de la habilidad debe tener 100.000 caracteres como máximo",
  "Source link must start with http:// or https:// and be a valid address":
    "El enlace a la fuente debe empezar por http:// o https:// y ser una dirección válida",
  "Source link must be 2,000 characters or fewer":
    "El enlace a la fuente debe tener 2.000 caracteres como máximo",
  "A skill can list up to 100 tools": "Una habilidad puede incluir hasta 100 herramientas",
  "Each tool name must be 255 characters or fewer":
    "Cada nombre de herramienta debe tener 255 caracteres como máximo",
  // Skill refusals from the server, translated where they are shown
  "Another approved or retired skill already uses this name":
    "Otra habilidad aprobada o retirada ya usa este nombre",
  "This version changed since you opened it. Reload it and try again.":
    "Esta versión ha cambiado desde que la abrió. Vuelva a cargarla e inténtelo de nuevo.",
  "This skill is retired. Restore it first.": "Esta habilidad está retirada. Restáurela primero.",
  "Only a draft can be changed, submitted or discarded":
    "Solo se puede modificar, enviar o descartar un borrador",
  "You do not have permission to do this with the skill":
    "No tiene permiso para hacer esto con la habilidad",
  "Skill not found": "Habilidad no encontrada",
  "Version not found": "Versión no encontrada",
  "The text contains a character that cannot be saved":
    "El texto contiene un carácter que no se puede guardar",
};
