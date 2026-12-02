// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { elementoDoCampo, irParaCampo, irParaPrimeiroErro } from './navegacao';

beforeEach(() => {
  Element.prototype.scrollIntoView = function () {};
  document.body.innerHTML = `
    <form>
      <input name="titulo" />
      <div data-campo="eixos"><input type="checkbox" /></div>
      <div data-campo="grade_social">
        <table><tbody>
          <tr><td><input type="radio" id="r-ok" /></td></tr>
          <tr class="grade-faltando"><td><input type="radio" id="r-falta" /></td></tr>
        </tbody></table>
      </div>
      <input name="parcerias.0.instituicao" id="parc" />
      <textarea name="resumo" aria-invalid="true" id="resumo"></textarea>
    </form>`;
});

describe('elementoDoCampo', () => {
  it('acha campo registrado por name, inclusive aninhado', () => {
    expect(elementoDoCampo('titulo')?.getAttribute('name')).toBe('titulo');
    expect(elementoDoCampo('parcerias')?.id).toBe('parc');
  });
  it('na grade, aponta a primeira linha SEM resposta', () => {
    expect(elementoDoCampo('grade_social')?.id).toBe('r-falta');
  });
  it('grupo composto por data-campo', () => {
    expect(elementoDoCampo('eixos')?.getAttribute('data-campo')).toBe('eixos');
  });
});

describe('irParaCampo / irParaPrimeiroErro', () => {
  it('foca o controle do campo', () => {
    expect(irParaCampo('grade_social')).toBe(true);
    expect(document.activeElement?.id).toBe('r-falta');
  });
  it('vai ao primeiro erro em ordem de documento', () => {
    expect(irParaPrimeiroErro()).toBe(true);
    expect(document.activeElement?.id).toBe('r-falta'); // a grade vem antes do resumo
  });
  it('sem campo correspondente devolve false', () => {
    expect(irParaCampo('inexistente')).toBe(false);
  });
});
