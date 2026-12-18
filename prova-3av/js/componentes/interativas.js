// interativas.js — componentes das questões interativas de Estruturas de Dados:
//   TrilhaBinaria: o aluno clica, em ordem, nas posições "meio" visitadas pela busca binária.
//   Passadas:      o aluno monta o estado do vetor após cada passada, trocando elementos com cliques.
import { h, esc } from '../util.js';

/* ============================================================
 *  Rastreio da busca binária
 * ============================================================ */

export class TrilhaBinaria {
  /** op: {vetor, alvo, valor:{seq}, aoMudar} */
  constructor(el, op) {
    this.el = el; this.op = op;
    this.seq = (op.valor && Array.isArray(op.valor.seq)) ? op.valor.seq.slice() : [];
    this.montar();
  }

  montar() {
    const v = this.op.vetor;
    this.celulas = v.map((x, i) => {
      const b = h('button', { type: 'button', class: 'vet-cel clicavel', title: `v[${i}] = ${x}`, onclick: () => this.clicar(i) },
        h('span', { class: 'vet-val' }, String(x)), h('span', { class: 'vet-idx' }, String(i)), h('span', { class: 'vet-ordem' }));
      return b;
    });
    this.lista = h('ol', { class: 'trilha-lista' });
    this.el.append(
      h('div', { class: 'vet-linha' }, h('span', { class: 'vet-nome' }, 'v ='), ...this.celulas),
      h('div', { class: 'trilha-barra' },
        h('span', { class: 'pequeno' }, h('b', {}, 'Alvo: '), h('code', {}, String(this.op.alvo)), ' · clique nas posições ', h('code', {}, 'meio'), ' na ordem em que são comparadas.'),
        h('span', { class: 'espaco' }),
        h('button', { type: 'button', class: 'btn sec peq', onclick: () => { this.seq.pop(); this.desenhar(true); } }, '⟲ Desfazer último'),
        h('button', { type: 'button', class: 'btn sec peq', onclick: () => { this.seq = []; this.desenhar(true); } }, '✕ Limpar')),
      this.lista);
    this.desenhar(false);
  }

  clicar(i) {
    if (this.seq.length >= this.op.vetor.length) return;
    this.seq.push(i);
    this.desenhar(true);
  }

  desenhar(mudou) {
    const v = this.op.vetor;
    this.celulas.forEach((c, i) => {
      const ordens = this.seq.map((x, k) => (x === i ? k + 1 : 0)).filter(Boolean);
      c.classList.toggle('marcada', ordens.length > 0);
      c.querySelector('.vet-ordem').textContent = ordens.length ? ordens.map(o => o + 'º').join(',') : '';
    });
    this.lista.innerHTML = '';
    if (!this.seq.length) this.lista.append(h('li', { class: 'mudo pequeno vazio' }, 'Nenhuma posição clicada ainda.'));
    this.seq.forEach((i, k) => this.lista.append(h('li', {}, h('b', {}, (k + 1) + 'ª comparação: '), 'meio = ', h('code', {}, String(i)), ' → v[meio] = ', h('code', {}, String(v[i])))));
    if (mudou) this.op.aoMudar({ seq: this.seq.slice() });
  }
}

export function htmlTrilhaBinaria(cfg, v, gabarito) {
  const seq = (v && v.seq) || [];
  let s = '<div class="vet-linha">' + cfg.vetor.map((x, i) => {
    const ordens = seq.map((y, k) => (y === i ? k + 1 : 0)).filter(Boolean);
    return `<span class="vet-cel${ordens.length ? ' marcada' : ''}"><span class="vet-val">${x}</span><span class="vet-idx">${i}</span><span class="vet-ordem">${ordens.map(o => o + 'º').join(',')}</span></span>`;
  }).join('') + '</div>';
  s += '<div class="resposta-lida">' + (seq.length ? 'Sequência: ' + seq.map(i => `v[${i}]=${cfg.vetor[i]}`).join(' → ') : '<span class="mudo">(nenhuma posição clicada)</span>') + '</div>';
  if (gabarito) s += `<p class="pequeno">Esperado: ${gabarito.map(i => `v[${i}]=${cfg.vetor[i]}`).join(' → ')}</p>`;
  return s;
}

