/** Chave de comparação de título (espelha chaveTitulo no backend, Dominio.gs). */
export function chaveTitulo(t: string | undefined | null): string {
  return String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * O título mudou de forma relevante? Ignora maiúsculas e espaços. Sem título
 * anterior conhecido, não há o que comparar.
 */
export function tituloMudou(anterior: string | undefined | null, atual: string | undefined | null): boolean {
  if (!chaveTitulo(anterior)) return false;
  return chaveTitulo(anterior) !== chaveTitulo(atual);
}
