// sintatico.js — analisador sintático (descida recursiva) para o subconjunto de Java da disciplina.
import { tokenizar, ErroCompilacao } from './lexico.js';

const PRIMITIVOS = new Set(['int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short']);
const MODIFICADORES = new Set(['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized', 'transient', 'volatile', 'native', 'strictfp']);
const ATRIB = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=']);
const BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>=', 'instanceof'], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']];

export function analisar(fonte) { return new Parser(tokenizar(fonte)).unidade(); }

class Parser {
  constructor(toks) { this.toks = toks; this.p = 0; }
  get at() { return this.toks[this.p]; }
  olha(k = 0) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  e(v, k = 0) { const t = this.olha(k); return (t.t === 'op' || t.t === 'kw') && t.v === v; }
  prox() { return this.toks[this.p++]; }
  aceita(v) { if (this.e(v)) { this.p++; return true; } return false; }
  erro(msg, t = this.at) { throw new ErroCompilacao(msg, t.linha, t.col); }
  espera(v) {
    if (this.e(v)) return this.prox();
    // o javac aponta o ';' ausente no fim do token anterior
    const ant = this.toks[this.p - 1];
    if ((v === ';' || v === ')') && ant) throw new ErroCompilacao(`'${v}' esperado`, ant.linha, ant.col + String(ant.v).length);
    this.erro(`'${v}' esperado, mas foi encontrado '${this.at.v}'`);
  }
  ident() {
    if (this.at.t !== 'id') this.erro(this.at.t === 'kw' ? `'${this.at.v}' é uma palavra reservada e não pode ser usada como nome` : `<identificador> esperado, mas foi encontrado '${this.at.v}'`);
    return this.prox().v;
  }

  unidade() {
    const classes = [];
    if (this.aceita('package')) { this.nomeQualificado(); this.espera(';'); }
    while (this.e('import')) { this.prox(); this.aceita('static'); this.nomeQualificado(true); this.espera(';'); }
    while (this.at.t !== 'eof') {
      if (this.aceita(';')) continue;
      this.modificadores();
      if (this.e('class')) classes.push(...this.classe());
      else if (this.e('interface') || this.e('enum') || (this.at.t === 'id' && this.at.v === 'record')) this.erro(`'${this.at.v}' não é suportado neste interpretador: use classes`);
      else if (this.at.t === 'id' || this.at.t === 'kw') this.erro("declaração de classe esperada: o código deve estar dentro de uma classe (ex.: public class Prova { ... })");
      else this.erro(`'${this.at.v}' inesperado`);
    }
    if (!classes.length) throw new ErroCompilacao('nenhuma classe encontrada no código', 1, 1);
    return { classes };
  }

  nomeQualificado(curinga) {
    let n = this.ident();
    while (this.aceita('.')) { if (curinga && this.aceita('*')) return n + '.*'; n += '.' + this.ident(); }
    return n;
  }

  modificadores() {
    const m = new Set();
    for (;;) {
      if (this.at.t === 'kw' && MODIFICADORES.has(this.at.v)) { m.add(this.prox().v); continue; }
      if (this.e('@')) { this.prox(); this.ident(); if (this.e('(')) this.pulaParenteses(); continue; }
      return m;
    }
  }
  pulaParenteses() { let d = 0; do { if (this.e('(')) d++; else if (this.e(')')) d--; this.prox(); } while (d > 0 && this.at.t !== 'eof'); }

