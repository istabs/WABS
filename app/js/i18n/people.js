/* Traduções (en/fr/de) de utilizadores, responsáveis e tarefas — chave = texto em português. Ver app/js/i18n.js. */
(function (root, factory) {
  factory(typeof module === 'object' && module.exports ? require('../i18n.js') : root.WF.i18n);
})(typeof self !== 'undefined' ? self : globalThis, function (i18n) {
  i18n.add({
    'utilizadores: versão de esquema não suportada ({s})': { en: 'users: unsupported schema version ({s})', fr: 'utilisateurs : version de schéma non prise en charge ({s})', de: 'Benutzer: nicht unterstützte Schemaversion ({s})' },
    '{id} (removido)': { en: '{id} (removed)', fr: '{id} (retiré)', de: '{id} (entfernt)' },
    'Sem responsável': { en: 'Unassigned', fr: 'Sans responsable', de: 'Nicht zugewiesen' },
    'Responsáveis': { en: 'Assignees', fr: 'Responsables', de: 'Zuständige' },
    'Responsáveis: {names}': { en: 'Assignees: {names}', fr: 'Responsables : {names}', de: 'Zuständige: {names}' },
    'Responsáveis de «{name}»': { en: 'Assignees of "{name}"', fr: 'Responsables de « {name} »', de: 'Zuständige für „{name}“' },
    'Responsáveis alterados': { en: 'Assignees changed', fr: 'Responsables modifiés', de: 'Zuständige geändert' },
    'Responsáveis habituais; podem ser trocados em cada instância.': { en: 'Usual assignees; they can be changed in each instance.', fr: 'Responsables habituels ; ils peuvent être changés dans chaque instance.', de: 'Übliche Zuständige; sie können in jeder Instanz geändert werden.' },
    'Alterar…': { en: 'Change…', fr: 'Modifier…', de: 'Ändern…' },
    'Repor os do workflow': { en: 'Restore from workflow', fr: 'Rétablir ceux du workflow', de: 'Aus dem Workflow übernehmen' },
    'Ainda não há utilizadores nesta pasta.': { en: 'There are no users in this folder yet.', fr: 'Il n\'y a pas encore d\'utilisateurs dans ce dossier.', de: 'In diesem Ordner gibt es noch keine Benutzer.' },
    'Gerir utilizadores': { en: 'Manage users', fr: 'Gérer les utilisateurs', de: 'Benutzer verwalten' },
    'Todas as pessoas': { en: 'Everyone', fr: 'Tout le monde', de: 'Alle Personen' },
    'Eu': { en: 'Me', fr: 'Moi', de: 'Ich' },
    'Eu ({name})': { en: 'Me ({name})', fr: 'Moi ({name})', de: 'Ich ({name})' },
    'Eu: {name}': { en: 'Me: {name}', fr: 'Moi : {name}', de: 'Ich: {name}' },
    'Quem sou eu?': { en: 'Who am I?', fr: 'Qui suis-je ?', de: 'Wer bin ich?' },
    'Quem é, para filtrar as suas tarefas (guardado só neste browser; não é autenticação)': { en: 'Who you are, to filter your tasks (stored in this browser only; not a login)', fr: 'Qui vous êtes, pour filtrer vos tâches (enregistré dans ce navigateur uniquement ; pas une authentification)', de: 'Wer Sie sind, um Ihre Aufgaben zu filtern (nur in diesem Browser gespeichert; keine Anmeldung)' },
    'Utilizadores': { en: 'Users', fr: 'Utilisateurs', de: 'Benutzer' },
    'Novo utilizador': { en: 'New user', fr: 'Nouvel utilisateur', de: 'Neuer Benutzer' },
    'Utilizador criado.': { en: 'User created.', fr: 'Utilisateur créé.', de: 'Benutzer erstellt.' },
    'Mudar o nome': { en: 'Rename', fr: 'Renommer', de: 'Umbenennen' },
    'Nome alterado.': { en: 'Name changed.', fr: 'Nom modifié.', de: 'Name geändert.' },
    'Remover utilizador': { en: 'Remove user', fr: 'Retirer l\'utilisateur', de: 'Benutzer entfernen' },
    'Remover «{name}»? As atividades que lhe estão atribuídas não mudam: passam a mostrar «{id} (removido)».': { en: 'Remove "{name}"? Activities assigned to this person do not change: they will show "{id} (removed)".', fr: 'Retirer « {name} » ? Les activités qui lui sont attribuées ne changent pas : elles afficheront « {id} (retiré) ».', de: '„{name}“ entfernen? Die zugewiesenen Aktivitäten ändern sich nicht: Sie zeigen dann „{id} (entfernt)“.' },
    'Utilizador removido.': { en: 'User removed.', fr: 'Utilisateur retiré.', de: 'Benutzer entfernt.' },
    'Já existe um utilizador com este nome.': { en: 'There is already a user with this name.', fr: 'Il existe déjà un utilisateur avec ce nom.', de: 'Es gibt bereits einen Benutzer mit diesem Namen.' },
    'Identificador': { en: 'Identifier', fr: 'Identifiant', de: 'Kennung' },
    'Pessoas a quem se podem atribuir atividades. Não há autenticação: qualquer pessoa com acesso à pasta vê e altera tudo.': { en: 'People activities can be assigned to. There is no login: anyone with access to the folder sees and can change everything.', fr: 'Personnes à qui des activités peuvent être attribuées. Il n\'y a pas d\'authentification : toute personne ayant accès au dossier voit et peut tout modifier.', de: 'Personen, denen Aktivitäten zugewiesen werden können. Es gibt keine Anmeldung: Wer Zugriff auf den Ordner hat, sieht alles und kann alles ändern.' },
    'Tarefas': { en: 'Tasks', fr: 'Tâches', de: 'Aufgaben' },
    'Nenhuma tarefa corresponde ao filtro.': { en: 'No task matches the filter.', fr: 'Aucune tâche ne correspond au filtre.', de: 'Keine Aufgabe entspricht dem Filter.' },
    'Não há nada para fazer.': { en: 'There is nothing to do.', fr: 'Il n\'y a rien à faire.', de: 'Es gibt nichts zu tun.' },
    'Para ver só as suas tarefas, escolha quem é no cabeçalho.': { en: 'To see only your tasks, choose who you are in the header.', fr: 'Pour ne voir que vos tâches, indiquez qui vous êtes dans l\'en-tête.', de: 'Um nur Ihre Aufgaben zu sehen, wählen Sie in der Kopfzeile aus, wer Sie sind.' },
    '{n} instância(s) com erro não aparecem aqui; veja a lista de instâncias.': { en: '{n} instance(s) with errors are not shown here; see the instance list.', fr: '{n} instance(s) en erreur ne figurent pas ici ; voir la liste des instances.', de: '{n} fehlerhafte Instanz(en) werden hier nicht angezeigt; siehe Instanzliste.' },
    'Filtrar por tarefa ou instância…': { en: 'Filter by task or instance…', fr: 'Filtrer par tâche ou instance…', de: 'Nach Aufgabe oder Instanz filtern…' }
  });
});
