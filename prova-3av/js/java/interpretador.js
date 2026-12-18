// interpretador.js — "compila" a árvore sintática de Java para funções JavaScript tipadas e executa.
// Suporta o subconjunto usado em Estruturas de Dados: classes, métodos estáticos e de instância,
// construtores, campos, tipos primitivos (int, long, double, boolean, char…), String, arrays
// (inclusive multidimensionais), if/else, switch, while, do-while, for, for-each, break/continue
// (com rótulo), try/catch/finally, throw, recursão, System.out, Math, Arrays, Integer, Character…
import { analisar } from './sintatico.js';
import { ErroCompilacao } from './lexico.js';

export { ErroCompilacao };

/* ============================================================
 *  Tipos
 * ============================================================ */
const NUM = new Set(['byte', 'short', 'char', 'int', 'long', 'float', 'double']);
const INTEGRAL = new Set(['byte', 'short', 'char', 'int', 'long']);
const PRIM = new Set(['byte', 'short', 'char', 'int', 'long', 'float', 'double', 'boolean']);
const RANK = { byte: 1, short: 2, char: 2, int: 3, long: 4, float: 5, double: 6 };
const ehArr = t => typeof t === 'string' && t.endsWith('[]');
const elemDe = t => t.slice(0, -2);
const ehNum = t => NUM.has(t);
const ehRef = t => !PRIM.has(t) && t !== 'void';
const promove = (a, b) => (a === 'double' || b === 'double') ? 'double' : (a === 'float' || b === 'float') ? 'float' : (a === 'long' || b === 'long') ? 'long' : 'int';
const padrao = t => (NUM.has(t) ? 0 : t === 'boolean' ? false : null);
const nomeTipo = t => t === 'null' ? 'null' : t;

const BOXES = { Integer: 'int', Long: 'long', Double: 'double', Boolean: 'boolean', Character: 'char', Float: 'double', Short: 'int', Byte: 'int' };
const CLASSES_LIB = new Set(['Math', 'System', 'Arrays', 'Integer', 'Long', 'Double', 'Boolean', 'Character', 'String', 'Float', 'Object', 'Objects']);
const NAO_SUPORTADAS = new Set(['ArrayList', 'List', 'LinkedList', 'HashMap', 'Map', 'HashSet', 'Set', 'Scanner', 'Random', 'StringBuilder', 'Stack', 'Queue', 'Deque', 'ArrayDeque', 'Collections', 'Iterator', 'Thread']);

/* hierarquia de exceções */
const PAI_EXC = {
  Exception: 'Throwable', Error: 'Throwable', RuntimeException: 'Exception',
  IllegalArgumentException: 'RuntimeException', NumberFormatException: 'IllegalArgumentException', IllegalStateException: 'RuntimeException',
  ArithmeticException: 'RuntimeException', IndexOutOfBoundsException: 'RuntimeException', ArrayIndexOutOfBoundsException: 'IndexOutOfBoundsException',
  StringIndexOutOfBoundsException: 'IndexOutOfBoundsException', NullPointerException: 'RuntimeException', UnsupportedOperationException: 'RuntimeException',
  ClassCastException: 'RuntimeException', NegativeArraySizeException: 'RuntimeException', StackOverflowError: 'Error', OutOfMemoryError: 'Error',
  InterruptedException: 'Exception'
};
const PACOTE_EXC = n => 'java.lang.' + n;
const ehExcecaoLib = n => n === 'Throwable' || PAI_EXC[n] !== undefined;

/* ============================================================
 *  Erros de execução
 * ============================================================ */
export class ExcecaoJava extends Error {
  constructor(obj) { super(obj.msg || obj.tipo); this.obj = obj; }
}
class TempoEsgotado extends Error {}
class SaidaSistema extends Error { constructor(c) { super('exit'); this.codigo = c; } }

let hashSeq = 0x1b6d3586;
const hashDe = o => { if (!o.__h) { hashSeq = (hashSeq * 1103515245 + 12345) >>> 0; o.__h = (hashSeq % 0x7fffffff).toString(16); } return o.__h; };

/* ============================================================
 *  Formatação Java (double, char, toString)
 * ============================================================ */
export function longTexto(v) {
  if (v >= 9223372036854775807) return '9223372036854775807';
  if (v <= -9223372036854775808) return '-9223372036854775808';
  return Number.isSafeInteger(v) ? String(v) : BigInt(v).toString();
}
export function floatJava(x) {
  if (!Number.isFinite(x) || x === 0) return doubleJava(x);
  for (let p = 1; p <= 9; p++) { const v = Number(x.toPrecision(p)); if (Math.fround(v) === x) return doubleJava(v); }
  return doubleJava(x);
}
export function doubleJava(x) {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Infinity';
  if (x === -Infinity) return '-Infinity';
  if (x === 0) return 1 / x < 0 ? '-0.0' : '0.0';
  const a = Math.abs(x);
  if (a >= 1e-3 && a < 1e7) {
    let s = String(x);
    if (s.includes('e')) s = x.toFixed(20).replace(/0+$/, '');
    return s.includes('.') ? s : s + '.0';
  }
  let [m, e] = x.toExponential().split('e');
  if (!m.includes('.')) m += '.0';
  return m + 'E' + (e[0] === '+' ? e.slice(1) : e);
}


/* ============================================================
 *  Análise de fluxo (JLS 14.22, simplificada): "pode terminar normalmente?"
 *  Detecta "instrução return ausente" e "instrução inalcançável".
 * ============================================================ */
const ehTrue = e => !e || (e.k === 'lit' && e.tipo === 'boolean' && e.v === true);
/** existe break que sai deste comando? (sem rótulo e fora de laço/switch internos, ou com o rótulo dado) */
function temBreak(s, rotulo, profundo) {
  if (!s || typeof s !== 'object') return false;
  if (s.k === 'brk' && !s.sintetico) return s.rotulo ? s.rotulo === rotulo : !profundo;
  if (s.k === 'brk') return !profundo;
  const interno = ['while', 'dowhile', 'for', 'foreach', 'switch'].includes(s.k);
  const filhos = [];
  if (s.k === 'bloco') filhos.push(...s.stmts);
  if (s.k === 'if') filhos.push(s.entao, s.senao);
  if (['while', 'dowhile', 'for', 'foreach'].includes(s.k)) filhos.push(s.corpo);
  if (s.k === 'rotulo') filhos.push(s.stmt);
  if (s.k === 'try') { filhos.push(s.bloco, s.fin); s.catches.forEach(c => filhos.push(c.bloco)); }
  if (s.k === 'switch') s.casos.forEach(c => filhos.push(...c.stmts));
  return filhos.some(f => temBreak(f, rotulo, profundo || interno));
}
function temContinue(s, rotulo, profundo) {
  if (!s || typeof s !== 'object') return false;
  if (s.k === 'cnt') return s.rotulo ? s.rotulo === rotulo : !profundo;
  const laco = ['while', 'dowhile', 'for', 'foreach'].includes(s.k);
  const filhos = [];
  if (s.k === 'bloco') filhos.push(...s.stmts);
  if (s.k === 'if') filhos.push(s.entao, s.senao);
  if (laco) filhos.push(s.corpo);
  if (s.k === 'rotulo') filhos.push(s.stmt);
  if (s.k === 'try') { filhos.push(s.bloco, s.fin); s.catches.forEach(c => filhos.push(c.bloco)); }
  if (s.k === 'switch') s.casos.forEach(c => filhos.push(...c.stmts));
  return filhos.some(f => temContinue(f, rotulo, profundo || laco));
}
function sequencia(stmts) {
  let ok = true;
  for (const st of stmts) {
    if (!ok) throw new ErroCompilacao('instrução inalcançável (nada depois de return, break, continue ou throw é executado)', st.linha, 1);
    ok = completa(st);
  }
  return ok;
}
function completa(s, rotulo) {
  switch (s.k) {
    case 'bloco': return sequencia(s.stmts);
    case 'ret': case 'throw': case 'brk': case 'cnt': return false;
    case 'if': { const a = completa(s.entao); const b = s.senao ? completa(s.senao) : true; return a || b; }
    case 'while': case 'for': completa(s.corpo); return !ehTrue(s.cond) || temBreak(s.corpo, rotulo, false);
    case 'foreach': completa(s.corpo); return true;
    case 'dowhile': { const c = completa(s.corpo); return ((c || temContinue(s.corpo, rotulo, false)) && !ehTrue(s.cond)) || temBreak(s.corpo, rotulo, false); }
    case 'rotulo': return completa(s.stmt, s.rotulo) || temBreak(s.stmt, s.rotulo, true);
    case 'try': {
      let ok = completa(s.bloco);
      for (const c of s.catches) ok = completa(c.bloco) || ok;
      if (s.fin && !completa(s.fin)) return false;
      return ok;
    }
    case 'switch': {
      let temDefault = false, ultimo = true, quebra = false;
      for (const c of s.casos) {
        if (c.vals === null) temDefault = true;
        const reais = c.seta ? c.stmts.filter(x => !x.sintetico) : c.stmts;
        const r = sequencia(reais);
        if (c.seta) { if (r) quebra = true; } else ultimo = r;
        if (reais.some(x => temBreak(x, null, false))) quebra = true;
      }
      const seta = s.casos.some(c => c.seta);
      if (!s.casos.length || !temDefault || quebra) return true;
      return seta ? false : ultimo;
    }
    default: return true;
  }
}

/* ============================================================
 *  Compilador
 * ============================================================ */
const BRK = 1, CNT = 2, RET = 3;

export function compilar(fonte) {
  let ast;
  try { ast = analisar(fonte); } catch (e) { if (e instanceof ErroCompilacao) return { ok: false, erro: e }; throw e; }
  try { return { ok: true, programa: new Programa(ast, fonte) }; } catch (e) { if (e instanceof ErroCompilacao) return { ok: false, erro: e }; throw e; }
}

/** Mensagem no estilo do javac: Prova.java:12: erro: ... + linha + marcador */
export function formatarErroCompilacao(erro, fonte, arquivo = 'Prova.java') {
  const linhas = String(fonte).split('\n');
  const l = linhas[erro.linha - 1];
  let s = `${arquivo}:${erro.linha}: erro: ${erro.message}`;
  if (l !== undefined) s += '\n' + l.replace(/\t/g, '    ') + '\n' + ' '.repeat(Math.max(0, (erro.col || 1) - 1)) + '^';
  return s + '\n1 erro';
}

class Programa {
  constructor(ast, fonte) {
    this.fonte = fonte;
    this.classes = new Map();
    for (const c of ast.classes) {
      if (this.classes.has(c.nome)) throw new ErroCompilacao('classe duplicada: ' + c.nome, c.linha, 1);
      if (CLASSES_LIB.has(c.nome) || ehExcecaoLib(c.nome)) throw new ErroCompilacao(`não use o nome ${c.nome} para a sua classe (já existe na biblioteca Java)`, c.linha, 1);
      this.classes.set(c.nome, { ...c, estaticos: {}, metodosPorNome: new Map(), compilado: false });
    }
    // heranças apenas de exceções ou de classes do próprio arquivo
    for (const c of this.classes.values()) {
      if (c.superNome && !this.classes.has(c.superNome) && !ehExcecaoLib(c.superNome) && c.superNome !== 'Object') {
        throw new ErroCompilacao('não é possível encontrar o símbolo: classe ' + c.superNome, c.linha, 1);
      }
      for (const m of c.metodos) {
        if (!c.metodosPorNome.has(m.nome)) c.metodosPorNome.set(m.nome, []);
        c.metodosPorNome.get(m.nome).push(m);
        m.params.forEach(p => this.validarTipo(p.tipo, m.linha));
        if (m.ret !== 'void') this.validarTipo(m.ret, m.linha);
      }
      c.campos.forEach(f => this.validarTipo(f.tipo, f.linha));
    }
    this.rt = null;
    for (const c of this.classes.values()) this.compilarClasse(c);
  }

  validarTipo(t, linha) {
    let b = t; while (ehArr(b)) b = elemDe(b);
    if (PRIM.has(b) || b === 'String' || b === 'Object' || b === 'var' || this.classes.has(b) || ehExcecaoLib(b) || BOXES[b]) return;
    if (NAO_SUPORTADAS.has(b)) throw new ErroCompilacao(`a classe ${b} não está disponível neste interpretador (use arrays)`, linha, 1);
    throw new ErroCompilacao('não é possível encontrar o símbolo: classe ' + b, linha, 1);
  }

  /** Busca campo na classe ou superclasses do arquivo. */
  campoDe(cls, nome) {
    for (let c = cls; c; c = c.superNome ? this.classes.get(c.superNome) : null) {
      const f = c.campos.find(x => x.nome === nome);
      if (f) return { f, c };
    }
    return null;
  }
  metodosDe(cls, nome) {
    const out = [];
    for (let c = cls; c; c = c.superNome ? this.classes.get(c.superNome) : null) {
      (c.metodosPorNome.get(nome) || []).forEach(m => { if (!out.some(o => o.params.length === m.params.length && o.params.every((p, i) => p.tipo === m.params[i].tipo))) out.push(m); });
    }
    return out;
  }
  ehSubclasse(a, b) {
    if (a === b) return true;
    if (this.classes.has(a)) { const s = this.classes.get(a).superNome; return s ? this.ehSubclasse(s, b) : b === 'Object'; }
    if (ehExcecaoLib(a)) { for (let x = a; x; x = PAI_EXC[x]) if (x === b) return true; return b === 'Object'; }
    return b === 'Object';
  }

