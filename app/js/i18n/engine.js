/* Traduções (en/fr/de) — chave = texto em português. Ver app/js/i18n.js. */
(function (root, factory) {
  factory(typeof module === 'object' && module.exports ? require('../i18n.js') : root.WF.i18n);
})(typeof self !== 'undefined' ? self : globalThis, function (i18n) {
  i18n.add({
    // engine.js — condições
    // engine.js — avisos
    'A junção paralela «{name}» espera por um ramo que não foi seguido.': { en: 'The parallel join "{name}" is waiting for a branch that was not followed.', fr: 'La jonction parallèle «{name}» attend une branche qui n\'a pas été suivie.', de: 'Der parallele Zusammenführungs-Gateway „{name}“ wartet auf einen Zweig, der nicht verfolgt wurde.' },
    'Obrigatórios: {checked}/{total} marcados': { en: 'Required: {checked}/{total} checked', fr: 'Obligatoires : {checked}/{total} cochés', de: 'Pflicht: {checked}/{total} abgehakt' },
    'Sem entregáveis obrigatórios': { en: 'No required deliverables', fr: 'Aucun deliverable obligatoire', de: 'Keine Pflicht-Deliverables' },
    'A junção paralela {name} espera por um ramo que não foi seguido.': { en: 'The parallel join {name} is waiting for a branch that was not followed.', fr: 'La jonction parallèle {name} attend une branche qui n\'a pas été suivie.', de: 'Der parallele Zusammenführungs-Gateway {name} wartet auf einen Zweig, der nicht verfolgt wurde.' },
    // engine.js — impacto
    'Estado: {from} → {to}': { en: 'Status: {from} → {to}', fr: 'État : {from} → {to}', de: 'Status: {from} → {to}' },
    'Passa a ativa: {names}': { en: 'Becomes active: {names}', fr: 'Devient active : {names}', de: 'Wird aktiv: {names}' },
    'Deixa de estar ativa: {names}': { en: 'No longer active: {names}', fr: 'N\'est plus active : {names}', de: 'Nicht mehr aktiv: {names}' },
    '{count} registo(s) passam a órfão(s)': { en: '{count} record(s) become orphaned', fr: '{count} enregistrement(s) deviennent orphelin(s)', de: '{count} Eintrag/Einträge werden verwaist' },
    'Concluída(s) sem cumprir a nova condição: {names}': { en: 'Completed without meeting the new condition: {names}', fr: 'Terminée(s) sans remplir la nouvelle condition : {names}', de: 'Abgeschlossen ohne die neue Bedingung zu erfüllen: {names}' },
    // engine.js — erros
    'A instância está cancelada.': { en: 'The instance is cancelled.', fr: 'L\'instance est annulée.', de: 'Die Instanz ist abgebrochen.' },
    'Atividade inexistente: {id}': { en: 'Activity does not exist: {id}', fr: 'Activité inexistante : {id}', de: 'Aktivität existiert nicht: {id}' },
    'A atividade já está concluída; reabra-a para alterar os entregáveis.': { en: 'The activity is already completed; reopen it to change the deliverables.', fr: 'L\'activité est déjà terminée ; rouvrez-la pour modifier les deliverables.', de: 'Die Aktivität ist bereits abgeschlossen; öffnen Sie sie erneut, um die Deliverables zu ändern.' },
    'Entregável inexistente: {id}': { en: 'Deliverable does not exist: {id}', fr: 'Deliverable inexistant : {id}', de: 'Deliverable existiert nicht: {id}' },
    'Opção inválida.': { en: 'Invalid option.', fr: 'Option invalide.', de: 'Ungültige Option.' },
    'Data inválida (use AAAA-MM-DD).': { en: 'Invalid date (use YYYY-MM-DD).', fr: 'Date invalide (utilisez AAAA-MM-JJ).', de: 'Ungültiges Datum (verwenden Sie JJJJ-MM-TT).' },
    'Valor inválido (use o formato 1.234,50 €).': { en: 'Invalid amount (use the format 1.234,50 €).', fr: 'Montant invalide (utilisez le format 1.234,50 €).', de: 'Ungültiger Betrag (verwenden Sie das Format 1.234,50 €).' },
    'Número inteiro inválido (use o formato 1.234).': { en: 'Invalid integer (use the format 1.234).', fr: 'Entier invalide (utilisez le format 1.234).', de: 'Ungültige Ganzzahl (Format 1.234 verwenden).' },
    'Número real inválido (use o formato 1.234,56).': { en: 'Invalid real number (use the format 1.234,56).', fr: 'Nombre réel invalide (utilisez le format 1.234,56).', de: 'Ungültige reelle Zahl (Format 1.234,56 verwenden).' },
    'Só é possível concluir uma atividade ativa.': { en: 'Only an active activity can be completed.', fr: 'Seule une activité active peut être terminée.', de: 'Nur eine aktive Aktivität kann abgeschlossen werden.' },
    'A condição dos entregáveis não está cumprida ({rule}).': { en: 'The deliverables condition is not met ({rule}).', fr: 'La condition des deliverables n\'est pas remplie ({rule}).', de: 'Die Bedingung der Deliverables ist nicht erfüllt ({rule}).' },
    'A atividade já está concluída.': { en: 'The activity is already completed.', fr: 'L\'activité est déjà terminée.', de: 'Die Aktivität ist bereits abgeschlossen.' },
    'É obrigatório indicar uma justificação.': { en: 'A justification is required.', fr: 'Une justification est obligatoire.', de: 'Eine Begründung ist erforderlich.' },
    'A atividade não está concluída.': { en: 'The activity is not completed.', fr: 'L\'activité n\'est pas terminée.', de: 'Die Aktivität ist nicht abgeschlossen.' },
    'Data/hora inválida.': { en: 'Invalid date/time.', fr: 'Date/heure invalide.', de: 'Ungültiges Datum/ungültige Uhrzeit.' },
    'A conclusão não pode ser anterior ao início da atividade.': { en: 'The completion cannot be earlier than the start of the activity.', fr: 'La fin ne peut pas être antérieure au début de l\'activité.', de: 'Der Abschluss darf nicht vor dem Beginn der Aktivität liegen.' },
    'Só é possível editar o início de uma atividade ativa ou concluída.': { en: 'The start can only be edited for an active or completed activity.', fr: 'Le début ne peut être modifié que pour une activité active ou terminée.', de: 'Der Beginn kann nur bei einer aktiven oder abgeschlossenen Aktivität bearbeitet werden.' },
    'O início não pode ser posterior à conclusão.': { en: 'The start cannot be later than the completion.', fr: 'Le début ne peut pas être postérieur à la fin.', de: 'Der Beginn darf nicht nach dem Abschluss liegen.' },
    'Evento de fronteira inexistente: {id}': { en: 'Boundary event does not exist: {id}', fr: 'Événement limite inexistant : {id}', de: 'Grenzereignis existiert nicht: {id}' },
    'Este evento já foi disparado.': { en: 'This event has already been triggered.', fr: 'Cet événement a déjà été déclenché.', de: 'Dieses Ereignis wurde bereits ausgelöst.' },
    'O evento só pode ser disparado enquanto a atividade «{name}» está ativa.': { en: 'The event can only be triggered while the activity "{name}" is active.', fr: 'L\'événement ne peut être déclenché que tant que l\'activité «{name}» est active.', de: 'Das Ereignis kann nur ausgelöst werden, solange die Aktivität „{name}“ aktiv ist.' },
    'Gateway exclusivo inexistente: {id}': { en: 'Exclusive gateway does not exist: {id}', fr: 'Passerelle exclusive inexistante : {id}', de: 'Exklusives Gateway existiert nicht: {id}' },
    'O fluxo {id} não sai deste gateway.': { en: 'Flow {id} does not leave this gateway.', fr: 'Le flux {id} ne part pas de cette passerelle.', de: 'Der Fluss {id} geht nicht von diesem Gateway aus.' },
    'Este gateway não está a aguardar decisão.': { en: 'This gateway is not awaiting a decision.', fr: 'Cette passerelle n\'attend pas de décision.', de: 'Dieses Gateway wartet nicht auf eine Entscheidung.' },
    'Este gateway não tem decisão gravada.': { en: 'This gateway has no recorded decision.', fr: 'Cette passerelle n\'a pas de décision enregistrée.', de: 'Dieses Gateway hat keine gespeicherte Entscheidung.' },
    'A instância não está cancelada.': { en: 'The instance is not cancelled.', fr: 'L\'instance n\'est pas annulée.', de: 'Die Instanz ist nicht abgebrochen.' },
    // bpmn-graph.js
    '«{name}»': { en: '"{name}"', fr: '«{name}»', de: '„{name}“' },
    'Gateway inclusivo {label} não é suportado; é tratado como exclusivo.': { en: 'Inclusive gateway {label} is not supported; it is treated as exclusive.', fr: 'La passerelle inclusive {label} n\'est pas prise en charge ; elle est traitée comme exclusive.', de: 'Inklusives Gateway {label} wird nicht unterstützt; es wird als exklusiv behandelt.' },
    'Gateway baseado em eventos {label} não é suportado; é tratado como exclusivo.': { en: 'Event-based gateway {label} is not supported; it is treated as exclusive.', fr: 'La passerelle basée sur les événements {label} n\'est pas prise en charge ; elle est traitée comme exclusive.', de: 'Ereignisbasiertes Gateway {label} wird nicht unterstützt; es wird als exklusiv behandelt.' },
    'Gateway complexo {label} não é suportado; é tratado como exclusivo.': { en: 'Complex gateway {label} is not supported; it is treated as exclusive.', fr: 'La passerelle complexe {label} n\'est pas prise en charge ; elle est traitée comme exclusive.', de: 'Komplexes Gateway {label} wird nicht unterstützt; es wird als exklusiv behandelt.' },
    'Fluxo {id} liga elementos inexistentes ou não suportados; ignorado.': { en: 'Flow {id} connects non-existent or unsupported elements; ignored.', fr: 'Le flux {id} relie des éléments inexistants ou non pris en charge ; ignoré.', de: 'Der Fluss {id} verbindet nicht vorhandene oder nicht unterstützte Elemente; ignoriert.' },
    'O evento de fronteira {label} não está ligado a uma atividade; é ignorado.': { en: 'The boundary event {label} is not attached to an activity; it is ignored.', fr: 'L\'événement limite {label} n\'est pas rattaché à une activité ; il est ignoré.', de: 'Das Grenzereignis {label} ist an keine Aktivität angeheftet; es wird ignoriert.' },
    'O diagrama não tem evento de início.': { en: 'The diagram has no start event.', fr: 'Le diagramme n\'a pas d\'événement de début.', de: 'Das Diagramm hat kein Startereignis.' },
    'O interior do sub-processo {label} é ignorado; conta como uma só atividade.': { en: 'The inside of sub-process {label} is ignored; it counts as a single activity.', fr: 'L\'intérieur du sous-processus {label} est ignoré ; il compte comme une seule activité.', de: 'Das Innere des Teilprozesses {label} wird ignoriert; er zählt als eine einzige Aktivität.' },
    'O interior do sub-processo {label} é ignorado; conta como uma só atividade. Pode passar a segui-lo nas opções do sub-processo.': { en: 'The inside of sub-process {label} is ignored; it counts as a single activity. You can follow it through the sub-process options.', fr: 'L\'intérieur du sous-processus {label} est ignoré ; il compte comme une seule activité. Vous pouvez le suivre via les options du sous-processus.', de: 'Das Innere des Teilprozesses {label} wird ignoriert; er zählt als eine einzige Aktivität. Sie können ihm über die Optionen des Teilprozesses folgen.' },
    'O sub-processo {label} não tem evento de início; começa pelos elementos sem entradas.': { en: 'Sub-process {label} has no start event; it begins at the elements with no incoming flow.', fr: 'Le sous-processus {label} n\'a pas d\'événement de début ; il commence par les éléments sans flux entrant.', de: 'Der Teilprozess {label} hat kein Startereignis; er beginnt bei den Elementen ohne eingehenden Fluss.' },
    'O sub-processo {label} não tem nenhum elemento sem saídas; nunca termina.': { en: 'Sub-process {label} has no element without outgoing flows; it never finishes.', fr: 'Le sous-processus {label} n\'a aucun élément sans flux sortant ; il ne se termine jamais.', de: 'Der Teilprozess {label} hat kein Element ohne ausgehenden Fluss; er endet nie.' },
    'Elemento {type} {label} não é suportado; é tratado como passagem.': { en: 'Element {type} {label} is not supported; it is treated as a pass-through.', fr: 'L\'élément {type} {label} n\'est pas pris en charge ; il est traité comme un passage.', de: 'Element {type} {label} wird nicht unterstützt; es wird als Durchlauf behandelt.' },
    'O diagrama não contém nenhum processo.': { en: 'The diagram contains no process.', fr: 'Le diagramme ne contient aucun processus.', de: 'Das Diagramm enthält keinen Prozess.' },
    'XML BPMN inválido.': { en: 'Invalid BPMN XML.', fr: 'XML BPMN invalide.', de: 'Ungültiges BPMN-XML.' }
  });
});