  classe() {
    const tk = this.espera('class');
    const nome = this.ident();
    if (this.e('<')) this.genericos();
    let superNome = null;
    if (this.aceita('extends')) superNome = this.tipo().replace(/\[\]/g, '');
    if (this.aceita('implements')) { do { this.tipo(); } while (this.aceita(',')); }
    this.espera('{');
    const c = { nome, superNome, campos: [], metodos: [], ctors: [], blocosEstaticos: [], linha: tk.linha };
    const internas = [];
    while (!this.e('}')) {
      if (this.at.t === 'eof') this.erro("fim do arquivo alcançado durante a análise: falta '}'", this.toks[this.p - 1]);
      if (this.aceita(';')) continue;
      const lin = this.at;
      const mods = this.modificadores();
      if (this.e('class')) { internas.push(...this.classe()); continue; }
      if (this.e('{')) { c.blocosEstaticos.push({ estatico: mods.has('static'), corpo: this.bloco() }); continue; }
      if (this.e('<')) this.genericos();
      // construtor
      if (this.at.t === 'id' && this.at.v === nome && this.e('(', 1)) {
        this.prox();
        const params = this.parametros();
        if (this.aceita('throws')) { do { this.tipo(); } while (this.aceita(',')); }
        c.ctors.push({ params, corpo: this.bloco(), linha: lin.linha });
        continue;
      }
      if (this.at.t === 'id' && this.e('(', 1)) this.erro(`declaração de método inválida; tipo de retorno obrigatório (o construtor deve se chamar ${nome})`);
      const tipo = this.e('void') ? (this.prox(), 'void') : this.tipo();
      const tkNome = this.at;
      const nm = this.ident();
      if (this.e('(')) {
        const params = this.parametros();
        let ret = tipo;
        while (this.e('[')) { this.prox(); this.espera(']'); ret += '[]'; }
        if (this.aceita('throws')) { do { this.tipo(); } while (this.aceita(',')); }
        let corpo = null;
        if (this.aceita(';')) { if (!mods.has('abstract') && !mods.has('native')) this.erro('corpo do método ausente', tkNome); }
        else corpo = this.bloco();
        c.metodos.push({ nome: nm, params, ret, estatico: mods.has('static'), corpo, linha: tkNome.linha, classe: nome });
      } else {
        this.p--;
        for (;;) {
          const tn = this.at;
          const n = this.ident();
          let t = tipo;
          while (this.e('[')) { this.prox(); this.espera(']'); t += '[]'; }
          let init = null;
          if (this.aceita('=')) init = this.e('{') ? this.inicializadorArray() : this.expr();
          c.campos.push({ nome: n, tipo: t, estatico: mods.has('static'), final: mods.has('final'), privado: mods.has('private'), init, linha: tn.linha });
          if (!this.aceita(',')) break;
        }
        this.espera(';');
      }
    }
    this.espera('}');
    internas.forEach(k => { if (!k.externa) k.externa = nome; });
    return [c, ...internas];
  }

  genericos() { let d = 0; do { if (this.e('<')) d++; else if (this.e('>')) d--; else if (this.e('>>')) d -= 2; this.prox(); } while (d > 0 && this.at.t !== 'eof'); }

  parametros() {
    this.espera('(');
    const ps = [];
    if (!this.e(')')) {
      do {
        this.modificadores();
        let t = this.tipo();
        if (this.aceita('...')) t += '[]';
        const n = this.ident();
        while (this.e('[')) { this.prox(); this.espera(']'); t += '[]'; }
        ps.push({ nome: n, tipo: t });
      } while (this.aceita(','));
    }
    this.espera(')');
    return ps;
  }

  /** Tipo: primitivo ou nome (com genéricos ignorados) seguido de [] */
  tipo() {
    let t;
    if (this.at.t === 'kw' && PRIMITIVOS.has(this.at.v)) t = this.prox().v;
    else if (this.e('var')) t = (this.prox(), 'var');
    else if (this.at.t === 'id') {
      t = this.prox().v;
      while (this.e('.') && this.olha(1).t === 'id') { this.prox(); t = this.prox().v; } // java.util.Scanner -> Scanner
      if (this.e('<')) this.genericos();
    } else this.erro(`tipo esperado, mas foi encontrado '${this.at.v}'`);
    while (this.e('[') && this.e(']', 1)) { this.prox(); this.prox(); t += '[]'; }
    return t;
  }

  /** Verifica (sem consumir) se começa uma declaração de variável local. */
  ehDeclaracao() {
    const t = this.at;
    if (t.t === 'kw' && (PRIMITIVOS.has(t.v) || t.v === 'final')) return true;
    if (t.t === 'kw' && t.v === 'var' && this.olha(1).t === 'id') return true;
    if (t.t !== 'id') return false;
    const salvo = this.p;
    try {
      this.tipo();
      const ok = this.at.t === 'id' && (this.e('=', 1) || this.e(';', 1) || this.e(',', 1) || this.e('[', 1) || this.e(':', 1));
      return ok;
    } catch (e) { return false; } finally { this.p = salvo; }
  }