  /* ---------- compatibilidade de atribuição ---------- */
  atribuivel(de, para, constInt) {
    if (de === para) return true;
    if (para === 'var') return true;
    if (ehNum(de) && ehNum(para)) {
      if (para === 'char') return constInt !== undefined && constInt >= 0 && constInt <= 65535 && de !== 'long' && INTEGRAL.has(de);
      if ((para === 'byte' || para === 'short') && constInt !== undefined && INTEGRAL.has(de) && de !== 'long') return para === 'byte' ? constInt >= -128 && constInt <= 127 : constInt >= -32768 && constInt <= 32767;
      if (de === 'char') return RANK[para] >= 3;
      return RANK[de] <= RANK[para];
    }
    if (BOXES[para] && (BOXES[para] === de || (ehNum(de) && ehNum(BOXES[para]) && BOXES[para] === 'double' && de === 'int' && false))) return true;
    if (BOXES[de] && BOXES[de] === para) return true;
    if (de === 'null') return ehRef(para);
    if (para === 'Object') return true;
    if (ehArr(de) && ehArr(para)) return elemDe(de) === elemDe(para) || (ehRef(elemDe(de)) && this.atribuivel(elemDe(de), elemDe(para)));
    if (ehRef(de) && ehRef(para)) return this.ehSubclasse(de, para);
    return false;
  }
  checaAtrib(de, para, no, constInt) {
    if (!this.atribuivel(de, para, constInt)) {
      const perda = ehNum(de) && ehNum(para) ? `: possível conversão com perda de ${de} para ${para}` : `: ${nomeTipo(de)} não pode ser convertido para ${para}`;
      throw new ErroCompilacao('tipos incompatíveis' + perda, no.linha, no.col);
    }
  }
  /** Converte valor do tipo 'de' para 'para' (alargamento) */
  conv(f, de, para) {
    if (de === para) return f;
    if (para === 'char' && de !== 'char') return fr => f(fr) & 0xFFFF;
    if (para === 'byte') return fr => (f(fr) << 24) >> 24;
    if (para === 'short') return fr => (f(fr) << 16) >> 16;
    if (para === 'float' && de !== 'float') return fr => Math.fround(f(fr));
    return f;
  }

  /* ---------- classes ---------- */
  compilarClasse(c) {
    for (const f of c.campos) {
      if (f.estatico) {
        c.estaticos[f.nome] = padrao(f.tipo);
        if (f.init) f.initF = this.compilarInicializador(f, c);
      } else if (f.init) f.initF = this.compilarInicializador(f, c);
    }
    for (const m of c.metodos) if (m.corpo) this.compilarMetodo(m, c, false);
    for (const k of c.ctors) { k.classeCtor = c.nome; this.compilarMetodo(k, c, true); }
    for (const b of c.blocosEstaticos) {
      const m = { nome: '<clinit>', params: [], ret: 'void', estatico: b.estatico, corpo: b.corpo, linha: b.corpo.linha };
      this.compilarMetodo(m, c, false);
      b.exec = m.exec;
    }
  }

  compilarInicializador(f, c) {
    const ctx = this.novoContexto(c, f.estatico, 'void', '<init>');
    const ini = this.expressaoComAlvo(f.init, f.tipo, ctx);
    return fr => ini(fr);
  }

  novoContexto(cls, estatico, ret, nomeMetodo) {
    return { cls, estatico, ret, nomeMetodo, escopos: [new Map()], nSlots: 0, laços: 0, rotulos: [] };
  }
  declarar(ctx, nome, tipo, no) {
    for (const e of ctx.escopos) if (e.has(nome)) throw new ErroCompilacao(`a variável ${nome} já foi definida neste método`, no.linha, no.col || 1);
    const v = { slot: ctx.nSlots++, tipo };
    ctx.escopos[ctx.escopos.length - 1].set(nome, v);
    return v;
  }
  procurar(ctx, nome) {
    for (let i = ctx.escopos.length - 1; i >= 0; i--) if (ctx.escopos[i].has(nome)) return ctx.escopos[i].get(nome);
    return null;
  }

  compilarMetodo(m, c, ehCtor) {
    const ctx = this.novoContexto(c, !ehCtor && m.estatico, ehCtor ? 'void' : m.ret, ehCtor ? c.nome : m.nome);
    m.slotsParams = m.params.map(p => this.declarar(ctx, p.nome, p.tipo, m).slot);
    if (ehCtor) {
      const st0 = m.corpo.stmts[0];
      const explicito = st0 && st0.k === 'expr' && st0.e.k === 'superCtor';
      m.corpo.stmts.slice(1).forEach(st => { if (st.k === 'expr' && st.e.k === 'superCtor') throw new ErroCompilacao('a chamada a super(...) deve ser a primeira instrução do construtor', st.linha, 1); });
      if (!explicito && c.superNome && this.classes.has(c.superNome)) {
        m.corpo = { ...m.corpo, stmts: [{ k: 'expr', e: { k: 'superCtor', args: [], linha: m.linha, col: 1 }, linha: m.linha }, ...m.corpo.stmts] };
      }
    }
    const termina = completa(m.corpo);
    if (!ehCtor && m.ret !== 'void' && termina) throw new ErroCompilacao(`instrução return ausente: o método ${m.nome} deve retornar ${m.ret} em todos os caminhos`, m.corpo.fimLinha || m.linha, m.corpo.fimCol || 1);
    const corpo = this.bloco(m.corpo, ctx, true);
    const nSlots = () => ctx.nSlots;
    const prog = this;
    const naoVoid = !ehCtor && m.ret !== 'void';
    m.exec = (self, args, rt) => {
      const fr = { s: new Array(nSlots()), self, rv: undefined, lb: null };
      for (let i = 0; i < args.length; i++) fr.s[i] = args[i];
      const r = corpo(fr);
      if (naoVoid && r !== RET) throw new ErroCompilacao(`instrução return ausente no método ${m.nome}`, m.linha, 1);
      return fr.rv;
    };
    m.classe = c.nome;
    void prog;
  }

  /* ============================================================
   *  Instruções
   * ============================================================ */
  bloco(b, ctx, mesmoEscopo) {
    if (!mesmoEscopo) ctx.escopos.push(new Map());
    const fs = b.stmts.map(s => this.instrucao(s, ctx));
    if (!mesmoEscopo) ctx.escopos.pop();
    const n = fs.length;
    if (n === 1) return fs[0];
    return fr => { for (let i = 0; i < n; i++) { const r = fs[i](fr); if (r) return r; } return 0; };
  }

  instrucao(s, ctx) {
    const f = this.instrucao_(s, ctx);
    const L = s.linha;
    const rt = () => this.rt;
    if (s.k === 'bloco' || s.k === 'vazio' || s.k === 'rotulo') return f;
    return fr => { rt().linha(L); return f(fr); };
  }

  instrucao_(s, ctx) {
    switch (s.k) {
      case 'bloco': return this.bloco(s, ctx, false);
      case 'vazio': return () => 0;
      case 'decl': {
        const fs = s.vars.map(v => {
          let tipo = v.tipo;
          let ini = null;
          if (tipo === 'var') {
            if (!v.init) throw new ErroCompilacao("não é possível usar 'var' sem inicializador", v.linha, 1);
            if (v.init.k === 'arrInit') throw new ErroCompilacao("não é possível usar 'var' com inicializador de array", v.linha, 1);
            const ex = this.expressao(v.init, ctx);
            tipo = ex.t === 'null' ? 'Object' : ex.t;
            ini = ex.f;
          } else {
            this.validarTipo(tipo, v.linha);
            if (v.init) ini = this.expressaoComAlvo(v.init, tipo, ctx);
          }
          const vv = this.declarar(ctx, v.nome, tipo, v);
          const slot = vv.slot;
          if (!ini) return fr => { fr.s[slot] = undefined; return 0; };
          return fr => { fr.s[slot] = ini(fr); return 0; };
        });
        if (fs.length === 1) return fs[0];
        return fr => { for (const f of fs) f(fr); return 0; };
      }
      case 'expr': {
        const ex = this.expressao(s.e, ctx, true);
        const f = ex.f;
        return fr => { f(fr); return 0; };
      }
      case 'if': {
        const c = this.condicao(s.cond, ctx);
        ctx.escopos.push(new Map()); const a = this.instrucao(s.entao, ctx); ctx.escopos.pop();
        let b = null;
        if (s.senao) { ctx.escopos.push(new Map()); b = this.instrucao(s.senao, ctx); ctx.escopos.pop(); }
        if (s.entao.k === 'decl') throw new ErroCompilacao('declaração de variável não é permitida aqui (use chaves { })', s.entao.linha, 1);
        return b ? fr => (c(fr) ? a(fr) : b(fr)) : fr => (c(fr) ? a(fr) : 0);
      }
      case 'while': case 'dowhile': case 'for': case 'foreach': return this.laco(s, ctx, null);
      case 'rotulo': {
        if (['while', 'dowhile', 'for', 'foreach'].includes(s.stmt.k)) return this.laco(s.stmt, ctx, s.rotulo);
        ctx.rotulos.push(s.rotulo);
        const f = this.instrucao(s.stmt, ctx);
        ctx.rotulos.pop();
        const R = s.rotulo;
        return fr => { const r = f(fr); if (r === BRK && fr.lb === R) { fr.lb = null; return 0; } return r; };
      }
      case 'ret': {
        if (ctx.nomeMetodo === '<init>' || ctx.nomeMetodo === '<clinit>') throw new ErroCompilacao('return fora de método', s.linha, 1);
        if (!s.e) {
          if (ctx.ret !== 'void') throw new ErroCompilacao('instrução return ausente: o método deve retornar ' + ctx.ret, s.linha, 1);
          return fr => { fr.rv = undefined; return RET; };
        }
        if (ctx.ret === 'void') throw new ErroCompilacao('tipos incompatíveis: valor de retorno inesperado (o método é void)', s.linha, 1);
        const f = this.expressaoComAlvo(s.e, ctx.ret, ctx);
        return fr => { fr.rv = f(fr); return RET; };
      }
      case 'brk': {
        if (!ctx.laços && !s.rotulo && !ctx.switches) throw new ErroCompilacao('break fora de switch ou laço', s.linha, 1);
        if (s.rotulo && !ctx.rotulos.includes(s.rotulo)) throw new ErroCompilacao('rótulo não definido: ' + s.rotulo, s.linha, 1);
        const R = s.rotulo;
        return fr => { fr.lb = R; return BRK; };
      }
      case 'cnt': {
        if (!ctx.laços) throw new ErroCompilacao('continue fora de laço', s.linha, 1);
        const R = s.rotulo;
        return fr => { fr.lb = R; return CNT; };
      }
      case 'throw': {
        const ex = this.expressao(s.e, ctx);
        if (!(ehExcecaoLib(ex.t) || (this.classes.has(ex.t) && this.ehSubclasse(ex.t, 'Throwable')))) throw new ErroCompilacao('tipos incompatíveis: ' + ex.t + ' não pode ser convertido para Throwable', s.linha, 1);
        const f = ex.f;
        return fr => { const o = f(fr); if (o === null) this.rt.lanca('NullPointerException', 'Cannot throw null'); this.rt.lancaObj(o); };
      }
      case 'try': {
        const corpo = this.bloco(s.bloco, ctx, false);
        const cats = s.catches.map(c => {
          ctx.escopos.push(new Map());
          c.tipos.forEach(t => this.validarTipo(t, s.linha));
          const v = this.declarar(ctx, c.nome, c.tipos.length === 1 ? c.tipos[0] : 'Exception', s);
          const b = this.bloco(c.bloco, ctx, true);
          ctx.escopos.pop();
          return { tipos: c.tipos, slot: v.slot, b };
        });
        const fin = s.fin ? this.bloco(s.fin, ctx, false) : null;
        const prog = this;
        return fr => {
          let r = 0, pendente = null;
          try { r = corpo(fr); } catch (e) {
            if (!(e instanceof ExcecaoJava)) throw e;
            const tipo = e.obj.tipo;
            const c = cats.find(x => x.tipos.some(t => prog.ehSubclasse(tipo, t)));
            if (!c) pendente = e;
            else {
              fr.s[c.slot] = e.obj;
              try { r = c.b(fr); } catch (e2) { if (fin) pendente = e2; else throw e2; }
            }
          } finally {
            if (fin) {
              const salvaRv = fr.rv, salvaLb = fr.lb;
              const r2 = fin(fr);
              if (r2) return r2;
              fr.rv = salvaRv; fr.lb = salvaLb;
            }
          }
          if (pendente) throw pendente;
          return r;
        };
      }
      case 'switch': {
        const ex = this.expressao(s.e, ctx);
        const t = ex.t === 'Integer' ? 'int' : ex.t === 'Character' ? 'char' : ex.t;
        if (!['int', 'char', 'short', 'byte', 'String'].includes(t)) throw new ErroCompilacao('switch não suportado para o tipo ' + ex.t, s.linha, 1);
        ctx.escopos.push(new Map());
        ctx.switches = (ctx.switches || 0) + 1;
        const mapa = new Map();
        let def = -1;
        const corpos = [];
        s.casos.forEach((c, i) => {
          if (c.vals === null) { if (def >= 0) throw new ErroCompilacao("rótulo 'default' duplicado", s.linha, 1); def = i; }
          else c.vals.forEach(v => {
            const cv = this.constante(v, ctx);
            if (cv === undefined) throw new ErroCompilacao('rótulo do case deve ser uma constante', v.linha, v.col);
            if (mapa.has(cv)) throw new ErroCompilacao('rótulo de case duplicado', v.linha, v.col);
            mapa.set(cv, i);
          });
          corpos.push(c.stmts.map(st => this.instrucao(st, ctx)));
        });
        ctx.switches--;
        ctx.escopos.pop();
        const f = ex.f;
        return fr => {
          let v = f(fr);
          if (v === null) this.rt.lanca('NullPointerException', 'switch sobre valor null');
          let i = mapa.has(v) ? mapa.get(v) : def;
          if (i < 0) return 0;
          for (; i < corpos.length; i++) {
            for (const st of corpos[i]) {
              const r = st(fr);
              if (r === BRK && fr.lb === null) return 0;
              if (r) return r;
            }
          }
          return 0;
        };
      }
      default: throw new ErroCompilacao('instrução não suportada: ' + s.k, s.linha, 1);
    }
  }

