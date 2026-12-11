// sintaxe.js — realce de sintaxe Java (e do pseudocódigo da aula) no estilo do tema "Dark+" do VS Code.
import { esc } from '../util.js';

const CONTROLE = new Set(['for', 'while', 'do', 'if', 'else', 'return', 'break', 'continue', 'switch', 'case', 'default',
  'try', 'catch', 'finally', 'throw', 'throws', 'import', 'package', 'new', 'yield']);
const PALAVRAS = new Set(['public', 'private', 'protected', 'static', 'final', 'class', 'interface', 'extends', 'implements',
  'void', 'int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short', 'var', 'true', 'false', 'null', 'this', 'super', 'instanceof', 'abstract']);
const TIPOS_REF = /^[A-Z]/;

const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(\b0[xX][0-9a-fA-F_]+[lL]?\b|\b\d[\d_]*(?:\.\d*)?(?:[eE][+-]?\d+)?[lLfFdD]?\b|\.\d+\b)|(@\w+)|([A-Za-z_$À-ÿ][\w$À-ÿ]*)|([()[\]{}])|([+\-*/%=<>!&|^~?:,.;]+)|(\s+)|([\s\S])/g;

/** Devolve HTML com <span class="tk-…"> para cada token Java. */
export function realcarJava(codigo) {
  let out = '', m, anterior = '';
  TOKEN.lastIndex = 0;
  let profundidade = 0;
  while ((m = TOKEN.exec(codigo)) !== null) {
    const t = m[0];
    let cls = '';
    if (m[1]) cls = 'com';
    else if (m[2]) cls = 'str';
    else if (m[3]) cls = 'num';
    else if (m[4]) cls = 'dec';
    else if (m[5]) {
      const resto = codigo.slice(TOKEN.lastIndex);
      const chamada = /^\s*\(/.test(resto);
      if (CONTROLE.has(t)) cls = 'ctl';
      else if (PALAVRAS.has(t)) cls = 'kw';
      else if (anterior === 'class') cls = 'cls';
      else if (chamada) cls = 'fn';
      else if (TIPOS_REF.test(t)) cls = 'cls';
      else if (anterior === '.') cls = 'prop';
      else cls = 'var';
    } else if (m[6]) {
      if ('([{'.includes(t)) { cls = 'br' + (profundidade % 3); profundidade++; }
      else { profundidade = Math.max(0, profundidade - 1); cls = 'br' + (profundidade % 3); }
    } else if (m[7]) cls = 'op';
    out += cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t);
    if (!m[8]) anterior = t;
  }
  return out;
}

const PSEUDO_CTL = new Set(['função', 'fim_função', 'procedimento', 'fim_procedimento', 'para', 'de', 'até', 'faça', 'fim_para', 'se', 'então', 'senão',
  'fim_se', 'enquanto', 'fim_enquanto', 'retorne', 'encerre', 'troque', 'e', 'ou', 'não', 'div']);
const PSEUDO_VAL = new Set(['verdadeiro', 'falso']);

/** Realce do pseudocódigo da aba Consulta (comentários começam com ▹). */
export function realcarPseudo(codigo) {
  return codigo.split('\n').map(l => {
    const k = l.indexOf('▹');
    const cod = k >= 0 ? l.slice(0, k) : l, com = k >= 0 ? l.slice(k) : '';
    const html = cod.replace(/([A-Za-zÀ-ÿ_][\wÀ-ÿ]*)(?=(\s*\()?)|(\d+)|([^\w\sÀ-ÿ]+)/g, (t, id, chamada, num, op) => {
      if (id) {
        if (PSEUDO_CTL.has(id)) return `<span class="tk-ctl">${esc(t)}</span>`;
        if (PSEUDO_VAL.has(id)) return `<span class="tk-kw">${esc(t)}</span>`;
        if (chamada) return `<span class="tk-fn">${esc(t)}</span>`;
        return `<span class="tk-var">${esc(t)}</span>`;
      }
      if (num) return `<span class="tk-num">${t}</span>`;
      if (op) return `<span class="tk-op">${esc(t)}</span>`;
      return t;
    });
    return html + (com ? `<span class="tk-com">${esc(com)}</span>` : '');
  }).join('\n');
}

/** Bloco somente leitura com numeração de linhas (página do professor, resultado e arquivo da prova). */
export function htmlCodigoRealcado(codigo, linguagem) {
  const linhas = codigo.split('\n');
  const nums = linhas.map((_, i) => i + 1).join('\n');
  const html = linguagem === 'pseudo' ? realcarPseudo(codigo) : realcarJava(codigo);
  return `<div class="vsc-leitura"><pre class="vsc-leitura-num">${nums}</pre><pre class="vsc-leitura-cod">${html}</pre></div>`;
}