  bloco() {
    const tk = this.espera('{');
    const stmts = [];
    while (!this.e('}')) {
      if (this.at.t === 'eof') this.erro("fim do arquivo alcançado durante a análise: falta '}'", this.toks[this.p - 1]);
      stmts.push(this.instrucao());
    }
    const fim = this.espera('}');
    return { k: 'bloco', stmts, linha: tk.linha, fimLinha: fim.linha, fimCol: fim.col };
  }

  declaracao() {
    const linha = this.at.linha;
    while (this.aceita('final')) { /* ignora */ }
    const tipo = this.tipo();
    const vars = [];
    do {
      const tn = this.at;
      const n = this.ident();
      let t = tipo;
      while (this.e('[')) { this.prox(); this.espera(']'); t += '[]'; }
      let init = null;
      if (this.aceita('=')) init = this.e('{') ? this.inicializadorArray() : this.expr();
      vars.push({ nome: n, tipo: t, init, linha: tn.linha });
    } while (this.aceita(','));
    return { k: 'decl', vars, linha };
  }

  instrucao() {
    const t = this.at, linha = t.linha;
    if (this.e('{')) return this.bloco();
    if (this.aceita(';')) return { k: 'vazio', linha };
    if (t.t === 'id' && this.e(':', 1)) { this.prox(); this.prox(); return { k: 'rotulo', rotulo: t.v, stmt: this.instrucao(), linha }; }
    if (t.t === 'kw') {
      switch (t.v) {
        case 'if': {
          this.prox(); this.espera('('); const cond = this.expr(); this.espera(')');
          const entao = this.instrucao();
          const senao = this.aceita('else') ? this.instrucao() : null;
          return { k: 'if', cond, entao, senao, linha };
        }
        case 'while': { this.prox(); this.espera('('); const cond = this.expr(); this.espera(')'); return { k: 'while', cond, corpo: this.instrucao(), linha }; }
        case 'do': {
          this.prox(); const corpo = this.instrucao(); this.espera('while'); this.espera('('); const cond = this.expr(); this.espera(')'); this.espera(';');
          return { k: 'dowhile', cond, corpo, linha };
        }
        case 'for': {
          this.prox(); this.espera('(');
          if (this.ehDeclaracao()) {
            const salvo = this.p;
            while (this.aceita('final')) { /* */ }
            const tipo = this.tipo();
            if (this.at.t === 'id' && this.e(':', 1)) {
              const nome = this.prox().v; this.prox();
              const ex = this.expr(); this.espera(')');
              return { k: 'foreach', tipo, nome, expr: ex, corpo: this.instrucao(), linha };
            }
            this.p = salvo;
          }
          let init = [];
          if (!this.e(';')) {
            if (this.ehDeclaracao()) init = [this.declaracao()];
            else { do { init.push({ k: 'expr', e: this.expr(), linha }); } while (this.aceita(',')); }
          }
          this.espera(';');
          const cond = this.e(';') ? null : this.expr();
          this.espera(';');
          const upd = [];
          if (!this.e(')')) { do { upd.push(this.expr()); } while (this.aceita(',')); }
          this.espera(')');
          return { k: 'for', init, cond, upd, corpo: this.instrucao(), linha };
        }
        case 'return': { this.prox(); const ex = this.e(';') ? null : this.expr(); this.espera(';'); return { k: 'ret', e: ex, linha }; }
        case 'break': { this.prox(); const r = this.at.t === 'id' ? this.prox().v : null; this.espera(';'); return { k: 'brk', rotulo: r, linha }; }
        case 'continue': { this.prox(); const r = this.at.t === 'id' ? this.prox().v : null; this.espera(';'); return { k: 'cnt', rotulo: r, linha }; }
        case 'throw': { this.prox(); const ex = this.expr(); this.espera(';'); return { k: 'throw', e: ex, linha }; }
        case 'try': {
          this.prox();
          if (this.e('(')) this.erro('try-with-resources não é suportado');
          const bloco = this.bloco();
          const catches = [];
          while (this.e('catch')) {
            this.prox(); this.espera('('); this.modificadores();
            const tipos = [this.tipo()];
            while (this.aceita('|')) tipos.push(this.tipo());
            const nome = this.ident(); this.espera(')');
            catches.push({ tipos, nome, bloco: this.bloco() });
          }
          const fin = this.aceita('finally') ? this.bloco() : null;
          if (!catches.length && !fin) this.erro("'catch' ou 'finally' esperado");
          return { k: 'try', bloco, catches, fin, linha };
        }
        case 'switch': {
          this.prox(); this.espera('('); const ex = this.expr(); this.espera(')'); this.espera('{');
          const casos = [];
          while (!this.e('}')) {
            let vals;
            if (this.aceita('default')) vals = null;
            else { this.espera('case'); vals = []; do { vals.push(this.ternario()); } while (this.aceita(',')); }
            if (this.aceita('->')) {
              let stmts;
              if (this.e('{')) stmts = [this.bloco()];
              else if (this.e('throw')) stmts = [this.instrucao()];
              else { const e2 = this.expr(); this.espera(';'); stmts = [{ k: 'expr', e: e2, linha: this.at.linha }]; }
              casos.push({ vals, stmts: stmts.concat([{ k: 'brk', rotulo: null, linha, sintetico: true }]), seta: true });
              continue;
            }
            this.espera(':');
            const stmts = [];
            while (!this.e('case') && !this.e('default') && !this.e('}')) stmts.push(this.instrucao());
            casos.push({ vals, stmts });
          }
          this.espera('}');
          return { k: 'switch', e: ex, casos, linha };
        }
        case 'else': this.erro("'else' sem 'if' correspondente (verifique as chaves e o ';' antes do else)");
        case 'class': this.erro('classes locais não são suportadas: declare a classe fora do método');
        default: break;
      }
    }
    if (this.ehDeclaracao()) { const d = this.declaracao(); this.espera(';'); return d; }
    const ex = this.expr();
    if (!['atr', 'pre', 'pos', 'chamada', 'novo', 'superCtor'].includes(ex.k)) {
      throw new ErroCompilacao('não é uma instrução (uma expressão sozinha precisa ser atribuição, chamada de método, ++ ou --)', linha, t.col);
    }
    this.espera(';');
    return { k: 'expr', e: ex, linha };
  }

