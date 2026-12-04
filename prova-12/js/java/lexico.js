// lexico.js — analisador léxico de Java (subconjunto usado em Estruturas de Dados).

export class ErroCompilacao extends Error {
  constructor(msg, linha, col) { super(msg); this.linha = linha || 0; this.col = col || 0; }
}

const PALAVRAS = new Set(['abstract', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'continue', 'default', 'do',
  'double', 'else', 'extends', 'final', 'finally', 'float', 'for', 'if', 'implements', 'import', 'instanceof', 'int', 'interface',
  'long', 'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'super', 'switch', 'this', 'throw',
  'throws', 'try', 'void', 'while', 'true', 'false', 'null', 'var', 'synchronized', 'transient', 'volatile', 'native', 'strictfp',
  'enum', 'assert', 'const', 'goto']);

const OPS = ['>>>=', '<<=', '>>=', '>>>', '...', '->', '::', '++', '--', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=',
  '%=', '&=', '|=', '^=', '<<', '>>', '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '?', ':', ';', ',', '.', '(', ')', '[', ']',
  '{', '}', '&', '|', '^', '@'];

function escape(c, linha, col) {
  const m = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '0': '\0', '\\': '\\', "'": "'", '"': '"', s: ' ' };
  if (m[c] !== undefined) return m[c];
  throw new ErroCompilacao('sequência de escape inválida: \\' + c, linha, col);
}

