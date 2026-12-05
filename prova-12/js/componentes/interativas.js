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
    this.cont.append(h('div', { class: 'pas-linha inicial' }, h('span', { class: 'pas-rot' }, 'Vetor inicial'),
      h('span', { class: 'vet-linha' }, ...this.op.inicial.map((x, k) => h('span', { class: 'vet-cel' }, h('span', { class: 'vet-val' }, String(x)), h('span', { class: 'vet-idx' }, String(k)))))));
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
          h('button', { type: 'button', class: 'btn sec peq', title: 'Recomeçar esta linha a partir da anterior', onclick: () => { this.linhas[i] = null; this.sel = null; this.mudou(); } }, '↺'))));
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