  inicializadorArray() {
    const tk = this.espera('{');
    const elems = [];
    while (!this.e('}')) {
      elems.push(this.e('{') ? this.inicializadorArray() : this.expr());
      if (!this.aceita(',')) break;
    }
    this.espera('}');
    return { k: 'arrInit', elems, linha: tk.linha, col: tk.col };
  }

  expr() {
    const esq = this.ternario();
    if (this.at.t === 'op' && ATRIB.has(this.at.v)) {
      const op = this.prox();
      if (!['nome', 'campo', 'idx'].includes(esq.k)) throw new ErroCompilacao('lado esquerdo da atribuição deve ser uma variável', op.linha, op.col);
      const v = this.e('{') && op.v === '=' ? this.inicializadorArray() : this.expr();
      return { k: 'atr', op: op.v, alvo: esq, v, linha: op.linha, col: op.col };
    }
    return esq;
  }

  ternario() {
    const c = this.binario(0);
    if (this.e('?')) {
      const t = this.prox();
      const a = this.expr(); this.espera(':'); const b = this.ternario();
      return { k: 'ter', c, a, b, linha: t.linha, col: t.col };
    }
    return c;
  }

  binario(nivel) {
    if (nivel >= BIN.length) return this.unario();
    let a = this.binario(nivel + 1);
    for (;;) {
      const t = this.at;
      if (!((t.t === 'op' || t.t === 'kw') && BIN[nivel].includes(t.v))) return a;
      this.prox();
      if (t.v === 'instanceof') { const tipo = this.tipo(); a = { k: 'inst', e: a, tipo, linha: t.linha, col: t.col }; continue; }
      const b = this.binario(nivel + 1);
      a = { k: 'bin', op: t.v, a, b, linha: t.linha, col: t.col };
    }
  }

