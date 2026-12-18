// java.js — interface da página com o interpretador Java (via Web Worker, com alternativa na própria página).
import { compilar, formatarErroCompilacao } from './interpretador.js';
import { rodarCasos } from './testes.js';

let suporteWorker = null;

function criarWorker() {
  if (suporteWorker === false) return null;
  try {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    suporteWorker = true;
    return w;
  } catch (e) { suporteWorker = false; return null; }
}

/**
 * Executa o main. op: {aoSaida(txt), aoErro(txt), limitePassos, timeoutMs}
 * Devolve {promessa, parar()}. A promessa resolve com {ok, ms, erroCompilacao?, linhaErro?, interrompido?}.
 */
export function executarJava(codigo, op = {}) {
  return rodar({ acao: 'executar', codigo, limitePassos: op.limitePassos }, op);
}

/** Só compila (Ctrl+Shift+B). Resolve com {ok, compilado?, erroCompilacao?, linhaErro?}. */
export function compilarJava(codigo, op = {}) {
  return rodar({ acao: 'compilar', codigo }, op);
}

/** Roda casos de teste (chamadas diretas ao método). Resolve com {ok, testes:{passou,total,detalhes,erroCompilacao?}}. */
export function testarJava(codigo, metodo, casos, op = {}) {
  return rodar({ acao: 'testar', codigo, metodo, casos, limitePassos: op.limitePassos, adaptador: op.adaptador || '' }, op);
}

function rodar(msg, op) {
  const w = criarWorker();
  if (!w) return rodarNaPagina(msg, op);
  let terminar;
  const promessa = new Promise(resolve => {
    let fim = false;
    const encerrar = r => { if (fim) return; fim = true; clearTimeout(tm); w.terminate(); resolve(r); };
    terminar = () => encerrar({ ok: false, interrompido: true });
    const tm = setTimeout(() => encerrar({ ok: false, interrompido: true, tempo: true }), op.timeoutMs || 20000);
    w.onmessage = e => {
      const d = e.data;
      if (d.saida && op.aoSaida) op.aoSaida(d.saida);
      if (d.saidaErro) (op.aoErro || op.aoSaida || (() => {}))(d.saidaErro);
      if (d.fim) encerrar(d);
    };
    w.onerror = e => {
      e.preventDefault();
      // navegador sem suporte a worker de módulo: tenta na própria página
      if (!fim) { fim = true; clearTimeout(tm); w.terminate(); suporteWorker = false; rodarNaPagina(msg, op).promessa.then(resolve); }
    };
    w.postMessage(msg);
  });
  return { promessa, parar: () => terminar && terminar() };
}

function rodarNaPagina(msg, op) {
  const promessa = new Promise(resolve => setTimeout(() => {
    const t0 = performance.now();
    try {
      if (msg.acao === 'compilar') { const c = compilar(msg.codigo); resolve(c.ok ? { ok: true, compilado: true } : { ok: false, erroCompilacao: formatarErroCompilacao(c.erro, msg.codigo), linhaErro: c.erro.linha }); return; }
      if (msg.acao === 'testar') { resolve({ ok: true, testes: rodarCasos(msg.codigo, msg.metodo, msg.casos, { limitePassos: msg.limitePassos, adaptador: msg.adaptador }) }); return; }
      const r = compilar(msg.codigo);
      if (!r.ok) { resolve({ ok: false, erroCompilacao: formatarErroCompilacao(r.erro, msg.codigo), linhaErro: r.erro.linha }); return; }
      const x = r.programa.executarMain({ limitePassos: Math.min(msg.limitePassos || 10000000, 10000000), saida: op.aoSaida, erro: op.aoErro || op.aoSaida });
      resolve({ ok: x.ok, ms: Math.round(performance.now() - t0), excecao: !!x.excecao, linhaErro: x.excecao ? x.excecao.linha : undefined });
    } catch (e) { resolve({ ok: false, erroInterno: 'Erro interno do interpretador: ' + e.message }); }
  }, 10));
  return { promessa, parar: () => {} };
}