  constante(e, ctx) {
    if (e.k === 'lit') return e.tipo === 'String' || ehNum(e.tipo) ? e.v : undefined;
    if (e.k === 'un' && e.op === '-' && e.e.k === 'lit') return -e.e.v;
    if (e.k === 'nome' || e.k === 'campo') {
      try {
        const ex = this.expressao(e, ctx);
        if (ex.cte !== undefined) return ex.cte;
      } catch (x) { return undefined; }
    }
    return undefined;
  }

  laco(s, ctx, rotulo) {
    ctx.escopos.push(new Map());
    ctx.laços++;
    if (rotulo) ctx.rotulos.push(rotulo);
    let init = [], cond = null, upd = [], corpo, foreach = null;
    if (s.k === 'for') {
      init = s.init.map(st => this.instrucao(st, ctx));
      cond = s.cond ? this.condicao(s.cond, ctx) : null;
      upd = s.upd.map(u => this.expressao(u, ctx, true).f);
    } else if (s.k === 'foreach') {
      const ex = this.expressao(s.expr, ctx);
      if (!ehArr(ex.t)) throw new ErroCompilacao('for-each só é suportado para arrays (tipo encontrado: ' + ex.t + ')', s.linha, 1);
      const te = elemDe(ex.t);
      const tv = s.tipo === 'var' ? te : s.tipo;
      this.checaAtrib(te, tv, s);
      const v = this.declarar(ctx, s.nome, tv, s);
      foreach = { arr: ex.f, slot: v.slot };
    } else cond = this.condicao(s.cond, ctx);
    ctx.escopos.push(new Map());
    corpo = this.instrucao(s.corpo, ctx);
    ctx.escopos.pop();
    if (rotulo) ctx.rotulos.pop();
    ctx.laços--;
    ctx.escopos.pop();
    const R = rotulo;
    const rt = () => this.rt;
    // trata o sinal devolvido pelo corpo: 0 continua, 1 sai do laço, 2 encerra a função com o sinal
    const trata = (r, fr) => {
      if (r === BRK) { if (fr.lb === null || fr.lb === R) { fr.lb = null; return 1; } return 2; }
      if (r === CNT) { if (fr.lb === null || fr.lb === R) { fr.lb = null; return 0; } return 2; }
      return r ? 2 : 0;
    };
    if (foreach) {
      const { arr, slot } = foreach;
      return fr => {
        const a = arr(fr);
        if (a === null) rt().lanca('NullPointerException', 'Cannot read the array length because the array is null');
        for (let i = 0; i < a.length; i++) {
          rt().passo();
          fr.s[slot] = a[i];
          const r = corpo(fr); const k = trata(r, fr);
          if (k === 1) break; if (k === 2) return r;
        }
        return 0;
      };
    }
    if (s.k === 'dowhile') {
      return fr => {
        do {
          rt().passo();
          const r = corpo(fr); const k = trata(r, fr);
          if (k === 1) break; if (k === 2) return r;
        } while (cond(fr));
        return 0;
      };
    }
    const nu = upd.length;
    return fr => {
      for (const f of init) f(fr);
      for (;;) {
        rt().passo();
        if (cond && !cond(fr)) break;
        const r = corpo(fr); const k = trata(r, fr);
        if (k === 1) break; if (k === 2) return r;
        for (let i = 0; i < nu; i++) upd[i](fr);
      }
      return 0;
    };
  }

  condicao(e, ctx) {
    const ex = this.expressao(e, ctx);
    if (ex.t !== 'boolean' && ex.t !== 'Boolean') throw new ErroCompilacao('tipos incompatíveis: ' + nomeTipo(ex.t) + ' não pode ser convertido para boolean', e.linha, e.col);
    return ex.f;
  }

  /** Expressão que será atribuída a um alvo do tipo 'tipo' (aceita inicializador de array). */
  expressaoComAlvo(e, tipo, ctx) {
    if (e.k === 'arrInit') {
      if (!ehArr(tipo)) throw new ErroCompilacao('inicializador de array ilegal para ' + tipo, e.linha, e.col);
      return this.arrInit(e, tipo, ctx);
    }
    const ex = this.expressao(e, ctx);
    this.checaAtrib(ex.t, tipo, e, ex.cte !== undefined && INTEGRAL.has(ex.t) ? ex.cte : undefined);
    if (BOXES[tipo] && ehNum(ex.t) && BOXES[tipo] === 'double' && ex.t !== 'double') return ex.f;
    return this.conv(ex.f, ex.t, tipo);
  }

  arrInit(e, tipo, ctx) {
    const te = elemDe(tipo);
    const fs = e.elems.map(x => this.expressaoComAlvo(x, te, ctx));
    const rt = () => this.rt;
    return fr => { const a = fs.map(f => f(fr)); a.__t = te; rt().aloca(a.length); return a; };
  }

  /* ============================================================
   *  Expressões: retornam {t: tipo, f: fr => valor, cte?}
   * ============================================================ */
  expressao(e, ctx, comoInstrucao) {
    const r = this.expressao_(e, ctx, comoInstrucao);
    if (r.t === 'void' && !comoInstrucao) throw new ErroCompilacao("tipo 'void' não permitido aqui", e.linha, e.col);
    return r;
  }

  expressao_(e, ctx) {
    const rt = () => this.rt;
    switch (e.k) {
      case 'lit': {
        if (e.tipo === 'int' && e.v === 2147483648) throw new ErroCompilacao('número inteiro grande demais: 2147483648', e.linha, e.col);
        const v = e.v;
        return { t: e.tipo, f: () => v, cte: v };
      }
      case 'this':
        if (ctx.estatico) throw new ErroCompilacao("não é possível usar 'this' em um contexto estático", e.linha, e.col);
        return { t: ctx.cls.nome, f: fr => fr.self };
      case 'nome': return this.nome(e, ctx);
      case 'campo': return this.campo(e, ctx);
      case 'idx': {
        const a = this.expressao(e.arr, ctx);
        if (!ehArr(a.t)) throw new ErroCompilacao('um array é exigido, mas foi encontrado ' + nomeTipo(a.t), e.linha, e.col);
        const i = this.indice(e.i, ctx);
        const af = a.f, idf = i;
        return { t: elemDe(a.t), f: fr => { const arr = af(fr), k = idf(fr); rt().checaIdx(arr, k); return arr[k]; } };
      }
      case 'chamada': return this.chamada(e, ctx);
      case 'superCtor': {
        if (ctx.nomeMetodo !== ctx.cls.nome || ctx.estatico) throw new ErroCompilacao('super(...) só pode ser usado como primeira instrução de um construtor', e.linha, e.col);
        const sup = ctx.cls.superNome;
        const args = e.args.map(a => this.expressao(a, ctx));
        if (!sup || sup === 'Object') { if (args.length) throw new ErroCompilacao('o construtor Object não recebe argumentos', e.linha, e.col); return { t: 'void', f: () => {} }; }
        if (ehExcecaoLib(sup)) {
          if (args.length > 1) throw new ErroCompilacao(`construtor de ${sup} com ${args.length} argumentos não é suportado`, e.linha, e.col);
          const fm = args[0] ? this.paraTexto(args[0]) : null;
          return { t: 'void', f: fr => { fr.self.f.__msg = fm ? fm(fr) : null; } };
        }
        const sc = this.classes.get(sup);
        if (!sc.ctors.length) {
          if (args.length) throw new ErroCompilacao(`o construtor ${sup} não pode ser aplicado aos argumentos informados`, e.linha, e.col);
          return { t: 'void', f: () => {} };
        }
        const k = this.escolher(sc.ctors, args, e, 'construtor ' + sup);
        const fs = args.map((a, i) => this.conv(a.f, a.t, k.params[i].tipo));
        const L = e.linha;
        return { t: 'void', f: fr => rt().chamar(k, fr.self, fs.map(g => g(fr)), sup + '.<init>', L) };
      }
      case 'super': throw new ErroCompilacao("use super.metodo(...) ou super(...)", e.linha, e.col);
      case 'novo': return this.novo(e, ctx);
      case 'novoArr': {
        this.validarTipo(e.elem, e.linha);
        const tipo = e.elem + '[]'.repeat(e.dims.length + e.extra);
        if (e.init) return { t: tipo, f: this.arrInit(e.init, tipo, ctx) };
        const dims = e.dims.map(d => this.indice(d, ctx));
        const nd = dims.length;
        const criar = (ns, nivel, tipoAtual) => {
          const n = ns[nivel];
          if (n < 0) rt().lanca('NegativeArraySizeException', String(n));
          rt().aloca(n);
          const te = elemDe(tipoAtual);
          const a = new Array(n);
          a.__t = te;
          if (nivel + 1 < nd) for (let i = 0; i < n; i++) a[i] = criar(ns, nivel + 1, te);
          else { const p = ehArr(te) ? null : padrao(te); a.fill(p); }
          return a;
        };
        return { t: tipo, f: fr => criar(dims.map(d => d(fr)), 0, tipo) };
      }
      case 'un': {
        const x = this.expressao(e.e, ctx);
        const t = BOXES[x.t] || x.t;
        if (e.op === '!') {
          if (t !== 'boolean') throw new ErroCompilacao("tipo de operando inválido para o operador '!': " + x.t, e.linha, e.col);
          const f = x.f; return { t: 'boolean', f: fr => !f(fr), cte: x.cte !== undefined ? !x.cte : undefined };
        }
        if (!ehNum(t)) throw new ErroCompilacao(`tipo de operando inválido para o operador '${e.op}': ${x.t}`, e.linha, e.col);
        const tr = t === 'double' ? 'double' : t === 'float' ? 'float' : t === 'long' ? 'long' : 'int';
        const f = x.f;
        if (e.op === '+') return { t: tr, f, cte: x.cte };
        if (e.op === '-') {
          const g = tr === 'int' ? fr => (-f(fr)) | 0 : fr => -f(fr);
          return { t: tr, f: g, cte: x.cte !== undefined ? (tr === 'int' ? (-x.cte) | 0 : -x.cte) : undefined };
        }
        if (e.op === '~') { if (tr === 'double') throw new ErroCompilacao("operador '~' inválido para double", e.linha, e.col); return { t: tr, f: fr => ~f(fr) }; }
        break;
      }
      case 'pre': case 'pos': return this.incremento(e, ctx);
      case 'bin': return this.binario(e, ctx);
      case 'atr': return this.atribuicao(e, ctx);
      case 'ter': {
        const c = this.condicao(e.c, ctx);
        const a = this.expressao(e.a, ctx), b = this.expressao(e.b, ctx);
        let t;
        const ta = BOXES[a.t] || a.t, tb = BOXES[b.t] || b.t;
        if (ehNum(ta) && ehNum(tb)) t = ta === tb ? ta : promove(ta, tb);
        else if (ta === tb) t = ta;
        else if (a.t === 'null') t = b.t; else if (b.t === 'null') t = a.t;
        else if (ehRef(a.t) && ehRef(b.t)) t = this.ehSubclasse(a.t, b.t) ? b.t : this.ehSubclasse(b.t, a.t) ? a.t : 'Object';
        else throw new ErroCompilacao('tipos incompatíveis no operador ?: (' + a.t + ' e ' + b.t + ')', e.linha, e.col);
        const fa = a.f, fb = b.f;
        return { t, f: fr => (c(fr) ? fa(fr) : fb(fr)) };
      }
      case 'cast': {
        this.validarTipo(e.tipo, e.linha);
        const x = this.expressao(e.e, ctx);
        const de = BOXES[x.t] || x.t, para = e.tipo;
        const f = x.f;
        if (ehNum(de) && ehNum(para)) {
          const cteOk = x.cte;
          let g;
          if (para === 'int') g = de === 'double' || de === 'float' ? fr => rt().d2i(f(fr)) : de === 'long' ? fr => Number(BigInt.asIntN(32, BigInt(Math.trunc(f(fr))))) : f;
          else if (para === 'long') g = de === 'double' || de === 'float' ? fr => rt().d2l(f(fr)) : f;
          else if (para === 'char') g = de === 'double' || de === 'float' ? fr => rt().d2i(f(fr)) & 0xFFFF : fr => f(fr) & 0xFFFF;
          else if (para === 'byte') g = fr => ((de === 'double' ? rt().d2i(f(fr)) : f(fr)) << 24) >> 24;
          else if (para === 'short') g = fr => ((de === 'double' ? rt().d2i(f(fr)) : f(fr)) << 16) >> 16;
          else if (para === 'float') g = fr => Math.fround(f(fr));
          else g = f;
          let cte;
          if (cteOk !== undefined) { try { cte = g({}); } catch (x2) { cte = undefined; } }
          return { t: para, f: g, cte };
        }
        if (de === 'boolean' || para === 'boolean') {
          if (de !== para) throw new ErroCompilacao(`tipos incompatíveis: ${x.t} não pode ser convertido para ${para}`, e.linha, e.col);
          return { t: para, f };
        }
        if (ehRef(de) && ehRef(para)) {
          if (!(this.ehSubclasse(de, para) || this.ehSubclasse(para, de) || de === 'Object' || de === 'null')) throw new ErroCompilacao(`tipos incompatíveis: ${x.t} não pode ser convertido para ${para}`, e.linha, e.col);
          const prog = this;
          return { t: para, f: fr => { const v = f(fr); if (v !== null && v.__c && !prog.ehSubclasse(v.__c.nome, para)) rt().lanca('ClassCastException', `class ${v.__c.nome} cannot be cast to class ${para}`); return v; } };
        }
        throw new ErroCompilacao(`tipos incompatíveis: ${x.t} não pode ser convertido para ${para}`, e.linha, e.col);
      }
      case 'inst': {
        const x = this.expressao(e.e, ctx);
        const t = e.tipo, prog = this, f = x.f;
        return { t: 'boolean', f: fr => { const v = f(fr); if (v === null || v === undefined) return false; const tv = v.__c ? v.__c.nome : v.__exc ? v.tipo : typeof v === 'string' ? 'String' : ehArr(v.__t + '[]') ? v.__t + '[]' : 'Object'; return prog.ehSubclasse(tv, t) || tv === t; } };
      }
      case 'swexpr': {
        const ex = this.expressao(e.e, ctx);
        const ts = BOXES[ex.t] || ex.t;
        if (!['int', 'char', 'short', 'byte', 'String'].includes(ts)) throw new ErroCompilacao('switch não suportado para o tipo ' + ex.t, e.linha, e.col);
        const mapa = new Map(); let def = -1;
        const ramos = e.casos.map((c, i) => {
          if (c.vals === null) def = i;
          else c.vals.forEach(v => { const cv = this.constante(v, ctx); if (cv === undefined) throw new ErroCompilacao('rótulo do case deve ser uma constante', v.linha, v.col); if (mapa.has(cv)) throw new ErroCompilacao('rótulo de case duplicado', v.linha, v.col); mapa.set(cv, i); });
          if (c.stmt) { ctx.escopos.push(new Map()); const st = this.instrucao(c.stmt, ctx); ctx.escopos.pop(); return { st }; }
          return { x: this.expressao(c.expr, ctx) };
        });
        if (def < 0) throw new ErroCompilacao('a expressão switch não cobre todos os valores possíveis (falta o default)', e.linha, e.col);
        const tipos = ramos.filter(r => r.x).map(r => BOXES[r.x.t] || r.x.t);
        let t = tipos[0] || 'int';
        for (const u of tipos.slice(1)) {
          if (u === t) continue;
          if (ehNum(u) && ehNum(t)) t = promove(t, u);
          else if (u === 'null' || t === 'null') t = u === 'null' ? t : u;
          else throw new ErroCompilacao(`tipos incompatíveis nos ramos do switch (${t} e ${u})`, e.linha, e.col);
        }
        const fs = ramos.map(r => (r.x ? this.conv(r.x.f, BOXES[r.x.t] || r.x.t, t) : fr => { r.st(fr); }));
        const f = ex.f;
        return { t, f: fr => { const v = f(fr); if (v === null) rt().lanca('NullPointerException', ''); const i = mapa.has(v) ? mapa.get(v) : def; return fs[i](fr); } };
      }
      case 'arrInit': throw new ErroCompilacao('inicializador de array só é permitido na declaração (use new int[]{ ... })', e.linha, e.col);
      default: break;
    }
    throw new ErroCompilacao('expressão não suportada', e.linha, e.col);
  }