  unario() {
    const t = this.at;
    if (t.t === 'op' && (t.v === '++' || t.v === '--')) { this.prox(); return { k: 'pre', op: t.v, e: this.unario(), linha: t.linha, col: t.col }; }
    if (t.t === 'op' && (t.v === '+' || t.v === '-' || t.v === '!' || t.v === '~')) {
      this.prox();
      if (t.v === '-' && this.at.t === 'num' && !this.e('.', 1) && !this.e('[', 1)) {
        const n = this.prox();
        return this.posfixo({ k: 'lit', tipo: n.tipo, v: -n.v, linha: t.linha, col: t.col });
      }
      return { k: 'un', op: t.v, e: this.unario(), linha: t.linha, col: t.col };
    }
    // cast
    if (this.e('(')) {
      const t1 = this.olha(1);
      if (t1.t === 'kw' && ['int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short'].includes(t1.v)) {
        let k = 2, dims = '';
        while (this.e('[', k) && this.e(']', k + 1)) { k += 2; dims += '[]'; }
        if (this.e(')', k)) { this.p += k + 1; return { k: 'cast', tipo: t1.v + dims, e: this.unario(), linha: t.linha, col: t.col }; }
      }
      if (t1.t === 'id') {
        let k = 2, dims = '';
        if (this.e('<', k)) { /* cast genérico: raro */ }
        while (this.e('[', k) && this.e(']', k + 1)) { k += 2; dims += '[]'; }
        const depois = this.olha(k + 1);
        if (this.e(')', k) && (depois.t === 'id' || depois.t === 'num' || depois.t === 'str' || depois.t === 'chr' ||
          (depois.t === 'kw' && ['this', 'new', 'true', 'false', 'null', 'super'].includes(depois.v)) || (depois.t === 'op' && ['(', '!', '~'].includes(depois.v)))) {
          this.p += k + 1; return { k: 'cast', tipo: t1.v + dims, e: this.unario(), linha: t.linha, col: t.col };
        }
      }
    }
    return this.posfixo(this.primario());
  }

  posfixo(e) {
    for (;;) {
      const t = this.at;
      if (this.e('.')) {
        this.prox();
        if (this.e('<')) this.genericos();
        if (this.e('length') ) { /* nunca: length é id */ }
        const tn = this.at;
        if (tn.t === 'kw' && tn.v === 'class') { this.erro('.class não é suportado'); }
        const n = this.ident();
        if (this.e('(')) e = { k: 'chamada', alvo: e, n, args: this.argumentos(), linha: tn.linha, col: tn.col };
        else e = { k: 'campo', alvo: e, n, linha: tn.linha, col: tn.col };
        continue;
      }
      if (this.e('[')) { this.prox(); const i = this.expr(); this.espera(']'); e = { k: 'idx', arr: e, i, linha: t.linha, col: t.col }; continue; }
      if (t.t === 'op' && (t.v === '++' || t.v === '--')) { this.prox(); e = { k: 'pos', op: t.v, e, linha: t.linha, col: t.col }; continue; }
      if (this.e('::')) this.erro('referências a métodos (::) não são suportadas');
      return e;
    }
  }

  argumentos() {
    this.espera('(');
    const a = [];
    if (!this.e(')')) { do { a.push(this.expr()); } while (this.aceita(',')); }
    this.espera(')');
    return a;
  }

