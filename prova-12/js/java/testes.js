// testes.js — executa casos de teste (chamadas diretas a um método estático) sobre um programa Java compilado.
// Usado pelo botão "Testar exemplos" (aluno) e pela correção (professor, com os testes ocultos).
import { compilar, formatarErroCompilacao } from './interpretador.js';

const fmtArr = a => (Array.isArray(a) ? '{' + a.join(', ') + '}' : String(a));
const igualArr = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * codigo: fonte Java; casos: [{descricao, args, esperado:{retorno?, array?}, oculto?}]; metodo: nome do método.
 * Devolve {ok, erroCompilacao?, passou, total, detalhes:[{descricao, ok, msg, obtido, esperado, oculto, saida}]}
 */
export function rodarCasos(codigo, metodo, casos, op = {}) {
  const r = compilar(codigo);
  if (!r.ok) {
    const txt = formatarErroCompilacao(r.erro, codigo);
    return {
      ok: false, erroCompilacao: txt, passou: 0, total: casos.length,
      detalhes: casos.map(c => ({ descricao: c.descricao, ok: false, msg: 'não compila', obtido: '', esperado: esperadoTxt(c), oculto: !!c.oculto }))
    };
  }
  const prog = r.programa;
  const detalhes = casos.map(c => {
    const args = JSON.parse(JSON.stringify(c.args));
    const x = prog.chamarMetodo(metodo, args, { limitePassos: op.limitePassos || 3000000, limiteSaida: 20000 });
    const d = { descricao: c.descricao, oculto: !!c.oculto, esperado: esperadoTxt(c), saida: (x.saida || '').slice(0, 2000) };
    if (x.naoEncontrado) return Object.assign(d, { ok: false, msg: x.erroExecucao, obtido: '' });
    if (!x.ok) {
      const msg = x.excecao ? x.excecao.texto.split('\n')[0].replace('Exception in thread "main" ', '') : (x.erroExecucao || 'erro de execução');
      return Object.assign(d, { ok: false, msg, obtido: msg });
    }
    const obt = [];
    let ok = true;
    if ('retorno' in c.esperado) {
      obt.push('retorno: ' + x.valor);
      if (x.valor !== c.esperado.retorno) ok = false;
    }
    if ('array' in c.esperado) {
      const fim = x.args[0];
      obt.push('vetor: ' + fmtArr(fim));
      if (!igualArr(fim, c.esperado.array)) ok = false;
    }
    let msg = '';
    if (!ok) {
      const partes = [];
      if ('retorno' in c.esperado && x.valor !== c.esperado.retorno) partes.push(`retornou ${x.valor}, esperado ${c.esperado.retorno}`);
      if ('array' in c.esperado && !igualArr(x.args[0], c.esperado.array)) partes.push(`vetor ficou ${fmtArr(x.args[0])}, esperado ${fmtArr(c.esperado.array)}`);
      msg = partes.join('; ');
    }
    return Object.assign(d, { ok, msg, obtido: obt.join('\n') });
  });
  const passou = detalhes.filter(d => d.ok).length;
  return { ok: true, passou, total: casos.length, detalhes };
}

export function esperadoTxt(c) {
  const e = [];
  if ('retorno' in c.esperado) e.push('retorno: ' + c.esperado.retorno);
  if ('array' in c.esperado) e.push('vetor: ' + fmtArr(c.esperado.array));
  return e.join('\n');
}