  indice(e, ctx) {
    const x = this.expressao(e, ctx);
    const t = BOXES[x.t] || x.t;
    if (!(INTEGRAL.has(t) && t !== 'long')) throw new ErroCompilacao('tipos incompatíveis: ' + (t === 'long' || t === 'double' ? 'possível conversão com perda de ' + t + ' para int' : x.t + ' não pode ser convertido para int'), e.linha, e.col);
    return x.f;
  }

  /* ---------- nomes, campos ---------- */
  nome(e, ctx) {
    const v = this.procurar(ctx, e.n);
    const rt = () => this.rt;
    if (v) {
      const slot = v.slot, nome = e.n;
      return {
        t: v.tipo,
        f: fr => { const x = fr.s[slot]; if (x === undefined) rt().naoInicializada(nome); return x; },
        lv: { tipo: v.tipo, get: fr => { const x = fr.s[slot]; if (x === undefined) rt().naoInicializada(nome); return x; }, set: (fr, val) => { fr.s[slot] = val; } }
      };
    }
    const cf = this.campoDe(ctx.cls, e.n);
    if (cf) {
      const { f: campo, c } = cf;
      if (campo.estatico) {
        const cte = campo.final && campo.init && campo.init.k === 'lit' ? campo.init.v : undefined;
        return { t: campo.tipo, f: () => c.estaticos[campo.nome], cte, lv: { tipo: campo.tipo, get: () => c.estaticos[campo.nome], set: (fr, val) => { c.estaticos[campo.nome] = val; } } };
      }
      if (ctx.estatico) throw new ErroCompilacao(`a variável não estática ${e.n} não pode ser referenciada de um contexto estático`, e.linha, e.col);
      const n = e.n;
      return { t: campo.tipo, f: fr => fr.self.f[n], lv: { tipo: campo.tipo, get: fr => fr.self.f[n], set: (fr, val) => { fr.self.f[n] = val; } } };
    }
    if (this.classes.has(e.n) || CLASSES_LIB.has(e.n)) return { t: '#classe:' + e.n, f: () => null, classe: e.n };
    if (NAO_SUPORTADAS.has(e.n)) throw new ErroCompilacao(`a classe ${e.n} não está disponível neste interpretador`, e.linha, e.col);
    throw new ErroCompilacao('não é possível encontrar o símbolo: variável ' + e.n, e.linha, e.col);
  }

  campo(e, ctx) {
    const rt = () => this.rt;
    const alvo = this.expressao_(e.alvo, ctx);
    if (alvo.classe) {
      const cn = alvo.classe;
      if (this.classes.has(cn)) {
        const cf = this.campoDe(this.classes.get(cn), e.n);
        if (!cf) throw new ErroCompilacao(`não é possível encontrar o símbolo: variável ${e.n} na classe ${cn}`, e.linha, e.col);
        if (!cf.f.estatico) throw new ErroCompilacao(`a variável não estática ${e.n} não pode ser referenciada de um contexto estático`, e.linha, e.col);
        const c = cf.c, n = e.n;
        return { t: cf.f.tipo, f: () => c.estaticos[n], lv: { tipo: cf.f.tipo, get: () => c.estaticos[n], set: (fr, v) => { c.estaticos[n] = v; } } };
      }
      const k = cn + '.' + e.n;
      const CONST = {
        'Integer.MAX_VALUE': ['int', 2147483647], 'Integer.MIN_VALUE': ['int', -2147483648], 'Long.MAX_VALUE': ['long', 9223372036854775807],
        'Long.MIN_VALUE': ['long', -9223372036854775808], 'Double.MAX_VALUE': ['double', Number.MAX_VALUE], 'Double.MIN_VALUE': ['double', Number.MIN_VALUE],
        'Double.POSITIVE_INFINITY': ['double', Infinity], 'Double.NEGATIVE_INFINITY': ['double', -Infinity], 'Double.NaN': ['double', NaN],
        'Math.PI': ['double', Math.PI], 'Math.E': ['double', Math.E], 'Character.MAX_VALUE': ['char', 65535], 'Character.MIN_VALUE': ['char', 0]
      };
      if (CONST[k]) { const [t, v] = CONST[k]; return { t, f: () => v, cte: v }; }
      if (k === 'System.out' || k === 'System.err') return { t: '#PrintStream', f: () => (cn, null), err: e.n === 'err' };
      throw new ErroCompilacao(`não é possível encontrar o símbolo: ${k}`, e.linha, e.col);
    }
    if (ehArr(alvo.t)) {
      if (e.n !== 'length') throw new ErroCompilacao(`não é possível encontrar o símbolo: ${e.n} (arrays só têm o campo length)`, e.linha, e.col);
      const f = alvo.f;
      return { t: 'int', f: fr => { const a = f(fr); if (a === null) rt().lanca('NullPointerException', 'Cannot read the array length because the array is null'); return a.length; } };
    }
    if (alvo.t === 'String' && e.n === 'length') throw new ErroCompilacao('não é possível encontrar o símbolo: length (em String, use o método length())', e.linha, e.col);
    if (this.classes.has(alvo.t)) {
      const cf = this.campoDe(this.classes.get(alvo.t), e.n);
      if (!cf) throw new ErroCompilacao(`não é possível encontrar o símbolo: variável ${e.n} na classe ${alvo.t}`, e.linha, e.col);
      if (cf.f.privado && ctx && ctx.cls && ctx.cls.nome !== cf.c.nome) throw new ErroCompilacao(`${e.n} tem acesso privado em ${cf.c.nome}`, e.linha, e.col);
      const f = alvo.f, n = e.n;
      if (cf.f.estatico) { const c = cf.c; return { t: cf.f.tipo, f: fr => (f(fr), c.estaticos[n]), lv: { tipo: cf.f.tipo, get: () => c.estaticos[n], set: (fr, v) => { c.estaticos[n] = v; } } }; }
      const obj = fr => { const o = f(fr); if (o === null || o === undefined) rt().lanca('NullPointerException', `Cannot read field "${n}" because value is null`); return o; };
      return {
        t: cf.f.tipo, f: fr => obj(fr).f[n],
        lv: { tipo: cf.f.tipo, obj, get: (fr, o) => o.f[n], set: (fr, v, o) => { o.f[n] = v; }, campo: n }
      };
    }
    throw new ErroCompilacao(`não é possível encontrar o símbolo: ${e.n} (tipo ${nomeTipo(alvo.t)})`, e.linha, e.col);
  }

