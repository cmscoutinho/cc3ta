// testes.js — executa casos de teste (chamadas diretas a um método estático) sobre um programa Java compilado.
// Usado pelo botão "Testar exemplos" (aluno) e pela correção (professor, com os testes ocultos).
import { compilar, formatarErroCompilacao } from './interpretador.js';

const fmtArr = a => (Array.isArray(a) ? '{' + a.join(', ') + '}' : String(a));

/* Testes com estruturas (lista, pilha, fila): o adaptador Java monta a estrutura, chama o método do aluno
   e devolve um int[] = [retorno?, conteúdo da estrutura...]. formato: {ret: boolean, est: 'lista'|'pilha'|'fila'} */
export function fmtEstrutura(est, vals) {
  if (est === 'lista') return vals.length ? vals.join(' → ') + ' → null' : 'lista vazia (cabeca = null)';
  if (est === 'pilha') return vals.length ? 'topo → ' + vals.join(', ') + ' ← base' : 'pilha vazia';
  if (est === 'fila') return vals.length ? 'início → ' + vals.join(', ') + ' → fim' : 'fila vazia';
  return vals.join(', ');
}
function fmtCodificado(fmt, a) {
  if (!Array.isArray(a)) return String(a);
  const partes = [];
  if (fmt.ret) partes.push('retorno ' + a[0]);
  partes.push((fmt.est === 'lista' ? 'lista: ' : fmt.est === 'pilha' ? 'pilha: ' : 'fila: ') + fmtEstrutura(fmt.est, fmt.ret ? a.slice(1) : a));
  return partes.join('; ');
}
const igualArr = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * codigo: fonte Java; casos: [{descricao, args, esperado:{retorno?, array?}, oculto?}]; metodo: nome do método.
 * Devolve {ok, erroCompilacao?, passou, total, detalhes:[{descricao, ok, msg, obtido, esperado, oculto, saida}]}
 */
export function rodarCasos(codigo, metodo, casos, op = {}) {
  // o adaptador vai depois do código do aluno: os números de linha dos erros continuam os do editor
  const r = compilar(op.adaptador ? codigo + '\n\n' + op.adaptador + '\n' : codigo);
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
    const partes = [];
    let ok = true;
    const igual = (a, b) => (Array.isArray(b) ? igualArr(a, b) : a === b);
    if (c.formato && 'retorno' in c.esperado) {
      obt.push(fmtCodificado(c.formato, x.valor));
      if (!igualArr(x.valor, c.esperado.retorno)) { ok = false; partes.push(`obtido ${fmtCodificado(c.formato, x.valor)}`); }
    } else if ('retorno' in c.esperado) {
      obt.push('retorno: ' + fmtArr(x.valor));
      if (!igual(x.valor, c.esperado.retorno)) { ok = false; partes.push(`retornou ${fmtArr(x.valor)}, esperado ${fmtArr(c.esperado.retorno)}`); }
    }
    if ('array' in c.esperado) {
      const fim = x.args[0];
      obt.push('vetor: ' + fmtArr(fim));
      if (!igualArr(fim, c.esperado.array)) { ok = false; partes.push(`vetor ficou ${fmtArr(fim)}, esperado ${fmtArr(c.esperado.array)}`); }
    }
    if ('particao' in c.esperado) {
      const fim = x.args[0];
      obt.push('vetor: ' + fmtArr(fim));
      const erro = conferirParticao(fim, c.esperado.particao, x.valor);
      if (erro) { ok = false; partes.push(erro); }
    }
    const msg = partes.join('; ');
    return Object.assign(d, { ok, msg, obtido: obt.join('\n') });
  });
  const passou = detalhes.filter(d => d.ok).length;
  return { ok: true, passou, total: casos.length, detalhes };
}

export function esperadoTxt(c) {
  if (c.formato && 'retorno' in c.esperado) return fmtCodificado(c.formato, c.esperado.retorno);
  const e = [];
  if ('retorno' in c.esperado) e.push('retorno: ' + fmtArr(c.esperado.retorno));
  if ('array' in c.esperado) e.push('vetor após a chamada: ' + fmtArr(c.esperado.array));
  if ('particao' in c.esperado) {
    const p = c.esperado.particao;
    e.push(`vetor: v[${p.esq}..${p.dir}] com os elementos ≤ ${p.pivo} antes da posição ${c.esperado.retorno} e os > ${p.pivo} depois (fora de ${p.esq}..${p.dir}, nada muda)`);
  }
  return e.join('\n');
}

/** Confere um particionamento: pivô na posição devolvida, ≤ antes, > depois, mesmos elementos e nada alterado fora do trecho. */
function conferirParticao(fim, p, ret) {
  const orig = p.original;
  if (!Array.isArray(fim) || fim.length !== orig.length) return 'o vetor mudou de tamanho';
  for (let k = 0; k < orig.length; k++) if ((k < p.esq || k > p.dir) && fim[k] !== orig[k]) return `a posição ${k} (fora de ${p.esq}..${p.dir}) foi alterada`;
  const a = orig.slice(p.esq, p.dir + 1).sort((x, y) => x - y), b = fim.slice(p.esq, p.dir + 1).sort((x, y) => x - y);
  if (!igualArr(a, b)) return 'os elementos do trecho não são os mesmos do vetor original';
  if (typeof ret !== 'number' || ret < p.esq || ret > p.dir) return `o índice retornado (${ret}) está fora do trecho`;
  if (fim[ret] !== p.pivo) return `a posição retornada (${ret}) não contém o pivô ${p.pivo}`;
  for (let k = p.esq; k < ret; k++) if (fim[k] > p.pivo) return `v[${k}] = ${fim[k]} é maior que o pivô e está antes dele`;
  for (let k = ret + 1; k <= p.dir; k++) if (fim[k] <= p.pivo) return `v[${k}] = ${fim[k]} é menor ou igual ao pivô e está depois dele`;
  return '';
}
