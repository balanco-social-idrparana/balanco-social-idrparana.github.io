/**
 * Navegação até campos com erro. Os campos registrados no react-hook-form têm
 * `name` (inclusive aninhados: `parcerias.0.instituicao`); os compostos (grades,
 * grupos de checkbox) expõem `data-campo`. A grade marca as linhas sem resposta
 * com `.grade-faltando`.
 */

const FOCAVEL = 'input:not([type=hidden]):not([readonly]), textarea, select, button';

function escaparAttr(v: string): string {
  return v.replace(/["\\]/g, '\\$&');
}

/** Primeiro elemento (em ordem de documento) que representa o campo `chave`. */
export function elementoDoCampo(chave: string, raiz: ParentNode = document): HTMLElement | null {
  const k = escaparAttr(chave);
  return (
    raiz.querySelector<HTMLElement>(`[data-campo="${k}"] .grade-faltando input`) ??
    raiz.querySelector<HTMLElement>(`[name="${k}"], [name^="${k}."], [data-campo="${k}"]`)
  );
}

/** Rola até o elemento e foca o primeiro controle editável dele (ou ele mesmo). */
export function irPara(el: HTMLElement | null): boolean {
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const alvo = el.matches(FOCAVEL) ? el : el.querySelector<HTMLElement>(FOCAVEL);
  alvo?.focus({ preventScroll: true });
  return true;
}

export function irParaCampo(chave: string, raiz: ParentNode = document): boolean {
  return irPara(elementoDoCampo(chave, raiz));
}

/** Primeiro problema visível no formulário, em ordem de leitura. */
export function irParaPrimeiroErro(raiz: ParentNode = document): boolean {
  const el = raiz.querySelector<HTMLElement>(
    'form [aria-invalid="true"], form .grade-faltando input, form .erro-msg'
  );
  return irPara(el);
}