  /* ---------- operadores ---------- */
  binario(e, ctx) {
    const rt = () => this.rt;
    const a = this.expressao(e.a, ctx), b = this.expressao(e.b, ctx);
    const op = e.op;
    const ta = BOXES[a.t] || a.t, tb = BOXES[b.t] || b.t;
    const fa = a.f, fb = b.f;
    const cte = (x, y, g) => (x.cte !== undefined && y.cte !== undefined ? (() => { try { return g({}); } catch (z) { return undefined; } })() : undefined);
    if (op === '+' && (a.t === 'String' || b.t === 'String')) {
      if (a.t === 'void' || b.t === 'void') throw new ErroCompilacao("tipo 'void' não permitido aqui", e.linha, e.col);
      const sa = this.paraTexto(a), sb = this.paraTexto(b);
      const g = fr => sa(fr) + sb(fr);
      return { t: 'String', f: g, cte: cte(a, b, g) };
    }
    if (op === '&&' || op === '||') {
      if (ta !== 'boolean' || tb !== 'boolean') throw new ErroCompilacao(`tipos de operandos inválidos para o operador '${op}': ${a.t} e ${b.t}`, e.linha, e.col);
      return { t: 'boolean', f: op === '&&' ? fr => fa(fr) && fb(fr) : fr => fa(fr) || fb(fr) };
    }
    if (op === '==' || op === '!=') {
      const ok = (ehNum(ta) && ehNum(tb)) || (ta === 'boolean' && tb === 'boolean') || (ehRef(a.t) && ehRef(b.t));
      if (!ok) throw new ErroCompilacao(`tipos incomparáveis: ${a.t} e ${b.t}`, e.linha, e.col);
      const g = op === '==' ? fr => fa(fr) === fb(fr) : fr => fa(fr) !== fb(fr);
      return { t: 'boolean', f: g, cte: cte(a, b, g) };
    }
    if (['&', '|', '^'].includes(op) && ta === 'boolean' && tb === 'boolean') {
      const g = op === '&' ? fr => fa(fr) & fb(fr) ? true : false : op === '|' ? fr => !!(fa(fr) | fb(fr)) : fr => fa(fr) !== fb(fr);
      return { t: 'boolean', f: fr => !!g(fr) };
    }
    if (!ehNum(ta) || !ehNum(tb)) throw new ErroCompilacao(`tipos de operandos inválidos para o operador '${op}': ${nomeTipo(a.t)} e ${nomeTipo(b.t)}`, e.linha, e.col);
    if (['<', '>', '<=', '>='].includes(op)) {
      const g = { '<': fr => fa(fr) < fb(fr), '>': fr => fa(fr) > fb(fr), '<=': fr => fa(fr) <= fb(fr), '>=': fr => fa(fr) >= fb(fr) }[op];
      return { t: 'boolean', f: g, cte: cte(a, b, g) };
    }
    if (['<<', '>>', '>>>'].includes(op)) {
      if (!INTEGRAL.has(ta) || !INTEGRAL.has(tb)) throw new ErroCompilacao(`tipos de operandos inválidos para o operador '${op}'`, e.linha, e.col);
      const t = ta === 'long' ? 'long' : 'int';
      let g;
      if (t === 'int') g = { '<<': fr => fa(fr) << fb(fr), '>>': fr => fa(fr) >> fb(fr), '>>>': fr => (fa(fr) >>> fb(fr)) | 0 }[op];
      else g = fr => Number(BigInt.asIntN(64, op === '<<' ? BigInt(fa(fr)) << BigInt(fb(fr) & 63) : op === '>>' ? BigInt(fa(fr)) >> BigInt(fb(fr) & 63) : BigInt.asUintN(64, BigInt(fa(fr))) >> BigInt(fb(fr) & 63)));
      return { t, f: g, cte: cte(a, b, g) };
    }
    const t = promove(ta, tb);
    let g;
    if (t === 'int') {
      g = {
        '+': fr => (fa(fr) + fb(fr)) | 0, '-': fr => (fa(fr) - fb(fr)) | 0, '*': fr => Math.imul(fa(fr), fb(fr)),
        '/': fr => { const y = fb(fr); const x = fa(fr); if (y === 0) rt().lanca('ArithmeticException', '/ by zero'); return (x / y) | 0; },
        '%': fr => { const y = fb(fr); const x = fa(fr); if (y === 0) rt().lanca('ArithmeticException', '/ by zero'); return (x % y) | 0; },
        '&': fr => fa(fr) & fb(fr), '|': fr => fa(fr) | fb(fr), '^': fr => fa(fr) ^ fb(fr)
      }[op];
    } else if (t === 'long') {
      const w = x => (Number.isSafeInteger(x) ? x : Number(BigInt.asIntN(64, BigInt(Math.trunc(x)))));
      g = {
        '+': fr => w(fa(fr) + fb(fr)), '-': fr => w(fa(fr) - fb(fr)), '*': fr => { const x = fa(fr) * fb(fr); return Number.isSafeInteger(x) ? x : Number(BigInt.asIntN(64, BigInt(fa(fr)) * BigInt(fb(fr)))); },
        '/': fr => { const y = fb(fr); const x = fa(fr); if (y === 0) rt().lanca('ArithmeticException', '/ by zero'); return Math.trunc(x / y); },
        '%': fr => { const y = fb(fr); const x = fa(fr); if (y === 0) rt().lanca('ArithmeticException', '/ by zero'); return x % y; },
        '&': fr => Number(BigInt(fa(fr)) & BigInt(fb(fr))), '|': fr => Number(BigInt(fa(fr)) | BigInt(fb(fr))), '^': fr => Number(BigInt(fa(fr)) ^ BigInt(fb(fr)))
      }[op];
    } else {
      if (['&', '|', '^'].includes(op)) throw new ErroCompilacao(`tipos de operandos inválidos para o operador '${op}': ${a.t} e ${b.t}`, e.linha, e.col);
      g = { '+': fr => fa(fr) + fb(fr), '-': fr => fa(fr) - fb(fr), '*': fr => fa(fr) * fb(fr), '/': fr => fa(fr) / fb(fr), '%': fr => fa(fr) % fb(fr) }[op];
      if (t === 'float') { const g0 = g; g = fr => Math.fround(g0(fr)); }
    }
    return { t, f: g, cte: cte(a, b, g) };
  }

  /** Função que converte o valor de uma expressão em texto, como o Java faz em concatenações e println. */
  paraTexto(x) {
    const f = x.f, t = x.t, rt = () => this.rt;
    if (t === 'String') return fr => { const v = f(fr); return v === null ? 'null' : v; };
    if (t === 'char' || t === 'Character') return fr => { const v = f(fr); return v === null ? 'null' : String.fromCharCode(v); };
    if (t === 'double' || t === 'Double') return fr => { const v = f(fr); return v === null ? 'null' : doubleJava(v); };
    if (t === 'float' || t === 'Float') return fr => { const v = f(fr); return v === null ? 'null' : floatJava(v); };
    if (t === 'long' || t === 'Long') return fr => { const v = f(fr); return v === null ? 'null' : longTexto(v); };
    if (t === 'int' || t === 'short' || t === 'byte' || t === 'boolean' || BOXES[t]) return fr => String(f(fr));
    return fr => rt().textoObjeto(f(fr), t);
  }

  incremento(e, ctx) {
    const alvo = this.expressao(e.e, ctx);
    if (!alvo.lv) throw new ErroCompilacao(`argumento inesperado para ${e.op}: é necessária uma variável`, e.linha, e.col);
    const t = alvo.t;
    if (!ehNum(BOXES[t] || t)) throw new ErroCompilacao(`tipo de operando inválido para o operador '${e.op}': ${t}`, e.linha, e.col);
    const d = e.op === '++' ? 1 : -1;
    const ajusta = t === 'int' ? v => (v + d) | 0 : t === 'char' ? v => (v + d) & 0xFFFF : t === 'byte' ? v => ((v + d) << 24) >> 24 : t === 'short' ? v => ((v + d) << 16) >> 16 : v => v + d;
    const pre = e.k === 'pre';
    return { t, f: this.modificador(alvo, (atual) => ajusta(atual), pre) };
  }

  /** Cria f(fr) que lê o alvo, calcula novo valor com op(atual, fr) e grava. pre: retorna o novo; senão o antigo. */
  modificador(alvo, op, pre) {
    const lv = alvo.lv, rt = () => this.rt;
    if (alvo.idx) {
      const { arr, i } = alvo.idx;
      return fr => { const a = arr(fr), k = i(fr); rt().checaIdx(a, k); const v0 = a[k], v1 = op(v0, fr); rt().checaArmazena(a, v1); a[k] = v1; return pre ? v1 : v0; };
    }
    if (lv.obj) return fr => { const o = lv.obj(fr); const v0 = lv.get(fr, o), v1 = op(v0, fr); lv.set(fr, v1, o); return pre ? v1 : v0; };
    return fr => { const v0 = lv.get(fr), v1 = op(v0, fr); lv.set(fr, v1); return pre ? v1 : v0; };
  }

  alvoAtribuivel(e, ctx) {
    if (e.k === 'idx') {
      const a = this.expressao(e.arr, ctx);
      if (!ehArr(a.t)) throw new ErroCompilacao('um array é exigido, mas foi encontrado ' + nomeTipo(a.t), e.linha, e.col);
      const i = this.indice(e.i, ctx);
      return { t: elemDe(a.t), idx: { arr: a.f, i }, lv: {} };
    }
    const x = this.expressao(e, ctx);
    if (!x.lv) throw new ErroCompilacao('lado esquerdo da atribuição deve ser uma variável', e.linha, e.col);
    return x;
  }

  atribuicao(e, ctx) {
    const rt = () => this.rt;
    const alvo = this.alvoAtribuivel(e.alvo, ctx);
    if (e.alvo.k === 'idx') { const ex = this.expressao(e.alvo, ctx); alvo.t = ex.t; }
    const t = alvo.t;
    if (e.op === '=') {
      const v = this.expressaoComAlvo(e.v, t, ctx);
      if (alvo.idx) {
        const { arr, i } = alvo.idx;
        return { t, f: fr => { const a = arr(fr), k = i(fr); rt().checaIdx(a, k); const x = v(fr); rt().checaArmazena(a, x); a[k] = x; return x; } };
      }
      const lv = alvo.lv;
      if (lv.obj) return { t, f: fr => { const o = lv.obj(fr); const x = v(fr); lv.set(fr, x, o); return x; } };
      return { t, f: fr => { const x = v(fr); lv.set(fr, x); return x; } };
    }
    // atribuição composta: a op= b  ≡  a = (T)(a op b)
    const opb = e.op.slice(0, -1);
    const rhs = this.expressao(e.v, ctx);
    const fake = { k: 'bin', op: opb, a: { k: '__val', t }, b: { k: '__val', t: rhs.t }, linha: e.linha, col: e.col };
    let calc;
    if (opb === '+' && t === 'String') {
      const sb = this.paraTexto(rhs);
      calc = (atual, fr) => (atual === null ? 'null' : atual) + sb(fr);
    } else {
      // reaproveita binario() com valores intermediários
      let atualV, rhsV;
      const self = this;
      const salva = this.expressao_.bind(this);
      const bin = (() => {
        const orig = this.expressao;
        this.expressao = (x, c, ci) => (x.k === '__val' ? { t: x === fake.a ? t : rhs.t, f: x === fake.a ? () => atualV : () => rhsV } : orig.call(self, x, c, ci));
        try { return this.binario(fake, ctx); } finally { this.expressao = orig; }
      })();
      void salva;
      const tb = BOXES[t] || t;
      if (!(ehNum(tb) && ehNum(bin.t)) && !(tb === 'boolean' && bin.t === 'boolean')) throw new ErroCompilacao(`tipos incompatíveis em ${e.op}`, e.linha, e.col);
      const f = rhs.f, g = bin.f;
      const cast = tb === 'int' ? (bin.t === 'double' ? x => rt().d2i(x) : bin.t === 'long' ? x => Number(BigInt.asIntN(32, BigInt(x))) : x => x | 0)
        : tb === 'char' ? x => (bin.t === 'double' ? rt().d2i(x) : x) & 0xFFFF : tb === 'long' ? (bin.t === 'double' ? x => rt().d2l(x) : x => x)
          : tb === 'float' ? x => Math.fround(x) : tb === 'short' ? x => ((bin.t === 'double' ? rt().d2i(x) : x) << 16) >> 16 : tb === 'byte' ? x => ((bin.t === 'double' ? rt().d2i(x) : x) << 24) >> 24 : x => x;
      calc = (atual, fr) => { atualV = atual; rhsV = f(fr); return cast(g(fr)); };
    }
    return { t, f: this.modificador(alvo, calc, true) };
  }

  /* ---------- objetos e chamadas ---------- */
  novo(e, ctx) {
    const rt = () => this.rt;
    const args = e.args.map(a => this.expressao(a, ctx));
    if (ehExcecaoLib(e.cls)) {
      if (args.length > 1) throw new ErroCompilacao(`construtor de ${e.cls} com ${args.length} argumentos não é suportado`, e.linha, e.col);
      const tipo = e.cls;
      const fm = args[0] ? this.paraTexto(args[0]) : null;
      return { t: tipo, f: fr => ({ __exc: true, tipo, msg: fm ? fm(fr) : null }) };
    }
    if (e.cls === 'String') {
      if (args.length === 0) return { t: 'String', f: () => '' };
      const a = args[0];
      if (a.t === 'char[]') return { t: 'String', f: fr => String.fromCharCode(...a.f(fr)) };
      if (a.t === 'String') return { t: 'String', f: a.f };
    }
    if (e.cls === 'Object') return { t: 'Object', f: () => ({ __c: { nome: 'Object' }, f: {} }) };
    if (NAO_SUPORTADAS.has(e.cls)) throw new ErroCompilacao(`a classe ${e.cls} não está disponível neste interpretador (use arrays)`, e.linha, e.col);
    const c = this.classes.get(e.cls);
    if (!c) throw new ErroCompilacao('não é possível encontrar o símbolo: classe ' + e.cls, e.linha, e.col);
    let ctor = null;
    if (c.ctors.length) ctor = this.escolher(c.ctors, args, e, 'construtor ' + c.nome);
    else if (args.length) throw new ErroCompilacao(`o construtor ${c.nome} não pode ser aplicado aos tipos informados (a classe não declara construtor com parâmetros)`, e.linha, e.col);
    else {
      // sem construtor: o construtor padrão chama super() — que precisa existir sem parâmetros
      for (let k = c.superNome ? this.classes.get(c.superNome) : null; k; k = k.superNome ? this.classes.get(k.superNome) : null) {
        if (k.ctors.length) {
          const k0 = k.ctors.find(x => !x.params.length);
          if (!k0) throw new ErroCompilacao(`a classe ${c.nome} precisa de um construtor que chame super(...) de ${k.nome}`, c.linha, 1);
          ctor = k0; break;
        }
      }
    }
    const fs = args.map((a, i) => (ctor ? this.conv(a.f, a.t, ctor.params[i].tipo) : a.f));
    const prog = this;
    const L = e.linha;
    return {
      t: c.nome,
      f: fr => {
        const o = { __c: c, f: {} };
        rt().aloca(1);
        prog.iniciarCampos(o, c, rt());
        if (ctor) rt().chamar(ctor, o, fs.map(g => g(fr)), (ctor.classeCtor || c.nome) + '.<init>', L);
        return o;
      }
    };
  }