  primario() {
    const t = this.at;
    const base = { linha: t.linha, col: t.col };
    if (t.t === 'num') { this.prox(); return Object.assign({ k: 'lit', tipo: t.tipo, v: t.v }, base); }
    if (t.t === 'str') { this.prox(); return Object.assign({ k: 'lit', tipo: 'String', v: t.v }, base); }
    if (t.t === 'chr') { this.prox(); return Object.assign({ k: 'lit', tipo: 'char', v: t.v }, base); }
    if (t.t === 'kw') {
      switch (t.v) {
        case 'true': case 'false': this.prox(); return Object.assign({ k: 'lit', tipo: 'boolean', v: t.v === 'true' }, base);
        case 'null': this.prox(); return Object.assign({ k: 'lit', tipo: 'null', v: null }, base);
        case 'this':
          this.prox();
          if (this.e('(')) this.erro('chamada this(...) a outro construtor não é suportada');
          return Object.assign({ k: 'this' }, base);
        case 'super':
          this.prox();
          if (this.e('(')) return Object.assign({ k: 'superCtor', args: this.argumentos() }, base);
          if (!this.e('.')) this.erro("'.' ou '(' esperado depois de super");
          return Object.assign({ k: 'super' }, base);
        case 'new': return this.novo();
        case 'switch': {
          this.prox(); this.espera('('); const ex = this.expr(); this.espera(')'); this.espera('{');
          const casos = [];
          while (!this.e('}')) {
            let vals;
            if (this.aceita('default')) vals = null;
            else { this.espera('case'); vals = []; do { vals.push(this.ternario()); } while (this.aceita(',')); }
            if (!this.e('->')) this.erro("em expressões switch use a forma 'case valor -> expressão;'");
            this.prox();
            if (this.e('throw')) { casos.push({ vals, stmt: this.instrucao() }); continue; }
            if (this.e('{')) this.erro('blocos com yield em expressões switch não são suportados: use case valor -> expressão;');
            const v = this.expr(); this.espera(';');
            casos.push({ vals, expr: v });
          }
          this.espera('}');
          return Object.assign({ k: 'swexpr', e: ex, casos }, base);
        }
        default:
          if (['int', 'long', 'double', 'boolean', 'char', 'float', 'byte', 'short'].includes(t.v)) this.erro(`'${t.v}' inesperado aqui (faltou declarar ou fechar algo antes?)`);
          this.erro(`expressão esperada, mas foi encontrado '${t.v}'`);
      }
    }
    if (t.t === 'id') {
      this.prox();
      // nomes qualificados: java.util.Arrays -> Arrays, java.lang.Math -> Math
      if (t.v === 'java' && this.e('.')) {
        let n = t.v;
        while (this.e('.') && this.olha(1).t === 'id') { this.prox(); n = this.prox().v; if (/^[A-Z]/.test(n)) break; }
        if (this.e('(')) return Object.assign({ k: 'chamada', alvo: null, n, args: this.argumentos() }, base);
        return Object.assign({ k: 'nome', n }, base);
      }
      if (this.e('(')) return Object.assign({ k: 'chamada', alvo: null, n: t.v, args: this.argumentos() }, base);
      return Object.assign({ k: 'nome', n: t.v }, base);
    }
    if (this.e('(')) { this.prox(); const e = this.expr(); this.espera(')'); return e; }
    if (this.e('{')) this.erro('inicializador de array { ... } só é permitido na declaração (use new int[]{ ... })');
    this.erro(`expressão esperada, mas foi encontrado '${t.v}'`);
  }

  novo() {
    const t = this.prox();
    const base = { linha: t.linha, col: t.col };
    let nome;
    if (this.at.t === 'kw' && PRIMITIVOS.has(this.at.v)) nome = this.prox().v;
    else { nome = this.ident(); while (this.e('.') && this.olha(1).t === 'id') { this.prox(); nome = this.prox().v; } }
    if (this.e('<')) this.genericos();
    if (this.e('[')) {
      const dims = [];
      let extra = 0;
      while (this.e('[')) {
        this.prox();
        if (this.e(']')) { this.prox(); extra++; continue; }
        if (extra) this.erro("']' esperado");
        dims.push(this.expr()); this.espera(']');
      }
      const tipoElem = nome;
      if (!dims.length) {
        if (!this.e('{')) this.erro('dimensão do array ausente');
        const init = this.inicializadorArray();
        return Object.assign({ k: 'novoArr', elem: tipoElem, dims: [], extra, init }, base);
      }
      return Object.assign({ k: 'novoArr', elem: tipoElem, dims, extra, init: null }, base);
    }
    if (this.e('(')) {
      const args = this.argumentos();
      if (this.e('{')) this.erro('classes anônimas não são suportadas');
      return Object.assign({ k: 'novo', cls: nome, args }, base);
    }
    this.erro("'(' ou '[' esperado");
  }
}