/* ============================================================
 *  Ordenação passo a passo
 * ============================================================ */

export class Passadas {
  /** op: {inicial, linhas:[rótulos], valor:{linhas:[[...]|null]}, aoMudar} */
  constructor(el, op) {
    this.el = el; this.op = op;
    const salvas = (op.valor && Array.isArray(op.valor.linhas)) ? op.valor.linhas : [];
    this.linhas = op.linhas.map((_, i) => (Array.isArray(salvas[i]) ? salvas[i].slice() : null));
    this.sel = null; // {linha, pos}
    this.montar();
  }

  /** Estado exibido na linha i (a própria, se já editada; senão, cópia da anterior). */
  estado(i) {
    if (i < 0) return this.op.inicial.slice();
    return this.linhas[i] ? this.linhas[i] : this.estado(i - 1);
  }

  montar() {
    this.cont = h('div', { class: 'passadas' });
    this.el.append(this.cont,
      h('p', { class: 'pequeno mudo' }, 'Clique em um elemento e depois em outro da mesma linha para trocá-los. Se a linha não muda em relação à anterior, clique em “✓ igual à anterior” para confirmá-la.'));
    this.desenhar();
  }

  desenhar() {
    this.cont.innerHTML = '';
    const arv = a => (this.op.arvore ? h('div', { class: 'pas-arvore', html: svgArvore(a) }) : null);
    this.cont.append(h('div', { class: 'pas-linha inicial' }, h('span', { class: 'pas-rot' }, 'Vetor inicial'),
      h('span', { class: 'vet-linha' }, ...this.op.inicial.map((x, k) => h('span', { class: 'vet-cel' }, h('span', { class: 'vet-val' }, String(x)), h('span', { class: 'vet-idx' }, String(k))))),
      h('span'), arv(this.op.inicial)));
    this.op.linhas.forEach((rot, i) => {
      const est = this.estado(i), confirmada = !!this.linhas[i];
      const cels = est.map((x, k) => {
        const selec = this.sel && this.sel.linha === i && this.sel.pos === k;
        return h('button', { type: 'button', class: 'vet-cel clicavel' + (selec ? ' selecionada' : ''), onclick: () => this.clicar(i, k) },
          h('span', { class: 'vet-val' }, String(x)), h('span', { class: 'vet-idx' }, String(k)));
      });
      this.cont.append(h('div', { class: 'pas-linha' + (confirmada ? ' confirmada' : ' pendente') },
        h('span', { class: 'pas-rot' }, rot, h('small', {}, confirmada ? '✔ preenchida' : 'ainda não preenchida')),
        h('span', { class: 'vet-linha' }, ...cels),
        h('span', { class: 'pas-acoes' },
          confirmada ? null : h('button', { type: 'button', class: 'btn sec peq', title: 'A linha fica igual à anterior', onclick: () => { this.linhas[i] = this.estado(i - 1).slice(); this.sel = null; this.mudou(); } }, '✓ igual à anterior'),
          h('button', { type: 'button', class: 'btn sec peq', title: 'Recomeçar esta linha a partir da anterior', onclick: () => { this.linhas[i] = null; this.sel = null; this.mudou(); } }, '↺')),
        arv(est)));
    });
  }

  clicar(i, k) {
    if (!this.sel || this.sel.linha !== i) { this.sel = { linha: i, pos: k }; this.desenhar(); return; }
    if (this.sel.pos === k) { this.sel = null; this.desenhar(); return; }
    const a = this.estado(i).slice();
    const t = a[this.sel.pos]; a[this.sel.pos] = a[k]; a[k] = t;
    this.linhas[i] = a;
    this.sel = null;
    this.mudou();
  }