  iniciarCampos(o, c, rt) {
    const cadeia = [];
    for (let k = c; k; k = k.superNome ? this.classes.get(k.superNome) : null) cadeia.unshift(k);
    for (const k of cadeia) {
      for (const f of k.campos) if (!f.estatico) o.f[f.nome] = padrao(ehArr(f.tipo) ? 'x' : f.tipo);
      for (const f of k.campos) if (!f.estatico && f.initF) o.f[f.nome] = rt.comFrame(fr => f.initF(fr), o);
      for (const b of k.blocosEstaticos) if (!b.estatico) rt.chamar(b, o, [], k.nome + '.<init>', b.corpo.linha);
    }
  }

  escolher(cands, args, e, desc) {
    const porAridade = cands.filter(m => m.params.length === args.length);
    if (!porAridade.length) {
      const esp = cands.map(m => '(' + m.params.map(p => p.tipo).join(', ') + ')').join(' ou ');
      throw new ErroCompilacao(`o ${desc} não pode ser aplicado aos argumentos informados: esperado ${esp}, encontrado (${args.map(a => nomeTipo(a.t)).join(', ')})`, e.linha, e.col);
    }
    const ok = porAridade.filter(m => m.params.every((p, i) => this.atribuivel(args[i].t, p.tipo, args[i].cte !== undefined && INTEGRAL.has(args[i].t) ? undefined : undefined)));
    if (!ok.length) {
      const m = porAridade[0];
      const i = m.params.findIndex((p, k) => !this.atribuivel(args[k].t, p.tipo));
      throw new ErroCompilacao(`tipos incompatíveis no ${desc}: argumento ${i + 1} é ${nomeTipo(args[i].t)}, mas o parâmetro ${m.params[i].nome} é ${m.params[i].tipo}`, e.linha, e.col);
    }
    // mais específico: menor "distância" total
    const dist = m => m.params.reduce((s, p, i) => s + (p.tipo === args[i].t ? 0 : 1), 0);
    ok.sort((x, y) => dist(x) - dist(y));
    return ok[0];
  }