export function tokenizar(fonte) {
  const toks = [];
  let i = 0, linha = 1, col = 1;
  const n = fonte.length;
  const avanca = k => { for (let q = 0; q < k; q++) { if (fonte[i] === '\n') { linha++; col = 1; } else col++; i++; } };
  while (i < n) {
    const c = fonte[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f') { avanca(1); continue; }
    if (c === '/' && fonte[i + 1] === '/') { while (i < n && fonte[i] !== '\n') avanca(1); continue; }
    if (c === '/' && fonte[i + 1] === '*') {
      const l0 = linha, c0 = col;
      avanca(2);
      while (i < n && !(fonte[i] === '*' && fonte[i + 1] === '/')) avanca(1);
      if (i >= n) throw new ErroCompilacao('comentário não terminado', l0, c0);
      avanca(2); continue;
    }
    const l0 = linha, c0 = col;
    // identificadores e palavras reservadas
    if (/[A-Za-z_$À-ɏ]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$À-ɏ]/.test(fonte[j])) j++;
      const v = fonte.slice(i, j);
      toks.push({ t: PALAVRAS.has(v) ? 'kw' : 'id', v, linha: l0, col: c0 });
      avanca(j - i); continue;
    }
    // números
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(fonte[i + 1] || ''))) {
      let j = i, tipo = 'int', txt;
      if (c === '0' && /[xX]/.test(fonte[i + 1] || '')) {
        j = i + 2; while (j < n && /[0-9a-fA-F_]/.test(fonte[j])) j++;
        txt = fonte.slice(i, j);
        let v = parseInt(txt.slice(2).replace(/_/g, ''), 16);
        if (/[lL]/.test(fonte[j] || '')) { tipo = 'long'; j++; } else if (v > 0xFFFFFFFF) throw new ErroCompilacao('número inteiro grande demais: ' + txt, l0, c0); else v = v | 0;
        toks.push({ t: 'num', v, tipo, linha: l0, col: c0 }); avanca(j - i); continue;
      }
      if (c === '0' && /[bB]/.test(fonte[i + 1] || '')) {
        j = i + 2; while (j < n && /[01_]/.test(fonte[j])) j++;
        txt = fonte.slice(i, j);
        let v = parseInt(txt.slice(2).replace(/_/g, ''), 2);
        if (/[lL]/.test(fonte[j] || '')) { tipo = 'long'; j++; } else v = v | 0;
        toks.push({ t: 'num', v, tipo, linha: l0, col: c0 }); avanca(j - i); continue;
      }
      while (j < n && /[0-9_]/.test(fonte[j])) j++;
      if (fonte[j] === '.' && /[0-9eEdDfF]/.test(fonte[j + 1] || '') || (fonte[j] === '.' && !/[A-Za-z_.]/.test(fonte[j + 1] || ''))) {
        tipo = 'double'; j++; while (j < n && /[0-9_]/.test(fonte[j])) j++;
      }
      if (/[eE]/.test(fonte[j] || '')) {
        tipo = 'double'; j++; if (/[+-]/.test(fonte[j])) j++;
        while (j < n && /[0-9]/.test(fonte[j])) j++;
      }
      txt = fonte.slice(i, j).replace(/_/g, '');
      let v;
      if (/[lL]/.test(fonte[j] || '') && tipo === 'int') { tipo = 'long'; j++; v = Number(txt); }
      else if (/[dD]/.test(fonte[j] || '')) { tipo = 'double'; j++; v = Number(txt); }
      else if (/[fF]/.test(fonte[j] || '')) { tipo = 'float'; j++; v = Math.fround(Number(txt)); }
      else if (tipo === 'double') v = Number(txt);
      else {
        v = Number(txt);
        if (v > 2147483648) throw new ErroCompilacao('número inteiro grande demais: ' + txt, l0, c0);
      }
      toks.push({ t: 'num', v, tipo, linha: l0, col: c0 }); avanca(j - i); continue;
    }
    // caractere
    if (c === "'") {
      let j = i + 1, ch;
      if (fonte[j] === '\\') {
        if (fonte[j + 1] === 'u') { ch = String.fromCharCode(parseInt(fonte.slice(j + 2, j + 6), 16)); j += 6; }
        else { ch = escape(fonte[j + 1], l0, c0); j += 2; }
      } else { ch = fonte[j]; j++; }
      if (fonte[j] !== "'" || ch === undefined || ch === '\n') throw new ErroCompilacao('literal de caractere não terminado', l0, c0);
      toks.push({ t: 'chr', v: ch.charCodeAt(0), linha: l0, col: c0 }); avanca(j + 1 - i); continue;
    }
    // string (inclui text block """ ... """)
    if (c === '"') {
      if (fonte.startsWith('"""', i)) {
        const fim = fonte.indexOf('"""', i + 3);
        if (fim < 0) throw new ErroCompilacao('bloco de texto não terminado', l0, c0);
        let corpo = fonte.slice(i + 3, fim).replace(/^[ \t]*\n/, '');
        const ls = corpo.split('\n');
        const ind = Math.min(...ls.filter(l => l.trim()).map(l => l.match(/^[ \t]*/)[0].length));
        corpo = ls.map(l => l.slice(isFinite(ind) ? ind : 0)).join('\n');
        toks.push({ t: 'str', v: corpo, linha: l0, col: c0 }); avanca(fim + 3 - i); continue;
      }
      let j = i + 1, s = '';
      while (j < n && fonte[j] !== '"') {
        if (fonte[j] === '\n') throw new ErroCompilacao('literal de String não terminado (falta fechar as aspas)', l0, c0);
        if (fonte[j] === '\\') {
          if (fonte[j + 1] === 'u') { s += String.fromCharCode(parseInt(fonte.slice(j + 2, j + 6), 16)); j += 6; }
          else { s += escape(fonte[j + 1], linha, col); j += 2; }
        } else { s += fonte[j]; j++; }
      }
      if (j >= n) throw new ErroCompilacao('literal de String não terminado (falta fechar as aspas)', l0, c0);
      toks.push({ t: 'str', v: s, linha: l0, col: c0 }); avanca(j + 1 - i); continue;
    }
    const op = OPS.find(o => fonte.startsWith(o, i));
    if (op) { toks.push({ t: 'op', v: op, linha: l0, col: c0 }); avanca(op.length); continue; }
    throw new ErroCompilacao('caractere inválido: ' + JSON.stringify(c), l0, c0);
  }
  toks.push({ t: 'eof', v: '<fim do arquivo>', linha, col });
  return toks;
}