  mudou() {
    this.desenhar();
    this.op.aoMudar({ linhas: this.linhas.map(l => (l ? l.slice() : null)) });
  }
}

/** Árvore binária (heap) desenhada a partir do vetor: nó i tem filhos 2i+1 e 2i+2. */
export function svgArvore(a) {
  const n = a.length;
  if (!n) return '';
  const niveis = Math.floor(Math.log2(n)) + 1;
  const L = Math.max(320, 2 ** (niveis - 1) * 52), A = niveis * 52 + 8;
  const pos = i => { const nv = Math.floor(Math.log2(i + 1)), k = i - (2 ** nv - 1), slots = 2 ** nv; return { x: (k + 0.5) * L / slots, y: 24 + nv * 52 }; };
  let s = `<svg viewBox="0 0 ${L} ${A}" width="${L}" height="${A}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="árvore do heap">`;
  for (let i = 1; i < n; i++) { const p = pos(Math.floor((i - 1) / 2)), c = pos(i); s += `<line x1="${p.x}" y1="${p.y}" x2="${c.x}" y2="${c.y}" stroke="#9aa2c7" stroke-width="1.5"/>`; }
  for (let i = 0; i < n; i++) {
    const p = pos(i);
    s += `<circle cx="${p.x}" cy="${p.y}" r="16" fill="#fff" stroke="#2b3a8c" stroke-width="2"/>` +
      `<text x="${p.x}" y="${p.y + 4.5}" text-anchor="middle" font-family="monospace" font-weight="700" font-size="13" fill="#1c2030">${esc(String(a[i]))}</text>` +
      `<text x="${p.x + 19}" y="${p.y - 10}" font-family="monospace" font-size="10" fill="#6b7190">[${i}]</text>`;
  }
  return s + '</svg>';
}

export function htmlPassadas(cfg, v, gabarito) {
  const linhas = (v && v.linhas) || [];
  let s = '<table class="verif pas-lida"><tr><th>Linha</th><th>Resposta</th>' + (gabarito ? '<th>Esperado</th>' : '') + '</tr>';
  s += `<tr><td>Vetor inicial</td><td><code>{${cfg.inicial.join(', ')}}</code></td>${gabarito ? '<td></td>' : ''}</tr>`;
  cfg.linhas.forEach((rot, i) => {
    const l = linhas[i];
    const ok = gabarito && Array.isArray(l) && l.join(',') === gabarito[i].join(',');
    s += `<tr><td>${esc(rot)}</td><td>${Array.isArray(l) ? `<code>{${l.join(', ')}}</code>` : '<span class="mudo">(não preenchida)</span>'}${gabarito ? (ok ? ' <b class="ok">✔</b>' : ' <b class="nok">✘</b>') : ''}</td>` +
      (gabarito ? `<td><code>{${gabarito[i].join(', ')}}</code></td>` : '') + '</tr>';
  });
  return s + '</table>';
}

/* ============================================================
 *  Estruturas (lista simples, lista dupla, pilha, fila): o aluno digita os valores
 *  de cada momento pedido, na ordem indicada pela linha. Caixas vazias são ignoradas.
 * ============================================================ */

const DECOR = {
  lista: { ini: 'cabeca →', sep: '→', fim: '→ null' },
  dupla: { ini: 'início', sep: '⇄', fim: 'fim' },
  dupla_inv: { ini: 'fim', sep: '⇄', fim: 'início' },
  pilha: { ini: 'topo →', sep: '', fim: '← base' },
  fila: { ini: 'início →', sep: '', fim: '→ fim' }
};

export const normEstrutura = l => (Array.isArray(l) ? l.map(x => String(x == null ? '' : x).trim().replace(/[−–—]/g, '-')).filter(x => x !== '') : []);
const igualEstrutura = (l, e) => { const a = normEstrutura(l); return a.length === e.length && a.every((x, k) => Number(x) === Number(e[k]) && /^-?\d+$/.test(x)); };

