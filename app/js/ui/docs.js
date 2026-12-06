/* Documentos locais: ligações "docs:pasta/ficheiro.pdf", relativas a uma pasta escolhida no browser (só leitura). */
(function () {
  var ui = WF.ui, S = WF.storage, t = WF.i18n.t;
  var docs = null, loaded = false;   // DocsFolder escolhida (ou null)

  ui.docs = {
    // Pasta guardada de uma sessão anterior (carrega uma vez)
    load: async function () {
      if (!loaded) { loaded = true; try { docs = await S.restoreDocs(); } catch (e) { docs = null; } }
      return docs;
    },
    name: function () { return docs ? docs.name : ''; },
    pick: async function () {
      try { docs = await S.pickDocs(); loaded = true; return docs; }
      catch (e) { if (e.name !== 'AbortError') ui.toast(e.message, 'error'); return null; }
    },
    // Abre o ficheiro num novo separador. Chamar a partir de um clique (pede permissões e abre janelas).
    open: async function (path) {
      try {
        if (!S.canPick) throw new Error(t('Este browser não permite abrir ficheiros de uma pasta local. Use Chrome ou Edge.'));
        if (!(await ui.docs.load())) {
          if (!(await ui.confirm({ title: t('Pasta de documentos'), message: t('Ainda não escolheu a pasta de documentos. As ligações «docs:» abrem ficheiros relativos a essa pasta (só leitura).'), ok: t('Escolher pasta…') }))) return;
          if (!(await ui.docs.pick())) return;
        }
        if (!(await docs.ensure())) throw new Error(t('Permissão recusada.'));
        var file;
        try { file = await docs.file(path); }
        catch (e) {
          if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) throw new Error(t('Ficheiro não encontrado na pasta «{folder}»: {path}', { folder: docs.name, path: path }));
          throw e;
        }
        var url = URL.createObjectURL(new Blob([file], { type: WF.util.docsType(file.name) }));
        if (!window.open(url, '_blank', 'noopener')) ui.toast(t('O browser bloqueou a nova janela; permita janelas desta página e tente de novo.'), 'error');
        setTimeout(function () { URL.revokeObjectURL(url); }, 5 * 60 * 1000);
      } catch (e) { ui.toast(e.message, 'error'); }
    }
  };
})();
