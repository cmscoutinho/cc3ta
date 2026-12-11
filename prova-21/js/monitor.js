// monitor.js — detecção de saída da tela cheia, troca de aba/minimização e perda de foco;
// bloqueio de copiar/colar/recortar (somente aviso, sem registro).
import { toast } from './util.js';

/**
 * op: {
 *   aoIniciarAusencia(tipo)            — chamado imediatamente quando algo ocorre
 *   aoFinalizarAusencia(tipo, duracaoMs) — chamado quando o aluno volta
 *   aoMudarTelaCheia(emTelaCheia)
 * }
 */
// Carência no início: na passagem da página inicial para a prova, o navegador entra em tela cheia,
// redesenha a página e pode tirar o foco da janela por um instante (aviso "pressione Esc", troca de
// monitor, animação do sistema). Nada disso é ocorrência. O monitor só passa a registrar quando a
// página está estável — em tela cheia, visível e com foco por CARENCIA_ESTAVEL_MS seguidos — ou,
// no máximo, depois de CARENCIA_MAX_MS. Também ignora perdas de foco mais curtas que FOCO_MIN_MS.
const CARENCIA_ESTAVEL_MS = 1500;
const CARENCIA_MAX_MS = 8000;
const FOCO_MIN_MS = 800;

export function criarMonitor(op) {
  let ativo = false;
  let armado = false;      // false durante a carência inicial (eventos ignorados)
  let timerArmar = null;
  let timerFoco = null;
  const apenasBloqueio = !!op.apenasBloqueio; // prova SAE: só bloqueia copiar/colar, sem registrar ocorrências
  const ausencias = {}; // tipo -> início (ms)
  let intervalo = null;

  const inicio = (tipo, desde) => {
    if (!ativo || !armado || ausencias[tipo]) return;
    ausencias[tipo] = desde || Date.now();
    op.aoIniciarAusencia && op.aoIniciarAusencia(tipo);
  };
  const fim = tipo => {
    if (!ausencias[tipo]) return;
    const d = Date.now() - ausencias[tipo];
    delete ausencias[tipo];
    if (ativo) op.aoFinalizarAusencia && op.aoFinalizarAusencia(tipo, d);
  };

  function emTelaCheia() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }

  function onFullscreen() {
    if (!ativo || !armado || document.fullscreenEnabled === false) return;
    if (emTelaCheia()) fim('saiu_tela_cheia'); else inicio('saiu_tela_cheia');
    op.aoMudarTelaCheia && op.aoMudarTelaCheia(emTelaCheia());
  }
  function onVisibilidade() {
    if (!ativo || !armado) return;
    if (document.hidden) { delete ausencias.perdeu_foco; inicio('aba_oculta'); }
    else fim('aba_oculta');
  }
  function verificarFoco() {
    if (!ativo || !armado) return;
    if (document.hidden) return;
    if (!document.hasFocus()) {
      // só vira ocorrência se o foco continuar fora por FOCO_MIN_MS (piscadas do sistema não contam)
      if (ausencias.perdeu_foco || timerFoco) return;
      const desde = Date.now();
      timerFoco = setTimeout(() => { timerFoco = null; if (!document.hidden && !document.hasFocus()) inicio('perdeu_foco', desde); }, FOCO_MIN_MS);
    } else {
      clearTimeout(timerFoco); timerFoco = null;
      fim('perdeu_foco');
    }
  }

  /** Espera a página ficar estável (tela cheia + visível + com foco) antes de começar a registrar. */
  function aguardarEstabilidade() {
    const t0 = Date.now();
    let estavelDesde = 0;
    timerArmar = setInterval(() => {
      if (!ativo) { clearInterval(timerArmar); return; }
      const ok = (document.fullscreenEnabled === false || emTelaCheia()) && !document.hidden && document.hasFocus();
      if (ok) { if (!estavelDesde) estavelDesde = Date.now(); } else estavelDesde = 0;
      if ((estavelDesde && Date.now() - estavelDesde >= CARENCIA_ESTAVEL_MS) || Date.now() - t0 >= CARENCIA_MAX_MS) {
        clearInterval(timerArmar); timerArmar = null;
        armado = true;
        // terminada a carência, o estado atual passa a valer (ex.: a tela cheia foi recusada de fato)
        if (document.hidden) inicio('aba_oculta');
        else if (!document.hasFocus()) verificarFoco();
        if (document.fullscreenEnabled !== false && !emTelaCheia()) { inicio('saiu_tela_cheia'); op.aoMudarTelaCheia && op.aoMudarTelaCheia(false); }
        op.aoArmar && op.aoArmar();
      }
    }, 250);
  }
  function onBlur() { setTimeout(verificarFoco, 250); }

  // ---- bloqueios de área de transferência (apenas aviso) ----
  let ultimoAviso = 0;
  function avisar() {
    if (Date.now() - ultimoAviso > 1500) { toast('Copiar, recortar e colar estão bloqueados durante a prova.', 'aviso', 2500); ultimoAviso = Date.now(); }
  }
  function bloquearClip(e) { if (!ativo) return; e.preventDefault(); e.stopPropagation(); avisar(); }
  function onTecla(e) {
    if (!ativo) return;
    const k = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if ((mod && ['c', 'v', 'x'].includes(k)) || (e.shiftKey && k === 'insert') || (mod && k === 'insert')) { e.preventDefault(); e.stopPropagation(); avisar(); return; }
    // atalhos que não fazem sentido durante a prova
    if (k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k))) { e.preventDefault(); e.stopPropagation(); return; }
    // imprimir, salvar, código-fonte e recarregar (F5/Ctrl+R): bloqueados na página, mas o editor de código
    // ainda recebe a tecla (Ctrl+S e F5 têm função no editor estilo VS Code)
    if ((mod && ['p', 's', 'u', 'r'].includes(k)) || k === 'f5') e.preventDefault();
  }
  function onContexto(e) {
    if (!ativo) return;
    
    e.preventDefault();
  }
  function onDrop(e) {
    if (!ativo) return;
    // impede arrastar texto de fora para campos de resposta
    const t = e.target;
    const tipos = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
    if (tipos.some(x => x.indexOf('application/x-prova') === 0)) return; // arrastes internos da própria prova
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) { e.preventDefault(); avisar(); }
  }
  function onAntesDeSair(e) { if (ativo) { e.preventDefault(); e.returnValue = ''; } }

  return {
    iniciar() {
      if (ativo) return;
      ativo = true;
      ['copy', 'cut', 'paste'].forEach(t => document.addEventListener(t, bloquearClip, true));
      document.addEventListener('keydown', onTecla, true);
      document.addEventListener('contextmenu', onContexto, true);
      document.addEventListener('drop', onDrop, true);
      if (apenasBloqueio) return;
      document.addEventListener('fullscreenchange', onFullscreen);
      document.addEventListener('webkitfullscreenchange', onFullscreen);
      document.addEventListener('visibilitychange', onVisibilidade);
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', verificarFoco);
      window.addEventListener('beforeunload', onAntesDeSair);
      intervalo = setInterval(verificarFoco, 1000);
      if (op.semCarencia) { armado = true; if (document.fullscreenEnabled !== false && !emTelaCheia()) inicio('saiu_tela_cheia'); }
      else aguardarEstabilidade();
    },
    /** true depois da carência inicial (o monitor já está registrando). */
    get armado() { return armado; },
    parar() {
      ativo = false;
      clearInterval(intervalo); clearInterval(timerArmar); clearTimeout(timerFoco);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('webkitfullscreenchange', onFullscreen);
      document.removeEventListener('visibilitychange', onVisibilidade);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', verificarFoco);
      ['copy', 'cut', 'paste'].forEach(t => document.removeEventListener(t, bloquearClip, true));
      document.removeEventListener('keydown', onTecla, true);
      document.removeEventListener('contextmenu', onContexto, true);
      document.removeEventListener('drop', onDrop, true);
      window.removeEventListener('beforeunload', onAntesDeSair);
    },
    /** Encerra ausências em aberto (ex.: antes da entrega) devolvendo [{tipo, duracaoMs}] */
    pendentes() {
      return Object.keys(ausencias).map(t => ({ tipo: t, duracaoMs: Date.now() - ausencias[t] }));
    },
    emTelaCheia
  };
}

export async function entrarTelaCheia() {
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else return false;
    return true;
  } catch (e) { return false; }
}

export function sairTelaCheia() {
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* ignore */ }
}