/** Texto de uma linha da estrutura (para leitura e correção). */
export function textoEstrutura(tipo, vals) {
  const d = DECOR[tipo] || DECOR.lista;
  if (!vals.length) return '(vazia)';
  if (tipo === 'lista') return vals.join(' → ') + ' → null';
  if (tipo === 'dupla' || tipo === 'dupla_inv') return d.ini + ': ' + vals.join(' ⇄ ') + ' :' + d.fim;
  return d.ini + ' ' + vals.join(', ') + ' ' + d.fim;
}

export class Estrutura {
  /** op: {caixas, linhas:[{rotulo, tipo}], valor:{linhas:[[...]]}, aoMudar} */
  constructor(el, op) {
    this.el = el; this.op = op;
    const salvas = (op.valor && Array.isArray(op.valor.linhas)) ? op.valor.linhas : [];
    this.linhas = op.linhas.map((_, i) => {
      const s = Array.isArray(salvas[i]) ? salvas[i] : [];
      return Array.from({ length: op.caixas }, (_, k) => (s[k] == null ? '' : String(s[k])));
    });
    this.montar();
  }

  montar() {
    const cont = h('div', { class: 'estruturas' });
    this.op.linhas.forEach((ln, i) => {
      const tipo = ln.tipo || this.op.tipo || 'lista';
      const d = DECOR[tipo] || DECOR.lista;
      const cels = [];
      this.linhas[i].forEach((v, k) => {
        const inp = h('input', { type: 'text', inputmode: 'numeric', class: 'est-caixa', autocomplete: 'off', spellcheck: 'false', maxlength: '5', 'aria-label': ln.rotulo + ' — caixa ' + (k + 1) });
        inp.value = v;
        inp.addEventListener('input', () => { this.linhas[i][k] = inp.value; this.mudou(); });
        inp.addEventListener('keydown', e => {
          if ((e.key === ' ' || e.key === ',' || e.key === 'Enter') && inp.nextElementSibling) {
            e.preventDefault();
            const prox = inp.parentElement.querySelectorAll('input')[k + 1];
            if (prox) prox.focus();
          }
        });
        if (k > 0 && d.sep) cels.push(h('span', { class: 'est-sep' }, d.sep));
        cels.push(inp);
      });
      cont.append(h('div', { class: 'est-linha est-' + tipo },
        h('div', { class: 'est-rot' }, ln.rotulo),
        h('div', { class: 'est-caixas' }, h('span', { class: 'est-ponta' }, d.ini), ...cels, h('span', { class: 'est-ponta' }, d.fim))));
    });
    this.el.append(cont, h('p', { class: 'pequeno mudo' }, 'Digite um valor por caixa, a partir da primeira, na ordem indicada em cada linha. Deixe vazias as caixas que sobrarem. Espaço, vírgula ou Enter passam para a próxima caixa.'));
  }

  mudou() { this.op.aoMudar({ linhas: this.linhas.map(l => l.slice()) }); }
}

export function htmlEstrutura(cfg, v, gabarito) {
  const linhas = (v && v.linhas) || [];
  let s = '<table class="verif est-lida"><tr><th>Momento</th><th>Resposta</th>' + (gabarito ? '<th>Esperado</th>' : '') + '</tr>';
  cfg.linhas.forEach((ln, i) => {
    const tipo = ln.tipo || cfg.tipo || 'lista';
    const resp = normEstrutura(linhas[i]);
    const ok = gabarito && igualEstrutura(linhas[i], gabarito[i]);
    s += `<tr><td>${esc(ln.rotulo)}</td><td>${resp.length ? '<code>' + esc(textoEstrutura(tipo, resp)) + '</code>' : '<span class="mudo">(não preenchida)</span>'}${gabarito ? (ok ? ' <b class="ok">✔</b>' : ' <b class="nok">✘</b>') : ''}</td>` +
      (gabarito ? `<td><code>${esc(textoEstrutura(tipo, gabarito[i].map(String)))}</code></td>` : '') + '</tr>';
  });
  return s + '</table>';
}