  chamada(e, ctx) {
    const rt = () => this.rt;
    const L = e.linha;
    // método do próprio contexto
    if (!e.alvo) {
      const ms = this.metodosDe(ctx.cls, e.n);
      if (!ms.length) {
        throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${e.n}(${e.args.map(a => { try { return nomeTipo(this.expressao(a, ctx).t); } catch (x) { return '?'; } }).join(', ')})`, e.linha, e.col);
      }
      const args = e.args.map(a => this.expressao(a, ctx));
      const m = this.escolher(ms, args, e, 'método ' + e.n);
      if (!m.estatico && ctx.estatico) throw new ErroCompilacao(`o método não estático ${e.n}(${m.params.map(p => p.tipo).join(',')}) não pode ser referenciado de um contexto estático`, e.linha, e.col);
      const fs = args.map((a, i) => this.conv(a.f, a.t, m.params[i].tipo));
      const nome = m.classe + '.' + m.nome;
      if (m.estatico) return { t: m.ret, f: fr => rt().chamar(m, null, fs.map(g => g(fr)), nome, L) };
      return { t: m.ret, f: fr => { const o = fr.self; return rt().chamarVirtual(o, m, fs.map(g => g(fr)), L); } };
    }
    if (e.alvo.k === 'super') {
      const sup = ctx.cls.superNome && this.classes.get(ctx.cls.superNome);
      if (ctx.estatico) throw new ErroCompilacao("não é possível usar 'super' em um contexto estático", e.linha, e.col);
      const args = e.args.map(a => this.expressao(a, ctx));
      const ms = sup ? this.metodosDe(sup, e.n) : [];
      if (!ms.length) {
        if (e.n === 'toString' && !args.length) return { t: 'String', f: fr => { const o = fr.self; const nb = o.__c.externa ? o.__c.externa + '$' + o.__c.nome : o.__c.nome; return nb + '@' + hashDe(o); } };
        if (e.n === 'getMessage' && !args.length) return { t: 'String', f: fr => (fr.self.f.__msg === undefined ? null : fr.self.f.__msg) };
        throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${e.n} na superclasse`, e.linha, e.col);
      }
      const m = this.escolher(ms, args, e, 'método ' + e.n);
      const fs = args.map((a, i) => this.conv(a.f, a.t, m.params[i].tipo));
      return { t: m.ret, f: fr => rt().chamar(m, fr.self, fs.map(g => g(fr)), m.classe + '.' + m.nome, L) };
    }
    const alvo = this.expressao_(e.alvo, ctx);
    const args = e.args.map(a => this.expressao(a, ctx));
    if (alvo.classe) return this.chamadaEstatica(alvo.classe, e, args, ctx);
    if (alvo.t === '#PrintStream') return this.chamadaPrint(e, args, alvo.err);
    if (alvo.t === 'String') return this.chamadaString(alvo, e, args);
    if (ehArr(alvo.t)) {
      if (e.n === 'clone' && !args.length) { const f = alvo.f; return { t: alvo.t, f: fr => { const a = f(fr); if (a === null) rt().lanca('NullPointerException', ''); const b = a.slice(); b.__t = a.__t; return b; } }; }
      if (e.n === 'length') throw new ErroCompilacao('não é possível encontrar o símbolo: método length() (em arrays, use o campo length, sem parênteses)', e.linha, e.col);
      throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${e.n} em array`, e.linha, e.col);
    }
    if (ehExcecaoLib(alvo.t) || (this.classes.has(alvo.t) && this.ehSubclasse(alvo.t, 'Throwable') && !this.metodosDe(this.classes.get(alvo.t), e.n).length)) {
      const f = alvo.f;
      if (e.n === 'getMessage') return { t: 'String', f: fr => { const o = f(fr); if (o.__c) return o.f.__msg === undefined ? null : o.f.__msg; return o.msg === undefined ? null : o.msg; } };
      if (e.n === 'toString') return { t: 'String', f: fr => rt().textoObjeto(f(fr)) };
      if (e.n === 'printStackTrace') return { t: 'void', f: fr => { rt().escreverErro(rt().textoObjeto(f(fr)) + '\n'); } };
      throw new ErroCompilacao(`método ${e.n} não suportado em exceções`, e.linha, e.col);
    }
    if (BOXES[alvo.t]) {
      const f = alvo.f;
      if (e.n === 'equals') { const g = args[0].f; return { t: 'boolean', f: fr => f(fr) === g(fr) }; }
      if (e.n === 'intValue' || e.n === 'doubleValue' || e.n === 'longValue') return { t: e.n.replace('Value', ''), f };
      if (e.n === 'compareTo') { const g = args[0].f; return { t: 'int', f: fr => Math.sign(f(fr) - g(fr)) }; }
      if (e.n === 'toString') return { t: 'String', f: this.paraTexto(alvo) };
    }
    if (this.classes.has(alvo.t) || alvo.t === 'Object') {
      const c = this.classes.get(alvo.t);
      const ms = c ? this.metodosDe(c, e.n) : [];
      const f = alvo.f;
      if (!ms.length) {
        if (e.n === 'toString' && !args.length) return { t: 'String', f: fr => rt().textoObjeto(f(fr), alvo.t) };
        if (e.n === 'equals' && args.length === 1) { const g = args[0].f; return { t: 'boolean', f: fr => { const o = f(fr); if (o === null) rt().lanca('NullPointerException', ''); return o === g(fr); } }; }
        if (e.n === 'hashCode' && !args.length) return { t: 'int', f: fr => parseInt(hashDe(f(fr)), 16) | 0 };
        throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${e.n} na classe ${alvo.t}`, e.linha, e.col);
      }
      const m = this.escolher(ms, args, e, 'método ' + e.n);
      const fs = args.map((a, i) => this.conv(a.f, a.t, m.params[i].tipo));
      const nome = m.classe + '.' + m.nome;
      if (m.estatico) return { t: m.ret, f: fr => { f(fr); return rt().chamar(m, null, fs.map(g => g(fr)), nome, L); } };
      return {
        t: m.ret,
        f: fr => {
          const o = f(fr);
          if (o === null || o === undefined) rt().lanca('NullPointerException', `Cannot invoke "${alvo.t}.${e.n}()" because value is null`);
          return rt().chamarVirtual(o, m, fs.map(g => g(fr)), L);
        }
      };
    }
    throw new ErroCompilacao(`não é possível chamar ${e.n}() em um valor do tipo ${nomeTipo(alvo.t)}`, e.linha, e.col);
  }

  chamadaPrint(e, args, err) {
    const rt = () => this.rt;
    const escrever = s => (err ? rt().escreverErro(s) : rt().escrever(s));
    if (e.n === 'println' || e.n === 'print') {
      if (args.length > 1) throw new ErroCompilacao(`${e.n} recebe no máximo 1 argumento (use + para juntar textos)`, e.linha, e.col);
      const nl = e.n === 'println' ? '\n' : '';
      if (!args.length) { if (!nl) throw new ErroCompilacao('print() precisa de um argumento', e.linha, e.col); return { t: 'void', f: () => escrever('\n') }; }
      const a = args[0];
      if (a.t === 'char[]') { const f = a.f; return { t: 'void', f: fr => escrever(String.fromCharCode(...f(fr)) + nl) }; }
      const s = this.paraTexto(a);
      return { t: 'void', f: fr => escrever(s(fr) + nl) };
    }
    if (e.n === 'printf' || e.n === 'format') {
      if (!args.length || args[0].t !== 'String') throw new ErroCompilacao('printf precisa de um texto de formato', e.linha, e.col);
      const fmt = args[0].f, resto = args.slice(1);
      return { t: 'void', f: fr => escrever(rt().formatar(fmt(fr), resto.map(a => ({ v: a.f(fr), t: a.t })))) };
    }
    if (e.n === 'flush') return { t: 'void', f: () => {} };
    throw new ErroCompilacao(`não é possível encontrar o símbolo: método System.out.${e.n}`, e.linha, e.col);
  }

  chamadaString(alvo, e, args) {
    const rt = () => this.rt;
    const f = alvo.f;
    const s = fr => { const v = f(fr); if (v === null) rt().lanca('NullPointerException', `Cannot invoke "String.${e.n}()" because value is null`); return v; };
    const A = args.map(a => a.f);
    const T = args.map(a => a.t);
    const exige = (n, tipos) => {
      if (args.length !== n || (tipos && tipos.some((t, i) => !this.atribuivel(T[i], t)))) throw new ErroCompilacao(`o método ${e.n} de String não pode ser aplicado a (${T.map(nomeTipo).join(', ')})`, e.linha, e.col);
    };
    switch (e.n) {
      case 'length': exige(0); return { t: 'int', f: fr => s(fr).length };
      case 'charAt': exige(1, ['int']); return { t: 'char', f: fr => { const x = s(fr), i = A[0](fr); if (i < 0 || i >= x.length) rt().lanca('StringIndexOutOfBoundsException', `Index ${i} out of bounds for length ${x.length}`); return x.charCodeAt(i); } };
      case 'isEmpty': exige(0); return { t: 'boolean', f: fr => s(fr).length === 0 };
      case 'equals': exige(1); return { t: 'boolean', f: fr => s(fr) === A[0](fr) };
      case 'equalsIgnoreCase': exige(1); return { t: 'boolean', f: fr => { const b = A[0](fr); return b !== null && s(fr).toLowerCase() === b.toLowerCase(); } };
      case 'compareTo': exige(1, ['String']); return { t: 'int', f: fr => rt().compararStr(s(fr), A[0](fr)) };
      case 'compareToIgnoreCase': exige(1, ['String']); return { t: 'int', f: fr => rt().compararStr(s(fr).toLowerCase(), A[0](fr).toLowerCase()) };
      case 'toUpperCase': exige(0); return { t: 'String', f: fr => s(fr).toUpperCase() };
      case 'toLowerCase': exige(0); return { t: 'String', f: fr => s(fr).toLowerCase() };
      case 'trim': case 'strip': exige(0); return { t: 'String', f: fr => s(fr).trim() };
      case 'substring':
        if (args.length === 1) return { t: 'String', f: fr => { const x = s(fr), i = A[0](fr); if (i < 0 || i > x.length) rt().lanca('StringIndexOutOfBoundsException', `begin ${i}, end ${x.length}, length ${x.length}`); return x.substring(i); } };
        exige(2, ['int', 'int']);
        return { t: 'String', f: fr => { const x = s(fr), i = A[0](fr), j = A[1](fr); if (i < 0 || j > x.length || i > j) rt().lanca('StringIndexOutOfBoundsException', `begin ${i}, end ${j}, length ${x.length}`); return x.substring(i, j); } };
      case 'indexOf': case 'lastIndexOf': {
        const met = e.n;
        const arg = T[0] === 'char' || T[0] === 'int' ? fr => String.fromCharCode(A[0](fr)) : A[0];
        if (args.length === 2) return { t: 'int', f: fr => s(fr)[met](arg(fr), A[1](fr)) };
        exige(1); return { t: 'int', f: fr => s(fr)[met](arg(fr)) };
      }
      case 'contains': exige(1); return { t: 'boolean', f: fr => s(fr).includes(A[0](fr)) };
      case 'startsWith': exige(1); return { t: 'boolean', f: fr => s(fr).startsWith(A[0](fr)) };
      case 'endsWith': exige(1); return { t: 'boolean', f: fr => s(fr).endsWith(A[0](fr)) };
      case 'concat': exige(1); return { t: 'String', f: fr => s(fr) + A[0](fr) };
      case 'repeat': exige(1, ['int']); return { t: 'String', f: fr => s(fr).repeat(A[0](fr)) };
      case 'replace': {
        exige(2);
        const conv = (i) => (T[i] === 'char' ? fr => String.fromCharCode(A[i](fr)) : A[i]);
        const a = conv(0), b = conv(1);
        return { t: 'String', f: fr => s(fr).split(a(fr)).join(b(fr)) };
      }
      case 'split': exige(1); return { t: 'String[]', f: fr => { const r = s(fr).split(new RegExp(A[0](fr))); while (r.length > 1 && r[r.length - 1] === '') r.pop(); r.__t = 'String'; return r; } };
      case 'toCharArray': exige(0); return { t: 'char[]', f: fr => { const x = s(fr); const r = Array.from(x, ch => ch.charCodeAt(0)); r.__t = 'char'; return r; } };
      case 'hashCode': exige(0); return { t: 'int', f: fr => { let h = 0; for (const ch of s(fr)) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0; return h; } };
      case 'toString': exige(0); return { t: 'String', f: s };
      default: throw new ErroCompilacao(`método String.${e.n}() não suportado neste interpretador`, e.linha, e.col);
    }
  }

  chamadaEstatica(cn, e, args, ctx) {
    const rt = () => this.rt;
    const L = e.linha;
    if (this.classes.has(cn)) {
      const c = this.classes.get(cn);
      const ms = this.metodosDe(c, e.n);
      if (!ms.length) throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${e.n} na classe ${cn}`, e.linha, e.col);
      const m = this.escolher(ms, args, e, 'método ' + e.n);
      if (!m.estatico) throw new ErroCompilacao(`o método não estático ${e.n} não pode ser referenciado de um contexto estático`, e.linha, e.col);
      const fs = args.map((a, i) => this.conv(a.f, a.t, m.params[i].tipo));
      const nome = m.classe + '.' + m.nome;
      return { t: m.ret, f: fr => rt().chamar(m, null, fs.map(g => g(fr)), nome, L) };
    }
    const A = args.map(a => a.f), T = args.map(a => BOXES[a.t] || a.t);
    const num = i => ehNum(T[i]);
    const falha = () => { throw new ErroCompilacao(`não é possível encontrar o símbolo: método ${cn}.${e.n}(${args.map(a => nomeTipo(a.t)).join(', ')})`, e.linha, e.col); };
    const k = cn + '.' + e.n;
    switch (k) {
      case 'Math.abs': if (args.length !== 1 || !num(0)) falha(); { const t = promove(T[0], 'int'); return { t, f: t === 'int' ? fr => Math.abs(A[0](fr)) | 0 : fr => Math.abs(A[0](fr)) }; }
      case 'Math.max': case 'Math.min': {
        if (args.length !== 2 || !num(0) || !num(1)) falha();
        const t = promove(T[0], T[1]); const g = Math[e.n];
        return { t, f: fr => g(A[0](fr), A[1](fr)) };
      }
      case 'Math.pow': case 'Math.atan2': case 'Math.hypot': if (args.length !== 2) falha(); { const g = Math[e.n]; return { t: 'double', f: fr => g(A[0](fr), A[1](fr)) }; }
      case 'Math.sqrt': case 'Math.cbrt': case 'Math.floor': case 'Math.ceil': case 'Math.log': case 'Math.log10': case 'Math.exp': case 'Math.sin': case 'Math.cos': case 'Math.tan': case 'Math.signum': case 'Math.rint': {
        if (args.length !== 1 || !num(0)) falha();
        const g = e.n === 'signum' ? Math.sign : e.n === 'rint' ? x => { const r = Math.round(x); return (Math.abs(x % 1) === 0.5 && r % 2 !== 0) ? r - 1 : r; } : Math[e.n];
        return { t: 'double', f: fr => g(A[0](fr)) };
      }
      case 'Math.round': if (args.length !== 1 || !num(0)) falha(); return { t: T[0] === 'float' ? 'int' : 'long', f: fr => Math.floor(A[0](fr) + 0.5) };
      case 'Math.random': return { t: 'double', f: () => Math.random() };
      case 'Math.floorDiv': return { t: 'int', f: fr => Math.floor(A[0](fr) / A[1](fr)) };
      case 'Math.floorMod': return { t: 'int', f: fr => { const a = A[0](fr), b = A[1](fr); return ((a % b) + b) % b; } };
      case 'Integer.parseInt': case 'Integer.valueOf': case 'Long.parseLong': case 'Long.valueOf': {
        if (T[0] === 'int' && e.n === 'valueOf') return { t: 'int', f: A[0] };
        return { t: e.n === 'parseLong' || cn === 'Long' ? 'long' : 'int', f: fr => { const s = A[0](fr); if (s === null || !/^[+-]?\d+$/.test(s.trim() === s ? s : '#')) rt().lanca('NumberFormatException', `For input string: "${s}"`); return Number(s); } };
      }
      case 'Double.parseDouble': case 'Double.valueOf': return { t: 'double', f: fr => { const s = A[0](fr); const x = Number(s); if (s === null || String(s).trim() === '' || Number.isNaN(x)) rt().lanca('NumberFormatException', `For input string: "${s}"`); return x; } };
      case 'Integer.toString': case 'String.valueOf': case 'Double.toString': case 'Long.toString': case 'Character.toString': case 'Boolean.toString': {
        if (args.length !== 1) falha();
        if (args[0].t === 'char[]') { const f = A[0]; return { t: 'String', f: fr => String.fromCharCode(...f(fr)) }; }
        return { t: 'String', f: this.paraTexto(args[0]) };
      }
      case 'Integer.compare': case 'Double.compare': case 'Long.compare': return { t: 'int', f: fr => { const a = A[0](fr), b = A[1](fr); return a < b ? -1 : a > b ? 1 : 0; } };
      case 'Integer.max': case 'Integer.min': return { t: 'int', f: fr => Math[e.n](A[0](fr), A[1](fr)) };
      case 'Integer.sum': return { t: 'int', f: fr => (A[0](fr) + A[1](fr)) | 0 };
      case 'Character.isDigit': return { t: 'boolean', f: fr => /[0-9]/.test(String.fromCharCode(A[0](fr))) };
      case 'Character.isLetter': return { t: 'boolean', f: fr => /\p{L}/u.test(String.fromCharCode(A[0](fr))) };
      case 'Character.isLetterOrDigit': return { t: 'boolean', f: fr => /[\p{L}0-9]/u.test(String.fromCharCode(A[0](fr))) };
      case 'Character.isUpperCase': return { t: 'boolean', f: fr => { const c = String.fromCharCode(A[0](fr)); return c !== c.toLowerCase(); } };
      case 'Character.isLowerCase': return { t: 'boolean', f: fr => { const c = String.fromCharCode(A[0](fr)); return c !== c.toUpperCase(); } };
      case 'Character.isWhitespace': return { t: 'boolean', f: fr => /\s/.test(String.fromCharCode(A[0](fr))) };
      case 'Character.toUpperCase': return { t: 'char', f: fr => String.fromCharCode(A[0](fr)).toUpperCase().charCodeAt(0) };
      case 'Character.toLowerCase': return { t: 'char', f: fr => String.fromCharCode(A[0](fr)).toLowerCase().charCodeAt(0) };
      case 'Character.getNumericValue': return { t: 'int', f: fr => { const c = String.fromCharCode(A[0](fr)); const v = parseInt(c, 36); return Number.isNaN(v) ? -1 : v; } };
      case 'String.format': return { t: 'String', f: fr => rt().formatar(A[0](fr), args.slice(1).map(a => ({ v: a.f(fr), t: a.t }))) };
      case 'String.join': return { t: 'String', f: fr => { const sep = A[0](fr); if (ehArr(args[1].t)) return A[1](fr).join(sep); return args.slice(1).map(a => a.f(fr)).join(sep); } };
      case 'System.currentTimeMillis': return { t: 'long', f: () => Date.now() };
      case 'System.nanoTime': return { t: 'long', f: () => Math.round(performance.now() * 1e6) };
      case 'System.exit': return { t: 'void', f: fr => { throw new SaidaSistema(A[0](fr)); } };
      case 'System.arraycopy': return {
        t: 'void', f: fr => {
          const src = A[0](fr), sp = A[1](fr), dst = A[2](fr), dp = A[3](fr), n = A[4](fr);
          if (src === null || dst === null) rt().lanca('NullPointerException', '');
          if (sp < 0 || dp < 0 || n < 0 || sp + n > src.length || dp + n > dst.length) rt().lanca('ArrayIndexOutOfBoundsException', `arraycopy: last source index ${sp + n} out of bounds for length ${src.length}`);
          const tmp = src.slice(sp, sp + n); for (let i = 0; i < n; i++) dst[dp + i] = tmp[i];
        }
      };
      case 'Objects.equals': return { t: 'boolean', f: fr => A[0](fr) === A[1](fr) };
      default: break;
    }
    if (cn === 'Arrays') return this.chamadaArrays(e, args);
    falha();
  }

  chamadaArrays(e, args) {
    const rt = () => this.rt;
    const A = args.map(a => a.f), T = args.map(a => a.t);
    const arr = i => fr => { const a = A[i](fr); if (a === null) rt().lanca('NullPointerException', ''); return a; };
    const falha = () => { throw new ErroCompilacao(`não é possível encontrar o símbolo: método Arrays.${e.n}(${T.map(nomeTipo).join(', ')})`, e.linha, e.col); };
    if (!args.length || !ehArr(T[0])) falha();
    const te = elemDe(T[0]);
    const prog = this;
    switch (e.n) {
      case 'toString': {
        if (args.length !== 1) falha();
        const conv = te === 'char' ? v => String.fromCharCode(v) : te === 'double' ? v => doubleJava(v) : te === 'float' ? v => floatJava(v) : te === 'String' ? v => (v === null ? 'null' : v) : PRIM.has(te) ? v => String(v) : v => rt().textoObjeto(v, te);
        return { t: 'String', f: fr => { const a = A[0](fr); if (a === null) return 'null'; return '[' + a.map(conv).join(', ') + ']'; } };
      }
      case 'deepToString': return { t: 'String', f: fr => rt().textoProfundo(A[0](fr), T[0]) };
      case 'sort': {
        const cmp = ehNum(te) ? (x, y) => (x < y ? -1 : x > y ? 1 : 0) : te === 'String' ? (x, y) => rt().compararStr(x, y) : null;
        if (!cmp) throw new ErroCompilacao('Arrays.sort só é suportado para arrays de números ou de String', e.linha, e.col);
        if (args.length === 3) return { t: 'void', f: fr => { const a = arr(0)(fr), i = A[1](fr), j = A[2](fr); const p = a.slice(i, j).sort(cmp); for (let k = i; k < j; k++) a[k] = p[k - i]; } };
        if (args.length !== 1) falha();
        return { t: 'void', f: fr => { const a = arr(0)(fr); rt().passos += a.length * Math.log2(a.length + 1); a.sort(cmp); } };
      }
      case 'fill': {
        if (args.length === 2) { const g = this.conv(A[1], T[1], te); return { t: 'void', f: fr => { arr(0)(fr).fill(g(fr)); } }; }
        if (args.length === 4) { const g = this.conv(A[3], T[3], te); return { t: 'void', f: fr => { arr(0)(fr).fill(g(fr), A[1](fr), A[2](fr)); } }; }
        falha();
        break;
      }
      case 'copyOf': {
        if (args.length !== 2) falha();
        return { t: T[0], f: fr => { const a = arr(0)(fr), n = A[1](fr); if (n < 0) rt().lanca('NegativeArraySizeException', String(n)); const b = new Array(n); for (let i = 0; i < n; i++) b[i] = i < a.length ? a[i] : (PRIM.has(te) ? padrao(te) : null); b.__t = te; return b; } };
      }
      case 'copyOfRange': {
        if (args.length !== 3) falha();
        return { t: T[0], f: fr => { const a = arr(0)(fr), i = A[1](fr), j = A[2](fr); if (i < 0 || i > a.length) rt().lanca('ArrayIndexOutOfBoundsException', `Index ${i} out of bounds for length ${a.length}`); const b = []; for (let k = i; k < j; k++) b.push(k < a.length ? a[k] : padrao(te)); b.__t = te; return b; } };
      }
      case 'equals': return { t: 'boolean', f: fr => { const a = A[0](fr), b = A[1](fr); if (a === null || b === null) return a === b; return a.length === b.length && a.every((x, i) => x === b[i]); } };
      case 'stream': throw new ErroCompilacao('streams não são suportados neste interpretador', e.linha, e.col);
      default: falha();
    }
    void prog;
  }

  /* ============================================================
   *  Execução
   * ============================================================ */
  criarRuntime(op) { this.rt = new Runtime(this, op); return this.rt; }

  inicializarEstaticos(rt) {
    for (const c of this.classes.values()) {
      for (const f of c.campos) if (f.estatico) c.estaticos[f.nome] = padrao(ehArr(f.tipo) ? 'x' : f.tipo);
    }
    for (const c of this.classes.values()) {
      for (const f of c.campos) if (f.estatico && f.initF) c.estaticos[f.nome] = rt.comFrame(fr => f.initF(fr), null);
      for (const b of c.blocosEstaticos) if (b.estatico) rt.chamar(b, null, [], c.nome + '.<clinit>', b.corpo.linha);
    }
  }

  classePrincipal() {
    const comMain = [...this.classes.values()].filter(c => (c.metodosPorNome.get('main') || []).some(m => m.estatico && m.params.length === 1 && m.params[0].tipo === 'String[]'));
    return comMain[0] || null;
  }

  /** Executa main(String[] args). op: {saida(texto), erro(texto), limitePassos} */
  executarMain(op = {}) {
    const c = this.classePrincipal();
    if (!c) return { ok: false, erroExecucao: 'Nenhum método public static void main(String[] args) foi encontrado.' };
    const main = c.metodosPorNome.get('main').find(m => m.estatico && m.params.length === 1);
    return this.executar(op, rt => { const args = []; args.__t = 'String'; rt.chamar(main, null, [args], c.nome + '.main', main.linha); });
  }

  /** Chama um método estático pelo nome com argumentos JS (arrays JS viram arrays Java, que são copiados de volta). */
  chamarMetodo(nome, argsJS, op = {}) {
    let m = null;
    for (const c of this.classes.values()) {
      const ms = (c.metodosPorNome.get(nome) || []).filter(x => x.estatico && x.params.length === argsJS.length);
      if (ms.length) { m = ms[0]; break; }
    }
    if (!m) {
      const algum = [...this.classes.values()].some(c => c.metodosPorNome.has(nome));
      return { ok: false, naoEncontrado: true, erroExecucao: algum ? `O método ${nome} existe, mas não é static ou tem outro número de parâmetros (esperado: ${argsJS.length}).` : `O método ${nome}(...) não foi encontrado. Não altere o nome nem os parâmetros do método pedido.` };
    }
    const args = argsJS.map((a, i) => paraJava(a, m.params[i].tipo));
    let valor;
    const r = this.executar(op, rt => { valor = rt.chamar(m, null, args, m.classe + '.' + m.nome, m.linha); });
    r.valor = m.ret === 'char' ? String.fromCharCode(valor) : paraJS(valor);
    r.args = args.map(paraJS);
    r.tipoRetorno = m.ret;
    return r;
  }

  executar(op, corpo) {
    const rt = this.criarRuntime(op);
    try {
      this.inicializarEstaticos(rt);
      corpo(rt);
      return { ok: true, saida: rt.saida, passos: rt.passos };
    } catch (e) {
      if (e instanceof ExcecaoJava) {
        const o = e.obj;
        const txt = 'Exception in thread "main" ' + rt.textoObjeto(o) + '\n' + (o.pilha || []).map(p => `\tat ${p}`).join('\n');
        rt.escreverErro(txt + '\n');
        return { ok: false, excecao: { tipo: o.tipo, msg: o.msg, texto: txt, linha: o.linha }, saida: rt.saida, passos: rt.passos };
      }
      if (e instanceof TempoEsgotado) {
        const txt = `Execução interrompida: limite de ${rt.limite.toLocaleString('pt-BR')} passos atingido (provável laço infinito, na linha ${rt.linhaAtual}).`;
        rt.escreverErro(txt + '\n');
        return { ok: false, tempoEsgotado: true, erroExecucao: txt, saida: rt.saida, passos: rt.passos };
      }
      if (e instanceof SaidaSistema) return { ok: true, saida: rt.saida, passos: rt.passos, exit: e.codigo };
      if (e instanceof ErroCompilacao) {
        const txt = `Prova.java:${e.linha}: erro: ${e.message}`;
        rt.escreverErro(txt + '\n');
        return { ok: false, erroExecucao: txt, saida: rt.saida, passos: rt.passos };
      }
      if (e instanceof RangeError && /call stack/i.test(e.message)) {
        const txt = 'Exception in thread "main" java.lang.StackOverflowError\n\t(recursão profunda demais — verifique o caso base da recursão; última linha executada: ' + rt.linhaAtual + ')';
        rt.escreverErro(txt + '\n');
        return { ok: false, excecao: { tipo: 'StackOverflowError', texto: txt }, saida: rt.saida, passos: rt.passos };
      }
      throw e;
    }
  }
}

function paraJava(v, tipo) {
  if (ehArr(tipo) && Array.isArray(v)) {
    const te = elemDe(tipo);
    const a = v.map(x => paraJava(x, te));
    a.__t = te;
    return a;
  }
  if (tipo === 'char' && typeof v === 'string') return v.charCodeAt(0);
  return v;
}
function paraJS(v) {
  if (Array.isArray(v)) return v.map(paraJS);
  if (v && typeof v === 'object' && v.__c) return '<objeto ' + v.__c.nome + '>';
  return v;
}

/* ============================================================
 *  Runtime
 * ============================================================ */
class Runtime {
  constructor(prog, op) {
    this.prog = prog;
    this.saida = '';
    this.onSaida = op.saida || null;
    this.onErro = op.erro || null;
    this.limite = op.limitePassos || 20000000;
    this.limiteSaida = op.limiteSaida || 200000;
    this.passos = 0;
    this.pilha = [];
    this.linhaAtual = 0;
    this.memoria = 0;
  }
  passo() { if (++this.passos > this.limite) throw new TempoEsgotado(); }
  linha(L) { this.linhaAtual = L; if (this.pilha.length) this.pilha[this.pilha.length - 1].linha = L; }
  aloca(n) { this.memoria += n; if (this.memoria > 50000000) this.lanca('OutOfMemoryError', 'Java heap space'); }
  escrever(s) {
    if (this.saida.length > this.limiteSaida) return;
    this.saida += s;
    if (this.saida.length > this.limiteSaida) { s += '\n[... saída muito longa: o restante foi omitido ...]\n'; this.saida += '\n[... saída truncada ...]\n'; }
    if (this.onSaida) this.onSaida(s);
  }
  escreverErro(s) { this.saida += s; if (this.onErro) this.onErro(s); else if (this.onSaida) this.onSaida(s); }

  comFrame(fn, self) { return fn({ s: [], self, rv: undefined, lb: null }); }

  chamar(m, self, args, nome, linhaChamada) {
    this.passo();
    if (this.pilha.length > 2500) this.lanca('StackOverflowError', null);
    this.pilha.push({ nome, linha: m.linha });
    const salvaLinha = this.linhaAtual;
    let r;
    try { r = m.exec(self, args, this); } finally { this.pilha.pop(); }
    this.linhaAtual = salvaLinha; void linhaChamada;
    return r;
  }
  chamarVirtual(o, m, args, L) {
    // despacho dinâmico: procura o método sobrescrito na classe real do objeto
    let alvo = m;
    if (o && o.__c && o.__c.nome !== m.classe) {
      const ms = this.prog.metodosDe(o.__c, m.nome).filter(x => x.params.length === m.params.length && x.params.every((p, i) => p.tipo === m.params[i].tipo));
      if (ms.length) alvo = ms[0];
    }
    return this.chamar(alvo, o, args, alvo.classe + '.' + alvo.nome, L);
  }

  pilhaTexto() { return this.pilha.slice().reverse().map(p => `${p.nome}(Prova.java:${p.linha})`); }
  lanca(tipo, msg) { this.lancaObj({ __exc: true, tipo, msg }); }
  lancaObj(o) {
    if (o.__c) { o.tipo = o.__c.nome; o.msg = o.f.__msg === undefined ? null : o.f.__msg; }
    if (!o.pilha) { o.pilha = this.pilhaTexto(); o.linha = this.linhaAtual; }
    throw new ExcecaoJava(o);
  }
  naoInicializada(nome) { throw new ErroCompilacao(`a variável ${nome} pode não ter sido inicializada`, this.linhaAtual, 1); }
  checaIdx(a, k) {
    if (a === null || a === undefined) this.lanca('NullPointerException', 'Cannot load from array because the array is null');
    if (k < 0 || k >= a.length) this.lanca('ArrayIndexOutOfBoundsException', `Index ${k} out of bounds for length ${a.length}`);
  }
  checaArmazena() { /* tipos já verificados na compilação */ }
  d2i(x) { if (Number.isNaN(x)) return 0; if (x >= 2147483647) return 2147483647; if (x <= -2147483648) return -2147483648; return Math.trunc(x) | 0; }
  d2l(x) { if (Number.isNaN(x)) return 0; return Math.trunc(x); }
  compararStr(a, b) {
    if (b === null) this.lanca('NullPointerException', '');
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a.charCodeAt(i) !== b.charCodeAt(i)) return a.charCodeAt(i) - b.charCodeAt(i);
    return a.length - b.length;
  }

  textoObjeto(v, tipo) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return tipo === 'char' ? String.fromCharCode(v) : tipo === 'double' ? doubleJava(v) : tipo === 'float' ? floatJava(v) : String(v);
    if (typeof v === 'boolean') return String(v);
    if (v.__exc) {
      if (v.__c) { /* exceção do usuário */ }
      const nome = PAI_EXC[v.tipo] !== undefined || v.tipo === 'Throwable' ? PACOTE_EXC(v.tipo) : v.tipo;
      return v.msg === null || v.msg === undefined ? nome : nome + ': ' + v.msg;
    }
    if (Array.isArray(v)) {
      const cod = { int: 'I', long: 'J', double: 'D', float: 'F', char: 'C', boolean: 'Z', byte: 'B', short: 'S' }[v.__t];
      return (cod ? '[' + cod : '[L' + (v.__t === 'String' ? 'java.lang.String' : v.__t) + ';') + '@' + hashDe(v);
    }
    if (v.__c) {
      const ms = this.prog.metodosDe(v.__c, 'toString').filter(m => m.params.length === 0 && !m.estatico);
      if (ms.length) { const r = this.chamar(ms[0], v, [], v.__c.nome + '.toString', ms[0].linha); return r === null ? 'null' : r; }
      const nb = v.__c.externa ? v.__c.externa + '$' + v.__c.nome : v.__c.nome;
      if (this.prog.ehSubclasse(v.__c.nome, 'Throwable')) { const msg = v.f.__msg; return nb + (msg !== null && msg !== undefined ? ': ' + msg : ''); }
      return nb + '@' + hashDe(v);
    }
    return String(v);
  }

  textoProfundo(a, tipo) {
    if (a === null) return 'null';
    const te = elemDe(tipo);
    return '[' + a.map(x => (ehArr(te) ? this.textoProfundo(x, te) : this.textoObjeto(x, te))).join(', ') + ']';
  }

  formatar(fmt, args) {
    let k = 0;
    if (fmt === null) this.lanca('NullPointerException', '');
    return fmt.replace(/%([-#+ 0,(]*)(\d+)?(?:\.(\d+))?([a-zA-Z%])/g, (m, flags, larg, prec, conv) => {
      if (conv === 'n') return '\n';
      if (conv === '%') return '%';
      if (k >= args.length) this.lanca('MissingFormatArgumentException', "Format specifier '" + m + "'");
      const { v, t } = args[k++];
      let s;
      switch (conv.toLowerCase()) {
        case 'd':
          if (!INTEGRAL.has(BOXES[t] || t) || t === 'char') this.lanca('IllegalFormatConversionException', `d != ${t === 'double' ? 'java.lang.Double' : t}`);
          s = String(Math.abs(v)); if (flags.includes(',')) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          s = (v < 0 ? '-' : flags.includes('+') ? '+' : '') + s; break;
        case 'f':
          if (!(t === 'double' || t === 'float' || t === 'Double')) this.lanca('IllegalFormatConversionException', `f != java.lang.${t === 'int' ? 'Integer' : t}`);
          s = Math.abs(v).toFixed(prec === undefined ? 6 : Number(prec)); s = (v < 0 || (v === 0 && 1 / v < 0) ? '-' : flags.includes('+') ? '+' : '') + s; break;
        case 'e': s = v.toExponential(prec === undefined ? 6 : Number(prec)).replace(/e([+-])(\d)$/, 'e$10$2'); break;
        case 's': s = this.textoObjeto(v, t); if (prec !== undefined) s = s.slice(0, Number(prec)); break;
        case 'c': s = typeof v === 'number' ? String.fromCharCode(v) : String(v); break;
        case 'b': s = String(v !== null && v !== false); break;
        case 'x': s = (v >>> 0).toString(16); break;
        case 'o': s = (v >>> 0).toString(8); break;
        default: this.lanca('UnknownFormatConversionException', "Conversion = '" + conv + "'");
      }
      if (conv === conv.toUpperCase() && conv !== 'n') s = s.toUpperCase();
      if (larg) { const L = Number(larg); if (s.length < L) s = flags.includes('-') ? s.padEnd(L) : (flags.includes('0') && /[df]/.test(conv) ? (s[0] === '-' ? '-' + s.slice(1).padStart(L - 1, '0') : s.padStart(L, '0')) : s.padStart(L)); }
      return s;
    });
  }
}
