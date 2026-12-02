import { describe, expect, it } from 'vitest';
import { chaveTitulo, tituloMudou } from './titulo';

describe('chaveTitulo', () => {
  it('ignora maiúsculas, espaços extras e bordas', () => {
    expect(chaveTitulo('  Tecnologia   X ')).toBe('tecnologia x');
    expect(chaveTitulo(undefined)).toBe('');
  });
});

describe('tituloMudou', () => {
  it('não acusa diferença só de caixa/espaço', () => {
    expect(tituloMudou('Tecnologia X', 'tecnologia  x')).toBe(false);
  });
  it('acusa troca de título (provável outra ação)', () => {
    expect(tituloMudou('Tecnologia X', 'Tecnologia Y')).toBe(true);
  });
  it('sem título anterior não há o que comparar', () => {
    expect(tituloMudou('', 'Qualquer')).toBe(false);
    expect(tituloMudou(undefined, 'Qualquer')).toBe(false);
  });
});
