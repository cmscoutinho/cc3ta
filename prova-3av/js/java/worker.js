// worker.js — executa o interpretador Java fora da thread da página (a prova não trava em laços longos
// e o botão "Parar" funciona encerrando o worker).
import { compilar, formatarErroCompilacao } from './interpretador.js';
import { rodarCasos } from './testes.js';

self.onmessage = e => {
  const m = e.data;
  const t0 = performance.now();
  try {
    if (m.acao === 'executar') {
      const r = compilar(m.codigo);
      if (!r.ok) { self.postMessage({ fim: true, ok: false, erroCompilacao: formatarErroCompilacao(r.erro, m.codigo), linhaErro: r.erro.linha }); return; }
      let buf = '', ultimo = 0;
      const flush = () => { if (buf) { self.postMessage({ saida: buf }); buf = ''; } ultimo = performance.now(); };
      const x = r.programa.executarMain({
        limitePassos: m.limitePassos || 30000000,
        saida: s => { buf += s; if (buf.length > 4000 || performance.now() - ultimo > 80) flush(); },
        erro: s => { flush(); self.postMessage({ saidaErro: s }); }
      });
      flush();
      self.postMessage({ fim: true, ok: x.ok, ms: Math.round(performance.now() - t0), excecao: !!x.excecao, tempoEsgotado: !!x.tempoEsgotado, linhaErro: x.excecao ? x.excecao.linha : undefined });
    } else if (m.acao === 'compilar') {
      const r = compilar(m.codigo);
      self.postMessage(r.ok ? { fim: true, ok: true, compilado: true, ms: Math.round(performance.now() - t0) }
        : { fim: true, ok: false, erroCompilacao: formatarErroCompilacao(r.erro, m.codigo), linhaErro: r.erro.linha });
    } else if (m.acao === 'testar') {
      const r = rodarCasos(m.codigo, m.metodo, m.casos, { limitePassos: m.limitePassos, adaptador: m.adaptador });
      self.postMessage({ fim: true, ok: true, testes: r, ms: Math.round(performance.now() - t0) });
    }
  } catch (err) {
    self.postMessage({ fim: true, ok: false, erroInterno: 'Erro interno do interpretador: ' + (err && err.message) });
  }
};
